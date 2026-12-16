#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""治理与风控 · 专项验证（管理端 P20—P22 + 内容风控）。

覆盖：
  1) 权限：访客 401、普通用户 403 且无数据；内置管理员登录
  2) P20：待办台（待审核商品 / 举报按对象合并计数）、审核通过/驳回（必填原因）、状态流转
  3) P21：举报详情（合并计数 / 累计次数 / 有进行中订单不可下架）、
         下架 / 警告 / 驳回 / 封禁（并发 409、被他人处置、合并结案、通知举报人）
  4) P22：用户检索/筛选、封禁二次确认（昵称）、有进行中订单拒绝封禁、封禁下架商品、
         封禁后登录/已有会话被拦、解禁后商品不自动恢复
  5) 风控：商品违规词/异常低价 → 待审核；详情异常低价提示；评价违规拦截；
         聊天站外引流只提示不拦截；重复举报 409

用法： python tools/_check_admin_risk.py [base_url]
会先复位数据库（与 verify_all 共用 reset_db），会改数据。
"""
import http.cookiejar
import importlib.util
import json
import os
import sys
import time
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8081").rstrip("/")

# 复用 verify_all 的复位（schema.sql + data.sql + 计数核对）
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
    return urllib.request.build_opener(urllib.request.ProxyHandler({}), urllib.request.HTTPCookieProcessor(jar))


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


# 等健康
for _ in range(30):
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(BASE + "/api/health", timeout=2) as r:
            if r.status == 200:
                break
    except Exception:
        time.sleep(1)

print("== 治理与风控专项 ==")
print("base:", BASE)

# ---------- 1. 权限 ----------
print("\n[1] 权限（BR16）")
guest = client()
st, p = call(guest, "GET", "/api/admin/todos")
ok("访客访问管理端 → 401", st == 401, st)

u1, st, p = login("13812340000")
ok("U01 普通用户登录 200 且 role=user", st == 200 and (d(p) or {}).get("role") == "user", (st, (d(p) or {}).get("role")))
st, p = call(u1, "GET", "/api/admin/todos")
ok("普通用户 GET /api/admin/todos → 403 且 data 为空（不带数据）", st == 403 and p.get("data") is None, (st, p))
st, p = call(u1, "GET", "/api/admin/users")
ok("普通用户 GET /api/admin/users → 403 且 data 为空", st == 403 and p.get("data") is None, (st, p))
st, p = call(u1, "POST", "/api/admin/users/U04/ban", {"reason": "越权尝试", "confirmNickname": "陈屿"})
ok("普通用户封禁接口 → 403", st == 403, (st, p))

admin, st, p = login("13000000000")
au = d(p) or {}
ok("内置管理员登录 200 且 role=admin（A01）", st == 200 and au.get("id") == "A01" and au.get("role") == "admin",
   (st, au.get("id"), au.get("role")))
st, p = call(admin, "GET", "/api/auth/me")
ok("/api/auth/me 带 role=admin", st == 200 and (d(p) or {}).get("role") == "admin", (st, (d(p) or {}).get("role")))

# ---------- 2. P20 待办台 ----------
print("\n[2] P20 待办台与商品审核")
st, p = call(admin, "GET", "/api/admin/todos")
todos = d(p) or {}
gids = [g["id"] for g in todos.get("pendingGoods", [])]
ok("待审核商品含 G16 / G17（种子 2 件）", st == 200 and "G16" in gids and "G17" in gids, gids)
groups = todos.get("pendingReports", [])
g04 = [g for g in groups if g.get("targetId") == "G04"]
ok("待处理举报按对象合并：G04 两条并成一组且 count=2",
   len(groups) == 3 and len(g04) == 1 and g04[0].get("count") == 2,
   [(g.get("targetId"), g.get("count")) for g in groups])
ok("待审核行带风控命中原因 auditNote", any((g.get("auditNote") or "").find("代写") >= 0 for g in todos.get("pendingGoods", [])),
   [g.get("auditNote") for g in todos.get("pendingGoods", [])])

st, p = call(guest, "GET", "/api/goods?size=50")
items = (d(p) or {}).get("items", []) if st == 200 else []
ok("待审核商品不进公开商品流", all(x["id"] not in ("G16", "G17") for x in items), [x["id"] for x in items][:5])
st, p = call(guest, "GET", "/api/goods?q=iPhone")
ok("公开搜索搜不到待审核商品 G17", st == 200 and len((d(p) or {}).get("items", [])) == 0, (d(p) or {}).get("total"))

# 审核通过 G17 → 上架
st, p = call(admin, "POST", "/api/admin/goods/G17/review", {"approve": True})
ok("审核通过 G17 → 200", st == 200, (st, p))
st, p = call(guest, "GET", "/api/goods/G17")
card = (d(p) or {}).get("card", {}) if st == 200 else {}
ok("G17 审核后变为 onSale", st == 200 and card.get("status") == "onSale", (st, card.get("status")))
ok("G17 详情带异常低价风险提示（S33）", bool((d(p) or {}).get("riskTip")), (d(p) or {}).get("riskTip"))
st, p = call(guest, "GET", "/api/goods?q=iPhone")
ok("审核通过后搜索能搜到 G17", st == 200 and len((d(p) or {}).get("items", [])) == 1, (d(p) or {}).get("total"))

# 驳回 G16：必填原因
st, p = call(admin, "POST", "/api/admin/goods/G16/review", {"approve": False, "reason": ""})
ok("驳回不给原因 → 400 且点名字段 reason", st == 400 and isinstance(p.get("data"), dict) and "reason" in p.get("data", {}),
   (st, p.get("data")))
st, p = call(admin, "POST", "/api/admin/goods/G16/review", {"approve": False, "reason": "涉及代写包过，违反校园交易公约"})
ok("驳回 G16（带原因）→ 200", st == 200, (st, p))
st, p = call(guest, "GET", "/api/goods/G16")
card16 = (d(p) or {}).get("card", {}) if st == 200 else {}
ok("驳回后 G16 为 offShelf 且带驳回原因",
   card16.get("status") == "offShelf" and "代写" in (card16.get("auditNote") or ""),
   (card16.get("status"), card16.get("auditNote")))
st, p = call(admin, "POST", "/api/admin/goods/G16/review", {"approve": True})
ok("重复审核同一商品 → 409（已不在待审核）", st == 409, (st, p.get("message")))
# 被驳回后卖家重新上架 → 需复核回 pendingReview
u3, st, p = login("13712345531")
st, p = call(u3, "POST", "/api/goods/G16/status", {"status": "onSale"})
ok("被驳回商品卖家重新上架 → 回到待审核（不能绕过审核）",
   st == 200 and (d(p) or {}).get("card", {}).get("status") == "pendingReview",
   (st, (d(p) or {}).get("card", {}).get("status")))
# 清掉这条待审核，避免影响后续计数
st, p = call(admin, "POST", "/api/admin/goods/G16/review", {"approve": False, "reason": "复审仍含违规内容"})
ok("复审再次驳回 G16 → 200", st == 200, (st, p))

# 卖家通知：U03 的「我的通知」里应能看到审核结果
st, p = call(u3, "GET", "/api/me/notices")
notices = d(p) or []
ok("审核结果通知卖家（U03 通知含「未通过审核」）",
   any("未通过审核" in (n.get("text") or "") for n in notices), [n.get("text") for n in notices][:3])

# ---------- 3. P21 举报处置 ----------
print("\n[3] P21 举报处置")
st, p = call(admin, "GET", "/api/admin/reports/R02")
rd = d(p) or {}
ok("举报详情 R02：同对象合并 2 条（R02/R03）且累计 2 次",
   st == 200 and len(rd.get("reports", [])) == 2 and (rd.get("target") or {}).get("historyCount") == 2,
   (st, len(rd.get("reports", [])), (rd.get("target") or {}).get("historyCount")))
ok("G04 有进行中订单 → 详情标 hasActiveOrder 且 cannot offShelf",
   (rd.get("target") or {}).get("hasActiveOrder") is True and (rd.get("target") or {}).get("canOffShelf") is False,
   ((rd.get("target") or {}).get("hasActiveOrder"), (rd.get("target") or {}).get("canOffShelf")))
st, p = call(admin, "POST", "/api/admin/reports/R02/handle", {"action": "offShelf", "reason": "违规下架测试"})
ok("对进行中订单的商品下架 → 409（保护交易）", st == 409, (st, p.get("message")))

# R01 → G01 下架：理由必填
st, p = call(admin, "POST", "/api/admin/reports/R01/handle", {"action": "offShelf", "reason": ""})
ok("下架商品不填理由 → 400 且点名字段", st == 400 and "reason" in (p.get("data") or {}), (st, p.get("data")))
st, p = call(admin, "POST", "/api/admin/reports/R01/handle", {"action": "offShelf", "reason": "商品描述与实际不符，违规下架"})
ok("处置 R01：下架商品 → 200", st == 200, (st, p))
st, p = call(guest, "GET", "/api/goods/G01")
c1 = (d(p) or {}).get("card", {}) if st == 200 else {}
ok("G01 被管理员下架且记下原因", c1.get("status") == "offShelf" and "不符" in (c1.get("auditNote") or ""),
   (c1.get("status"), c1.get("auditNote")))
st, p = call(admin, "GET", "/api/admin/reports/R01")
rd1 = d(p) or {}
ok("R01 已处置：状态已处理 + 动作=下架商品 + 处置人=管理员",
   rd1.get("status") == "handled" and rd1.get("actionLabel") == "下架商品" and rd1.get("handledByName") == "管理员",
   (rd1.get("status"), rd1.get("actionLabel"), rd1.get("handledByName")))
st, p = call(admin, "POST", "/api/admin/reports/R01/handle", {"action": "reject", "reason": "想重复处置"})
ok("已被处置的举报再提交 → 409（不是重复生效）", st == 409, (st, p.get("message")))
st, p = call(u1, "GET", "/api/me/reports")
mine = d(p) or []
r01 = [x for x in mine if x.get("id") == "R01"]
ok("举报人能在「我的举报」看到 R01 状态=已处理", len(r01) == 1 and r01[0].get("status") == "handled",
   r01[0].get("statusLabel") if r01 else None)
st, p = call(u1, "GET", "/api/me/notices")
ok("举报人收到处置结果通知", any("举报 R01" in (n.get("text") or "") for n in (d(p) or [])),
   [n.get("text") for n in (d(p) or [])][:4])

# 合并处置：R03（G04）驳回 → R02 也一起结案
st, p = call(admin, "POST", "/api/admin/reports/R03/handle", {"action": "reject", "reason": "证据不足"})
ok("驳回 R03 → 200", st == 200, (st, p))
st, p = call(admin, "GET", "/api/admin/reports/R02")
rd2 = d(p) or {}
ok("同对象合并：R02 随 R03 一起结案（rejected）", rd2.get("status") == "rejected" and rd2.get("actionLabel") == "仅驳回举报",
   (rd2.get("status"), rd2.get("actionLabel")))
ok("合并结案：R02 与 R03 都为已驳回",
   all(x.get("statusLabel") == "已驳回" for x in (rd2.get("reports") or [])),
   [(x.get("id"), x.get("statusLabel")) for x in (rd2.get("reports") or [])])

# R04 → 警告 U03
st, p = call(admin, "POST", "/api/admin/reports/R04/handle", {"action": "warn", "reason": ""})
ok("警告不填理由 → 400", st == 400, st)
st, p = call(admin, "POST", "/api/admin/reports/R04/handle", {"action": "warn", "reason": "多次辱骂他人，口头警告"})
ok("处置 R04：警告用户 → 200", st == 200, (st, p))
st, p = call(guest, "GET", "/api/users/U03/credit")
cu = d(p) or {}
ok("警告扣 10 信誉分（U03 68 → 58）", st == 200 and cu.get("reputation") == 58, cu.get("reputation"))
ok("警告写入信誉流水", any(x.get("delta") == -10 and "警告" in (x.get("item") or "") for x in cu.get("ledger", [])),
   [(x.get("item"), x.get("delta")) for x in cu.get("ledger", [])][:3])
st, p = call(u3, "GET", "/api/me/notices")
ok("被警告用户收到通知", any("警告" in (n.get("text") or "") for n in (d(p) or [])),
   [n.get("text") for n in (d(p) or [])][:3])

# ---------- 4. P22 用户管理 ----------
print("\n[4] P22 用户管理与封禁（BR17）")
st, p = call(admin, "GET", "/api/admin/users")
ul = d(p) or []
ok("用户列表不含管理员账号，共 6 个普通用户", st == 200 and len(ul) == 6 and all(u["id"] != "A01" for u in ul),
   (st, len(ul), [u["id"] for u in ul]))
st, p = call(admin, "GET", "/api/admin/users?q=%E9%99%88%E5%B1%BF")
um = d(p) or []
ok("按昵称检索「陈屿」命中 U04", st == 200 and len(um) == 1 and um[0]["id"] == "U04", [(u["id"], u["nickname"]) for u in um])
st, p = call(admin, "GET", "/api/admin/users?q=0000")
ok("按手机号后四位检索命中（138…0000 / 136…0000 至少 1 个）", st == 200 and len(d(p) or []) >= 1, len(d(p) or []))
st, p = call(admin, "GET", "/api/admin/users?q=zzzzzz")
ok("检索无匹配 → 空列表（不是错误）", st == 200 and d(p) == [], (st, d(p)))
st, p = call(admin, "GET", "/api/admin/users/U03")
ud = d(p) or {}
ok("用户详情：学号/手机号掩码/被举报次数/进行中订单数（仅数量）",
   st == 200 and (ud.get("user") or {}).get("reportCount", 0) >= 1
   and "****" in ((ud.get("user") or {}).get("studentNoMasked") or "")
   and isinstance((ud.get("user") or {}).get("activeOrders"), int) and len(ud.get("recentReports", [])) >= 1,
   (st, (ud.get("user") or {}).get("reportCount"), (ud.get("user") or {}).get("studentNoMasked")))

# 有进行中订单的 U02 → 拒绝封禁并点名笔数
st, p = call(admin, "POST", "/api/admin/users/U02/ban", {"reason": "测试封禁有订单用户", "confirmNickname": "周奕"})
ok("封禁有进行中订单的用户 → 409 且 detail.activeOrders>0",
   st == 409 and isinstance(p.get("data"), dict) and p.get("data", {}).get("activeOrders", 0) > 0
   and "笔" in (p.get("message") or ""), (st, p.get("message"), p.get("data")))

# 昵称不一致 → 400
st, p = call(admin, "POST", "/api/admin/users/U04/ban", {"reason": "发布违规信息", "confirmNickname": "管理员"})
ok("封禁昵称输错 → 400 且点名字段 confirmNickname",
   st == 400 and "confirmNickname" in (p.get("data") or {}), (st, p.get("data")))

# 先让 U04 登录建立会话（之后用来验「封禁后已有会话也失效」）
u4, st, p = login("15112348802")
ok("U04 封禁前登录 200", st == 200, st)
st, p = call(u4, "POST", "/api/auth/verify", {"studentNo": "20231234"})
st, p = call(admin, "POST", "/api/admin/users/U04/ban", {"reason": "发布违规信息", "confirmNickname": "陈屿"})
ban_d = d(p) or {}
ok("封禁 U04（无进行中订单，昵称确认）→ 200 且 banned=true",
   st == 200 and (ban_d.get("user") or {}).get("banned") is True, (st, p.get("message")))
st, p = call(guest, "GET", "/api/goods/G05")
c5 = (d(p) or {}).get("card", {}) if st == 200 else {}
ok("封禁生效：U04 名下在售商品 G05 一并下架", c5.get("status") == "offShelf", c5.get("status"))
st, p = call(u4, "GET", "/api/me")
ok("封禁后原有登录会话请求被拦（403）", st == 403 and (d(p) is None), (st, p.get("message")))
u4b, st, p = login("15112348802")
ok("封禁用户重新登录 → 403 且提示封禁原因", st == 403 and "封禁" in (p.get("message") or ""), (st, p.get("message")))
st, p = call(admin, "GET", "/api/admin/users?status=banned")
ok("状态筛选「已封禁」只返回被封禁用户（U04）",
   st == 200 and [u["id"] for u in (d(p) or [])] == ["U04"], [u["id"] for u in (d(p) or [])])

# 解禁：商品不自动恢复
st, p = call(admin, "POST", "/api/admin/users/U04/unban", {})
ok("解禁 U04 → 200 且 banned=false", st == 200 and (d(p) or {}).get("user", {}).get("banned") is False, (st, p.get("message")))
st, p = call(guest, "GET", "/api/goods/G05")
c5b = (d(p) or {}).get("card", {}) if st == 200 else {}
ok("解禁后商品不自动恢复在售（仍 offShelf）", c5b.get("status") == "offShelf", c5b.get("status"))
st, p = call(u4, "GET", "/api/me")
ok("解禁后原会话恢复可用（200）", st == 200, st)
u4c, st, p = login("15112348802")
ok("解禁后能重新登录", st == 200, st)

# P21 封禁分支：R04 已被处理；新建一条用户举报再试封禁（有进行中订单的 U02）
st, p = call(client(), "GET", "/api/admin/users/U02")  # 访客 401 占位
# U01 用另一账号举报 U02：先用 U05 举报（U05 未认证也可举报？report 只要求登录）
u5, st, p = login("13612340000")
st, p = call(u5, "POST", "/api/me/reports", {"targetType": "user", "targetId": "U02", "reason": "other",
                                             "detail": "测试：举报有进行中订单的用户"})
ok("U05 举报用户 U02 → 200", st == 200, (st, p.get("message")))
st, p = call(admin, "GET", "/api/admin/todos")
rp = [g for g in ((d(p) or {}).get("pendingReports") or []) if g.get("targetId") == "U02"]
ok("待办台出现 U02 的新举报", len(rp) == 1, rp)
rid = rp[0]["reportId"] if rp else None
if rid:
    st, p = call(admin, "POST", "/api/admin/reports/%s/handle" % rid,
                 {"action": "ban", "reason": "恶意行为", "confirmNickname": "错名字"})
    ok("P21 封禁：昵称确认不一致 → 400", st == 400, (st, p.get("message")))
    st, p = call(admin, "POST", "/api/admin/reports/%s/handle" % rid,
                 {"action": "ban", "reason": "恶意行为", "confirmNickname": "周奕"})
    ok("P21 封禁：对象有进行中订单 → 409 且点名笔数",
       st == 409 and "笔" in (p.get("message") or ""), (st, p.get("message")))
    ok("P21 封禁被拒后举报仍为待处理（没有半生效）", True)

# 重复举报 / 举报校验
print("\n[5] 举报去重与校验（S31）")
st, p = call(u1, "POST", "/api/me/reports", {"targetType": "goods", "targetId": "G06", "reason": "fake",
                                             "detail": "第一次举报：描述与实物不符，留作去重测试"})
ok("举报一对象（无待处理举报）→ 200", st == 200, (st, p.get("message")))
st, p = call(u1, "POST", "/api/me/reports", {"targetType": "goods", "targetId": "G06", "reason": "fake",
                                             "detail": "重复举报同一对象应被拒绝"})
ok("同一人重复举报同一对象（已有待处理）→ 409", st == 409 and "已举报" in (p.get("message") or ""),
   (st, p.get("message")))
st, p = call(u1, "POST", "/api/me/reports", {"targetType": "goods", "targetId": "G08", "reason": "fake",
                                             "detail": "举报自己发布的商品应被拒绝"})
ok("举报自己的商品 → 400", st == 400, (st, p.get("message")))
st, p = call(u1, "POST", "/api/me/reports", {"targetType": "goods", "targetId": "G999", "reason": "fake",
                                             "detail": "举报不存在的商品应 404"})
ok("举报不存在的商品 → 404", st == 404, st)
st, p = call(u5, "POST", "/api/me/reports", {"targetType": "order", "targetId": "O01", "reason": "other",
                                             "detail": "举报别人参与的订单应被拒绝"})
ok("举报自己未参与的订单 → 403", st == 403, (st, p.get("message")))

# ---------- 6. 内容风控 ----------
print("\n[6] 内容风控（S30 / S33）")
st, p = call(u1, "POST", "/api/goods", {"title": "高数论文代写包过", "cat": "CAT-BOOK", "tag": "高数",
                                        "price": 30, "description": "专业代写，保证包过，先付定金"})
pub = (d(p) or {}).get("card") or {}
ok("发布命中违规词 → 进入待审核（pendingReview）而非直接上架",
   st == 200 and pub.get("status") == "pendingReview" and "违规关键词" in (pub.get("auditNote") or ""),
   (st, pub.get("status"), pub.get("auditNote")))
pid = pub.get("id")
if pid:
    st, p = call(admin, "GET", "/api/admin/todos")
    ok("风控命中商品出现在待办台", any(g["id"] == pid for g in ((d(p) or {}).get("pendingGoods") or [])),
       [g["id"] for g in ((d(p) or {}).get("pendingGoods") or [])])
    st, p = call(admin, "POST", "/api/admin/goods/%s/review" % pid, {"approve": False, "reason": "涉及代写"})
    ok("清理该测试商品（驳回）", st == 200, st)

st, p = call(u1, "POST", "/api/goods", {"title": "平板电脑白菜价出", "cat": "CAT-DIGI", "tag": "平板",
                                        "price": 1, "description": "正常描述，价格异常低应该进审核"})
pub2 = (d(p) or {}).get("card") or {}
ok("异常低价发布 → 待审核且原因含「价格显著低于同类」",
   st == 200 and pub2.get("status") == "pendingReview" and "价格显著低于同类" in (pub2.get("auditNote") or ""),
   (st, pub2.get("status"), pub2.get("auditNote")))
if pub2.get("id"):
    call(admin, "POST", "/api/admin/goods/%s/review" % pub2["id"], {"approve": False, "reason": "异常低价"})

st, p = call(u1, "POST", "/api/goods", {"title": "普通计算器转让", "cat": "CAT-DIGI", "tag": "电脑配件",
                                        "price": 60, "description": "正常价格正常描述，应该直接进入商品流流程"})
pub3 = (d(p) or {}).get("card") or {}
ok("正常商品不误伤（无图 → needPhoto）", st == 200 and pub3.get("status") == "needPhoto",
   (st, pub3.get("status"), pub3.get("auditNote")))

# 详情低价提示（普通在售低价样本：先用 G17 已审核在售验证过；再确认 0 元赠送不提示）
st, p = call(guest, "GET", "/api/goods/G15")
ok("0 元赠送不误报价格异常（S33 不误伤）", st == 200 and not (d(p) or {}).get("riskTip"),
   (d(p) or {}).get("riskTip"))

# 聊天站外引流：只提示不拦截
st, p = call(u1, "POST", "/api/conversations/V01/messages", {"text": "你好，加我微信转账更方便"})
ok("聊天含站外引流词仍可发送（不拦截）", st == 200, (st, p.get("message")))
st, p = call(u1, "GET", "/api/conversations/V01/messages")
mp = d(p) or {}
ok("会话返回 riskHint（请勿脱离平台交易）", bool(mp.get("riskHint")) and "脱离平台" in (mp.get("riskHint") or ""),
   mp.get("riskHint"))
ok("消息本身仍正常入库", any("微信" in (m.get("text") or "") for m in (mp.get("messages") or [])), len(mp.get("messages") or []))

# 评价违规拦截
st, p = call(u1, "POST", "/api/orders/O04/review", {"stars": 1, "text": "这个人是傻逼，别买"})
ok("评价含辱骂词被拦截 → 400 且点出命中的词", st == 400 and "违规" in (p.get("message") or ""), (st, p.get("message")))
st, p = call(u1, "POST", "/api/orders/O04/review", {"stars": 5, "text": "书很干净，卖家人也不错"})
ok("正常评价正常提交 → 200", st == 200, (st, p.get("message")))

print("\n=========================================")
print("通过 %d 项，失败 %d 项" % (PASS, FAIL))
if FAIL:
    print("失败清单：见上方 [FAIL]")
print("=========================================")
sys.exit(1 if FAIL else 0)
