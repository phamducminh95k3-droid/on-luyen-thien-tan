const ExcelJS = require('exceljs');

const PINK = 'FFF9D5E5';
function styleHeader(row) {
  row.font = { bold: true };
  row.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PINK } }; c.border = { bottom: { style: 'thin' } }; });
}
/** Lấy giá trị chữ của 1 ô exceljs (xử lý rich text, công thức, ngày) */
function cellText(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join('');
    if (v.text !== undefined) return String(v.text);
    if (v.result !== undefined) return cellText(v.result);
    if (v.hyperlink) return String(v.hyperlink);
    return '';
  }
  return v;
}
const toStr = (v) => (v instanceof Date ? v : String(v ?? '').trim());

async function load(buf) {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf); } catch (_) { throw Object.assign(new Error('Tệp không phải Excel .xlsx hợp lệ.'), { status: 400 }); }
  return wb;
}
/** Đọc bảng có dòng tiêu đề; trả về [{row, <key>: value}] theo bản đồ tên cột → key */
function readTable(ws, map) {
  let headerRow = null; let cols = {};
  for (let i = 1; i <= Math.min(10, ws.rowCount); i++) {
    const found = {};
    ws.getRow(i).eachCell((c, col) => {
      const k = String(cellText(c.value)).trim().toLowerCase();
      for (const [name, key] of Object.entries(map)) if (k === name.toLowerCase()) found[key] = col;
    });
    if (Object.keys(found).length >= 2) { headerRow = i; cols = found; break; }
  }
  if (!headerRow) throw Object.assign(new Error('Không tìm thấy dòng tiêu đề đúng mẫu. Hãy dùng file mẫu.'), { status: 400 });
  const out = [];
  for (let i = headerRow + 1; i <= ws.rowCount; i++) {
    const row = ws.getRow(i);
    const o = { row: i }; let any = false;
    for (const [key, col] of Object.entries(cols)) {
      const v = toStr(cellText(row.getCell(col).value));
      o[key] = v; if (v !== '') any = true;
    }
    if (any) out.push(o);
  }
  return out;
}

// ---------------- Học sinh ----------------
async function studentTemplate() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Danh_sach');
  ws.columns = [{ header: 'STT', width: 6 }, { header: 'Ho_va_ten', width: 30 }, { header: 'Ngay_sinh', width: 14 }, { header: 'Gioi_tinh', width: 10 }];
  styleHeader(ws.getRow(1));
  ws.getColumn(3).numFmt = '@';
  const h = wb.addWorksheet('Huong_dan');
  h.getColumn(1).width = 100;
  ['HƯỚNG DẪN NHẬP DANH SÁCH HỌC SINH',
    '- Nhập từ dòng 2 của sheet Danh_sach. Không đổi tên các cột.',
    '- Ho_va_ten: họ và tên đầy đủ, có dấu.',
    '- Ngay_sinh: ngày/tháng/năm, ví dụ 05/09/2013.',
    '- Gioi_tinh: Nam hoặc Nữ.',
    '- Hệ thống tự cấp mã đăng nhập (ví dụ 6A-001) và mật khẩu tạm 6 số; học sinh phải đổi mật khẩu ở lần đăng nhập đầu.',
  ].forEach((t, i) => { h.getCell(i + 1, 1).value = t; if (!i) h.getCell(1, 1).font = { bold: true }; });
  return wb.xlsx.writeBuffer();
}
async function readStudentRows(buf) {
  const wb = await load(buf);
  const ws = wb.getWorksheet('Danh_sach') || wb.worksheets[0];
  return readTable(ws, { Ho_va_ten: 'fullName', 'Họ và tên': 'fullName', Ngay_sinh: 'dob', 'Ngày sinh': 'dob', Gioi_tinh: 'gender', 'Giới tính': 'gender' });
}

// ---------------- Câu hỏi ----------------
const Q_COLS = [
  ['Dang_cau', 14], ['Muc_do', 9], ['Mon', 16], ['Khoi', 7], ['Chu_de', 22], ['Noi_dung', 50],
  ['PA_A', 22], ['PA_B', 22], ['PA_C', 22], ['PA_D', 22], ['Dap_an', 14], ['Diem', 7], ['Loi_giai', 30], ['Link_media', 25], ['Sai_so', 8],
];
const Q_EXAMPLES = [
  ['TN', 'NB', 'Lịch sử và Địa lí', 6, 'Bài 1', 'Ví dụ: Thủ đô của Việt Nam là', 'Huế', 'Hà Nội', 'Đà Nẵng', 'TP. Hồ Chí Minh', 'B', 0.25, '', '', ''],
  ['DS', 'TH', 'Toán', 6, 'Số tự nhiên', 'Ví dụ: Xét các khẳng định sau', '2 là số nguyên tố', '9 là số nguyên tố', '0 là số tự nhiên', '1 là hợp số', 'ĐSĐS', 1, '', '', ''],
  ['TLN', 'VD', 'Toán', 7, 'Số thực', 'Ví dụ: Tính 1/2 + 1/4 (viết dạng số thập phân)', '', '', '', '', '0,75|0.75', 0.5, '', '', '0'],
  ['TL', 'VD', 'Ngữ văn', 8, 'Nghị luận', 'Ví dụ: Viết đoạn văn 5–7 câu về tinh thần tự học', '', '', '', '', '', 2, 'Hướng dẫn chấm…', '', ''],
];
async function questionTemplate() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Cau_hoi');
  ws.columns = Q_COLS.map(([header, width]) => ({ header, width }));
  styleHeader(ws.getRow(1));
  const ex = wb.addWorksheet('Vi_du');
  ex.columns = Q_COLS.map(([header, width]) => ({ header, width }));
  styleHeader(ex.getRow(1));
  Q_EXAMPLES.forEach((r) => ex.addRow(r));
  const h = wb.addWorksheet('Huong_dan');
  h.getColumn(1).width = 110;
  ['HƯỚNG DẪN NHẬP CÂU HỎI',
    'Nhập câu hỏi vào sheet "Cau_hoi" từ dòng 2. Sheet "Vi_du" chỉ để tham khảo — hệ thống KHÔNG nhập sheet này.',
    'Dang_cau: TN = nhiều lựa chọn; DS = Đúng–Sai; TLN = trả lời ngắn; TL = tự luận.',
    'Muc_do: NB = Nhận biết; TH = Thông hiểu; VD = Vận dụng.',
    'Khoi: 6, 7, 8 hoặc 9.',
    'PA_A … PA_D: TN ghi 4 phương án; DS ghi 4 ý a, b, c, d; TLN và TL để trống.',
    'Dap_an: TN ghi A/B/C/D; DS ghi 4 ký tự Đ/S theo thứ tự ý, ví dụ ĐSĐĐ; TLN ghi đáp án, nhiều đáp án chấp nhận cách nhau bằng dấu |; TL để trống.',
    'Diem: số dương, ví dụ 0,25. Để trống = 1 điểm.',
    'Loi_giai: lời giải hoặc hướng dẫn chấm (không bắt buộc).',
    'Link_media: link ảnh/âm thanh/video (không bắt buộc).',
    'Sai_so: chỉ dùng cho TLN có đáp án là số, ví dụ 0,01 (để trống = phải đúng tuyệt đối).',
  ].forEach((t, i) => { h.getCell(i + 1, 1).value = t; if (!i) h.getCell(1, 1).font = { bold: true }; });
  return wb.xlsx.writeBuffer();
}
const TYPE_MAP = { TN: 'mcq', DS: 'tf', TLN: 'short', TL: 'essay' };
async function readQuestionRows(buf) {
  const wb = await load(buf);
  const ws = wb.getWorksheet('Cau_hoi');
  if (!ws) throw Object.assign(new Error('Không thấy sheet "Cau_hoi". Hãy dùng file mẫu.'), { status: 400 });
  const map = Object.fromEntries(Q_COLS.map(([h]) => [h, h]));
  return readTable(ws, map).map((r) => {
    const code = String(r.Dang_cau || '').toUpperCase().trim();
    const type = TYPE_MAP[code] || code;
    const opts = [r.PA_A, r.PA_B, r.PA_C, r.PA_D].map((x) => String(x || ''));
    const da = String(r.Dap_an || '').trim();
    let answer = {}; const extra = [];
    if (type === 'mcq') {
      const idx = 'ABCD'.indexOf(da.toUpperCase());
      if (idx < 0) extra.push(`Đáp án "${da}" không hợp lệ (phải là A, B, C hoặc D)`);
      answer = { index: idx };
    } else if (type === 'tf') {
      const s = da.toUpperCase().replace(/\s|,|;/g, '').replace(/D/g, 'Đ');
      if (!/^[ĐS]{4}$/.test(s)) extra.push(`Đáp án "${da}" không hợp lệ (phải gồm 4 ký tự Đ/S, ví dụ ĐSĐĐ)`);
      answer = { values: [...s].map((ch) => ch === 'Đ') };
    } else if (type === 'short') {
      answer = { accepted: da.split('|'), tolerance: r.Sai_so };
    } else if (type === 'essay') {
      answer = { guide: String(r.Loi_giai || '') };
    }
    return {
      row: r.row, extra,
      input: { type, level: r.Muc_do, subject: r.Mon, grade: r.Khoi, topic: r.Chu_de, content: r.Noi_dung,
        options: type === 'mcq' || type === 'tf' ? opts : [], answer, points: r.Diem,
        explanation: type === 'essay' ? '' : r.Loi_giai, mediaUrl: r.Link_media },
    };
  });
}

// ---------------- Xuất kết quả ----------------
async function exportResults({ exam, rows, detailHeader, detailRows, items }) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Ôn Luyện Thiện Tân';
  const s1 = wb.addWorksheet('Bang_diem');
  s1.addRow([`KẾT QUẢ: ${exam.title}`]).font = { bold: true, size: 13 };
  s1.addRow([`Môn ${exam.subject} – Khối ${exam.grade} – Xuất lúc ${new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}`]);
  s1.addRow([]);
  const head = s1.addRow(['STT', 'Mã HS', 'Họ và tên', 'Lớp', 'Số lần làm', 'Giờ nộp', 'Đúng', 'Đúng một phần', 'Sai', 'Chưa làm', 'Chờ chấm', 'Điểm (thang 10)', 'Xếp mức', 'Mã biên nhận']);
  styleHeader(head);
  rows.forEach((r, i) => s1.addRow([i + 1, r.username, r.fullName, r.className, r.attempts, r.submittedAt ? new Date(r.submittedAt) : '',
    r.nCorrect, r.nPartial, r.nWrong, r.nBlank, r.nPending, r.score10 === null ? '' : Math.round(r.score10 * 100) / 100, r.rank || '', r.receipt || '']));
  s1.getColumn(6).numFmt = 'dd/mm/yyyy hh:mm';
  [6, 12, 30, 7, 10, 17, 7, 14, 6, 10, 10, 14, 10, 18].forEach((w, i) => { s1.getColumn(i + 1).width = w; });

  const s2 = wb.addWorksheet('Chi_tiet_tung_cau');
  styleHeader(s2.addRow(detailHeader));
  detailRows.forEach((r) => s2.addRow(r));

  const s3 = wb.addWorksheet('Phan_tich_cau_hoi');
  styleHeader(s3.addRow(['Câu', 'Dạng', 'Mức độ', 'Chủ đề', 'Nội dung', 'Số HS làm', 'Tỉ lệ đúng', 'Độ phân biệt', 'Phân bố lựa chọn', 'Gợi ý']));
  items.forEach((it) => s3.addRow([it.no, it.typeLabel, it.level, it.topic, it.content, it.n, it.p === null ? '' : Math.round(it.p * 100) / 100,
    it.d === null ? '' : Math.round(it.d * 100) / 100, it.dist || '', it.flag ? 'Nên xem lại' : '']));
  s3.getColumn(5).width = 50;
  return wb.xlsx.writeBuffer();
}

async function workbook(sheets) {
  const wb = new ExcelJS.Workbook();
  for (const { name, header, rows, widths } of sheets) {
    const ws = wb.addWorksheet(name.slice(0, 31));
    styleHeader(ws.addRow(header));
    rows.forEach((r) => ws.addRow(r));
    (widths || []).forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  }
  return wb.xlsx.writeBuffer();
}

module.exports = { studentTemplate, readStudentRows, questionTemplate, readQuestionRows, exportResults, workbook, cellText };
