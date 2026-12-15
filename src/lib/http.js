class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}
const bad = (msg, extra) => new HttpError(400, msg, extra);
const forbidden = (msg = 'Bạn không có quyền thực hiện thao tác này.') => new HttpError(403, msg);
const notFound = (msg = 'Không tìm thấy dữ liệu.') => new HttpError(404, msg);
const conflict = (msg, extra) => new HttpError(409, msg, extra);

/** Bọc route async để lỗi đi vào middleware xử lý lỗi chung */
const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/** Kiểm tra đầu vào gọn: lấy chuỗi đã cắt khoảng trắng */
function str(v, { name, max = 500, required = false } = {}) {
  const s = (v ?? '').toString().trim();
  if (required && !s) throw bad(`Vui lòng nhập ${name}.`);
  if (s.length > max) throw bad(`${name} quá dài (tối đa ${max} ký tự).`);
  return s;
}
function int(v, { name, min = -Infinity, max = Infinity, def } = {}) {
  if ((v === undefined || v === null || v === '') && def !== undefined) return def;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw bad(`${name} không hợp lệ.`);
  return n;
}
function num(v, { name, min = -Infinity, max = Infinity, def } = {}) {
  if ((v === undefined || v === null || v === '') && def !== undefined) return def;
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw bad(`${name} không hợp lệ.`);
  return n;
}
function oneOf(v, list, { name, def } = {}) {
  if ((v === undefined || v === null || v === '') && def !== undefined) return def;
  if (!list.includes(v)) throw bad(`${name} không hợp lệ.`);
  return v;
}
const isUuid = (s) => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
function uuid(v, name = 'Mã') { if (!isUuid(v)) throw bad(`${name} không hợp lệ.`); return v; }

module.exports = { HttpError, bad, forbidden, notFound, conflict, ah, str, int, num, oneOf, uuid, isUuid };
