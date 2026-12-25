---
name: figma-via-agy
description: Use when the user asks to generate images through Antigravity, agy or the Antigravity CLI, names figma-via-agy, or wants Antigravity instead of Claude Code to call Figma generate_image in this project.
---

# Figma images via Antigravity CLI

You do all the thinking: read the request, edit blocks and recipes, build the prompt, check the image. Antigravity (`agy`) only passes the finished prompt to Figma. This replaces **only the generate step** of the `img-gen` skill; follow `img-gen` for everything else.

## Cannot leave your sandbox (for example the Gemini app)

Use the project's MCP server (`server/mcp.ts`, started by the user with `npm run mcp`) instead of the command below. It runs the same script outside the sandbox.

1. Call `generate_image`. It returns a `jobId` at once, not the image.
2. Call `get_image_result` with that `jobId`. Each call waits up to 20 seconds.
3. While `status` is `in_progress`, call `get_image_result` again. Stop at any other status: `done`, `failed` or `not_found`.

Never call `generate_image` again for an image that is still `in_progress`: it costs credits. The fields of `done` and `failed` are the ones described below.

## Generate one image

Run from the root of the repo or worktree you are working in, after `npm run build`:

```bash
node .claude/skills/figma-via-agy/generate.ts prompts/<id>.txt outputs/<id>_v1 --size 1152x2048
```

- **Run it outside the sandbox** (`dangerouslyDisableSandbox: true`) with a Bash timeout of 600000 ms. `agy` needs local ports and `~/.gemini`, so it always fails inside the sandbox. A run takes about 40 seconds.
- **Size:** `1152x2048` for 9:16, `2048x1152` for 16:9. Figma returns a smaller image with the same ratio (864x1536, 1536x864).
- **One run = one image = Figma credits.** For N images, run it N times, one after another, with a new version number each time.

| Option | Default |
|---|---|
| `--file` | `z67eF1LvOUO9qdbDUasigh` (the Figma account signed in to `agy` must be able to open it) |
| `--model` | `gpt-image-2.5-sunburst` |
| `--agy-model` | `gemini-helium-medium` |
| `--from <conversationId>` | Fetch the result of an earlier run again, without calling `agy` or spending credits |

## After a successful run (`"ok": true`)

The script saves `<output>.png` and `<output>.txt` (the prompt Figma actually received) and prints a JSON result.

1. Read `promptChanges`. `agy` retypes the prompt, so a word can slip. If the list is not empty, keep the image and tell the user exactly which words changed.
2. Look at the image and check it as `img-gen` describes.
3. When logging to `log/generations.jsonl`, use `"tool":"Figma generate_image"`, the printed `figma` file and node, and write "qua agy" in `notes`.

## When it fails (`"ok": false`)

| Field | Meaning |
|---|---|
| `error` | What the script saw |
| `figmaError` | The raw error, copied from `agy`'s history |
| `agentNote` | Free note from `agy`, sometimes with a suggestion. If it disagrees with `figmaError`, trust `figmaError` |
| `generateImageCalls` | How many times Figma was called. `agy` already retries up to 3 calls in total when a retry could help |
| `conversationId` | The run, for `--from` |

Decide the next step from these fields and tell the user what happened. Do not call Figma `generate_image` directly instead: the user chose this skill to avoid that path.

- **Figma not signed in:** the user opens `agy`, types `/plugin` and signs in to Figma.
- **`Operation not permitted`:** it ran inside the sandbox. Run it outside.
- **Image created but the download failed:** run the same command with `--from <conversationId>`. This costs nothing.
- **Permission request denied in `agy`:** tell the user. Never add `--dangerously-skip-permissions` yourself.
