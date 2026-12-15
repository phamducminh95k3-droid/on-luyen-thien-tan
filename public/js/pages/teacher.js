import { get, post, put, del, upload, download } from '../api.js';
import { h, clear, toast, errToast, modal, confirmBox, alertBox, field, select, empty, table, fmtTime, fmtDate, fmtNum, TYPE_LABEL, LEVEL_LABEL, spinner } from '../ui.js';
import { app, go, render } from '../main.js';

// ======================= TỔNG QUAN =======================
export async function dashboard({ main }) {
  const d = await get('/api/dashboard');
  const st = (n, l, href) => h('a', { class: 'stat', href, style: { textDecoration: 'none', color: 'inherit' } }, h('div', { class: 'n' }, String(n)), h('div', { class: 'l' }, l));
  clear(main, h('h1', null, `Xin chào, ${app.user.fullName}`),
    h('div', { class: 'grid g4' }, st(d.exams, 'bài ôn / kiểm tra', '#/bai-thi'), st(d.open, 'bài đang mở', '#/bai-thi'), st(d.submissions, 'bài đã nộp', '#/bai-thi'),
      st(d.pendingEssays, 'câu tự luận chờ chấm', '#/bai-thi'), st(d.questions, 'câu hỏi trong ngân hàng', '#/cau-hoi'), st(d.openReports, 'báo lỗi câu hỏi chưa xử lý', '#/bao-loi')),
    d.submissions === 0 ? h('div', { class: 'card', style: { marginTop: '16px' } }, empty('Chưa có bài nộp nào', 'Khi học sinh nộp bài, số liệu sẽ hiện ở đây.')) : null,
    h('h2', null, 'Bắt đầu nhanh'),
    h('div', { class: 'grid g3' },
      h('a', { class: 'card', href: '#/cau-hoi/moi', style: { textDecoration: 'none', color: 'inherit' } }, h('h3', null, '➕ Soạn câu hỏi'), h('p', { class: 'muted' }, '4 dạng: nhiều lựa chọn, Đúng–Sai, trả lời ngắn, tự luận.')),
      h('a', { class: 'card', href: '#/cau-hoi/nhap-excel', style: { textDecoration: 'none', color: 'inherit' } }, h('h3', null, '📥 Nhập câu hỏi từ Excel'), h('p', { class: 'muted' }, 'Có file mẫu, xem trước và báo lỗi từng dòng.')),
      h('a', { class: 'card', href: '#/bai-thi', style: { textDecoration: 'none', color: 'inherit' } }, h('h3', null, '📝 Tạo bài ôn / kiểm tra'), h('p', { class: 'muted' }, 'Chọn câu thủ công hoặc theo ma trận, chia sẻ bằng link và mã QR.')),
      h('a', { class: 'card', href: '#/lop', style: { textDecoration: 'none', color: 'inherit' } }, h('h3', null, '👩‍🎓 Lớp & học sinh'), h('p', { class: 'muted' }, 'Mã lớp, duyệt học sinh, đặt lại mật khẩu.'))));
}

// ======================= LỚP =======================
export async function classes({ main }) {
  const { classes: list } = await get('/api/classes');
  clear(main, h('h1', null, app.user.role === 'admin' ? 'Học sinh theo lớp' : 'Lớp của tôi'),
    list.length ? h('div', { class: 'grid g3' }, list.map((c) => h('a', { class: 'card', href: `#/lop/${c.id}`, style: { textDecoration: 'none', color: 'inherit' } },
      h('div', { class: 'row between' }, h('h2', { style: { margin: 0 } }, `Lớp ${c.name}`), c.reg_open ? h('span', { class: 'tag ok' }, 'Mở đăng ký') : h('span', { class: 'tag gray' }, 'Khóa đăng ký')),
      h('p', null, `${c.students} học sinh`, c.pending ? h('span', { class: 'tag warn', style: { marginLeft: '8px' } }, `${c.pending} chờ duyệt`) : null),
      h('div', { class: 'muted small' }, c.teachers.length ? `GV: ${c.teachers.map((t) => t.fullName).join(', ')}` : 'Chưa phân công giáo viên'))))
      : h('div', { class: 'card' }, empty(app.user.role === 'admin' ? 'Chưa có lớp nào' : 'Bạn chưa được phân công lớp nào',
        app.user.role === 'admin' ? 'Tạo năm học và lớp ở mục Năm học & lớp.' : 'Nhờ quản trị phân công lớp cho bạn.', app.user.role === 'admin' ? h('a', { class: 'btn', href: '#/quan-tri/nam-hoc' }, 'Đến Năm học & lớp') : null)));
}

const showPw = (title, username, pw) => alertBox(title, h('div', { class: 'center' }, h('p', null, 'Tài khoản: ', h('b', null, username)),
  h('div', { class: 'receipt' }, 'Mật khẩu tạm: ', h('code', { style: { fontSize: '1.6em' } }, pw)), h('p', { class: 'muted small' }, 'Học sinh sẽ phải đổi mật khẩu ở lần đăng nhập đầu.')));

export async function classDetail({ main, params }) {
  const [{ classes: all }, { students }] = await Promise.all([get('/api/classes'), get(`/api/classes/${params.id}/students`)]);
  const c = all.find((x) => x.id === params.id);
  if (!c) throw new Error('Không tìm thấy lớp.');
  // Cài đặt đăng ký
  const code = h('input', { type: 'text', placeholder: `Ví dụ ${c.name}@123`, autocomplete: 'off' });
  const regOpen = h('input', { type: 'checkbox', checked: c.reg_open }); const appr = h('input', { type: 'checkbox', checked: c.need_approval });
  const dl = h('input', { type: 'date', value: c.reg_deadline ? new Date(c.reg_deadline).toISOString().slice(0, 10) : '' });
  const settings = h('details', { class: 'card' }, h('summary', { style: { cursor: 'pointer', fontWeight: 700 } }, '⚙ Mã lớp & cài đặt đăng ký'),
    h('div', { style: { marginTop: '12px' } },
      h('p', { class: 'muted small' }, c.has_join_code ? 'Mã lớp đã được đặt (lưu dạng mã hóa nên không hiển thị lại). Nhập mã mới nếu muốn đổi.' : 'Lớp chưa có mã — học sinh chưa tự đăng ký được.'),
      field('Mã lớp mới', code, 'Học sinh dùng mã này để vào đúng lớp khi đăng ký. Ít nhất 4 ký tự.'),
      h('label', { class: 'check' }, regOpen, h('span', null, 'Mở đăng ký cho lớp')),
      h('label', { class: 'check' }, appr, h('span', null, 'Giáo viên phải duyệt học sinh mới đăng ký')),
      field('Hạn đăng ký (để trống = không hạn)', dl),
      h('button', { class: 'btn', onclick: async () => {
        try {
          const body = { regOpen: regOpen.checked, needApproval: appr.checked, regDeadline: dl.value ? new Date(`${dl.value}T23:59:59`) : null };
          if (code.value.trim()) body.joinCode = code.value.trim();
          await put(`/api/classes/${c.id}`, body); toast('Đã lưu.', 'ok'); render();
        } catch (e) { errToast(e); }
      } }, 'Lưu cài đặt')));
  // Thêm học sinh
  const addForm = () => {
    const n = h('input', { type: 'text' }); const d = h('input', { type: 'text', placeholder: '05/09/2013' }); const g = select([['Nam', 'Nam'], ['Nữ', 'Nữ']], 'Nam');
    return modal(`Thêm học sinh lớp ${c.name}`, h('div', null, field('Họ và tên', n), field('Ngày sinh (ngày/tháng/năm)', d), field('Giới tính', g)),
      [{ label: 'Hủy', cls: 'sec', value: null }, { label: 'Thêm', onClick: async () => { const r = await post(`/api/classes/${c.id}/students`, { fullName: n.value, dob: d.value, gender: g.value }); return r; } }])
      .then((r) => { if (r) { showPw('Đã thêm học sinh', r.student.username, r.tempPassword).then(render); } });
  };
  const importForm = async () => {
    const f = h('input', { type: 'file', accept: '.xlsx' }); const out = h('div');
    let file = null;
    await modal(`Nhập danh sách lớp ${c.name} từ Excel`, h('div', null,
      h('p', null, h('button', { class: 'btn sec sm', onclick: () => download('/api/students/template.xlsx', 'mau.xlsx') }, '⬇ Tải file mẫu')),
      field('Chọn tệp Excel', f), out),
    [{ label: 'Đóng', cls: 'sec', value: null },
      { label: 'Xem trước', cls: 'sec', onClick: async () => {
        file = f.files[0]; if (!file) throw new Error('Chưa chọn tệp.');
        const r = await upload(`/api/classes/${c.id}/students/import?preview=1`, file);
        clear(out, h('p', null, `Hợp lệ ${r.valid}/${r.preview.length} dòng.`), table(['Dòng', 'Họ tên', 'Ngày sinh', 'Giới tính', 'Lỗi'], r.preview.map((p) =>
          h('tr', { class: p.errors.length ? 'err-row' : '' }, h('td', null, p.row), h('td', null, p.fullName), h('td', null, p.dob || ''), h('td', null, p.gender || ''), h('td', null, p.errors.join('; '))))));
        return false;
      } },
      { label: 'Tạo tài khoản', onClick: async () => {
        file = f.files[0]; if (!file) throw new Error('Chưa chọn tệp.');
        const r = await upload(`/api/classes/${c.id}/students/import`, file);
        if (!r.created) throw new Error('Không có dòng hợp lệ.');
        clear(out, h('div', { class: 'card soft' }, h('b', null, `Đã tạo ${r.created.length} tài khoản`, r.skipped ? `, bỏ qua ${r.skipped} dòng lỗi` : '', '. Hãy in hoặc chép danh sách mật khẩu tạm này ngay — sẽ không hiển thị lại.')),
          h('button', { class: 'btn sec sm no-print', onclick: () => printList(c.name, r.created) }, '🖨 In phiếu tài khoản'),
          table(['Mã đăng nhập', 'Họ tên', 'Mật khẩu tạm'], r.created.map((s) => h('tr', null, h('td', null, s.username), h('td', null, s.full_name), h('td', null, h('b', null, s.tempPassword))))));
        return false;
      } }], { wide: true });
    render();
  };
  const act = async (fn, msg) => { try { await fn(); if (msg) toast(msg, 'ok'); render(); } catch (e) { errToast(e); } };
  const rows = students.map((s) => h('tr', null,
    h('td', null, h('b', null, s.username)), h('td', null, s.full_name), h('td', null, fmtDate(s.dob)), h('td', null, s.gender === 'nu' ? 'Nữ' : 'Nam'),
    h('td', null, s.status === 'pending' ? h('span', { class: 'tag warn' }, 'Chờ duyệt') : s.status === 'locked' ? h('span', { class: 'tag bad' }, 'Đã khóa') : h('span', { class: 'tag ok' }, 'Hoạt động')),
    h('td', { class: 'small' }, s.last_login_at ? fmtTime(s.last_login_at) : 'Chưa đăng nhập'),
    h('td', null, h('div', { class: 'row', style: { gap: '4px', flexWrap: 'nowrap' } },
      s.status === 'pending' ? h('button', { class: 'btn ok sm', onclick: () => act(() => post(`/api/users/${s.id}/status`, { status: 'active' }), 'Đã duyệt.') }, 'Duyệt') : null,
      h('button', { class: 'btn sec sm', onclick: async () => { if (await confirmBox('Đặt lại mật khẩu?', `Tạo mật khẩu tạm mới cho ${s.full_name}.`)) { try { const r = await post(`/api/users/${s.id}/reset-password`); showPw('Đã đặt lại mật khẩu', r.username, r.tempPassword); } catch (e) { errToast(e); } } } }, 'Đặt lại MK'),
      h('button', { class: 'btn ghost sm', onclick: () => editStudent(s) }, 'Sửa'),
      s.status !== 'pending' ? h('button', { class: 'btn ghost sm', onclick: () => act(() => post(`/api/users/${s.id}/status`, { status: s.status === 'locked' ? 'active' : 'locked' }), s.status === 'locked' ? 'Đã mở khóa.' : 'Đã khóa.') }, s.status === 'locked' ? 'Mở khóa' : 'Khóa') : null,
      h('a', { class: 'btn ghost sm', href: '#', onclick: (e) => { e.preventDefault(); history(s); } }, 'Lịch sử'),
      h('button', { class: 'btn ghost sm', style: { color: 'var(--bad)' }, onclick: async () => { if (await confirmBox('Xóa học sinh?', `${s.full_name} sẽ vào Thùng rác (khôi phục được trong 30 ngày).`, 'Xóa', true)) act(() => del(`/api/users/${s.id}`), 'Đã chuyển vào Thùng rác.'); } }, 'Xóa')))));
  clear(main, h('div', { class: 'row between' }, h('h1', null, `Lớp ${c.name}`), h('div', { class: 'row' },
    h('button', { class: 'btn', onclick: addForm }, '➕ Thêm học sinh'), h('button', { class: 'btn sec', onclick: importForm }, '📥 Nhập từ Excel'))),
  h('p', { class: 'muted' }, `Năm học ${c.year_name} · ${c.students} học sinh${c.pending ? ` · ${c.pending} chờ duyệt` : ''}`),
  settings,
  students.length ? table(['Mã đăng nhập', 'Họ và tên', 'Ngày sinh', 'Giới tính', 'Trạng thái', 'Đăng nhập gần nhất', ''], rows)
    : h('div', { class: 'card' }, empty('Lớp chưa có học sinh', 'Gửi mã lớp cho học sinh để các em tự đăng ký, hoặc nhập danh sách từ Excel.')));
}
function editStudent(s) {
  const n = h('input', { type: 'text', value: s.full_name }); const d = h('input', { type: 'text', value: fmtDate(s.dob) });
  const g = select([['Nam', 'Nam'], ['Nữ', 'Nữ']], s.gender === 'nu' ? 'Nữ' : 'Nam');
  modal('Sửa thông tin học sinh', h('div', null, field('Họ và tên', n), field('Ngày sinh', d), field('Giới tính', g)),
    [{ label: 'Hủy', cls: 'sec', value: null }, { label: 'Lưu', onClick: () => put(`/api/students/${s.id}`, { fullName: n.value, dob: d.value, gender: g.value }) }]).then((r) => { if (r !== null) render(); });
}
async function history(s) {
  const d = await get(`/api/students/${s.id}/history`);
  alertBox(`Lịch sử làm bài – ${d.student.fullName}`, d.attempts.length ? table(['Bài', 'Môn', 'Giờ nộp', 'Điểm'], d.attempts.map((a) =>
    h('tr', null, h('td', null, h('a', { href: `#/bai-lam/${a.exam_id}/${a.id}` }, a.title)), h('td', null, a.subject), h('td', null, fmtTime(a.submitted_at)), h('td', null, fmtNum(a.score10), a.n_pending ? ' (chờ chấm)' : ''))))
    : empty('Chưa có bài nộp nào'));
}
function printList(cls, list) {
  const w = window.open('', '_blank');
  if (!w) return toast('Trình duyệt chặn cửa sổ in. Hãy cho phép cửa sổ bật lên.', 'bad');
  const esc = (x) => String(x).replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]));
  w.document.write(`<html><head><meta charset="utf-8"><title>Tài khoản lớp ${esc(cls)}</title><style>body{font-family:Arial;font-size:14px}.t{display:inline-block;width:46%;border:1px dashed #999;margin:6px;padding:10px;vertical-align:top}</style></head><body>
    ${list.map((s) => `<div class="t"><b>${esc(s.full_name)}</b> – Lớp ${esc(cls)}<br>Địa chỉ: ${esc(location.origin)}<br>Tài khoản: <b>${esc(s.username)}</b><br>Mật khẩu tạm: <b>${esc(s.tempPassword)}</b><br><small>Đổi mật khẩu ở lần đăng nhập đầu.</small></div>`).join('')}
    <script>window.print()<\/script></body></html>`);
  w.document.close();
}

// ======================= NGÂN HÀNG CÂU HỎI =======================
export async function questions({ main, query }) {
  const f = { subject: query.get('subject') || '', grade: query.get('grade') || '', level: query.get('level') || '', type: query.get('type') || '', search: query.get('search') || '', mine: query.get('mine') || '', page: Number(query.get('page') || 1) };
  const { subjects } = await get('/api/settings/subjects');
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const d = await get(`/api/questions?${qs}&active=all`);
  const apply = (patch) => { const nf = { ...f, ...patch, page: patch.page || 1 }; location.hash = `/cau-hoi?${new URLSearchParams(Object.entries(nf).filter(([, v]) => v))}`; };
  const search = h('input', { type: 'search', placeholder: 'Tìm nội dung…', value: f.search, onkeydown: (e) => { if (e.key === 'Enter') apply({ search: e.target.value }); } });
  const filters = h('div', { class: 'card' }, h('div', { class: 'grid g4' },
    select([['', 'Tất cả môn'], ...subjects.map((s) => [s, s])], f.subject, { 'aria-label': 'Môn', onchange: (e) => apply({ subject: e.target.value }) }),
    select([['', 'Tất cả khối'], ['6', 'Khối 6'], ['7', 'Khối 7'], ['8', 'Khối 8'], ['9', 'Khối 9']], f.grade, { 'aria-label': 'Khối', onchange: (e) => apply({ grade: e.target.value }) }),
    select([['', 'Mọi mức độ'], ...Object.entries(LEVEL_LABEL)], f.level, { 'aria-label': 'Mức độ', onchange: (e) => apply({ level: e.target.value }) }),
    select([['', 'Mọi dạng câu'], ...Object.entries(TYPE_LABEL)], f.type, { 'aria-label': 'Dạng', onchange: (e) => apply({ type: e.target.value }) }),
    search, select([['', 'Câu của tôi và câu được chia sẻ'], ['1', 'Chỉ câu của tôi']], f.mine, { onchange: (e) => apply({ mine: e.target.value }) })));
  const rows = d.questions.map((q) => h('tr', { style: q.is_active ? null : { opacity: 0.55 } },
    h('td', null, h('span', { class: 'tag' }, TYPE_LABEL[q.type]), h('br'), h('span', { class: 'tag gray', style: { marginTop: '4px' } }, LEVEL_LABEL[q.level])),
    h('td', null, h('a', { href: `#/cau-hoi/${q.id}` }, q.content.length > 140 ? q.content.slice(0, 140) + '…' : q.content), q.is_active ? null : h('div', null, h('span', { class: 'tag warn' }, 'Ngừng sử dụng')),
      h('div', { class: 'muted small' }, `${q.subject} · Khối ${q.grade}${q.topic ? ' · ' + q.topic : ''}${q.owner_id !== app.user.id ? ' · ' + q.owner_name : ''}${q.shared ? ' · chia sẻ trong tổ' : ''}`)),
    h('td', { class: 'nowrap' }, fmtNum(q.points)),
    h('td', null, h('a', { class: 'btn ghost sm', href: `#/cau-hoi/${q.id}` }, 'Sửa'))));
  const pages = Math.ceil(d.total / 50);
  clear(main, h('div', { class: 'row between' }, h('h1', null, 'Ngân hàng câu hỏi'), h('div', { class: 'row' },
    h('a', { class: 'btn', href: '#/cau-hoi/moi' }, '➕ Thêm câu hỏi'), h('a', { class: 'btn sec', href: '#/cau-hoi/nhap-excel' }, '📥 Nhập từ Excel'))),
  filters,
  d.questions.length ? [h('p', { class: 'muted' }, `${d.total} câu hỏi`), table(['Dạng', 'Nội dung', 'Điểm', ''], rows),
    pages > 1 ? h('div', { class: 'row', style: { marginTop: '12px', justifyContent: 'center' } }, Array.from({ length: pages }, (_, i) => h('button', { class: `btn ${i + 1 === f.page ? '' : 'sec'} sm`, onclick: () => apply({ ...f, page: i + 1 }) }, String(i + 1)))) : null]
    : h('div', { class: 'card' }, empty('Chưa có câu hỏi nào', 'Thêm câu hỏi thủ công hoặc nhập từ file Excel.', h('a', { class: 'btn', href: '#/cau-hoi/moi' }, '➕ Thêm câu hỏi'))));
}

export async function questionEditor({ main, params }) {
  const isNew = params.id === 'moi';
  const { subjects } = await get('/api/settings/subjects');
  let q = { subject: subjects[0] || '', grade: 6, topic: '', level: 'NB', type: 'mcq', content: '', options: [{ text: '' }, { text: '' }, { text: '' }, { text: '' }], answer: {}, points: 1, explanation: '', shared: false };
  let used = 0; let canEdit = true;
  if (!isNew) { const d = await get(`/api/questions/${params.id}`); q = d.question; used = d.used; canEdit = d.canEdit; }
  const s = { ...q, options: (q.options || []).map((o) => ({ ...o })) };
  while (s.options.length < 4) s.options.push({ text: '' });
  let mcqIdx = q.type === 'mcq' && q.answer.optionId ? q.options.findIndex((o) => o.id === q.answer.optionId) : -1;
  let tfVals = q.type === 'tf' ? q.options.map((o) => (q.answer.map || {})[o.id]) : [undefined, undefined, undefined, undefined];

  const subj = h('input', { type: 'text', value: s.subject, list: 'subj-list' });
  const grade = select([6, 7, 8, 9].map((g) => [g, `Khối ${g}`]), s.grade);
  const topic = h('input', { type: 'text', value: s.topic, placeholder: 'Ví dụ: Bài 3 – Thời nguyên thủy' });
  const level = select(Object.entries(LEVEL_LABEL), s.level);
  const points = h('input', { type: 'number', step: '0.05', min: '0.05', value: s.points });
  const content = h('textarea', { rows: 4, value: s.content, placeholder: 'Nội dung câu hỏi…' });
  const expl = h('textarea', { rows: 3, value: s.explanation || '', placeholder: 'Lời giải / giải thích (hiện cho học sinh nếu bài cho xem đáp án)' });
  const shared = h('input', { type: 'checkbox', checked: !!s.shared });
  const mediaUrl = h('input', { type: 'text', value: s.media_url || '', placeholder: 'https://… (link YouTube, Google Drive, ảnh…)' });
  let mediaFileId = s.media_file_id || null;
  const mediaBox = h('div');
  const drawMedia = () => clear(mediaBox, mediaFileId ? h('div', { class: 'row' }, h('a', { href: `/api/files/${mediaFileId}`, target: '_blank' }, '📎 Xem tệp đã tải'), h('button', { class: 'btn ghost sm', onclick: () => { mediaFileId = null; drawMedia(); } }, '✕ Xóa tệp')) : null);
  drawMedia();
  const mediaIn = h('input', { type: 'file', accept: 'image/*,audio/*,video/*', onchange: async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { const r = await upload('/api/files', f, { kind: 'media' }); mediaFileId = r.file.id; drawMedia(); toast('Đã tải tệp lên.', 'ok'); } catch (err) { errToast(err); }
    e.target.value = '';
  } });
  let type = s.type;
  const typeSeg = h('div', { class: 'seg' }, Object.entries(TYPE_LABEL).map(([k, t]) => h('button', { type: 'button', class: k === type ? 'on' : '', disabled: !isNew && k !== type,
    onclick: () => { type = k; typeSeg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.textContent === t)); drawAnswer(); } }, t)));
  const ansBox = h('div');
  const optInputs = s.options.map((o) => h('textarea', { rows: 1, value: o.text || '', style: { minHeight: '50px' } }));
  const acc = h('input', { type: 'text', value: type === 'short' ? (s.answer.accepted || []).join(' | ') : '', placeholder: 'Ví dụ: 0,75 | 3/4' });
  const tol = h('input', { type: 'number', step: 'any', min: 0, value: type === 'short' ? (s.answer.tolerance || '') : '', placeholder: '0' });
  const dia = h('input', { type: 'checkbox', checked: type === 'short' ? s.answer.diacritics !== false : true });
  const guide = h('textarea', { rows: 4, value: type === 'essay' ? s.answer.guide || '' : '', placeholder: 'Hướng dẫn chấm, thang điểm từng ý…' });
  function drawAnswer() {
    if (type === 'mcq') {
      clear(ansBox, h('h3', null, 'Các phương án — bấm ✓ để chọn đáp án đúng'), optInputs.map((inp, i) => h('div', { class: 'row', style: { flexWrap: 'nowrap', marginBottom: '8px' } },
        h('span', { class: 'q-no' }, 'ABCD'[i]), inp,
        h('button', { type: 'button', class: `btn ${mcqIdx === i ? 'ok' : 'sec'} sm`, 'aria-label': `Đáp án đúng ${'ABCD'[i]}`, onclick: () => { mcqIdx = i; drawAnswer(); } }, mcqIdx === i ? '✓ Đúng' : '✓'))));
    } else if (type === 'tf') {
      clear(ansBox, h('h3', null, 'Bốn ý a, b, c, d — chọn Đúng/Sai cho từng ý'), optInputs.map((inp, i) => h('div', { class: 'row', style: { flexWrap: 'nowrap', marginBottom: '8px' } },
        h('span', { class: 'q-no' }, 'abcd'[i]), inp,
        h('div', { class: 'tf-btns' }, [[true, 'Đ', 't'], [false, 'S', 'f']].map(([v, t, c]) => h('button', { type: 'button', class: `${c} ${tfVals[i] === v ? 'on' : ''}`, style: { minWidth: '52px' }, onclick: () => { tfVals[i] = v; drawAnswer(); } }, t))))),
      h('p', { class: 'muted small' }, 'Cách chấm (chọn khi tạo bài): đúng 1/2/3/4 ý được 10%/25%/50%/100% điểm câu, hoặc chia đều mỗi ý 25%.'));
    } else if (type === 'short') {
      clear(ansBox, field('Đáp án chấp nhận (nhiều đáp án cách nhau bằng dấu | )', acc), field('Sai số cho phép (chỉ với đáp án là số)', tol, 'Để trống = phải đúng tuyệt đối. 0,5 và 0.5 luôn được coi là như nhau.'),
        h('label', { class: 'check' }, dia, h('span', null, 'Phân biệt dấu tiếng Việt (bỏ chọn để "ha noi" = "Hà Nội")')));
    } else clear(ansBox, field('Hướng dẫn chấm (chỉ giáo viên thấy)', guide), h('p', { class: 'muted small' }, 'Học sinh gõ bài và/hoặc chụp ảnh bài làm tải lên. Giáo viên chấm tay theo bước 0,25.'));
  }
  drawAnswer();
  const msg = h('div', { class: 'err', role: 'alert' });
  const save = async () => {
    msg.textContent = '';
    const body = { subject: subj.value, grade: grade.value, topic: topic.value, level: level.value, type, content: content.value, points: points.value, explanation: expl.value,
      mediaUrl: mediaUrl.value, mediaFileId, shared: shared.checked, options: optInputs.map((i) => i.value) };
    if (type === 'mcq') body.answer = { index: mcqIdx };
    else if (type === 'tf') body.answer = { values: tfVals };
    else if (type === 'short') body.answer = { accepted: acc.value.split('|'), tolerance: tol.value, diacritics: dia.checked };
    else body.answer = { guide: guide.value };
    if (type !== 'mcq' && type !== 'tf') body.options = [];
    try {
      const r = isNew ? await post('/api/questions', body) : await put(`/api/questions/${q.id}`, body);
      if (!isNew && r.answerChanged && r.used) await alertBox('Đã sửa đáp án', `Câu này đã có ${r.used} lượt học sinh làm. Điểm cũ KHÔNG tự đổi — hãy vào từng bài có câu này và bấm "Chấm lại theo đáp án hiện tại" ở tab Kết quả.`);
      toast('Đã lưu câu hỏi.', 'ok');
      if (isNew && (await confirmBox('Đã lưu', 'Thêm câu hỏi khác cùng môn và khối?', 'Thêm câu nữa'))) { content.value = ''; optInputs.forEach((i) => { i.value = ''; }); mcqIdx = -1; tfVals = [undefined, undefined, undefined, undefined]; acc.value = ''; expl.value = ''; mediaFileId = null; mediaUrl.value = ''; drawMedia(); drawAnswer(); content.focus(); return; }
      go('/cau-hoi');
    } catch (e) { msg.textContent = e.message; window.scrollTo(0, document.body.scrollHeight); }
  };
  clear(main, h('div', { class: 'mid' },
    h('h1', null, isNew ? 'Thêm câu hỏi' : 'Sửa câu hỏi'),
    used ? h('div', { class: 'card soft' }, `Câu này đã có ${used} lượt học sinh làm. Sửa sẽ tạo phiên bản mới; bài đã làm vẫn giữ nguyên nội dung cũ.`) : null,
    !canEdit ? h('div', { class: 'card soft' }, 'Đây là câu của giáo viên khác được chia sẻ — bạn chỉ xem, không sửa được.') : null,
    h('div', { class: 'card' }, h('datalist', { id: 'subj-list' }, subjects.map((x) => h('option', { value: x }))),
      h('div', { class: 'grid g3' }, field('Môn học', subj), field('Khối', grade), field('Mức độ', level)),
      h('div', { class: 'grid g2' }, field('Chủ đề / bài', topic), field('Điểm mặc định', points)),
      h('div', { class: 'f' }, h('span', { style: { fontWeight: 600, display: 'block', marginBottom: '6px' } }, 'Dạng câu hỏi'), typeSeg),
      field('Nội dung câu hỏi', content)),
    h('div', { class: 'card' }, ansBox),
    h('div', { class: 'card' }, h('h3', { style: { marginTop: 0 } }, 'Hình ảnh / âm thanh / video (không bắt buộc)'),
      h('div', { class: 'row' }, h('label', { class: 'btn sec sm' }, mediaIn, '⬆ Tải tệp lên'), mediaBox),
      h('p', { class: 'muted small' }, 'Ảnh ≤ 5 MB (tự nén), âm thanh ≤ 10 MB. Video nên dán link YouTube/Drive bên dưới. Chỉ dùng hình ảnh không vi phạm bản quyền.'),
      field('Hoặc dán link', mediaUrl), field('Lời giải / giải thích', expl),
      h('label', { class: 'check' }, shared, h('span', null, 'Chia sẻ câu này cho giáo viên khác dùng (không ai khác sửa được)'))),
    msg,
    h('div', { class: 'row' }, canEdit ? h('button', { class: 'btn big', onclick: save }, '💾 Lưu câu hỏi') : null, h('a', { class: 'btn sec', href: '#/cau-hoi' }, 'Quay lại'),
      !isNew && canEdit ? h('button', { class: 'btn ghost', style: { color: 'var(--bad)', marginLeft: 'auto' }, onclick: async () => {
        if (!(await confirmBox('Xóa câu hỏi?', 'Câu chưa ai làm sẽ vào Thùng rác; câu đã có học sinh làm sẽ chuyển sang "Ngừng sử dụng".', 'Xóa', true))) return;
        try { const r = await del(`/api/questions/${q.id}`); toast(r.message || 'Đã chuyển vào Thùng rác.', 'ok'); go('/cau-hoi'); } catch (e) { errToast(e); }
      } }, 'Xóa câu hỏi') : null)));
}

export async function importQuestions({ main }) {
  const f = h('input', { type: 'file', accept: '.xlsx' });
  const out = h('div'); const skipErr = h('input', { type: 'checkbox' }); const skipDup = h('input', { type: 'checkbox', checked: true });
  const doImport = async () => {
    const file = f.files[0]; if (!file) return toast('Chưa chọn tệp.', 'bad');
    try { const r = await upload('/api/questions/import', file, { skipErrors: String(skipErr.checked), skipDuplicates: String(skipDup.checked) }); await alertBox('Nhập xong', `Đã nhập ${r.imported} câu, bỏ qua ${r.skipped} dòng.`); go('/cau-hoi'); }
    catch (e) { errToast(e); }
  };
  const preview = async () => {
    const file = f.files[0]; if (!file) return toast('Chưa chọn tệp.', 'bad');
    clear(out, spinner());
    try {
      const r = await upload('/api/questions/import?preview=1', file);
      const nErr = r.rows.filter((x) => x.errors.length).length;
      clear(out, h('div', { class: 'card soft' }, h('b', null, `${r.total} dòng: ${r.valid} hợp lệ, ${nErr} lỗi.`), nErr ? ' Sửa tệp rồi xem trước lại, hoặc chọn "Bỏ qua các dòng lỗi".' : ''),
        table(['Dòng', 'Dạng', 'Mức', 'Môn', 'Khối', 'Nội dung', 'Kiểm tra'], r.rows.map((x) => h('tr', { class: x.errors.length ? 'err-row' : x.warnings.length ? 'warn-row' : '' },
          h('td', null, x.row), h('td', null, TYPE_LABEL[x.preview.type] || x.preview.type), h('td', null, x.preview.level), h('td', null, x.preview.subject), h('td', null, x.preview.grade), h('td', null, x.preview.content),
          h('td', null, x.errors.length ? h('span', { class: 'err' }, x.errors.join('; ')) : x.warnings.length ? h('span', { class: 'tag warn' }, x.warnings.join('; ')) : h('span', { class: 'tag ok' }, 'Hợp lệ'))))),
        h('div', { class: 'card', style: { marginTop: '14px' } }, h('label', { class: 'check' }, skipErr, h('span', null, 'Bỏ qua các dòng lỗi')), h('label', { class: 'check' }, skipDup, h('span', null, 'Bỏ qua câu trùng với câu đã có')),
          h('button', { class: 'btn big', disabled: !r.valid, onclick: doImport }, `Nhập ${r.valid} câu hợp lệ`)));
    } catch (e) { clear(out); errToast(e); }
  };
  clear(main, h('div', { class: 'mid' }, h('h1', null, 'Nhập câu hỏi từ Excel'),
    h('div', { class: 'card' }, h('ol', { style: { paddingLeft: '20px', margin: 0 } },
      h('li', null, h('button', { class: 'btn sec sm', onclick: () => download('/api/questions/template.xlsx', 'mau-nhap-cau-hoi.xlsx') }, '⬇ Tải file mẫu'), ' — có sheet Hướng dẫn và sheet Ví dụ.'),
      h('li', null, 'Nhập câu hỏi vào sheet ', h('b', null, 'Cau_hoi'), ' (sheet Vi_du không được nhập).'),
      h('li', null, 'Chọn tệp, bấm "Xem trước" để kiểm tra lỗi từng dòng, rồi bấm Nhập.')),
    h('div', { class: 'row', style: { marginTop: '14px' } }, f, h('button', { class: 'btn', onclick: preview }, 'Xem trước'))), out));
}

// ======================= BÁO LỖI CÂU HỎI =======================
export async function reports({ main }) {
  const { reports: list } = await get('/api/question-reports');
  clear(main, h('h1', null, 'Học sinh báo lỗi câu hỏi'),
    list.length ? table(['Thời gian', 'Bài', 'Câu hỏi', 'Học sinh', 'Nội dung', ''], list.map((r) => h('tr', { style: r.status === 'closed' ? { opacity: 0.55 } : null },
      h('td', { class: 'small' }, fmtTime(r.created_at)), h('td', null, h('a', { href: `#/bai-thi/${r.exam_id}/ket-qua` }, r.title)),
      h('td', null, h('a', { href: `#/cau-hoi/${r.question_id}` }, r.content || '(câu đã xóa)')), h('td', null, `${r.full_name || ''} ${r.class_name ? '– ' + r.class_name : ''}`),
      h('td', null, r.message), h('td', null, r.status === 'open' ? h('button', { class: 'btn sec sm', onclick: async () => { await post(`/api/question-reports/${r.id}/close`); render(); } }, 'Đã xử lý') : h('span', { class: 'tag gray' }, 'Đã xử lý')))))
      : h('div', { class: 'card' }, empty('Chưa có báo lỗi nào', 'Học sinh có thể báo lỗi từng câu sau khi nộp bài.')));
}
