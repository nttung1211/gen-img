/**
 * Kiểm tra: mỗi file tests/expected/<recipe>__<biến>.txt phải trùng từng chữ
 * với prompt ráp lại từ thư viện. Chạy sau khi sửa khối để biết có làm hỏng
 * một công thức đã kiểm chứng hay không.
 *
 *   node scripts/test.ts      (hoặc: npm test)
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, build, loadRecipe, type Vars } from "./build.ts";

/** Diff đơn giản theo dòng: in các dòng khác nhau ở cùng vị trí. */
function diffLines(want: string[], got: string[]): string[] {
  const out: string[] = [];
  const n = Math.max(want.length, got.length);
  for (let i = 0; i < n; i++) {
    if (want[i] === got[i]) continue;
    out.push(`dòng ${i + 1}:`);
    if (want[i] !== undefined) out.push(`  - ${want[i]}`);
    if (got[i] !== undefined) out.push(`  + ${got[i]}`);
  }
  return out;
}

const expectedDir = join(ROOT, "tests", "expected");
let failed = 0;
for (const file of readdirSync(expectedDir).filter((f) => f.endsWith(".txt")).sort()) {
  const stem = file.slice(0, -4);
  const sepIdx = stem.indexOf("__");
  const rid = sepIdx === -1 ? stem : stem.slice(0, sepIdx);
  const varPart = sepIdx === -1 ? "" : stem.slice(sepIdx + 2);

  const recipe = loadRecipe(join(ROOT, "recipes", `${rid}.json`));
  const vars: Vars = { ...(recipe.vars ?? {}) };
  for (const kv of varPart.split("+").filter(Boolean)) {
    const idx = kv.indexOf("=");
    const k = kv.slice(0, idx);
    if (!(k in vars)) {
      console.error(`${file}: biến '${k}' không có trong công thức ${rid}`);
      process.exit(1);
    }
    vars[k] = kv.slice(idx + 1);
  }

  const got = build(recipe, vars).text.trim();
  const want = readFileSync(join(expectedDir, file), "utf8").trim();
  if (got === want) {
    console.log(`OK    ${file}`);
  } else {
    failed++;
    console.log(`KHÁC  ${file}`);
    for (const line of diffLines(want.split("\n"), got.split("\n"))) console.log(`    ${line}`);
  }
}
process.exit(failed ? 1 : 0);
