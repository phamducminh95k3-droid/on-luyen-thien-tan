// Gọi API: luôn kèm header chống CSRF; lỗi trả về dạng Error có .status, .data
export class ApiError extends Error {
  constructor(status, data) { super((data && data.error) || `Lỗi ${status}`); this.status = status; this.data = data || {}; }
}
const listeners = { auth: [], password: [], maintenance: [] };
export const on = (ev, fn) => listeners[ev].push(fn);
const emit = (ev, x) => listeners[ev].forEach((f) => f(x));

export async function api(method, url, body, opts = {}) {
  const headers = { 'X-Requested-With': 'olt' };
  let payload;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  let res;
  try { res = await fetch(url, { method, headers, body: payload, credentials: 'same-origin', signal: opts.signal }); }
  catch (e) { const err = new ApiError(0, { error: 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.' }); err.network = true; throw err; }
  if (opts.raw) { if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => ({}))); return res; }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && !opts.quiet) emit('auth');
    if (res.status === 428) emit('password');
    if (res.status === 503 && data.maintenance) emit('maintenance', data);
    throw new ApiError(res.status, data);
  }
  return data;
}
export const get = (u, o) => api('GET', u, undefined, o);
export const post = (u, b, o) => api('POST', u, b === undefined ? {} : b, o);
export const put = (u, b) => api('PUT', u, b);
export const patch = (u, b, o) => api('PATCH', u, b, o);
export const del = (u, b) => api('DELETE', u, b || {});

/** Tải tệp từ API về máy (Excel, bản sao lưu) */
export async function download(url, fallbackName) {
  const res = await api('GET', url, undefined, { raw: true });
  const blob = await res.blob();
  const cd = res.headers.get('Content-Disposition') || '';
  const m = cd.match(/filename="?([^";]+)"?/);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = m ? m[1] : fallbackName;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
export async function upload(url, file, fields = {}) {
  const f = new FormData(); f.append('file', file);
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return api('POST', url, f);
}
