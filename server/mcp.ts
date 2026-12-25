/**
 * MCP server (stdio) cho các agent không tự gọi được Figma hoặc bị nhốt trong sandbox (vd. Gemini app).
 * Chỉ có một tool: tạo một ảnh bằng .claude/skills/figma-via-agy/generate.ts.
 *
 * App tự bật server này. Khai báo trong mục custom MCP của app:
 *   lệnh:    đường dẫn đầy đủ tới Node 22.18+
 *   tham số: đường dẫn đầy đủ tới file này
 */
import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { spawn } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { userInfo } from "node:os";
import { basename, delimiter, dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import * as z from "zod/v4";

const ROOT = realpathSync(resolve(dirname(fileURLToPath(import.meta.url)), ".."));
const GENERATE = join(ROOT, ".claude/skills/figma-via-agy/generate.ts");
// App mở từ Finder không có PATH của shell và có thể đổi HOME, còn agy cần cả hai.
const HOME = userInfo().homedir;
const ENV = { ...process.env, HOME, PATH: [join(HOME, ".local/bin"), process.env.PATH].join(delimiter) };

const inProject = (path: string) => path.startsWith(ROOT + sep);

/** Đường dẫn thật sau khi theo symlink; phần chưa tồn tại được giữ nguyên. */
function realPath(path: string): string {
  return existsSync(path) || path === dirname(path) ? realpathSync(path) : join(realPath(dirname(path)), basename(path));
}

const reply = (text: string, isError: boolean) => ({ content: [{ type: "text" as const, text }], isError });
const refuse = (error: string) => reply(JSON.stringify({ ok: false, error, generateImageCalls: 0 }, null, 2), true);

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

function createServer(): McpServer {
  const server = new McpServer({ name: "img-gen", version: "1.0.0" });
  server.registerTool(
    "generate_image",
    {
      description: `Generate exactly ONE image with Figma generate_image, from a finished prompt file in the img-gen project (${ROOT}). For several images, call this tool several times (calls may run in parallel); you decide how many. Every image costs Figma credits. A call usually takes 40 seconds to a few minutes.

On success the image is saved as <output>.png and the prompt Figma actually received as <output>.txt. "promptChanges" lists words that differ from your prompt file.

On failure the result has "figmaError" (the raw error), "agentNote" (a note from the agent that called Figma, sometimes with a suggestion) and "generateImageCalls" (how many times Figma was called; failed calls were already retried up to 3 times when a retry could help). You decide what to do next.

If your own call times out, the image may still be on its way: check whether <output>.png exists before calling again.`,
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
      const outputPath = join(realPath(dirname(requested)), basename(requested));
      if (!promptPath.endsWith(".txt") || !existsSync(promptPath)) return refuse(`promptFile phải là file .txt có thật: ${promptPath}`);
      if (!inProject(promptPath)) return refuse(`promptFile phải nằm trong ${ROOT}`);
      if (!inProject(outputPath) || basename(dirname(outputPath)) !== "outputs") return refuse(`output phải nằm ngay trong một thư mục outputs/ của ${ROOT}`);
      const args = [promptPath, outputPath, "--size", size];
      if (figmaFileKey) args.push("--file", figmaFileKey);
      if (fromConversationId) args.push("--from", fromConversationId);
      const { code, stdout, stderr } = await runGenerate(args);
      return reply(stdout.trim() || JSON.stringify({ ok: false, error: `generate.ts dừng bất thường (exit ${code})`, stderr }, null, 2), code !== 0);
    },
  );
  return server;
}

void serveStdio(createServer);
