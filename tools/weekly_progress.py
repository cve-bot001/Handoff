#!/usr/bin/env python3
"""Summarize real non-merge commits reachable from a revision, including empty weeks."""
import argparse
from collections import Counter, defaultdict
from datetime import date, timedelta
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]


def git(*args):
  return subprocess.check_output(["git", *args], cwd=ROOT, text=True, encoding="utf-8").strip()


def summary(ref):
  if git("rev-parse", "--is-shallow-repository") == "true":
    raise SystemExit("浅克隆不包含完整历史。请使用完整克隆，或先运行 git fetch --unshallow。")
  commit = git("rev-parse", "--verify", "--end-of-options", ref + "^{commit}")
  rows = git("log", "--no-merges", "--format=%as%x09%h%x09%an", commit).splitlines()
  weeks = defaultdict(list)
  authors = Counter()
  for row in rows:
    stamp, short, author = row.split("\t", 2)
    d = date.fromisoformat(stamp)
    weeks[d - timedelta(days=d.weekday())].append((stamp, short, author))
    authors[author] += 1
  print(f"截至 {commit[:7]}，非合并提交 {len(rows)} 条，作者 {len(authors)} 位，有提交的周数 {len(weeks)}")
  if not weeks:
    return
  print("| 周一 | 提交数 | 作者及提交数 | 本周提交 |")
  print("| --- | ---: | --- | --- |")
  day = min(weeks)
  last = max(weeks)
  while day <= last:
    items = sorted(weeks.get(day, []))
    people = Counter(name for _, _, name in items)
    names = "、".join(f"{k} {v}" for k, v in sorted(people.items()))
    ids = " ".join(h for _, h, _ in items)
    print(f"| {day} | {len(items)} | {names or '—'} | {ids or '无提交'} |")
    day += timedelta(days=7)


if __name__ == "__main__":
  cli = argparse.ArgumentParser(description=__doc__)
  cli.add_argument("revision", nargs="?", default="HEAD", help="要统计的提交、分支或标签")
  summary(cli.parse_args().revision)
