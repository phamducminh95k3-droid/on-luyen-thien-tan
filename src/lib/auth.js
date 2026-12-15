const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const config = require('../config');
const { q } = require('../db');
const { HttpError, forbidden } = require('./http');
const settings = require('./settings');

const COOKIE = 'olt_token';
// Thời hạn phiên không hoạt động: học sinh 8 giờ (không bao giờ hết giữa bài làm), GV/Admin 2 giờ
const TTL = { student: 8 * 3600, teacher: 2 * 3600, admin: 2 * 3600 };

const hashPassword = (p) => bcrypt.hash(p, 10);
const checkPassword = (p, h) => bcrypt.compare(p || '', h || '');

function passwordProblem(p, role) {
  if (typeof p !== 'string') return 'Mật khẩu không hợp lệ.';
  if (role === 'student') return p.length >= 6 ? null : 'Mật khẩu phải có ít nhất 6 ký tự.';
  if (p.length < 8 || !/[A-Za-zÀ-ỹ]/.test(p) || !/\d/.test(p)) return 'Mật khẩu phải có ít nhất 8 ký tự, gồm cả chữ và số.';
  return null;
}

function issue(res, user) {
  const ttl = TTL[user.role] || 7200;
  const token = jwt.sign({ uid: user.id, tv: user.token_version, r: user.role }, config.jwtSecret, { expiresIn: ttl });
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: config.isProd, maxAge: ttl * 1000, path: '/' });
}
const clear = (res) => res.clearCookie(COOKIE, { path: '/' });

// Bộ nhớ đệm ngắn để không truy vấn CSDL mỗi yêu cầu
const userCache = new Map();
const cacheUser = (u) => userCache.set(u.id, { u, at: Date.now() });
const dropUser = (id) => userCache.delete(id);

async function loadUser(id) {
  const c = userCache.get(id);
  if (c && Date.now() - c.at < 10000) return c.u;
  const { rows } = await q(
    `SELECT u.id, u.username, u.full_name, u.role, u.status, u.must_change_password, u.token_version,
            u.class_id, u.deleted_at, u.last_seen_at, c.name AS class_name, c.grade
       FROM users u LEFT JOIN classes c ON c.id = u.class_id WHERE u.id = $1`, [id]);
  const u = rows[0] || null;
  if (u) cacheUser(u);
  return u;
}

/** Gắn req.user nếu có phiên hợp lệ; gia hạn phiên trượt. Không chặn. */
async function session(req, res, next) {
  const token = req.cookies && req.cookies[COOKIE];
  if (!token) return next();
  try {
    const p = jwt.verify(token, config.jwtSecret);
    const u = await loadUser(p.uid);
    if (!u || u.deleted_at || u.status === 'locked' || u.token_version !== p.tv) { clear(res); return next(); }
    req.user = u;
    // Gia hạn khi đã qua 10 phút kể từ lúc cấp
    if (Date.now() / 1000 - p.iat > 600) issue(res, u);
    if (!u.last_seen_at || Date.now() - new Date(u.last_seen_at).getTime() > 60000) {
      u.last_seen_at = new Date();
      q('UPDATE users SET last_seen_at = now() WHERE id = $1', [u.id]).catch(() => {});
    }
  } catch (_) { clear(res); }
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) return next(new HttpError(401, 'Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.'));
  if (req.user.status === 'pending') return next(forbidden('Tài khoản của em đang chờ thầy cô duyệt.'));
  if (req.user.must_change_password) return next(new HttpError(428, 'Bạn cần đổi mật khẩu trước khi tiếp tục.'));
  next();
}
const requireRole = (...roles) => (req, res, next) =>
  requireAuth(req, res, (err) => {
    if (err) return next(err);
    if (!roles.includes(req.user.role)) return next(forbidden());
    next();
  });

/** Chống CSRF: mọi yêu cầu thay đổi dữ liệu phải có header do ứng dụng tự gắn */
function csrf(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.path.startsWith('/api/cron/')) return next();
  if (req.get('x-requested-with') !== 'olt') return next(forbidden('Yêu cầu không hợp lệ.'));
  next();
}

/** Chế độ bảo trì: chặn mọi người trừ Admin */
async function maintenance(req, res, next) {
  try {
    if (!req.path.startsWith('/api/') || /^\/api\/(ping|health|public|auth|cron)/.test(req.path)) return next();
    const m = await settings.get('maintenance');
    if (m && m.on && !(req.user && req.user.role === 'admin')) {
      return res.status(503).json({ error: m.message || 'Hệ thống đang bảo trì.', maintenance: true, until: m.until });
    }
    next();
  } catch (e) { next(e); }
}

/** Kiểm tra giáo viên có phụ trách lớp không (Admin luôn có) */
async function canAccessClass(user, classId) {
  if (user.role === 'admin') return true;
  if (user.role !== 'teacher') return false;
  const { rows } = await q('SELECT 1 FROM teacher_classes WHERE teacher_id = $1 AND class_id = $2', [user.id, classId]);
  return rows.length > 0;
}
async function assertClass(user, classId) {
  if (!(await canAccessClass(user, classId))) throw forbidden('Bạn không phụ trách lớp này.');
}

module.exports = {
  COOKIE, hashPassword, checkPassword, passwordProblem, issue, clear, session, requireAuth, requireRole,
  csrf, maintenance, canAccessClass, assertClass, dropUser, loadUser,
};
