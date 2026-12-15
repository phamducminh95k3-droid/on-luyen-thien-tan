// Trang làm bài: tự lưu 2 lớp (máy + máy chủ), đồng hồ theo máy chủ, chống mất bài, chuyển thiết bị
import { get, post, patch, upload } from '../api.js';
import { h, clear, toast, errToast, modal, store, fmtNum } from '../ui.js';
import { go } from '../main.js';
import { deviceId } from './student.js';

export async function page({ main, params }) {
  const id = params.id;
  let v = await get(`/api/student/attempts/${id}?deviceId=${encodeURIComponent(deviceId())}`);
  if (v.submitted) return go(`/ket-qua/${id}`);
  if (v.otherDevice) {
    const yes = await modal('Bài đang mở trên thiết bị khác', h('p', null, 'Em đang làm bài này trên một máy khác. Tiếp tục làm trên máy này? (Máy kia sẽ dừng lưu bài.)'),
      [{ label: 'Không', cls: 'sec', value: false }, { label: 'Tiếp tục ở máy này', value: true }], { locked: true });
    if (!yes) return go('/');
    v = await post(`/api/student/attempts/${id}/takeover`, { deviceId: deviceId() });
    if (v.submitted) return go(`/ket-qua/${id}`);
  }

  const KEY = `olt_draft_${id}`;
  const local = store.get(KEY, null);
  const answers = { ...(v.draft || {}), ...((local && local.answers) || {}) };
  const flags = new Set((local && local.flags) || []);
  const Q = v.questions;
  const offset = new Date(v.serverNow).getTime() - Date.now(); // lệch giờ máy so với máy chủ
  let deadline = new Date(v.deadline).getTime();
  let dirty = !!(local && local.dirty);
  let saving = false; let stopped = false; let submitting = false;
  let cur = 0;
  let mode = window.innerWidth < 900 ? 'one' : 'all';

  if (v.exam.backgroundUrl) document.body.style.background = `var(--pink-l) url(${v.exam.backgroundUrl}) center/cover fixed`;

  // ---------- Lưu ----------
  const saveState = h('span', { class: 'save-state' });
  const setSave = (t, c = '') => { saveState.textContent = t; saveState.className = `save-state ${c}`; };
  const saveLocal = () => store.set(KEY, { answers, flags: [...flags], dirty, at: Date.now() });
  let syncTimer = null;
  const changed = () => { dirty = true; saveLocal(); setSave('Đang lưu…'); refreshPalette(); clearTimeout(syncTimer); syncTimer = setTimeout(sync, 1200); };
  async function sync() {
    if (saving || stopped || !dirty) return;
    saving = true;
    const snapshot = JSON.stringify(answers);
    try {
      const r = await patch(`/api/student/attempts/${id}/draft`, { deviceId: deviceId(), answers }, { quiet: true });
      if (JSON.stringify(answers) === snapshot) { dirty = false; saveLocal(); }
      deadline = new Date(r.deadline).getTime();
      setSave(`✓ Đã lưu ${new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}`, 'ok');
    } catch (e) {
      if (e.status === 409) { stopped = true; await modal('Bài đang được làm ở thiết bị khác', h('p', null, 'Máy này đã dừng lưu bài. Em hãy tiếp tục trên thiết bị kia, hoặc tải lại trang để chuyển về máy này.'), [{ label: 'Về trang chủ', value: 1 }], { locked: true }); go('/'); }
      else if (e.status === 410) { stopped = true; store.del(KEY); toast(e.message, 'bad'); go(`/ket-qua/${id}`); }
      else if (e.status === 503) setSave('🛠 Máy chủ đang bảo trì — bài vẫn giữ trên máy em', 'bad');
      else if (e.status === 401) { stopped = true; }
      else setSave('⚠ Mất kết nối — bài vẫn giữ trên máy em', 'bad');
    } finally { saving = false; }
  }
  const syncLoop = setInterval(() => { if (dirty) sync(); }, 10000);
  const onOnline = () => { toast('Đã có mạng trở lại, đang lưu bài…'); sync(); };
  const onUnload = (e) => { if (dirty && !stopped) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('online', onOnline);
  window.addEventListener('beforeunload', onUnload);

  // ---------- Đồng hồ ----------
  const timer = h('div', { class: 'timer', role: 'timer', 'aria-live': 'off' });
  const tick = () => {
    const left = Math.max(0, deadline - (Date.now() + offset));
    const s = Math.floor(left / 1000);
    const hh = Math.floor(s / 3600); const mm = Math.floor((s % 3600) / 60); const ss = s % 60;
    timer.textContent = `${hh ? hh + ':' : ''}${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
    timer.className = `timer ${s <= 60 ? 'danger' : s <= 300 ? 'warn' : ''}`;
    if (s === 300) toast('Còn 5 phút nữa là hết giờ!', 'bad');
    if (left <= 0 && !submitting && !stopped) doSubmit(true);
  };
  const clock = setInterval(tick, 1000);

  window.__leave = () => {
    clearInterval(clock); clearInterval(syncLoop); clearTimeout(syncTimer);
    window.removeEventListener('online', onOnline); window.removeEventListener('beforeunload', onUnload);
    document.body.style.background = '';
    if (dirty && !stopped) sync();
  };

  // ---------- Nộp bài ----------
  const answered = () => Q.filter((q) => isAnswered(q, answers[q.qid])).length;
  async function doSubmit(auto = false) {
    if (submitting) return;
    if (!auto) {
      const left = Q.length - answered();
      const ok = await modal('Nộp bài?', h('div', null,
        left ? h('p', { class: 'err', style: { fontSize: '1.05em' } }, `Em còn ${left} câu chưa làm.`) : h('p', null, 'Em đã làm hết tất cả các câu. 👍'),
        flags.size ? h('p', null, `Em đang đánh dấu xem lại ${flags.size} câu.`) : null,
        h('p', null, 'Sau khi nộp, em không sửa được bài nữa. Em có chắc muốn nộp?')),
      [{ label: 'Làm tiếp', cls: 'sec', value: false }, { label: 'Nộp bài', cls: 'ok', value: true }]);
      if (!ok) return;
    }
    submitting = true; stopped = true;
    const overlay = h('div', { class: 'modal-bg' }, h('div', { class: 'modal center' }, h('h2', null, auto ? 'Hết giờ — đang nộp bài…' : 'Đang nộp bài…'), h('div', { class: 'spinner' })));
    document.body.appendChild(overlay);
    for (let i = 0; i < 6; i++) {
      try {
        const r = await post(`/api/student/attempts/${id}/submit`, { deviceId: deviceId(), answers });
        store.del(KEY); dirty = false; overlay.remove();
        toast(`Nộp bài thành công! Mã biên nhận ${r.receipt}`, 'ok');
        return go(`/ket-qua/${id}`);
      } catch (e) {
        if (e.status === 409) { overlay.remove(); stopped = true; return modal('Không nộp được', h('p', null, e.message), [{ label: 'Về trang chủ', value: 1 }]).then(() => go('/')); }
        if (e.status && e.status < 500 && e.status !== 503) { overlay.remove(); errToast(e); submitting = false; stopped = false; return; }
        overlay.querySelector('h2').textContent = 'Mạng chập chờn — đang thử nộp lại…';
        await new Promise((res) => setTimeout(res, 3000 * (i + 1)));
      }
    }
    overlay.remove(); submitting = false; stopped = false;
    modal('Chưa nộp được bài', h('p', null, 'Không kết nối được máy chủ. Bài làm của em vẫn được giữ trên máy. Khi có mạng, em bấm "Nộp bài" lại nhé.'));
  }

  // ---------- Hiển thị câu hỏi ----------
  const palette = h('div', { class: 'palette' });
  const palCard = h('div', { class: `card palette-card ${window.innerWidth < 900 ? 'collapsed' : ''}` });
  function refreshPalette() {
    clear(palette, Q.map((q, i) => h('button', { type: 'button', class: `${isAnswered(q, answers[q.qid]) ? 'done' : ''} ${flags.has(q.qid) ? 'flag' : ''} ${mode === 'one' && i === cur ? 'cur' : ''}`,
      'aria-label': `Câu ${i + 1}${isAnswered(q, answers[q.qid]) ? ' đã làm' : ' chưa làm'}`, onclick: () => jump(i) }, String(i + 1))));
    const c = palCard.querySelector('.count'); if (c) c.textContent = `${answered()}/${Q.length} câu`;
  }
  const qWrap = h('div');
  function jump(i) {
    cur = i;
    if (mode === 'one') { drawQuestions(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
    else { const el = document.getElementById(`q-${i}`); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    refreshPalette();
  }
  function drawQuestions() {
    if (mode === 'all') clear(qWrap, Q.map((q, i) => questionCard(q, i)));
    else clear(qWrap, questionCard(Q[cur], cur), h('div', { class: 'q-nav' },
      h('button', { class: 'btn sec', disabled: cur === 0, onclick: () => jump(cur - 1) }, '← Câu trước'),
      cur < Q.length - 1 ? h('button', { class: 'btn', onclick: () => jump(cur + 1) }, 'Câu sau →') : h('button', { class: 'btn ok', onclick: () => doSubmit() }, 'Nộp bài ✓')));
  }
  function questionCard(q, i) {
    const flagBtn = h('button', { class: `btn ${flags.has(q.qid) ? '' : 'ghost'} sm`, style: flags.has(q.qid) ? { background: 'var(--mark)' } : null, onclick: () => {
      if (flags.has(q.qid)) flags.delete(q.qid); else flags.add(q.qid); saveLocal(); refreshPalette(); drawQuestions(); } }, flags.has(q.qid) ? '★ Đã đánh dấu' : '☆ Đánh dấu xem lại');
    return h('section', { class: 'q-card', id: `q-${i}` },
      h('div', { class: 'q-head' }, h('span', { class: 'q-no' }, `Câu ${i + 1}`), h('span', { class: 'muted small' }, `${fmtNum(q.points)} điểm`), h('span', { class: 'spacer' }), flagBtn),
      h('div', { class: 'q-content' }, q.content),
      media(q), answerUi(q));
  }
  function media(q) {
    if (!q.mediaUrl) return null;
    if (q.mediaIsLink) return h('p', { class: 'q-media' }, h('a', { class: 'btn sec sm', href: q.mediaUrl, target: '_blank', rel: 'noopener noreferrer' }, '🔗 Mở tài liệu kèm câu hỏi'));
    const box = h('div', { class: 'q-media' });
    const img = h('img', { src: q.mediaUrl, alt: `Hình minh họa câu ${q.no}`, loading: 'lazy', onclick: () => window.open(q.mediaUrl, '_blank'),
      onerror: () => clear(box, h('audio', { controls: true, src: q.mediaUrl, preload: 'none' }, h('a', { href: q.mediaUrl }, 'Mở tệp'))) });
    box.append(img); return box;
  }
  function answerUi(q) {
    const a = answers[q.qid];
    if (q.type === 'mcq') {
      return h('div', { role: 'radiogroup', 'aria-label': `Đáp án câu ${q.no}` }, q.options.map((o) => h('button', { type: 'button', role: 'radio', 'aria-checked': a === o.id ? 'true' : 'false',
        class: `opt ${a === o.id ? 'sel' : ''}`, onclick: () => { answers[q.qid] = o.id; changed(); drawQuestions(); } }, h('span', { class: 'lb' }, o.label), h('span', { class: 'tx' }, o.text))));
    }
    if (q.type === 'tf') {
      const m = a || {};
      return h('div', null, q.options.map((o) => h('div', { class: 'tf-row' }, h('div', null, h('b', null, o.label, ' '), o.text),
        h('div', { class: 'tf-btns', role: 'radiogroup' }, [[true, 'Đúng', 't'], [false, 'Sai', 'f']].map(([val, t, c]) => h('button', { type: 'button', role: 'radio', 'aria-checked': m[o.id] === val ? 'true' : 'false',
          class: `${c} ${m[o.id] === val ? 'on' : ''}`, onclick: () => { answers[q.qid] = { ...(answers[q.qid] || {}), [o.id]: val }; changed(); drawQuestions(); } }, t))))));
    }
    if (q.type === 'short') {
      const inp = h('input', { type: 'text', value: a || '', maxlength: 200, autocomplete: 'off', placeholder: 'Nhập câu trả lời của em', 'aria-label': `Trả lời câu ${q.no}`,
        style: { fontSize: '1.15em', fontWeight: 700 }, oninput: (e) => { answers[q.qid] = e.target.value; if (!e.target.value.trim()) delete answers[q.qid]; changed(); } });
      return h('div', null, inp, h('div', { class: 'muted small', style: { marginTop: '6px' } }, 'Số thập phân viết 0,5 hoặc 0.5 đều được.'));
    }
    // Tự luận
    const cur0 = a || { text: '', files: [] };
    const files = h('div');
    const drawFiles = () => clear(files, (answers[q.qid] && answers[q.qid].files || []).map((f, k) => h('span', { class: 'file-chip' }, h('a', { href: `/api/files/${f}`, target: '_blank' }, `📎 Ảnh/tệp ${k + 1}`),
      h('button', { type: 'button', 'aria-label': 'Xóa tệp', onclick: () => { answers[q.qid].files.splice(k, 1); changed(); drawFiles(); } }, '×'))));
    drawFiles();
    const ta = h('textarea', { rows: 8, placeholder: 'Viết bài làm của em ở đây…', value: cur0.text || '', 'aria-label': `Bài làm câu ${q.no}`,
      oninput: (e) => { answers[q.qid] = { ...(answers[q.qid] || { files: [] }), text: e.target.value }; changed(); } });
    const fileIn = h('input', { type: 'file', accept: 'image/*,application/pdf', class: 'sr', onchange: async (e) => {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      const list = (answers[q.qid] && answers[q.qid].files) || [];
      if (list.length >= 5) return toast('Tối đa 5 tệp cho mỗi câu.', 'bad');
      try { toast('Đang tải ảnh lên…'); const r = await upload(`/api/student/attempts/${id}/files`, f); answers[q.qid] = { text: (answers[q.qid] && answers[q.qid].text) || '', files: [...list, r.file.id] }; changed(); drawFiles(); toast('Đã tải lên.', 'ok'); }
      catch (err) { errToast(err); }
    } });
    return h('div', null, ta, h('div', { class: 'row', style: { marginTop: '8px' } }, h('label', { class: 'btn sec sm' }, fileIn, '📷 Chụp / tải ảnh bài làm'), files));
  }

  const modeSeg = h('div', { class: 'seg' }, [['one', 'Từng câu'], ['all', 'Tất cả câu']].map(([k, t]) => h('button', { type: 'button', class: mode === k ? 'on' : '', onclick: (e) => {
    mode = k; modeSeg.querySelectorAll('button').forEach((b) => b.classList.remove('on')); e.target.classList.add('on'); drawQuestions(); refreshPalette(); } }, t)));
  const bar = h('div', { class: 'take-bar' }, h('div', { class: 'take-bar-in' },
    timer, h('div', { style: { minWidth: 0, flex: 1 } }, h('b', { style: { display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } }, v.exam.title), saveState),
    h('button', { class: 'btn ok', onclick: () => doSubmit() }, 'Nộp bài')));
  clear(palCard, h('div', { class: 'row between' }, h('b', null, 'Bảng câu hỏi'), h('span', { class: 'tag count' }, ''),
    h('button', { class: 'btn ghost sm', onclick: () => palCard.classList.toggle('collapsed'), style: { display: window.innerWidth < 900 ? '' : 'none' } }, 'Hiện/ẩn')),
  h('div', { style: { margin: '10px 0' } }, modeSeg), palette,
  h('div', { class: 'legend' }, h('span', null, h('i', { style: { background: 'var(--pink)', borderColor: 'var(--pink)' } }), 'Đã làm'), h('span', null, h('i'), 'Chưa làm'), h('span', null, h('i', { style: { borderColor: 'var(--mark)' } }), '★ Xem lại')));
  main.before(bar);
  clear(main, h('div', { class: 'take-layout' }, qWrap, palCard));
  drawQuestions(); refreshPalette(); tick();
  setSave(dirty ? 'Đang lưu…' : '✓ Bài đã được lưu', dirty ? '' : 'ok');
  if (dirty) sync();
}

function isAnswered(q, a) {
  if (a === undefined || a === null) return false;
  if (q.type === 'mcq') return !!a;
  if (q.type === 'tf') return q.options.every((o) => a[o.id] === true || a[o.id] === false);
  if (q.type === 'short') return String(a).trim() !== '';
  return !!((a.text && a.text.trim()) || (a.files && a.files.length));
}
