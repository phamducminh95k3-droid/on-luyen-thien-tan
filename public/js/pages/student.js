import { get, post } from '../api.js';
import { h, clear, toast, errToast, fmtTime, fmtNum, empty, modal, field, uuid, store } from '../ui.js';
import { app, go } from '../main.js';

const STATE = { chua_mo: ['Chưa mở', 'gray'], dang_mo: ['Đang mở', 'ok'], da_dong: ['Đã đóng', 'gray'] };
export const deviceId = () => { let d = store.get('olt_device'); if (!d) { d = uuid(); store.set('olt_device', d); } return d; };

export async function home({ main }) {
  const { exams } = await get('/api/student/exams');
  const todo = exams.filter((e) => e.state === 'dang_mo' && (e.inProgressId || (e.used === 0 && e.canStart)));
  const rest = exams.filter((e) => !todo.includes(e));
  const card = (e) => {
    const [st, cls] = STATE[e.state];
    const soon = e.state === 'dang_mo' && new Date(e.endAt) - Date.now() < 86400000;
    return h('div', { class: 'card' },
      h('div', { class: 'row between' }, h('span', { class: `tag ${cls}` }, st), soon ? h('span', { class: 'tag bad' }, 'Sắp hết hạn') : null, h('span', { class: 'tag' }, e.subject)),
      h('h2', { style: { marginTop: '10px' } }, e.title),
      h('div', { class: 'muted' }, `Hạn: ${fmtTime(e.endAt)}`, e.durationMin ? ` · ${e.durationMin} phút` : '', ` · Đã làm ${e.used}/${e.maxAttempts} lần`),
      e.score !== null ? h('p', null, 'Điểm: ', h('b', { style: { color: 'var(--pink-d)', fontSize: '1.2em' } }, fmtNum(e.score)), e.pending ? h('span', { class: 'tag mark', style: { marginLeft: '8px' } }, 'Chờ chấm tự luận') : null)
        : e.used && !e.released ? h('p', { class: 'muted' }, 'Điểm sẽ được công bố sau khi bài đóng.') : null,
      h('div', { class: 'row', style: { marginTop: '8px' } },
        e.inProgressId ? h('a', { class: 'btn', href: `#/lam-bai/${e.inProgressId}` }, '▶ Làm tiếp') : e.canStart ? h('a', { class: 'btn', href: `#/bai/${e.slug}` }, e.used ? 'Làm lại' : 'Vào làm bài') : null,
        e.lastAttemptId && !e.inProgressId ? h('a', { class: 'btn sec', href: `#/ket-qua/${e.lastAttemptId}` }, 'Xem kết quả') : null));
  };
  clear(main, h('h1', null, `Chào ${app.user.fullName.split(' ').slice(-1)[0]}! 👋`),
    h('p', { class: 'muted' }, `Lớp ${app.user.className} · Mã đăng nhập ${app.user.username}`),
    h('h2', null, `Bài cần làm (${todo.length})`),
    todo.length ? h('div', { class: 'grid g2' }, todo.map(card)) : h('div', { class: 'card' }, empty('Em chưa có bài nào cần làm', 'Khi thầy cô giao bài, bài sẽ hiện ở đây.')),
    rest.length ? [h('h2', null, 'Các bài khác'), h('div', { class: 'grid g2' }, rest.map(card))] : null);
}

export async function intro({ main, params }) {
  const d = await get(`/api/student/exams/${encodeURIComponent(params.slug)}`);
  const e = d.exam;
  if (e.backgroundUrl) document.body.style.background = `var(--pink-l) url(${e.backgroundUrl}) center/cover fixed`;
  window.__leave = () => { document.body.style.background = ''; };
  const [st, cls] = STATE[d.state];
  const start = async (btn) => {
    btn.disabled = true;
    try { const v = await post(`/api/student/exams/${encodeURIComponent(e.slug)}/start`, { deviceId: deviceId() }); go(`/lam-bai/${v.attemptId}`); }
    catch (err) { errToast(err); btn.disabled = false; }
  };
  clear(main, h('div', { class: 'mid' }, h('div', { class: 'card' },
    h('div', { class: 'row' }, h('span', { class: `tag ${cls}` }, st), h('span', { class: 'tag' }, e.subject), h('span', { class: 'tag gray' }, e.kind === 'kiem_tra' ? 'Kiểm tra' : 'Ôn tập')),
    h('h1', { style: { marginTop: '10px' } }, e.title),
    h('div', { class: 'grid g3', style: { margin: '14px 0' } },
      h('div', { class: 'stat' }, h('div', { class: 'n' }, String(e.questions)), h('div', { class: 'l' }, 'câu hỏi')),
      h('div', { class: 'stat' }, h('div', { class: 'n' }, e.durationMin ? `${e.durationMin + (e.extraMinutes || 0)}′` : '∞'), h('div', { class: 'l' }, e.durationMin ? 'phút làm bài' : 'không giới hạn thời gian')),
      h('div', { class: 'stat' }, h('div', { class: 'n' }, `${d.used}/${d.maxAttempts}`), h('div', { class: 'l' }, 'lần đã làm'))),
    h('p', null, `Mở: ${fmtTime(e.startAt)}`, h('br'), `Đóng: ${fmtTime(e.endAt)}`),
    (e.rulesText || e.rulesUrl || e.rulesFileUrl) ? h('div', { class: 'card soft' }, h('h3', { style: { marginTop: 0 } }, '📋 Thể lệ'),
      e.rulesText ? h('p', { style: { whiteSpace: 'pre-wrap' } }, e.rulesText) : null,
      e.rulesFileUrl ? h('p', null, h('a', { href: e.rulesFileUrl, target: '_blank', rel: 'noopener' }, '📎 Mở tệp thể lệ')) : null,
      e.rulesUrl ? h('p', null, h('a', { href: e.rulesUrl, target: '_blank', rel: 'noopener noreferrer' }, '🔗 Xem thể lệ (link)')) : null) : null,
    h('div', { class: 'card soft small' }, h('b', null, 'Lưu ý khi làm bài'), h('ul', { style: { margin: '6px 0 0', paddingLeft: '20px' } },
      h('li', null, 'Bài làm được tự động lưu sau mỗi lần em chọn đáp án.'),
      h('li', null, 'Nếu mất mạng hoặc lỡ tắt trình duyệt, em mở lại link này để làm tiếp — bài vẫn còn.'),
      h('li', null, 'Hết giờ, hệ thống tự nộp phần em đã làm.'))),
    h('div', { class: 'row', style: { marginTop: '10px' } },
      d.inProgressId ? h('a', { class: 'btn big', href: `#/lam-bai/${d.inProgressId}` }, '▶ Làm tiếp bài đang dở')
        : d.canStart ? h('button', { class: 'btn big', onclick: (ev) => start(ev.currentTarget) }, d.used ? 'Bắt đầu làm lại' : 'Bắt đầu làm bài')
          : h('div', { class: 'tag gray', style: { padding: '10px 14px' } }, d.state === 'chua_mo' ? 'Bài chưa đến giờ mở' : d.state === 'da_dong' ? 'Bài đã đóng' : 'Em đã dùng hết số lần làm bài'),
      h('a', { class: 'btn sec', href: '#/' }, 'Về trang chủ')),
    d.attempts.filter((a) => a.status === 'submitted').length ? [h('h3', null, 'Các lần đã làm'), h('ul', null, d.attempts.filter((a) => a.status === 'submitted').map((a) =>
      h('li', null, h('a', { href: `#/ket-qua/${a.id}` }, `Lần ${a.no} – ${fmtTime(a.submittedAt)}`), a.score10 !== null ? ` · ${fmtNum(a.score10)} điểm` : '')))] : null)));
}

const ST = { correct: ['✓ Đúng', 'ok'], partial: ['½ Đúng một phần', 'warn'], wrong: ['✗ Sai', 'bad'], blank: ['— Chưa làm', 'gray'], pending: ['⏳ Chờ chấm', 'mark'], graded: ['✓ Đã chấm', 'ok'] };

export async function result({ main, params }) {
  const r = await get(`/api/student/attempts/${params.id}/result`);
  const receipt = h('div', { class: 'receipt' },
    h('div', { class: 'row between' }, h('b', null, '🧾 Biên nhận nộp bài'), h('span', { class: 'tag ok' }, 'Đã nộp thành công')),
    h('p', null, 'Mã biên nhận: ', h('code', null, r.receipt)),
    h('div', null, `Giờ nộp: ${fmtTime(r.submittedAt)}${r.submitMode === 'het_gio' ? ' (tự nộp khi hết giờ)' : ''}`),
    h('div', null, `Số câu đã làm: ${r.answered}/${r.total}`));
  const kids = [h('h1', null, r.title), receipt];
  if (!r.released) {
    kids.push(h('div', { class: 'card center', style: { marginTop: '16px' } }, h('h2', null, 'Điểm sẽ được công bố sau khi bài đóng'), h('p', null, `Dự kiến từ ${fmtTime(r.releaseAt)}.`)));
  } else {
    kids.push(h('div', { class: 'card center', style: { marginTop: '16px' } },
      h('div', { class: 'muted' }, 'Điểm của em (thang 10)'), h('div', { class: 'score-big' }, fmtNum(r.score10)),
      h('div', { class: 'tag', style: { fontSize: '1em', margin: '8px 0' } }, r.rank),
      r.nPending ? h('p', { class: 'tag mark' }, `Còn ${r.nPending} câu tự luận chờ thầy cô chấm — điểm có thể tăng.`) : null,
      r.version > 1 && r.reason ? h('p', { class: 'muted small' }, `Điểm đã được cập nhật: ${r.reason}`) : null,
      h('div', { class: 'row', style: { justifyContent: 'center', marginTop: '10px' } },
        h('span', { class: 'tag ok' }, `Đúng ${r.nCorrect}`), r.nPartial ? h('span', { class: 'tag warn' }, `Đúng một phần ${r.nPartial}`) : null,
        h('span', { class: 'tag bad' }, `Sai ${r.nWrong}`), h('span', { class: 'tag gray' }, `Chưa làm ${r.nBlank}`))));
    if (r.items) kids.push(h('h2', null, 'Chi tiết từng câu'), r.items.map((it) => resultItem(it, r)));
  }
  kids.push(h('div', { class: 'row', style: { marginTop: '14px' } }, h('a', { class: 'btn', href: '#/' }, 'Về trang chủ'), h('a', { class: 'btn sec', href: `#/bai/${r.slug}` }, 'Xem bài / làm lại')));
  clear(main, h('div', { class: 'mid' }, kids));
}

function resultItem(it, r) {
  const [label, cls] = ST[it.status];
  const full = r.showResult === 'full';
  let body = null;
  if (it.type === 'mcq') {
    body = it.options.map((o) => {
      const mine = it.answer === o.id; const right = full && it.correct && it.correct.optionId === o.id;
      return h('div', { class: `opt static ${right ? 'right' : ''} ${mine && !right && (it.status === 'wrong') ? 'wrongsel' : ''} ${mine ? 'sel' : ''}` },
        h('span', { class: 'lb' }, o.label), h('span', { class: 'tx' }, o.text), mine ? h('b', { style: { marginLeft: 'auto' } }, 'Em chọn') : null, right ? h('b', { style: { color: 'var(--ok)', marginLeft: mine ? '8px' : 'auto' } }, '✓') : null);
    });
  } else if (it.type === 'tf') {
    body = it.options.map((o) => {
      const v = it.answer ? it.answer[o.id] : undefined; const c = full && it.correct ? it.correct.map[o.id] : undefined;
      return h('div', { class: 'tf-row' }, h('div', null, h('b', null, o.label, ' '), o.text),
        h('div', { class: 'small' }, `Em chọn: ${v === true ? 'Đúng' : v === false ? 'Sai' : '—'}`, c !== undefined ? h('span', { class: `tag ${c === v ? 'ok' : 'bad'}`, style: { marginLeft: '8px' } }, `Đáp án: ${c ? 'Đúng' : 'Sai'}`) : null));
    });
  } else if (it.type === 'short') {
    body = h('div', null, h('p', null, 'Em trả lời: ', h('b', null, it.answerLabel || '—')), full && it.correctLabel ? h('p', null, 'Đáp án: ', h('b', { style: { color: 'var(--ok)' } }, it.correctLabel)) : null);
  } else {
    body = h('div', null, h('p', { style: { whiteSpace: 'pre-wrap' } }, (it.answer && it.answer.text) || '—'),
      it.answer && it.answer.files && it.answer.files.length ? h('p', null, it.answer.files.map((f, i) => h('a', { class: 'file-chip', href: `/api/files/${f}`, target: '_blank' }, `📎 Tệp ${i + 1}`))) : null);
  }
  return h('div', { class: `q-card res-item ${it.status}` },
    h('div', { class: 'q-head' }, h('span', { class: 'q-no' }, `Câu ${it.no}`), h('span', { class: `tag ${cls}` }, label), h('span', { class: 'muted small' }, `${fmtNum(it.earned, 4)}/${fmtNum(it.max)} điểm`),
      h('span', { class: 'spacer' }), h('button', { class: 'btn ghost sm', onclick: () => report(r.attemptId, it) }, '⚑ Báo lỗi câu hỏi')),
    h('div', { class: 'q-content' }, it.content), body,
    it.comment ? h('div', { class: 'card soft', style: { marginTop: '10px' } }, h('b', null, 'Thầy cô nhận xét: '), it.comment) : null,
    full && it.explanation ? h('div', { class: 'card soft', style: { marginTop: '10px' } }, h('b', null, 'Lời giải: '), h('span', { style: { whiteSpace: 'pre-wrap' } }, it.explanation)) : null);
}

async function report(attemptId, it) {
  const t = h('textarea', { placeholder: 'Ví dụ: Câu này có hai đáp án đúng / đề bị lỗi chính tả…' });
  const ok = await modal(`Báo lỗi câu ${it.no}`, field('Em thấy câu này có vấn đề gì?', t), [{ label: 'Hủy', cls: 'sec', value: false },
    { label: 'Gửi cho thầy cô', onClick: async () => { await post(`/api/student/attempts/${attemptId}/report`, { questionId: it.qid, message: t.value }); return true; } }]);
  if (ok) toast('Đã gửi. Cảm ơn em!', 'ok');
}
