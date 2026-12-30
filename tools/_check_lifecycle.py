#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""交易与审核闭环 · 专项验证（平台审核 → 上架展示 → 下单占用 → 确定面交 → 完成/超时）。

覆盖：
  1) 平台审核闭环：风控命中 → pendingReview（公开详情 404、不进搜索）→ 管理员通过 → 在售可搜到；
     管理员驳回 → 下架 + 原因 + 通知；卖家修改被驳回商品 → 自动重新送审 → 再通过 → 上架；
     正常商品直接上架 → 下架从搜索消失 → 重新上架恢复。
  2) 下单占用（Q06 / S25 / BR04）：面交地点必须选公共地点、时间必须是未来；下单后商品变已预订、
     通知卖家；第二个人下单 409「已被预订」；并发 4 人抢同一件商品只有 1 单成功；取消后释放回在售。
  3) 确定面交（P13 / S26 / BR10）：支付后待面交 → 单方确认进入待收货 → 已确认方「提醒对方」发通知；
     未确认方不能提醒；双方确认 → 已完成 + 商品已售出（不可再上架）+ 模拟放款。
  4) BR10：待面交超过约定面交时间 24 小时双方均未确认 → 定时任务自动取消、模拟退款、商品回在售、通知双方。

用法： python tools/_check_lifecycle.py [base_url]
会先复位数据库（与 verify_all 共用 reset_db），会改数据。
"""
import http.cookiejar
import importlib.util
import json
import os
import sys
from check_photo import upload
import threading
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta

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
        with op.open(req, timeout=15) as r:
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


def publish(op, title, cat, tag, price, desc, images=None):
    body = {"title": title, "cat": cat, "tag": tag, "price": price, "description": desc, "fields": {}}
    if images is not None:
        body["images"] = images
    return call(op, "POST", "/api/goods", body)


for _ in range(30):
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(
                BASE + "/api/health", timeout=2) as r:
            if r.status == 200:
                break
    except Exception:
        time.sleep(1)

print("== 交易与审核闭环专项 ==")
print("base:", BASE)

guest = client()
u1, st, p = login("13812340000")
ok("卖家 U01 登录 200", st == 200 and (d(p) or {}).get("id") == "U01", st)
u2, st, p = login("13912342210")
ok("买家 U02 登录 200", st == 200 and (d(p) or {}).get("id") == "U02", st)
u3, st, p = login("13712345531")
ok("买家 U03 登录 200", st == 200 and (d(p) or {}).get("id") == "U03", st)
u5, st, p = login("13612340000")
ok("买家 U05 登录 200", st == 200 and (d(p) or {}).get("id") == "U05", st)
u6, st, p = login("13512343367")
ok("买家 U06 登录 200", st == 200 and (d(p) or {}).get("id") == "U06", st)
admin, st, p = login("13000000000")
ok("管理员 A01 登录 200", st == 200 and (d(p) or {}).get("id") == "A01", st)

# ============================================================
print("\n[1] 平台审核闭环：风控命中 → 待审核 → 通过 / 驳回 → 修改复审")
st, p = publish(u1, "高数论文代写包过", "CAT-BOOK", "高数", 30,
                "专业代写，保证包过，先付定金", [upload(u1, BASE)])
g1 = (d(p) or {}).get("card") or {}
gid1 = g1.get("id")
ok("发布命中违规词 → pendingReview 且带风控原因",
   st == 200 and g1.get("status") == "pendingReview" and "违规关键词" in (g1.get("auditNote") or ""),
   (st, g1.get("status"), g1.get("auditNote")))

st, p = call(guest, "GET", "/api/goods/%s" % gid1)
ok("待审核商品：公开详情 → 404（不能猜编号绕过审核）", st == 404, (st, p.get("message")))
st, p = call(u1, "GET", "/api/goods/%s" % gid1)
ok("待审核商品：卖家本人可查看详情（我的发布/自己点开）",
   st == 200 and (d(p) or {}).get("card", {}).get("status") == "pendingReview", (st, p.get("message")))
st, p = call(guest, "GET", "/api/goods?q=" + urllib.request.quote("代写"))
ok("待审核商品不进公开搜索", st == 200 and all(x.get("id") != gid1 for x in (d(p) or {}).get("items", [])),
   (d(p) or {}).get("total"))
st, p = call(admin, "GET", "/api/admin/todos")
ok("待审核商品进入管理端待办台",
   any(g.get("id") == gid1 for g in ((d(p) or {}).get("pendingGoods") or [])),
   [g.get("id") for g in ((d(p) or {}).get("pendingGoods") or [])])

st, p = call(admin, "POST", "/api/admin/goods/%s/review" % gid1, {"approve": True})
ok("管理员审核通过 → 200", st == 200, (st, p.get("message")))
ok("审核结果通知卖家（含「通过审核」）", "通过审核" in notices_text(u1))
st, p = call(guest, "GET", "/api/goods/%s" % gid1)
ok("通过后公开详情可见且为 onSale", st == 200 and (d(p) or {}).get("card", {}).get("status") == "onSale",
   (st, (d(p) or {}).get("card", {}).get("status")))
st, p = call(guest, "GET", "/api/goods?q=" + urllib.request.quote("代写"))
ok("通过后商品出现在公开搜索（上架展示）",
   st == 200 and any(x.get("id") == gid1 for x in (d(p) or {}).get("items", [])),
   (d(p) or {}).get("total"))

# 驳回 → 修改 → 自动重新送审 → 再通过
tablet_image = upload(u1, BASE)
st, p = publish(u1, "平板电脑白菜价出", "CAT-DIGI", "平板", 1,
                "正常描述，价格异常低应该进审核", [tablet_image])
g2 = (d(p) or {}).get("card") or {}
gid2 = g2.get("id")
ok("异常低价发布 → pendingReview 且原因含价格显著低于同类",
   st == 200 and g2.get("status") == "pendingReview" and "价格显著低于同类" in (g2.get("auditNote") or ""),
   (st, g2.get("status"), g2.get("auditNote")))
st, p = call(admin, "POST", "/api/admin/goods/%s/review" % gid2,
             {"approve": False, "reason": "价格与描述不符，请修改后重新提交"})
ok("管理员驳回 → 200", st == 200, (st, p.get("message")))
ok("驳回结果通知卖家（含「未通过审核」与原因）",
   "未通过审核" in notices_text(u1) and "价格与描述不符" in notices_text(u1))
st, p = call(guest, "GET", "/api/goods/%s" % gid2)
c2 = (d(p) or {}).get("card") or {}
ok("驳回后商品为 offShelf 且保留驳回原因",
   st == 200 and c2.get("status") == "offShelf" and "价格与描述不符" in (c2.get("auditNote") or ""),
   (st, c2.get("status"), c2.get("auditNote")))
st, p = call(guest, "GET", "/api/goods?q=" + urllib.request.quote("白菜价"))
ok("被驳回商品不在公开搜索", st == 200 and all(x.get("id") != gid2 for x in (d(p) or {}).get("items", [])),
   (d(p) or {}).get("total"))

st, p = call(u1, "PUT", "/api/goods/%s" % gid2, {
    "title": "平板电脑低价转让", "tag": "平板", "price": 800,
    "description": "自用平板成色良好，有实物图，可当面验货", "images": [tablet_image], "fields": {}})
e2 = (d(p) or {}).get("card") or {}
ok("卖家修改被驳回商品 → 自动重新进入待审核（驳回→修改→复审闭环）",
   st == 200 and e2.get("status") == "pendingReview" and "修改后待重新审核" in (e2.get("auditNote") or ""),
   (st, e2.get("status"), e2.get("auditNote")))
st, p = call(admin, "GET", "/api/admin/todos")
ok("修改后的商品重新出现在管理端待办台",
   any(g.get("id") == gid2 for g in ((d(p) or {}).get("pendingGoods") or [])),
   [g.get("id") for g in ((d(p) or {}).get("pendingGoods") or [])])
st, p = call(admin, "POST", "/api/admin/goods/%s/review" % gid2, {"approve": True})
ok("复审通过 → 200", st == 200, (st, p.get("message")))
st, p = call(guest, "GET", "/api/goods?q=" + urllib.request.quote("低价转让"))
ok("复审通过后商品出现在公开搜索", st == 200 and any(x.get("id") == gid2 for x in (d(p) or {}).get("items", [])),
   (d(p) or {}).get("total"))

# 正常商品直接上架 / 下架 / 重新上架
st, p = publish(u1, "考研数学复习全书", "CAT-BOOK", "考研", 40,
                "复习全书九成新，少量笔记，可面交", [upload(u1, BASE)])
g3 = (d(p) or {}).get("card") or {}
gid3 = g3.get("id")
ok("正常商品（有图）直接 onSale", st == 200 and g3.get("status") == "onSale", (st, g3.get("status")))
st, p = call(guest, "GET", "/api/goods?q=" + urllib.request.quote("复习全书"))
ok("上架后在公开搜索可见", st == 200 and any(x.get("id") == gid3 for x in (d(p) or {}).get("items", [])),
   (d(p) or {}).get("total"))
st, p = call(u1, "POST", "/api/goods/%s/status" % gid3, {"status": "offShelf"})
ok("卖家下架 → 200 且 offShelf", st == 200 and (d(p) or {}).get("card", {}).get("status") == "offShelf",
   (st, (d(p) or {}).get("card", {}).get("status")))
st, p = call(guest, "GET", "/api/goods?q=" + urllib.request.quote("复习全书"))
ok("下架后从公开搜索消失", st == 200 and all(x.get("id") != gid3 for x in (d(p) or {}).get("items", [])),
   (d(p) or {}).get("total"))
st, p = call(u1, "POST", "/api/goods/%s/status" % gid3, {"status": "onSale"})
ok("卖家重新上架（无驳回原因）→ 直接 onSale", st == 200 and (d(p) or {}).get("card", {}).get("status") == "onSale",
   (st, (d(p) or {}).get("card", {}).get("status")))

# ============================================================
print("\n[2] 下单占用：公共地点 + 未来时间 + 原子占用 + 并发只成一单")
st, p = call(u2, "POST", "/api/orders", {"goodsId": gid3, "meetPlace": "随便哪里都行", "meetAt": MEET_AT})
ok("面交地点不在公共地点白名单 → 400（BR04）", st == 400 and "公共地点" in (p.get("message") or ""),
   (st, p.get("message")))
st, p = call(u2, "POST", "/api/orders", {"goodsId": gid3, "meetPlace": "图书馆一楼大厅", "meetAt": "2020-01-01 10:00"})
ok("面交时间早于当前时间 → 400", st == 400 and "晚于当前时间" in (p.get("message") or ""),
   (st, p.get("message")))
st, p = call(u2, "POST", "/api/orders", {"goodsId": gid3, "meetPlace": "图书馆一楼大厅", "meetAt": "明天下午"})
ok("面交时间格式不对 → 400", st == 400 and "格式" in (p.get("message") or ""), (st, p.get("message")))
st, p = call(u2, "POST", "/api/orders", {"goodsId": gid3, "meetPlace": "图书馆一楼大厅"})
ok("缺少面交时间 → 400", st == 400, (st, p.get("message")))

st, p = call(u2, "POST", "/api/orders", {"goodsId": gid3, "meetPlace": "图书馆一楼大厅", "meetAt": MEET_AT})
o1 = d(p) or {}
oid1 = o1.get("id")
ok("合法下单 → 200 待付款", st == 200 and o1.get("status") == "pendingPay", (st, o1.get("status")))
ok("订单返回面交地点 + 时间（meetPlace 展示 / meetAt 字段）",
   "图书馆一楼大厅" in (o1.get("meetPlace") or "") and bool(o1.get("meetAt")),
   (o1.get("meetPlace"), o1.get("meetAt")))
st, p = call(guest, "GET", "/api/goods/%s" % gid3)
ok("下单即占用：商品变 reserved", st == 200 and (d(p) or {}).get("card", {}).get("status") == "reserved",
   (d(p) or {}).get("card", {}).get("status"))
ok("下单通知卖家（含订单号）", "下了订单" in notices_text(u1) and oid1 in notices_text(u1))

st, p = call(u3, "POST", "/api/orders", {"goodsId": gid3, "meetPlace": "图书馆一楼大厅", "meetAt": MEET_AT})
ok("他人再下单同一件 → 409「已被预订」", st == 409 and "已被预订" in (p.get("message") or ""),
   (st, p.get("message")))

st, p = call(u2, "POST", "/api/orders/%s/cancel" % oid1, {"reason": "改主意了"})
ok("买家取消待付款订单 → 200 canceled", st == 200 and (d(p) or {}).get("status") == "canceled",
   (st, (d(p) or {}).get("status")))
st, p = call(guest, "GET", "/api/goods/%s" % gid3)
ok("取消后商品释放回在售", st == 200 and (d(p) or {}).get("card", {}).get("status") == "onSale",
   (d(p) or {}).get("card", {}).get("status"))

# 并发 4 人抢同一件
st, p = publish(u1, "宿舍护眼台灯", "CAT-DORM", "小家电", 35,
                "宿舍护眼台灯，九成新，功能正常，可当面验货", [upload(u1, BASE)])
g4 = (d(p) or {}).get("card") or {}
gid4 = g4.get("id")
ok("并发测试商品上架成功", st == 200 and g4.get("status") == "onSale", (st, g4.get("status")))
buyers = [u2, u3, u5, u6]
barrier = threading.Barrier(len(buyers))


def race(op):
    barrier.wait()
    st_, p_ = call(op, "POST", "/api/orders", {"goodsId": gid4, "meetPlace": "三食堂门口", "meetAt": MEET_AT})
    return st_, d(p_) or {}


with ThreadPoolExecutor(max_workers=len(buyers)) as ex:
    results = list(ex.map(race, buyers))
codes = sorted(r[0] for r in results)
ok("4 人并发抢同一件商品：只有 1 人下单成功，其余 409",
   codes.count(200) == 1 and codes.count(409) == 3, codes)
active = va.query("USE tongchuangji; SELECT COUNT(*) FROM orders WHERE goods_id='%s' "
                  "AND status IN ('pendingPay','pendingMeet','pendingReceive');" % gid4)
ok("数据库中该商品有效订单只有 1 笔（Q06）", active == "1", active)
st, p = call(guest, "GET", "/api/goods/%s" % gid4)
ok("并发抢单后商品仍为 reserved", st == 200 and (d(p) or {}).get("card", {}).get("status") == "reserved",
   (d(p) or {}).get("card", {}).get("status"))
win_idx = [i for i, r in enumerate(results) if r[0] == 200][0]
win_op = buyers[win_idx]
win_oid = results[win_idx][1].get("id")
st, p = call(win_op, "POST", "/api/orders/%s/cancel" % win_oid, {"reason": "并发测试后取消"})
ok("并发胜出者取消订单 → 200 且商品回在售",
   st == 200 and (d(p) or {}).get("status") == "canceled"
   and (d(call(guest, "GET", "/api/goods/%s" % gid4)[1]) or {}).get("card", {}).get("status") == "onSale",
   st)

# ============================================================
print("\n[3] 确定面交 → 单方确认 → 提醒对方 → 双方确认完成 → 商品已售出")
st, p = call(u3, "POST", "/api/orders", {"goodsId": gid4, "meetPlace": "图书馆一楼大厅", "meetAt": MEET_AT})
o2 = d(p) or {}
oid2 = o2.get("id")
ok("U03 对 gid4 下单成功", st == 200 and o2.get("status") == "pendingPay", (st, o2.get("status")))
st, p = call(u3, "POST", "/api/orders/%s/pay" % oid2, {"method": "campus"})
pay = (d(p) or {}).get("order") or {}
ok("支付成功 → 待面交", st == 200 and pay.get("status") == "pendingMeet", (st, pay.get("status")))

st, p = call(u3, "POST", "/api/orders/%s/confirm" % oid2, {})
c3 = d(p) or {}
ok("买家单方确认 → 待收货且点名卖家未确认",
   st == 200 and c3.get("status") == "pendingReceive" and c3.get("buyerOk") is True
   and c3.get("sellerOk") is False and "还没确认" in (c3.get("pendingHint") or ""),
   (st, c3.get("status"), c3.get("pendingHint")))

st, p = call(u3, "POST", "/api/orders/%s/remind" % oid2, {})
ok("已确认的买家「提醒对方」→ 200", st == 200, (st, p.get("message")))
ok("卖家收到提醒确认通知（含订单号与确认已交付）",
   ("提醒你" in notices_text(u1)) and ("确认已交付" in notices_text(u1)) and (oid2 in notices_text(u1)),
   notices_text(u1)[:120])

st, p = call(u1, "POST", "/api/orders/%s/remind" % oid2, {})
ok("未确认的一方不能提醒对方 → 409", st == 409 and "还没有确认" in (p.get("message") or ""),
   (st, p.get("message")))

st, p = call(u1, "POST", "/api/orders/%s/confirm" % oid2, {})
d3 = d(p) or {}
ok("卖家确认 → 订单已完成且写 settledAt",
   st == 200 and d3.get("status") == "done" and bool(d3.get("settledAt")),
   (st, d3.get("status"), d3.get("settledAt")))
ok("完成时通知卖家模拟放款", "模拟放款" in notices_text(u1) or "结算给卖家" in notices_text(u1))
st, p = call(u3, "GET", "/api/orders/%s/payments" % oid2)
pl = d(p) or []
ok("支付流水转「已模拟放款给卖家」",
   len(pl) == 1 and pl[0].get("status") == "settled", pl)
st, p = call(guest, "GET", "/api/goods/%s" % gid4)
ok("订单完成后商品变「已售出」soldOut（BR06）",
   st == 200 and (d(p) or {}).get("card", {}).get("status") == "soldOut",
   (d(p) or {}).get("card", {}).get("status"))
st, p = call(u1, "POST", "/api/goods/%s/status" % gid4, {"status": "onSale"})
ok("已售出商品不能重新上架 → 409「已售出的商品不能重新上架，请重新发布」",
   st == 409 and "已售出的商品不能重新上架" in (p.get("message") or ""), (st, p.get("message")))
st, p = call(guest, "GET", "/api/goods?q=" + urllib.request.quote("护眼台灯"))
ok("已售出商品不在公开搜索/商品流", st == 200 and all(x.get("id") != gid4 for x in (d(p) or {}).get("items", [])),
   (d(p) or {}).get("total"))
st, p = call(u1, "GET", "/api/me/goods?page=1&size=50")
mine = {g.get("id"): g for g in ((d(p) or {}).get("items") or [])}
ok("卖家「我的发布」里该商品状态为 soldOut（已售出）",
   mine.get(gid4, {}).get("status") == "soldOut", mine.get(gid4, {}).get("status"))

# ============================================================
print("\n[4] BR10：待面交超过约定面交时间 24 小时双方未确认 → 自动取消 + 模拟退款")
st, p = publish(u1, "宿舍收纳小推车", "CAT-DORM", "收纳", 28,
                "宿舍收纳小推车，九成新，功能正常，可当面验货", [upload(u1, BASE)])
g5 = (d(p) or {}).get("card") or {}
gid5 = g5.get("id")
st, p = call(u2, "POST", "/api/orders", {"goodsId": gid5, "meetPlace": "六号楼楼下", "meetAt": MEET_AT})
o5 = d(p) or {}
oid5 = o5.get("id")
ok("BR10 测试单创建成功", st == 200 and o5.get("status") == "pendingPay", (st, o5.get("status")))
st, p = call(u2, "POST", "/api/orders/%s/pay" % oid5, {"method": "wechat"})
ok("BR10 测试单支付成功 → 待面交", st == 200 and (d(p) or {}).get("order", {}).get("status") == "pendingMeet",
   (st, (d(p) or {}).get("order", {}).get("status")))
va.query("UPDATE tongchuangji.orders SET meet_at=DATE_SUB(NOW(), INTERVAL 25 HOUR) WHERE id='%s';" % oid5)
print("  已把 %s 的约定面交时间改到 25 小时前，等定时任务…" % oid5)

deadline = time.time() + 85
final_status = None
while time.time() < deadline:
    time.sleep(2)
    st, p = call(u2, "GET", "/api/orders/%s" % oid5)
    final_status = (d(p) or {}).get("status")
    if final_status == "canceled":
        break
ok("BR10 定时任务把超时未确认订单置为已取消", final_status == "canceled", "实际 %s" % final_status)
st, p = call(u2, "GET", "/api/orders/%s" % oid5)
co = d(p) or {}
ok("取消原因写明「24 小时双方均未确认，系统自动取消」",
   "24 小时" in (co.get("cancelReason") or "") and "自动取消" in (co.get("cancelReason") or ""),
   co.get("cancelReason"))
ok("BR10 自动取消后模拟退款已退回（refunded=true + refundedAt）",
   co.get("refunded") is True and bool(co.get("refundedAt")), (co.get("refunded"), co.get("refundedAt")))
st, p = call(u2, "GET", "/api/orders/%s/payments" % oid5)
pl5 = d(p) or []
ok("BR10 支付流水转「已模拟退款」", len(pl5) == 1 and pl5[0].get("status") == "refunded", pl5)
st, p = call(guest, "GET", "/api/goods/%s" % gid5)
ok("BR10 自动取消后商品释放回在售", st == 200 and (d(p) or {}).get("card", {}).get("status") == "onSale",
   (d(p) or {}).get("card", {}).get("status"))
ok("BR10 买家收到自动取消 + 模拟退款通知",
   "自动取消" in notices_text(u2) and "模拟退款" in notices_text(u2))
ok("BR10 卖家收到自动取消通知", "自动取消" in notices_text(u1) and oid5 in notices_text(u1))

print("\n=========================================")
print("通过 %d 项，失败 %d 项" % (PASS, FAIL))
if FAIL:
    print("失败清单：见上方 [FAIL]")
print("=========================================")
sys.exit(1 if FAIL else 0)
