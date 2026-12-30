#!/usr/bin/env python3
"""Keep the route table complete for this project's Spring MVC mapping style."""
from collections import Counter
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
CONTROLLERS = ROOT / "backend/src/main/java/edu/neusoft/tongchuangji/controller"
CONTRACT = ROOT / "docs/api/api-contract.md"
MAPPING = re.compile(r'@(Get|Post|Put|Delete|Patch)Mapping(?:\("([^"]*)"\))?')
ROW = re.compile(r"^\| (GET|POST|PUT|DELETE|PATCH) \| \x60([^\x60]+)\x60 \|")


def check():
  code = Counter()
  for path in CONTROLLERS.glob("*Controller.java"):
    source = path.read_text(encoding="utf-8")
    root = re.search(r'@RequestMapping\("([^"]+)"\)', source)
    for method, suffix in MAPPING.findall(source):
      route = (root.group(1) if root else "") + suffix
      code[(method.upper(), route)] += 1

  documented = Counter()
  for number, line in enumerate(CONTRACT.read_text(encoding="utf-8").splitlines(), 1):
    m = ROW.match(line)
    if not m:
      continue
    cells = re.split(r"(?<!\\)\|", line)[1:-1]
    if len(cells) != 6 or any(not c.strip() for c in cells):
      raise ValueError(f"{CONTRACT.name}:{number} 需要六个非空单元格")
    documented[(m[1], m[2].split("?")[0])] += 1

  if documented != code or any(n != 1 for n in code.values()) or not code:
    raise ValueError(f"缺少 {list((code - documented).elements())}，"
                     f"多余 {list((documented - code).elements())}，"
                     f"重复声明 {[k for k, n in code.items() if n != 1]}")
  print(f"[PASS] {len(code)} 个 HTTP 路由与契约逐项对应，"
        f"其中 {sum(m == 'POST' for m, _ in code)} 个 POST")


if __name__ == "__main__":
  check()
