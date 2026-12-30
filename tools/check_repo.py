#!/usr/bin/env python3
"""Read-only repository checks. No server, database, third-party Python or Node packages required."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
from urllib.parse import unquote, urlsplit

import check_contract

ROOT = Path(__file__).resolve().parents[1]
REPORT = ROOT / "docs/reports/integration-results.json"


def source_digest():
  """Fingerprint application, schema, local dependencies and tests, independent of Git checkout EOL."""
  files = {ROOT / "backend/pom.xml", ROOT / "tools/fixture-item.png"}
  for sub in ("backend/src", "frontend", "database"):
    files.update(p for p in (ROOT / sub).rglob("*") if p.is_file() and
                 not p.name.startswith((".", "application-local.")) and "__pycache__" not in p.parts)
  for pattern in ("_check_*.js", "_check_*.py", "check_*.py", "verify_all.py", "e2e.js",
                  "smoke_api.py", "evaluate_demand.js"):
    files.update((ROOT / "tools").glob(pattern))
  h = hashlib.sha256()
  for p in sorted(files, key=lambda f: f.relative_to(ROOT).as_posix()):
    content = p.read_bytes()
    if p.suffix.lower() not in {".png", ".jpg", ".jpeg", ".webp", ".ico", ".woff", ".woff2"}:
      content = content.replace(b"\r\n", b"\n")
    h.update(p.relative_to(ROOT).as_posix().encode() + b"\0")
    h.update(hashlib.sha256(content).digest())
  return h.hexdigest()


def check_links():
  files = [ROOT / "README.md", ROOT / "AGENTS.md", ROOT / "docs/00-index.md"]
  files += [ROOT / "docs/reports" / name for name in ("course-acceptance.md", "release-checks.md")]
  count = 0
  for p in files:
    for link in re.findall(r"\]\(([^)]+)\)", p.read_text(encoding="utf-8")):
      dest = urlsplit(link)
      if dest.scheme or not dest.path:
        continue
      target = (p.parent / unquote(dest.path)).resolve()
      if ROOT not in target.parents or not target.exists():
        raise ValueError(f"{p.name} 失效的本地链接 {link}")
      count += 1
  print(f"[PASS] {count} 个入口文档中的本地文件或目录引用")


def main():
  parser = argparse.ArgumentParser(description=__doc__)
  parser.add_argument("--check-report", action="store_true", help="核对双实例集成运行记录与当前源码摘要")
  args = parser.parse_args()
  check_contract.check()
  check_links()
  for js in sorted((ROOT / "frontend/js").glob("*.js")):
    subprocess.run(["node", "--check", str(js)], check=True)
  subprocess.run(["node", "--test", "tools/_check_demand.js"], cwd=ROOT, check=True)
  subprocess.run(["node", "tools/evaluate_demand.js"], cwd=ROOT, check=True)
  if args.check_report:
    data = json.loads(REPORT.read_text(encoding="utf-8"))
    if data["sourceSha256"] != source_digest():
      raise ValueError("集成测试记录与当前代码不同，请在独立测试环境重新执行完整回归")
    from verify_all import suites
    expected = suites(full=True, browser=True)
    if (not data["secondInstance"] or [r["script"] for r in data["results"]] != expected
        or any(r["exitCode"] != 0 for r in data["results"])):
      raise ValueError("记录未覆盖全部双实例检查，或存在失败")
    print(f"[PASS] 源码摘要与 {len(expected)} 套双实例集成测试记录相符，本次未重跑集成测试")


if __name__ == "__main__":
  main()
