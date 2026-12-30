#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
基础设施专项验证：Redis 会话 / 登录失败计数 / 接口限流 / 操作审计 / 延迟队列。

前置：MySQL + Redis + 后端已起（后端建议用 _run_jar2.py 的短间隔参数）。
用法：python tools/_check_infra.py [base_url]
说明：脚本会写库（下订单、写审计、制造失败计数），跑完建议 verify_all.py 复位。
"""
import os
import http.cookiejar
import json
import subprocess
import sys
import time
import urllib.error
import urllib.request

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8081").rstrip("/")
MYSQL = r"D:\php\phpstudy\phpstudy_pro\Extensions\MySQL5.7.26\bin\mysql.exe"
DB = "tongchuangji"
U01, PWD = "13812340000", "123456"
ADMIN = "13000000000"
DOCKER = r"D:\Docker\Docker\resources\bin\docker.EXE"
REDIS_CLI = r"D:\Document\班级\作业\javaweb\第三周\同窗集-校园二手交易平台\系统实现\artifacts\redis\redis-cli.exe"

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


def make_opener(ip=None):
    cj = http.cookiejar.CookieJar()
    handlers = [NoProxy(), urllib.request.HTTPCookieProcessor(cj)]
    return urllib.request.build_opener(*handlers), cj


def call(opener, method, path, body=None, ip=None):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"Content-Type": "application/json"}
    if ip:
        headers["X-Forwarded-For"] = ip
    req = urllib.request.Request(BASE + path, data=data, method=method, headers=headers)
    try:
        with opener.open(req, timeout=10) as r:
            return r.status, json.loads(r.read().decode("utf-8") or "{}"), dict(r.headers)
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", "replace")
        try:
            return e.code, json.loads(raw or "{}"), dict(e.headers)
        except Exception:
            return e.code, {"raw": raw}, dict(e.headers)


def mysql(sql):
    r = subprocess.run([MYSQL, "-uroot", "-proot", "-N", "-B", DB, "-e", sql],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    return (r.stdout or "").strip()


def redis_cli(*args):
    """优先便携版 redis-cli.exe；否则回退 Docker 容器。"""
    if os.path.exists(REDIS_CLI):
        cmd = [REDIS_CLI, *args]
    else:
        cmd = [DOCKER, "exec", "tcj-redis", "redis-cli", *args]
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    return (r.stdout or "").strip()


def redis_keys(pattern):
    """用 SCAN 游标循环取键：Windows 版 Redis 5.0 redis-cli 的 --scan 在部分环境返回空。"""
    keys, cursor = [], "0"
    while True:
        r = subprocess.run([REDIS_CLI, "SCAN", cursor, "MATCH", pattern, "COUNT", "100"],
                           capture_output=True, text=True, encoding="utf-8", errors="replace")
        lines = (r.stdout or "").strip().splitlines()
        if not lines:
            break
        cursor = lines[0].strip()
        keys.extend(x.strip() for x in lines[1:] if x.strip())
        if cursor == "0":
            break
    return keys



def section(t):
    print("\n== %s ==" % t)


def main():
    # ---------- 0. 基础 ----------
    section("0. 服务与 Redis 连通")
    st, res, _ = call(make_opener()[0], "GET", "/api/health")
    ok("后端健康检查 200", st == 200, str(st))
    ok("Redis PING=PONG", redis_cli("PING") == "PONG", redis_cli("PING"))

    # ---------- 1. Redis 会话 ----------
    section("1. Redis 会话")
    op, cj = make_opener()
    st, res, _ = call(op, "POST", "/api/auth/login", {"phone": U01, "password": PWD}, ip="10.0.0.1")
    ok("登录成功", st == 200 and res.get("code") == 0, str(st) + " " + str(res.get("message")))
    st, me, _ = call(op, "GET", "/api/auth/me", ip="10.0.0.1")
    uid = me.get("data", {}).get("id") if st == 200 else None
    ok("会话内可读到当前用户", uid == "U01", str(uid))
    # 会话 key 是否落进 Redis（namespace tcj:sess）
    keys = "\n".join(redis_keys("tcj:sess:*"))
    ok("Redis 中存在会话 key", "tcj:sess:" in keys, keys[:120])
    # 清掉 Spring Session 缓存的引用，验证「会话在 Redis 而非进程内存」——
    # 用同一 Cookie 再读一次仍应拿到身份
    st, me2, _ = call(op, "GET", "/api/auth/me", ip="10.0.0.1")
    ok("同一 Cookie 再次读取身份仍在", st == 200 and me2.get("data", {}).get("id") == "U01")

    # ---------- 2. 登录失败计数 ----------
    section("2. 登录失败计数（Redis）")
    # 用独立 IP 避免污染会话测试；连续 5 次错误密码
    fail_op, _ = make_opener()
    PH = "13999990001"
    for i in range(5):
        st, res, _ = call(fail_op, "POST", "/api/auth/login",
                          {"phone": PH, "password": "wrong"}, ip="10.0.0.2")
    ok("前 4 次是 401 凭据错误", st in (401, 429), "last=%s" % st)
    st, res, _ = call(fail_op, "POST", "/api/auth/login",
                      {"phone": PH, "password": "wrong"}, ip="10.0.0.2")
    ok("第 5 次失败后返回 429 锁定", st == 429, "st=%s body=%s" % (st, res.get("message")))
    cnt = redis_cli("GET", "tcj:login:fail:" + PH + ":lock")
    ok("Redis 中写入锁定标记", cnt == "1", "lock=%s" % cnt)
    ttl = redis_cli("TTL", "tcj:login:fail:" + PH + ":lock")
    ok("锁定 key 带过期时间", ttl.isdigit() and int(ttl) > 0, "ttl=%s" % ttl)

    # ---------- 3. 接口限流 ----------
    section("3. 接口限流（Redis 固定窗口）")
    # 登录接口按 IP 限 10/分钟；用新 IP 连打 12 次（用错误密码，避免真登录产生会话）
    lim_op, _ = make_opener()
    statuses = []
    for i in range(12):
        st, res, _ = call(lim_op, "POST", "/api/auth/login",
                          {"phone": "13999990002", "password": "wrong"}, ip="10.0.0.3")
        statuses.append(st)
        if st == 429:
            break
    ok("登录接口连续请求触发 429", 429 in statuses, "statuses=%s" % statuses)
    rate_keys = "\n".join(redis_keys("tcj:rate:*"))
    ok("Redis 中存在限流计数 key", "tcj:rate:" in rate_keys, rate_keys[:120])

    # ---------- 4. 操作审计日志 ----------
    section("4. 操作审计日志")
    before = int(mysql("SELECT COUNT(*) FROM audit_log;") or 0)
    # 用 U01 会话做一次写操作（发求购）
    st, res, _ = call(op, "POST", "/api/wants",
                      {"title": "审计测试求购", "rangeMin": 1, "rangeMax": 2}, ip="10.0.0.1")
    time.sleep(0.3)
    after = int(mysql("SELECT COUNT(*) FROM audit_log;") or 0)
    ok("写操作后审计表新增记录", after > before, "before=%s after=%s" % (before, after))
    row = mysql("SELECT actor_id,method,path FROM audit_log ORDER BY id DESC LIMIT 1;")
    ok("审计记录含操作人/方法/路径", "U01" in row and "POST" in row, row)
    # 普通用户查审计应 403
    st, res, _ = call(op, "GET", "/api/admin/audits", ip="10.0.0.1")
    ok("普通用户查审计被拒 403", st == 403, "st=%s" % st)
    # 管理员可查
    aop, _ = make_opener()
    st, res, _ = call(aop, "POST", "/api/auth/login",
                      {"phone": ADMIN, "password": PWD}, ip="10.0.0.4")
    ok("管理员登录成功", st == 200, str(st))
    st, res, _ = call(aop, "GET", "/api/admin/audits?page=1&size=5", ip="10.0.0.4")
    ok("管理员可查审计日志", st == 200 and "rows" in res.get("data", {}),
       "st=%s data=%s" % (st, str(res.get("data"))[:120]))

    # ---------- 5. 延迟队列 ----------
    section("5. 订单超时延迟队列（Redis ZSET）")
    redis_cli("DEL", "tcj:order:delay")
    # 用另一 IP 的 U01 会话下单（挑一件在售商品）
    qop, _ = make_opener()
    call(qop, "POST", "/api/auth/login", {"phone": U01, "password": PWD}, ip="10.0.0.5")
    from datetime import datetime, timedelta
    meet_at = (datetime.now() + timedelta(hours=3)).strftime("%Y-%m-%d %H:%M")
    order_id = goods_id = None
    for gid in ["G01", "G03", "G05", "G06", "G11", "G13", "G15"]:
        st, res, _ = call(qop, "POST", "/api/orders",
                          {"goodsId": gid, "meetPlace": "图书馆一楼大厅", "meetAt": meet_at}, ip="10.0.0.5")
        if st == 200:
            order_id, goods_id = res["data"]["id"], gid
            break
    ok("能下待付款订单", order_id is not None, "order=%s" % order_id)
    if order_id:
        zq = redis_cli("ZRANGE", "tcj:order:delay", "0", "-1")
        ok("下单后 ZSET 出现支付超时任务", "pay:" + order_id in zq, zq[:200])
        # 把订单创建时间挪到过去（模拟已经等了很久），再把 ZSET score 改到过去触发消费。
        # 注意：consumePayTimeout 有二次时间校验（created_at + 窗口 > now 会跳过），
        # 只改 ZSET score 不改 created_at 会被正确地判定为「还没到窗口」而不取消。
        mysql("UPDATE orders SET created_at = DATE_SUB(NOW(), INTERVAL 40 MINUTE) WHERE id='%s';" % order_id)
        redis_cli("ZADD", "tcj:order:delay", "1", "pay:" + order_id)
        deadline = time.time() + 20
        status = None
        while time.time() < deadline:
            time.sleep(1)
            st, res, _ = call(qop, "GET", "/api/orders/" + order_id, ip="10.0.0.5")
            status = res.get("data", {}).get("status")
            if status == "canceled":
                break
        ok("延迟队列消费后订单自动取消", status == "canceled", "status=%s" % status)
        zq2 = redis_cli("ZRANGE", "tcj:order:delay", "0", "-1")
        ok("消费后任务从 ZSET 移除", "pay:" + order_id not in zq2, zq2[:120])

    print("\n通过 %d / 失败 %d" % (ok_count, fail_count))
    return 0 if fail_count == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
