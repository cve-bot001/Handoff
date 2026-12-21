#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
同窗集 · 后端接口冒烟测试（替代早期 bash+curl 版本）

为什么改成 Python：
  本机 bash 缺 coreutils（ls/head/tail 都没有），curl 又是原生 Windows 版，
  路径一会儿 MSYS 一会儿 Windows，脚本里到处是弯路。用 Python 的
  http.cookiejar 管会话反而最直白：cookie 自动跟着走，断言可以写清楚。

它验的是「口径」，不是「能跑」：
  * 访客能浏览商品，但不能读私聊（S01）
  * 0 元必须显示成 ¥0（G15），未录入信誉必须是 null 而不是 0（U04）
  * 验证码过期与验证码填错是两种不同的拒绝理由（P01 明令不许压平）
  * 支付失败必须是 402 + 请求号（Q09），不是 200 加一句「失败」
  * 任何响应体里都不许出现 password_hash
  * 未认证用户发布/私聊被服务端拒绝（BR01）—— 不靠前端藏按钮

用法： python 系统实现/tools/smoke_api.py [base_url]
"""
import json
import re
import sys
from datetime import datetime, timedelta
import urllib.error
import urllib.request
import http.cookiejar

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8081"
MEET_AT = (datetime.now() + timedelta(hours=3)).strftime("%Y-%m-%d %H:%M")

PASS, FAIL = [], []


def client():
    """每个 client 一个独立会话（cookie jar），用它来模拟「另一个浏览器」。

    ProxyHandler({}) 是必须的：当前环境会注入 HTTP_PROXY/HTTPS_PROXY（WorkBuddy 内部代理），
    它会把发往 127.0.0.1 的请求也拦下来返回 502 —— 表现为「全部接口都 502」的假故障。
    """
    jar = http.cookiejar.CookieJar()
    return urllib.request.build_opener(
        urllib.request.ProxyHandler({}),
        urllib.request.HTTPCookieProcessor(jar))


def call(op, method, path, body=None, raw=False):
    """返回 (status, payload_dict_or_text)。HTTP 4xx/5xx 也照常返回，不当异常。"""
    data = None
    headers = {"Accept": "application/json"}
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        headers["Content-Type"] = "application/json;charset=UTF-8"
    req = urllib.request.Request(BASE + path, data=data, headers=headers, method=method)
    try:
        with op.open(req) as r:
            text = r.read().decode("utf-8", "replace")
            status = r.status
    except urllib.error.HTTPError as e:
        text = e.read().decode("utf-8", "replace")
        status = e.code
    if raw:
        return status, text
    try:
        return status, json.loads(text)
    except Exception:
        return status, {"_raw": text}


def check(name, cond, detail=""):
    (PASS if cond else FAIL).append(name)
    print(("  [PASS] " if cond else "  [FAIL] ") + name + (("  -> " + str(detail)) if detail else ""))


def data_of(payload):
    return payload.get("data") if isinstance(payload, dict) else None


def main():
    print("== 同窗集接口冒烟 ==")
    print("base:", BASE)

    # ---------- 0. 健康 ----------
    print("\n[0] 服务健康")
    st, p = call(client(), "GET", "/api/health")
    check("health 200 且 code=0", st == 200 and p.get("code") == 0, st)

    # ---------- 1. 访客（S01：不进登录也能浏览） ----------
    print("\n[1] 访客可读 / 不可读")
    guest = client()
    st, p = call(guest, "GET", "/api/goods?status=onSale&size=50")
    items = data_of(p).get("items", []) if st == 200 else []
    check("访客 GET /api/goods 200", st == 200, st)
    check("访客看得到在售商品", len(items) > 0, len(items))

    st, p = call(guest, "GET", "/api/goods/G15")
    card = data_of(p).get("card", {}) if st == 200 else {}
    check("G15 详情 200", st == 200, st)
    check("0 元显示为 ¥0（不是空、不是 0）", card.get("priceText") == "¥0", card.get("priceText"))

    st, p = call(guest, "GET", "/api/meta/categories")
    cats = data_of(p) if st == 200 else []
    check("访客 GET /api/meta/categories 200 且 3 个分类", st == 200 and len(cats) == 3, len(cats) if cats else st)

    st, p = call(guest, "GET", "/api/conversations")
    check("访客读私聊被拒 401", st == 401, st)
    st, p = call(guest, "GET", "/api/me")
    check("访客读个人中心被拒 401", st == 401, st)
    st, p = call(guest, "POST", "/api/goods", {"title": "x", "cat": "CAT-BOOK", "tag": "高数",
                                               "price": 1, "description": "12345", "fields": {}})
    check("访客发布被拒 401（先要身份，再谈参数对不对）", st == 401, st)
    st, p = call(guest, "POST", "/api/goods", {"title": "访客发的一条合法标题", "cat": "CAT-BOOK", "tag": "高数",
                                               "price": 1, "description": "参数全都合法，但没登录"})
    check("访客用合法参数发布也照样 401", st == 401, st)

    # ---------- 2. 密码登录与注册（验证码登录已按 cave 2026-10-19 的要求整体移除） ----------
    print("\n[2] 密码登录")
    u = client()
    PHONE = "13812340000"          # U01 林晚
    st, p = call(u, "POST", "/api/auth/login", {"phone": PHONE, "password": "123456"})
    me = data_of(p) or {}
    check("密码登录 200 且是 U01", st == 200 and me.get("id") == "U01", (st, me.get("id")))
    check("登录返回里没有 passwordHash", "passwordHash" not in json.dumps(me, ensure_ascii=False))
    check("带会话再问「我是谁」→ 200", (lambda r: r[0] == 200 and data_of(r[1]).get("id") == "U01")(
        call(u, "GET", "/api/auth/me")))

    st, p = call(u, "POST", "/api/auth/login", {"phone": PHONE, "password": "bad-pass"})
    check("密码错 → 401 且提示不区分「账号不存在/密码错」", st == 401 and "手机号或密码" in p.get("message", ""), st)

    # 已移除的验证码通道必须真的下线：接口不存在（404），不是静默可用
    st, p = call(u, "POST", "/api/auth/code", {"phone": PHONE})
    check("验证码发送接口已下线 → 404", st == 404, st)
    st, p = call(u, "POST", "/api/auth/login-code", {"phone": PHONE, "code": "123456"})
    check("验证码登录接口已下线 → 404", st == 404, st)

    # ---------- 3. 注册 ----------
    print("\n[3] 注册")
    u2 = client()
    import random as _rd
    NEW_PHONE = "139%08d" % _rd.randint(0, 99999999)
    st, p = call(u2, "POST", "/api/auth/register", {"phone": NEW_PHONE, "nickname": "测试同学",
                                                    "campus": "东校区", "password": "123456"})
    nu = data_of(p) or {}
    check("注册成功 → 200 并自动登录", st == 200 and nu.get("id"), (st, nu.get("id")))
    check("新用户未认证", nu.get("verify") == "notVerified", nu.get("verify"))
    check("新用户信誉未录入（null，不是 0）", nu.get("reputation") is None, nu.get("reputation"))
    st, p = call(u2, "POST", "/api/auth/register", {"phone": NEW_PHONE, "nickname": "重复注册",
                                                    "campus": "东校区", "password": "123456"})
    check("同手机号重复注册 → 409", st == 409, st)

    # ---------- 4. 口径：未录入 ≠ 0 ----------
    print("\n[4] 未录入信誉 vs 真实 0 分")
    st, p = call(u, "GET", "/api/users/U04/credit")
    c4 = data_of(p) or {}
    check("U04 信誉 = null（未录入）", st == 200 and c4.get("reputation") is None, c4.get("reputation"))
    check("U04 的说明文案提到「未录入」", "未录入" in (c4.get("note") or ""), c4.get("note"))
    st, p = call(u, "GET", "/api/users/U05/credit")
    c5 = data_of(p) or {}
    check("U05 信誉 = 0（真实的 0，与 null 可区分）", c5.get("reputation") == 0, c5.get("reputation"))

    # ---------- 5. 个人中心聚合 ----------
    print("\n[5] 个人中心")
    st, p = call(u, "GET", "/api/me")
    mv = data_of(p) or {}
    check("GET /api/me 200", st == 200, st)
    # 未读消息 = V01 里 U02 发的 3 条 + V03 里 U04 发的 1 条 = 4（与 V1 底部角标 3+1 一致）
    check("未读消息 = 4（V01 三条 + V03 一条）", mv.get("unreadMessages") == 4, mv.get("unreadMessages"))
    check("未读通知 = 2", mv.get("unreadNotices") == 2, mv.get("unreadNotices"))

    st, p = call(u, "GET", "/api/me/credit", raw=True)
    check("信誉页响应里不含 password_hash / passwordHash",
          ("passwordHash" not in p) and ("password_hash" not in p))

    # ---------- 6. 私聊 ----------
    print("\n[6] 私聊与议价")
    st, p = call(u, "GET", "/api/conversations")
    convs = data_of(p) or []
    check("会话列表 200 且非空", st == 200 and len(convs) > 0, len(convs))
    check("V01 未读 = 3", next((c["unread"] for c in convs if c["id"] == "V01"), None) == 3,
          [c.get("unread") for c in convs])

    st, p = call(u, "GET", "/api/conversations/V01/messages")
    mp = data_of(p) or {}
    check("读消息 200 且拿得到消息", st == 200 and len(mp.get("messages", [])) >= 8, len(mp.get("messages", [])))
    check("议价轮次上限 = 3", mp.get("bargainLimit") == 3, mp.get("bargainLimit"))

    st, p = call(u, "GET", "/api/conversations/V02/messages")
    check("读 V02（U03 的会话）也 200", st == 200, st)
    st, p = call(u, "GET", "/api/conversations/V99/messages")
    check("猜一个不存在的会话 → 404", st == 404, st)

    st, p = call(u, "POST", "/api/conversations/V01/messages", {"text": "冒烟测试：在吗？"})
    check("发消息 200", st == 200 and data_of(p).get("text") == "冒烟测试：在吗？", st)

    st, p = call(u, "POST", "/api/conversations/V02/bargain", {"price": 200})
    check("议价 200", st == 200, st)
    st, p = call(u, "POST", "/api/conversations/V02/bargain", {"price": 30000})
    check("出价高于挂牌价 → 400", st == 400, st)

    # ---------- 7. 下单 → 模拟支付 ----------
    print("\n[7] 下单与模拟支付")
    st, p = call(u, "POST", "/api/orders", {"goodsId": "G05", "meetPlace": "三食堂门口", "meetAt": MEET_AT})
    o = data_of(p) or {}
    oid = o.get("id")
    check("对 G05 下单 200", st == 200 and o.get("status") == "pendingPay", (st, o.get("status")))
    check("订单 role 由服务端算出（buyer）", o.get("role") == "buyer", o.get("role"))
    check("未托管时联系方式是脱敏的", "****" in (o.get("contactPhone") or ""), o.get("contactPhone"))

    st, p = call(u, "POST", "/api/orders", {"goodsId": "G05", "meetPlace": "三食堂门口", "meetAt": MEET_AT})
    check("同一商品第二笔订单被拒 409（Q06）", st == 409, st)

    st, p = call(u, "POST", "/api/orders/%s/pay" % oid, {"method": "campus"})
    paid = data_of(p) or {}
    check("模拟支付成功 200", st == 200 and paid.get("success") is True, (st, paid.get("success")))
    check("支付成功后有请求号", bool(paid.get("requestNo")), paid.get("requestNo"))
    check("支付成功 → 待面交且资金托管",
          paid["order"]["status"] == "pendingMeet" and paid["order"]["escrowed"] is True,
          (paid["order"]["status"], paid["order"]["escrowed"]))
    check("托管后联系方式变为完整号码",
          "****" not in (paid["order"].get("contactPhone") or ""), paid["order"].get("contactPhone"))

    st, p = call(u, "POST", "/api/orders/%s/pay" % oid, {"method": "campus"})
    check("重复支付同一笔 → 409", st == 409, st)

    # 失败路径：商品 G01（U02 的），下单后用 mock_fail 支付
    st, p = call(u, "POST", "/api/orders", {"goodsId": "G01", "meetPlace": "图书馆一楼大厅", "meetAt": MEET_AT})
    oid2 = (data_of(p) or {}).get("id")
    st, p = call(u, "POST", "/api/orders/%s/pay" % oid2, {"method": "mock_fail"})
    fail = data_of(p) or {}
    check("模拟支付失败 → HTTP 402（不是 200）", st == 402, st)
    check("失败回执带请求号", bool(fail.get("requestNo")), fail.get("requestNo"))
    check("失败后订单原地不动（仍是待付款）", (fail.get("order") or {}).get("status") == "pendingPay",
          (fail.get("order") or {}).get("status"))
    check("失败给的是原因，不是「操作失败」", bool(fail.get("failReason")), fail.get("failReason"))

    st, p = call(u, "POST", "/api/orders/%s/pay" % oid2, {"method": "campus"})
    check("失败后换通道重试 200", st == 200, st)

    # 单方确认 ≠ 完成
    st, p = call(u, "POST", "/api/orders/%s/confirm" % oid, {})
    after = data_of(p) or {}
    check("单方确认后进入待收货（不是直接完成）",
          after.get("status") == "pendingReceive", after.get("status"))
    check("待收货状态点名「是谁还没确认」", bool(after.get("pendingHint")), after.get("pendingHint"))
    st, p = call(u, "POST", "/api/orders/%s/confirm" % oid, {})
    check("同一方重复确认被拒 409", st == 409, st)

    st, p = call(u, "POST", "/api/orders/%s/cancel" % oid2, {"reason": "临时有事"})
    check("取消订单 200", st == 200 and data_of(p).get("status") == "canceled", st)
    st, p = call(u, "GET", "/api/goods/G01")
    check("取消后商品回到在售", data_of(p)["card"]["status"] == "onSale", data_of(p)["card"]["status"])

    st, p = call(u, "GET", "/api/orders")
    check("订单列表 200 且非空", st == 200 and len(data_of(p) or []) > 0, len(data_of(p) or []))

    # 越权：猜别人的订单号
    st, p = call(guest, "GET", "/api/orders/O01")
    check("访客读订单 401", st == 401, st)

    # ---------- 8. 发布 / 收藏 / 求购 ----------
    print("\n[8] 发布 / 收藏 / 求购")
    st, p = call(u, "POST", "/api/goods", {
        "title": "冒烟测试商品别当真", "cat": "CAT-BOOK", "tag": "高数",
        "price": 0, "description": "这是冒烟脚本发的，跑完会被清库", "fields": {"isbn": "978-0-0000-0000-0"}})
    pub = data_of(p) or {}
    check("发布商品 200", st == 200, st)
    check("0 元商品 priceText 仍是 ¥0", (pub.get("card") or {}).get("priceText") == "¥0",
          (pub.get("card") or {}).get("priceText"))

    st, p = call(u, "POST", "/api/goods", {
        "title": "标签不对的商品", "cat": "CAT-BOOK", "tag": "不是这个分类的标签",
        "price": 1, "description": "应当被拒绝", "fields": {}})
    check("跨分类标签被拒 400", st == 400, st)

    st, p = call(u, "POST", "/api/goods", {
        "title": "字段不对", "cat": "CAT-BOOK", "tag": "高数",
        "price": 1, "description": "提交了别的分类的字段", "fields": {"model": "iPhone"}})
    check("提交不属于本分类的字段被拒 400", st == 400, st)

    st, p = call(u, "POST", "/api/goods", {"title": "ab", "cat": "CAT-BOOK", "tag": "高数",
                                           "price": 1, "description": "标题太短"})
    check("标题过短被拒 400 且点名字段", st == 400 and isinstance(data_of(p), dict) and "title" in (data_of(p) or {}),
          data_of(p))

    # 种子里 G01 本来就已收藏，所以这里验的是「一次点击翻转一次」，不是某个固定初值
    st, p = call(u, "GET", "/api/goods/G01")
    was_fav = data_of(p).get("favorited")
    st, p = call(u, "POST", "/api/me/favorites/G01", {})
    check("收藏开关翻转一次（原状态 %s）" % was_fav,
          st == 200 and data_of(p).get("favorited") is (not was_fav), data_of(p))
    st, p = call(u, "POST", "/api/me/favorites/G01", {})
    check("再点一次翻回来", st == 200 and data_of(p).get("favorited") is was_fav, data_of(p))

    st, p = call(u, "GET", "/api/me/favorites")
    favs = data_of(p) or []
    check("收藏列表含失效项（G06/G13 保留不消失）",
          any(f.get("status") != "onSale" for f in favs),
          [(f.get("id"), f.get("status")) for f in favs])

    st, p = call(u, "POST", "/api/wants", {"title": "求购：一根网线（冒烟）", "rangeMin": 5, "rangeMax": 15})
    check("发布求购 200", st == 200, st)
    st, p = call(u, "POST", "/api/wants", {"title": "区间反了", "rangeMin": 50, "rangeMax": 5})
    check("求购区间反了被拒 400", st == 400, st)
    st, p = call(guest, "GET", "/api/wants")
    check("访客能看求购广场", st == 200 and len(data_of(p) or []) >= 3, st)

    # ---------- 8.5 商品图上传（BR07 两条路都走一遍） ----------
    print("\n[8.5] 商品图上传与补图")
    import struct
    import zlib as _zl

    def tiny_png():
        def chunk(t, d):
            c = t + d
            return struct.pack(">I", len(d)) + c + struct.pack(">I", _zl.crc32(c) & 0xFFFFFFFF)
        raw = b"".join(b"\x00" + b"\x88\x44\x22" * 8 for _ in range(8))
        return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 8, 8, 8, 2, 0, 0, 0))
                + chunk(b"IDAT", _zl.compress(raw)) + chunk(b"IEND", b""))

    BND = "tcjsmoke"

    def upload_png(opener):
        body = (("--" + BND + '\r\nContent-Disposition: form-data; name="file"; filename="t.png"\r\n'
                 "Content-Type: image/png\r\n\r\n").encode() + tiny_png()
                + ("\r\n--" + BND + "--\r\n").encode())
        req = urllib.request.Request(BASE + "/api/uploads", data=body, headers={
            "Accept": "application/json", "Content-Type": "multipart/form-data; boundary=" + BND})
        try:
            with opener.open(req) as r:
                return r.status, json.loads(r.read().decode())
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read().decode() or "{}")

    st, p = upload_png(u)
    url1 = (data_of(p) or {}).get("url")
    check("上传图片 200 且落在 /uploads/g/", st == 200 and (url1 or "").startswith("/uploads/g/"), (st, url1))

    img_ok = False
    if url1:
        try:
            with u.open(BASE + url1) as r:
                img_ok = r.status == 200 and r.headers.get("Content-Type", "").startswith("image/")
        except Exception:
            img_ok = False
    check("上传的图片能通过 /uploads/ 访问（静态托管真生效）", img_ok)

    st, p = call(u, "POST", "/api/goods", {"title": "带实拍图的冒烟商品", "cat": "CAT-DIGI", "tag": "电脑配件",
                                           "price": 66, "description": "带图发布应直接在售", "images": [url1]})
    card = (data_of(p) or {}).get("card") or {}
    check("带图发布 → 直接在售且图挂上",
          st == 200 and card.get("status") == "onSale" and card.get("images") == [url1],
          (st, card.get("status"), card.get("images")))
    check("卡片带卖家信誉（U01 应为 78，不是 null 也不是 0）", card.get("sellerRep") == 78, card.get("sellerRep"))

    st, p = call(u, "POST", "/api/goods", {"title": "无图发布的冒烟商品", "cat": "CAT-BOOK", "tag": "英语",
                                           "price": 12, "description": "无图应进待补图（BR07）"})
    card2 = (data_of(p) or {}).get("card") or {}
    check("无图发布 → needPhoto 且剩 72 小时",
          st == 200 and card2.get("status") == "needPhoto" and card2.get("photoLeft") == 72,
          (st, card2.get("status"), card2.get("photoLeft")))

    st, p = call(u, "POST", "/api/goods/%s/images" % card2.get("id"), {"images": [url1]})
    card3 = (data_of(p) or {}).get("card") or {}
    check("补图后自动回「在售」且图挂上",
          st == 200 and card3.get("status") == "onSale" and card3.get("images") == [url1],
          (st, card3.get("status"), card3.get("images")))

    st, p = call(u, "POST", "/api/goods", {"title": "路径注入的冒烟商品", "cat": "CAT-BOOK", "tag": "英语",
                                           "price": 9, "description": "images 塞非法路径应被拒",
                                           "images": ["../../etc/passwd"]})
    check("images 塞非法路径被拒 400", st == 400, (st, p.get("message")))

    # ---------- 9. BR01：未认证用户被服务端拦住 ----------
    print("\n[9] 未认证用户（U04 陈屿）被拦")
    ux = client()
    st, p = call(ux, "POST", "/api/auth/login", {"phone": "15112348802", "password": "123456"})
    check("U04 密码登录 200（未认证也能登录）", st == 200 and data_of(p).get("verify") == "notVerified", st)
    st, p = call(ux, "POST", "/api/goods", {"title": "未认证还想发布", "cat": "CAT-BOOK", "tag": "高数",
                                            "price": 1, "description": "应当被 403 拒绝"})
    check("未认证发布被拒 403（不靠前端藏按钮）", st == 403, (st, p.get("message")))
    st, p = call(ux, "POST", "/api/conversations/V03/messages", {"text": "未认证还想私聊"})
    check("未认证私聊被拒 403", st == 403, st)
    st, p = call(ux, "POST", "/api/auth/verify", {"studentNo": "20231234", "grade": "2023 级", "major": "软件工程"})
    check("完成认证 200 且变成 verified", st == 200 and data_of(p).get("verify") == "verified", st)
    st, p = call(ux, "POST", "/api/goods", {"title": "认证后就能发布了", "cat": "CAT-BOOK", "tag": "高数",
                                            "price": 1, "description": "这条是认证后发的"})
    check("认证后发布 200", st == 200, st)

    # ---------- 10. 收尾 ----------
    print("\n[10] 退出登录")
    st, p = call(u, "POST", "/api/auth/logout", {})
    check("退出登录 200", st == 200, st)
    st, p = call(u, "GET", "/api/me")
    check("退出后读个人中心 401", st == 401, st)

    print("\n=========================================")
    print("通过 %d 项，失败 %d 项" % (len(PASS), len(FAIL)))
    if FAIL:
        print("失败清单：")
        for f in FAIL:
            print("  - " + f)
        # 最容易被误判成「产品坏了」的其实是数据残留，这里点明一次。
        print("\n提示：本脚本会改数据（下单／发消息／发布／认证），只应在初始种子上跑。")
        print("      如果你刚跑过它或端到端而没复位，上面多数红项是数据残留，不是产品问题。")
        print("      一条命令复位再验：  python tools/verify_all.py")
    print("=========================================")
    return 1 if FAIL else 0


if __name__ == "__main__":
    sys.exit(main())
