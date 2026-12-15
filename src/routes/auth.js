const express = require('express');
const rateLimit = require('express-rate-limit');
const { q, tx } = require('../db');
const { ah, bad, str, oneOf, uuid, HttpError } = require('../lib/http');
const A = require('../lib/auth');
const { audit } = require('../lib/audit');
const settings = require('../lib/settings');
const { stripDiacritics } = require('../lib/scoring');

const r = express.Router();
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Bạn thử quá nhiều lần. Vui lòng đợi 15 phút.' } });

function publicUser(u) {
  return { id: u.id, username: u.username, fullName: u.full_name, role: u.role, status: u.status,
    mustChangePassword: u.must_change_password, classId: u.class_id, className: u.class_name || null, grade: u.grade || null };
}

r.post('/login', limiter, ah(async (req, res) => {
  const username = str(req.body.username, { name: 'tài khoản', required: true, max: 60 });
  const password = (req.body.password || '').toString();
  const { rows } = await q(`SELECT * FROM users WHERE lower(username) = lower($1) AND deleted_at IS NULL`, [username]);
  const u = rows[0];
  const fail = 'Tài khoản hoặc mật khẩu chưa đúng.';
  if (!u) throw bad(fail);
  if (u.locked_until && new Date(u.locked_until) > new Date()) {
    const mins = Math.ceil((new Date(u.locked_until) - Date.now()) / 60000);
    throw bad(`Tài khoản tạm khóa do nhập sai nhiều lần. Thử lại sau ${mins} phút.`);
  }
  if (!(await A.checkPassword(password, u.password_hash))) {
    const n = u.failed_logins + 1;
    if (n >= 5) {
      await q(`UPDATE users SET failed_logins = 0, locked_until = now() + interval '15 minutes' WHERE id = $1`, [u.id]);
      await audit({ ...req, user: u }, 'khoa_tam_do_sai_mat_khau', { type: 'user', id: u.id });
      throw bad('Nhập sai 5 lần. Tài khoản bị khóa tạm 15 phút.');
    }
    await q('UPDATE users SET failed_logins = $2 WHERE id = $1', [u.id, n]);
    await audit({ ...req, user: u }, 'dang_nhap_that_bai', { type: 'user', id: u.id });
    throw bad(fail);
  }
  if (u.status === 'locked') throw bad('Tài khoản đã bị khóa. Vui lòng liên hệ thầy cô hoặc quản trị.');
  await q('UPDATE users SET failed_logins = 0, locked_until = NULL, last_login_at = now(), last_seen_at = now() WHERE id = $1', [u.id]);
  A.dropUser(u.id);
  const full = await A.loadUser(u.id);
  A.issue(res, full);
  await audit({ ...req, user: full }, 'dang_nhap', { type: 'user', id: u.id });
  res.json({ user: publicUser(full) });
}));

r.post('/logout', ah(async (req, res) => { A.clear(res); res.json({ ok: true }); }));

r.post('/logout-all', ah(async (req, res) => {
  if (!req.user) throw new HttpError(401, 'Chưa đăng nhập.');
  await q('UPDATE users SET token_version = token_version + 1 WHERE id = $1', [req.user.id]);
  A.dropUser(req.user.id); A.clear(res);
  await audit(req, 'dang_xuat_moi_thiet_bi', { type: 'user', id: req.user.id });
  res.json({ ok: true });
}));

r.get('/me', ah(async (req, res) => {
  if (!req.user) return res.json({ user: null });
  res.json({ user: publicUser(req.user) });
}));

r.post('/change-password', ah(async (req, res) => {
  if (!req.user) throw new HttpError(401, 'Chưa đăng nhập.');
  const { rows } = await q('SELECT password_hash, role, token_version FROM users WHERE id = $1', [req.user.id]);
  if (!(await A.checkPassword(req.body.oldPassword, rows[0].password_hash))) throw bad('Mật khẩu hiện tại chưa đúng.');
  const np = (req.body.newPassword || '').toString();
  const p = A.passwordProblem(np, rows[0].role);
  if (p) throw bad(p);
  if (np === req.body.oldPassword) throw bad('Mật khẩu mới phải khác mật khẩu cũ.');
  await q('UPDATE users SET password_hash = $2, must_change_password = false, token_version = token_version + 1 WHERE id = $1',
    [req.user.id, await A.hashPassword(np)]);
  A.dropUser(req.user.id);
  const u = await A.loadUser(req.user.id);
  A.issue(res, u);
  await audit(req, 'doi_mat_khau', { type: 'user', id: u.id });
  res.json({ user: publicUser(u) });
}));

// ---------- Học sinh tự đăng ký bằng mã lớp (C02) ----------
r.post('/register', limiter, ah(async (req, res) => {
  const fullName = str(req.body.fullName, { name: 'họ và tên', required: true, max: 80 }).replace(/\s+/g, ' ');
  if (fullName.split(' ').length < 2) throw bad('Vui lòng nhập đầy đủ họ và tên.');
  const d = Number(req.body.day); const m = Number(req.body.month); const y = Number(req.body.year);
  const dob = new Date(Date.UTC(y, m - 1, d));
  if (!y || dob.getUTCDate() !== d || dob.getUTCMonth() !== m - 1 || y < 2005 || y > new Date().getFullYear() - 8) throw bad('Ngày sinh không hợp lệ.');
  const gender = oneOf(req.body.gender, ['nam', 'nu'], { name: 'Giới tính' });
  const classId = uuid(req.body.classId, 'Lớp');
  const joinCode = (req.body.joinCode || '').toString().trim();
  const password = (req.body.password || '').toString();
  const p = A.passwordProblem(password, 'student');
  if (p) throw bad(p);
  if (req.body.agree !== true) throw bad('Em cần đọc và đồng ý với thông báo về dữ liệu cá nhân.');

  const testMode = await settings.isTestMode();
  const out = await tx(async (c) => {
    const { rows: cr } = await c.query(
      `SELECT c.*, y.is_current FROM classes c JOIN school_years y ON y.id = c.school_year_id
        WHERE c.id = $1 AND c.deleted_at IS NULL FOR UPDATE OF c`, [classId]);
    const cls = cr[0];
    if (!cls || !cls.is_current) throw bad('Lớp không hợp lệ.');
    if (!cls.reg_open) throw bad('Lớp này đang khóa đăng ký. Em hãy hỏi giáo viên chủ nhiệm.');
    if (cls.reg_deadline && new Date(cls.reg_deadline) < new Date()) throw bad('Đã hết hạn đăng ký của lớp này.');
    if (!cls.join_code_hash || !(await A.checkPassword(joinCode, cls.join_code_hash))) throw bad('Mã lớp chưa đúng.');
    const norm = stripDiacritics(fullName).toLowerCase();
    const { rows: dup } = await c.query(
      `SELECT full_name FROM users WHERE class_id = $1 AND dob = $2 AND deleted_at IS NULL AND role = 'student'`,
      [classId, dob.toISOString().slice(0, 10)]);
    if (dup.some((x) => stripDiacritics(x.full_name).toLowerCase() === norm)) {
      throw bad('Em đã có tài khoản trong lớp này. Nếu quên mật khẩu, hãy nhờ thầy cô đặt lại.');
    }
    const no = cls.next_student_no;
    const username = `${cls.name}-${String(no).padStart(3, '0')}`;
    await c.query('UPDATE classes SET next_student_no = next_student_no + 1 WHERE id = $1', [classId]);
    const { rows } = await c.query(
      `INSERT INTO users(username, full_name, role, password_hash, status, dob, gender, class_id, student_no, is_test)
       VALUES ($1,$2,'student',$3,$4,$5,$6,$7,$8,$9) RETURNING id, username, status`,
      [username, fullName, await A.hashPassword(password), cls.need_approval ? 'pending' : 'active',
        dob.toISOString().slice(0, 10), gender, classId, no, testMode]);
    return rows[0];
  });
  await audit({ ...req, user: { id: out.id, username: out.username, role: 'student' } }, 'hoc_sinh_dang_ky', { type: 'user', id: out.id });
  res.json({ username: out.username, pending: out.status === 'pending' });
}));

module.exports = { router: r, publicUser };
