/**
 * Gallery: xem ảnh đã tạo và prompt của từng ảnh.
 *
 *   npm run gallery                         (cổng 3333)
 *   IMAGES_DIR=/đường/dẫn/ảnh npm run gallery
 *
 * Ảnh lấy từ IMAGES_DIR (mặc định: outputs/). Prompt của ảnh là file .txt
 * cùng tên nằm cạnh ảnh; thông tin thêm lấy từ log/generations.jsonl.
 * Mặc định chỉ nghe 127.0.0.1 (máy khác trong LAN không vào được).
 * Truy cập từ xa qua Tailscale: chạy một lần `tailscale serve --bg 3333`,
 * rồi mở https://<tên-máy>.<tailnet>.ts.net. Muốn nghe địa chỉ khác: HOST=...
 */
import express from "express";
import type { Request, Response } from "express";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const IMAGES_DIR = resolve(process.env.IMAGES_DIR ?? join(ROOT, "outputs"));
const LOG_FILE = join(ROOT, "log", "generations.jsonl");
const PORT = Number(process.env.PORT ?? 3333);
const HOST = process.env.HOST ?? "127.0.0.1";
const IMAGE_EXT = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif"]);

interface LogEntry {
  date?: string;
  image?: string;
  recipe?: string;
  vars?: Record<string, string>;
  tool?: string;
  model?: string;
  size?: string;
  rating?: string;
  notes?: string;
  figma?: { file?: string; node?: string };
}

interface ImageInfo {
  file: string;
  modified: Date;
  bytes: number;
  width?: number;
  height?: number;
  prompt?: string;
  log?: LogEntry;
}

/** Đọc kích thước ảnh PNG từ phần đầu file (IHDR), không cần thư viện. */
function pngSize(path: string): { width: number; height: number } | undefined {
  const head = readFileSync(path).subarray(0, 24);
  if (head.length < 24 || head.toString("ascii", 12, 16) !== "IHDR") return undefined;
  return { width: head.readUInt32BE(16), height: head.readUInt32BE(20) };
}

/** Dòng nhật ký mới nhất của mỗi ảnh, khoá theo tên file. */
function readLog(): Map<string, LogEntry> {
  const byFile = new Map<string, LogEntry>();
  if (!existsSync(LOG_FILE)) return byFile;
  for (const line of readFileSync(LOG_FILE, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const entry = JSON.parse(line) as LogEntry;
      if (entry.image) byFile.set(basename(entry.image), entry);
    } catch {
      // bỏ qua dòng hỏng
    }
  }
  return byFile;
}

/** Danh sách ảnh, mới nhất trước. Đọc lại mỗi lần để thấy ngay ảnh mới. */
function listImages(): ImageInfo[] {
  if (!existsSync(IMAGES_DIR)) return [];
  const log = readLog();
  return readdirSync(IMAGES_DIR)
    .filter((f) => IMAGE_EXT.has(extname(f).toLowerCase()))
    .map((file) => {
      const path = join(IMAGES_DIR, file);
      const stat = statSync(path);
      const promptPath = join(IMAGES_DIR, basename(file, extname(file)) + ".txt");
      const size = extname(file).toLowerCase() === ".png" ? pngSize(path) : undefined;
      return {
        file,
        modified: stat.mtime,
        bytes: stat.size,
        ...size,
        prompt: existsSync(promptPath) ? readFileSync(promptPath, "utf8").trim() : undefined,
        log: log.get(file),
      };
    })
    .sort((a, b) => b.modified.getTime() - a.modified.getTime());
}

function esc(value: unknown): string {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

const STYLE = `
  :root { color-scheme: dark; --bg:#111; --panel:#1b1b1b; --line:#2c2c2c; --text:#e8e6e3; --muted:#9a968f; --accent:#d4a24c; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--text); font:15px/1.5 system-ui, sans-serif; }
  header { padding:16px 24px; border-bottom:1px solid var(--line); display:flex; gap:16px; align-items:baseline; }
  header h1 { margin:0; font-size:18px; font-weight:600; }
  header span, .muted { color:var(--muted); font-size:13px; }
  a { color:var(--accent); text-decoration:none; }
  .grid { display:grid; grid-template-columns:repeat(auto-fill, minmax(220px, 1fr)); gap:12px; padding:24px; }
  .card { display:block; background:var(--panel); border:1px solid var(--line); border-radius:8px; overflow:hidden; }
  .card:hover { border-color:var(--accent); }
  .card img { display:block; width:100%; aspect-ratio:3/4; object-fit:cover; background:#000; }
  .card div { padding:8px 10px; font-size:12px; color:var(--muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .card .noprompt { color:#c0605a; }
  .detail { display:grid; grid-template-columns:minmax(0, 3fr) minmax(320px, 2fr); gap:24px; padding:24px; }
  @media (max-width: 900px) { .detail { grid-template-columns:1fr; } }
  .detail img { width:100%; height:auto; border-radius:8px; background:#000; }
  table { border-collapse:collapse; width:100%; font-size:14px; margin-bottom:20px; }
  th, td { text-align:left; vertical-align:top; padding:6px 8px; border-bottom:1px solid var(--line); }
  th { color:var(--muted); font-weight:500; width:90px; }
  .prompt-head { display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; }
  .prompt-head h2 { margin:0; font-size:15px; }
  button { background:var(--accent); color:#111; border:0; border-radius:6px; padding:6px 14px; font-weight:600; cursor:pointer; }
  pre { white-space:pre-wrap; background:var(--panel); border:1px solid var(--line); border-radius:8px; padding:14px; font:13px/1.55 ui-monospace, monospace; max-height:70vh; overflow:auto; }
`;

function page(title: string, body: string): string {
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title><style>${STYLE}</style></head><body>${body}</body></html>`;
}

const fileUrl = (file: string) => `/files/${encodeURIComponent(file)}`;
const detailUrl = (file: string) => `/image/${encodeURIComponent(file)}`;

const app = express();

app.get("/", (_req: Request, res: Response) => {
  const images = listImages();
  const cards = images
    .map(
      (img) => `<a class="card" href="${detailUrl(img.file)}">
  <img src="${fileUrl(img.file)}" alt="${esc(img.file)}" loading="lazy">
  <div${img.prompt ? "" : ' class="noprompt"'} title="${esc(img.file)}">${esc(img.file)}${img.prompt ? "" : " (không có prompt)"}</div>
</a>`,
    )
    .join("\n");
  res.send(
    page(
      "Gallery",
      `<header><h1>Gallery</h1><span>${images.length} ảnh</span></header>
<main class="grid">${cards || '<p class="muted">Chưa có ảnh nào.</p>'}</main>`,
    ),
  );
});

app.get("/image/:name", (req: Request, res: Response) => {
  const img = listImages().find((i) => i.file === req.params.name);
  if (!img) {
    res.status(404).send(page("Không tìm thấy", `<header><a href="/">← Gallery</a></header><p style="padding:24px">Không có ảnh này.</p>`));
    return;
  }
  const log = img.log;
  const rows: [string, string | undefined][] = [
    ["Tệp", img.file],
    ["Kích thước", img.width ? `${img.width} × ${img.height}` : undefined],
    ["Dung lượng", `${(img.bytes / 1024 / 1024).toFixed(1)} MB`],
    ["Ngày", log?.date ?? img.modified.toISOString().slice(0, 10)],
    ["Recipe", log?.recipe ? log.recipe + (log.vars && Object.keys(log.vars).length ? ` (${Object.entries(log.vars).map(([k, v]) => `${k}=${v}`).join(", ")})` : "") : undefined],
    ["Công cụ", [log?.tool, log?.model].filter(Boolean).join(" · ") || undefined],
    ["Đánh giá", log?.rating],
    ["Ghi chú", log?.notes],
  ];
  const table = rows
    .filter(([, v]) => v)
    .map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`)
    .join("");
  const prompt = img.prompt
    ? `<div class="prompt-head"><h2>Prompt</h2><button id="copy">Chép prompt</button></div><pre id="prompt">${esc(img.prompt)}</pre>`
    : `<p class="muted">Ảnh này không có file prompt (.txt cùng tên) bên cạnh.</p>`;
  res.send(
    page(
      img.file,
      `<header><a href="/" id="back">← Gallery</a><h1>${esc(img.file)}</h1></header>
<main class="detail">
  <a href="${fileUrl(img.file)}" target="_blank"><img src="${fileUrl(img.file)}" alt="${esc(img.file)}"></a>
  <section><table>${table}</table>${prompt}</section>
</main>
<script>
// Vào từ trang gallery thì "← Gallery" quay lại như nút Back, để trình duyệt giữ vị trí cuộn.
document.getElementById("back").addEventListener("click", (e) => {
  const ref = document.referrer && new URL(document.referrer);
  if (ref && ref.origin === location.origin && ref.pathname === "/" && history.length > 1) {
    e.preventDefault();
    history.back();
  }
});
const btn = document.getElementById("copy");
if (btn) btn.addEventListener("click", async () => {
  const text = document.getElementById("prompt").textContent;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Truy cập qua http (ví dụ Tailscale) không có clipboard API: dùng cách cũ.
    const ta = Object.assign(document.createElement("textarea"), { value: text });
    document.body.append(ta); ta.select(); document.execCommand("copy"); ta.remove();
  }
  btn.textContent = "Đã chép"; setTimeout(() => (btn.textContent = "Chép prompt"), 1500);
});
</script>`,
    ),
  );
});

app.get("/files/:name", (req: Request, res: Response) => {
  const name = String(req.params.name);
  // Chỉ phục vụ ảnh có trong danh sách, chặn đường dẫn kiểu ../
  if (!IMAGE_EXT.has(extname(name).toLowerCase()) || basename(name) !== name || !existsSync(join(IMAGES_DIR, name))) {
    res.sendStatus(404);
    return;
  }
  res.sendFile(name, { root: IMAGES_DIR, maxAge: "1h" });
});

app.listen(PORT, HOST, () => {
  console.log(`Gallery: http://${HOST}:${PORT}  (ảnh: ${IMAGES_DIR})`);
});
