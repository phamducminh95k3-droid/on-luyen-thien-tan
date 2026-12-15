import { h, clear } from '../ui.js';
import { app } from '../main.js';

const STEP = (n, t, d) => h('div', { class: 'card', style: { display: 'flex', gap: '14px' } }, h('span', { class: 'q-no', style: { height: 'fit-content' } }, String(n)), h('div', null, h('b', null, t), h('p', { style: { margin: '4px 0 0' } }, d)));

export async function page({ main }) {
  const role = app.user.role;
  const student = [
    ['Đăng ký (chỉ 1 lần)', 'Bấm "Đăng ký bằng mã lớp", nhập họ tên, ngày sinh, giới tính, chọn lớp, nhập mã lớp thầy cô cho (ví dụ 6A@123) và tự đặt mật khẩu. Ghi lại mã đăng nhập (ví dụ 6A-001).'],
    ['Mở bài', 'Bấm link hoặc quét mã QR thầy cô gửi, hoặc vào mục "Bài của em".'],
    ['Làm bài', 'Chọn đáp án bằng cách chạm vào phương án. Câu Đúng–Sai: chọn Đúng hoặc Sai cho cả 4 ý. Câu trả lời ngắn: gõ đáp án. Câu tự luận: gõ bài hoặc chụp ảnh bài làm.'],
    ['Không sợ mất bài', 'Bài được tự lưu sau mỗi lần chọn. Mất mạng vẫn làm tiếp được; có mạng lại sẽ tự lưu. Lỡ tắt máy thì mở lại link để làm tiếp.'],
    ['Nộp bài', 'Bấm "Nộp bài". Hệ thống báo số câu còn bỏ trống. Nộp xong em nhận mã biên nhận — hãy chụp màn hình để làm bằng chứng.'],
    ['Xem kết quả', 'Tùy thầy cô cài đặt: xem điểm ngay, hoặc sau khi bài đóng. Thấy câu hỏi có lỗi thì bấm "Báo lỗi câu hỏi".'],
  ];
  const teacher = [
    ['Lớp & học sinh', 'Mục "Lớp học": gửi mã lớp cho học sinh tự đăng ký, hoặc nhập danh sách từ Excel. Đặt lại mật khẩu khi học sinh quên.'],
    ['Soạn câu hỏi', 'Mục "Ngân hàng câu hỏi": thêm từng câu (4 dạng, 3 mức độ) hoặc nhập từ Excel theo file mẫu — hệ thống báo lỗi từng dòng trước khi nhập.'],
    ['Tạo bài', '"Bài ôn & kiểm tra" → Tạo bài mới: chọn lớp, thời gian, thời lượng, số lần làm, trộn câu/phương án, khung nền, thể lệ.'],
    ['Chọn câu cho đề', 'Tab "Câu hỏi": chọn từ ngân hàng hoặc "Tạo đề theo ma trận" (số câu mỗi mức độ, mỗi dạng). Bảng ma trận hiện ngay để đối chiếu.'],
    ['Giao bài', 'Tab "Thiết lập & chia sẻ": bấm "Giao bài cho học sinh", chép link hoặc tải mã QR gửi cho lớp. Nên "Xem trước như học sinh" trước khi giao.'],
    ['Kết quả', 'Tab "Kết quả": bảng điểm, danh sách em chưa nộp (có nút nhắc), xem từng bài, xuất Excel, in báo cáo PDF. Tab "Thống kê": phổ điểm, xếp mức, tỉ lệ đúng từng câu, câu nên xem lại.'],
    ['Sửa đáp án sai', 'Sửa đáp án trong ngân hàng câu hỏi rồi vào tab "Kết quả" bấm "Chấm lại theo đáp án hiện tại". Điểm cũ vẫn được lưu lại, học sinh nhận thông báo.'],
    ['Học sinh gặp sự cố', 'Tab "Gia hạn": cộng thêm phút, lùi hạn hoặc cho làm thêm lần, có ghi lý do.'],
  ];
  const admin = [
    ['Bắt đầu', 'Thiết lập ban đầu → Năm học & lớp → Giáo viên (tạo tài khoản, phân công lớp) → giáo viên soạn bài.'],
    ['Chuyển sang dùng thật', 'Cài đặt → "Chuyển sang Vận hành": xóa sạch dữ liệu thử nghiệm (có sao lưu tự động trước khi xóa).'],
    ['Sao lưu', 'Mục Sao lưu: sao lưu ngay, tải về, kiểm tra, phục hồi toàn bộ hoặc chỉ một bài. Mỗi tuần nên tải 1 bản và xuất Excel toàn bộ dữ liệu cất vào ổ của trường.'],
    ['Sự cố', 'Mục Tình trạng: xem cảnh báo, bật/tắt bảo trì (tự cộng bù thời gian cho bài đang làm). Nhật ký ghi lại mọi thao tác quan trọng.'],
  ];
  const list = role === 'student' ? student : role === 'admin' ? [...admin, ...teacher] : teacher;
  clear(main, h('div', { class: 'mid' }, h('h1', null, 'Hướng dẫn sử dụng'), list.map(([t, d], i) => STEP(i + 1, t, d))));
}
