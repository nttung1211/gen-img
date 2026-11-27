#!/usr/bin/env python3
"""Ráp prompt tạo ảnh từ thư viện khối (library/) theo một công thức (recipes/*.json).

Cách dùng:
  python3 scripts/build.py recipes/angel-foot-on-satan.json
  python3 scripts/build.py recipes/angel-foot-on-satan.json --set angel_side=right
  python3 scripts/build.py --list              # liệt kê các khối và ghi chú
  python3 scripts/build.py --list wings        # lọc theo từ khóa

Kết quả ghi vào prompts/<tên>.txt (văn xuôi, dán vào Figma/Gemini/Flow)
và prompts/<tên>.json (dạng JSON theo từng phần, cho Gemini/Nano Banana).
Không cần cài thư viện ngoài.
"""
import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LIB = ROOT / "library"
OUT = ROOT / "prompts"
VAR_RE = re.compile(r"\{\{\s*(\w+)\s*\}\}")


def parse_block(path):
    """Đọc một khối: front matter đơn giản (key: value, danh sách '- ') + thân văn bản."""
    raw = path.read_text(encoding="utf-8")
    meta, body = {}, raw
    if raw.startswith("---\n"):
        end = raw.find("\n---\n", 4)
        if end == -1:
            raise ValueError(f"{path}: thiếu dòng '---' đóng phần đầu")
        head, body = raw[4:end], raw[end + 5:]
        key = None
        for line in head.splitlines():
            if not line.strip():
                continue
            if line.lstrip().startswith("- ") and key:
                if not isinstance(meta.get(key), list):
                    meta[key] = []
                meta[key].append(line.lstrip()[2:].strip())
            elif ":" in line:
                key, val = line.split(":", 1)
                key, val = key.strip(), val.strip()
                meta[key] = val if val else []
    return meta, body.strip()


def subst(text, variables, where):
    def rep(m):
        k = m.group(1)
        if k not in variables:
            raise KeyError(f"{where}: thiếu biến '{k}' (thêm vào 'vars' của công thức hoặc dùng --set {k}=...)")
        return str(variables[k])
    return VAR_RE.sub(rep, text)


def block_path(ref):
    p = LIB / f"{ref}.md"
    if not p.exists():
        raise FileNotFoundError(f"Không tìm thấy khối: library/{ref}.md")
    return p


def build(recipe, variables):
    parts = []
    for ref in recipe["blocks"]:
        ref = subst(ref, variables, "blocks")
        meta, body = parse_block(block_path(ref))
        parts.append({
            "block": ref,
            "section": meta.get("section") or ref,
            "join": meta.get("join") or "paragraph",
            "text": subst(body, variables, ref),
        })
    for extra in recipe.get("extra", []):
        parts.append({"block": "extra", "section": "EXTRA", "join": "paragraph",
                      "text": subst(extra, variables, "extra")})

    text = ""
    for i, p in enumerate(parts):
        if i == 0:
            text = p["text"]
        elif p["join"] == "space":
            text += " " + p["text"]
        else:
            text += "\n\n" + p["text"]

    sections = {}
    for p in parts:
        key = p["section"]
        sections[key] = (sections[key] + " " + p["text"]) if key in sections else p["text"]
    return text, sections, parts


def output_name(recipe, variables):
    suffix = "+".join(f"{k}={v}" for k, v in sorted(variables.items()))
    return recipe["id"] + (f"__{suffix}" if suffix else "")


def list_blocks(keyword=None):
    for path in sorted(LIB.rglob("*.md")):
        ref = str(path.relative_to(LIB))[:-3]
        meta, body = parse_block(path)
        if keyword and keyword.lower() not in (ref + body).lower():
            continue
        print(f"{ref}  [{meta.get('section', '')}, v{meta.get('version', '?')}]")
        for note in meta.get("notes") or []:
            print(f"    - {note}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("recipe", nargs="?", help="đường dẫn tới recipes/<tên>.json")
    ap.add_argument("--set", action="append", default=[], metavar="KEY=VALUE", help="ghi đè biến của công thức")
    ap.add_argument("--list", nargs="?", const="", metavar="TỪ_KHÓA", help="liệt kê các khối")
    ap.add_argument("--stdout-only", action="store_true", help="chỉ in ra, không ghi file")
    args = ap.parse_args()

    if args.list is not None:
        list_blocks(args.list or None)
        return
    if not args.recipe:
        ap.error("cần đường dẫn công thức, hoặc dùng --list")

    recipe = json.loads(Path(args.recipe).read_text(encoding="utf-8"))
    variables = dict(recipe.get("vars", {}))
    for kv in args.set:
        k, _, v = kv.partition("=")
        variables[k.strip()] = v.strip()

    text, sections, parts = build(recipe, variables)
    print(text)

    if not args.stdout_only:
        OUT.mkdir(exist_ok=True)
        name = output_name(recipe, variables)
        (OUT / f"{name}.txt").write_text(text + "\n", encoding="utf-8")
        payload = {
            "recipe": recipe["id"],
            "vars": variables,
            "settings": recipe.get("settings", {}),
            "prompt": sections,
        }
        (OUT / f"{name}.json").write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"\n[đã ghi] prompts/{name}.txt và prompts/{name}.json", file=sys.stderr)


if __name__ == "__main__":
    try:
        main()
    except (FileNotFoundError, KeyError, ValueError) as e:
        print(f"Lỗi: {e}", file=sys.stderr)
        sys.exit(1)
