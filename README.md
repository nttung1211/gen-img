# img-gen: thư viện prompt tạo ảnh

Thay vì viết lại một prompt dài cho mỗi bức ảnh, prompt được chia thành **khối** (nhân vật, trang phục, vũ khí, tư thế, bối cảnh...) và mỗi bức ảnh chỉ là một **công thức** liệt kê các khối cần dùng. Đổi cảnh = đổi một vài khối, phần còn lại giữ nguyên.

## Cấu trúc

```
library/            các khối, mỗi khối một file .md
  style/  camera/  compositions/  stories/  poses/
  characters/<tên>/ (identity, hair, wings, halo...)
  weapons/  outfits/  scenes/  crowds/  rules/  palettes/
recipes/            công thức: danh sách khối + biến + thiết lập mô hình
prompts/            prompt đã ráp (.txt để dán, .json dạng có cấu trúc)
prompts/archive/    prompt gốc của các ảnh đẹp, giữ nguyên văn
outputs/            ảnh đã tạo
refs/<nhân vật>/    ảnh tham chiếu để giữ nhân vật đồng nhất
log/generations.jsonl  nhật ký: ảnh nào, từ công thức nào, mô hình nào, nhận xét
tests/expected/     prompt đã kiểm chứng; dùng để chắc chắn sửa khối không làm hỏng chúng
scripts/build.ts    ráp prompt     scripts/test.ts   kiểm tra (TypeScript, chạy thẳng bằng Node 22.18+)
```

## Khối (block)

```
---
section: OUTFIT          # tên phần (dùng cho bản JSON)
version: 5
join: space              # tuỳ chọn: nối liền vào đoạn trước thay vì xuống dòng
notes:
- Kinh nghiệm: điều gì làm hỏng ảnh, điều gì phải ghi rõ.
---
Nội dung prompt bằng tiếng Anh. Có thể dùng biến {{ten_bien}}.
```

Khối phụ thuộc hướng (trái/phải) có hai bản: `ten.left.md` và `ten.right.md`. Công thức gọi `ten.{{angel_side}}`.

Ghi chú (`notes`) là phần đáng giá nhất: mỗi lần phát hiện một lỗi hay một cách sửa, ghi vào khối liên quan và tăng `version`.

## Công thức (recipe)

```json
{
  "id": "angel-foot-on-satan",
  "settings": { "tool": "Figma generate_image", "model": "gpt-image-2.5-sunburst", "aspect": "16:9" },
  "vars": { "angel_side": "left" },
  "blocks": ["style/photoreal-dark-horror", "poses/angel-foot-on-head.{{angel_side}}", "..."],
  "extra": ["(tuỳ chọn) câu bổ sung chỉ dùng cho công thức này"]
}
```

## Lệnh

Cần Node 22.18 trở lên (chạy file `.ts` trực tiếp, không cần cài gì thêm).

```bash
npm run build -- recipes/angel-foot-on-satan.json                       # ráp và in prompt
npm run build -- recipes/angel-foot-on-satan.json --set angel_side=right
npm run list                    # xem toàn bộ khối và ghi chú
npm run list -- hair            # lọc theo từ khoá
npm test                        # kiểm tra các prompt đã kiểm chứng vẫn giữ nguyên
```

Có thể gọi thẳng: `node scripts/build.ts ...`, `node scripts/test.ts`.
Muốn kiểm tra kiểu: `npm i -D typescript @types/node` rồi `npx tsc` (đã có `tsconfig.json`).

## Dùng với từng công cụ

- **Claude (claude.ai, Claude Desktop):** nói "dùng thư viện img-gen, công thức X, đổi khối Y". Claude đọc khối, ráp prompt, tạo ảnh qua Figma, kiểm tra và ghi nhật ký.
- **Claude Code:** mở thư mục này; skill `.claude/skills/img-gen` hướng dẫn quy trình.
- **Gemini (Nano Banana) / Google Flow:** chạy `npm run build -- recipes/<tên>.json`, dán nội dung `prompts/<tên>.txt`. Gemini còn nhận bản `.json`. Đính kèm ảnh trong `refs/` để giữ khuôn mặt nhân vật đồng nhất.

## Quy ước

- Không sửa trực tiếp prompt đã ráp. Sửa khối, hoặc tạo khối mới nếu thay đổi chỉ dùng cho một cảnh.
- Sau khi sửa khối, chạy `npm test`. Nếu một prompt đã kiểm chứng thay đổi, hoặc tạo khối riêng, hoặc cập nhật file trong `tests/expected/` có chủ đích.
- Ảnh đẹp: lưu vào `outputs/`, thêm một dòng vào `log/generations.jsonl`. Khi một công thức cho ảnh đạt, lưu prompt đã ráp vào `tests/expected/`.
