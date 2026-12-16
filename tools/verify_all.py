#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
同窗集 · 一条命令跑完全部验证（复位 → 健康 → 接口冒烟 → 端到端）

为什么要这个脚本：
  smoke_api.py 与 e2e.js 都会**改数据**（下单、发消息、发布、认证），
  所以它们只有在**初始种子上**跑才有意义——连着跑两遍必然红。
  以前这件事靠 README 里一句「需要复位时随时再跑一次」交代，人一忘就红一片。

  本脚本把「先复位、再验证」固定成一条命令，并在开头就把数据库拉回初始态。

为什么不写成 .sh：
  本机 bash 缺 coreutils（ls/head/tail 都 not found），mysql 客户端又要先修 PATH。
  全程用 Python 直接调 mysql.exe，不经过 shell，最省事也最不容易踩路径的坑。

用法：
  python tools/verify_all.py                 # 复位 + 冒烟 + 端到端
  python tools/verify_all.py --no-reset      # 跳过复位（确认数据干净时）
  python tools/verify_all.py --api-only      # 只跑接口冒烟，不跑浏览器
  python tools/verify_all.py --base http://127.0.0.1:8080
"""
import argparse
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)                       # 系统实现/
DBDIR = os.path.join(ROOT, "database")

MYSQL = r"D:\php\phpstudy\phpstudy_pro\Extensions\MySQL5.7.26\bin\mysql.exe"
NODE = r"D:\.workbuddy\binaries\node\versions\22.22.2-3\node.exe"
NODE_MODULES = r"D:\.workbuddy\binaries\node\workspace\node_modules"

# 期望的初始种子计数（database/data.sql）。复位后立刻核对，防止「以为复位了其实没有」。
# 2026-12-16：+内置管理员 A01（users 7）、+2 个待审核商品 G16/G17（goods 15）、+4 条举报种子（report 4）、+4 条支付流水（payment 4）
EXPECT = {"users": 7, "goods": 15, "orders": 6, "message": 11, "report": 4, "payment": 4}


def hr(title=""):
    print("\n" + "=" * 64)
    if title:
        print(title)
        print("=" * 64)


def run_sql_file(path):
    """把 .sql 喂给 mysql.exe 的 stdin。返回 (rc, stderr)。"""
    with open(path, "rb") as fh:
        r = subprocess.run(
            [MYSQL, "-uroot", "-proot", "--default-character-set=utf8mb4"],
            stdin=fh, capture_output=True)
    return r.returncode, (r.stderr or b"").decode("utf-8", "replace")


def query(sql):
    """跑一条查询，返回一行文本（制表符分隔）。"""
    r = subprocess.run(
        [MYSQL, "-uroot", "-proot", "--default-character-set=utf8mb4", "-N", "-B", "-e", sql],
        capture_output=True)
    err = (r.stderr or b"").decode("utf-8", "replace")
    if "Using a password" not in err and err.strip():
        print("   mysql stderr:", err.strip()[:300])
    return (r.stdout or b"").decode("utf-8", "replace").strip()


def reset_db():
    hr("① 复位数据库到初始种子")
    if not os.path.isfile(MYSQL):
        print("   找不到 mysql 客户端：" + MYSQL)
        return False
    for f in ("schema.sql", "data.sql"):
        p = os.path.join(DBDIR, f)
        rc, err = run_sql_file(p)
        ok = rc == 0
        print(("   [OK]   " if ok else "   [FAIL] ") + f + ("  rc=%d" % rc if not ok else ""))
        if not ok:
            print("   " + err.strip()[:500])
            return False

    # 核对计数——这是「复位是否真的生效」的证据，不是走过场
    print("\n   复位数核对：")
    bad = []
    for table, want in EXPECT.items():
        got = query("USE tongchuangji; SELECT COUNT(*) FROM %s;" % table)
        ok = (got == str(want))
        if not ok:
            bad.append("%s 期望 %d 实际 %s" % (table, want, got))
        print("   %s %-8s 期望 %-3d 实际 %-3s" % ("[OK] " if ok else "[FAIL]", table, want, got))
    unread = query("USE tongchuangji; SELECT COUNT(*) FROM message "
                   "WHERE conv_id='V01' AND from_id<>'U01' AND read_flag=0;")
    ok = unread == "3"
    if not ok:
        bad.append("V01 未读期望 3 实际 %s" % unread)
    print("   %s V01未读 期望 3   实际 %s" % ("[OK] " if ok else "[FAIL]", unread))
    # verify_code 表已随验证码登录移除（2026-10-19），不再检查
    return not bad


def wait_health(base, timeout=90):
    hr("② 等服务健康")
    url = base + "/api/health"
    t0 = time.time()
    while time.time() - t0 < timeout:
        try:
            with urllib.request.urlopen(url, timeout=3) as r:
                body = r.read().decode("utf-8", "replace")
            if r.status == 200 and '"up"' in body:
                print("   [OK] %s  ->  %s  （%.1fs）" % (url, body.strip(), time.time() - t0))
                return True
        except Exception:
            pass
        time.sleep(1.5)
    print("   [FAIL] %ds 内没等到 %s —— 服务没起来？" % (timeout, url))
    print("          启动：bash tools/run.sh 8080")
    return False


def run_smoke(base):
    hr("③ 接口冒烟（smoke_api.py）")
    r = subprocess.run([sys.executable, os.path.join(HERE, "smoke_api.py"), base],
                       cwd=ROOT, capture_output=True, text=True,
                       encoding="utf-8", errors="replace")
    out = r.stdout or ""
    # 只回放结论段与失败清单，中段上百条 PASS 不必刷屏
    print(out.strip().split("\n", 1)[0] if out.strip() else "(无输出)")
    for line in out.splitlines():
        if "[FAIL]" in line or line.startswith("通过 ") or line.startswith("失败清单") \
                or line.startswith("  - ") or line.startswith("!") or line.startswith("停："):
            print("   " + line.strip())
    if r.returncode == 0:
        print("   -> 退出码 0，全过")
    elif r.returncode == 2:
        print("   -> 退出码 2：数据不是初始态（见上面的提示），不是产品问题")
    else:
        print("   -> 退出码 %d，有断言失败" % r.returncode)
        if r.stderr and r.stderr.strip():
            print("   stderr:", r.stderr.strip()[-800:])
    return r.returncode


def run_e2e(base):
    hr("④ 端到端（e2e.js，真浏览器）")
    for p in (NODE, os.path.join(NODE_MODULES, "playwright-core")):
        if not os.path.exists(p):
            print("   [SKIP] 缺 " + p)
            return None
    env = dict(os.environ, NODE_PATH=NODE_MODULES)
    r = subprocess.run([NODE, os.path.join(HERE, "e2e.js"), base],
                       cwd=ROOT, capture_output=True, text=True,
                       encoding="utf-8", errors="replace", env=env)
    out = r.stdout or ""
    for line in out.splitlines():
        if "[FAIL]" in line or "通过" in line or "失败" in line or "截图" in line \
                or "JS" in line and "错误" in line:
            print("   " + line.strip())
    if not out.strip():
        print("   (无输出)")
    if r.stderr and r.stderr.strip():
        print("   stderr:", r.stderr.strip()[-800:])
    print("   -> 退出码 %d" % r.returncode)
    return r.returncode


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://127.0.0.1:8080")
    ap.add_argument("--no-reset", action="store_true", help="跳过数据库复位")
    ap.add_argument("--api-only", action="store_true", help="只跑接口冒烟")
    args = ap.parse_args()

    print("== 同窗集 · 全量验证 ==")
    print("base:", args.base, " 复位:", "否" if args.no_reset else "每个套件前各一次")

    if not args.no_reset:
        # 注意：冒烟与端到端都用 U01 的手机号 13812340000 走验证码登录。
        # 先跑的会把验证码用掉，60 秒冷却随即挡住后一个套件——两个套件因此**必须各自复位**，
        # 不能「复位一次然后连着跑两遍」。这不是产品问题，是两套验证共用同一演示身份。
        if not reset_db():
            hr("结果")
            print("复位没成功，后面的验证没有意义，已中止。")
            return 1
    if not wait_health(args.base):
        return 1

    codes = [("接口冒烟", run_smoke(args.base))]

    if not args.api_only:
        if not args.no_reset:
            print("\n   （端到端与冒烟共用演示手机号，这里再复位一次，避免验证码冷却互相干扰）")
            if not reset_db():
                hr("结果")
                print("第二次复位失败，跳过端到端。")
                return 1
        codes.append(("端到端", run_e2e(args.base)))

    hr("结果")
    worst = 0
    for name, code in codes:
        if code is None:
            print("   %-8s 跳过" % name)
        else:
            print("   %-8s %s" % (name, "全过" if code == 0 else "退出码 %d" % code))
            worst = max(worst, code)
    print("\n   " + ("✅ 全部通过" if worst == 0 else "❌ 有失败项，见上"))
    return worst


if __name__ == "__main__":
    sys.exit(main())
