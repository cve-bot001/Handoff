#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
买卖双方流程完善 · 专项验证：
  1) 待付款催付：卖家可提醒买家付款、买家不能反向催付；
  2) 提醒冷却：同一订单同一人 1 小时内只能提醒一次（再次 429 / 42900）；
  3) 取消置责：canceledBy = buyer / seller，后续展示可区分谁取消；
  4) 双盲评价：同一订单的评价要双方都提交后（或满 7 天）才在信誉页互相可见。

前置：MySQL + Redis + 后端已起；跑完请复位数据库。
用法：python tools/_check_party_flow.py [base_url]
"""
import os
import http.cookiejar
import json
import subprocess
import sys
import urllib.error
import urllib.request
from datetime import datetime, timedelta

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8081").rstrip("/")
MYSQL = r"D:\php\phpstudy\phpstudy_pro\Extensions\MySQL5.7.26\bin\mysql.exe"
REDIS_CLI = r"D:\Document\班级\作业\javaweb\第三周\同窗集-校园二手交易平台\系统实现\artifacts\redis\redis-cli.exe"
DB = "tongchuangji"
MEET_AT = (datetime.now() + timedelta(hours=3)).strftime("%Y-%m-%d %H:%M")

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


def login(op, phone):
    st, res = call(op, "POST", "/api/auth/login", {"phone": phone, "password": "123456"})
    if st != 200:
        raise RuntimeError("login %s failed: %s %s" % (phone, st, res))


def mysql(sql):
    r = subprocess.run([MYSQL, "-uroot", "-proot", "-N", "-B", DB, "-e", sql],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    return (r.stdout or "").strip()


def text_of(res):
    return json.dumps(res, ensure_ascii=False)


def clear_remind_keys():
    """提醒冷却键在 Redis，不随数据库复位清除；每次跑前先清掉避免假失败。"""
    if not os.path.exists(REDIS_CLI):
        return
    r = subprocess.run([REDIS_CLI, "KEYS", "tcj:remind:*"], capture_output=True, text=True)
    keys = [k.strip() for k in (r.stdout or "").splitlines() if k.strip()]
    if keys:
        subprocess.run([REDIS_CLI, "DEL"] + keys, capture_output=True, text=True)


def main():
    print("== 双方流程完善专项 ==")
    clear_remind_keys()
    u01 = new_opener(); login(u01, "13812340000")   # 林晚
    u02 = new_opener(); login(u02, "13912342210")   # 周奕
    u03 = new_opener(); login(u03, "13712345531")   # 苏若

    # ---------- 1. 待付款催付 + 提醒冷却 ----------
    print("\n[1] 待付款催付与提醒冷却（种子 O01：U01 买 / U02 卖 / pendingPay）")
    st, res = call(u01, "POST", "/api/orders/O01/remind", {})
    ok("买家不能催付（只有卖家可以提醒）→ 409", st == 409 and "只有卖家" in (res.get("message") or ""),
       (st, res.get("message")))

    st, res = call(u02, "POST", "/api/orders/O01/remind", {})
    ok("卖家在待付款可提醒买家付款 → 200", st == 200, (st, res.get("message")))
    st, res = call(u01, "GET", "/api/me/notices")
    t = text_of(res)
    ok("买家收到「卖家提醒你尽快付款」通知", "卖家提醒你尽快「付款」" in t and "O01" in t)

    st, res = call(u02, "POST", "/api/orders/O01/remind", {})
    ok("同一人 1 小时内重复提醒 → 429 / 42900",
       st == 429 and res.get("code") == 42900, (st, res.get("code"), res.get("message")))

    # 待收货提醒同样受冷却约束（种子 O03：U01 已确认 / U03 未确认）
    print("\n[2] 待收货提醒冷却（种子 O03：U01 已确认 / U03 未确认）")
    st, res = call(u03, "POST", "/api/orders/O03/remind", {})
    ok("未确认的卖家不能提醒 → 409（仍先拦状态）", st == 409 and "还没有确认" in (res.get("message") or ""),
       (st, res.get("message")))
    st, res = call(u01, "POST", "/api/orders/O03/remind", {})
    ok("已确认的买家提醒对方 → 200", st == 200, (st, res.get("message")))
    st, res = call(u01, "POST", "/api/orders/O03/remind", {})
    ok("同订单重复提醒 → 429 / 42900", st == 429 and res.get("code") == 42900,
       (st, res.get("code"), res.get("message")))

    # ---------- 3. 取消置责（canceledBy） ----------
    print("\n[3] 取消置责 canceledBy")
    st, res = call(u02, "POST", "/api/orders/O01/cancel", {"reason": "卖家不卖了"})
    d = res.get("data") or {}
    ok("卖家取消待付款订单 → 200 canceled 且 canceledBy=seller",
       st == 200 and d.get("status") == "canceled" and d.get("canceledBy") == "seller",
       (st, d.get("status"), d.get("canceledBy")))

    st, res = call(u01, "POST", "/api/orders/O02/cancel", {"reason": "临时不要了"})
    d = res.get("data") or {}
    ok("买家取消已支付待面交订单 → canceled / refunded / canceledBy=buyer",
       st == 200 and d.get("status") == "canceled" and d.get("refunded") is True
       and d.get("canceledBy") == "buyer",
       (st, d.get("status"), d.get("refunded"), d.get("canceledBy")))

    # ---------- 4. 双盲评价 ----------
    print("\n[4] 双盲评价（种子 O04：done，U01 买 / U02 卖）")
    st, res = call(u01, "POST", "/api/orders/O04/review", {"stars": 5, "text": "双盲评价买家给卖家的内容"})
    ok("U01 先评价 U02 → 200", st == 200, (st, res.get("message")))

    st, res = call(u02, "GET", "/api/me/notices")
    t = text_of(res)
    ok("评价通知不泄露评价原文", "双盲评价买家给卖家的内容" not in t and "双方都提交评价" in t)
    ok("被评人 U02 此时看不到未公开的评价", "双盲评价买家给卖家的内容" not in text_of(call(u02, "GET", "/api/me/credit")[1]))
    ok("他人看 U02 信誉页也看不到未公开的评价", "双盲评价买家给卖家的内容" not in text_of(call(u03, "GET", "/api/users/U02/credit")[1]))

    st, res = call(u02, "POST", "/api/orders/O04/review", {"stars": 4, "text": "双盲评价卖家给买家的内容"})
    ok("U02 也评价 U01 → 200", st == 200, (st, res.get("message")))
    ok("双方都评完后 U02 信誉页可见评价",
       "双盲评价买家给卖家的内容" in text_of(call(u03, "GET", "/api/users/U02/credit")[1]))
    ok("双方都评完后 U01 信誉页可见评价",
       "双盲评价卖家给买家的内容" in text_of(call(u03, "GET", "/api/users/U01/credit")[1]))

    # 7 天后单方评价自动可见（新造一笔 done 订单：U01 买 G15 / U03 卖）
    print("\n[5] 单方评价满 7 天后可见")
    st, res = call(u01, "POST", "/api/orders", {"goodsId": "G15", "meetPlace": "图书馆一楼大厅", "meetAt": MEET_AT})
    oid = (res.get("data") or {}).get("id")
    ok("U01 对 G15 下单 → 200", st == 200 and bool(oid), (st, res.get("message")))
    st, res = call(u01, "POST", "/api/orders/%s/pay" % oid, {"method": "campus"})
    pay_order = ((res.get("data") or {}).get("order") or {})
    ok("支付 G15 订单 → pendingMeet", st == 200 and pay_order.get("status") == "pendingMeet",
       (st, pay_order.get("status"), res.get("message")))
    st, res = call(u01, "POST", "/api/orders/%s/confirm" % oid, {})
    ok("买家确认 → pendingReceive", st == 200 and (res.get("data") or {}).get("status") == "pendingReceive",
       (st, (res.get("data") or {}).get("status")))
    st, res = call(u03, "POST", "/api/orders/%s/confirm" % oid, {})
    ok("卖家确认 → done", st == 200 and (res.get("data") or {}).get("status") == "done",
       (st, (res.get("data") or {}).get("status")))

    st, res = call(u01, "POST", "/api/orders/%s/review" % oid, {"stars": 5, "text": "单方评价七天后可见内容"})
    ok("U01 单方评价 U03 → 200", st == 200, (st, res.get("message")))
    txt = "单方评价七天后可见内容"
    ok("单方评价当场不可见", txt not in text_of(call(u03, "GET", "/api/users/U03/credit")[1]))

    mysql("UPDATE review SET created_at = DATE_SUB(NOW(), INTERVAL 8 DAY) WHERE order_id='%s' AND from_user_id='U01';" % oid)
    ok("单方评价满 7 天后可见", txt in text_of(call(u03, "GET", "/api/users/U03/credit")[1]))

    print("\n通过 %d 项，失败 %d 项" % (ok_count, fail_count))
    return 0 if fail_count == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
