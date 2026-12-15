// Tiện ích giao diện: tạo phần tử, thông báo, hộp thoại, định dạng, biểu đồ
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v; // CHỈ dùng với chuỗi do mã tự tạo (SVG), không dùng với dữ liệu người dùng
    else if (k === 'value') el.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'selected' || k === 'multiple' || k === 'required') el[k] = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, kids);
  return el;
}
function append(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k === null || k === undefined || k === false) continue;
    el.appendChild(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}
export const $ = (s, r = document) => r.querySelector(s);
export function clear(el, ...kids) { el.replaceChildren(); append(el, kids); return el; }

export function toast(msg, type = '') {
  const t = h('div', { class: `toast ${type}`, role: 'status' }, msg);
  document.getElementById('toasts').appendChild(t);
  setTimeout(() => t.remove(), type === 'bad' ? 6000 : 3500);
}
export const errToast = (e) => toast(e.message || 'Đã có lỗi xảy ra.', 'bad');

/** Hộp thoại: content là phần tử; buttons [{label, cls, value, onClick}] → Promise(value) */
export function modal(title, content, buttons = [{ label: 'Đóng', cls: 'sec', value: null }], opts = {}) {
  return new Promise((resolve) => {
    const prev = document.activeElement;
    const close = (v) => { bg.remove(); document.removeEventListener('keydown', esc); if (prev && prev.focus) prev.focus(); resolve(v); };
    const esc = (e) => { if (e.key === 'Escape' && !opts.locked) close(null); };
    const acts = h('div', { class: 'actions' }, buttons.map((b) => h('button', { class: `btn ${b.cls || ''}`, type: 'button', onclick: async (ev) => {
      if (b.onClick) { ev.target.disabled = true; try { const r = await b.onClick(); if (r === false) { ev.target.disabled = false; return; } close(r === undefined ? b.value : r); } catch (e) { errToast(e); ev.target.disabled = false; } }
      else close(b.value);
    } }, b.label)));
    const box = h('div', { class: `modal ${opts.wide ? 'wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, h('h2', null, title), content, acts);
    const bg = h('div', { class: 'modal-bg', onclick: (e) => { if (e.target === bg && !opts.locked) close(null); } }, box);
    document.body.appendChild(bg);
    document.addEventListener('keydown', esc);
    setTimeout(() => { const f = box.querySelector('input,select,textarea') || acts.lastChild; if (f) f.focus(); }, 30);
  });
}
export const confirmBox = (title, text, okLabel = 'Đồng ý', danger = false) =>
  modal(title, h('p', null, text), [{ label: 'Hủy', cls: 'sec', value: false }, { label: okLabel, cls: danger ? 'danger' : '', value: true }]);
export const alertBox = (title, content) => modal(title, typeof content === 'string' ? h('p', null, content) : content, [{ label: 'Đã hiểu', value: true }]);

/** Ô nhập kèm nhãn */
export function field(label, input, hint) {
  return h('label', { class: 'f' }, h('span', null, label), input, hint ? h('em', null, hint) : null);
}
export function select(options, value, attrs = {}) {
  return h('select', attrs, options.map((o) => { const [v, t] = Array.isArray(o) ? o : [o, o]; return h('option', { value: v, selected: String(v) === String(value) }, t); }));
}
export function pwInput(attrs = {}) {
  const i = h('input', { type: 'password', autocomplete: 'current-password', ...attrs });
  const b = h('button', { type: 'button', class: 'btn ghost sm', 'aria-label': 'Hiện mật khẩu', onclick: () => { i.type = i.type === 'password' ? 'text' : 'password'; b.textContent = i.type === 'password' ? 'Hiện' : 'Ẩn'; } }, 'Hiện');
  const w = h('div', { class: 'pw-wrap' }, i, b); w.input = i; return w;
}

// ----- Định dạng (giờ Việt Nam, dấu phẩy thập phân) -----
const TZ = 'Asia/Ho_Chi_Minh';
export const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('vi-VN', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' }) : '');
export const fmtTime = (d) => (d ? new Date(d).toLocaleString('vi-VN', { timeZone: TZ, hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' }) : '');
export const fmtNum = (n, d = 2) => (n === null || n === undefined || Number.isNaN(n) ? '–' : Number(n).toLocaleString('vi-VN', { maximumFractionDigits: d }));
export const fmtPct = (x) => (x === null || x === undefined ? '–' : `${Math.round(x * 100)}%`);
export const fmtBytes = (b) => (b > 1048576 ? `${fmtNum(b / 1048576, 1)} MB` : `${fmtNum(b / 1024, 0)} KB`);
/** Date → giá trị cho input datetime-local (giờ máy) */
export function toLocalInput(d) {
  const x = new Date(d); const p = (n) => String(n).padStart(2, '0');
  return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}T${p(x.getHours())}:${p(x.getMinutes())}`;
}
export const TYPE_LABEL = { mcq: 'Nhiều lựa chọn', tf: 'Đúng – Sai', short: 'Trả lời ngắn', essay: 'Tự luận' };
export const LEVEL_LABEL = { NB: 'Nhận biết', TH: 'Thông hiểu', VD: 'Vận dụng' };
export const RANK_COLOR = { 'Tốt': '#16A34A', 'Khá': '#E84A8A', 'Đạt': '#D97706', 'Chưa đạt': '#9CA3AF' };

// Hình minh họa tự vẽ cho trạng thái rỗng
const EMPTY_SVG = `<svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="54" fill="#FDE3EE"/><rect x="34" y="30" width="52" height="64" rx="8" fill="#fff" stroke="#E84A8A" stroke-width="3"/><path d="M44 48h32M44 60h32M44 72h20" stroke="#F9A8C8" stroke-width="4" stroke-linecap="round"/><circle cx="84" cy="84" r="14" fill="#E84A8A"/><path d="M78 84h12" stroke="#fff" stroke-width="4" stroke-linecap="round"/></svg>`;
export function empty(title, text, action) {
  return h('div', { class: 'empty' }, h('div', { html: EMPTY_SVG }), h('b', null, title), text ? h('div', null, text) : null, action ? h('div', { style: { marginTop: '14px' } }, action) : null);
}
export const spinner = () => h('div', { class: 'spinner', role: 'status', 'aria-label': 'Đang tải' });

/** Biểu đồ cột SVG đơn giản (tự vẽ, không thư viện) */
export function barChart(labels, values, { height = 220, color = '#E84A8A', fmt = (v) => v } = {}) {
  const W = 640; const H = height; const pad = { l: 34, r: 10, t: 22, b: 34 };
  const max = Math.max(1, ...values);
  const bw = (W - pad.l - pad.r) / labels.length;
  const y = (v) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img">`;
  for (let i = 0; i <= 4; i++) { const v = (max * i) / 4; s += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}" stroke="#F3E4EB"/><text x="${pad.l - 6}" y="${y(v) + 4}" text-anchor="end">${Math.round(v * 10) / 10}</text>`; }
  values.forEach((v, i) => {
    const x = pad.l + i * bw + bw * 0.15; const w = bw * 0.7;
    s += `<rect x="${x}" y="${y(v)}" width="${w}" height="${Math.max(0, H - pad.b - y(v))}" rx="5" fill="${color}"/>`;
    if (v) s += `<text x="${x + w / 2}" y="${y(v) - 6}" text-anchor="middle" style="font-weight:700;fill:#2D2D3A">${esc(fmt(v))}</text>`;
    s += `<text x="${x + w / 2}" y="${H - pad.b + 18}" text-anchor="middle">${esc(labels[i])}</text>`;
  });
  return h('div', { class: 'chart', html: s + '</svg>' });
}
export function hbars(rows) { // [{label, value(0..1), text}]
  return h('div', null, rows.map((r) => h('div', { class: 'hbar' }, h('span', null, r.label),
    h('div', { class: 'track' }, h('div', { class: 'fill', style: { width: `${Math.round((r.value || 0) * 100)}%`, background: r.color || '' } })), h('b', { class: 'right' }, r.text))));
}
export function stackBar(parts) { // [{label, count, color}]
  const total = parts.reduce((s, p) => s + p.count, 0);
  if (!total) return h('div', { class: 'stack' });
  return h('div', null, h('div', { class: 'stack' }, parts.filter((p) => p.count).map((p) => h('div', { style: { width: `${(p.count / total) * 100}%`, background: p.color }, title: `${p.label}: ${p.count}` }, `${p.count}`))),
    h('div', { class: 'legend' }, parts.map((p) => h('span', null, h('i', { style: { background: p.color, borderColor: p.color } }), `${p.label}: ${p.count} (${Math.round((p.count / total) * 100)}%)`))));
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function tabs(items, active, onPick) {
  return h('div', { class: 'tabs', role: 'tablist' }, items.map(([k, label]) => h('button', { class: k === active ? 'on' : '', role: 'tab', 'aria-selected': k === active ? 'true' : 'false', onclick: () => onPick(k) }, label)));
}
export function table(headers, rows) {
  return h('div', { class: 'table-wrap' }, h('table', null, h('thead', null, h('tr', null, headers.map((x) => h('th', null, x)))), h('tbody', null, rows)));
}
export function copyText(text) {
  if (navigator.clipboard) return navigator.clipboard.writeText(text).then(() => toast('Đã chép.', 'ok'));
  const t = h('textarea', { value: text }); document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); toast('Đã chép.', 'ok');
}
export function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (crypto.getRandomValues(new Uint8Array(1))[0] % 16); return (c === 'x' ? r : (r & 3) | 8).toString(16); });
}
export const store = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (_) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (_) { return false; } },
  del(k) { try { localStorage.removeItem(k); } catch (_) { /* bỏ qua */ } },
};
