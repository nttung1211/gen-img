# img-gen: thư viện prompt tạo ảnh

Thay vì viết lại một prompt dài cho mỗi bức ảnh, prompt được chia thành **khối** (nhân vật, trang phục, vũ khí, tư thế, bối cảnh...) và mỗi bức ảnh chỉ là một **công thức** liệt kê các khối cần dùng. Đổi cảnh = đổi một vài khối, phần còn lại giữ nguyên.

## Cấu trúc

```
library/            các khối, mỗi khối một file .md
  style/  camera/  compositions/  stories/  poses/
  characters/<tên>/ (identity, hair, wings, halo...)
  weapons/  outfits/  scenes/  crowds/  rules/  palettes/
recipes/            công thức: danh sách khối + biến + thiết lập mô hình
prompts/            bản ráp tạm do `npm run build` ghi ra (.txt để dán, .json dạng có cấu trúc); không commit, xoá thoải mái
outputs/            ảnh giữ lại (ảnh không lưu trong git, chỉ nằm trên máy); mỗi ảnh có file .txt cùng tên chứa đúng prompt đã tạo ra nó (file .txt có trong git)
log/generations.jsonl  nhật ký: ảnh nào, từ công thức nào, mô hình nào, nhận xét
tests/expected/     prompt đã kiểm chứng; dùng để chắc chắn sửa khối không làm hỏng chúng
scripts/build.ts    ráp prompt     scripts/test.ts   kiểm tra (TypeScript, chạy thẳng bằng Node 22.18+)
server/index.ts     web xem ảnh (Express, cổng 3333)
```

## Khối (block)

```
---
section: OUTFIT          # tên phần (dùng cho bản JSON)
version: 5
join: space              # tuỳ chọn: nối liền vào đoạn trước (cùng dòng); "line": xuống một dòng, không cách đoạn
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
npm run gallery                 # xem ảnh và prompt tại http://localhost:3333 (IMAGES_DIR=... để đổi thư mục ảnh)
                                # truy cập từ xa: chạy một lần `tailscale serve --bg 3333` (server chỉ nghe 127.0.0.1)
```

Có thể gọi thẳng: `node scripts/build.ts ...`, `node scripts/test.ts`.
Muốn kiểm tra kiểu: `npm i -D typescript @types/node` rồi `npx tsc` (đã có `tsconfig.json`).

## Chiều cao chuẩn của nhân vật

Mốc chiều cao tuyệt đối (tính chân trần, không cộng hào quang/cánh):

| Nhân vật | Chiều cao chuẩn | Tỷ lệ tham chiếu | Tương quan khi đứng cạnh Queen of Heaven (`174 cm`) |
| :--- | :--- | :--- | :--- |
| **Queen of Heaven (Angel)** | **174 cm** | ~7.5 đầu (đầu ~23.2 cm) | Chuẩn gốc (`0 cm`) |
| **Lilith** | **188 cm** (đỉnh đầu trần) | ~8 đầu (đầu ~23.5 cm); tính cả vương miện sừng (~20–24 cm) khoảng **208–212 cm** | Cao hơn **+14 cm** — đỉnh đầu Angel ngang khoảng **cằm/hàm** Lilith |
| **Quỷ cai ngục (Hell Jailer)** | **210 cm** (đứng thẳng) | ~8–8.8 đầu (gầy khẳng khiu; hơi gù lưng khi bước đi trông khoảng **202–205 cm**) | Cao hơn **+36 cm** — đỉnh đầu Angel ngang khoảng **giữa ngực / dưới xương quai xanh** (khi gù lưng ngang xương quai xanh/vai) |
| **Zeus** | **240 cm** (đứng thẳng) | ~8.2 đầu (thần khổng lồ cơ bắp cân đối, đầu ~29 cm) | Cao hơn **+66 cm** — đỉnh đầu Angel ngang khoảng **giữa ngực / dưới cơ ngực** |
| **Satan** | **320 cm** (đứng thẳng) | Khổng lồ; khi **quỳ** vẫn cao khoảng **200–215 cm** | Cao gấp **~1.84×** — đỉnh đầu Angel ngang khoảng **bụng dưới / thắt lưng trên** |

Khi dựng cảnh có 2+ nhân vật chung khung, luôn quy đổi bảng này thành mốc so sánh thị giác trực tiếp trong prompt (mô hình tạo ảnh bám vị trí tương đối tốt hơn số cm đơn lẻ).

## Kinh nghiệm viết prompt (rút ra từ các lần tạo ảnh)

- **Bên trái/phải:** luôn ghi cả bên của nhân vật lẫn bên của tấm hình, ví dụ "her RIGHT leg… her right hip is on the LEFT side of the image". Nhân vật nhìn vào máy thì bên phải của nhân vật là bên trái của ảnh.
- **Góc máy nghiêng:** đừng chỉ tả vị trí máy ("camera to her left") hay to/nhỏ. Tả bằng che khuất, tức thấy phía nào nhiều hơn và vật nào che vật nào, ví dụ "we see more of her LEFT side… her RIGHT armrest is partly hidden behind her body". Cách này đúng 4/4 lần ở cảnh `lilith-throne`, các cách khác sai 3/3.
- **Mỗi chi tiết hình học chỉ tả ở một khối.** Hai khối cùng tả vị trí một bàn chân theo hai cách sẽ kéo ngược nhau (chân bị lật, chân treo thấp hơn chân trụ).
- **Con số và mốc cụ thể ăn hơn tính từ:** "85% bề ngang ảnh", "quá rốn hai đốt ngón tay", "rộng bằng cẳng tay" thay cho "huge", "slightly", "large".
- **Tả tích cực thứ phải thấy** thay vì chỉ cấm ("bare skin between crown and collar" tốt hơn "no hair").
- **Bộ lọc nhạy với vùng hông/mông nhìn từ sau:** câu tả hình học hay giải phẫu ở vùng này ("sacrum", "crossing diagonally over… across her hips") làm "Image generation failed" lặp lại. Tả món đồ bằng ẩn dụ vải ("wrapped like a draped sarong… one slanted gold-trimmed edge") thì chạy được. Xem notes của outfits/lilith-skirt-wrap-walking.drape (bản "one panel crossing DIAGONALLY over the other", dù không nhắc cơ thể, vẫn lỗi 2/2).
- **Màu trong chữ tả độ bóng sẽ nhuộm cả món đồ:** "black silk with a deep oxblood-red sheen" ra lụa đỏ sẫm; ghi "matte jet-black" và bỏ chữ màu không muốn thấy.
- **Tuổi phải ghi bằng số:** "ageless" cho ra mặt non. Ghi tuổi cụ thể (khoảng 40) + nếp nhăn nhẹ, má hơi hóp. Ở cảnh toàn thân mặt quá nhỏ nên nếp nhăn gần như không thấy. "glowing red eyes" hay "the faintest smile" kéo nhân vật thành ác nữ cười nhếch chung chung.
- **Sừng:** "curving back over her head… like a crown" ra sừng cừu xoắn; muốn sừng vuốt ra sau thì ghi thẳng "NOT ram horns, NOT curled".
- **Hai phụ kiện tranh cùng một chỗ thì mô hình chỉ giữ một:** bím tóc vắt ngang đầu + vòng nguyệt quế chỉ ra đúng khoảng 1/4 số lần. Bỏ một trong hai.
- **Cảnh có chiều sâu, nhân vật chính ở tiền cảnh quay lưng:** máy ngang ngực làm đường chân trời rơi ngang hông nhân vật, nên nhân vật ở xa bị thân che. Đặt nhân vật chính lệch một bên và ghi rõ nhân vật xa đứng "in the open space to the RIGHT of her silhouette"; cho nhân vật xa đứng trên bệ cao để nổi lên trên đường chân trời (đúng ngay lần đầu).
- **Cánh khi bay, nhìn ngang (cánh dơi của Lilith):** mô hình mặc định cho cánh xoè đối xứng ra hai bên như tấm phông dán sau lưng, kể cả khi người đang bay ngang. Tả góc, hướng, gốc cánh thật chi tiết làm cánh hỏng hẳn (xương cánh mọc ra từ tay, hai cánh chĩa ngược nhau). Tả bằng quan hệ nhân quả ("both wings sweep BACK, away from the angel, pushed back by the rushing air") có tác dụng khoảng 1/2; câu trừu tượng "move WITH her flight" thì không (0/2). Chưa có cách ổn định; nếu cảnh không cần cánh thì cho cánh biến mất: "NO wings, nothing on their backs" + lý do bay ("flies by dark power alone") đúng 11/11.
- **Một chữ có thể thắng cả câu:** "raised RIGHT HAND, held back behind her shoulder" ra tay giơ thẳng lên trời 2/2; chữ "raised" thắng cụm "held back". Muốn đổi tư thế thì bỏ chữ gây lệch, đừng chỉ thêm câu giải thích.
- **Kiểm ảnh có cánh hay tay chân chồng nhau:** lần theo từng xương cánh, từng cánh tay về tới gốc trên thân. Nhìn chung chung "có gì đó gần vai" thì dễ bỏ sót cánh mọc từ tay hay từ đầu.
- **Thử từng thay đổi một** khi cần biết cái gì có tác dụng; thử nhiều ảnh cùng prompt để biết chi tiết nào ổn định.
- **Ràng buộc dễ đánh đổi nhau thì viết chung một câu** (ví dụ "knees stay pressed together while…"); tách hai câu thì mô hình hay bỏ một.
- **Lỗi "Image generation failed" lặp lại:** máy rất thấp (tầm bàn chân) nhìn lên + chân dạng rộng + từ ngữ "sprawl/open-legged" gần như luôn lỗi (máy tầm bàn chân: 1/4 lần chạy được); đưa máy lên ngang ống chân và dùng từ trung tính ("regal, relaxed") thì chạy được. Gọi lại 1 lần là đủ, lỗi 2 lần liền thì đổi prompt. Lỗi lẻ tẻ không do prompt cũng xảy ra khoảng 1/4 số lần gọi, dù gọi song song hay từng cái một (angel-lilith-duel-nowings: 3 lỗi trong 14 lần gọi cùng một prompt, chạy lại đều được). Trước khi đổi prompt, chạy lại một prompt đã chắc chắn thành công: nếu nó cũng lỗi thì là dịch vụ trục trặc (lilith-walk-away-close: 8 lần lỗi liền kể cả prompt cũ, lát sau chạy lại y hệt thì được).

## Dùng với từng công cụ

- **Claude (claude.ai, Claude Desktop):** nói "dùng thư viện img-gen, công thức X, đổi khối Y". Claude đọc khối, ráp prompt, tạo ảnh qua Figma, kiểm tra và ghi nhật ký.
- **Claude Code:** mở thư mục này; skill `.claude/skills/img-gen` hướng dẫn quy trình.
- **Tạo ảnh qua Antigravity (`agy`) thay vì gọi thẳng Figma:** nói thêm "dùng skill figma-via-agy". Cần cài `agy` và đăng nhập Figma trong đó (`/plugin`).
- **Gemini app trên Mac:** dùng MCP server của dự án, xem mục dưới.
- **Gemini (Nano Banana) / Google Flow:** chạy `npm run build -- recipes/<tên>.json`, dán nội dung `prompts/<tên>.txt` (hoặc file `.txt` cạnh ảnh trong `outputs/` nếu muốn đúng prompt của một ảnh cũ). Gemini còn nhận bản `.json`. Muốn giữ khuôn mặt nhân vật đồng nhất, đính kèm ảnh mẫu của cảnh (ghi ở `status` của recipe, nằm trong `outputs/`).

### MCP server cho Gemini app

Lệnh của Gemini app chạy trong sandbox nên không gọi được `agy`. MCP server chạy bên ngoài và tạo ảnh giúp, qua skill `figma-via-agy`.

1. **Bật server** (để cửa sổ Terminal mở, bật lại sau mỗi lần khởi động máy):
   ```
   npm install     # lần đầu
   npm run mcp     # http://localhost:3334/mcp
   ```
2. **Thêm vào Gemini app (một lần):** Customize → Connectors → + Custom → tab **Local MCP**, ô Command điền `http://localhost:3334/mcp`, không cần tick "Allow full file access". Nếu danh sách không hiện server mới, thoát hẳn app (Cmd + Q) rồi mở lại.
3. **Dùng:** trong chat mới, gõ `@` rồi chọn server, ví dụ "tạo 1 ảnh 2048x1152 từ `.claude/worktrees/<cảnh>/prompts/<id>.txt`, lưu vào `.claude/worktrees/<cảnh>/outputs/<id>_v1`". Đường dẫn tính từ thư mục gốc của dự án.

Gemini gọi `generate_image` để lấy `jobId`, rồi gọi `get_image_result` đến khi trạng thái khác `in_progress`. Nếu Gemini báo hết giờ hoặc mất kết nối, xem ảnh đã có trong `outputs/` chưa trước khi tạo lại, vì mỗi ảnh đều tốn credits Figma.

| Lỗi | Cách xử lý |
|---|---|
| Không kết nối được | Server chưa bật: `npm run mcp` |
| `EADDRINUSE` khi bật | Server đang chạy rồi |
| `authentication required` | Gemini đang tự bật server bằng lệnh `node`. Đổi ô Command sang địa chỉ `localhost` |

## Quy ước

- Không sửa trực tiếp prompt đã ráp. Sửa khối, hoặc tạo khối mới nếu thay đổi chỉ dùng cho một cảnh.
- Sau khi sửa khối, chạy `npm test`. Nếu một prompt đã kiểm chứng thay đổi, hoặc tạo khối riêng, hoặc cập nhật file trong `tests/expected/` có chủ đích.
- Ảnh đẹp: lưu vào `outputs/` kèm file `.txt` cùng tên chứa đúng prompt đã tạo ra nó, thêm một dòng vào `log/generations.jsonl`. Khi một công thức cho ảnh đạt, lưu prompt đã ráp vào `tests/expected/`.
