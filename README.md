# Ôn Luyện Thiện Tân

Ứng dụng web ôn tập – thi trắc nghiệm trực tuyến cho học sinh THCS, Trường TH-THCS Thiện Tân.
Giao diện tiếng Việt, tông hồng, chữ to, chạy tốt trên điện thoại và máy tính.

---

## 1. Tính năng chính

| Nhóm | Chức năng |
|---|---|
| Khởi tạo | Cơ sở dữ liệu **rỗng hoàn toàn** — chỉ có 1 tài khoản Quản trị. Không có học sinh, câu hỏi hay điểm mẫu. Chế độ *Thử nghiệm* → *Vận hành* có nút xóa sạch dữ liệu thử (tự sao lưu trước khi xóa). |
| Tài khoản | Quản trị, giáo viên, học sinh. Học sinh tự đăng ký bằng **mã lớp** (vd `6A@123`) và **mật khẩu riêng**; hệ thống cấp mã đăng nhập `6A-001`. Bắt buộc đổi mật khẩu khởi tạo; khóa tạm 15 phút sau 5 lần nhập sai. |
| Lớp | Năm học → khối → lớp; tạo nhanh 12 lớp 6A–9C; phân công giáo viên; duyệt học sinh; nhập danh sách từ Excel; đặt lại mật khẩu. |
| Ngân hàng câu hỏi | 4 dạng: **nhiều lựa chọn**, **Đúng–Sai 4 ý**, **trả lời ngắn**, **tự luận** (tải ảnh/PDF). 3 mức độ Nhận biết – Thông hiểu – Vận dụng. Nhập Excel có **file mẫu**, xem trước và báo lỗi từng dòng. Sửa câu tạo phiên bản mới. |
| Bài ôn / kiểm tra | Thời gian mở – đóng, thời lượng, số lần làm, cách lấy điểm, trộn câu, trộn phương án, khung nền, thể lệ (chữ/tệp/link), **link chia sẻ + mã QR**, tạo đề theo **ma trận**, xem trước như học sinh, sao chép bài. |
| Làm bài | Tự lưu 2 lớp (trên máy + máy chủ), làm tiếp khi mất mạng/tắt máy, đồng hồ theo giờ máy chủ, chuyển thiết bị, đánh dấu xem lại, tự nộp khi hết giờ, **mã biên nhận** khi nộp. |
| Chấm điểm | Chấm ở máy chủ theo **mã câu & mã phương án gốc** (không lệch khi trộn). Câu bỏ trống = "Chưa làm". Đúng–Sai: 10%/25%/50%/100% hoặc chia đều. Trả lời ngắn chuẩn hóa `0,5 = 0.5`, sai số cho phép. Chấm tự luận bước 0,25. **Chấm lại có phiên bản** khi sửa đáp án. |
| Kết quả | Lưu đủ từng câu: họ tên, lớp, đáp án em chọn, đúng/sai, điểm, giờ nộp. Thống kê, phổ điểm, xếp mức Tốt/Khá/Đạt/Chưa đạt, **phân tích câu hỏi** (độ khó, độ phân biệt, phân bố lựa chọn), xuất **Excel**, in **báo cáo PDF**. Khi chưa ai nộp: "Chưa có bài nộp nào", mọi thống kê = 0. |
| An toàn dữ liệu | Sao lưu mã hóa AES-256, kiểm tra toàn vẹn, **phục hồi toàn bộ hoặc chỉ một bài**, sao lưu tự động hằng ngày qua GitHub Actions (kèm diễn tập phục hồi), xuất toàn bộ dữ liệu ra Excel, Thùng rác 30 ngày, nhật ký kiểm toán chỉ-ghi-thêm, chế độ bảo trì có bù giờ, tự bù thời gian khi máy chủ sập. |

## 2. Tài khoản mặc định

| Vai trò | Tài khoản | Mật khẩu khởi tạo |
|---|---|---|
| Quản trị | `Admin` | `Abc@123` |
| Giáo viên | do Quản trị tạo (vd `minh.pd`) | `Thientan@2026` |
| Học sinh | tự đăng ký, nhận mã `6A-001` | tự đặt |

Cả quản trị và giáo viên **bắt buộc đổi mật khẩu** ở lần đăng nhập đầu. Có thể đổi mật khẩu khởi tạo bằng biến `ADMIN_INITIAL_PASSWORD`, `TEACHER_INITIAL_PASSWORD`.

## 3. Đưa lên mạng miễn phí (Render + Neon) — khoảng 20 phút

> **Vì sao dùng Neon mà không dùng CSDL của Render?** CSDL miễn phí của Render **tự hết hạn sau 30 ngày và bị xóa sau 14 ngày tiếp theo**. Neon miễn phí không hết hạn (1 GB/dự án), tự "ngủ" khi không ai dùng, có khôi phục tức thì trong 6 giờ gần nhất.

**Bước 1 — Tạo cơ sở dữ liệu Neon**
1. Đăng ký tại neon.com (dùng tài khoản Google của trường).
2. Tạo Project, chọn vùng **Singapore**.
3. Bấm **Connect**, chép 2 chuỗi kết nối: *Pooled connection* (cho ứng dụng) và *Direct connection* (cho sao lưu).

**Bước 2 — Đưa mã nguồn lên GitHub (tài khoản mới)**
1. Tạo tài khoản GitHub mới cho trường (nếu chưa có), tạo repository **Private** tên `on-luyen-thien-tan`.
2. Tải toàn bộ thư mục dự án lên (trang repo → *Add file → Upload files*, hoặc dùng `git push`).

**Bước 3 — Tạo dịch vụ trên Render**
1. Đăng ký render.com bằng tài khoản GitHub ở bước 2.
2. **New → Blueprint** → chọn repo `on-luyen-thien-tan` (Render đọc tệp `render.yaml`).
3. Điền các biến:
   - `DATABASE_URL` = chuỗi *Pooled connection* của Neon
   - `CRON_SECRET` = chuỗi ngẫu nhiên tự đặt
   - `BACKUP_ENCRYPTION_KEY` = chuỗi ngẫu nhiên dài tự đặt — **ghi lại và cất ở nơi an toàn** (sổ tay của trường, trình quản lý mật khẩu). Mất khóa này thì không mở được bản sao lưu.
4. Bấm **Apply**. Khoảng 3–5 phút sau, mở địa chỉ `https://on-luyen-thien-tan.onrender.com` → đăng nhập `Admin` / `Abc@123` → làm theo màn hình *Thiết lập ban đầu*.

**Bước 4 — Bật sao lưu tự động hằng ngày**
Trong repo GitHub: *Settings → Secrets and variables → Actions → New repository secret*, tạo 4 secret:
`APP_URL` (địa chỉ Render), `CRON_SECRET`, `DATABASE_URL` (chuỗi **Direct** của Neon), `BACKUP_ENCRYPTION_KEY`.
Vào tab *Actions → Sao lưu hằng ngày → Run workflow* để chạy thử lần đầu.

Mỗi đêm 01:00 hệ thống sẽ:
1. tạo bản sao lưu trong ứng dụng và tự kiểm tra;
2. `pg_dump` toàn bộ CSDL, mã hóa, **phục hồi thử vào một CSDL trống** để chắc chắn dùng được, rồi lưu 30 ngày trên GitHub.

**Bước 5 (khuyên dùng) — Giữ máy chủ thức trong giờ học**
Gói miễn phí của Render ngủ sau 15 phút không có ai truy cập; lần mở đầu tiên sau đó mất khoảng 1 phút. Nếu muốn tránh, dùng dịch vụ miễn phí như UptimeRobot gọi `https://…onrender.com/api/ping` mỗi 10 phút. Đường dẫn `/api/ping` **không chạm CSDL** nên Neon vẫn được ngủ, không tốn giờ chạy miễn phí.

> Khi số học sinh dùng đồng thời lớn (cả trường cùng kiểm tra), nên nâng Render lên gói trả phí thấp nhất để không bị ngủ và chạy ổn định hơn.

## 4. Sao lưu & phục hồi — làm gì khi có sự cố

| Sự cố | Cách xử lý |
|---|---|
| Xóa nhầm câu hỏi, bài, học sinh | Mục **Thùng rác** → Khôi phục (trong 30 ngày). |
| Sửa nhầm đáp án | Sửa lại đáp án → tab *Kết quả* → **Chấm lại theo đáp án hiện tại** (điểm cũ vẫn lưu thành phiên bản trước). |
| Mất/hỏng bài làm của một bài | Mục **Sao lưu** → chọn bản sao lưu → Phục hồi → phạm vi *Chỉ bài làm & kết quả của 1 bài*. |
| Hỏng toàn bộ dữ liệu | Mục **Sao lưu** → Phục hồi toàn bộ (từ bản trong hệ thống hoặc tệp `.oltbak` đã tải về). Hệ thống tự sao lưu dữ liệu hiện tại trước khi ghi đè. |
| Vừa xảy ra trong vòng 6 giờ | Neon → *Restore* → chọn thời điểm trước sự cố (khôi phục theo thời điểm). |
| Mất cả CSDL Neon | Tạo CSDL mới → tải bản `pg_dump` từ GitHub Actions → giải mã và phục hồi (lệnh bên dưới) → đổi `DATABASE_URL` trên Render. |
| Máy chủ sập khi học sinh đang làm | Khi chạy lại, hệ thống **tự cộng bù thời gian ngừng** cho bài đang làm. Giáo viên có thể gia hạn thêm ở tab *Gia hạn*. |
| Cần nâng cấp / sửa lỗi gấp | Mục **Tình trạng** → *Bật bảo trì*; khi tắt, thời gian bảo trì được cộng bù cho bài đang làm. |

Phục hồi từ bản `pg_dump` của GitHub Actions (chạy trên máy có cài PostgreSQL 17):
```bash
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in sao-luu-NGAY.dump.enc -out sao-luu.dump -pass pass:'KHOA_SAO_LUU'
pg_restore --no-owner --no-privileges -d "CHUOI_KET_NOI_NEON_MOI" sao-luu.dump
```

**Thói quen hằng tuần (5 phút):** vào mục *Sao lưu*, tải 1 bản `.oltbak` và bấm *Toàn bộ dữ liệu (Excel)*, cất cả hai vào ổ lưu trữ của trường. Tệp Excel là phương án cuối cùng: dù mọi bản kỹ thuật đều hỏng, nhà trường vẫn còn bảng điểm đọc được.

## 5. Chạy thử trên máy tính

Cần Node.js 20+ và PostgreSQL 14+.
```bash
npm install
cp .env.example .env          # sửa DATABASE_URL
createdb on_luyen
npm start                     # tự tạo bảng + tài khoản Admin, mở http://localhost:4000
```

Kiểm thử (cần PostgreSQL; tự tạo CSDL `on_luyen_test` riêng):
```bash
npm test
```
Bộ kiểm thử gồm 24 bài, trong đó có: 1.000 lượt làm bài ngẫu nhiên có trộn câu/phương án đối chiếu với bộ chấm độc lập (sai lệch phải bằng 0); CSDL khởi tạo rỗng; nộp bài 3 lần liên tiếp chỉ ghi 1 bài; tự nộp khi hết giờ giữ phần đã lưu; chấm lại có phiên bản; sao lưu mã hóa → xóa dữ liệu → phục hồi một bài và toàn bộ, kiểm tra mã băm toàn vẹn; tệp sao lưu bị sửa 1 byte bị từ chối; bảo trì cộng bù giờ; chuyển sang Vận hành xóa sạch dữ liệu thử.

## 6. Cấu trúc mã nguồn

```
db/migrations/001_khoi_tao.sql   lược đồ CSDL (không có dữ liệu mẫu)
src/
  server.js, app.js              khởi động, bảo mật (CSP, chống CSRF), định tuyến
  bootstrap.js                   tạo DUY NHẤT tài khoản Admin khi CSDL trống
  lib/scoring.js                 chấm điểm (hàm thuần, có kiểm thử riêng)
  lib/attempts.js                ảnh chụp đề, nộp bài nguyên tử, chấm lại
  lib/stats.js                   thống kê, phân tích câu hỏi
  lib/backup.js                  sao lưu mã hóa, kiểm tra, phục hồi
  lib/jobs.js                    tự nộp bài quá hạn, bù giờ sự cố, dọn thùng rác
  routes/                        API: auth, people, questions, exams, student, system
public/                          giao diện (HTML/CSS/JS thuần, không cần build)
  fonts/                         phông Be Vietnam Pro (giấy phép SIL OFL)
  img/logo.svg                   logo mặc định tự vẽ (không bản quyền)
test/                            kiểm thử chấm điểm + kiểm thử toàn luồng
.github/workflows/               sao lưu hằng ngày + diễn tập phục hồi
render.yaml                      cấu hình triển khai Render
```

## 7. Giới hạn cần biết

- Gói miễn phí phù hợp cho **ôn tập ở nhà** (học sinh làm rải rác). Với kiểm tra tập trung cả trường cùng lúc, nên dùng gói trả phí của Render để không bị ngủ và chịu tải tốt hơn.
- Video tải lên chỉ dùng được khi cấu hình kho S3/R2; nếu không, dán link YouTube/Google Drive.
- Ảnh tải lên được nén tự động (tối đa 1600px). CSDL Neon miễn phí 1 GB: đủ cho nhiều năm điểm số; ảnh bài tự luận là phần tốn dung lượng nhất — trang *Tình trạng* cảnh báo khi vượt 800 MB.
- Báo cáo PDF tạo bằng chức năng *In → Lưu thành PDF* của trình duyệt.
