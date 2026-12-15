// Năm học, lớp, giáo viên, học sinh
const express = require('express');
const multer = require('multer');
const { q, tx } = require('../db');
const { ah, bad, notFound, forbidden, str, int, oneOf, uuid } = require('../lib/http');
const A = require('../lib/auth');
const { audit } = require('../lib/audit');
const settings = require('../lib/settings');
const { suggestUsername, validUsername, randomDigits } = require('../lib/text');
const { stripDiacritics } = require('../lib/scoring');
const excel = require('../lib/excel');
const config = require('../config');

const r = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
const admin = A.requireRole('admin');
const staff = A.requireRole('admin', 'teacher');

// ======================= NĂM HỌC =======================
r.get('/years', staff, ah(async (req, res) => {
  const { rows } = await q('SELECT * FROM school_years ORDER BY name DESC');
  res.json({ years: rows });
}));

r.post('/years', admin, ah(async (req, res) => {
  const name = str(req.body.name, { name: 'năm học', required: true, max: 20 });
  if (!/^\d{4}-\d{4}$/.test(name) || Number(name.slice(5)) !== Number(name.slice(0, 4)) + 1) throw bad('Năm học có dạng 2026-2027.');
  const testMode = await settings.isTestMode();
  const row = await tx(async (c) => {
    const { rows: ex } = await c.query('SELECT count(*)::int AS n FROM school_years');
    const { rows } = await c.query('INSERT INTO school_years(name, is_current, is_test) VALUES ($1,$2,$3) RETURNING *',
      [name, ex[0].n === 0, testMode]);
    return rows[0];
  }).catch((e) => { if (e.code === '23505') throw bad('Năm học đã tồn tại.'); throw e; });
  await audit(req, 'tao_nam_hoc', { type: 'school_year', id: row.id, after: row });
  res.json({ year: row });
}));

r.post('/years/:id/current', admin, ah(async (req, res) => {
  const id = uuid(req.params.id);
  await tx(async (c) => {
    await c.query('UPDATE school_years SET is_current = false');
    const { rowCount } = await c.query('UPDATE school_years SET is_current = true, archived = false WHERE id = $1', [id]);
    if (!rowCount) throw notFound();
  });
  await audit(req, 'dat_nam_hoc_hien_hanh', { type: 'school_year', id });
  res.json({ ok: true });
}));

r.post('/years/:id/archive', admin, ah(async (req, res) => {
  const id = uuid(req.params.id);
  const { rows } = await q('UPDATE school_years SET archived = $2 WHERE id = $1 AND NOT is_current RETURNING *', [id, req.body.archived !== false]);
  if (!rows[0]) throw bad('Không lưu trữ được năm học hiện hành.');
  await audit(req, 'luu_tru_nam_hoc', { type: 'school_year', id, after: { archived: rows[0].archived } });
  res.json({ year: rows[0] });
}));

// ======================= LỚP =======================
async function classList(user, yearId) {
  const params = [];
  let where = 'c.deleted_at IS NULL';
  if (yearId) { params.push(yearId); where += ` AND c.school_year_id = $${params.length}`; } else where += ' AND y.is_current';
  if (user.role === 'teacher') { params.push(user.id); where += ` AND EXISTS (SELECT 1 FROM teacher_classes t WHERE t.class_id = c.id AND t.teacher_id = $${params.length})`; }
  const { rows } = await q(
    `SELECT c.id, c.name, c.grade, c.school_year_id, y.name AS year_name, c.reg_open, c.reg_deadline, c.need_approval,
            (c.join_code_hash IS NOT NULL) AS has_join_code,
            (SELECT count(*) FROM users u WHERE u.class_id = c.id AND u.deleted_at IS NULL AND u.status <> 'pending')::int AS students,
            (SELECT count(*) FROM users u WHERE u.class_id = c.id AND u.deleted_at IS NULL AND u.status = 'pending')::int AS pending,
            COALESCE((SELECT json_agg(json_build_object('id', t.id, 'fullName', t.full_name) ORDER BY t.full_name)
               FROM teacher_classes tc JOIN users t ON t.id = tc.teacher_id WHERE tc.class_id = c.id AND t.deleted_at IS NULL), '[]') AS teachers
       FROM classes c JOIN school_years y ON y.id = c.school_year_id
      WHERE ${where} ORDER BY c.grade, c.name`, params);
  return rows;
}

r.get('/classes', staff, ah(async (req, res) => {
  const yearId = req.query.yearId ? uuid(req.query.yearId) : null;
  res.json({ classes: await classList(req.user, yearId) });
}));

async function insertClass(c, yearId, name, joinCode, testMode) {
  const m = name.match(/^([6-9])[A-Z0-9]{1,3}$/);
  if (!m) throw bad(`Tên lớp "${name}" không hợp lệ (ví dụ 6A, 7B, 9C).`);
  const hash = joinCode ? await A.hashPassword(joinCode) : null;
  const { rows } = await c.query(
    `INSERT INTO classes(school_year_id, name, grade, join_code_hash, is_test) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (school_year_id, name) DO NOTHING RETURNING id, name`, [yearId, name, Number(m[1]), hash, testMode]);
  return rows[0];
}

r.post('/classes', admin, ah(async (req, res) => {
  const yearId = uuid(req.body.yearId, 'Năm học');
  const name = str(req.body.name, { name: 'tên lớp', required: true, max: 5 }).toUpperCase();
  const joinCode = str(req.body.joinCode, { name: 'mã lớp', max: 40 }) || `${name}@123`;
  const testMode = await settings.isTestMode();
  const row = await tx((c) => insertClass(c, yearId, name, joinCode, testMode));
  if (!row) throw bad('Lớp đã tồn tại trong năm học này.');
  await audit(req, 'tao_lop', { type: 'class', id: row.id, after: { name } });
  res.json({ class: row });
}));

// Tạo nhanh 12 lớp 6A–9C (mã lớp mặc định TÊN LỚP@123) — chỉ khi Admin bấm
r.post('/classes/quick', admin, ah(async (req, res) => {
  const yearId = uuid(req.body.yearId, 'Năm học');
  const letters = (req.body.letters || 'ABC').toString().toUpperCase().replace(/[^A-Z]/g, '').slice(0, 8) || 'ABC';
  const testMode = await settings.isTestMode();
  const created = await tx(async (c) => {
    const out = [];
    for (const g of [6, 7, 8, 9]) for (const L of letters) {
      const row = await insertClass(c, yearId, `${g}${L}`, `${g}${L}@123`, testMode);
      if (row) out.push(row.name);
    }
    return out;
  });
  await audit(req, 'tao_nhanh_lop', { type: 'school_year', id: yearId, after: { created } });
  res.json({ created });
}));

r.put('/classes/:id', staff, ah(async (req, res) => {
  const id = uuid(req.params.id);
  await A.assertClass(req.user, id);
  const sets = []; const params = [id];
  const add = (sql, v) => { params.push(v); sets.push(`${sql} = $${params.length}`); };
  if (req.body.joinCode !== undefined) {
    const jc = str(req.body.joinCode, { name: 'mã lớp', max: 40 });
    if (jc.length < 4) throw bad('Mã lớp cần ít nhất 4 ký tự.');
    add('join_code_hash', await A.hashPassword(jc));
  }
  if (req.body.regOpen !== undefined) add('reg_open', !!req.body.regOpen);
  if (req.body.needApproval !== undefined) add('need_approval', !!req.body.needApproval);
  if (req.body.regDeadline !== undefined) add('reg_deadline', req.body.regDeadline ? new Date(req.body.regDeadline) : null);
  if (!sets.length) throw bad('Không có thay đổi.');
  await q(`UPDATE classes SET ${sets.join(', ')} WHERE id = $1 AND deleted_at IS NULL`, params);
  await audit(req, 'sua_cai_dat_lop', { type: 'class', id, after: { ...req.body, joinCode: req.body.joinCode ? '(đã đổi)' : undefined } });
  res.json({ ok: true });
}));

r.put('/classes/:id/teachers', admin, ah(async (req, res) => {
  const id = uuid(req.params.id);
  const ids = Array.isArray(req.body.teacherIds) ? req.body.teacherIds.map((x) => uuid(x)) : [];
  await tx(async (c) => {
    await c.query('DELETE FROM teacher_classes WHERE class_id = $1', [id]);
    for (const t of ids) await c.query('INSERT INTO teacher_classes(teacher_id, class_id) VALUES ($1,$2)', [t, id]);
  });
  await audit(req, 'phan_cong_giao_vien', { type: 'class', id, after: { teacherIds: ids } });
  res.json({ ok: true });
}));

r.delete('/classes/:id', admin, ah(async (req, res) => {
  const id = uuid(req.params.id);
  const { rows } = await q('UPDATE classes SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL RETURNING name', [id]);
  if (!rows[0]) throw notFound();
  await audit(req, 'xoa_lop', { type: 'class', id, before: rows[0] });
  res.json({ ok: true });
}));

// ======================= GIÁO VIÊN / QUẢN TRỊ =======================
r.get('/staff', admin, ah(async (req, res) => {
  const { rows } = await q(
    `SELECT u.id, u.username, u.full_name, u.role, u.status, u.must_change_password, u.last_login_at,
            COALESCE((SELECT json_agg(c.name ORDER BY c.name) FROM teacher_classes tc JOIN classes c ON c.id = tc.class_id
                      JOIN school_years y ON y.id = c.school_year_id WHERE tc.teacher_id = u.id AND y.is_current AND c.deleted_at IS NULL), '[]') AS classes
       FROM users u WHERE u.role IN ('admin','teacher') AND u.deleted_at IS NULL ORDER BY u.role, u.full_name`);
  res.json({ staff: rows });
}));

r.get('/staff/suggest-username', admin, ah(async (req, res) => {
  res.json({ username: suggestUsername((req.query.name || '').toString()) });
}));

r.post('/staff', admin, ah(async (req, res) => {
  const fullName = str(req.body.fullName, { name: 'họ tên', required: true, max: 80 });
  const username = str(req.body.username, { name: 'tên đăng nhập', required: true, max: 40 }).toLowerCase();
  const role = oneOf(req.body.role, ['teacher', 'admin'], { name: 'Vai trò', def: 'teacher' });
  if (!validUsername(username)) throw bad('Tên đăng nhập chỉ gồm chữ không dấu, số, dấu chấm, gạch (3–40 ký tự).');
  const pw = (req.body.password || config.teacherInitialPassword).toString();
  const testMode = await settings.isTestMode();
  const { rows } = await q(
    `INSERT INTO users(username, full_name, role, password_hash, must_change_password, created_by, is_test)
     VALUES ($1,$2,$3,$4,true,$5,$6) RETURNING id, username, full_name, role`,
    [username, fullName, role, await A.hashPassword(pw), req.user.id, testMode && role !== 'admin'])
    .catch((e) => { if (e.code === '23505') throw bad('Tên đăng nhập đã được dùng.'); throw e; });
  await audit(req, 'tao_tai_khoan', { type: 'user', id: rows[0].id, after: rows[0] });
  res.json({ user: rows[0], initialPassword: pw });
}));

// ======================= HỌC SINH =======================
async function getStudent(id) {
  const { rows } = await q(`SELECT u.*, c.name AS class_name FROM users u LEFT JOIN classes c ON c.id = u.class_id
                             WHERE u.id = $1 AND u.role = 'student'`, [id]);
  if (!rows[0]) throw notFound('Không tìm thấy học sinh.');
  return rows[0];
}
async function assertUserAccess(req, u) {
  if (u.role === 'student') return A.assertClass(req.user, u.class_id);
  if (req.user.role !== 'admin') throw forbidden();
}

r.get('/classes/:id/students', staff, ah(async (req, res) => {
  const id = uuid(req.params.id);
  await A.assertClass(req.user, id);
  const { rows } = await q(
    `SELECT id, username, full_name, dob, gender, status, student_no, last_login_at, created_at
       FROM users WHERE class_id = $1 AND role = 'student' AND deleted_at IS NULL ORDER BY student_no`, [id]);
  res.json({ students: rows });
}));

async function createStudent(c, cls, { fullName, dob, gender, password }, testMode, createdBy) {
  const no = cls.next_student_no++;
  await c.query('UPDATE classes SET next_student_no = $2 WHERE id = $1', [cls.id, cls.next_student_no]);
  const username = `${cls.name}-${String(no).padStart(3, '0')}`;
  const { rows } = await c.query(
    `INSERT INTO users(username, full_name, role, password_hash, must_change_password, dob, gender, class_id, student_no, is_test, created_by)
     VALUES ($1,$2,'student',$3,true,$4,$5,$6,$7,$8,$9) RETURNING id, username, full_name`,
    [username, fullName, await A.hashPassword(password), dob, gender, cls.id, no, testMode, createdBy]);
  return rows[0];
}

function parseDob(v) {
  if (v instanceof Date && !isNaN(v)) return v.toISOString().slice(0, 10);
  const s = (v || '').toString().trim();
  const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
  if (d.getUTCDate() !== +m[1]) return null;
  return d.toISOString().slice(0, 10);
}
function parseGender(v) {
  const s = stripDiacritics((v || '').toString()).toLowerCase().trim();
  if (s === 'nam') return 'nam';
  if (s === 'nu') return 'nu';
  return null;
}

// GV thêm 1 học sinh (mật khẩu tạm 6 số, buộc đổi khi đăng nhập)
r.post('/classes/:id/students', staff, ah(async (req, res) => {
  const id = uuid(req.params.id);
  await A.assertClass(req.user, id);
  const fullName = str(req.body.fullName, { name: 'họ và tên', required: true, max: 80 });
  const dob = parseDob(req.body.dob);
  if (!dob) throw bad('Ngày sinh có dạng ngày/tháng/năm, ví dụ 05/09/2013.');
  const gender = parseGender(req.body.gender);
  if (!gender) throw bad('Giới tính là Nam hoặc Nữ.');
  const pw = randomDigits(6);
  const testMode = await settings.isTestMode();
  const st = await tx(async (c) => {
    const { rows } = await c.query('SELECT * FROM classes WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
    if (!rows[0]) throw notFound();
    return createStudent(c, rows[0], { fullName, dob, gender, password: pw }, testMode, req.user.id);
  });
  await audit(req, 'them_hoc_sinh', { type: 'user', id: st.id, after: st });
  res.json({ student: st, tempPassword: pw });
}));

r.get('/students/template.xlsx', staff, ah(async (req, res) => {
  const buf = await excel.studentTemplate();
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="mau-danh-sach-hoc-sinh.xlsx"');
  res.send(buf);
}));

// Nhập danh sách lớp từ Excel: preview=true chỉ kiểm tra; ngược lại tạo tài khoản và trả về file mật khẩu tạm
r.post('/classes/:id/students/import', staff, upload.single('file'), ah(async (req, res) => {
  const id = uuid(req.params.id);
  await A.assertClass(req.user, id);
  if (!req.file) throw bad('Vui lòng chọn tệp Excel.');
  const rows = await excel.readStudentRows(req.file.buffer);
  const parsed = rows.map((r0) => {
    const errors = [];
    const fullName = (r0.fullName || '').toString().trim().replace(/\s+/g, ' ');
    if (!fullName || fullName.split(' ').length < 2) errors.push('Thiếu họ tên đầy đủ');
    const dob = parseDob(r0.dob); if (!dob) errors.push('Ngày sinh không hợp lệ (ngày/tháng/năm)');
    const gender = parseGender(r0.gender); if (!gender) errors.push('Giới tính phải là Nam hoặc Nữ');
    return { row: r0.row, fullName, dob, gender, errors };
  });
  const ok = parsed.filter((p) => !p.errors.length);
  if (req.query.preview === '1' || !ok.length) return res.json({ preview: parsed, valid: ok.length });
  const testMode = await settings.isTestMode();
  const created = await tx(async (c) => {
    const { rows: cr } = await c.query('SELECT * FROM classes WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
    if (!cr[0]) throw notFound();
    const out = [];
    for (const p of ok) {
      const pw = randomDigits(6);
      const st = await createStudent(c, cr[0], { ...p, password: pw }, testMode, req.user.id);
      out.push({ ...st, tempPassword: pw });
    }
    return out;
  });
  await audit(req, 'nhap_hoc_sinh_excel', { type: 'class', id, after: { count: created.length } });
  res.json({ created, skipped: parsed.length - ok.length });
}));

r.put('/students/:id', staff, ah(async (req, res) => {
  const u = await getStudent(uuid(req.params.id));
  await assertUserAccess(req, u);
  const fullName = str(req.body.fullName, { name: 'họ và tên', required: true, max: 80 });
  const dob = parseDob(req.body.dob); if (!dob) throw bad('Ngày sinh không hợp lệ.');
  const gender = parseGender(req.body.gender); if (!gender) throw bad('Giới tính không hợp lệ.');
  await q('UPDATE users SET full_name = $2, dob = $3, gender = $4 WHERE id = $1', [u.id, fullName, dob, gender]);
  A.dropUser(u.id);
  await audit(req, 'sua_hoc_sinh', { type: 'user', id: u.id, before: { fullName: u.full_name, dob: u.dob, gender: u.gender }, after: { fullName, dob, gender } });
  res.json({ ok: true });
}));

// Đặt lại mật khẩu (HS: 6 số tạm; GV/Admin: mật khẩu khởi tạo) — dùng chung cho mọi tài khoản
r.post('/users/:id/reset-password', staff, ah(async (req, res) => {
  const id = uuid(req.params.id);
  const { rows } = await q('SELECT * FROM users WHERE id = $1 AND deleted_at IS NULL', [id]);
  const u = rows[0]; if (!u) throw notFound();
  await assertUserAccess(req, u);
  const pw = u.role === 'student' ? randomDigits(6) : config.teacherInitialPassword;
  await q(`UPDATE users SET password_hash = $2, must_change_password = true, token_version = token_version + 1,
            failed_logins = 0, locked_until = NULL WHERE id = $1`, [id, await A.hashPassword(pw)]);
  A.dropUser(id);
  await audit(req, 'dat_lai_mat_khau', { type: 'user', id });
  res.json({ tempPassword: pw, username: u.username });
}));

r.post('/users/:id/status', staff, ah(async (req, res) => {
  const id = uuid(req.params.id);
  const status = oneOf(req.body.status, ['active', 'locked'], { name: 'Trạng thái' });
  const { rows } = await q('SELECT * FROM users WHERE id = $1 AND deleted_at IS NULL', [id]);
  const u = rows[0]; if (!u) throw notFound();
  await assertUserAccess(req, u);
  if (u.id === req.user.id) throw bad('Không thể tự khóa tài khoản của mình.');
  if (u.role === 'admin' && status === 'locked') {
    const { rows: n } = await q(`SELECT count(*)::int AS n FROM users WHERE role='admin' AND status='active' AND deleted_at IS NULL`);
    if (n[0].n <= 1) throw bad('Phải còn ít nhất 1 tài khoản quản trị hoạt động.');
  }
  await q('UPDATE users SET status = $2, token_version = token_version + 1 WHERE id = $1', [id, status]);
  A.dropUser(id);
  await audit(req, u.status === 'pending' ? 'duyet_hoc_sinh' : status === 'locked' ? 'khoa_tai_khoan' : 'mo_khoa_tai_khoan', { type: 'user', id });
  res.json({ ok: true });
}));

r.delete('/users/:id', staff, ah(async (req, res) => {
  const id = uuid(req.params.id);
  const { rows } = await q('SELECT * FROM users WHERE id = $1 AND deleted_at IS NULL', [id]);
  const u = rows[0]; if (!u) throw notFound();
  await assertUserAccess(req, u);
  if (u.id === req.user.id) throw bad('Không thể tự xóa tài khoản của mình.');
  if (u.role === 'admin') {
    const { rows: n } = await q(`SELECT count(*)::int AS n FROM users WHERE role='admin' AND deleted_at IS NULL`);
    if (n[0].n <= 1) throw bad('Phải còn ít nhất 1 tài khoản quản trị.');
  }
  await q('UPDATE users SET deleted_at = now(), token_version = token_version + 1 WHERE id = $1', [id]);
  A.dropUser(id);
  await audit(req, 'xoa_tai_khoan', { type: 'user', id, before: { username: u.username, fullName: u.full_name } });
  res.json({ ok: true });
}));

// Lịch sử làm bài của 1 học sinh
r.get('/students/:id/history', staff, ah(async (req, res) => {
  const u = await getStudent(uuid(req.params.id));
  await assertUserAccess(req, u);
  const { rows } = await q(
    `SELECT a.id, a.attempt_no, a.submitted_at, e.title, e.subject, e.id AS exam_id, r.score10, r.n_pending
       FROM attempts a JOIN exams e ON e.id = a.exam_id
       LEFT JOIN results r ON r.attempt_id = a.id AND r.is_current
      WHERE a.student_id = $1 AND a.status = 'submitted' AND a.deleted_at IS NULL ORDER BY a.submitted_at DESC`, [u.id]);
  res.json({ student: { id: u.id, fullName: u.full_name, username: u.username, className: u.class_name }, attempts: rows });
}));

module.exports = r;
