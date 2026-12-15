// Ngân hàng câu hỏi
const express = require('express');
const multer = require('multer');
const { q, tx } = require('../db');
const { ah, bad, notFound, forbidden, uuid, int } = require('../lib/http');
const A = require('../lib/auth');
const { audit } = require('../lib/audit');
const settings = require('../lib/settings');
const { normalizeQuestion, assertQuestion } = require('../lib/questions');
const excel = require('../lib/excel');

const r = express.Router();
const staff = A.requireRole('admin', 'teacher');
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

const canView = (user, row) => user.role === 'admin' || row.owner_id === user.id || row.shared;
const canEdit = (user, row) => user.role === 'admin' || row.owner_id === user.id;

async function load(id) {
  const { rows } = await q('SELECT * FROM questions WHERE id = $1 AND deleted_at IS NULL', [id]);
  if (!rows[0]) throw notFound('Không tìm thấy câu hỏi.');
  return rows[0];
}
const usedCount = async (id) => (await q(
  `SELECT count(*)::int AS n FROM attempt_answers WHERE question_id = $1`, [id])).rows[0].n;

r.get('/', staff, ah(async (req, res) => {
  const where = ['q.deleted_at IS NULL']; const p = [];
  const add = (sql, v) => { p.push(v); where.push(sql.replace('?', `$${p.length}`)); };
  if (req.user.role !== 'admin' || req.query.mine === '1') {
    if (req.query.mine === '1') add('q.owner_id = ?', req.user.id);
    else { p.push(req.user.id); where.push(`(q.owner_id = $${p.length} OR q.shared)`); }
  }
  if (req.query.subject) add('q.subject = ?', req.query.subject);
  if (req.query.grade) add('q.grade = ?', int(req.query.grade, { name: 'Khối', min: 6, max: 9 }));
  if (req.query.level) add('q.level = ?', req.query.level);
  if (req.query.type) add('q.type = ?', req.query.type);
  if (req.query.topic) add('q.topic ILIKE ?', `%${req.query.topic}%`);
  if (req.query.search) add('q.content ILIKE ?', `%${req.query.search}%`);
  if (req.query.active !== 'all') where.push('q.is_active');
  const page = int(req.query.page, { name: 'Trang', min: 1, def: 1 });
  const size = int(req.query.size, { name: 'Cỡ trang', min: 1, max: 500, def: 50 });
  const { rows } = await q(
    `SELECT q.id, q.subject, q.grade, q.topic, q.level, q.type, q.content, q.points, q.is_active, q.shared, q.version,
            q.owner_id, u.full_name AS owner_name, q.updated_at, count(*) OVER()::int AS total
       FROM questions q JOIN users u ON u.id = q.owner_id
      WHERE ${where.join(' AND ')} ORDER BY q.updated_at DESC LIMIT ${size} OFFSET ${(page - 1) * size}`, p);
  const { rows: topics } = await q(`SELECT DISTINCT topic FROM questions WHERE deleted_at IS NULL AND topic <> '' ORDER BY topic LIMIT 300`);
  res.json({ questions: rows, total: rows[0] ? rows[0].total : 0, topics: topics.map((t) => t.topic) });
}));

r.get('/template.xlsx', staff, ah(async (req, res) => {
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="mau-nhap-cau-hoi.xlsx"');
  res.send(await excel.questionTemplate());
}));

r.get('/:id', staff, ah(async (req, res) => {
  const row = await load(uuid(req.params.id));
  if (!canView(req.user, row)) throw forbidden();
  res.json({ question: row, used: await usedCount(row.id), canEdit: canEdit(req.user, row) });
}));

r.post('/', staff, ah(async (req, res) => {
  const v = assertQuestion(req.body);
  const testMode = await settings.isTestMode();
  const { rows } = await q(
    `INSERT INTO questions(owner_id, subject, grade, topic, level, type, content, options, answer, points, explanation,
                           media_url, media_file_id, shared, is_test)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING *`,
    [req.user.id, v.subject, v.grade, v.topic, v.level, v.type, v.content, JSON.stringify(v.options), JSON.stringify(v.answer),
      v.points, v.explanation, v.media_url, v.media_file_id, !!req.body.shared, testMode]);
  await q('INSERT INTO question_versions(question_id, version, data, edited_by) VALUES ($1,1,$2,$3)', [rows[0].id, JSON.stringify(rows[0]), req.user.id]);
  await audit(req, 'tao_cau_hoi', { type: 'question', id: rows[0].id });
  res.json({ question: rows[0] });
}));

// Sửa câu hỏi → tạo phiên bản mới; MÃ phương án giữ nguyên theo vị trí (bài đã làm không lệch)
r.put('/:id', staff, ah(async (req, res) => {
  const prev = await load(uuid(req.params.id));
  if (!canEdit(req.user, prev)) throw forbidden('Bạn chỉ sửa được câu hỏi của mình.');
  const v = assertQuestion(req.body, prev);
  const row = await tx(async (c) => {
    const { rows } = await c.query(
      `UPDATE questions SET subject=$2, grade=$3, topic=$4, level=$5, content=$6, options=$7, answer=$8, points=$9,
              explanation=$10, media_url=$11, media_file_id=$12, shared=$13, version = version + 1, updated_at = now()
        WHERE id = $1 RETURNING *`,
      [prev.id, v.subject, v.grade, v.topic, v.level, v.content, JSON.stringify(v.options), JSON.stringify(v.answer), v.points,
        v.explanation, v.media_url, v.media_file_id, req.body.shared === undefined ? prev.shared : !!req.body.shared]);
    await c.query('INSERT INTO question_versions(question_id, version, data, edited_by) VALUES ($1,$2,$3,$4)',
      [prev.id, rows[0].version, JSON.stringify(rows[0]), req.user.id]);
    return rows[0];
  });
  const answerChanged = JSON.stringify(prev.answer) !== JSON.stringify(row.answer);
  await audit(req, answerChanged ? 'sua_dap_an_cau_hoi' : 'sua_cau_hoi', { type: 'question', id: row.id,
    before: { version: prev.version, answer: prev.answer, content: prev.content }, after: { version: row.version, answer: row.answer, content: row.content } });
  res.json({ question: row, answerChanged, used: await usedCount(row.id) });
}));

r.post('/:id/active', staff, ah(async (req, res) => {
  const row = await load(uuid(req.params.id));
  if (!canEdit(req.user, row)) throw forbidden();
  await q('UPDATE questions SET is_active = $2 WHERE id = $1', [row.id, !!req.body.active]);
  await audit(req, req.body.active ? 'dung_lai_cau_hoi' : 'ngung_dung_cau_hoi', { type: 'question', id: row.id });
  res.json({ ok: true });
}));

// Xóa: câu đã có học sinh làm → chỉ "Ngừng sử dụng"; còn lại → xóa mềm vào Thùng rác
r.delete('/:id', staff, ah(async (req, res) => {
  const row = await load(uuid(req.params.id));
  if (!canEdit(req.user, row)) throw forbidden();
  if (await usedCount(row.id)) {
    await q('UPDATE questions SET is_active = false WHERE id = $1', [row.id]);
    await audit(req, 'ngung_dung_cau_hoi', { type: 'question', id: row.id });
    return res.json({ deactivated: true, message: 'Câu này đã có học sinh làm nên chỉ được chuyển sang "Ngừng sử dụng".' });
  }
  const { rows: inExam } = await q(`SELECT e.title FROM exam_questions eq JOIN exams e ON e.id = eq.exam_id
                                     WHERE eq.question_id = $1 AND e.deleted_at IS NULL LIMIT 3`, [row.id]);
  if (inExam.length) throw bad(`Câu hỏi đang nằm trong đề: ${inExam.map((x) => x.title).join(', ')}. Hãy bỏ câu khỏi đề trước.`);
  await q('UPDATE questions SET deleted_at = now() WHERE id = $1', [row.id]);
  await audit(req, 'xoa_cau_hoi', { type: 'question', id: row.id, before: { content: row.content } });
  res.json({ deleted: true });
}));

// Nhập Excel: ?preview=1 → trả bảng xem trước + lỗi từng dòng; không có preview → nhập các dòng hợp lệ
r.post('/import', staff, upload.single('file'), ah(async (req, res) => {
  if (!req.file) throw bad('Vui lòng chọn tệp Excel.');
  const rows = await excel.readQuestionRows(req.file.buffer);
  if (!rows.length) throw bad('Sheet "Cau_hoi" chưa có dòng nào.');
  if (rows.length > 1000) throw bad('Mỗi lần nhập tối đa 1000 câu.');
  // Kiểm tra trùng với câu đã có (cùng nội dung, cùng dạng, cùng môn)
  const { rows: existing } = await q(`SELECT lower(content) AS c, type, subject FROM questions WHERE deleted_at IS NULL AND owner_id = $1`, [req.user.id]);
  const exist = new Set(existing.map((e) => `${e.subject}|${e.type}|${e.c}`));
  const seen = new Set();
  const parsed = rows.map((r0) => {
    const n = normalizeQuestion(r0.input);
    const errors = [...r0.extra, ...(n.errors || [])];
    const warnings = [];
    if (n.value) {
      const key = `${n.value.subject}|${n.value.type}|${n.value.content.toLowerCase()}`;
      if (exist.has(key)) warnings.push('Trùng câu đã có trong ngân hàng');
      if (seen.has(key)) warnings.push('Trùng với dòng khác trong tệp');
      seen.add(key);
    }
    return { row: r0.row, errors, warnings, value: errors.length ? null : n.value, preview: {
      type: r0.input.type, level: r0.input.level, subject: r0.input.subject, grade: r0.input.grade, content: String(r0.input.content).slice(0, 120) } };
  });
  const valid = parsed.filter((p) => p.value && (req.body.skipDuplicates !== 'true' || !p.warnings.length));
  if (req.query.preview === '1') {
    return res.json({ rows: parsed.map(({ value, ...rest }) => rest), valid: parsed.filter((p) => p.value).length, total: parsed.length });
  }
  if (parsed.some((p) => p.errors.length) && req.body.skipErrors !== 'true') throw bad('Tệp còn dòng lỗi. Hãy sửa hoặc chọn "Bỏ qua các dòng lỗi".');
  const testMode = await settings.isTestMode();
  const count = await tx(async (c) => {
    for (const p of valid) {
      const v = p.value;
      const { rows: ins } = await c.query(
        `INSERT INTO questions(owner_id, subject, grade, topic, level, type, content, options, answer, points, explanation, media_url, is_test)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
        [req.user.id, v.subject, v.grade, v.topic, v.level, v.type, v.content, JSON.stringify(v.options), JSON.stringify(v.answer),
          v.points, v.explanation, v.media_url, testMode]);
      await c.query('INSERT INTO question_versions(question_id, version, data, edited_by) VALUES ($1,1,$2,$3)', [ins[0].id, JSON.stringify(ins[0]), req.user.id]);
    }
    return valid.length;
  });
  await audit(req, 'nhap_cau_hoi_excel', { type: 'question', after: { count, file: req.file.originalname } });
  res.json({ imported: count, skipped: parsed.length - count });
}));

module.exports = r;
