/**
 * Tạo MỘT ảnh bằng Figma generate_image thông qua Antigravity CLI (agy).
 *
 * Cách dùng (chạy từ thư mục gốc của repo hoặc worktree, NGOÀI sandbox):
 *   node .claude/skills/figma-via-agy/generate.ts prompts/<id>.txt outputs/<id>_v1 --size 1152x2048
 *   node .claude/skills/figma-via-agy/generate.ts prompts/<id>.txt outputs/<id>_v1 --from <conversationId>
 *
 * --from lấy lại kết quả của một lần chạy cũ (không gọi agy, không tốn credits).
 * Ghi <output>.png và <output>.txt (đúng prompt đã gửi sang Figma).
 * Luôn in một JSON ra stdout: ok = true (exit 0) hoặc ok = false (exit 1).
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

function fail(error: string, details: Record<string, unknown> = {}): never {
  console.log(JSON.stringify({ ok: false, error, ...details }, null, 2));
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

function runAgy(): { id: string; agentNote: string } {
  const task = `Task: generate exactly ONE image with the Figma MCP tool \`generate_image\` (from the installed figma plugin).

1. Read the file ${promptFile}. Its full content is the image prompt.
2. Call the Figma MCP tool \`generate_image\` with:
   - prompt: the full content of that file, VERBATIM. Do not shorten, summarise, translate, reorder or improve it.
   - fileKey: ${opt.file}
   - model: ${opt.model}
   - width: ${size![1]}
   - height: ${size![2]}
   - do NOT pass nodeId (a new frame must be created, nothing replaced).
3. As soon as one call returns an image, stop calling: only ONE image is wanted and every image costs credits. If a call returns an error, you may retry with the same arguments, at most 3 calls in total. Do not retry an error that another attempt cannot fix (for example not signed in, or no access to the file). Do not use any other image generator.
4. Do not create, edit or delete any file in the project, and do not run git commands.
5. Finish with a short plain-text note for the agent that asked for this image. The nodeId, size, URL and raw error are collected automatically, so do not list them. Write only what else is worth knowing: words you mistyped in the prompt, retries you made, and, if it failed, what you know about the error and a suggestion if you have one.`;
  const run = spawnSync(
    "agy",
    ["-p", task, "--model", opt["agy-model"], "--output-format", "stream-json", "--print-timeout", "8m"],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  if (run.error) fail(`không chạy được agy: ${run.error.message}`);
  let id = "";
  let agentNote = "";
  for (const line of run.stdout.split("\n")) {
    try {
      const event = JSON.parse(line);
      id = event.result?.conversation_id ?? event.step_update?.conversation_id ?? id;
      agentNote = event.result?.response ?? agentNote;
    } catch {
      // dòng không phải JSON: bỏ qua
    }
  }
  if (!id) fail(`agy không bắt đầu được phiên (exit ${run.status}).`, { agyOutput: run.stderr || run.stdout, generateImageCalls: 0 });
  return { id, agentNote };
}

/** Mã loại bước "chạy tool" trong lịch sử của agy. */
const TOOL_STEP = 132;

/** error_details là protobuf: lấy trường chuỗi đầu tiên (nguyên văn lỗi). */
function readErrorText(bytes: Uint8Array): string {
  let i = 1; // bỏ byte nhãn của trường
  let length = 0;
  for (let shift = 0; i < bytes.length; shift += 7) {
    const byte = bytes[i++];
    length |= (byte & 0x7f) << shift;
    if (byte < 0x80) break;
  }
  return Buffer.from(bytes.subarray(i, i + length)).toString("utf8").trim();
}

/** Đọc lịch sử của agy: đây là nội dung đã thực sự gửi và nhận, không phải lời agy kể lại. */
function readHistory(id: string) {
  const dbPath = join(homedir(), ".gemini/antigravity-cli/conversations", `${id}.db`);
  if (!existsSync(dbPath)) fail(`không thấy lịch sử agy ${dbPath}`, { conversationId: id });
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const steps = db.prepare("select step_type, step_payload, error_details from steps order by idx").all();
  db.close();
  let generateImageCalls = 0;
  let lastError = "";
  const images: { node: string; url: string; width: number; height: number; sentPrompt: string }[] = [];
  for (const { step_type, step_payload, error_details } of steps) {
    if (step_type !== TOOL_STEP || !(step_payload instanceof Uint8Array)) continue;
    if (error_details instanceof Uint8Array && error_details.length) lastError = readErrorText(error_details);
    const text = Buffer.from(step_payload).toString("utf8");
    const prompt = /"prompt"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(text);
    if (!prompt || !text.includes("generate_image")) continue;
    generateImageCalls++;
    const result = /"nodeId":"(\d+:\d+)","model":"[^"]*","image":(\{[^{}]*\})/.exec(text);
    if (result) images.push({ node: result[1], ...JSON.parse(result[2]), sentPrompt: JSON.parse(prompt[1]) });
  }
  return { generateImageCalls, lastError, images };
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

const { id, agentNote } = opt.from ? { id: opt.from, agentNote: undefined } : runAgy();
const { generateImageCalls, lastError, images } = readHistory(id);
const run = { agentNote, generateImageCalls, conversationId: id };
if (images.length === 0) fail("Không có ảnh nào được tạo.", { figmaError: lastError || null, ...run });

const image = images[0];
const figma = { file: opt.file, node: image.node };
const notSaved = (reason: string) =>
  fail(`Ảnh đã tạo trên Figma nhưng tải về lỗi (${reason}). Lấy lại bằng --from ${id}, không tốn credits.`, { figma, imageUrl: image.url, ...run });
const download = await fetch(image.url).catch((e: Error) => notSaved(e.message));
if (!download.ok) notSaved(`HTTP ${download.status}`);
mkdirSync(dirname(outBase), { recursive: true });
// "wx": chỉ tạo file mới, không ghi đè và không ghi xuyên qua symlink.
writeFileSync(`${outBase}.png`, Buffer.from(await download.arrayBuffer()), { flag: "wx" });
writeFileSync(`${outBase}.txt`, image.sentPrompt, { flag: "wx" });

console.log(
  JSON.stringify(
    {
      ok: true,
      image: `${outBase}.png`,
      promptSent: `${outBase}.txt`,
      figma,
      size: `${image.width}x${image.height}`,
      promptChanges: wordDiff(original, image.sentPrompt.trim()),
      ...(images.length > 1 && { extraImages: images.slice(1).map((i) => i.node) }),
      ...run,
    },
    null,
    2,
  ),
);
