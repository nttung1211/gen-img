/**
 * Tạo MỘT ảnh bằng Figma generate_image thông qua Antigravity CLI (agy).
 *
 * Cách dùng (chạy từ thư mục gốc của repo hoặc worktree, NGOÀI sandbox):
 *   node .claude/skills/figma-via-agy/generate.ts prompts/<id>.txt outputs/<id>_v1 --size 1152x2048
 *   node .claude/skills/figma-via-agy/generate.ts prompts/<id>.txt outputs/<id>_v1 --from <conversationId>
 *
 * --from lấy lại kết quả của một lần chạy cũ (không gọi agy, không tốn credits).
 * Ghi <output>.png và <output>.txt (đúng prompt đã gửi sang Figma), in JSON tóm tắt ra stdout.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    size: { type: "string" },
    file: { type: "string", default: "z67eF1LvOUO9qdbDUasigh" },
    model: { type: "string", default: "gpt-image-2.5-sunburst" },
    "agy-model": { type: "string", default: "gemini-helium-medium" },
    from: { type: "string" },
  },
});

function fail(message: string): never {
  console.error(`LỖI: ${message}`);
  process.exit(1);
}

const [promptArg, outArg] = positionals;
if (!promptArg || !outArg) fail("cần <file prompt> và <đường dẫn output không có đuôi>.");
const size = /^(\d+)x(\d+)$/.exec(opt.size ?? "");
if (!opt.from && !size) fail("cần --size RỘNGxCAO, ví dụ 1152x2048 (9:16) hoặc 2048x1152 (16:9).");

const promptFile = resolve(promptArg);
const promptRel = relative(process.cwd(), promptFile);
if (!existsSync(promptFile)) fail(`không thấy file prompt ${promptFile}`);
if (promptRel.startsWith("..") || isAbsolute(promptRel)) fail("file prompt phải nằm trong thư mục đang chạy, agy chỉ được đọc ở đó.");
const outBase = resolve(outArg.replace(/\.(png|txt)$/, ""));
// Kiểm tra trước khi gọi agy, để không tốn credits rồi mới biết là không lưu được.
for (const ext of [".png", ".txt"]) if (existsSync(outBase + ext)) fail(`${outBase + ext} đã có, hãy dùng số phiên bản mới.`);

const original = readFileSync(promptFile, "utf8").trim();

function runAgy(): { id: string; response: string } {
  const task = `Task: generate exactly ONE image with the Figma MCP tool \`generate_image\` (from the installed figma plugin).

1. Read the file ${promptFile}. Its full content is the image prompt.
2. Call the Figma MCP tool \`generate_image\` exactly once with:
   - prompt: the full content of that file, VERBATIM. Do not shorten, summarise, translate, reorder or improve it.
   - fileKey: ${opt.file}
   - model: ${opt.model}
   - width: ${size![1]}
   - height: ${size![2]}
   - do NOT pass nodeId (a new frame must be created, nothing replaced).
3. Do not use any other image generator. If the Figma tool is unavailable, not signed in, or returns an error, stop and report the exact error. Do not retry and do not fall back to another tool.
4. Do not create, edit or delete any file in the project, and do not run git commands.
5. Finish by reporting: the tool name you called, the returned nodeId, model, width, height and the full image URL.`;
  const run = spawnSync(
    "agy",
    ["-p", task, "--model", opt["agy-model"], "--output-format", "stream-json", "--print-timeout", "8m"],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  if (run.error) fail(`không chạy được agy: ${run.error.message}`);
  let id = "";
  let response = "";
  for (const line of run.stdout.split("\n")) {
    try {
      const event = JSON.parse(line);
      id = event.result?.conversation_id ?? event.step_update?.conversation_id ?? id;
      response = event.result?.response ?? response;
    } catch {
      // dòng không phải JSON: bỏ qua
    }
  }
  if (!id) fail(`agy không bắt đầu được phiên (exit ${run.status}).\n${run.stderr || run.stdout}`);
  return { id, response };
}

/** Đọc lịch sử của agy: đây là nội dung đã thực sự gửi và nhận, không phải lời agy kể lại. */
function readHistory(id: string) {
  const dbPath = join(homedir(), ".gemini/antigravity-cli/conversations", `${id}.db`);
  if (!existsSync(dbPath)) fail(`không thấy lịch sử agy ${dbPath}`);
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const steps = db.prepare("select step_payload from steps order by idx").all();
  db.close();
  let sentPrompt = "";
  const images = new Map<string, { url: string; width: number; height: number }>();
  for (const { step_payload } of steps) {
    if (!(step_payload instanceof Uint8Array)) continue;
    const text = Buffer.from(step_payload).toString("utf8");
    const prompt = /"prompt"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(text);
    if (prompt) sentPrompt = JSON.parse(prompt[1]);
    for (const m of text.matchAll(/"nodeId":"(\d+:\d+)","model":"[^"]*","image":(\{[^{}]*\})/g)) images.set(m[1], JSON.parse(m[2]));
  }
  return { sentPrompt, images };
}

/** So từng từ (LCS), trả về các đoạn khác nhau kèm vài từ xung quanh. */
function wordDiff(before: string, after: string): string[] {
  const a = before.split(/\s+/);
  const b = after.split(/\s+/);
  const lcs = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const changes: string[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    const [i0, j0] = [i, j];
    while ((i < a.length || j < b.length) && !(i < a.length && j < b.length && a[i] === b[j])) {
      if (j >= b.length || (i < a.length && lcs[i + 1][j] >= lcs[i][j + 1])) i++;
      else j++;
    }
    changes.push(`…${a.slice(Math.max(0, i0 - 3), i0).join(" ")} [gốc: "${a.slice(i0, i).join(" ")}" → đã gửi: "${b.slice(j0, j).join(" ")}"] ${a.slice(i, i + 3).join(" ")}…`);
  }
  return changes;
}

const { id, response } = opt.from ? { id: opt.from, response: "" } : runAgy();
const { sentPrompt, images } = readHistory(id);
if (images.size === 0) {
  const called = sentPrompt ? "agy ĐÃ gọi generate_image nhưng không nhận được ảnh" : "agy CHƯA gọi được generate_image";
  fail(`${called} (phiên ${id}). Không tự chạy lại, hãy báo người dùng.\n--- agy trả lời:\n${response}`);
}

const [nodeId, image] = [...images][0];
const download = await fetch(image.url).catch((e: Error) => fail(`không tải được ảnh: ${e.message}. Ảnh vẫn còn, chạy lại với --from ${id}`));
if (!download.ok) fail(`không tải được ảnh (HTTP ${download.status}). Ảnh vẫn còn trên Figma, chạy lại với --from ${id}`);
mkdirSync(dirname(outBase), { recursive: true });
writeFileSync(`${outBase}.png`, Buffer.from(await download.arrayBuffer()));
writeFileSync(`${outBase}.txt`, sentPrompt);

console.log(
  JSON.stringify(
    {
      image: `${outBase}.png`,
      promptSent: `${outBase}.txt`,
      figma: { file: opt.file, node: nodeId },
      size: `${image.width}x${image.height}`,
      conversationId: id,
      promptChanges: wordDiff(original, sentPrompt.trim()),
      ...(images.size > 1 && { warning: `agy đã tạo ${images.size} ảnh: ${[...images.keys()].join(", ")}` }),
    },
    null,
    2,
  ),
);
