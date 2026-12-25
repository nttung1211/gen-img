/**
 * MCP server cho các agent không tự gọi được Figma hoặc bị nhốt trong sandbox (vd. Gemini app).
 * Tạo ảnh bằng .claude/skills/figma-via-agy/generate.ts. Một ảnh mất 40 giây đến vài phút, lâu hơn
 * thời gian chờ của Gemini app, nên chia làm hai tool: generate_image trả jobId ngay, get_image_result lấy kết quả.
 *
 *   npm run mcp                     chạy HTTP tại http://localhost:3334/mcp
 *   node server/mcp.ts              chạy stdio, để app tự bật
 *
 * Gemini app phải dùng HTTP: server do app bật nằm trong sandbox của app, nên agy không đọc
 * được đăng nhập trong Keychain ("authentication required").
 * HTTP chỉ nghe trên máy này và từ chối yêu cầu đến từ trang web khác.
 * IMG_GEN_ROOT: thư mục dự án chứa prompt và ảnh (mặc định: dự án chứa file này).
 */
import { localhostHostValidation, localhostOriginValidation, toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { userInfo } from "node:os";
import { basename, delimiter, dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import * as z from "zod/v4";

const CODE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const GENERATE = join(CODE_ROOT, ".claude/skills/figma-via-agy/generate.ts");
const ROOT = realpathSync(process.env.IMG_GEN_ROOT ?? CODE_ROOT);
// App mở từ Finder không có PATH của shell và có thể đổi HOME, còn agy cần cả hai.
const HOME = userInfo().homedir;
const ENV = { ...process.env, HOME, PATH: [join(HOME, ".local/bin"), process.env.PATH].join(delimiter) };

const inProject = (path: string) => path.startsWith(ROOT + sep);
// Đường dẫn được chèn vào đề bài gửi agy: chỉ nhận ký tự thường, để tên file không chèn thêm được chỉ dẫn.
const plainPath = (path: string) => /^[\w./-]+$/.test(path.slice(ROOT.length));

/** Đường dẫn thật sau khi theo symlink; phần chưa tồn tại được giữ nguyên. */
function realPath(path: string): string {
  return existsSync(path) || path === dirname(path) ? realpathSync(path) : join(realPath(dirname(path)), basename(path));
}

const replyJson = (body: Record<string, unknown>, isError = false) => ({ content: [{ type: "text" as const, text: JSON.stringify(body, null, 2) }], isError });
const refuse = (error: string) => replyJson({ status: "failed", error, generateImageCalls: 0 }, true);

function runGenerate(args: string[]): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((done, reject) => {
    const child = spawn(process.execPath, [GENERATE, ...args], { cwd: ROOT, env: ENV, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
    child.on("error", reject);
    child.on("close", (code) => done({ code, stdout, stderr }));
  });
}

/** Chờ tối đa bấy nhiêu trong mỗi lần get_image_result, để không chạm giới hạn chờ của app. */
const WAIT_MS = 20_000;

interface Job {
  output: string;
  startedAt: number;
  finished: Promise<void>;
  result?: { status: "done" | "failed" } & Record<string, unknown>;
}
// Ở ngoài createServer: chế độ HTTP tạo McpServer mới cho mỗi yêu cầu, nhưng các job phải dùng chung.
const jobs = new Map<string, Job>();

async function runJob(job: Job, args: string[]): Promise<void> {
  // Ghi ra stderr: ở chế độ stdio, stdout dành riêng cho giao thức MCP.
  const log = (message: string) => console.error(`${new Date().toLocaleTimeString("vi-VN")}  ${basename(job.output)}: ${message}`);
  log("bắt đầu");
  let result: NonNullable<Job["result"]>;
  try {
    const { code, stdout, stderr } = await runGenerate(args);
    const { ok, ...details } = stdout.trim() ? JSON.parse(stdout) : { ok: false, error: `generate.ts dừng bất thường (exit ${code})`, stderr };
    result = { status: ok ? "done" : "failed", ...details };
  } catch (error) {
    result = { status: "failed", error: String(error) };
  }
  job.result = result;
  log(`${result.status} sau ${Math.round((Date.now() - job.startedAt) / 1000)} giây`);
}

const inProgress = (jobId: string, job: Job) =>
  replyJson({
    status: "in_progress",
    jobId,
    elapsedSeconds: Math.round((Date.now() - job.startedAt) / 1000),
    next: "Call get_image_result with this jobId now, and again for as long as status is in_progress. Do not call generate_image again for this image.",
  });

function createServer(): McpServer {
  const server = new McpServer({ name: "img-gen", version: "1.0.0" });
  server.registerTool(
    "generate_image",
    {
      description: `Start generating exactly ONE image with Figma generate_image, from a finished prompt file in the img-gen project (${ROOT}). Returns a jobId at once, not the image. Then call get_image_result with that jobId, again and again, until status is no longer "in_progress". An image usually takes 40 seconds to a few minutes.

For several images, call this tool several times (jobs may run in parallel); you decide how many. Every image costs Figma credits.`,
      inputSchema: z.object({
        promptFile: z.string().describe("Path of the .txt prompt file, absolute or relative to the project root. Worktrees under .claude/worktrees/ are allowed."),
        output: z.string().describe("Where to save, without extension, directly in an outputs/ folder of the project or of a worktree, e.g. outputs/my-scene_v1. Existing files are never overwritten: use a new version number."),
        size: z.string().regex(/^\d+x\d+$/).describe("Requested WIDTHxHEIGHT: 1152x2048 for 9:16, 2048x1152 for 16:9. Figma returns a smaller image with the same ratio."),
        figmaFileKey: z.string().regex(/^[0-9a-zA-Z]{22,128}$/).optional().describe("Figma file to create the image in. Leave out to use the project's default file."),
        fromConversationId: z.string().regex(/^[0-9a-f-]{36}$/).optional().describe("Only to fetch an image again whose download failed: the conversationId of that result. Creates no new image and costs nothing."),
      }),
    },
    async ({ promptFile, output, size, figmaFileKey, fromConversationId }) => {
      // Kiểm tra và dùng đường dẫn thật, để symlink trong dự án không dẫn ra ngoài.
      const promptPath = realPath(resolve(ROOT, promptFile));
      const requested = resolve(ROOT, output);
      // Bỏ đuôi trước khi kiểm tra: generate.ts cũng bỏ đuôi, nên "...png" sẽ thành ".." nếu để nguyên.
      const outputName = basename(requested).replace(/\.(png|txt)$/, "");
      const outputPath = join(realPath(dirname(requested)), outputName);
      if (!promptPath.endsWith(".txt") || !existsSync(promptPath)) return refuse(`promptFile phải là file .txt có thật: ${promptPath}`);
      if (!inProject(promptPath)) return refuse(`promptFile phải nằm trong ${ROOT}`);
      if (!inProject(outputPath) || basename(dirname(outputPath)) !== "outputs") return refuse(`output phải nằm ngay trong một thư mục outputs/ của ${ROOT}`);
      if (!/^\w/.test(outputName) || !plainPath(outputPath) || !plainPath(promptPath)) return refuse("Đường dẫn chỉ được dùng chữ không dấu, số, và các ký tự . _ - /, tên ảnh bắt đầu bằng chữ hoặc số.");
      const args = [promptPath, outputPath, "--size", size];
      if (figmaFileKey) args.push("--file", figmaFileKey);
      if (fromConversationId) args.push("--from", fromConversationId);
      // App gọi lại vì tưởng lỗi: trả job đang chạy, không tạo thêm ảnh.
      for (const [jobId, job] of jobs) if (job.output === outputPath && !job.result) return inProgress(jobId, job);
      const jobId = randomUUID();
      const job: Job = { output: outputPath, startedAt: Date.now(), finished: Promise.resolve() };
      job.finished = runJob(job, args);
      jobs.set(jobId, job);
      return inProgress(jobId, job);
    },
  );
  server.registerTool(
    "get_image_result",
    {
      description: `Get the result of a generate_image job. Waits up to ${WAIT_MS / 1000} seconds, so call it again immediately, without pausing, while status is "in_progress". Stop at any other status. Calling it is free.

- "done": the image is saved at "image", and the prompt Figma actually received at "promptSent". "promptChanges" lists words that differ from your prompt file.
- "failed": see "error", "figmaError" (the raw error), "agentNote" (a note from the agent that called Figma, sometimes with a suggestion) and "generateImageCalls" (how many times Figma was called; failed calls were already retried up to 3 times when a retry could help). You decide what to do next.
- "not_found": the server was restarted and forgot the job. Check whether the output file exists before generating again.`,
      inputSchema: z.object({ jobId: z.string().describe("The jobId returned by generate_image.") }),
    },
    async ({ jobId }) => {
      const job = jobs.get(jobId);
      if (!job) return replyJson({ status: "not_found", jobId }, true);
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([job.finished, new Promise((done) => (timer = setTimeout(done, WAIT_MS)))]);
      clearTimeout(timer);
      return job.result ? replyJson(job.result, job.result.status === "failed") : inProgress(jobId, job);
    },
  );
  return server;
}

const { http } = parseArgs({ options: { http: { type: "string" } } }).values;
if (http) {
  const handle = toNodeHandler(createMcpHandler(createServer));
  const validHost = localhostHostValidation();
  const validOrigin = localhostOriginValidation();
  createHttpServer((req, res) => {
    if (!validHost(req, res) || !validOrigin(req, res)) return;
    if (req.url?.split("?", 1)[0] !== "/mcp") return void res.writeHead(404).end();
    handle(req, res).catch((error: unknown) => {
      console.error("Lỗi khi xử lý yêu cầu:", error);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  }).listen(Number(http), "127.0.0.1", () => console.error(`MCP img-gen: http://localhost:${http}/mcp\nDự án: ${ROOT}\nNhấn Ctrl+C để tắt.`));
} else {
  void serveStdio(createServer);
}
