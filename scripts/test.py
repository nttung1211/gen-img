#!/usr/bin/env python3
"""Kiểm tra: mỗi file tests/expected/<recipe>__<biến>.txt phải trùng từng chữ
với prompt ráp lại từ thư viện. Chạy sau khi sửa khối để biết có làm hỏng
một công thức đã kiểm chứng hay không.

  python3 scripts/test.py
"""
import difflib
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build import ROOT, build  # noqa: E402

failed = 0
for exp in sorted((ROOT / "tests" / "expected").glob("*.txt")):
    rid, _, varpart = exp.stem.partition("__")
    recipe = json.loads((ROOT / "recipes" / f"{rid}.json").read_text(encoding="utf-8"))
    variables = dict(recipe.get("vars", {}))
    for kv in filter(None, varpart.split("+")):
        k, _, v = kv.partition("=")
        if k not in variables:
            raise SystemExit(f"{exp.name}: biến '{k}' không có trong công thức {rid}")
        variables[k] = v
    got, _, _ = build(recipe, variables)
    want = exp.read_text(encoding="utf-8").strip()
    if got.strip() == want:
        print(f"OK    {exp.name}")
    else:
        failed += 1
        print(f"KHÁC  {exp.name}")
        for line in difflib.unified_diff(want.splitlines(), got.splitlines(), "expected", "built", lineterm=""):
            print("   ", line)
sys.exit(1 if failed else 0)
