/**
 * Ráp prompt tạo ảnh từ thư viện khối (library/) theo một công thức (recipes/*.json).
 *
 * Cách dùng:
 *   node scripts/build.ts recipes/angel-foot-on-satan.json
 *   node scripts/build.ts recipes/angel-foot-on-satan.json --set angel_side=right
 *   node scripts/build.ts --list              # liệt kê các khối và ghi chú
 *   node scripts/build.ts --list wings        # lọc theo từ khóa
 *
 * Kết quả ghi vào prompts/<tên>.txt (văn xuôi, dán vào Figma/Gemini/Flow)
 * và prompts/<tên>.json (dạng JSON theo từng phần, cho Gemini/Nano Banana).
 * Cần Node 22.18+ (chạy .ts trực tiếp). Không cần cài thư viện ngoài.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const LIB = join(ROOT, "library");
const OUT = join(ROOT, "prompts");
const VAR_RE = /\{\{\s*(\w+)\s*\}\}/g;

export type Vars = Record<string, string>;

export interface Recipe {
  id: string;
  title?: string;
  status?: string;
  settings?: Record<string, string>;
  vars?: Vars;
  blocks: string[];
  extra?: string[];
}

interface BlockMeta {
  section?: string;
  join?: string;
  version?: string;
  notes?: string[];
  [key: string]: string | string[] | undefined;
}

export interface Part {
  block: string;
  section: string;
  join: string;
  text: string;
}

class UserError extends Error {}

/** Đọc một khối: front matter đơn giản (key: value, danh sách "- ") + thân văn bản. */
export function parseBlock(path: string): { meta: BlockMeta; body: string } {
  const raw = readFileSync(path, "utf8");
  const meta: BlockMeta = {};
  let body = raw;
  if (raw.startsWith("---\n")) {
    const end = raw.indexOf("\n---\n", 4);
    if (end === -1) throw new UserError(`${path}: thiếu dòng '---' đóng phần đầu`);
    const head = raw.slice(4, end);
    body = raw.slice(end + 5);
    let key: string | null = null;
    for (const line of head.split("\n")) {
      if (!line.trim()) continue;
      const trimmed = line.trimStart();
      if (trimmed.startsWith("- ") && key) {
        const current = meta[key];
        const list = Array.isArray(current) ? current : [];
        list.push(trimmed.slice(2).trim());
        meta[key] = list;
      } else if (line.includes(":")) {
        const idx = line.indexOf(":");
        key = line.slice(0, idx).trim();
        const val = line.slice(idx + 1).trim();
        meta[key] = val ? val : [];
      }
    }
  }
  return { meta, body: body.trim() };
}

function subst(text: string, vars: Vars, where: string): string {
  return text.replace(VAR_RE, (_m, k: string) => {
    if (!(k in vars)) {
      throw new UserError(`${where}: thiếu biến '${k}' (thêm vào 'vars' của công thức hoặc dùng --set ${k}=...)`);
    }
    return String(vars[k]);
  });
}

function blockPath(ref: string): string {
  const p = join(LIB, `${ref}.md`);
  if (!existsSync(p)) throw new UserError(`Không tìm thấy khối: library/${ref}.md`);
  return p;
}

function str(v: string | string[] | undefined): string | undefined {
  return typeof v === "string" && v ? v : undefined;
}

export function build(recipe: Recipe, vars: Vars): { text: string; sections: Record<string, string>; parts: Part[] } {
  const parts: Part[] = [];
  for (const rawRef of recipe.blocks) {
    const ref = subst(rawRef, vars, "blocks");
    const { meta, body } = parseBlock(blockPath(ref));
    parts.push({
      block: ref,
      section: str(meta.section) ?? ref,
      join: str(meta.join) ?? "paragraph",
      text: subst(body, vars, ref),
    });
  }
  for (const extra of recipe.extra ?? []) {
    parts.push({ block: "extra", section: "EXTRA", join: "paragraph", text: subst(extra, vars, "extra") });
  }

  let text = "";
  parts.forEach((p, i) => {
    if (i === 0) text = p.text;
    else if (p.join === "space") text += " " + p.text;
    else if (p.join === "line") text += "\n" + p.text;
    else text += "\n\n" + p.text;
  });

  const sections: Record<string, string> = {};
  for (const p of parts) {
    sections[p.section] = p.section in sections ? `${sections[p.section]} ${p.text}` : p.text;
  }
  return { text, sections, parts };
}

export function outputName(recipe: Recipe, vars: Vars): string {
  const suffix = Object.keys(vars)
    .sort()
    .map((k) => `${k}=${vars[k]}`)
    .join("+");
  return recipe.id + (suffix ? `__${suffix}` : "");
}

export function loadRecipe(path: string): Recipe {
  return JSON.parse(readFileSync(path, "utf8")) as Recipe;
}

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (name.endsWith(".md")) out.push(full);
  }
  return out;
}

function listBlocks(keyword?: string): void {
  // Sắp xếp theo đường dẫn tương đối, giống bản Python cũ.
  const files = walk(LIB)
    .map((full) => ({ full, ref: relative(LIB, full).split(sep).join("/").slice(0, -3) }))
    .sort((a, b) => (a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0));
  for (const { full, ref } of files) {
    const { meta, body } = parseBlock(full);
    if (keyword && !(ref + body).toLowerCase().includes(keyword.toLowerCase())) continue;
    console.log(`${ref}  [${str(meta.section) ?? ""}, v${str(meta.version) ?? "?"}]`);
    for (const note of Array.isArray(meta.notes) ? meta.notes : []) console.log(`    - ${note}`);
  }
}

function main(): void {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      set: { type: "string", multiple: true, default: [] },
      list: { type: "boolean", default: false },
      "stdout-only": { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });

  if (values.help) {
    console.log("node scripts/build.ts <recipes/x.json> [--set KEY=VALUE ...] [--stdout-only]\nnode scripts/build.ts --list [từ_khóa]");
    return;
  }
  if (values.list) {
    listBlocks(positionals[0]);
    return;
  }
  const recipePath = positionals[0];
  if (!recipePath) throw new UserError("cần đường dẫn công thức, hoặc dùng --list");

  const recipe = loadRecipe(recipePath);
  const vars: Vars = { ...(recipe.vars ?? {}) };
  for (const kv of values.set ?? []) {
    const idx = kv.indexOf("=");
    if (idx === -1) throw new UserError(`--set cần dạng KEY=VALUE, nhận được '${kv}'`);
    vars[kv.slice(0, idx).trim()] = kv.slice(idx + 1).trim();
  }

  const { text, sections } = build(recipe, vars);
  console.log(text);

  if (!values["stdout-only"]) {
    mkdirSync(OUT, { recursive: true });
    const name = outputName(recipe, vars);
    writeFileSync(join(OUT, `${name}.txt`), text + "\n", "utf8");
    const payload = { recipe: recipe.id, vars, settings: recipe.settings ?? {}, prompt: sections };
    writeFileSync(join(OUT, `${name}.json`), JSON.stringify(payload, null, 2) + "\n", "utf8");
    console.error(`\n[đã ghi] prompts/${name}.txt và prompts/${name}.json`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    main();
  } catch (e) {
    if (e instanceof UserError || (e instanceof Error && "code" in e)) {
      console.error(`Lỗi: ${e.message}`);
      process.exit(1);
    }
    throw e;
  }
}
