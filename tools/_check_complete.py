#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
功能补全专项验证：修改密码 / 求购关闭与编辑 / 审计日志接口与权限。
用法：python tools/_check_complete.py [base_url]
前置：MySQL + Redis + 后端已起；会写库（改密码后改回 123456），跑完建议复位。
"""
import http.cookiejar
import json
import sys
import urllib.error
import urllib.request

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8081").rstrip("/")
U01 = ("13812340000", "123456")
U05 = ("13612340000", "123456")
ADMIN = ("13000000000", "123456")

ok_count = fail_count = 0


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


def opener():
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


def login(phone, password):
    op = opener()
    st, res = call(op, "POST", "/api/auth/login", {"phone": phone, "password": password})
    return op, st, res


def section(t):
    print("\n== %s ==" % t)


def main():
    print("=" * 60)
    print("功能补全专项验证", BASE)
    print("=" * 60)

    # ---------- 1. 修改密码 ----------
    section("1. 修改密码")
    op1, st, _ = login(*U01)
    ok("U01 初始登录成功", st == 200, str(st))

    st, res = call(op1, "POST", "/api/auth/password", {"oldPassword": "wrongpwd", "newPassword": "abc123456"})
    ok("当前密码错误 -> 400", st == 400, "%s %s" % (st, res.get("message")))
    st, res = call(op1, "POST", "/api/auth/password", {"oldPassword": "123456", "newPassword": "123"})
    ok("新密码过短 -> 400", st == 400, "%s %s" % (st, res.get("message")))
    st, res = call(op1, "POST", "/api/auth/password", {"oldPassword": "123456", "newPassword": "123456"})
    ok("新旧密码相同 -> 400", st == 400, "%s %s" % (st, res.get("message")))
    st, res = call(op1, "POST", "/api/auth/password", {"oldPassword": "123456", "newPassword": "abc123456"})
    ok("修改密码成功", st == 200 and res.get("code") == 0, "%s %s" % (st, res.get("message")))

    op_old, st, res = login(*U01)
    ok("旧密码登录失败 401", st == 401, str(st))
    op_new, st, res = login(U01[0], "abc123456")
    ok("新密码登录成功", st == 200, str(st))
    ok("新密码登录返回 U01", st == 200 and res.get("data", {}).get("id") == "U01", str(res.get("data", {}).get("id")))

    # 改回 123456，保持种子状态
    st, res = call(op_new, "POST", "/api/auth/password", {"oldPassword": "abc123456", "newPassword": "123456"})
    ok("改回原密码 123456", st == 200, str(st))

    # ---------- 2. 求购关闭 / 编辑 ----------
    section("2. 求购关闭与编辑")
    op1, st, _ = login(*U01)
    ok("U01 重新登录成功", st == 200, str(st))
    op5, st, _ = login(*U05)
    ok("U05 登录成功", st == 200, str(st))

    st, res = call(op1, "POST", "/api/wants", {"title": "补全测试：二手台灯", "rangeMin": 10, "rangeMax": 50})
    wid = res.get("data", {}).get("id") if st == 200 else None
    ok("发布求购成功", st == 200 and bool(wid), str(st) + " " + str(res.get("message")))

    st, res = call(op1, "PUT", "/api/wants/%s" % wid, {"title": "补全测试：护眼台灯（改）", "rangeMin": 15, "rangeMax": 60})
    d = res.get("data", {}) or {}
    ok("编辑自己的求购成功", st == 200 and d.get("title") == "补全测试：护眼台灯（改）", "%s %s" % (st, d.get("title")))
    ok("编辑后期望区间更新", d.get("rangeMin") in (15, 15.0, "15") and d.get("rangeMax") in (60, 60.0, "60"),
       "%s %s" % (d.get("rangeMin"), d.get("rangeMax")))

    st, res = call(op1, "PUT", "/api/wants/%s" % wid, {"title": "补全测试：护眼台灯（改）", "rangeMin": 80, "rangeMax": 20})
    ok("最低价高于最高价 -> 400", st == 400, str(st))

    st, res = call(op5, "PUT", "/api/wants/%s" % wid, {"title": "别人改的标题", "rangeMin": 1, "rangeMax": 2})
    ok("他人编辑求购 -> 403", st == 403, str(st))
    st, res = call(op5, "POST", "/api/wants/%s/close" % wid, {})
    ok("他人关闭求购 -> 403", st == 403, str(st))

    st, res = call(op1, "POST", "/api/wants/%s/close" % wid, {})
    d = res.get("data", {}) or {}
    ok("关闭自己的求购成功", st == 200 and d.get("open") is False, "%s open=%s" % (st, d.get("open")))
    st, res = call(op1, "POST", "/api/wants/%s/close" % wid, {})
    ok("重复关闭 -> 409", st == 409, str(st))
    st, res = call(op1, "PUT", "/api/wants/%s" % wid, {"title": "关闭后还想改", "rangeMin": 1, "rangeMax": 2})
    ok("已关闭求购不可编辑 -> 409", st == 409, str(st))

    # ---------- 3. 审计日志接口与权限 ----------
    section("3. 审计日志接口与权限")
    opa, st, _ = login(*ADMIN)
    ok("管理员登录成功", st == 200, str(st))
    st, res = call(opa, "GET", "/api/admin/audits?page=1&size=5")
    page = res.get("data", {}) or {}
    rows = page.get("rows", [])
    ok("管理员可查审计日志", st == 200 and page.get("total", 0) > 0 and len(rows) > 0,
       "st=%s total=%s rows=%s" % (st, page.get("total"), len(rows)))
    if rows:
        r0 = rows[0]
        ok("审计行字段齐全", all(k in r0 for k in ("actor_id", "method", "path", "status", "created_at")), str(list(r0.keys())))
    ok("分页 size 下限 5 生效", page.get("size") == 5, str(page.get("size")))

    st, res = call(opa, "GET", "/api/admin/audits?path=/api/wants&page=1&size=20")
    page2 = res.get("data", {}) or {}
    rows2 = page2.get("rows", [])
    ok("按路径过滤生效", st == 200 and len(rows2) > 0 and all("/api/wants" in (x.get("path") or "") for x in rows2),
       "rows=%s" % len(rows2))
    ok("审计记录到修改密码", any("/api/auth/password" in (x.get("path") or "")
                             for x in (call(opa, "GET", "/api/admin/audits?path=/api/auth/password&page=1&size=5")[1]
                                       .get("data", {}) or {}).get("rows", [])),
       "应能查到 /api/auth/password 的写请求")

    st, res = call(op1, "GET", "/api/admin/audits")
    ok("普通用户查审计 -> 403 且无数据", st == 403 and res.get("data") is None, "%s data=%s" % (st, res.get("data")))

    op_anon = opener()
    st, res = call(op_anon, "GET", "/api/admin/audits")
    ok("未登录查审计 -> 401", st == 401, str(st))

    print("\n" + "=" * 60)
    print("通过 %d 项，失败 %d 项" % (ok_count, fail_count))
    print("=" * 60)
    sys.exit(1 if fail_count else 0)


if __name__ == "__main__":
    main()
