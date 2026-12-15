import { get, post, put, del, upload, download } from '../api.js';
import { h, clear, toast, errToast, modal, confirmBox, alertBox, field, select, empty, table, fmtTime, fmtBytes, fmtNum, spinner } from '../ui.js';
import { app, go, render, refreshInfo } from '../main.js';

// ======================= THIẾT LẬP BAN ĐẦU (C01) =======================
export async function setup({ main }) {
  const s = await get('/api/admin/settings');
  const { years } = await get('/api/years');
  const school = h('input', { type: 'text', value: s.schoolName }); const appName = h('input', { type: 'text', value: s.appName });
  let logo = s.logoFileId;
  const logoBox = h('div', { class: 'row' });
  const drawLogo = () => clear(logoBox, h('img', { src: logo ? `/api/files/${logo}` : '/img/logo.svg', alt: 'Logo', style: { width: '72px', height: '72px', borderRadius: '14px', background: '#fff', objectFit: 'contain' } }),
    h('label', { class: 'btn sec sm' }, h('input', { type: 'file', accept: 'image/*', class: 'sr', onchange: async (e) => { const f = e.target.files[0]; if (!f) return; try { logo = (await upload('/api/files', f, { kind: 'logo' })).file.id; drawLogo(); } catch (err) { errToast(err); } } }), '⬆ Tải logo trường'),
    logo ? h('button', { class: 'btn ghost sm', onclick: () => { logo = null; drawLogo(); } }, '✕ Dùng logo mặc định') : null);
  drawLogo();
  const y = new Date().getMonth() >= 6 ? new Date().getFullYear() : new Date().getFullYear() - 1;
  const year = h('input', { type: 'text', value: `${y}-${y + 1}` });
  const quick = h('input', { type: 'checkbox', checked: true });
  clear(main, h('div', { class: 'mid' }, h('h1', null, '👋 Thiết lập ban đầu'),
    h('p', null, 'Hệ thống đang hoàn toàn trống (chỉ có tài khoản quản trị). Điền vài thông tin dưới đây để bắt đầu. Có thể sửa lại sau ở mục Cài đặt.'),
    h('div', { class: 'card' }, h('h2', { style: { marginTop: 0 } }, '1. Thông tin trường'), field('Tên trường', school), field('Tên ứng dụng', appName), field('Logo (hiện trên cùng mọi trang)', logoBox)),
    years.length ? null : h('div', { class: 'card' }, h('h2', { style: { marginTop: 0 } }, '2. Năm học'), field('Năm học hiện hành', year),
      h('label', { class: 'check' }, quick, h('span', null, 'Tạo sẵn 12 lớp 6A, 6B, 6C … 9C với mã lớp dạng TÊN LỚP@123 (ví dụ 6A@123)'))),
    h('div', { class: 'card soft' }, h('b', null, 'Chế độ THỬ NGHIỆM'), h('p', { style: { margin: '6px 0 0' } }, 'Hệ thống bắt đầu ở chế độ thử nghiệm: thầy cô thoải mái tạo thử học sinh, bài, điểm. Khi dùng thật, vào Cài đặt → "Chuyển sang Vận hành" để xóa sạch dữ liệu thử.')),
    h('button', { class: 'btn big', onclick: async (ev) => {
      ev.target.disabled = true;
      try {
        await put('/api/admin/settings', { schoolName: school.value, appName: appName.value, subjects: s.subjects, logoFileId: logo, setupDone: true });
        if (!years.length) { const r = await post('/api/years', { name: year.value.trim() }); if (quick.checked) await post('/api/classes/quick', { yearId: r.year.id }); }
        await refreshInfo(); toast('Đã thiết lập xong!', 'ok'); go('/');
      } catch (err) { errToast(err); ev.target.disabled = false; }
    } }, 'Hoàn tất thiết lập')));
}

// ======================= GIÁO VIÊN & QUẢN TRỊ =======================
export async function staff({ main }) {
  const { staff: list } = await get('/api/staff');
  const add = async () => {
    const name = h('input', { type: 'text', placeholder: 'Ví dụ: Phạm Đức Minh' });
    const user = h('input', { type: 'text', placeholder: 'minh.pd', autocapitalize: 'none' });
    const role = select([['teacher', 'Giáo viên'], ['admin', 'Quản trị']], 'teacher');
    name.addEventListener('blur', async () => { if (!user.value && name.value) user.value = (await get(`/api/staff/suggest-username?name=${encodeURIComponent(name.value)}`)).username; });
    const r = await modal('Thêm tài khoản', h('div', null, field('Họ và tên', name), field('Tên đăng nhập (không dấu)', user, 'Chữ không dấu, số, dấu chấm. Gợi ý tự điền sau khi nhập họ tên.'), field('Vai trò', role),
      h('p', { class: 'muted small' }, 'Mật khẩu khởi tạo: Thientan@2026 (hoặc theo cấu hình máy chủ). Người dùng phải đổi ở lần đăng nhập đầu.')),
    [{ label: 'Hủy', cls: 'sec', value: null }, { label: 'Tạo tài khoản', onClick: () => post('/api/staff', { fullName: name.value, username: user.value, role: role.value }) }]);
    if (r) { await alertBox('Đã tạo tài khoản', h('div', { class: 'receipt' }, h('p', null, 'Tên đăng nhập: ', h('code', null, r.user.username)), h('p', null, 'Mật khẩu khởi tạo: ', h('code', null, r.initialPassword)))); render(); }
  };
  const act = async (fn, m) => { try { const r = await fn(); if (m) toast(m, 'ok'); render(); return r; } catch (e) { errToast(e); return null; } };
  clear(main, h('div', { class: 'row between' }, h('h1', null, 'Giáo viên & quản trị'), h('button', { class: 'btn', onclick: add }, '➕ Thêm tài khoản')),
    h('p', { class: 'muted' }, 'Phân công lớp cho giáo viên ở mục Năm học & lớp.'),
    table(['Họ tên', 'Tên đăng nhập', 'Vai trò', 'Lớp phụ trách', 'Trạng thái', ''], list.map((u) => h('tr', null,
      h('td', null, h('b', null, u.full_name)), h('td', null, u.username), h('td', null, u.role === 'admin' ? h('span', { class: 'tag' }, 'Quản trị') : 'Giáo viên'),
      h('td', null, u.classes.join(', ') || '—'),
      h('td', null, u.status === 'locked' ? h('span', { class: 'tag bad' }, 'Đã khóa') : u.must_change_password ? h('span', { class: 'tag warn' }, 'Chưa đổi MK lần đầu') : h('span', { class: 'tag ok' }, 'Hoạt động')),
      h('td', null, u.id === app.user.id ? h('span', { class: 'muted small' }, '(bạn)') : h('div', { class: 'row', style: { gap: '4px', flexWrap: 'nowrap' } },
        h('button', { class: 'btn sec sm', onclick: async () => { if (await confirmBox('Đặt lại mật khẩu?', `${u.full_name} sẽ nhận mật khẩu khởi tạo và phải đổi khi đăng nhập.`)) { const r = await act(() => post(`/api/users/${u.id}/reset-password`)); if (r) alertBox('Đã đặt lại', `Mật khẩu mới của ${r.username}: ${r.tempPassword}`); } } }, 'Đặt lại MK'),
        h('button', { class: 'btn ghost sm', onclick: () => act(() => post(`/api/users/${u.id}/status`, { status: u.status === 'locked' ? 'active' : 'locked' }), 'Đã cập nhật.') }, u.status === 'locked' ? 'Mở khóa' : 'Khóa'),
        h('button', { class: 'btn ghost sm', style: { color: 'var(--bad)' }, onclick: async () => { if (await confirmBox('Xóa tài khoản?', `${u.full_name} sẽ vào Thùng rác.`, 'Xóa', true)) act(() => del(`/api/users/${u.id}`), 'Đã xóa.'); } }, 'Xóa')))))));
}

// ======================= NĂM HỌC & LỚP =======================
export async function years({ main, query }) {
  const [{ years: ys }, { staff: st }] = await Promise.all([get('/api/years'), get('/api/staff')]);
  const teachers = st.filter((u) => u.role === 'teacher');
  const yid = query.get('y') || (ys.find((y) => y.is_current) || ys[0] || {}).id;
  const { classes } = yid ? await get(`/api/classes?yearId=${yid}`) : { classes: [] };
  const cur = ys.find((y) => y.id === yid);
  const newYear = async () => {
    const n = h('input', { type: 'text', placeholder: '2027-2028' });
    const r = await modal('Thêm năm học', field('Năm học', n), [{ label: 'Hủy', cls: 'sec', value: null }, { label: 'Thêm', onClick: () => post('/api/years', { name: n.value.trim() }) }]);
    if (r) render();
  };
  const assign = async (c) => {
    const sel = new Set(c.teachers.map((t) => t.id));
    const r = await modal(`Phân công giáo viên – lớp ${c.name}`, teachers.length ? h('div', null, teachers.map((t) => h('label', { class: 'check' },
      h('input', { type: 'checkbox', checked: sel.has(t.id), onchange: (e) => { if (e.target.checked) sel.add(t.id); else sel.delete(t.id); } }), h('span', null, `${t.full_name} (${t.username})`)))) : empty('Chưa có giáo viên', 'Thêm giáo viên ở mục Giáo viên.'),
    [{ label: 'Hủy', cls: 'sec', value: null }, { label: 'Lưu', onClick: () => put(`/api/classes/${c.id}/teachers`, { teacherIds: [...sel] }) }]);
    if (r) { toast('Đã phân công.', 'ok'); render(); }
  };
  const addClass = async () => {
    const n = h('input', { type: 'text', placeholder: '6D' }); const code = h('input', { type: 'text', placeholder: 'Để trống = TÊN LỚP@123' });
    const r = await modal('Thêm lớp', h('div', null, field('Tên lớp', n), field('Mã lớp', code)), [{ label: 'Hủy', cls: 'sec', value: null }, { label: 'Thêm', onClick: () => post('/api/classes', { yearId: yid, name: n.value, joinCode: code.value }) }]);
    if (r) render();
  };
  clear(main, h('div', { class: 'row between' }, h('h1', null, 'Năm học & lớp'), h('button', { class: 'btn sec', onclick: newYear }, '➕ Thêm năm học')),
    ys.length ? h('div', { class: 'row', style: { marginBottom: '14px' } }, ys.map((y) => h('a', { class: `btn ${y.id === yid ? '' : 'sec'} sm`, href: `#/quan-tri/nam-hoc?y=${y.id}` }, y.name, y.is_current ? ' ★' : '', y.archived ? ' (lưu trữ)' : ''))) : null,
    !cur ? h('div', { class: 'card' }, empty('Chưa có năm học nào', 'Thêm năm học đầu tiên.', h('button', { class: 'btn', onclick: newYear }, '➕ Thêm năm học')))
      : [h('div', { class: 'card row between' }, h('div', null, h('b', null, `Năm học ${cur.name}`), cur.is_current ? h('span', { class: 'tag ok', style: { marginLeft: '8px' } }, 'Hiện hành') : null),
        h('div', { class: 'row' }, !cur.is_current ? h('button', { class: 'btn sec sm', onclick: async () => { await post(`/api/years/${cur.id}/current`); render(); } }, 'Đặt làm năm hiện hành') : null,
          !cur.is_current ? h('button', { class: 'btn ghost sm', onclick: async () => { try { await post(`/api/years/${cur.id}/archive`, { archived: !cur.archived }); render(); } catch (e) { errToast(e); } } }, cur.archived ? 'Bỏ lưu trữ' : 'Lưu trữ') : null,
          h('button', { class: 'btn sec sm', onclick: addClass }, '➕ Thêm lớp'),
          h('button', { class: 'btn sm', onclick: async () => { if (await confirmBox('Tạo nhanh lớp?', 'Tạo các lớp 6A–6C, 7A–7C, 8A–8C, 9A–9C (bỏ qua lớp đã có), mã lớp dạng 6A@123.')) { const r = await post('/api/classes/quick', { yearId: cur.id }); toast(`Đã tạo ${r.created.length} lớp.`, 'ok'); render(); } } }, '⚡ Tạo nhanh 12 lớp'))),
      classes.length ? table(['Lớp', 'Học sinh', 'Đăng ký', 'Giáo viên phụ trách', ''], classes.map((c) => h('tr', null,
        h('td', null, h('b', null, c.name)), h('td', null, `${c.students}${c.pending ? ` (+${c.pending} chờ duyệt)` : ''}`),
        h('td', null, c.reg_open ? h('span', { class: 'tag ok' }, 'Mở') : h('span', { class: 'tag gray' }, 'Khóa'), c.has_join_code ? '' : h('span', { class: 'tag warn' }, 'Chưa có mã')),
        h('td', null, c.teachers.map((t) => t.fullName).join(', ') || h('span', { class: 'muted' }, 'Chưa phân công')),
        h('td', null, h('div', { class: 'row', style: { gap: '4px', flexWrap: 'nowrap' } }, h('button', { class: 'btn sec sm', onclick: () => assign(c) }, 'Phân công GV'), h('a', { class: 'btn ghost sm', href: `#/lop/${c.id}` }, 'Học sinh'),
          h('button', { class: 'btn ghost sm', style: { color: 'var(--bad)' }, onclick: async () => { if (await confirmBox('Xóa lớp?', `Lớp ${c.name} sẽ vào Thùng rác.`, 'Xóa', true)) { await del(`/api/classes/${c.id}`); render(); } } }, 'Xóa'))))))
        : h('div', { class: 'card' }, empty('Năm học này chưa có lớp', 'Bấm "Tạo nhanh 12 lớp" hoặc "Thêm lớp".'))]);
}

// ======================= CÀI ĐẶT =======================
export async function settingsPage({ main }) {
  const s = await get('/api/admin/settings');
  const school = h('input', { type: 'text', value: s.schoolName }); const appName = h('input', { type: 'text', value: s.appName });
  const subjects = h('textarea', { rows: 6, value: s.subjects.join('\n') });
  let logo = s.logoFileId;
  const logoBox = h('div', { class: 'row' });
  const drawLogo = () => clear(logoBox, h('img', { src: logo ? `/api/files/${logo}` : '/img/logo.svg', alt: 'Logo', style: { width: '72px', height: '72px', borderRadius: '14px', background: '#fff', objectFit: 'contain' } }),
    h('label', { class: 'btn sec sm' }, h('input', { type: 'file', accept: 'image/*', class: 'sr', onchange: async (e) => { const f = e.target.files[0]; if (!f) return; try { logo = (await upload('/api/files', f, { kind: 'logo' })).file.id; drawLogo(); } catch (err) { errToast(err); } } }), '⬆ Tải logo'),
    logo ? h('button', { class: 'btn ghost sm', onclick: () => { logo = null; drawLogo(); } }, '✕ Xóa logo') : null);
  drawLogo();
  const keepS = h('input', { type: 'checkbox', checked: true }); const keepC = h('input', { type: 'checkbox' });
  const phrase = h('input', { type: 'text', placeholder: 'XOA DU LIEU THU NGHIEM', autocomplete: 'off' });
  clear(main, h('div', { class: 'mid' }, h('h1', null, 'Cài đặt'),
    h('div', { class: 'card' }, h('h2', { style: { marginTop: 0 } }, 'Thông tin trường'), field('Tên trường', school), field('Tên ứng dụng', appName), field('Logo trên cùng', logoBox),
      field('Danh sách môn học (mỗi dòng một môn)', subjects),
      h('button', { class: 'btn', onclick: async () => { try { await put('/api/admin/settings', { schoolName: school.value, appName: appName.value, logoFileId: logo, subjects: subjects.value.split('\n') }); await refreshInfo(); toast('Đã lưu.', 'ok'); render(); } catch (e) { errToast(e); } } }, 'Lưu cài đặt')),
    h('div', { class: 'card' }, h('h2', { style: { marginTop: 0 } }, 'Chế độ hoạt động'),
      s.mode === 'van_hanh' ? h('p', null, h('span', { class: 'tag ok' }, 'VẬN HÀNH'), ' Hệ thống đang dùng chính thức.')
        : [h('p', null, h('span', { class: 'tag warn' }, 'THỬ NGHIỆM'), ' Mọi dữ liệu tạo trong chế độ này được đánh dấu là dữ liệu thử.'),
          h('h3', null, 'Chuyển sang Vận hành và xóa dữ liệu thử nghiệm'),
          h('p', null, 'Học sinh thử, bài làm, điểm, thông báo sẽ bị XÓA. Hệ thống tự sao lưu trước khi xóa (khôi phục được ở mục Sao lưu).'),
          h('label', { class: 'check' }, keepS, h('span', null, 'Giữ năm học, lớp và tài khoản giáo viên (khuyên dùng)')),
          h('label', { class: 'check' }, keepC, h('span', null, 'Giữ câu hỏi và bài đã soạn (chỉ xóa bài làm của học sinh)')),
          field('Gõ đúng câu: XOA DU LIEU THU NGHIEM', phrase),
          h('button', { class: 'btn danger', onclick: async () => {
            if (!(await confirmBox('Chắc chắn?', 'Thao tác này xóa toàn bộ dữ liệu thử nghiệm.', 'Xóa và chuyển sang Vận hành', true))) return;
            try { const r = await post('/api/admin/go-live', { confirm: phrase.value.trim(), keepStructure: keepS.checked, keepContent: keepC.checked });
              await alertBox('Đã chuyển sang Vận hành', h('div', null, h('p', null, 'Đã xóa:'), h('ul', null, Object.entries(r.deleted).map(([k, v]) => h('li', null, `${k.replace(/_/g, ' ')}: ${v}`))), h('p', { class: 'muted small' }, 'Bản sao lưu trước khi xóa được giữ ở mục Sao lưu.')));
              await refreshInfo(); render(); } catch (e) { errToast(e); }
          } }, 'Xóa dữ liệu thử và chuyển sang Vận hành')])));
}

// ======================= SAO LƯU & PHỤC HỒI (B02) =======================
const KIND = { auto: 'Tự động', manual: 'Thủ công', pre_restore: 'Trước khi phục hồi', pre_test_clear: 'Trước khi xóa dữ liệu thử', pre_purge: 'Trước khi xóa vĩnh viễn' };
export async function backups({ main }) {
  const d = await get('/api/admin/backups');
  const restoreDialog = async ({ backupId, file }) => {
    const { exams } = await get('/api/exams');
    const scope = select([['full', 'Toàn bộ hệ thống'], ['exam', 'Chỉ bài làm & kết quả của 1 bài']], 'full');
    const exam = select(exams.map((e) => [e.id, e.title]), '');
    const examRow = field('Bài cần phục hồi', exam); examRow.style.display = 'none';
    scope.addEventListener('change', () => { examRow.style.display = scope.value === 'exam' ? '' : 'none'; });
    const out = h('div'); const phrase = h('input', { type: 'text', placeholder: 'PHUC HOI', autocomplete: 'off' });
    const form = (dryRun) => { const f = new FormData(); if (file) f.append('file', file); else f.append('backupId', backupId); f.append('scope', scope.value); if (scope.value === 'exam') f.append('examId', exam.value); f.append('dryRun', String(dryRun)); if (!dryRun) f.append('confirm', phrase.value.trim()); return f; };
    const r = await modal('Phục hồi dữ liệu', h('div', null, h('p', null, 'Bước 1: bấm "Kiểm tra trước" để xem bản sao lưu có gì (chưa thay đổi dữ liệu). Bước 2: gõ PHUC HOI và bấm "Phục hồi". Hệ thống tự sao lưu dữ liệu hiện tại trước khi ghi đè.'),
      field('Phạm vi', scope), examRow, out, field('Gõ PHUC HOI để xác nhận', phrase)),
    [{ label: 'Đóng', cls: 'sec', value: null },
      { label: 'Kiểm tra trước', cls: 'sec', onClick: async () => {
        const x = await post('/api/admin/restore', form(true));
        clear(out, h('div', { class: 'card soft' }, h('b', null, `Bản sao lưu lúc ${fmtTime(x.meta.createdAt)} (phiên bản ${x.meta.appVersion})`),
          x.scope === 'exam' ? h('p', null, `Bài "${x.exam}": ${x.rows.attempts} lượt làm, ${x.rows.results} kết quả.`)
            : table(['Bảng', 'Trong bản sao lưu', 'Hiện tại'], Object.keys(x.meta.counts).map((k) => h('tr', null, h('td', null, k), h('td', null, String(x.meta.counts[k])), h('td', null, String(x.current[k] ?? '')))))));
        return false;
      } },
      { label: 'Phục hồi', cls: 'danger', onClick: () => post('/api/admin/restore', form(false)) }], { wide: true });
    if (r) { await alertBox('Đã phục hồi', 'Phục hồi thành công. Bản sao lưu dữ liệu trước khi phục hồi đã được lưu.'); location.reload(); }
  };
  const fileIn = h('input', { type: 'file', accept: '.oltbak', class: 'sr', onchange: (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) restoreDialog({ file: f }); } });
  clear(main, h('h1', null, 'Sao lưu & phục hồi'),
    !d.encryption ? h('div', { class: 'card soft' }, '⚠ Máy chủ chưa đặt BACKUP_ENCRYPTION_KEY — bản sao lưu đang KHÔNG mã hóa.') : null,
    d.lastError ? h('div', { class: 'card', style: { background: 'var(--bad-l)' } }, `⚠ Lần sao lưu lỗi gần nhất (${fmtTime(d.lastError.at)}): ${d.lastError.message}`) : null,
    h('div', { class: 'card' }, h('h3', { style: { marginTop: 0 } }, 'Chiến lược 3-2-1 đang áp dụng'), h('ul', { style: { paddingLeft: '20px', margin: 0 } },
      h('li', null, `Bản lưu trong hệ thống: giữ ${d.keep} bản gần nhất (bảo vệ khi xóa nhầm).`),
      h('li', null, d.external ? 'Đẩy bản sao lưu lên kho lưu trữ ngoài (S3) mỗi lần sao lưu ✓' : 'Chưa cấu hình kho ngoài (S3) — hãy dùng sao lưu GitHub Actions và tải bản sao lưu về máy định kỳ.'),
      h('li', null, 'Mỗi tuần: tải 1 bản về ổ cứng của trường và xuất "Toàn bộ dữ liệu (Excel)" — phương án cuối cùng nếu mọi bản kỹ thuật đều hỏng.'))),
    h('div', { class: 'row', style: { marginBottom: '14px' } },
      h('button', { class: 'btn', onclick: async (ev) => { ev.target.disabled = true; try { await post('/api/admin/backups', { note: 'Sao lưu thủ công' }); toast('Đã sao lưu.', 'ok'); render(); } catch (e) { errToast(e); ev.target.disabled = false; } } }, '💾 Sao lưu ngay'),
      h('label', { class: 'btn sec' }, fileIn, '⬆ Phục hồi từ tệp .oltbak'),
      h('button', { class: 'btn sec', onclick: () => download('/api/admin/export-all.xlsx', 'toan-bo-du-lieu.xlsx').catch(errToast) }, '⬇ Toàn bộ dữ liệu (Excel)')),
    d.backups.length ? table(['Thời gian', 'Loại', 'Dung lượng', 'Số dòng', 'Kiểm tra', ''], d.backups.map((b) => h('tr', null,
      h('td', null, fmtTime(b.created_at), h('div', { class: 'muted small' }, b.note || '')), h('td', null, KIND[b.kind] || b.kind, b.encrypted ? ' 🔒' : '', h('div', { class: 'muted small' }, b.locations.join(', '))),
      h('td', null, fmtBytes(b.size_bytes)), h('td', { class: 'small' }, `${b.counts.users} tài khoản · ${b.counts.attempts} bài làm · ${b.counts.questions} câu hỏi`),
      h('td', null, b.verified_at ? h('span', { class: `tag ${b.verify_ok ? 'ok' : 'bad'}`, title: b.verify_note }, b.verify_ok ? '✓ Hợp lệ' : '✗ Lỗi') : h('span', { class: 'muted small' }, 'Chưa kiểm tra')),
      h('td', null, b.stored ? h('div', { class: 'row', style: { gap: '4px', flexWrap: 'nowrap' } },
        h('button', { class: 'btn ghost sm', onclick: () => download(`/api/admin/backups/${b.id}/download`, 'sao-luu.oltbak').catch(errToast) }, 'Tải về'),
        h('button', { class: 'btn ghost sm', onclick: async () => { const r = await post(`/api/admin/backups/${b.id}/verify`); toast(r.ok ? 'Bản sao lưu hợp lệ.' : `Lỗi: ${r.note}`, r.ok ? 'ok' : 'bad'); render(); } }, 'Kiểm tra'),
        h('button', { class: 'btn sec sm', onclick: () => restoreDialog({ backupId: b.id }) }, 'Phục hồi')) : h('span', { class: 'muted small' }, 'Đã quá số bản giữ lại')))))
      : h('div', { class: 'card' }, empty('Chưa có bản sao lưu nào', 'Bấm "Sao lưu ngay" để tạo bản đầu tiên.')));
}

// ======================= TÌNH TRẠNG & BẢO TRÌ (B03, B04) =======================
export async function status({ main }) {
  const s = await get('/api/admin/status');
  const st = (n, l) => h('div', { class: 'stat' }, h('div', { class: 'n' }, n), h('div', { class: 'l' }, l));
  const msg = h('input', { type: 'text', placeholder: 'Hệ thống đang bảo trì, dự kiến xong lúc 21:00. Bài làm của em vẫn được giữ.' });
  clear(main, h('div', { class: 'row between' }, h('h1', null, 'Tình trạng hệ thống'), h('button', { class: 'btn sec sm', onclick: render }, '↻ Làm mới')),
    s.warnings.length ? h('div', { class: 'card', style: { background: 'var(--warn-l)' } }, h('b', null, `⚠ ${s.warnings.length} cảnh báo`), h('ul', { style: { margin: '6px 0 0', paddingLeft: '20px' } }, s.warnings.map((w) => h('li', null, w))))
      : h('div', { class: 'card', style: { background: 'var(--ok-l)' } }, '✓ Không có cảnh báo.'),
    h('div', { class: 'grid g4' }, st(String(s.online), 'người đang trực tuyến (5 phút)'), st(String(s.inProgress), 'bài đang làm dở'), st(`${s.dbMs} ms`, 'phản hồi CSDL'),
      st(fmtBytes(s.dbBytes), 'dung lượng CSDL'), st(`${s.fileCount} tệp`, `tệp đính kèm (${fmtBytes(s.fileBytes)})`), st(String(s.errorsLastHour), 'lỗi máy chủ trong 1 giờ'),
      st(s.lastBackup ? fmtTime(s.lastBackup.created_at) : 'Chưa có', 'sao lưu gần nhất'), st(`${Math.floor(s.uptimeSec / 3600)} giờ`, 'máy chủ đã chạy')),
    h('div', { class: 'card', style: { marginTop: '16px' } }, h('p', { class: 'small muted' }, `Phiên bản ${s.version} · CSDL ${s.schema} · Lưu tệp: ${s.storage} · Mã hóa sao lưu: ${s.encryption ? 'có' : 'KHÔNG'} · Email cảnh báo: ${s.alertsEmail ? 'có' : 'chưa cấu hình'}`)),
    h('div', { class: 'card' }, h('h2', { style: { marginTop: 0 } }, '🛠 Chế độ bảo trì'),
      s.maintenance && s.maintenance.on ? [h('p', null, h('span', { class: 'tag bad' }, 'ĐANG BẢO TRÌ'), ` từ ${fmtTime(s.maintenance.started_at)} – ${s.maintenance.message}`),
        h('p', null, 'Khi tắt, thời gian bảo trì được tự động cộng bù cho các bài đang làm dở.'),
        h('button', { class: 'btn ok', onclick: async () => { const r = await post('/api/admin/maintenance', { on: false }); await refreshInfo(); toast(`Đã tắt bảo trì. Cộng bù ${Math.round(r.bonusSeconds / 60)} phút cho bài đang làm.`, 'ok'); render(); } }, 'Tắt bảo trì')]
        : [h('p', null, 'Khi bật: học sinh và giáo viên thấy thông báo bảo trì, không thao tác được; bài làm dở vẫn được giữ trên máy các em; đồng hồ được bù khi tắt.'),
          field('Thông báo hiển thị', msg), h('button', { class: 'btn danger', onclick: async () => { if (await confirmBox('Bật bảo trì?', 'Mọi người trừ quản trị sẽ tạm không dùng được hệ thống.', 'Bật bảo trì', true)) { await post('/api/admin/maintenance', { on: true, message: msg.value }); await refreshInfo(); render(); } } }, 'Bật bảo trì')]));
}

// ======================= NHẬT KÝ (B06) =======================
export async function audit({ main, query }) {
  const user = h('input', { type: 'search', placeholder: 'Người dùng', value: query.get('user') || '' });
  const action = h('input', { type: 'search', placeholder: 'Thao tác (vd: dap_an, phuc_hoi)', value: query.get('action') || '' });
  const page = Number(query.get('page') || 1);
  const p = new URLSearchParams({ page }); if (user.value) p.set('user', user.value); if (action.value) p.set('action', action.value);
  const { entries } = await get(`/api/admin/audit?${p}`);
  const apply = (pg = 1) => { location.hash = `/quan-tri/nhat-ky?${new URLSearchParams({ user: user.value, action: action.value, page: pg })}`; };
  [user, action].forEach((x) => x.addEventListener('keydown', (e) => { if (e.key === 'Enter') apply(); }));
  const show = (x) => (x ? h('details', null, h('summary', { class: 'small', style: { cursor: 'pointer' } }, 'chi tiết'), h('pre', { class: 'code' }, JSON.stringify(x, null, 1))) : null);
  clear(main, h('h1', null, 'Nhật ký kiểm toán'), h('p', { class: 'muted' }, 'Nhật ký chỉ được ghi thêm, không ai sửa hay xóa được.'),
    h('div', { class: 'card grid g3' }, user, action, h('button', { class: 'btn', onclick: () => apply() }, 'Lọc')),
    entries.length ? table(['Thời gian', 'Người dùng', 'Thao tác', 'Đối tượng', 'Trước', 'Sau', 'IP'], entries.map((x) => h('tr', null,
      h('td', { class: 'small nowrap' }, fmtTime(x.at)), h('td', null, x.username || 'hệ thống', h('div', { class: 'muted small' }, x.role || '')), h('td', null, h('code', null, x.action)),
      h('td', { class: 'small' }, x.target_type || '', ' ', (x.target_id || '').slice(0, 8)), h('td', null, show(x.before)), h('td', null, show(x.after)), h('td', { class: 'small' }, x.ip || ''))))
      : h('div', { class: 'card' }, empty('Không có dòng nhật ký phù hợp')),
    h('div', { class: 'row', style: { justifyContent: 'center', marginTop: '12px' } }, page > 1 ? h('button', { class: 'btn sec sm', onclick: () => apply(page - 1) }, '← Mới hơn') : null, entries.length === 100 ? h('button', { class: 'btn sec sm', onclick: () => apply(page + 1) }, 'Cũ hơn →') : null));
}

// ======================= THÙNG RÁC (B05) =======================
const TT = { question: 'Câu hỏi', exam: 'Bài', user: 'Tài khoản', class: 'Lớp', attempt: 'Bài nộp' };
export async function trash({ main }) {
  const { items } = await get('/api/trash');
  clear(main, h('h1', null, 'Thùng rác'), h('p', { class: 'muted' }, 'Dữ liệu đã xóa được giữ 30 ngày và khôi phục được nguyên trạng.'),
    items.length ? table(['Loại', 'Nội dung', 'Xóa lúc', 'Hạn khôi phục', ''], items.map((x) => h('tr', null,
      h('td', null, h('span', { class: 'tag' }, TT[x.type])), h('td', null, x.label), h('td', { class: 'small' }, fmtTime(x.deleted_at)), h('td', { class: 'small' }, fmtTime(x.expiresAt)),
      h('td', null, h('div', { class: 'row', style: { gap: '4px', flexWrap: 'nowrap' } },
        h('button', { class: 'btn sm', onclick: async () => { try { await post('/api/trash/restore', { type: x.type, id: x.id }); toast('Đã khôi phục.', 'ok'); render(); } catch (e) { errToast(e); } } }, 'Khôi phục'),
        app.user.role === 'admin' && (x.type === 'question' || x.type === 'exam') ? h('button', { class: 'btn ghost sm', style: { color: 'var(--bad)' }, onclick: async () => {
          const ph = h('input', { type: 'text', placeholder: 'XOA VINH VIEN' });
          const ok = await modal('Xóa vĩnh viễn?', h('div', null, h('p', null, 'Không khôi phục được nữa (trừ khi phục hồi từ bản sao lưu).'), field('Gõ XOA VINH VIEN', ph)),
            [{ label: 'Hủy', cls: 'sec', value: null }, { label: 'Xóa vĩnh viễn', cls: 'danger', onClick: () => post('/api/trash/purge', { type: x.type, id: x.id, confirm: ph.value.trim() }) }]);
          if (ok) render();
        } }, 'Xóa vĩnh viễn') : null)))))
      : h('div', { class: 'card' }, empty('Thùng rác trống')));
}
