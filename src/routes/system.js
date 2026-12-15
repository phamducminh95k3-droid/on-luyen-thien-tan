// Tệp, cài đặt, chế độ vận hành, sao lưu/phục hồi, tình trạng, bảo trì, nhật ký, thùng rác, thông báo, báo lỗi câu hỏi
const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const { q, tx } = require('../db');
const { ah, bad, notFound, forbidden, str, int, oneOf, uuid, isUuid, HttpError } = require('../lib/http');
const A = require('../lib/auth');
const { audit } = require('../lib/audit');
const settings = require('../lib/settings');
const storage = require('../lib/storage');
const BK = require('../lib/backup');
const jobs = require('../lib/jobs');
const config = require('../config');
const excel = require('../lib/excel');
const { schemaVersion } = require('../migrate');

const r = express.Router();
const admin = A.requireRole('admin');
const staff = A.requireRole('admin', 'teacher');
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 52 * 1024 * 1024 } });
const uploadBackup = multer({ storage: multer.memoryStorage(), limits: { fileSize: 300 * 1024 * 1024 } });

// ======================= TỆP =======================
r.get('/files/:id', ah(async (req, res) => {
  const id = uuid(req.params.id);
  const f = await storage.readFile(id);
  if (!f) throw notFound('Không tìm thấy tệp.');
  if (f.kind !== 'logo') {
    if (!req.user) throw new HttpError(401, 'Vui lòng đăng nhập.');
    if (f.kind === 'essay' && req.user.role === 'student' && f.owner_id !== req.user.id) throw forbidden();
  }
  res.setHeader('Content-Type', f.mime);
  res.setHeader('Cache-Control', f.kind === 'essay' ? 'private, no-store' : 'private, max-age=86400');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (f.original_name) res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(f.original_name)}`);
  res.send(f.data);
}));

r.post('/files', staff, upload.single('file'), ah(async (req, res) => {
  if (!req.file) throw bad('Chưa chọn tệp.');
  const kind = oneOf(req.body.kind, ['media', 'background', 'rules', 'logo'], { name: 'Loại tệp' });
  if (kind === 'logo' && req.user.role !== 'admin') throw forbidden();
  const allowed = { media: ['image', 'audio', 'video'], background: ['image'], rules: ['image', 'pdf', 'video'], logo: ['image'] }[kind];
  const f = await storage.saveUpload({ buffer: req.file.buffer, mime: req.file.mimetype, name: Buffer.from(req.file.originalname, 'latin1').toString('utf8'),
    kind, ownerId: req.user.id, isTest: await settings.isTestMode(), allowed });
  await audit(req, 'tai_tep_len', { type: 'file', id: f.id, after: { kind, size: f.size_bytes } });
  res.json({ file: { ...f, url: `/api/files/${f.id}` } });
}));

// ======================= CÀI ĐẶT =======================
r.get('/settings/subjects', staff, ah(async (req, res) => res.json({ subjects: await settings.get('subjects') })));

r.get('/admin/settings', admin, ah(async (req, res) => {
  const s = await settings.all();
  res.json({ schoolName: s.school_name, appName: s.app_name, subjects: s.subjects, logoFileId: s.logo_file_id, mode: s.mode, setupDone: s.setup_done });
}));

r.put('/admin/settings', admin, ah(async (req, res) => {
  const before = await settings.all();
  const schoolName = str(req.body.schoolName, { name: 'tên trường', required: true, max: 120 });
  const appName = str(req.body.appName, { name: 'tên ứng dụng', required: true, max: 60 });
  const subjects = (Array.isArray(req.body.subjects) ? req.body.subjects : []).map((s) => s.toString().trim()).filter(Boolean).slice(0, 40);
  if (!subjects.length) throw bad('Cần ít nhất 1 môn học.');
  const logo = req.body.logoFileId ? uuid(req.body.logoFileId) : null;
  await settings.set('school_name', schoolName); await settings.set('app_name', appName);
  await settings.set('subjects', subjects); await settings.set('logo_file_id', logo);
  if (req.body.setupDone) await settings.set('setup_done', true);
  await audit(req, 'sua_cai_dat', { type: 'settings', before: { school: before.school_name, subjects: before.subjects }, after: { school: schoolName, subjects } });
  res.json({ ok: true });
}));

// Chuyển sang chế độ Vận hành + xóa dữ liệu thử nghiệm (C01) — có sao lưu tự động trước
r.post('/admin/go-live', admin, ah(async (req, res) => {
  if (req.body.confirm !== 'XOA DU LIEU THU NGHIEM') throw bad('Vui lòng gõ đúng câu xác nhận.');
  const keepStructure = req.body.keepStructure !== false; const keepContent = !!req.body.keepContent;
  const pre = await BK.createBackup({ kind: 'pre_test_clear', note: 'Trước khi xóa dữ liệu thử nghiệm', userId: req.user.id });
  const out = await tx(async (c) => {
    const n = {};
    const run = async (label, sql) => { const x = await c.query(sql); n[label] = (n[label] || 0) + x.rowCount; };
    const TU = `(SELECT id FROM users WHERE role = 'student' AND (is_test OR class_id IN (SELECT id FROM classes WHERE is_test)))`;
    await run('bai_lam', `DELETE FROM attempts WHERE is_test OR student_id IN ${TU} OR exam_id IN (SELECT id FROM exams WHERE is_test)`);
    await run('bao_loi', `DELETE FROM question_reports WHERE is_test OR student_id IN ${TU}`);
    await run('thong_bao', `DELETE FROM notifications WHERE is_test OR user_id IN ${TU}`);
    await run('gia_han', `DELETE FROM extensions WHERE student_id IN ${TU} OR exam_id IN (SELECT id FROM exams WHERE is_test)`);
    await run('tep_bai_lam', `DELETE FROM files WHERE kind = 'essay' AND is_test`);
    await run('hoc_sinh', `DELETE FROM users WHERE id IN ${TU}`);
    if (keepContent) {
      await c.query(`UPDATE exams SET is_test = false WHERE is_test`);
      await c.query(`UPDATE questions SET is_test = false WHERE is_test`);
      await c.query(`UPDATE files SET is_test = false WHERE is_test`);
    } else {
      await run('cau_hoi_trong_de', `DELETE FROM exam_questions WHERE exam_id IN (SELECT id FROM exams WHERE is_test) OR question_id IN (SELECT id FROM questions WHERE is_test)`);
      await run('bai', `DELETE FROM exams WHERE is_test`);
      await run('cau_hoi', `DELETE FROM questions WHERE is_test`);
      await c.query(`DELETE FROM settings WHERE key = 'logo_file_id' AND value::text IN (SELECT to_jsonb(id::text)::text FROM files WHERE is_test)`);
      await run('tep', `DELETE FROM files WHERE is_test`);
    }
    if (keepStructure) {
      await c.query(`UPDATE classes SET is_test = false, next_student_no = 1 WHERE is_test`);
      await c.query(`UPDATE school_years SET is_test = false WHERE is_test`);
      await c.query(`UPDATE users SET is_test = false WHERE is_test`);
    } else {
      await c.query(`DELETE FROM exam_classes WHERE class_id IN (SELECT id FROM classes WHERE is_test)`);
      await c.query(`DELETE FROM teacher_classes WHERE class_id IN (SELECT id FROM classes WHERE is_test) OR teacher_id IN (SELECT id FROM users WHERE is_test)`);
      await run('giao_vien', `DELETE FROM users WHERE is_test AND NOT EXISTS (SELECT 1 FROM questions q WHERE q.owner_id = users.id) AND NOT EXISTS (SELECT 1 FROM exams e WHERE e.owner_id = users.id)`);
      await c.query(`UPDATE users SET is_test = false WHERE is_test`);
      await run('lop', `DELETE FROM classes WHERE is_test`);
      await run('nam_hoc', `DELETE FROM school_years WHERE is_test AND NOT EXISTS (SELECT 1 FROM classes c WHERE c.school_year_id = school_years.id)`);
    }
    await c.query(`INSERT INTO settings(key, value) VALUES ('mode', '"van_hanh"') ON CONFLICT (key) DO UPDATE SET value = '"van_hanh"', updated_at = now()`);
    return n;
  });
  settings.invalidate();
  await audit(req, 'chuyen_sang_van_hanh', { after: { deleted: out, keepStructure, keepContent, preBackupId: pre.id } });
  res.json({ deleted: out, preBackupId: pre.id });
}));

// ======================= SAO LƯU & PHỤC HỒI =======================
r.get('/admin/backups', admin, ah(async (req, res) => {
  const { rows } = await q(`SELECT b.id, b.created_at, b.kind, b.note, b.size_bytes, b.sha256, b.encrypted, b.counts, b.locations,
                                   (b.data IS NOT NULL) AS stored, b.verified_at, b.verify_ok, b.verify_note, u.full_name AS by_name
                              FROM backups b LEFT JOIN users u ON u.id = b.created_by ORDER BY b.created_at DESC LIMIT 100`);
  res.json({ backups: rows, encryption: !!config.backupKey, external: storage.s3Enabled(), keep: config.backupKeepInternal,
    lastError: await settings.get('last_backup_error') });
}));

r.post('/admin/backups', admin, ah(async (req, res) => {
  const b = await BK.createBackup({ kind: 'manual', note: str(req.body.note, { name: 'ghi chú', max: 200 }), userId: req.user.id });
  await audit(req, 'sao_luu_thu_cong', { type: 'backup', id: b.id });
  const { buffer, ...rest } = b;
  res.json({ backup: rest });
}));

r.get('/admin/backups/:id/download', admin, ah(async (req, res) => {
  const { rows } = await q('SELECT data, created_at FROM backups WHERE id = $1', [uuid(req.params.id)]);
  if (!rows[0] || !rows[0].data) throw notFound('Bản này không còn lưu trong hệ thống.');
  await audit(req, 'tai_ban_sao_luu', { type: 'backup', id: req.params.id });
  const name = `sao-luu-${new Date(rows[0].created_at).toISOString().slice(0, 16).replace(/[:T]/g, '-')}.oltbak`;
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  res.send(rows[0].data);
}));

r.post('/admin/backups/:id/verify', admin, ah(async (req, res) => {
  const out = await BK.verifyStored(uuid(req.params.id));
  await audit(req, 'kiem_tra_ban_sao_luu', { type: 'backup', id: req.params.id, after: out });
  res.json(out);
}));

// Phục hồi: từ bản lưu trong hệ thống (backupId) hoặc tệp tải lên. dryRun=true → chỉ xem trước.
r.post('/admin/restore', admin, uploadBackup.single('file'), ah(async (req, res) => {
  const scope = oneOf(req.body.scope, ['full', 'exam'], { name: 'Phạm vi', def: 'full' });
  const examId = scope === 'exam' ? uuid(req.body.examId, 'Bài') : null;
  const dryRun = req.body.dryRun === 'true' || req.body.dryRun === true;
  let buf; let expectedSha = null;
  if (req.file) buf = req.file.buffer;
  else {
    const { rows } = await q('SELECT data, sha256 FROM backups WHERE id = $1', [uuid(req.body.backupId, 'Bản sao lưu')]);
    if (!rows[0] || !rows[0].data) throw notFound('Bản sao lưu không còn lưu trong hệ thống.');
    buf = rows[0].data; expectedSha = rows[0].sha256;
  }
  if (!dryRun && req.body.confirm !== 'PHUC HOI') throw bad('Vui lòng gõ đúng câu xác nhận "PHUC HOI".');
  let out;
  try { out = await BK.restore(buf, { scope, examId, dryRun, userId: req.user.id, expectedSha }); }
  catch (e) { throw bad(e.message); }
  if (!dryRun) {
    A.dropUser(req.user.id);
    await audit(req, scope === 'full' ? 'phuc_hoi_toan_bo' : 'phuc_hoi_mot_bai', { after: { scope, examId, preBackupId: out.preBackupId, from: out.meta.createdAt } });
  }
  res.json(out);
}));

// Gọi từ bên ngoài theo lịch (GitHub Actions / cron-job.org) với header X-Cron-Secret
r.post('/cron/backup', ah(async (req, res) => {
  const given = req.get('x-cron-secret') || '';
  if (!config.cronSecret || given.length !== config.cronSecret.length ||
      !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(config.cronSecret))) throw forbidden('Sai mã bí mật.');
  const b = await BK.createBackup({ kind: 'auto', note: 'Sao lưu tự động hằng ngày' });
  const v = await BK.verifyStored(b.id);
  await audit(null, 'sao_luu_tu_dong', { type: 'backup', id: b.id, after: v });
  res.json({ ok: v.ok, id: b.id, size: b.size_bytes, note: v.note });
}));

// Xuất toàn bộ dữ liệu đọc được (Excel) — phương án cuối cùng nếu mọi bản sao lưu kỹ thuật đều hỏng
r.get('/admin/export-all.xlsx', admin, ah(async (req, res) => {
  const { rows: st } = await q(`SELECT u.username, u.full_name, to_char(u.dob,'DD/MM/YYYY') AS dob, u.gender, c.name AS class_name, y.name AS year, u.status
                                 FROM users u LEFT JOIN classes c ON c.id = u.class_id LEFT JOIN school_years y ON y.id = c.school_year_id
                                WHERE u.role = 'student' AND u.deleted_at IS NULL ORDER BY y.name, c.name, u.student_no`);
  const { rows: ex } = await q(`SELECT e.title, e.subject, e.grade, e.start_at, e.end_at, u.full_name, e.slug FROM exams e JOIN users u ON u.id = e.owner_id WHERE e.deleted_at IS NULL ORDER BY e.start_at`);
  const { rows: rs } = await q(`SELECT e.title, a.class_name, u.username, a.student_name, a.attempt_no, a.submitted_at, r.score10, r.n_correct, r.n_wrong, r.n_blank, r.n_pending, a.receipt_code
                                 FROM attempts a JOIN exams e ON e.id = a.exam_id JOIN users u ON u.id = a.student_id JOIN results r ON r.attempt_id = a.id AND r.is_current
                                WHERE a.status = 'submitted' AND a.deleted_at IS NULL ORDER BY e.title, a.class_name, u.username, a.attempt_no`);
  const buf = await excel.workbook([
    { name: 'Hoc_sinh', header: ['Mã HS', 'Họ tên', 'Ngày sinh', 'Giới tính', 'Lớp', 'Năm học', 'Trạng thái'], rows: st.map((x) => [x.username, x.full_name, x.dob, x.gender === 'nu' ? 'Nữ' : 'Nam', x.class_name, x.year, x.status]), widths: [10, 28, 12, 9, 7, 11, 10] },
    { name: 'Bai', header: ['Tên bài', 'Môn', 'Khối', 'Mở', 'Đóng', 'Giáo viên', 'Link'], rows: ex.map((x) => [x.title, x.subject, x.grade, x.start_at, x.end_at, x.full_name, x.slug]), widths: [40, 16, 6, 18, 18, 22, 30] },
    { name: 'Ket_qua', header: ['Bài', 'Lớp', 'Mã HS', 'Họ tên', 'Lần', 'Giờ nộp', 'Điểm', 'Đúng', 'Sai', 'Chưa làm', 'Chờ chấm', 'Mã biên nhận'],
      rows: rs.map((x) => [x.title, x.class_name, x.username, x.student_name, x.attempt_no, x.submitted_at, Math.round(x.score10 * 100) / 100, x.n_correct, x.n_wrong, x.n_blank, x.n_pending, x.receipt_code]), widths: [36, 7, 10, 26, 5, 18, 7, 6, 6, 8, 8, 18] },
  ]);
  await audit(req, 'xuat_toan_bo_du_lieu', {});
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="toan-bo-du-lieu-${new Date().toISOString().slice(0, 10)}.xlsx"`);
  res.send(buf);
}));

// ======================= TÌNH TRẠNG & BẢO TRÌ =======================
r.get('/admin/status', admin, ah(async (req, res) => {
  const one = async (sql) => (await q(sql)).rows[0];
  const t0 = Date.now(); await q('SELECT 1'); const dbMs = Date.now() - t0;
  const online = await one(`SELECT count(*)::int AS n FROM users WHERE last_seen_at > now() - interval '5 minutes' AND deleted_at IS NULL`);
  const inprog = await one(`SELECT count(*)::int AS n FROM attempts WHERE status = 'in_progress' AND deleted_at IS NULL`);
  const size = await one(`SELECT pg_database_size(current_database())::bigint AS b`);
  const files = await one(`SELECT COALESCE(sum(size_bytes),0)::bigint AS b, count(*)::int AS n FROM files WHERE deleted_at IS NULL`);
  const last = await one(`SELECT created_at, kind, verify_ok FROM backups WHERE kind IN ('auto','manual') ORDER BY created_at DESC LIMIT 1`);
  const lastVerified = await one(`SELECT verified_at, verify_ok FROM backups WHERE verified_at IS NOT NULL ORDER BY verified_at DESC LIMIT 1`);
  const s = await settings.all();
  const warnings = [];
  if (!last || Date.now() - new Date(last.created_at) > 26 * 3600000) warnings.push('Bản sao lưu gần nhất cũ hơn 26 giờ (hoặc chưa có).');
  if (s.last_backup_error && (!last || new Date(s.last_backup_error.at) > new Date(last.created_at))) warnings.push(`Lần sao lưu gần nhất bị lỗi: ${s.last_backup_error.message}`);
  if (lastVerified && lastVerified.verify_ok === false) warnings.push('Lần kiểm tra bản sao lưu gần nhất KHÔNG đạt.');
  if (!config.backupKey) warnings.push('Chưa đặt BACKUP_ENCRYPTION_KEY: bản sao lưu đang KHÔNG được mã hóa.');
  if (!config.cronSecret) warnings.push('Chưa đặt CRON_SECRET: chưa có sao lưu tự động hằng ngày.');
  if (size.b > 800 * 1024 * 1024) warnings.push('Cơ sở dữ liệu đã dùng trên 800 MB (gói miễn phí giới hạn khoảng 1 GB).');
  if (s.mode !== 'van_hanh') warnings.push('Hệ thống đang ở chế độ THỬ NGHIỆM.');
  const { rows: admins } = await q(`SELECT count(*)::int AS n FROM users WHERE role = 'admin' AND deleted_at IS NULL AND status = 'active'`);
  if (admins[0].n < 2) warnings.push('Nên có ít nhất 2 tài khoản quản trị.');
  res.json({
    version: config.appVersion, schema: await schemaVersion(), startedAt: jobs.startedAt, uptimeSec: Math.round(process.uptime()),
    dbMs, online: online.n, inProgress: inprog.n, dbBytes: size.b, fileBytes: files.b, fileCount: files.n,
    lastBackup: last, lastVerified, errorsLastHour: jobs.errors.length, mode: s.mode, maintenance: s.maintenance,
    storage: storage.s3Enabled() ? 'S3' : 'Cơ sở dữ liệu', encryption: !!config.backupKey, alertsEmail: !!(config.smtp.url && config.smtp.alertTo), warnings,
  });
}));

r.post('/admin/maintenance', admin, ah(async (req, res) => {
  const on = !!req.body.on;
  const cur = (await settings.get('maintenance')) || {};
  let bonus = 0;
  if (on && !cur.on) {
    await settings.set('maintenance', { on: true, message: str(req.body.message, { name: 'thông báo', max: 300 }) || 'Hệ thống đang bảo trì. Bài làm của em vẫn được giữ.',
      until: req.body.until || null, started_at: new Date() });
  } else if (!on && cur.on) {
    // Tắt bảo trì → cộng bù thời gian bảo trì cho bài đang làm dở
    bonus = cur.started_at ? Math.round((Date.now() - new Date(cur.started_at).getTime()) / 1000) : 0;
    if (bonus > 0) await q(`UPDATE attempts SET bonus_seconds = bonus_seconds + $1 WHERE status = 'in_progress'`, [bonus]);
    await settings.set('maintenance', { on: false, message: '', until: null, started_at: null });
  }
  await audit(req, on ? 'bat_bao_tri' : 'tat_bao_tri', { after: { bonusSeconds: bonus } });
  res.json({ ok: true, bonusSeconds: bonus });
}));

r.get('/admin/audit', admin, ah(async (req, res) => {
  const where = ['true']; const p = [];
  const add = (sql, v) => { p.push(v); where.push(sql.replace('?', `$${p.length}`)); };
  if (req.query.user) add('username ILIKE ?', `%${req.query.user}%`);
  if (req.query.action) add('action ILIKE ?', `%${req.query.action}%`);
  if (req.query.from) add('at >= ?', new Date(req.query.from));
  if (req.query.to) add('at <= ?', new Date(req.query.to));
  const page = int(req.query.page, { name: 'Trang', min: 1, def: 1 });
  const { rows } = await q(`SELECT id, at, username, role, action, target_type, target_id, before, after, ip FROM audit_log
                             WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT 100 OFFSET ${(page - 1) * 100}`, p);
  res.json({ entries: rows });
}));

// ======================= THÙNG RÁC (B05) =======================
const TRASH = {
  question: { table: 'questions', label: "left(content, 120)", owner: 'owner_id' },
  exam: { table: 'exams', label: 'title', owner: 'owner_id' },
  user: { table: 'users', label: "full_name || ' (' || username || ')'", owner: null },
  class: { table: 'classes', label: "'Lớp ' || name", owner: null },
  attempt: { table: 'attempts', label: "student_name || ' – lần ' || attempt_no", owner: null },
};
async function canTrash(user, type, id) {
  if (user.role === 'admin') return true;
  if (type === 'question' || type === 'exam') {
    const { rows } = await q(`SELECT owner_id FROM ${TRASH[type].table} WHERE id = $1`, [id]);
    return rows[0] && rows[0].owner_id === user.id;
  }
  if (type === 'user') { const { rows } = await q(`SELECT class_id, role FROM users WHERE id = $1`, [id]); return rows[0] && rows[0].role === 'student' && A.canAccessClass(user, rows[0].class_id); }
  if (type === 'attempt') { const { rows } = await q(`SELECT e.owner_id FROM attempts a JOIN exams e ON e.id = a.exam_id WHERE a.id = $1`, [id]); return rows[0] && rows[0].owner_id === user.id; }
  return false;
}

r.get('/trash', staff, ah(async (req, res) => {
  const items = [];
  for (const [type, t] of Object.entries(TRASH)) {
    if (req.user.role !== 'admin' && type === 'class') continue;
    let extra = ''; const p = [];
    if (req.user.role !== 'admin') {
      p.push(req.user.id);
      if (t.owner) extra = ` AND ${t.owner} = $1`;
      else if (type === 'user') extra = ` AND role = 'student' AND class_id IN (SELECT class_id FROM teacher_classes WHERE teacher_id = $1)`;
      else if (type === 'attempt') extra = ` AND exam_id IN (SELECT id FROM exams WHERE owner_id = $1)`;
    }
    const { rows } = await q(`SELECT id, ${t.label} AS label, deleted_at FROM ${t.table} WHERE deleted_at IS NOT NULL${extra} ORDER BY deleted_at DESC LIMIT 200`, p);
    rows.forEach((x) => items.push({ type, ...x, expiresAt: new Date(new Date(x.deleted_at).getTime() + 30 * 86400000) }));
  }
  items.sort((a, b) => new Date(b.deleted_at) - new Date(a.deleted_at));
  res.json({ items });
}));

r.post('/trash/restore', staff, ah(async (req, res) => {
  const type = oneOf(req.body.type, Object.keys(TRASH), { name: 'Loại' }); const id = uuid(req.body.id);
  if (!(await canTrash(req.user, type, id))) throw forbidden();
  const { rowCount } = await q(`UPDATE ${TRASH[type].table} SET deleted_at = NULL WHERE id = $1 AND deleted_at IS NOT NULL`, [id]);
  if (!rowCount) throw notFound();
  if (type === 'user') A.dropUser(id);
  await audit(req, 'khoi_phuc_tu_thung_rac', { type, id });
  res.json({ ok: true });
}));

r.post('/trash/purge', admin, ah(async (req, res) => {
  if (req.body.confirm !== 'XOA VINH VIEN') throw bad('Vui lòng gõ đúng câu xác nhận.');
  const type = oneOf(req.body.type, ['question', 'exam'], { name: 'Loại' }); const id = uuid(req.body.id);
  try {
    await tx(async (c) => {
      if (type === 'exam') {
        const { rows } = await c.query('SELECT count(*)::int AS n FROM attempts WHERE exam_id = $1', [id]);
        if (rows[0].n) throw bad('Bài đã có học sinh làm — giữ lại để bảo toàn kết quả, không xóa vĩnh viễn.');
      }
      const { rowCount } = await c.query(`DELETE FROM ${TRASH[type].table} WHERE id = $1 AND deleted_at IS NOT NULL`, [id]);
      if (!rowCount) throw notFound();
    });
  } catch (e) { if (e.code === '23503') throw bad('Còn dữ liệu liên quan, không xóa vĩnh viễn được.'); throw e; }
  await audit(req, 'xoa_vinh_vien', { type, id });
  res.json({ ok: true });
}));

// ======================= THÔNG BÁO & BÁO LỖI CÂU HỎI =======================
r.get('/notifications', A.requireAuth, ah(async (req, res) => {
  const { rows } = await q(`SELECT id, title, body, link, read_at, created_at FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30`, [req.user.id]);
  res.json({ notifications: rows, unread: rows.filter((n) => !n.read_at).length });
}));
r.post('/notifications/read', A.requireAuth, ah(async (req, res) => {
  await q(`UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL`, [req.user.id]);
  res.json({ ok: true });
}));

r.get('/question-reports', staff, ah(async (req, res) => {
  const p = []; let extra = '';
  if (req.user.role !== 'admin') { p.push(req.user.id); extra = ' AND e.owner_id = $1'; }
  const { rows } = await q(`SELECT qr.id, qr.message, qr.status, qr.created_at, qr.question_id, e.title, e.id AS exam_id, u.full_name, c.name AS class_name, left(qq.content, 150) AS content
                              FROM question_reports qr JOIN exams e ON e.id = qr.exam_id LEFT JOIN users u ON u.id = qr.student_id
                              LEFT JOIN classes c ON c.id = u.class_id LEFT JOIN questions qq ON qq.id = qr.question_id
                             WHERE true${extra} ORDER BY qr.status, qr.created_at DESC LIMIT 200`, p);
  res.json({ reports: rows });
}));
r.post('/question-reports/:id/close', staff, ah(async (req, res) => {
  const id = uuid(req.params.id);
  const p = [id]; let extra = '';
  if (req.user.role !== 'admin') { p.push(req.user.id); extra = ' AND exam_id IN (SELECT id FROM exams WHERE owner_id = $2)'; }
  await q(`UPDATE question_reports SET status = 'closed' WHERE id = $1${extra}`, p);
  res.json({ ok: true });
}));

// Bảng điều khiển giáo viên
r.get('/dashboard', staff, ah(async (req, res) => {
  const mine = req.user.role === 'admin' ? '' : ' AND e.owner_id = $1';
  const p = req.user.role === 'admin' ? [] : [req.user.id];
  const one = async (sql) => (await q(sql, p)).rows[0].n;
  res.json({
    exams: await one(`SELECT count(*)::int AS n FROM exams e WHERE e.deleted_at IS NULL${mine}`),
    open: await one(`SELECT count(*)::int AS n FROM exams e WHERE e.deleted_at IS NULL AND e.status='published' AND now() BETWEEN e.start_at AND e.end_at${mine}`),
    submissions: await one(`SELECT count(*)::int AS n FROM attempts a JOIN exams e ON e.id = a.exam_id WHERE a.status='submitted' AND a.deleted_at IS NULL${mine}`),
    pendingEssays: await one(`SELECT count(*)::int AS n FROM attempt_answers aa JOIN attempts a ON a.id = aa.attempt_id JOIN exams e ON e.id = a.exam_id WHERE aa.status='pending' AND a.deleted_at IS NULL${mine}`),
    questions: req.user.role === 'admin' ? (await q(`SELECT count(*)::int AS n FROM questions WHERE deleted_at IS NULL`)).rows[0].n
      : (await q(`SELECT count(*)::int AS n FROM questions WHERE deleted_at IS NULL AND owner_id = $1`, [req.user.id])).rows[0].n,
    openReports: await one(`SELECT count(*)::int AS n FROM question_reports qr JOIN exams e ON e.id = qr.exam_id WHERE qr.status='open'${mine}`),
  });
}));

module.exports = r;
