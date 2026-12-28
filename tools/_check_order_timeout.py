#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""订单超时自动取消 · 专项验证。

做四件事：
  1) 用 U01 下一笔单（挑一件当前在售、且不是自己的商品）
  2) 直接把这条订单的 created_at 改到 timeout 之前（模拟「已经等了很久」）
  3) 等定时任务扫到它，断言订单变成「已取消」
  4) 断言商品回到「在售」，且买卖双方各收到一条通知

前置：MySQL + Redis + 后端已起。支付超时默认 30 分钟，由 Redis ZSET 延迟队列驱动、
DB 扫表兜底；本脚本把 created_at 与 ZSET score 一起挪到过去来模拟超时，不依赖特殊启动参数。

用法：
    python tools/_check_order_timeout.py [base_url]

注意：会写库（下一单、改一条 created_at）。跑完建议 python tools/verify_all.py 复位。
"""
import os
import http.cookiejar
import json
import subprocess
import sys
import time
from datetime import datetime, timedelta
import urllib.error
import urllib.request

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8081").rstrip("/")
MEET_AT = (datetime.now() + timedelta(hours=3)).strftime("%Y-%m-%d %H:%M")
MYSQL = r"D:\php\phpstudy\phpstudy_pro\Extensions\MySQL5.7.26\bin\mysql.exe"
DOCKER = r"D:\Docker\Docker\resources\bin\docker.EXE"
REDIS_CLI = r"D:\Document\班级\作业\javaweb\第三周\同窗集-校园二手交易平台\系统实现\artifacts\redis\redis-cli.exe"
DB = "tongchuangji"
PHONE, PWD = "13812340000", "123456"
CANDIDATES = ["G01", "G02", "G03", "G04", "G05", "G06", "G07", "G08",
              "G11", "G12", "G13", "G15"]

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


cookies = http.cookiejar.CookieJar()
opener = urllib.request.build_opener(NoProxy(), urllib.request.HTTPCookieProcessor(cookies))


def call(method, path, body=None):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(BASE + path, data=data, method=method,
                                 headers={"Content-Type": "application/json"})
    try:
        with opener.open(req, timeout=10) as r:
            return r.status, json.loads(r.read().decode("utf-8") or "{}")
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", "replace")
        try:
            return e.code, json.loads(raw or "{}")
        except Exception:
            return e.code, {"raw": raw}


def mysql(sql):
    r = subprocess.run([MYSQL, "-uroot", "-proot", "-N", "-B", DB, "-e", sql],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode != 0:
        print("  mysql 失败:", (r.stderr or "").strip()[:300])
    return (r.stdout or "").strip()


def redis_cli(*args):
    """优先便携版 redis-cli.exe；否则回退 Docker 容器。"""
    if os.path.exists(REDIS_CLI):
        cmd = [REDIS_CLI, *args]
    else:
        cmd = [DOCKER, "exec", "tcj-redis", "redis-cli", *args]
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    return (r.stdout or "").strip()



def main():
    print("== 订单超时自动取消 ==")
    st, res = call("POST", "/api/auth/login", {"phone": PHONE, "password": PWD})
    if st != 200:
        print("登录失败", st, res)
        return 2
    me = call("GET", "/api/auth/me")[1]["data"]["id"]
    print("  当前用户:", me)

    order_id = goods_id = None
    for gid in CANDIDATES:
        st, res = call("POST", "/api/orders", {"goodsId": gid, "meetPlace": "图书馆一楼大厅", "meetAt": MEET_AT})
        if st == 200:
            order_id, goods_id = res["data"]["id"], gid
            break
    ok("能下一笔待付款订单", order_id is not None, "所有候选商品都不在售或被占用")

    if not order_id:
        print("\n通过 %d / 失败 %d" % (ok_count, fail_count))
        return 1

    st, res = call("GET", "/api/orders/" + order_id)
    ok("新订单初始状态是待付款", res["data"]["status"] == "pendingPay", res["data"].get("status"))

    st, res = call("GET", "/api/goods/" + goods_id)
    card = res["data"]["card"]
    ok("下单后商品被锁成已预订", card["status"] == "reserved", card.get("status"))

    # 支付超时默认 30 分钟，由 Redis ZSET 延迟队列消费 + DB 扫表兜底。
    # 同时把 created_at 挪到 40 分钟前（过 consumePayTimeout 的二次时间校验）、
    # 把 ZSET 的 score 改到过去（触发延迟队列消费），两者缺一不可。
    mysql("UPDATE orders SET created_at = DATE_SUB(NOW(), INTERVAL 40 MINUTE) WHERE id='%s';" % order_id)
    redis_cli("ZADD", "tcj:order:delay", "1", "pay:" + order_id)
    print("  已把 %s 的创建时间与延迟队列任务挪到过去，等定时任务…" % order_id)

    deadline = time.time() + 45
    status = None
    while time.time() < deadline:
        time.sleep(2)
        status = call("GET", "/api/orders/" + order_id)[1]["data"]["status"]
        if status == "canceled":
            break
    ok("定时任务把超时订单置为已取消", status == "canceled", "实际 %s" % status)

    st, res = call("GET", "/api/orders/" + order_id)
    reason = res["data"].get("cancelReason") or ""
    ok("取消原因写清了是超时自动取消", "超时" in reason or "自动取消" in reason, reason)

    st, res = call("GET", "/api/goods/" + goods_id)
    ok("商品被放回在售", res["data"]["card"]["status"] == "onSale", res["data"]["card"].get("status"))

    st, res = call("GET", "/api/me/notices")
    text = json.dumps(res, ensure_ascii=False)
    ok("买家收到自动取消通知", "自动取消" in text)
    seller_id = mysql("SELECT seller_id FROM orders WHERE id='%s';" % order_id)
    if seller_id:
        n = mysql("SELECT COUNT(*) FROM notification WHERE user_id='%s' AND text LIKE '%%自动取消%%';" % seller_id)
        ok("卖家也收到一条通知", n not in ("", "0"), "count=%s" % n)

    st, res = call("GET", "/api/goods/" + goods_id)
    ok("商品可以再次下单（无有效订单占用）", res["data"]["card"]["status"] == "onSale")

    print("\n通过 %d / 失败 %d" % (ok_count, fail_count))
    return 0 if fail_count == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
