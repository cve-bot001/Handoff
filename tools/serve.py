#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
同窗集 · 一键把整套环境拉起来（MySQL → 后端 → 健康自检）

为什么需要它：
  MySQL 与 Spring Boot 都不是常驻服务。上一个会话结束后，两者都被回收了
  —— 也就是说「上一次跑起来了」不等于「这一次还在跑」。每次开工都得重来一遍，
  而重来的步骤里有两个坑（见下）。把它固化成一条命令，省掉每次重新踩。

两个坑（都已在别处记录，这里再钉一次）：
  1) 本机有 SERVER__PORT 环境变量（值还变过：64674 → 51185）。Spring Boot 的宽松绑定
     会把它当成 server.port，而「环境变量 > application.yml」，于是应用去抢那个端口然后失败。
     → 启动参数里**必须**显式 --server.port=8080。
  2) 本机设了 HTTP_PROXY/HTTPS_PROXY。对 127.0.0.1 的请求会被代理截走并回 502，
     看起来像「服务没起来」。→ 本脚本所有自检都显式绕过代理。

用法（在你自己终端里跑，用绝对路径也行）：
  python tools/serve.py                 # 起 MySQL + 后端，前台运行，Ctrl+C 停
  python tools/serve.py --daemon        # 后端丢到后台，日志写 artifacts/logs/server.log
  python tools/serve.py --reset         # 先把数据库复位成初始种子再起
  python tools/serve.py --port 8081     # 换个端口（默认 8080）
  python tools/serve.py --check         # 只体检，不启动任何东西

注意（实测过的，别踩第二次）：
  后端交给**本脚本所在的那个终端**去跑。如果你是在某个工具的沙箱里跑本脚本，
  工具一收工，子进程会跟着被清理——服务也就没了。连 `--daemon` 也挡不住：
  「启动成功」的提示会照常打出来，但下一次再去探就已经拒绝连接了。

  所以本脚本的正确用法是**在你自己的终端窗口里跑**。默认前台、Ctrl+C 停；
  想脱离终端后台跑再加 `--daemon`（只在你自己的终端里才有意义）。
  若你是在 Agent 会话里要一个能跨轮存活的服务，走会话自带的后台任务方式起，
  不要指望本脚本的 `--daemon`。
"""
import argparse
import os
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)                 # 系统实现/
SERVER = os.path.join(ROOT, "backend")
DBDIR = os.path.join(ROOT, "database")
LOGS = os.path.join(ROOT, "artifacts/logs")           # 日志一律落在项目里，不放 C 盘

MYSQL_HOME = r"D:\php\phpstudy\phpstudy_pro\Extensions\MySQL5.7.26"
MYSQLD = os.path.join(MYSQL_HOME, "bin", "mysqld.exe")
MYSQL = os.path.join(MYSQL_HOME, "bin", "mysql.exe")
MYINI = os.path.join(MYSQL_HOME, "my.ini")

JAVA_HOME = r"D:\IDEA\IntelliJ IDEA 2024.3.5\jbr"
MVN = r"D:\IDEA\IntelliJ IDEA 2024.3.5\plugins\maven\lib\maven3\bin\mvn.cmd"
SETTINGS = r"D:\maven\settings.xml"

DETACHED = 0x00000008 | 0x00000200           # DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP

# 绕过代理——不这么做，对 127.0.0.1 的健康检查会拿到 502，误判成「没起来」
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def log(msg):
    print(msg, flush=True)


def hr(title):
    log("\n" + "=" * 62)
    log(title)
    log("=" * 62)


def port_open(port, timeout=1.0):
    s = socket.socket()
    s.settimeout(timeout)
    try:
        s.connect(("127.0.0.1", port))
        return True
    except Exception:
        return False
    finally:
        s.close()


def health(port, timeout=3):
    try:
        with OPENER.open("http://127.0.0.1:%d/api/health" % port, timeout=timeout) as r:
            body = r.read().decode("utf-8", "replace")
        return r.status == 200 and '"up"' in body, body.strip()
    except Exception as e:
        return False, "%s: %s" % (type(e).__name__, str(e)[:90])


def start_mysql():
    hr("① MySQL")
    if port_open(3306):
        log("   3306 已在听，跳过启动")
        return True
    if not os.path.isfile(MYSQLD):
        log("   找不到 mysqld：" + MYSQLD)
        return False
    os.makedirs(LOGS, exist_ok=True)
    out = open(os.path.join(LOGS, "mysql.log"), "ab")
    subprocess.Popen([MYSQLD, "--defaults-file=" + MYINI, "--console"],
                     stdout=out, stderr=out, creationflags=DETACHED,
                     cwd=MYSQL_HOME, close_fds=True)
    log("   已拉起 mysqld，等 3306 …")
    t0 = time.time()
    while time.time() - t0 < 60:
        if port_open(3306):
            log("   [OK] MySQL 就绪（%.1fs）" % (time.time() - t0))
            return True
        time.sleep(1)
    log("   [FAIL] 60s 内 3306 未就绪，看 artifacts/logs/mysql.log")
    return False


def reset_db():
    hr("② 复位数据库")
    if not os.path.isfile(MYSQL):
        log("   找不到 mysql 客户端：" + MYSQL)
        return False
    for f in ("schema.sql", "data.sql"):
        with open(os.path.join(DBDIR, f), "rb") as fh:
            r = subprocess.run([MYSQL, "-uroot", "-proot", "--default-character-set=utf8mb4"],
                               stdin=fh, capture_output=True)
        log(("   [OK]   " if r.returncode == 0 else "   [FAIL] ") + f)
        if r.returncode != 0:
            log("   " + (r.stderr or b"").decode("utf-8", "replace").strip()[:400])
            return False
    q = ("SELECT 'users',COUNT(*) FROM users UNION ALL SELECT 'goods',COUNT(*) FROM goods "
         "UNION ALL SELECT 'orders',COUNT(*) FROM orders UNION ALL SELECT 'message',COUNT(*) FROM message;")
    r = subprocess.run([MYSQL, "-uroot", "-proot", "-N", "-B", "tongchuangji", "-e", q],
                       capture_output=True)
    for line in (r.stdout or b"").decode("utf-8", "replace").strip().splitlines():
        log("   " + line.replace("\t", " = "))
    return True


def start_server(port, daemon=False):
    hr("③ 后端服务")
    ok, body = health(port)
    if ok:
        log("   %d 已经在跑：%s" % (port, body))
        log("   （要重启就先关掉那个 java 进程，再跑本脚本）")
        return True
    if not os.path.isfile(MVN):
        log("   找不到 mvn.cmd：" + MVN)
        return False
    env = dict(os.environ, JAVA_HOME=JAVA_HOME)
    cmd = ["cmd.exe", "/c", MVN, "-s", SETTINGS, "-B", "spring-boot:run",
           "-Dspring-boot.run.arguments=--server.port=%d" % port]
    log("   启动中（--server.port=%d 显式盖掉 SERVER__PORT）…" % port)

    if not daemon:
        # 前台：Maven/Spring Boot 的输出直接打在你眼前，Ctrl+C 能停。
        # 这是「起一个开发服务」最自然的样子，也省掉日志句柄那一堆坑。
        log("   下面开始是服务自己的输出；要停就 Ctrl+C。\n")
        try:
            return subprocess.call(cmd, cwd=SERVER, env=env) == 0
        except KeyboardInterrupt:
            log("\n   已停止。")
            return True

    os.makedirs(LOGS, exist_ok=True)
    logf = os.path.join(LOGS, "server.log")
    out = open(logf, "wb")
    subprocess.Popen(cmd, stdout=out, stderr=out, creationflags=DETACHED,
                     cwd=SERVER, env=env, close_fds=True)
    t0 = time.time()
    while time.time() - t0 < 180:
        ok, body = health(port, timeout=2)
        if ok:
            log("   [OK] 服务就绪（%.1fs）：%s" % (time.time() - t0, body))
            log("   日志： " + logf)
            log("   注意：本进程退出后，后台服务可能被所在终端/工具一并回收。")
            return True
        time.sleep(2)
    log("   [FAIL] 180s 内没起来，看 " + logf)
    return False


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8080)
    ap.add_argument("--reset", action="store_true", help="启动前把数据库复位成初始种子")
    ap.add_argument("--daemon", action="store_true", help="后端丢到后台，日志写 artifacts/logs/server.log")
    ap.add_argument("--check", action="store_true", help="只体检，不启动")
    args = ap.parse_args()

    log("== 同窗集 · 环境启动 ==")

    if args.check:
        hr("体检")
        log("   MySQL 3306 : " + ("在跑" if port_open(3306) else "没在跑"))
        ok, body = health(args.port)
        log("   服务 %d : %s" % (args.port, body if ok else "没在跑"))
        log("   前端页面 : http://127.0.0.1:%d/" % args.port)
        return 0

    if not start_mysql():
        return 1
    if args.reset and not reset_db():
        return 1
    # 已经在跑就直接收工，不必再拉一遍
    if health(args.port)[0]:
        hr("好了")
        log("   打开： http://127.0.0.1:%d/" % args.port)
        return 0
    launched = not args.daemon
    if not start_server(args.port, daemon=args.daemon):
        return 1

    hr("好了")
    log("   打开： http://127.0.0.1:%d/" % args.port)
    log("   演示： U01 林晚 / 13812340000，密码 123456")
    log("   全量验证： python tools/verify_all.py")
    if launched:
        log("   （前台模式：服务已在上面退出，这个提示只是收尾）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
