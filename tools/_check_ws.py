#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
WebSocket 实时化专项验证：
  握手鉴权（匿名拒绝 / 登录放行 / 封禁拒绝）、心跳、在线诊断、
  聊天消息实时推送、通知实时推送、Redis Pub/Sub 跨实例广播。

用法：python tools/_check_ws.py [base_url] [second_url]
  base_url  默认 http://127.0.0.1:8081
  second_url 可选，第二个实例（如 http://127.0.0.1:8082），用于验证跨实例 Pub/Sub。
前置：MySQL + Redis + 后端已起；脚本会写库，跑完请复位数据库。
"""
import http.cookiejar
import json
import sys
import time
import urllib.error
import urllib.request

from websockets.sync.client import connect as ws_connect
from websockets.exceptions import InvalidStatus

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8081").rstrip("/")
SECOND = (sys.argv[2] if len(sys.argv) > 2 else "").rstrip("/")
ADMIN = ("13000000000", "123456")
U01 = ("13812340000", "123456")
U02 = ("13912342210", "123456")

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


def login(phone, password):
    """返回 (opener, cookie_header)。cookie_header 可直接给 WebSocket 握手用。"""
    cj = http.cookiejar.CookieJar()
    op = urllib.request.build_opener(NoProxy(), urllib.request.HTTPCookieProcessor(cj))
    req = urllib.request.Request(
        BASE + "/api/auth/login",
        data=json.dumps({"phone": phone, "password": password}).encode("utf-8"),
        method="POST", headers={"Content-Type": "application/json"})
    with op.open(req, timeout=10) as r:
        body = json.loads(r.read().decode("utf-8"))
    cookie = "; ".join("%s=%s" % (c.name, c.value) for c in cj)
    return op, cookie, body


def call(op, method, path, body=None):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(BASE + path, data=data, method=method,
                                 headers={"Content-Type": "application/json"})
    try:
        with op.open(req, timeout=10) as r:
            return r.status, json.loads(r.read().decode("utf-8") or "{}")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read().decode("utf-8", "replace") or "{}")


def ws_url(base):
    return base.replace("http://", "ws://").replace("https://", "wss://") + "/ws"


def recv_json(ws, timeout=4.0):
    """读到下一条 JSON，跳过非 JSON 帧。"""
    end = time.time() + timeout
    while time.time() < end:
        try:
            raw = ws.recv(timeout=max(0.1, end - time.time()))
            try:
                return json.loads(raw)
            except Exception:
                continue
        except TimeoutError:
            return None
    return None


def drain(ws):
    """清掉已缓冲的帧（如 hello）。"""
    end = time.time() + 0.3
    got = []
    while time.time() < end:
        try:
            got.append(ws.recv(timeout=0.1))
        except Exception:
            break
    return got


def main():
    print("=" * 60)
    print("WebSocket 实时化专项验证", BASE, ("+ " + SECOND) if SECOND else "")
    print("=" * 60)

    # ---------- 0. 匿名握手拒绝 ----------
    print("\n== 0. 握手鉴权 ==")
    try:
        with ws_connect(ws_url(BASE), open_timeout=5):
            ok("匿名握手被拒绝", False, "居然连上了")
    except InvalidStatus as e:
        ok("匿名握手被拒绝 (401)", e.response.status_code == 401, str(e.response.status_code))
    except Exception as e:
        ok("匿名握手被拒绝", False, type(e).__name__ + ": " + str(e)[:60])

    op1, cookie1, _ = login(*U01)
    op2, cookie2, _ = login(*U02)
    ok("U01 / U02 登录成功", bool(cookie1) and bool(cookie2))

    # ---------- 1. 登录握手 + hello + 心跳 ----------
    with ws_connect(ws_url(BASE), additional_headers={"Cookie": cookie1}, open_timeout=5) as ws1:
        hello = recv_json(ws1, 3)
        ok("握手成功收到 hello", hello is not None and hello.get("type") == "hello", str(hello))
        ok("hello 携带 uid=U01", hello is not None and hello.get("uid") == "U01", str(hello))
        inst = hello.get("instance") if hello else ""

        ws1.send("ping")
        pong = recv_json(ws1, 3)
        ok("心跳 ping -> pong", pong is not None and pong.get("type") == "pong", str(pong))

        st, meta = call(op1, "GET", "/api/meta/ws")
        ok("WS 诊断接口在线数 >=1", st == 200 and meta["data"]["onlineUsers"] >= 1, str(meta))
        ok("诊断 instance 与 hello 一致", meta["data"]["instance"] == inst, str(meta["data"]["instance"]))

        # ---------- 2. 聊天实时推送 ----------
        print("\n== 2. 聊天消息实时推送 ==")
        with ws_connect(ws_url(SECOND or BASE), additional_headers={"Cookie": cookie2}, open_timeout=5) as ws2:
            h2 = recv_json(ws2, 3)
            ok("U02 在目标实例握手成功", h2 is not None and h2.get("uid") == "U02", str(h2))
            drain(ws2)

            # 开一个 U01 <-> U02 的会话（围绕 U02 的商品 G01）
            st, opened = call(op1, "POST", "/api/conversations/open", {"goodsId": "G01"})
            conv = opened.get("data", {}).get("convId") if st == 200 else None
            ok("开会话成功", st == 200 and bool(conv), str(opened))
            drain(ws2)

            marker = "WS_REALTIME_" + str(int(time.time()))
            st, sent = call(op1, "POST", "/api/conversations/%s/messages" % conv, {"text": marker})
            ok("发送消息 200", st == 200, str(sent))
            got = recv_json(ws2, 4)
            ok("U02 实时收到 chat 推送", got is not None and got.get("type") == "chat", str(got))
            if got and got.get("type") == "chat":
                p = got.get("payload", {})
                ok("chat 推送 convId 正确", p.get("convId") == conv, str(p))
                ok("chat 推送内容正确", p.get("message", {}).get("text") == marker, str(p))
                ok("chat 推送 from=U01", p.get("from") == "U01", str(p))
            if SECOND:
                ok("跨实例广播生效（8081 发 -> 8082 收）",
                   got is not None and got.get("type") == "chat" and h2.get("instance") != inst,
                   "inst1=%s inst2=%s" % (inst, h2.get("instance") if h2 else ""))

            # ---------- 3. 通知实时推送 ----------
            print("\n== 3. 通知实时推送 ==")
            drain(ws2)
            # U01 下单 U02 的在售商品 G01，会给卖家 U02 写通知
            st, placed = call(op1, "POST", "/api/orders", {
                "goodsId": "G01",
                "meetPlace": "图书馆一楼大厅",
                "meetAt": "2026-12-30 15:00:00"
            })
            ok("下单成功（触发卖家通知）", st == 200, str(placed)[:200])
            got = recv_json(ws2, 4)
            ok("U02 实时收到 notice 推送", got is not None and got.get("type") == "notice", str(got))
            if got and got.get("type") == "notice":
                ok("notice 含文本内容", bool(got.get("payload", {}).get("text")), str(got))

    # ---------- 4. 会话期间被封禁 -> 握手拒绝（403） ----------
    print("\n== 4. 封禁用户握手拒绝 ==")
    op4, cookie4, _ = login("15112348802", "123456")
    ok("U04 封禁前登录成功", bool(cookie4))
    opa, cookiea, _ = login(*ADMIN)
    st, _ = call(opa, "POST", "/api/admin/users/U04/ban", {"reason": "WS 专项测试临时封禁", "confirmNickname": "陈屿"})
    ok("管理员封禁 U04", st == 200, str(st))
    try:
        with ws_connect(ws_url(BASE), additional_headers={"Cookie": cookie4}, open_timeout=5):
            ok("被封禁会话握手被拒绝", False, "居然连上了")
    except InvalidStatus as e:
        ok("被封禁会话握手被拒绝 (403)", e.response.status_code == 403, str(e.response.status_code))
    except Exception as e:
        ok("被封禁会话握手被拒绝", False, type(e).__name__ + ": " + str(e)[:60])
    call(opa, "POST", "/api/admin/users/U04/unban", {})

    print("\n" + "=" * 60)
    print("通过 %d 项，失败 %d 项" % (ok_count, fail_count))
    print("=" * 60)
    sys.exit(1 if fail_count else 0)


if __name__ == "__main__":
    main()
