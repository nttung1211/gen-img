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
  .card { display:flex; flex-direction:column; background:var(--panel); border:1px solid var(--line); border-radius:8px; overflow:hidden; transition:border-color .15s; }
  .card:hover { border-color:var(--accent); }
  .card-img { display:block; width:100%; padding:0; border:0; background:#000; cursor:zoom-in; border-radius:0; }
  .card-img:focus-visible { outline:2px solid var(--accent); outline-offset:-2px; }
  .card img { display:block; width:100%; aspect-ratio:3/4; object-fit:cover; background:#000; }
  .card-name { display:block; padding:8px 10px; font-size:12px; color:var(--muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; border-top:1px solid var(--line); }
  .card-name:hover { color:var(--accent); text-decoration:underline; }
  .card .noprompt { color:#c0605a; }
  .card .noprompt:hover { color:#e07a74; }
  .detail { display:grid; grid-template-columns:minmax(0, 3fr) minmax(320px, 2fr); gap:24px; padding:24px; }
  @media (max-width: 900px) { .detail { grid-template-columns:1fr; } }
  .detail-img-btn { display:block; width:100%; padding:0; border:0; background:transparent; cursor:zoom-in; border-radius:8px; overflow:hidden; align-self:start; }
  .detail-img-btn:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
  .detail img { display:block; width:100%; height:auto; border-radius:8px; background:#000; }
  table { border-collapse:collapse; width:100%; font-size:14px; margin-bottom:20px; }
  th, td { text-align:left; vertical-align:top; padding:6px 8px; border-bottom:1px solid var(--line); }
  th { color:var(--muted); font-weight:500; width:90px; }
  .prompt-head { display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; }
  .prompt-head h2 { margin:0; font-size:15px; }
  button { background:var(--accent); color:#111; border:0; border-radius:6px; padding:6px 14px; font-weight:600; cursor:pointer; }
  pre { white-space:pre-wrap; background:var(--panel); border:1px solid var(--line); border-radius:8px; padding:14px; font:13px/1.55 ui-monospace, monospace; max-height:70vh; overflow:auto; }

  dialog.lightbox {
    margin:0; padding:0; border:0; width:100vw; height:100dvh; max-width:none; max-height:none;
    background:transparent; color:var(--text); overflow:hidden;
  }
  dialog.lightbox:modal { overscroll-behavior:contain; }
  dialog.lightbox::backdrop {
    background:rgba(8, 8, 8, 0.92); backdrop-filter:blur(6px);
    overflow:hidden; overscroll-behavior:contain;
  }
  dialog.lightbox[open] { display:flex; flex-direction:column; }
  .lb-bar {
    display:flex; align-items:center; justify-content:space-between; gap:12px;
    padding:12px 16px; background:rgba(17, 17, 17, 0.85); border-bottom:1px solid var(--line);
    flex-shrink:0;
  }
  .lb-meta { display:flex; align-items:baseline; gap:10px; min-width:0; }
  .lb-count { color:var(--muted); font-size:13px; white-space:nowrap; font-variant-numeric:tabular-nums; }
  .lb-title { font-size:14px; font-weight:500; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .lb-actions { display:flex; align-items:center; gap:8px; flex-shrink:0; }
  .lb-btn {
    display:inline-flex; align-items:center; justify-content:center; gap:6px;
    background:var(--panel); color:var(--text); border:1px solid var(--line); border-radius:6px;
    padding:6px 12px; font-size:13px; font-weight:500; cursor:pointer; line-height:1.2;
  }
  .lb-btn:hover { border-color:var(--accent); color:var(--accent); }
  .lb-btn[aria-pressed="true"] { border-color:var(--accent); color:var(--accent); }
  .lb-close { font-size:18px; padding:4px 10px; line-height:1; }
  .lb-stage {
    position:relative; flex:1 1 auto; min-height:0;
    display:flex; align-items:center; justify-content:center;
    padding:16px 64px; touch-action:pan-y; user-select:none;
  }
  .lb-stage.single { padding:16px 24px; }
  .lb-stage img {
    max-width:100%; max-height:100%; width:auto; height:auto;
    object-fit:contain; border-radius:6px; background:#000;
    box-shadow:0 12px 40px rgba(0, 0, 0, 0.6);
  }
  .lb-nav {
    position:absolute; top:50%; transform:translateY(-50%);
    width:44px; height:44px; padding:0; border-radius:999px;
    background:rgba(27, 27, 27, 0.8); color:var(--text); border:1px solid var(--line);
    font-size:24px; line-height:1; display:flex; align-items:center; justify-content:center;
  }
  .lb-nav:hover { border-color:var(--accent); color:var(--accent); background:rgba(27, 27, 27, 0.95); }
  .lb-prev { left:12px; }
  .lb-next { right:12px; }
  .lb-thumbs {
    display:flex; gap:8px; padding:10px 16px; overflow-x:auto; flex-shrink:0;
    background:rgba(17, 17, 17, 0.9); border-top:1px solid var(--line);
    scrollbar-width:thin;
  }
  .lb-thumbs[hidden] { display:none; }
  .lb-thumb {
    flex:0 0 auto; width:54px; height:72px; padding:0; border:2px solid transparent;
    border-radius:5px; overflow:hidden; background:#000; opacity:0.6; transition:opacity .15s, border-color .15s;
  }
  .lb-thumb:hover { opacity:0.9; }
  .lb-thumb.active { border-color:var(--accent); opacity:1; }
  .lb-thumb img { display:block; width:100%; height:100%; object-fit:cover; }
  @media (max-width: 640px) {
    .lb-stage { padding:12px 12px; }
    .lb-nav { width:38px; height:38px; font-size:20px; }
    .lb-prev { left:8px; }
    .lb-next { right:8px; }
    .lb-thumb { width:44px; height:58px; }
  }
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
      (img, idx) => `<article class="card">
  <button type="button" class="card-img" data-index="${idx}" aria-label="Xem ảnh ${esc(img.file)}">
    <img src="${fileUrl(img.file)}" alt="${esc(img.file)}" loading="lazy">
  </button>
  <a class="card-name${img.prompt ? "" : " noprompt"}" href="${detailUrl(img.file)}" title="${esc(img.file)}">${esc(img.file)}${img.prompt ? "" : " (không có prompt)"}</a>
</article>`,
    )
    .join("\n");
  const galleryData = JSON.stringify(
    images.map((img) => ({ file: img.file, src: fileUrl(img.file), detail: detailUrl(img.file) })),
  ).replaceAll("<", "\\u003c");
  res.send(
    page(
      "Gallery",
      `<header><h1>Gallery</h1><span>${images.length} ảnh</span></header>
<main class="grid">${cards || '<p class="muted">Chưa có ảnh nào.</p>'}</main>
<dialog id="lightbox" class="lightbox" closedby="any" aria-label="Trình chiếu ảnh">
  <div class="lb-bar">
    <div class="lb-meta">
      <span class="lb-count" id="lb-count"></span>
      <span class="lb-title" id="lb-title"></span>
    </div>
    <div class="lb-actions">
      <button type="button" class="lb-btn" id="lb-toggle-thumbs" aria-pressed="true" aria-controls="lb-thumbs">Thumbnail</button>
      <a class="lb-btn" id="lb-detail" href="#">Chi tiết</a>
      <button type="button" class="lb-btn lb-close" id="lb-close" aria-label="Đóng">×</button>
    </div>
  </div>
  <div class="lb-stage" id="lb-stage">
    <button type="button" class="lb-nav lb-prev" id="lb-prev" aria-label="Ảnh trước">‹</button>
    <img id="lb-img" alt="">
    <button type="button" class="lb-nav lb-next" id="lb-next" aria-label="Ảnh sau">›</button>
  </div>
  <div class="lb-thumbs" id="lb-thumbs" role="list" aria-label="Danh sách ảnh thu nhỏ"></div>
</dialog>
<script id="gallery-data" type="application/json">${galleryData}</script>
<script>
(() => {
  const items = JSON.parse(document.getElementById("gallery-data").textContent || "[]");
  if (!items.length) return;
  const dialog = document.getElementById("lightbox");
  const stage = document.getElementById("lb-stage");
  const imgEl = document.getElementById("lb-img");
  const countEl = document.getElementById("lb-count");
  const titleEl = document.getElementById("lb-title");
  const detailEl = document.getElementById("lb-detail");
  const prevBtn = document.getElementById("lb-prev");
  const nextBtn = document.getElementById("lb-next");
  const closeBtn = document.getElementById("lb-close");
  const toggleThumbsBtn = document.getElementById("lb-toggle-thumbs");
  const thumbsEl = document.getElementById("lb-thumbs");

  let current = 0;
  let thumbsBuilt = false;
  let showThumbs = true;
  try {
    const saved = localStorage.getItem("gallery.showThumbs");
    if (saved !== null) showThumbs = saved === "1";
  } catch {}

  const hasMultiple = items.length > 1;
  if (!hasMultiple) {
    prevBtn.hidden = true;
    nextBtn.hidden = true;
    toggleThumbsBtn.hidden = true;
    thumbsEl.hidden = true;
    stage.classList.add("single");
  }

  function applyThumbsVisibility() {
    if (!hasMultiple) return;
    thumbsEl.hidden = !showThumbs;
    toggleThumbsBtn.setAttribute("aria-pressed", String(showThumbs));
    if (showThumbs) scrollActiveThumb(false);
  }

  function buildThumbs() {
    if (thumbsBuilt || !hasMultiple) return;
    thumbsBuilt = true;
    const frag = document.createDocumentFragment();
    items.forEach((item, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "lb-thumb";
      btn.setAttribute("aria-label", item.file);
      btn.dataset.index = String(idx);
      const im = document.createElement("img");
      im.src = item.src;
      im.alt = item.file;
      im.loading = "lazy";
      btn.append(im);
      btn.addEventListener("click", () => show(idx));
      frag.append(btn);
    });
    thumbsEl.append(frag);
  }

  function scrollActiveThumb(smooth) {
    const active = thumbsEl.children[current];
    if (active) active.scrollIntoView({ behavior: smooth ? "smooth" : "instant", inline: "center", block: "nearest" });
  }

  function preload(idx) {
    const im = new Image();
    im.src = items[(idx + items.length) % items.length].src;
  }

  function show(idx, smoothThumb = true) {
    current = (idx + items.length) % items.length;
    const item = items[current];
    imgEl.src = item.src;
    imgEl.alt = item.file;
    countEl.textContent = (current + 1) + " / " + items.length;
    titleEl.textContent = item.file;
    titleEl.title = item.file;
    detailEl.href = item.detail;
    if (hasMultiple && thumbsBuilt) {
      for (let i = 0; i < thumbsEl.children.length; i++) {
        thumbsEl.children[i].classList.toggle("active", i === current);
      }
      if (showThumbs) scrollActiveThumb(smoothThumb);
      preload(current + 1);
      preload(current - 1);
    }
  }

  function openAt(idx) {
    buildThumbs();
    applyThumbsVisibility();
    show(idx, false);
    if (!dialog.open) dialog.showModal();
    if (hasMultiple && showThumbs) scrollActiveThumb(false);
  }

  document.querySelectorAll(".card-img").forEach((btn) => {
    btn.addEventListener("click", () => openAt(Number(btn.dataset.index)));
  });
  prevBtn.addEventListener("click", () => show(current - 1));
  nextBtn.addEventListener("click", () => show(current + 1));
  closeBtn.addEventListener("click", () => dialog.close());
  toggleThumbsBtn.addEventListener("click", () => {
    showThumbs = !showThumbs;
    try { localStorage.setItem("gallery.showThumbs", showThumbs ? "1" : "0"); } catch {}
    applyThumbsVisibility();
  });

  stage.addEventListener("click", (e) => {
    if (e.target === stage) dialog.close();
  });
  if (!("closedBy" in HTMLDialogElement.prototype)) {
    dialog.addEventListener("click", (e) => {
      if (e.target !== dialog) return;
      const r = dialog.getBoundingClientRect();
      const inside = r.top <= e.clientY && e.clientY <= r.top + r.height && r.left <= e.clientX && e.clientX <= r.left + r.width;
      if (!inside) dialog.close();
    });
  }

  document.addEventListener("keydown", (e) => {
    if (!dialog.open || !hasMultiple) return;
    if (e.key === "ArrowLeft") { e.preventDefault(); show(current - 1); }
    else if (e.key === "ArrowRight") { e.preventDefault(); show(current + 1); }
  });

  let touchStartX = 0;
  let touchStartY = 0;
  stage.addEventListener("touchstart", (e) => {
    if (!hasMultiple || e.touches.length !== 1) return;
    touchStartX = e.touches[0].clientX;
    touchStartY = e.touches[0].clientY;
  }, { passive: true });
  stage.addEventListener("touchend", (e) => {
    if (!hasMultiple || e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0].clientX - touchStartX;
    const dy = e.changedTouches[0].clientY - touchStartY;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      show(dx < 0 ? current + 1 : current - 1);
    }
  }, { passive: true });
})();
</script>`,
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
  <button type="button" class="detail-img-btn" id="open-lightbox" aria-label="Xem ảnh phóng to">
    <img src="${fileUrl(img.file)}" alt="${esc(img.file)}">
  </button>
  <section><table>${table}</table>${prompt}</section>
</main>
<dialog id="lightbox" class="lightbox" closedby="any" aria-label="Xem ảnh ${esc(img.file)}">
  <div class="lb-bar">
    <div class="lb-meta">
      <span class="lb-title" title="${esc(img.file)}">${esc(img.file)}</span>
    </div>
    <div class="lb-actions">
      <button type="button" class="lb-btn lb-close" id="lb-close" aria-label="Đóng">×</button>
    </div>
  </div>
  <div class="lb-stage single" id="lb-stage">
    <img src="${fileUrl(img.file)}" alt="${esc(img.file)}">
  </div>
</dialog>
<script>
// Vào từ trang gallery thì "← Gallery" quay lại như nút Back, để trình duyệt giữ vị trí cuộn.
document.getElementById("back").addEventListener("click", (e) => {
  const ref = document.referrer && new URL(document.referrer);
  if (ref && ref.origin === location.origin && ref.pathname === "/" && history.length > 1) {
    e.preventDefault();
    history.back();
  }
});
const dialog = document.getElementById("lightbox");
const stage = document.getElementById("lb-stage");
document.getElementById("open-lightbox").addEventListener("click", () => dialog.showModal());
document.getElementById("lb-close").addEventListener("click", () => dialog.close());
stage.addEventListener("click", (e) => {
  if (e.target === stage) dialog.close();
});
if (!("closedBy" in HTMLDialogElement.prototype)) {
  dialog.addEventListener("click", (e) => {
    if (e.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    const inside = r.top <= e.clientY && e.clientY <= r.top + r.height && r.left <= e.clientX && e.clientX <= r.left + r.width;
    if (!inside) dialog.close();
  });
}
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
