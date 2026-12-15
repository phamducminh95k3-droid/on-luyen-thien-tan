import { get, post, put, del, upload, download } from '../api.js';
import { h, clear, toast, errToast, modal, confirmBox, alertBox, field, select, empty, table, tabs, fmtTime, fmtNum, fmtPct, toLocalInput,
  TYPE_LABEL, LEVEL_LABEL, RANK_COLOR, barChart, hbars, stackBar, copyText, spinner } from '../ui.js';
import { app, go, render } from '../main.js';

const shareLink = (slug) => `${location.origin}/#/bai/${slug}`;

// ======================= DANH SÁCH =======================
export async function list({ main }) {
  const { exams } = await get('/api/exams');
  const now = Date.now();
  const status = (e) => (e.status !== 'published' ? ['Nháp – chưa giao', 'gray'] : now < new Date(e.start_at) ? ['Chưa mở', 'warn'] : now > new Date(e.end_at) ? ['Đã đóng', 'gray'] : ['Đang mở', 'ok']);
  clear(main, h('div', { class: 'row between' }, h('h1', null, 'Bài ôn tập & kiểm tra'), h('button', { class: 'btn', onclick: () => editSettings(null) }, '➕ Tạo bài mới')),
    exams.length ? h('div', { class: 'grid g2' }, exams.map((e) => { const [t, c] = status(e); return h('div', { class: 'card' },
      h('div', { class: 'row' }, h('span', { class: `tag ${c}` }, t), h('span', { class: 'tag' }, e.subject), h('span', { class: 'tag gray' }, e.kind === 'kiem_tra' ? 'Kiểm tra' : 'Ôn tập'),
        e.pending_essays ? h('span', { class: 'tag mark' }, `${e.pending_essays} câu chờ chấm`) : null),
      h('h2', null, h('a', { href: `#/bai-thi/${e.id}`, style: { color: 'inherit', textDecoration: 'none' } }, e.title)),
      h('div', { class: 'muted small' }, `Lớp ${e.classes.join(', ') || '—'} · ${e.questions} câu · ${fmtTime(e.start_at)} → ${fmtTime(e.end_at)}`, app.user.role === 'admin' ? ` · ${e.owner_name}` : ''),
      h('p', null, h('b', null, `${e.submitted}`), ' học sinh đã nộp'),
      h('div', { class: 'row' }, h('a', { class: 'btn sm', href: `#/bai-thi/${e.id}` }, 'Mở'), h('a', { class: 'btn sec sm', href: `#/bai-thi/${e.id}/ket-qua` }, 'Kết quả'))); }))
      : h('div', { class: 'card' }, empty('Chưa có bài nào', 'Tạo bài ôn tập hoặc kiểm tra, chọn câu hỏi rồi giao cho lớp.', h('button', { class: 'btn', onclick: () => editSettings(null) }, '➕ Tạo bài mới'))));
}

// ======================= THIẾT LẬP BÀI (tạo / sửa) =======================
async function editSettings(exam, classesSel) {
  const [{ classes }, { subjects }] = await Promise.all([get('/api/classes'), get('/api/settings/subjects')]);
  if (!classes.length) return alertBox('Chưa có lớp', 'Bạn chưa được phân công lớp nào nên chưa giao bài được. Nhờ quản trị phân công lớp.');
  const e = exam || { title: '', kind: 'on_tap', subject: subjects[0] || '', grade: 6, start_at: new Date(), end_at: new Date(Date.now() + 7 * 86400000), duration_min: 30, max_attempts: 1,
    score_policy: 'highest', shuffle_questions: true, shuffle_options: true, show_result: 'detail', release_mode: 'immediate', tf_scoring: 'cv7991', grace_seconds: 120, rules_text: '', rules_url: '' };
  const sel = new Set(classesSel || []);
  const title = h('input', { type: 'text', value: e.title, placeholder: 'Ví dụ: Ôn tập giữa kì I – Lịch sử 6' });
  const kind = select([['on_tap', 'Ôn tập (luyện ở nhà)'], ['kiem_tra', 'Kiểm tra']], e.kind);
  const subj = h('input', { type: 'text', value: e.subject, list: 'subj-ex' });
  const grade = select([6, 7, 8, 9].map((g) => [g, `Khối ${g}`]), e.grade);
  const start = h('input', { type: 'datetime-local', value: toLocalInput(e.start_at) }); const end = h('input', { type: 'datetime-local', value: toLocalInput(e.end_at) });
  const dur = h('input', { type: 'number', min: 1, value: e.duration_min || '', placeholder: 'Để trống = không giới hạn' });
  const att = h('input', { type: 'number', min: 1, max: 20, value: e.max_attempts });
  const pol = select([['highest', 'Lấy điểm cao nhất'], ['last', 'Lấy lần làm cuối'], ['average', 'Lấy điểm trung bình']], e.score_policy);
  const shQ = h('input', { type: 'checkbox', checked: e.shuffle_questions }); const shO = h('input', { type: 'checkbox', checked: e.shuffle_options });
  const show = select([['score', 'Chỉ hiện điểm'], ['detail', 'Điểm + đúng/sai từng câu'], ['full', 'Điểm + đúng/sai + đáp án đúng và lời giải']], e.show_result);
  const rel = select([['immediate', 'Ngay khi nộp'], ['after_close', 'Sau khi bài đóng']], e.release_mode);
  const tf = select([['cv7991', 'Đúng 1/2/3/4 ý → 10%/25%/50%/100% điểm câu'], ['equal', 'Chia đều: mỗi ý đúng 25%']], e.tf_scoring);
  const grace = h('input', { type: 'number', min: 0, max: 900, value: e.grace_seconds });
  const rulesText = h('textarea', { rows: 3, value: e.rules_text || '', placeholder: 'Thể lệ, lời dặn cho học sinh…' });
  const rulesUrl = h('input', { type: 'text', value: e.rules_url || '', placeholder: 'https://…' });
  let bg = e.background_file_id || null; let rf = e.rules_file_id || null;
  const fileRow = (label, accept, kind0, get0, set0) => {
    const box = h('div', { class: 'row' });
    const draw = () => clear(box, h('label', { class: 'btn sec sm' }, h('input', { type: 'file', accept, class: 'sr', onchange: async (ev) => {
      const f = ev.target.files[0]; if (!f) return;
      try { const r = await upload('/api/files', f, { kind: kind0 }); set0(r.file.id); draw(); toast('Đã tải lên.', 'ok'); } catch (err) { errToast(err); } } }), '⬆ Tải lên'),
    get0() ? [kind0 === 'background' ? h('img', { src: `/api/files/${get0()}`, alt: 'Khung nền', style: { height: '56px', borderRadius: '8px' } }) : h('a', { href: `/api/files/${get0()}`, target: '_blank' }, '📎 Xem tệp'),
      h('button', { type: 'button', class: 'btn ghost sm', onclick: () => { set0(null); draw(); } }, '✕ Xóa')] : h('span', { class: 'muted small' }, 'Chưa có'));
    draw();
    return field(label, box);
  };
  const clsBox = h('div', { class: 'row' }, classes.map((c) => h('label', { class: 'check', style: { minWidth: '90px' } },
    h('input', { type: 'checkbox', checked: sel.has(c.id), onchange: (ev) => { if (ev.target.checked) sel.add(c.id); else sel.delete(c.id); } }), h('span', null, c.name))));
  const body = h('div', null, h('datalist', { id: 'subj-ex' }, subjects.map((x) => h('option', { value: x }))),
    field('Tên bài', title), h('div', { class: 'grid g3' }, field('Loại', kind), field('Môn', subj), field('Khối', grade)),
    field('Giao cho lớp', clsBox),
    h('div', { class: 'grid g2' }, field('Mở bài lúc', start), field('Đóng bài lúc', end)),
    h('div', { class: 'grid g3' }, field('Thời lượng (phút)', dur), field('Số lần được làm', att), field('Khi làm nhiều lần', pol)),
    h('label', { class: 'check' }, shQ, h('span', null, 'Trộn thứ tự câu hỏi')), h('label', { class: 'check' }, shO, h('span', null, 'Trộn thứ tự phương án A, B, C, D')),
    h('div', { class: 'grid g2' }, field('Sau khi nộp, học sinh xem', show), field('Thời điểm công bố kết quả', rel)),
    field('Cách chấm câu Đúng – Sai', tf), field('Thời gian ân hạn khi mất mạng lúc hết giờ (giây)', grace, 'Phần bài làm gửi tới trong khoảng này sau giờ hết hạn vẫn được nhận.'),
    h('h3', null, 'Khung nền & thể lệ'), fileRow('Ảnh khung nền', 'image/*', 'background', () => bg, (v) => { bg = v; }),
    field('Thể lệ (chữ)', rulesText), fileRow('Tệp thể lệ (PDF, ảnh, video)', 'application/pdf,image/*,video/*', 'rules', () => rf, (v) => { rf = v; }), field('Link thể lệ', rulesUrl));
  const r = await modal(exam ? 'Sửa thiết lập bài' : 'Tạo bài mới', body, [{ label: 'Hủy', cls: 'sec', value: null }, { label: exam ? 'Lưu' : 'Tạo bài', onClick: async () => {
    const b = { title: title.value, kind: kind.value, subject: subj.value, grade: grade.value, classIds: [...sel], startAt: new Date(start.value), endAt: new Date(end.value),
      durationMin: dur.value, maxAttempts: att.value, scorePolicy: pol.value, shuffleQuestions: shQ.checked, shuffleOptions: shO.checked, showResult: show.value, releaseMode: rel.value,
      tfScoring: tf.value, graceSeconds: grace.value, rulesText: rulesText.value, rulesUrl: rulesUrl.value, backgroundFileId: bg, rulesFileId: rf };
    return exam ? put(`/api/exams/${exam.id}`, b) : post('/api/exams', b);
  } }], { wide: true });
  if (!r) return;
  toast('Đã lưu.', 'ok');
  if (exam) render(); else go(`/bai-thi/${r.exam.id}/cau-hoi`);
}

// ======================= CHI TIẾT BÀI =======================
const TABS = [['cau-hoi', 'Câu hỏi'], ['chia-se', 'Thiết lập & chia sẻ'], ['ket-qua', 'Kết quả'], ['thong-ke', 'Thống kê'], ['cham', 'Chấm tự luận'], ['gia-han', 'Gia hạn']];
export async function detail({ main, params }) {
  const tab = params.tab || 'cau-hoi';
  const d = await get(`/api/exams/${params.id}`);
  const e = d.exam;
  const head = h('div', null, h('p', null, h('a', { href: '#/bai-thi' }, '← Tất cả bài')),
    h('div', { class: 'row between' }, h('h1', { style: { margin: 0 } }, e.title), e.status === 'published' ? h('span', { class: 'tag ok' }, 'Đã giao cho học sinh') : h('span', { class: 'tag gray' }, 'Nháp – học sinh chưa thấy')),
    h('p', { class: 'muted' }, `${e.subject} · Khối ${e.grade} · Lớp ${d.classes.map((c) => c.name).join(', ')} · ${fmtTime(e.start_at)} → ${fmtTime(e.end_at)}`),
    tabs(TABS, tab, (k) => go(`/bai-thi/${e.id}/${k}`)));
  const body = h('div'); clear(main, head, body); body.append(spinner());
  const fn = { 'cau-hoi': tabQuestions, 'chia-se': tabShare, 'ket-qua': tabResults, 'thong-ke': tabStats, cham: tabEssays, 'gia-han': tabExt }[tab] || tabQuestions;
  await fn(body, d);
}

async function tabQuestions(body, d) {
  const e = d.exam; const locked = d.attempts > 0;
  let items = d.questions.map((q) => ({ questionId: q.id, points: q.exam_points, q }));
  const save = async () => { try { const r = await put(`/api/exams/${e.id}/questions`, { items: items.map((x) => ({ questionId: x.questionId, points: x.points })) }); toast('Đã lưu danh sách câu.', 'ok'); items = r.questions.map((q) => ({ questionId: q.id, points: q.exam_points, q })); draw(); } catch (err) { errToast(err); } };
  const matrix = () => {
    const m = {}; let total = 0;
    for (const it of items) { const k = `${it.q.level}|${it.q.type}`; m[k] = m[k] || { n: 0, p: 0 }; m[k].n++; m[k].p += Number(it.points); total += Number(it.points); }
    const types = Object.keys(TYPE_LABEL);
    return h('div', { class: 'card' }, h('h3', { style: { marginTop: 0 } }, `Ma trận đề hiện tại — ${items.length} câu, tổng ${fmtNum(total)} điểm`),
      table(['Mức độ', ...types.map((t) => TYPE_LABEL[t]), 'Cộng'], ['NB', 'TH', 'VD'].map((lv) => {
        let rn = 0; let rp = 0;
        return h('tr', null, h('td', null, h('b', null, LEVEL_LABEL[lv])), types.map((t) => { const x = m[`${lv}|${t}`]; if (x) { rn += x.n; rp += x.p; } return h('td', null, x ? `${x.n} câu · ${fmtNum(x.p)}đ` : '–'); }),
          h('td', null, h('b', null, `${rn} câu · ${fmtNum(rp)}đ`), total ? ` (${fmtPct(rp / total)})` : ''));
      })));
  };
  const draw = () => clear(body,
    locked ? h('div', { class: 'card soft' }, `🔒 Đã có ${d.attempts} lượt làm bài nên không đổi được danh sách câu (để kết quả không bị lệch). Muốn sửa đề, hãy dùng "Sao chép bài" ở tab Thiết lập.`) : null,
    matrix(),
    !locked ? h('div', { class: 'row', style: { marginBottom: '12px' } }, h('button', { class: 'btn', onclick: () => pick(e, items, (sel) => { items = items.concat(sel); draw(); }) }, '➕ Chọn câu từ ngân hàng'),
      h('button', { class: 'btn sec', onclick: () => matrixDialog(e) }, '🎲 Tạo đề theo ma trận'), h('button', { class: 'btn ok', onclick: save }, '💾 Lưu danh sách câu'),
      h('a', { class: 'btn ghost', href: '#/cau-hoi/moi' }, 'Soạn câu mới')) : null,
    items.length ? table(['#', 'Câu hỏi', 'Dạng / mức', 'Điểm', ''], items.map((it, i) => h('tr', null, h('td', null, String(i + 1)),
      h('td', null, it.q.content.slice(0, 160), it.q.is_active === false ? h('span', { class: 'tag warn' }, ' Ngừng sử dụng') : null),
      h('td', null, h('span', { class: 'tag' }, TYPE_LABEL[it.q.type]), ' ', h('span', { class: 'tag gray' }, it.q.level)),
      h('td', null, locked ? fmtNum(it.points) : h('input', { type: 'number', step: '0.05', min: '0.05', value: it.points, style: { width: '96px', minHeight: '40px' }, onchange: (ev) => { it.points = ev.target.value; } })),
      h('td', { class: 'nowrap' }, locked ? null : [h('button', { class: 'btn ghost sm', disabled: i === 0, 'aria-label': 'Lên', onclick: () => { [items[i - 1], items[i]] = [items[i], items[i - 1]]; draw(); } }, '↑'),
        h('button', { class: 'btn ghost sm', disabled: i === items.length - 1, 'aria-label': 'Xuống', onclick: () => { [items[i + 1], items[i]] = [items[i], items[i + 1]]; draw(); } }, '↓'),
        h('button', { class: 'btn ghost sm', style: { color: 'var(--bad)' }, onclick: () => { items.splice(i, 1); draw(); } }, 'Bỏ')]))))
      : h('div', { class: 'card' }, empty('Bài chưa có câu hỏi', 'Chọn câu từ ngân hàng hoặc tạo đề theo ma trận.')),
    !locked && items.length ? h('p', { class: 'muted small' }, 'Nhớ bấm "Lưu danh sách câu" sau khi thay đổi.') : null);
  draw();
}

async function pick(e, items, done) {
  const have = new Set(items.map((x) => x.questionId));
  const chosen = new Map(); const out = h('div');
  const level = select([['', 'Mọi mức độ'], ...Object.entries(LEVEL_LABEL)], ''); const type = select([['', 'Mọi dạng'], ...Object.entries(TYPE_LABEL)], '');
  const search = h('input', { type: 'search', placeholder: 'Tìm nội dung…' });
  const load = async () => {
    clear(out, spinner());
    const p = new URLSearchParams({ subject: e.subject, grade: e.grade, size: 300 }); if (level.value) p.set('level', level.value); if (type.value) p.set('type', type.value); if (search.value) p.set('search', search.value);
    const r = await get(`/api/questions?${p}`);
    const list = r.questions.filter((q) => !have.has(q.id));
    clear(out, list.length ? table(['', 'Câu hỏi', 'Dạng', 'Mức', 'Điểm'], list.map((q) => h('tr', null,
      h('td', null, h('input', { type: 'checkbox', checked: chosen.has(q.id), style: { width: '22px', height: '22px' }, onchange: (ev) => { if (ev.target.checked) chosen.set(q.id, q); else chosen.delete(q.id); } })),
      h('td', null, q.content.slice(0, 150)), h('td', null, TYPE_LABEL[q.type]), h('td', null, q.level), h('td', null, fmtNum(q.points)))))
      : empty('Không còn câu phù hợp', `Ngân hàng chưa có câu ${e.subject} khối ${e.grade} khớp bộ lọc.`));
  };
  [level, type].forEach((x) => x.addEventListener('change', load)); search.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') load(); });
  load();
  const ok = await modal(`Chọn câu – ${e.subject} khối ${e.grade}`, h('div', null, h('div', { class: 'grid g3' }, level, type, search), h('div', { style: { marginTop: '12px', maxHeight: '55vh', overflow: 'auto' } }, out)),
    [{ label: 'Hủy', cls: 'sec', value: false }, { label: 'Thêm các câu đã chọn', value: true }], { wide: true });
  if (ok && chosen.size) done([...chosen.values()].map((q) => ({ questionId: q.id, points: q.points, q })));
}

async function matrixDialog(e) {
  const rows = []; const types = Object.keys(TYPE_LABEL);
  const grid = table(['Mức độ', ...types.map((t) => TYPE_LABEL[t])], ['NB', 'TH', 'VD'].map((lv) => h('tr', null, h('td', null, h('b', null, LEVEL_LABEL[lv])),
    types.map((t) => { const inp = h('input', { type: 'number', min: 0, max: 100, value: '', placeholder: '0', style: { width: '80px', minHeight: '42px' } }); rows.push({ level: lv, type: t, inp }); return h('td', null, inp); }))));
  const topic = h('input', { type: 'text', placeholder: 'Để trống = mọi chủ đề' });
  const r = await modal('Tạo đề theo ma trận', h('div', null, h('p', null, `Hệ thống bốc ngẫu nhiên câu ${e.subject} khối ${e.grade} đang dùng được, không trùng câu đã có trong đề.`), grid, field('Chỉ lấy câu thuộc chủ đề (không bắt buộc)', topic)),
    [{ label: 'Hủy', cls: 'sec', value: null }, { label: 'Bốc câu', onClick: () => post(`/api/exams/${e.id}/matrix`, { topic: topic.value, rows: rows.map((x) => ({ level: x.level, type: x.type, count: Number(x.inp.value || 0) })) }) }], { wide: true });
  if (!r) return;
  if (r.shortage.length) await alertBox(`Đã thêm ${r.added} câu`, h('div', null, h('p', null, 'Ngân hàng không đủ câu cho:'), h('ul', null, r.shortage.map((s) => h('li', null, s)))));
  else toast(`Đã thêm ${r.added} câu.`, 'ok');
  render();
}

async function tabShare(body, d) {
  const e = d.exam; const link = shareLink(e.slug);
  const qr = h('img', { src: `/api/exams/${e.id}/qr.svg`, alt: 'Mã QR vào bài' });
  clear(body, h('div', { class: 'grid g2' },
    h('div', { class: 'card' }, h('h3', { style: { marginTop: 0 } }, 'Giao bài cho học sinh'),
      e.status === 'published' ? h('p', null, h('span', { class: 'tag ok' }, '✓ Đã giao'), ' Học sinh các lớp được giao thấy bài trong mục "Bài của em".')
        : h('p', null, 'Bài đang ở dạng nháp. Khi giao, học sinh nhận thông báo và thấy bài.'),
      h('button', { class: `btn ${e.status === 'published' ? 'sec' : 'ok'}`, onclick: async () => { try { await post(`/api/exams/${e.id}/publish`, { publish: e.status !== 'published' }); toast('Đã cập nhật.', 'ok'); render(); } catch (err) { errToast(err); } } },
        e.status === 'published' ? 'Ẩn bài khỏi học sinh' : '📢 Giao bài cho học sinh'),
      h('h3', null, 'Link chia sẻ'), h('div', { class: 'link-box' }, h('input', { type: 'text', value: link, readonly: true, onclick: (ev) => ev.target.select() }), h('button', { class: 'btn sm', onclick: () => copyText(link) }, 'Chép link')),
      h('p', { class: 'muted small' }, 'Học sinh mở link → đăng nhập → vào thẳng bài này.'),
      h('div', { class: 'qr center' }, qr, h('div', null, h('a', { class: 'btn sec sm', href: `/api/exams/${e.id}/qr.svg`, download: `qr-${e.slug}.svg` }, '⬇ Tải mã QR')))),
    h('div', { class: 'card' }, h('h3', { style: { marginTop: 0 } }, 'Thiết lập'),
      h('ul', { style: { paddingLeft: '20px' } },
        h('li', null, `Loại: ${e.kind === 'kiem_tra' ? 'Kiểm tra' : 'Ôn tập'}`), h('li', null, `Thời lượng: ${e.duration_min ? e.duration_min + ' phút' : 'không giới hạn'}`),
        h('li', null, `Số lần làm: ${e.max_attempts} (${{ highest: 'lấy điểm cao nhất', last: 'lấy lần cuối', average: 'lấy trung bình' }[e.score_policy]})`),
        h('li', null, `Trộn câu: ${e.shuffle_questions ? 'có' : 'không'} · Trộn phương án: ${e.shuffle_options ? 'có' : 'không'}`),
        h('li', null, `Học sinh xem: ${{ score: 'chỉ điểm', detail: 'điểm + đúng/sai', full: 'điểm + đáp án + lời giải' }[e.show_result]} (${e.release_mode === 'immediate' ? 'ngay khi nộp' : 'sau khi bài đóng'})`),
        h('li', null, `Chấm Đúng–Sai: ${e.tf_scoring === 'cv7991' ? '10%/25%/50%/100%' : 'chia đều 25%/ý'}`)),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => editSettings(e, d.classes.map((c) => c.id)) }, '✏ Sửa thiết lập'),
        h('button', { class: 'btn sec', onclick: () => preview(e) }, '👁 Xem trước như học sinh'),
        h('button', { class: 'btn sec', onclick: async () => { try { const r = await post(`/api/exams/${e.id}/copy`); toast('Đã sao chép bài.', 'ok'); go(`/bai-thi/${r.exam.id}/chia-se`); } catch (err) { errToast(err); } } }, '⧉ Sao chép bài'),
        h('button', { class: 'btn ghost', style: { color: 'var(--bad)' }, onclick: async () => { if (await confirmBox('Xóa bài?', 'Bài sẽ vào Thùng rác (khôi phục được trong 30 ngày). Học sinh sẽ không thấy bài nữa.', 'Xóa', true)) { try { await del(`/api/exams/${e.id}`); go('/bai-thi'); } catch (err) { errToast(err); } } } }, 'Xóa bài')))));
}

async function preview(e) {
  const d = await get(`/api/exams/${e.id}/preview`);
  const key = d.key;
  const show = (q) => {
    const k = key[q.qid];
    if (q.type === 'mcq') return q.options.map((o) => h('div', { class: `opt static ${k.optionId === o.id ? 'right' : ''}` }, h('span', { class: 'lb' }, o.label), h('span', { class: 'tx' }, o.text)));
    if (q.type === 'tf') return q.options.map((o) => h('div', { class: 'tf-row' }, h('div', null, h('b', null, o.label, ' '), o.text), h('span', { class: `tag ${(k.map || {})[o.id] ? 'ok' : 'bad'}` }, (k.map || {})[o.id] ? 'Đúng' : 'Sai')));
    if (q.type === 'short') return h('p', null, 'Đáp án: ', h('b', null, (k.accepted || []).join(' | ')));
    return h('p', { class: 'muted' }, 'Tự luận — học sinh gõ bài hoặc tải ảnh. ', k.guide ? `Hướng dẫn chấm: ${k.guide}` : '');
  };
  modal(`Xem trước: ${d.exam.title}`, h('div', null, h('p', { class: 'muted' }, 'Thứ tự câu/phương án dưới đây là một lần trộn ngẫu nhiên. Đáp án đúng được tô xanh (học sinh không thấy).'),
    d.questions.map((q) => h('div', { class: 'q-card' }, h('div', { class: 'q-head' }, h('span', { class: 'q-no' }, `Câu ${q.no}`), h('span', { class: 'muted small' }, `${fmtNum(q.points)} điểm`)),
      h('div', { class: 'q-content' }, q.content), q.mediaUrl && !q.mediaIsLink ? h('div', { class: 'q-media' }, h('img', { src: q.mediaUrl, alt: '' })) : null, show(q)))), undefined, { wide: true });
}

async function tabResults(body, d) {
  const e = d.exam;
  const r = await get(`/api/exams/${e.id}/results`);
  const s = r.summary;
  const stat = (n, l) => h('div', { class: 'stat' }, h('div', { class: 'n' }, n), h('div', { class: 'l' }, l));
  const actions = h('div', { class: 'row', style: { margin: '12px 0' } },
    h('button', { class: 'btn', onclick: () => download(`/api/exams/${e.id}/export.xlsx`, 'ket-qua.xlsx').catch(errToast) }, '⬇ Xuất Excel'),
    h('a', { class: 'btn sec', href: `#/bao-cao/${e.id}` }, '🖨 Báo cáo in / PDF'),
    s.notSubmitted.length ? h('button', { class: 'btn sec', onclick: async () => { if (await confirmBox('Nhắc học sinh?', `Gửi thông báo nhắc ${s.notSubmitted.length} học sinh chưa nộp.`)) { try { const x = await post(`/api/exams/${e.id}/remind`); toast(`Đã nhắc ${x.reminded} học sinh.`, 'ok'); } catch (err) { errToast(err); } } } }, `🔔 Nhắc ${s.notSubmitted.length} em chưa nộp`) : null,
    r.rows.length ? h('button', { class: 'btn ghost', onclick: () => regrade(e) }, '↻ Chấm lại theo đáp án hiện tại') : null);
  clear(body, h('div', { class: 'grid g4' }, stat(`${s.submitted}/${s.assigned}`, 'học sinh đã nộp'), stat(fmtNum(s.avg), 'điểm trung bình'), stat(fmtNum(s.max), 'cao nhất'), stat(fmtNum(s.min), 'thấp nhất')),
    r.inProgress ? h('p', { class: 'tag warn', style: { marginTop: '10px' } }, `${r.inProgress} học sinh đang làm bài`) : null,
    actions,
    r.rows.length ? table(['Mã HS', 'Họ và tên', 'Lớp', 'Lần', 'Giờ nộp', 'Đúng/Sai/Trống', 'Điểm', 'Mức', ''], r.rows.map((x) => h('tr', null,
      h('td', null, x.username), h('td', null, x.fullName), h('td', null, x.className), h('td', null, String(x.attempts)),
      h('td', { class: 'small' }, fmtTime(x.submittedAt), x.submitMode === 'het_gio' ? h('div', { class: 'tag warn' }, 'Hết giờ') : null),
      h('td', { class: 'nowrap' }, `${x.nCorrect}${x.nPartial ? ` (+${x.nPartial}½)` : ''} / ${x.nWrong} / ${x.nBlank}`, x.nPending ? h('div', { class: 'tag mark' }, `${x.nPending} chờ chấm`) : null),
      h('td', null, h('b', null, fmtNum(x.score10))), h('td', null, h('span', { class: 'tag', style: { background: RANK_COLOR[x.rank], color: '#fff' } }, x.rank)),
      h('td', null, h('a', { class: 'btn ghost sm', href: `#/bai-lam/${e.id}/${x.attemptId}` }, 'Xem bài')))))
      : h('div', { class: 'card' }, empty('Chưa có bài nộp nào', 'Khi học sinh nộp bài, kết quả hiện ở đây. Mọi thống kê đang bằng 0.')),
    s.notSubmitted.length ? h('details', { class: 'card', style: { marginTop: '16px' } }, h('summary', { style: { cursor: 'pointer', fontWeight: 700 } }, `Học sinh chưa nộp (${s.notSubmitted.length})`),
      h('p', null, s.notSubmitted.map((x) => `${x.fullName} (${x.className})`).join(', '))) : null);
}

async function regrade(e) {
  const reason = h('input', { type: 'text', placeholder: 'Ví dụ: Sửa đáp án câu 5 do đề in nhầm' });
  const r = await modal('Chấm lại toàn bộ bài đã nộp', h('div', null, h('p', null, 'Hệ thống chấm lại mọi bài đã nộp theo ĐÁP ÁN HIỆN TẠI trong ngân hàng câu hỏi. Điểm tự luận đã chấm được giữ nguyên. Điểm cũ vẫn được lưu lại thành phiên bản trước; học sinh có điểm thay đổi sẽ nhận thông báo.'),
    field('Lý do chấm lại (bắt buộc)', reason)), [{ label: 'Hủy', cls: 'sec', value: null }, { label: 'Chấm lại', onClick: () => post(`/api/exams/${e.id}/regrade`, { reason: reason.value }) }]);
  if (r) { await alertBox('Đã chấm lại', `${r.attempts} bài đã được chấm lại, ${r.changed} bài thay đổi điểm.`); render(); }
}

function statsView(st) {
  const s = st.summary;
  const items = st.items;
  return [
    h('div', { class: 'grid g2' },
      h('div', { class: 'card' }, h('h3', { style: { marginTop: 0 } }, 'Phổ điểm'), s.submitted ? barChart(['0–1', '1–2', '2–3', '3–4', '4–5', '5–6', '6–7', '7–8', '8–9', '9–10'], s.bins) : empty('Chưa có dữ liệu', 'Phổ điểm hiện khi có bài nộp.')),
      h('div', { class: 'card' }, h('h3', { style: { marginTop: 0 } }, 'Tỉ lệ xếp mức'), stackBar(['Tốt', 'Khá', 'Đạt', 'Chưa đạt'].map((k) => ({ label: k, count: s.ranks[k], color: RANK_COLOR[k] }))),
        h('h3', null, 'Theo lớp'), hbars(s.byClass.map((c) => ({ label: `${c.className} (${c.submitted}/${c.assigned})`, value: c.avg / 10, text: fmtNum(c.avg) }))))),
    h('div', { class: 'grid g2' },
      h('div', { class: 'card' }, h('h3', { style: { marginTop: 0 } }, 'Tỉ lệ đúng theo mức độ'), st.byLevel.length ? hbars(st.byLevel.map((x) => ({ label: LEVEL_LABEL[x.key] || x.key, value: x.rate, text: fmtPct(x.rate) }))) : h('p', { class: 'muted' }, 'Chưa có dữ liệu.')),
      h('div', { class: 'card' }, h('h3', { style: { marginTop: 0 } }, 'Tỉ lệ đúng theo chủ đề'), st.byTopic.length ? hbars(st.byTopic.map((x) => ({ label: x.key, value: x.rate, text: fmtPct(x.rate), color: x.rate < 0.5 ? '#DC2626' : '' }))) : h('p', { class: 'muted' }, 'Chưa có dữ liệu.'))),
    h('h2', null, 'Phân tích từng câu'),
    h('p', { class: 'muted small' }, 'Tỉ lệ đúng = điểm trung bình đạt được / điểm câu. Độ phân biệt = tỉ lệ đúng nhóm 27% điểm cao trừ nhóm 27% điểm thấp (cần ≥ 4 bài). Câu có tỉ lệ đúng < 0,2 hoặc độ phân biệt < 0,2 (từ 5 bài trở lên) được gắn cờ "Nên xem lại" — có thể sai đáp án hoặc đề chưa rõ.'),
    table(['Câu', 'Dạng', 'Mức', 'Nội dung', 'Số bài', 'Tỉ lệ đúng', 'Phân biệt', 'Phân bố lựa chọn', ''], items.map((it) => h('tr', { class: it.flag ? 'warn-row' : '' },
      h('td', null, String(it.no)), h('td', null, it.typeLabel), h('td', null, it.level), h('td', null, it.content), h('td', null, `${it.n}${it.blank ? ` (${it.blank} trống)` : ''}`),
      h('td', null, fmtPct(it.p)), h('td', null, it.d === null ? '–' : fmtNum(it.d)), h('td', { class: 'small' }, it.dist || ''),
      h('td', null, it.flag ? h('span', { class: 'tag warn' }, 'Nên xem lại') : null, h('a', { class: 'btn ghost sm', href: `#/cau-hoi/${it.qid}` }, 'Mở câu'))))),
  ];
}
async function tabStats(body, d) {
  const st = await get(`/api/exams/${d.exam.id}/stats`);
  clear(body, st.summary.submitted ? null : h('div', { class: 'card soft' }, 'Chưa có bài nộp nào — mọi thống kê đang bằng 0.'), statsView(st));
}

async function tabEssays(body, d) {
  const { essays } = await get(`/api/exams/${d.exam.id}/essays`);
  if (!essays.length) return clear(body, h('div', { class: 'card' }, empty('Không có câu tự luận nào cần chấm', 'Bài làm tự luận của học sinh sẽ hiện ở đây sau khi nộp.')));
  const pending = essays.filter((x) => x.status === 'pending').length;
  clear(body, h('p', null, h('b', null, `${pending} câu chờ chấm`), ` · ${essays.length - pending} câu đã chấm`), essays.map((x) => {
    const sc = h('input', { type: 'number', step: '0.25', min: 0, max: x.max, value: x.status === 'graded' ? x.earned : '', style: { width: '120px' } });
    const cm = h('textarea', { rows: 2, value: x.comment || '', placeholder: 'Nhận xét cho học sinh (không bắt buộc)' });
    return h('div', { class: `q-card res-item ${x.status}` },
      h('div', { class: 'q-head' }, h('b', null, `${x.studentName} – ${x.className}`), h('span', { class: `tag ${x.status === 'graded' ? 'ok' : 'mark'}` }, x.status === 'graded' ? `Đã chấm ${fmtNum(x.earned)}/${fmtNum(x.max)}` : 'Chờ chấm'), h('span', { class: 'muted small' }, `Câu ${x.no}`)),
      h('details', null, h('summary', { class: 'muted small', style: { cursor: 'pointer' } }, 'Đề bài & hướng dẫn chấm'), h('p', { style: { whiteSpace: 'pre-wrap' } }, x.content), x.guide ? h('p', { class: 'card soft', style: { whiteSpace: 'pre-wrap' } }, x.guide) : null),
      h('div', { class: 'card soft', style: { whiteSpace: 'pre-wrap' } }, (x.answer && x.answer.text) || h('i', null, '(không gõ chữ)')),
      x.answer && x.answer.files && x.answer.files.length ? h('div', { class: 'row' }, x.answer.files.map((f) => h('a', { href: `/api/files/${f}`, target: '_blank' }, h('img', { src: `/api/files/${f}`, alt: 'Ảnh bài làm', style: { height: '120px', borderRadius: '8px' }, onerror: (ev) => { ev.target.replaceWith(document.createTextNode('📎 Mở tệp')); } })))) : null,
      h('div', { class: 'row', style: { marginTop: '10px', alignItems: 'flex-end' } }, field(`Điểm (tối đa ${fmtNum(x.max)}, bước 0,25)`, sc), h('div', { style: { flex: 1, minWidth: '220px' } }, field('Nhận xét', cm)),
        h('button', { class: 'btn', style: { marginBottom: '14px' }, onclick: async () => { try { await post(`/api/exams/${d.exam.id}/grade`, { attemptId: x.attemptId, questionId: x.questionId, score: sc.value, comment: cm.value }); toast('Đã lưu điểm.', 'ok'); render(); } catch (err) { errToast(err); } } }, 'Lưu điểm')));
  }));
}

async function tabExt(body, d) {
  const e = d.exam;
  const [{ extensions }, r] = await Promise.all([get(`/api/exams/${e.id}/extensions`), get(`/api/exams/${e.id}/results`)]);
  const students = [...r.rows.map((x) => ({ id: x.studentId, label: `${x.fullName} (${x.className})` })), ...r.summary.notSubmitted.map((x) => ({ id: x.id, label: `${x.fullName} (${x.className}) – chưa nộp` }))]
    .sort((a, b) => a.label.localeCompare(b.label, 'vi'));
  const sel = new Set();
  const mins = h('input', { type: 'number', min: 0, value: '' }); const att = h('input', { type: 'number', min: 0, max: 10, value: '' });
  const until = h('input', { type: 'datetime-local' }); const reason = h('input', { type: 'text', placeholder: 'Ví dụ: Em ốm / mất mạng / sự cố hệ thống' });
  clear(body, h('div', { class: 'grid g2' },
    h('div', { class: 'card' }, h('h3', { style: { marginTop: 0 } }, 'Gia hạn hoặc cho làm lại'),
      students.length ? h('div', { style: { maxHeight: '260px', overflow: 'auto', border: '1px solid var(--line)', borderRadius: '12px', padding: '6px 12px', marginBottom: '12px' } },
        students.map((s) => h('label', { class: 'check' }, h('input', { type: 'checkbox', onchange: (ev) => { if (ev.target.checked) sel.add(s.id); else sel.delete(s.id); } }), h('span', null, s.label))))
        : h('p', { class: 'muted' }, 'Các lớp được giao chưa có học sinh.'),
      field('Cộng thêm thời gian làm bài (phút)', mins), field('Cho làm thêm số lần', att), field('Lùi hạn đóng bài cho các em này đến', until), field('Lý do (bắt buộc)', reason),
      h('button', { class: 'btn', onclick: async () => {
        try { await post(`/api/exams/${e.id}/extensions`, { studentIds: [...sel], extraMinutes: mins.value || 0, extraAttempts: att.value || 0, newEndAt: until.value ? new Date(until.value) : null, reason: reason.value }); toast('Đã gia hạn.', 'ok'); render(); }
        catch (err) { errToast(err); }
      } }, 'Lưu gia hạn')),
    h('div', { class: 'card' }, h('h3', { style: { marginTop: 0 } }, 'Đã gia hạn'), extensions.length ? table(['Học sinh', 'Nội dung', 'Lý do', 'Người tạo'], extensions.map((x) => h('tr', null,
      h('td', null, x.full_name), h('td', { class: 'small' }, [x.extra_minutes ? `+${x.extra_minutes} phút` : '', x.extra_attempts ? `+${x.extra_attempts} lần` : '', x.new_end_at ? `hạn mới ${fmtTime(x.new_end_at)}` : ''].filter(Boolean).join(', ')),
      h('td', null, x.reason), h('td', { class: 'small' }, `${x.by_name || ''} ${fmtTime(x.created_at)}`)))) : h('p', { class: 'muted' }, 'Chưa có.'))));
}

// Giáo viên mở link học sinh
export async function bySlug({ main, params }) {
  const { exams } = await get('/api/exams');
  const e = exams.find((x) => x.slug === params.slug);
  if (e) return go(`/bai-thi/${e.id}/chia-se`);
  clear(main, h('div', { class: 'card center' }, h('h2', null, 'Đây là link làm bài dành cho học sinh'), h('p', null, 'Hãy đăng nhập bằng tài khoản học sinh để làm bài.'), h('a', { class: 'btn', href: '#/bai-thi' }, 'Về danh sách bài')));
}

// ======================= BÁO CÁO IN =======================
export async function report({ main, params }) {
  const r = await get(`/api/exams/${params.id}/report`);
  const s = r.summary;
  clear(main, h('div', { class: 'row no-print', style: { marginBottom: '12px' } }, h('button', { class: 'btn', onclick: () => window.print() }, '🖨 In / Lưu PDF'), h('a', { class: 'btn sec', href: `#/bai-thi/${params.id}/ket-qua` }, 'Quay lại')),
    h('div', { class: 'print-only', style: { marginBottom: '10px' } }, h('div', { class: 'row between' }, h('div', { class: 'center' }, 'UBND PHƯỜNG TRẢNG DÀI', h('br'), h('b', null, r.school.toUpperCase())),
      h('div', { class: 'center' }, h('b', null, 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM'), h('br'), h('b', null, 'Độc lập – Tự do – Hạnh phúc')))),
    h('h1', { class: 'center' }, 'BÁO CÁO KẾT QUẢ'), h('h2', { class: 'center', style: { marginTop: 0 } }, r.exam.title),
    h('p', { class: 'center muted' }, `Môn ${r.exam.subject} – Khối ${r.exam.grade} · ${fmtTime(r.exam.startAt)} → ${fmtTime(r.exam.endAt)}`),
    h('div', { class: 'grid g4' }, [[`${s.submitted}/${s.assigned}`, 'đã nộp'], [fmtNum(s.avg), 'điểm TB'], [fmtNum(s.median), 'trung vị'], [`${fmtNum(s.max)} / ${fmtNum(s.min)}`, 'cao / thấp']]
      .map(([n, l]) => h('div', { class: 'stat' }, h('div', { class: 'n' }, n), h('div', { class: 'l' }, l)))),
    statsView({ summary: s, items: r.items, byLevel: r.byLevel, byTopic: [] }),
    h('h2', null, 'Bảng điểm'),
    r.rows.length ? table(['STT', 'Mã HS', 'Họ và tên', 'Lớp', 'Điểm', 'Xếp mức'], r.rows.map((x, i) => h('tr', null, h('td', null, String(i + 1)), h('td', null, x.username), h('td', null, x.fullName), h('td', null, x.className), h('td', null, fmtNum(x.score10)), h('td', null, x.rank))))
      : empty('Chưa có bài nộp nào'),
    h('div', { class: 'row', style: { justifyContent: 'flex-end', marginTop: '28px' } }, h('div', { class: 'center' }, h('i', null, `Trảng Dài, ${new Date(r.at).toLocaleDateString('vi-VN', { day: 'numeric', month: 'numeric', year: 'numeric' }).replace(/(\d+)\/(\d+)\/(\d+)/, 'ngày $1 tháng $2 năm $3')}`),
      h('br'), h('b', null, 'NGƯỜI LẬP BÁO CÁO'), h('div', { style: { height: '70px' } }), h('b', null, r.by))));
}

// ======================= CHI TIẾT 1 BÀI LÀM =======================
const STS = { correct: ['✓ Đúng', 'ok'], partial: ['½ Một phần', 'warn'], wrong: ['✗ Sai', 'bad'], blank: ['— Chưa làm', 'gray'], pending: ['⏳ Chờ chấm', 'mark'], graded: ['✓ Đã chấm', 'ok'] };
export async function attemptDetail({ main, params }) {
  const d = await get(`/api/exams/${params.exam}/attempts/${params.id}`);
  const a = d.attempt; const cur = d.results.find((x) => x.is_current);
  clear(main, h('p', null, h('a', { href: `#/bai-thi/${params.exam}/ket-qua` }, '← Kết quả bài')),
    h('h1', null, `${a.studentName} – ${a.className}`),
    h('div', { class: 'card' }, h('div', { class: 'grid g4' },
      h('div', null, h('div', { class: 'muted small' }, 'Lần làm'), h('b', null, String(a.no))), h('div', null, h('div', { class: 'muted small' }, 'Bắt đầu'), h('b', null, fmtTime(a.startedAt))),
      h('div', null, h('div', { class: 'muted small' }, 'Nộp lúc'), h('b', null, a.submittedAt ? fmtTime(a.submittedAt) : 'Đang làm'), a.submitMode === 'het_gio' ? h('div', { class: 'tag warn' }, 'Tự nộp khi hết giờ') : null),
      h('div', null, h('div', { class: 'muted small' }, 'Điểm hiện tại'), h('b', { style: { fontSize: '1.4em', color: 'var(--pink-d)' } }, cur ? fmtNum(cur.score10) : '–'))),
      h('p', { class: 'small muted' }, `Mã biên nhận: ${a.receipt || '–'}`),
      d.results.length > 1 ? h('details', null, h('summary', { style: { cursor: 'pointer' } }, `Lịch sử điểm (${d.results.length} phiên bản)`),
        h('ul', null, d.results.map((x) => h('li', null, `Phiên bản ${x.version}: ${fmtNum(x.score10)} điểm – ${fmtTime(x.created_at)}${x.reason ? ' – ' + x.reason : ''}${x.is_current ? ' (hiện tại)' : ''}`)))) : null,
      h('button', { class: 'btn ghost sm', style: { color: 'var(--bad)' }, onclick: async () => {
        const reason = h('input', { type: 'text' });
        const ok = await modal('Xóa bài nộp này?', h('div', null, h('p', null, 'Bài nộp vào Thùng rác (khôi phục được trong 30 ngày). Học sinh sẽ được làm lại nếu còn lượt.'), field('Lý do', reason)),
          [{ label: 'Hủy', cls: 'sec', value: false }, { label: 'Xóa', cls: 'danger', onClick: () => del(`/api/exams/${params.exam}/attempts/${a.id}`, { reason: reason.value }) }]);
        if (ok !== false && ok !== null) go(`/bai-thi/${params.exam}/ket-qua`);
      } }, 'Xóa bài nộp')),
    d.items.map((it) => { const [l, c] = STS[it.status]; return h('div', { class: `q-card res-item ${it.status}` },
      h('div', { class: 'q-head' }, h('span', { class: 'q-no' }, `Câu ${it.no}`), h('span', { class: `tag ${c}` }, l), h('span', { class: 'tag gray' }, `${TYPE_LABEL[it.type]} · ${it.level}`), h('span', { class: 'muted small' }, `${fmtNum(it.earned, 4)}/${fmtNum(it.max)} điểm`)),
      h('div', { class: 'q-content' }, it.content),
      it.type === 'essay' ? h('div', { class: 'card soft', style: { whiteSpace: 'pre-wrap' } }, (it.answer && it.answer.text) || '—') : h('p', null, 'Học sinh chọn: ', h('b', null, it.answerLabel || '—'), ' · Đáp án: ', h('b', { style: { color: 'var(--ok)' } }, it.correctLabel || '')),
      it.comment ? h('p', null, h('b', null, 'Nhận xét: '), it.comment) : null); }));
}
