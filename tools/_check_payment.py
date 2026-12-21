#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""模拟支付 · 专项验证（S42 / S43 / BR14 / BR15 / P19）。

覆盖：
  1) 权限与校验：访客 401 / 非买家 403 / 非参与方 403 且无数据 / 非法支付方式 400
  2) 支付失败回执：402 + 请求号 + 原因，留一条 failed 流水，订单仍待付款；可换通道重试成功
  3) 支付成功：订单待面交 + 托管、保存支付方式与回执号、只产生一条成功流水；重复支付 409 不产生新记录
  4) 支付流水查询：参与者可查（失败 + 成功回执），非参与方 403
  5) 取消退款（S43 / BR15）：已支付待面交订单取消 → 模拟退款、流水 refunded、商品回在售、双方通知；
     未支付取消 → 无退款记录
  6) 待收货后不允许直接取消（S43）→ 409
  7) 双方确认完成 → 模拟放款，流水 settled；单方确认没完成前不结算
  8) 支付超时窗口：过期订单不允许付款 → 409
  9) 种子核对：payment 4 条；种子订单的支付方式 / 流水状态 / 退款放款字段

用法： python tools/_check_payment.py [base_url]
会先复位数据库（与 verify_all 共用 reset_db），会改数据。
"""
import http.cookiejar
import importlib.util
import json
import os
import sys
import time
from datetime import datetime, timedelta
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8081").rstrip("/")
MEET_AT = (datetime.now() + timedelta(hours=3)).strftime("%Y-%m-%d %H:%M")

spec = importlib.util.spec_from_file_location("verify_all", os.path.join(HERE, "verify_all.py"))
va = importlib.util.module_from_spec(spec)
spec.loader.exec_module(va)
if not va.reset_db():
    print("复位失败，退出")
    sys.exit(1)

PASS, FAIL = 0, 0


def ok(name, cond, extra=""):
    global PASS, FAIL
    if cond:
        PASS += 1
        print("  [PASS] %s" % name)
    else:
        FAIL += 1
        print("  [FAIL] %s  %s" % (name, str(extra)[:300]))


def client():
    jar = http.cookiejar.CookieJar()
    return urllib.request.build_opener(urllib.request.ProxyHandler({}),
                                       urllib.request.HTTPCookieProcessor(jar))


def call(op, method, path, body=None):
    data = None
    headers = {"Accept": "application/json"}
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        headers["Content-Type"] = "application/json;charset=UTF-8"
    req = urllib.request.Request(BASE + path, data=data, headers=headers, method=method)
    try:
        with op.open(req) as r:
            text = r.read().decode("utf-8", "replace")
            st = r.status
    except urllib.error.HTTPError as e:
        text = e.read().decode("utf-8", "replace")
        st = e.code
    try:
        return st, json.loads(text)
    except Exception:
        return st, {"_raw": text}


def d(p):
    return p.get("data") if isinstance(p, dict) else None


def login(phone, pwd="123456"):
    op = client()
    st, p = call(op, "POST", "/api/auth/login", {"phone": phone, "password": pwd})
    return op, st, p


def notices_text(op):
    st, p = call(op, "GET", "/api/me/notices")
    return "\n".join((n.get("text") or "") for n in (d(p) or []))


# 等健康
for _ in range(30):
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(
                BASE + "/api/health", timeout=2) as r:
            if r.status == 200:
                break
    except Exception:
        time.sleep(1)

print("== 模拟支付专项 ==")
print("base:", BASE)

# ---------- 1. 权限与校验 ----------
print("\n[1] 权限与校验")
guest = client()
st, p = call(guest, "POST", "/api/orders/O01/pay", {"method": "campus"})
ok("访客付款 → 401", st == 401, st)

u1, st, p = login("13812340000")
ok("买家 U01 登录 200", st == 200 and (d(p) or {}).get("id") == "U01", st)
u2, st, p = login("13912342210")
ok("卖家 U02 登录 200", st == 200 and (d(p) or {}).get("id") == "U02", st)
u5, st, p = login("13612340000")
ok("其他用户 U05 登录 200", st == 200 and (d(p) or {}).get("id") == "U05", st)

st, p = call(u2, "POST", "/api/orders/O01/pay", {"method": "campus"})
ok("卖家（非买家）付款 → 403", st == 403, (st, p.get("message")))

st, p = call(u5, "POST", "/api/orders/O01/pay", {"method": "campus"})
ok("非参与方付款 → 403", st == 403, (st, p.get("message")))

st, p = call(u1, "POST", "/api/orders/O01/pay", {"method": "wallet"})
ok("不在收银台白名单内的支付方式 → 400", st == 400 and "支付方式" in (p.get("message") or ""),
   (st, p.get("message")))

st, p = call(u5, "GET", "/api/orders/O01/payments")
ok("非参与方查支付流水 → 403 且无数据", st == 403 and p.get("data") is None, (st, p.get("data")))

# ---------- 2. 支付失败回执 ----------
print("\n[2] 支付失败回执与重试")
st, p = call(u1, "POST", "/api/orders/O01/pay", {"method": "mock_fail"})
fail = d(p) or {}
fail_req = fail.get("requestNo")
ok("mock_fail → HTTP 402 且 success=false", st == 402 and fail.get("success") is False, (st, fail.get("success")))
ok("失败回执带请求号", bool(fail_req) and str(fail_req).startswith("PAY"), fail_req)
ok("失败回执带 failReason（不是「操作失败」）", bool(fail.get("failReason")), fail.get("failReason"))
ok("失败回执带重试提示 hint", bool(fail.get("hint")), fail.get("hint"))
ok("失败回执标明方式为失败演示通道", "失败演示" in (fail.get("methodLabel") or ""), fail.get("methodLabel"))
ok("失败后订单仍是待付款", (fail.get("order") or {}).get("status") == "pendingPay",
   (fail.get("order") or {}).get("status"))
ok("失败后仍未托管、联系方式仍脱敏",
   (fail.get("order") or {}).get("escrowed") is False
   and "****" in ((fail.get("order") or {}).get("contactPhone") or ""),
   (fail.get("order") or {}).get("contactPhone"))

st, p = call(u1, "GET", "/api/orders/O01/payments")
plist = d(p) or []
ok("失败尝试留下一条 failed 支付流水", st == 200 and len(plist) == 1
   and plist[0].get("status") == "failed", (st, plist))
ok("失败流水带请求号与原因", len(plist) == 1 and plist[0].get("id") == fail_req
   and bool(plist[0].get("failReason")), plist[:1])
ok("失败流水状态标签为「支付失败」", len(plist) == 1 and plist[0].get("statusLabel") == "支付失败",
   plist[0].get("statusLabel") if plist else None)

# ---------- 3. 换通道重试成功 ----------
print("\n[3] 换通道重试成功 + 重复支付拦截")
st, p = call(u1, "POST", "/api/orders/O01/pay", {"method": "wechat"})
paid = d(p) or {}
ok("换通道重试 → 200 success=true", st == 200 and paid.get("success") is True, (st, paid.get("success")))
ok("成功回执带请求号与方法标签", bool(paid.get("requestNo")) and "微信" in (paid.get("methodLabel") or ""),
   (paid.get("requestNo"), paid.get("methodLabel")))
po = paid.get("order") or {}
ok("支付成功 → 订单变待面交且进入托管", po.get("status") == "pendingMeet" and po.get("escrowed") is True,
   (po.get("status"), po.get("escrowed")))
ok("订单记下支付方式 wechat 与标签「微信（模拟）」",
   po.get("payMethod") == "wechat" and po.get("payMethodLabel") == "微信（模拟）",
   (po.get("payMethod"), po.get("payMethodLabel")))
ok("订单回执号 = 本次请求号", po.get("payRequestNo") == paid.get("requestNo"),
   (po.get("payRequestNo"), paid.get("requestNo")))
ok("支付成功写入 paidAt", bool(po.get("paidAt")), po.get("paidAt"))
ok("托管后联系方式可见完整号码", "****" not in (po.get("contactPhone") or ""), po.get("contactPhone"))

st, p = call(u1, "GET", "/api/orders/O01/payments")
plist = d(p) or []
succ = [x for x in plist if x.get("status") == "success"]
ok("支付流水 = 1 条失败 + 1 条成功", len(plist) == 2 and len(succ) == 1, plist)
ok("成功流水带方式标签与金额", len(succ) == 1 and succ[0].get("methodLabel") == "微信（模拟）"
   and succ[0].get("amount") == 1180.0 and bool(succ[0].get("paidAt")), succ[:1])

st, p = call(u1, "POST", "/api/orders/O01/pay", {"method": "campus"})
ok("重复支付同一订单 → 409", st == 409, (st, p.get("message")))
st, p = call(u1, "GET", "/api/orders/O01/payments")
plist = d(p) or []
ok("重复支付被拦下后不产生新流水（仍 2 条、1 条成功）",
   len(plist) == 2 and len([x for x in plist if x.get("status") == "success"]) == 1, len(plist))

st, p = call(u2, "GET", "/api/orders/O01")
so = d(p) or {}
ok("卖家视角也能看到托管与支付方式",
   so.get("escrowed") is True and so.get("payMethodLabel") == "微信（模拟）"
   and so.get("role") == "seller", (so.get("escrowed"), so.get("payMethodLabel"), so.get("role")))

# ---------- 4. 取消退款（S43 / BR15） ----------
print("\n[4] 已支付订单取消 → 模拟退款")
st, p = call(u1, "POST", "/api/orders/O01/cancel", {"reason": "临时有事"})
co = d(p) or {}
ok("已支付待面交订单取消 → 200 且状态已取消", st == 200 and co.get("status") == "canceled", (st, co.get("status")))
ok("取消原因保留为传入原因", "临时有事" in (co.get("cancelReason") or ""), co.get("cancelReason"))
ok("已支付订单取消 → refunded=true 且写 refundedAt",
   co.get("refunded") is True and bool(co.get("refundedAt")), (co.get("refunded"), co.get("refundedAt")))

st, p = call(u1, "GET", "/api/orders/O01/payments")
plist = d(p) or []
refunded = [x for x in plist if x.get("status") == "refunded"]
ok("支付流水转「已模拟退款」", len(refunded) == 1 and refunded[0].get("statusLabel") == "已模拟退款"
   and bool(refunded[0].get("refundedAt")), plist)
ok("之前那条失败流水保持失败（不被改写）",
   len([x for x in plist if x.get("status") == "failed"]) == 1, plist)

st, p = call(u1, "GET", "/api/goods/G04")
ok("取消退款后商品回到在售", st == 200 and (d(p) or {}).get("card", {}).get("status") == "onSale",
   (d(p) or {}).get("card", {}).get("status"))

ok("买家收到模拟退款通知", "退款" in notices_text(u1) or "原路退回" in notices_text(u1))
ok("卖家收到模拟退款通知", "退款" in notices_text(u2) or "原路退回" in notices_text(u2))

st, p = call(u1, "POST", "/api/orders/O01/cancel", {})
ok("已取消订单再次取消 → 409", st == 409, st)
st, p = call(u1, "POST", "/api/orders/O01/pay", {"method": "campus"})
ok("已取消订单再付款 → 409", st == 409, st)

# ---------- 5. 未支付取消：无退款记录 ----------
print("\n[5] 未支付订单取消 → 无退款、无流水")
st, p = call(u1, "POST", "/api/orders", {"goodsId": "G05", "meetPlace": "三食堂门口", "meetAt": MEET_AT})
o2 = d(p) or {}
oid2 = o2.get("id")
ok("对 G05 下单 → 待付款", st == 200 and o2.get("status") == "pendingPay", (st, o2.get("status")))
st, p = call(u1, "GET", "/api/orders/%s/payments" % oid2)
ok("未支付订单支付流水为空", st == 200 and (d(p) or []) == [], d(p))
st, p = call(u1, "POST", "/api/orders/%s/cancel" % oid2, {})
cu = d(p) or {}
ok("未支付订单取消 → canceled 且 refunded=false / 无 refundedAt",
   st == 200 and cu.get("status") == "canceled" and cu.get("refunded") is False
   and not cu.get("refundedAt"), (st, cu.get("status"), cu.get("refunded"), cu.get("refundedAt")))
st, p = call(u1, "GET", "/api/orders/%s/payments" % oid2)
ok("未支付取消后仍无支付流水（不伪造退款）", st == 200 and (d(p) or []) == [], d(p))
ok("未支付取消通知写明「无需退款」", "无需退款" in notices_text(u1), notices_text(u1)[:120])

# ---------- 6. 待收货后不可直接取消 + 完成模拟放款 ----------
print("\n[6] 单方确认后不可直接取消 / 双方确认模拟放款")
st, p = call(u1, "POST", "/api/orders", {"goodsId": "G01", "meetPlace": "图书馆一楼大厅", "meetAt": MEET_AT})
o3 = d(p) or {}
oid3 = o3.get("id")
ok("对 G01 下单成功", st == 200 and o3.get("status") == "pendingPay", (st, o3.get("status")))
st, p = call(u1, "POST", "/api/orders/%s/pay" % oid3, {"method": "alipay"})
p3 = d(p) or {}
ok("支付宝（模拟）支付成功 → 待面交", st == 200 and (p3.get("order") or {}).get("status") == "pendingMeet",
   (st, (p3.get("order") or {}).get("status")))

st, p = call(u1, "POST", "/api/orders/%s/confirm" % oid3, {})
c3 = d(p) or {}
ok("买家单方确认 → 待收货（未完成）", st == 200 and c3.get("status") == "pendingReceive"
   and c3.get("buyerOk") is True and c3.get("sellerOk") is False, (st, c3.get("status")))
ok("单方确认阶段不写 settledAt（还没放款）", not c3.get("settledAt"), c3.get("settledAt"))

st, p = call(u1, "POST", "/api/orders/%s/cancel" % oid3, {"reason": "不想要了"})
ok("待收货（一方已确认）后取消 → 409 不允许直接取消", st == 409, (st, p.get("message")))
st, p = call(u1, "GET", "/api/orders/%s" % oid3)
chk = d(p) or {}
ok("被拒后订单仍为待收货、未退款", chk.get("status") == "pendingReceive" and chk.get("refunded") is False,
   (chk.get("status"), chk.get("refunded")))
st, p = call(u1, "GET", "/api/orders/%s/payments" % oid3)
pl3 = d(p) or []
ok("单方确认阶段流水仍为 success（托管中）", len(pl3) == 1 and pl3[0].get("status") == "success"
   and not pl3[0].get("settledAt"), pl3)

st, p = call(u2, "POST", "/api/orders/%s/confirm" % oid3, {})
d3 = d(p) or {}
ok("卖家也确认 → 已完成", st == 200 and d3.get("status") == "done", (st, d3.get("status")))
ok("完成时写 settledAt（模拟放款时间）", bool(d3.get("settledAt")), d3.get("settledAt"))
st, p = call(u1, "GET", "/api/orders/%s/payments" % oid3)
pl3 = d(p) or []
settled = [x for x in pl3 if x.get("status") == "settled"]
ok("支付流水转「已模拟放款给卖家」", len(settled) == 1
   and settled[0].get("statusLabel") == "已模拟放款给卖家" and bool(settled[0].get("settledAt")), pl3)
ok("卖家收到模拟放款通知", "放款" in notices_text(u2) or "结算" in notices_text(u2))
ok("买家收到完成放款通知", "放款" in notices_text(u1))

# ---------- 7. 支付超时窗口 ----------
print("\n[7] 支付超时窗口（30 分钟）")
st, p = call(u5, "POST", "/api/orders", {"goodsId": "G04", "meetPlace": "图书馆一楼大厅", "meetAt": MEET_AT})
o4 = d(p) or {}
oid4 = o4.get("id")
ok("U05 对 G04 下单 → 待付款", st == 200 and o4.get("status") == "pendingPay", (st, o4.get("status")))
va.query("UPDATE tongchuangji.orders SET created_at=DATE_SUB(NOW(), INTERVAL 60 MINUTE) WHERE id='%s';" % oid4)
st, p = call(u5, "POST", "/api/orders/%s/pay" % oid4, {"method": "campus"})
ok("超过支付时限的订单付款 → 409 且提示支付时限", st == 409 and "支付时限" in (p.get("message") or ""),
   (st, p.get("message")))
st, p = call(u5, "GET", "/api/orders/%s/payments" % oid4)
ok("超时拒付不写支付流水", st == 200 and (d(p) or []) == [], d(p))
st, p = call(u5, "GET", "/api/orders/%s" % oid4)
ok("超时拒付后订单仍待付款、未托管", (d(p) or {}).get("status") == "pendingPay"
   and (d(p) or {}).get("escrowed") is False, (d(p) or {}).get("status"))

# ---------- 8. 种子流水与历史订单核对 ----------
print("\n[8] 种子支付流水与历史订单")
st, p = call(u1, "GET", "/api/orders/O04")
s4 = d(p) or {}
ok("种子 O04 已完成并有 settledAt / payMethod=campus",
   s4.get("status") == "done" and bool(s4.get("settledAt")) and s4.get("payMethod") == "campus"
   and s4.get("payMethodLabel") == "校园卡（模拟）",
   (s4.get("status"), s4.get("settledAt"), s4.get("payMethod")))
st, p = call(u1, "GET", "/api/orders/O04/payments")
pl4 = d(p) or []
ok("种子 O04 流水为已模拟放款（1 条）", len(pl4) == 1 and pl4[0].get("status") == "settled"
   and bool(pl4[0].get("settledAt")), pl4)
st, p = call(u1, "GET", "/api/orders/O02/payments")
pl2 = d(p) or []
ok("种子 O02 流水为托管中（1 条，微信模拟）", len(pl2) == 1 and pl2[0].get("status") == "success"
   and pl2[0].get("methodLabel") == "微信（模拟）", pl2)
st, p = call(u1, "GET", "/api/orders/O03/payments")
pl3s = d(p) or []
ok("种子 O03 流水为托管中（1 条，支付宝模拟）", len(pl3s) == 1 and pl3s[0].get("status") == "success"
   and pl3s[0].get("methodLabel") == "支付宝（模拟）", pl3s)
st, p = call(u5, "GET", "/api/orders/O05/payments")
pl5 = d(p) or []
ok("种子 O05 卖家 U01 / 买家 U05 均可查流水（1 条 success）", st == 200 and len(pl5) == 1
   and pl5[0].get("status") == "success", (st, pl5))

print("\n=========================================")
print("通过 %d 项，失败 %d 项" % (PASS, FAIL))
if FAIL:
    print("失败清单：见上方 [FAIL]")
print("=========================================")
sys.exit(1 if FAIL else 0)
