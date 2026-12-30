#!/usr/bin/env python3
"""Handoff integration checks. Only use with an isolated SQL database and Redis.
python3 tools/verify_all.py --reset-test-db [--api-only | --full] [--base URL]
"""
import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import re
import shutil
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request

from check_env import mysql as query, run_mysql, clear_test_keys, mysql_command

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)                       # 系统实现/
DBDIR = os.path.join(ROOT, "database")

NODE = os.getenv("NODE_BIN", "node")

# 期望的初始种子计数（database/data.sql）。复位后立刻核对，防止「以为复位了其实没有」。
# 2026-12-16：+内置管理员 A01（users 7）、+2 个待审核商品 G16/G17（goods 15）、+4 条举报种子（report 4）、+4 条支付流水（payment 4）
EXPECT = {"users": 7, "goods": 15, "orders": 6, "message": 11, "report": 4, "payment": 4}


def hr(title=""):
    print("\n" + "=" * 64)
    if title:
        print(title)
        print("=" * 64)


def reset_db():
    hr("复位隔离测试库")
    if os.getenv("HANDOFF_TEST_RESET") != "1":
        print("复位会覆盖 tongchuangji 的测试数据并清除 Redis 的 tcj:*。仅可在隔离测试环境设置 HANDOFF_TEST_RESET=1。")
        return False
    if not shutil.which(mysql_command()[0]):
        print("找不到数据库客户端，请设置 MYSQL_BIN")
        return False
    # 已在运行的订单和提醒任务也会读这些表。一次事务替换数据，避免 DDL 造成短暂的缺表窗口。
    schema = (Path(DBDIR) / "schema.sql").read_text(encoding="utf-8")
    tables = re.findall(r"^CREATE TABLE `?(\w+)`?\s*\(", schema, re.MULTILINE)
    existing = query("SELECT table_name FROM information_schema.tables "
                     "WHERE table_schema=DATABASE() AND engine='InnoDB'").splitlines()
    if not tables or set(tables) != set(existing):
        print("测试库表结构不匹配，请先在独立实例初始化 schema.sql 和 data.sql")
        return False
    seed = (Path(DBDIR) / "data.sql").read_text(encoding="utf-8")
    if re.search(r"^\s*(ALTER|CREATE|DROP|TRUNCATE|COMMIT|START|SET AUTOCOMMIT)\b", seed, re.I | re.M):
        print("data.sql 存在会打断复位事务的语句")
        return False
    # id_sequence 的前缀由 schema 初始化，data.sql 按种子最大编号逐项复位。
    delete = "\n".join(f"DELETE FROM `{t}`;" for t in reversed(tables) if t != "id_sequence")
    try:
        run_mysql("--skip-reconnect", "tongchuangji",
                  script=f"START TRANSACTION;\n{delete}\n{seed}\nCOMMIT;\n")
    except subprocess.CalledProcessError as ex:
        print("数据复位失败", ex.stderr[-500:])
        return False
    clear_test_keys("tcj:*")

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


def suites(full, browser):
    scripts = ["smoke_api.py"]
    if full:
        scripts += ["_check_complete.py", "_check_admin_risk.py", "_check_payment.py",
                    "_check_lifecycle.py", "_check_order_timeout.py", "_check_receive_timeout.py",
                    "_check_party_flow.py", "_check_infra.py", "_check_ws.py", "_check_demand.py",
                    "_check_market.py"]
    if browser:
        scripts += ["e2e.js"]
        if full:
            scripts += ["_check_cate.js", "_check_detail.js", "_check_publish.js"]
            scripts += ["_check_" + name + "_e2e.js" for name in
                        ("complete", "admin", "payment", "lifecycle", "demand", "market")]
    return scripts


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--base", default="http://127.0.0.1:8081")
    ap.add_argument("--second", help="共享 Redis 与数据库的第二个实例，用于跨实例 WebSocket 检查")
    mode = ap.add_mutually_exclusive_group()
    mode.add_argument("--no-reset", action="store_true", help="仅对干净的种子库执行接口冒烟")
    mode.add_argument("--reset-test-db", action="store_true", help="恢复隔离的 tongchuangji 种子并清除 tcj:*")
    ap.add_argument("--api-only", action="store_true", help="只跑接口")
    ap.add_argument("--full", action="store_true", help="包含交易、求购、风控、超时与基础设施专项")
    ap.add_argument("--report", type=Path, help="写入各套件实际退出码、耗时及源码摘要的 JSON 文件")
    args = ap.parse_args()
    if args.report and args.report.suffix.lower() != ".json":
        ap.error("--report 应指定 JSON 文件")
    if not __debug__:
        ap.error("请关闭 Python 优化，避免跳过断言")
    if args.reset_test_db:
        os.environ["HANDOFF_TEST_RESET"] = "1"
    if args.no_reset and args.full:
        ap.error("全套测试必须为每个套件单独复位测试库")
    if not args.no_reset and os.getenv("HANDOFF_TEST_RESET") != "1":
        ap.error("请先接入隔离测试库，再用 --reset-test-db 显式允许复位")
    if not wait_health(args.base) or (args.second and not wait_health(args.second)):
        return 1

    browser = not args.api_only and not args.no_reset
    scripts = suites(args.full, browser)
    if browser:
        if not shutil.which(NODE) or subprocess.call(
                [NODE, "-e", "require('playwright-core')"], cwd=ROOT):
            print("需要 Node 和 playwright-core，若仅测接口请加 --api-only")
            return 1

    if args.report:
        from check_repo import source_digest
        report = {"startedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                  "sourceSha256": source_digest(), "secondInstance": bool(args.second),
                  "databaseVersion": query("SELECT VERSION()"),
                  "browserChannel": os.getenv("BROWSER_CHANNEL", "msedge") if browser else None,
                  "results": []}
    failed = []
    for name in scripts:
        hr(name)
        if not args.no_reset and name not in {"_check_admin_risk.py", "_check_payment.py", "_check_lifecycle.py"}:
            if not reset_db():
                return 1
        cmd = [NODE if name.endswith(".js") else sys.executable, os.path.join(HERE, name), args.base]
        if name == "_check_ws.py" and args.second:
            cmd.append(args.second)
        start = time.monotonic()
        code = subprocess.call(cmd, cwd=ROOT)
        if args.report:
            report["results"].append({"script": name, "exitCode": code,
                                      "durationMs": round(1000 * (time.monotonic() - start))})
        if code:
            failed.append(name)
    if args.report:
        if source_digest() != report["sourceSha256"]:
            print("测试期间源码发生变化，未写入报告")
            return 1
        args.report.parent.mkdir(exist_ok=True, parents=True)
        args.report.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("已跑 %d 套，失败 %d 套" % (len(scripts), len(failed)), *failed)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
