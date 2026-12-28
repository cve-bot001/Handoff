#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
待收货（pendingReceive）超时兜底 · 专项验证。

背景：一方确认后订单进入「待收货」，另一方若一直不确认，原来的状态机会永远卡住。
现在：进入待收货时登记 receive_due_at（默认 7 天）并写入 Redis 延迟队列 receive:{orderId}；
到期仍未双方确认 → 系统自动完成、模拟放款、商品售出、通知双方（延迟队列 + DB 扫表兜底）。

验证内容：
  1) 正常双方确认：会登记 receive 任务，完成后任务被移除；
  2) 超时路径：把 receive_due_at 与 ZSET score 挪到过去，模拟到期，
     断言订单 done / 双方 ok / settledAt / 流水 settled / 商品 soldOut / 双方通知 / 队列任务移除。

前置：MySQL + Redis + 后端已起（建议按 _run_jar2.py 的短扫描参数启动）。跑完请复位数据库。
用法：python tools/_check_receive_timeout.py [base_url]
"""
import os
import http.cookiejar
import json
import subprocess
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8081").rstrip("/")
MEET_AT = (datetime.now() + timedelta(hours=3)).strftime("%Y-%m-%d %H:%M")
MYSQL = r"D:\php\phpstudy\phpstudy_pro\Extensions\MySQL5.7.26\bin\mysql.exe"
DOCKER = r"D:\Docker\Docker\resources\bin\docker.EXE"
REDIS_CLI = r"D:\Document\班级\作业\javaweb\第三周\同窗集-校园二手交易平台\系统实现\artifacts\redis\redis-cli.exe"
DB = "tongchuangji"

ok_count = 0
fail_count = 0


def ok(name, cond, extra=""):
    global ok_count, fail_count
    if cond:
        ok_count += 1
        print("  [PASS] %s" % name)
    else:
        fail_count += 1
        print("  [FAIL] %s %s" % (name, extra))


class NoProxy(urllib.request.ProxyHandler):
    def __init__(self):
        super().__init__({})


def new_opener():
    cj = http.cookiejar.CookieJar()
    return urllib.request.build_opener(NoProxy(), urllib.request.HTTPCookieProcessor(cj))


def call(op, method, path, body=None):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(BASE + path, data=data, method=method,
                                 headers={"Content-Type": "application/json"})
    try:
        with op.open(req, timeout=10) as r:
            return r.status, json.loads(r.read().decode("utf-8") or "{}")
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", "replace")
        try:
            return e.code, json.loads(raw or "{}")
        except Exception:
            return e.code, {"raw": raw}


def login(phone):
    op = new_opener()
    st, res = call(op, "POST", "/api/auth/login", {"phone": phone, "password": "123456"})
    if st != 200:
        raise RuntimeError("login %s failed: %s %s" % (phone, st, res))
    return op


def mysql(sql):
    r = subprocess.run([MYSQL, "-uroot", "-proot", "-N", "-B", DB, "-e", sql],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    return (r.stdout or "").strip()


def redis_cli(*args):
    if os.path.exists(REDIS_CLI):
        cmd = [REDIS_CLI, *args]
    else:
        cmd = [DOCKER, "exec", "tcj-redis", "redis-cli", *args]
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    return (r.stdout or "").strip()


def wait_status(op, oid, expect, timeout=30):
    end = time.time() + timeout
    last = None
    while time.time() < end:
        time.sleep(1.5)
        st, res = call(op, "GET", "/api/orders/" + oid)
        last = (res.get("data") or {}).get("status")
        if last == expect:
            return last
    return last


def place_and_pay(buyer, goods_id):
    st, res = call(buyer, "POST", "/api/orders",
                   {"goodsId": goods_id, "meetPlace": "图书馆一楼大厅", "meetAt": MEET_AT})
    if st != 200:
        raise RuntimeError("create order failed: %s %s" % (st, res))
    oid = res["data"]["id"]
    st, res = call(buyer, "POST", "/api/orders/%s/pay" % oid, {"method": "wechat"})
    if st != 200:
        raise RuntimeError("pay failed: %s %s" % (st, res))
    return oid


def main():
    print("== 待收货超时兜底 ==")
    u01 = login("13812340000")   # 买家
    u02 = login("13912342210")   # 卖家（G01）
    u03 = login("13712345531")   # 卖家（G15）

    # ---------- 1. 正常双方确认：receive 任务登记 → 完成后移除 ----------
    print("\n[1] 双方确认：登记 receive 任务 → 完成后移除")
    oid1 = place_and_pay(u01, "G15")
    st, res = call(u01, "POST", "/api/orders/%s/confirm" % oid1)
    d = res.get("data") or {}
    ok("买家先确认 → 进入待收货", st == 200 and d.get("status") == "pendingReceive", (st, d.get("status")))
    ok("待收货返回 receiveDueAt 时限", bool(d.get("receiveDueAt")), d.get("receiveDueAt"))
    due = mysql("SELECT receive_due_at FROM orders WHERE id='%s';" % oid1)
    ok("DB 记录 receive_due_at", bool(due) and due != "NULL", due)
    members = redis_cli("ZRANGE", "tcj:order:delay", "0", "-1")
    ok("延迟队列出现 receive:%s" % oid1, ("receive:" + oid1) in members.splitlines(), members[:160])

    st, res = call(u03, "POST", "/api/orders/%s/confirm" % oid1)
    d = res.get("data") or {}
    ok("卖家确认 → 双方确认完成", st == 200 and d.get("status") == "done", (st, d.get("status")))
    ok("完成写入 settledAt（模拟放款）", bool(d.get("settledAt")), d.get("settledAt"))
    members2 = redis_cli("ZRANGE", "tcj:order:delay", "0", "-1")
    ok("完成后 receive 任务被移除", ("receive:" + oid1) not in members2.splitlines())

    # ---------- 2. 超时路径：到期自动完成 + 模拟放款 + 商品售出 ----------
    print("\n[2] 待收货超时：自动完成并放款")
    oid2 = place_and_pay(u01, "G01")
    st, res = call(u01, "POST", "/api/orders/%s/confirm" % oid2)
    d = res.get("data") or {}
    ok("G01 订单买家先确认 → 待收货", st == 200 and d.get("status") == "pendingReceive", (st, d.get("status")))
    due2 = mysql("SELECT receive_due_at FROM orders WHERE id='%s';" % oid2)
    ok("G01 订单登记了 receive_due_at", bool(due2) and due2 != "NULL", due2)

    # 模拟到期：把 receive_due_at 挪到 1 小时前 + ZSET 分数改到过去
    mysql("UPDATE orders SET receive_due_at = DATE_SUB(NOW(), INTERVAL 1 HOUR) WHERE id='%s';" % oid2)
    redis_cli("ZADD", "tcj:order:delay", "1", "receive:" + oid2)
    print("  已把 %s 的 receive_due_at 与延迟队列任务挪到过去，等消费…" % oid2)

    status = wait_status(u01, oid2, "done", timeout=30)
    ok("到期后订单自动置为已完成", status == "done", "实际 %s" % status)

    st, res = call(u01, "GET", "/api/orders/" + oid2)
    d = res.get("data") or {}
    ok("自动完成后双方标记均为已确认", d.get("buyerOk") is True and d.get("sellerOk") is True,
       "buyerOk=%s sellerOk=%s" % (d.get("buyerOk"), d.get("sellerOk")))
    ok("自动完成写入 settledAt", bool(d.get("settledAt")), d.get("settledAt"))

    st, res = call(u01, "GET", "/api/orders/%s/payments" % oid2)
    pays = res.get("data") or []
    ok("支付流水转「已模拟放款给卖家」", any(p.get("status") == "settled" for p in pays),
       [p.get("status") for p in pays])

    st, res = call(u01, "GET", "/api/goods/G01")
    card = (res.get("data") or {}).get("card") or {}
    ok("商品置为已售出（soldOut）", card.get("status") == "soldOut", card.get("status"))

    st, res = call(u01, "GET", "/api/me/notices")
    texts = json.dumps(res, ensure_ascii=False)
    ok("买家收到「自动完成 + 模拟放款」通知", "自动完成" in texts and "模拟放款" in texts)
    n = mysql("SELECT COUNT(*) FROM notification WHERE user_id='U02' AND text LIKE '%自动完成%' AND text LIKE '%模拟放款%';")
    ok("卖家也收到自动完成 + 放款通知", n not in ("", "0", "NULL"), "count=%s" % n)

    members3 = redis_cli("ZRANGE", "tcj:order:delay", "0", "-1")
    ok("超时任务消费后从队列移除", ("receive:" + oid2) not in members3.splitlines())

    print("\n通过 %d 项，失败 %d 项" % (ok_count, fail_count))
    return 0 if fail_count == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
