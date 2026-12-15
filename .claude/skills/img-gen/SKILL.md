---
name: img-gen
description: Build, generate and iterate on images using the img-gen block library (library/ + recipes/). Use whenever the user asks to create, tweak, or reuse an image, character, outfit, pose or scene in this project.
---

# img-gen workflow

1. **Start from the library, not from scratch.** Run `npm run list` (or `npm run list -- <keyword>`) and read the `notes` of every block you plan to use. Notes record past failures (conflicts, what the model ignores at wide shots, wording that caused stiff outfits, etc.).
2. **Express the request as a recipe.** Reuse an existing recipe with `--set` for variable changes, or copy one into a new `recipes/<id>.json`. Change behaviour by swapping or adding blocks. Only put one-off text in the recipe's `extra` array.
3. **Build:** `npm run build -- recipes/<id>.json [--set k=v]` (Node 22.18+; or `node scripts/build.ts ...`). Use the printed prompt verbatim.
4. **Generate** with the tool the user wants, using the recipe's `settings` (default: Figma `generate_image`, model `gpt-image-2.5-sunburst`, 2048x1152). If no image tool is available, hand the user the built prompt (`prompts/<name>.txt`, or `.json` for Gemini) and suggest attaching the scene's reference image (named in the recipe's `status`, stored in `outputs/`).
5. **Check before showing.** Zoom into hands, weapons (one per hand, correct side), eyes, halo, chest coverage, braids, and the requested pose. Report honestly what did not come out.
6. **Record.** Save good images to `outputs/` with a same-name `.txt` holding the exact prompt that produced it, append a line to `log/generations.jsonl`. When a fix works, write it into the relevant block's `notes`, bump `version`, then run `npm test`. If a verified prompt changes on purpose, update `tests/expected/`.
7. **Keep blocks reusable.** Scene-specific wording (e.g. "lit red from below", "hot wind") belongs in a separate block or a variant, not in character/outfit blocks used elsewhere.
8. **Worktree cleanup.** Because generated images (`outputs/*.png`) are gitignored, ALWAYS copy every finalized/kept image from the worktree's `outputs/` into the main repository's `outputs/` (and verify the copies exist) BEFORE removing the worktree.

