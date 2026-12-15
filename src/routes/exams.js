// Cuộc thi / bài ôn (phía giáo viên): thiết lập, đề, phát hành, kết quả, thống kê, chấm, gia hạn
const express = require('express');
const QRCode = require('qrcode');
const { q, tx } = require('../db');
const { ah, bad, notFound, forbidden, str, int, num, oneOf, uuid } = require('../lib/http');
const A = require('../lib/auth');
const { audit } = require('../lib/audit');
const settings = require('../lib/settings');
const { slugify, randomCode } = require('../lib/text');
const AT = require('../lib/attempts');
const ST = require('../lib/stats');
const S = require('../lib/scoring');
const excel = require('../lib/excel');

const r = express.Router();
const staff = A.requireRole('admin', 'teacher');

async function loadExam(id, user) {
  const { rows } = await q('SELECT * FROM exams WHERE id = $1 AND deleted_at IS NULL', [id]);
  const e = rows[0];
  if (!e) throw notFound('Không tìm thấy bài.');
  if (user.role !== 'admin' && e.owner_id !== user.id) throw forbidden('Bạn chỉ quản lý được bài do mình tạo.');
  return e;
}
const submittedCount = async (examId) => (await q(`SELECT count(*)::int AS n FROM attempts WHERE exam_id = $1 AND deleted_at IS NULL`, [examId])).rows[0].n;

function parseExamBody(b) {
  const startAt = new Date(b.startAt); const endAt = new Date(b.endAt);
  if (isNaN(startAt) || isNaN(endAt)) throw bad('Vui lòng chọn thời gian mở và đóng bài.');
  if (endAt <= startAt) throw bad('Thời gian đóng bài phải sau thời gian mở bài.');
  return {
    title: str(b.title, { name: 'tên bài', required: true, max: 150 }),
    kind: oneOf(b.kind, ['on_tap', 'kiem_tra'], { name: 'Loại bài', def: 'on_tap' }),
    subject: str(b.subject, { name: 'môn học', required: true, max: 80 }),
    grade: int(b.grade, { name: 'Khối', min: 6, max: 9 }),
    start_at: startAt, end_at: endAt,
    duration_min: b.durationMin === '' || b.durationMin === null || b.durationMin === undefined ? null : int(b.durationMin, { name: 'Thời lượng', min: 1, max: 600 }),
    max_attempts: int(b.maxAttempts, { name: 'Số lần làm', min: 1, max: 20, def: 1 }),
    score_policy: oneOf(b.scorePolicy, ['highest', 'last', 'average'], { name: 'Cách lấy điểm', def: 'highest' }),
    shuffle_questions: b.shuffleQuestions !== false, shuffle_options: b.shuffleOptions !== false,
    show_result: oneOf(b.showResult, ['score', 'detail', 'full'], { name: 'Hiển thị kết quả', def: 'detail' }),
    release_mode: oneOf(b.releaseMode, ['immediate', 'after_close'], { name: 'Thời điểm công bố', def: 'immediate' }),
    tf_scoring: oneOf(b.tfScoring, ['cv7991', 'equal'], { name: 'Cách chấm Đúng–Sai', def: 'cv7991' }),
    grace_seconds: int(b.graceSeconds, { name: 'Thời gian ân hạn', min: 0, max: 900, def: 120 }),
    rules_text: str(b.rulesText, { name: 'thể lệ', max: 10000 }),
    rules_url: (() => { const u = str(b.rulesUrl, { name: 'link thể lệ', max: 500 }); if (u && !/^https?:\/\//i.test(u)) throw bad('Link thể lệ phải bắt đầu bằng http(s)://'); return u || null; })(),
    background_file_id: b.backgroundFileId ? uuid(b.backgroundFileId) : null,
    rules_file_id: b.rulesFileId ? uuid(b.rulesFileId) : null,
  };
}
async function setClasses(c, user, examId, classIds) {
  const ids = (Array.isArray(classIds) ? classIds : []).map((x) => uuid(x, 'Lớp'));
  if (!ids.length) throw bad('Vui lòng chọn ít nhất 1 lớp được giao bài.');
  for (const id of ids) if (!(await A.canAccessClass(user, id))) throw forbidden('Có lớp bạn không phụ trách.');
  await c.query('DELETE FROM exam_classes WHERE exam_id = $1', [examId]);
  for (const id of ids) await c.query('INSERT INTO exam_classes(exam_id, class_id) VALUES ($1,$2)', [examId, id]);
}

// ---------------- Danh sách & chi tiết ----------------
r.get('/', staff, ah(async (req, res) => {
  const p = []; let where = 'e.deleted_at IS NULL';
  if (req.user.role !== 'admin' || req.query.mine === '1') { p.push(req.user.id); where += ` AND e.owner_id = $1`; }
  const { rows } = await q(
    `SELECT e.id, e.title, e.kind, e.subject, e.grade, e.start_at, e.end_at, e.status, e.slug, e.duration_min, u.full_name AS owner_name,
            (SELECT count(*) FROM exam_questions x WHERE x.exam_id = e.id)::int AS questions,
            (SELECT count(DISTINCT a.student_id) FROM attempts a WHERE a.exam_id = e.id AND a.status='submitted' AND a.deleted_at IS NULL)::int AS submitted,
            (SELECT count(*) FROM attempt_answers aa JOIN attempts a ON a.id = aa.attempt_id
              WHERE a.exam_id = e.id AND aa.status = 'pending' AND a.deleted_at IS NULL)::int AS pending_essays,
            COALESCE((SELECT json_agg(c.name ORDER BY c.name) FROM exam_classes ec JOIN classes c ON c.id = ec.class_id WHERE ec.exam_id = e.id), '[]') AS classes
       FROM exams e JOIN users u ON u.id = e.owner_id WHERE ${where} ORDER BY e.created_at DESC`, p);
  res.json({ exams: rows });
}));

async function examDetail(e) {
  const { rows: qs } = await q(
    `SELECT eq.position, eq.points AS exam_points, qq.id, qq.type, qq.level, qq.topic, qq.content, qq.subject, qq.grade, qq.is_active, qq.points
       FROM exam_questions eq JOIN questions qq ON qq.id = eq.question_id WHERE eq.exam_id = $1 ORDER BY eq.position`, [e.id]);
  const { rows: cls } = await q(`SELECT c.id, c.name FROM exam_classes ec JOIN classes c ON c.id = ec.class_id WHERE ec.exam_id = $1 ORDER BY c.name`, [e.id]);
  return { exam: e, questions: qs, classes: cls, attempts: await submittedCount(e.id) };
}

r.get('/:id', staff, ah(async (req, res) => {
  res.json(await examDetail(await loadExam(uuid(req.params.id), req.user)));
}));

r.post('/', staff, ah(async (req, res) => {
  const v = parseExamBody(req.body);
  const testMode = await settings.isTestMode();
  const slug = `${slugify(v.title) || 'bai'}-${randomCode(5).toLowerCase()}`;
  const e = await tx(async (c) => {
    const { rows } = await c.query(
      `INSERT INTO exams(owner_id, title, kind, subject, grade, start_at, end_at, duration_min, max_attempts, score_policy, shuffle_questions,
                         shuffle_options, show_result, release_mode, tf_scoring, grace_seconds, rules_text, rules_url, background_file_id, rules_file_id, slug, is_test)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22) RETURNING *`,
      [req.user.id, v.title, v.kind, v.subject, v.grade, v.start_at, v.end_at, v.duration_min, v.max_attempts, v.score_policy, v.shuffle_questions,
        v.shuffle_options, v.show_result, v.release_mode, v.tf_scoring, v.grace_seconds, v.rules_text, v.rules_url, v.background_file_id, v.rules_file_id, slug, testMode]);
    await setClasses(c, req.user, rows[0].id, req.body.classIds);
    return rows[0];
  });
  await audit(req, 'tao_bai', { type: 'exam', id: e.id, after: { title: e.title } });
  res.json({ exam: e });
}));

r.put('/:id', staff, ah(async (req, res) => {
  const e = await loadExam(uuid(req.params.id), req.user);
  const v = parseExamBody(req.body);
  const used = await submittedCount(e.id);
  if (used && (v.tf_scoring !== e.tf_scoring)) throw bad('Bài đã có học sinh làm nên không đổi được cách chấm Đúng–Sai.');
  const row = await tx(async (c) => {
    const { rows } = await c.query(
      `UPDATE exams SET title=$2, kind=$3, subject=$4, grade=$5, start_at=$6, end_at=$7, duration_min=$8, max_attempts=$9, score_policy=$10,
              shuffle_questions=$11, shuffle_options=$12, show_result=$13, release_mode=$14, tf_scoring=$15, grace_seconds=$16, rules_text=$17,
              rules_url=$18, background_file_id=$19, rules_file_id=$20, updated_at = now() WHERE id = $1 RETURNING *`,
      [e.id, v.title, v.kind, v.subject, v.grade, v.start_at, v.end_at, v.duration_min, v.max_attempts, v.score_policy, v.shuffle_questions,
        v.shuffle_options, v.show_result, v.release_mode, v.tf_scoring, v.grace_seconds, v.rules_text, v.rules_url, v.background_file_id, v.rules_file_id]);
    if (req.body.classIds) await setClasses(c, req.user, e.id, req.body.classIds);
    return rows[0];
  });
  await audit(req, 'sua_bai', { type: 'exam', id: e.id, before: { title: e.title, start_at: e.start_at, end_at: e.end_at }, after: { title: row.title, start_at: row.start_at, end_at: row.end_at } });
  res.json({ exam: row });
}));

// Đặt danh sách câu của đề (theo thứ tự) — khóa khi đã có học sinh làm
r.put('/:id/questions', staff, ah(async (req, res) => {
  const e = await loadExam(uuid(req.params.id), req.user);
  if (await submittedCount(e.id)) throw bad('Bài đã có học sinh làm nên không đổi được danh sách câu. Hãy dùng "Sao chép bài" để tạo bài mới.');
  const items = Array.isArray(req.body.items) ? req.body.items : [];
  if (items.length > 200) throw bad('Một bài tối đa 200 câu.');
  const ids = items.map((it) => uuid(it.questionId, 'Mã câu'));
  if (new Set(ids).size !== ids.length) throw bad('Có câu hỏi bị lặp trong đề.');
  if (ids.length) {
    const { rows } = await q(`SELECT id, owner_id, shared, is_active, deleted_at FROM questions WHERE id = ANY($1)`, [ids]);
    const ok = new Map(rows.map((x) => [x.id, x]));
    for (const id of ids) {
      const x = ok.get(id);
      if (!x || x.deleted_at) throw bad('Có câu hỏi không còn tồn tại.');
      if (req.user.role !== 'admin' && x.owner_id !== req.user.id && !x.shared) throw forbidden('Có câu hỏi bạn không được dùng.');
    }
  }
  await tx(async (c) => {
    await c.query('DELETE FROM exam_questions WHERE exam_id = $1', [e.id]);
    for (let i = 0; i < items.length; i++) {
      const pts = num(items[i].points, { name: 'Điểm câu', min: 0.01, max: 100 });
      await c.query('INSERT INTO exam_questions(exam_id, question_id, position, points) VALUES ($1,$2,$3,$4)', [e.id, ids[i], i + 1, pts]);
    }
    await c.query('UPDATE exams SET updated_at = now() WHERE id = $1', [e.id]);
  });
  await audit(req, 'dat_cau_hoi_cho_bai', { type: 'exam', id: e.id, after: { count: items.length } });
  res.json(await examDetail(e));
}));

// Tạo đề theo ma trận: [{level, type, count}] — bốc ngẫu nhiên câu hoạt động, chưa có trong đề
r.post('/:id/matrix', staff, ah(async (req, res) => {
  const e = await loadExam(uuid(req.params.id), req.user);
  if (await submittedCount(e.id)) throw bad('Bài đã có học sinh làm nên không đổi được danh sách câu.');
  const rows = Array.isArray(req.body.rows) ? req.body.rows : [];
  const topic = (req.body.topic || '').toString().trim();
  const { rows: cur } = await q('SELECT question_id FROM exam_questions WHERE exam_id = $1', [e.id]);
  const taken = new Set(cur.map((x) => x.question_id));
  const picked = []; const shortage = [];
  for (const m of rows) {
    const level = oneOf(m.level, ['NB', 'TH', 'VD'], { name: 'Mức độ' });
    const type = oneOf(m.type, ['mcq', 'tf', 'short', 'essay'], { name: 'Dạng câu' });
    const count = int(m.count, { name: 'Số câu', min: 0, max: 100 });
    if (!count) continue;
    const p = [e.subject, e.grade, level, type];
    let where = `subject = $1 AND grade = $2 AND level = $3 AND type = $4 AND is_active AND deleted_at IS NULL`;
    if (req.user.role !== 'admin') { p.push(req.user.id); where += ` AND (owner_id = $${p.length} OR shared)`; }
    if (topic) { p.push(`%${topic}%`); where += ` AND topic ILIKE $${p.length}`; }
    const { rows: pool } = await q(`SELECT id, points FROM questions WHERE ${where}`, p);
    const avail = S.shuffle(pool.filter((x) => !taken.has(x.id)));
    const got = avail.slice(0, count);
    got.forEach((x) => { taken.add(x.id); picked.push(x); });
    if (got.length < count) shortage.push(`${level}/${type}: thiếu ${count - got.length} câu`);
  }
  await tx(async (c) => {
    let pos = cur.length;
    for (const x of picked) await c.query('INSERT INTO exam_questions(exam_id, question_id, position, points) VALUES ($1,$2,$3,$4)', [e.id, x.id, ++pos, x.points]);
  });
  await audit(req, 'tao_de_theo_ma_tran', { type: 'exam', id: e.id, after: { added: picked.length } });
  res.json({ added: picked.length, shortage, ...(await examDetail(e)) });
}));

r.post('/:id/publish', staff, ah(async (req, res) => {
  const e = await loadExam(uuid(req.params.id), req.user);
  const publish = req.body.publish !== false;
  if (publish) {
    const d = await examDetail(e);
    if (!d.questions.length) throw bad('Bài chưa có câu hỏi.');
    if (!d.classes.length) throw bad('Bài chưa được giao cho lớp nào.');
  } else {
    const { rows } = await q(`SELECT count(*)::int AS n FROM attempts WHERE exam_id = $1 AND status = 'in_progress' AND deleted_at IS NULL`, [e.id]);
    if (rows[0].n) throw bad(`Đang có ${rows[0].n} học sinh làm bài, chưa ẩn bài được.`);
  }
  await q(`UPDATE exams SET status = $2, updated_at = now() WHERE id = $1`, [e.id, publish ? 'published' : 'draft']);
  await audit(req, publish ? 'phat_hanh_bai' : 'an_bai', { type: 'exam', id: e.id });
  if (publish) {
    const { rows: sts } = await q(`SELECT u.id FROM users u JOIN exam_classes ec ON ec.class_id = u.class_id
                                   WHERE ec.exam_id = $1 AND u.deleted_at IS NULL AND u.status = 'active'`, [e.id]);
    for (const s of sts) {
      await q(`INSERT INTO notifications(user_id, title, body, link, is_test) VALUES ($1,$2,$3,$4,$5)`,
        [s.id, 'Có bài mới', `${e.title} – hạn ${new Date(e.end_at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}`, `#/bai/${e.slug}`, e.is_test]);
    }
  }
  res.json({ ok: true });
}));

r.post('/:id/copy', staff, ah(async (req, res) => {
  const e = await loadExam(uuid(req.params.id), req.user);
  const testMode = await settings.isTestMode();
  const now = new Date(); const end = new Date(Date.now() + 7 * 86400000);
  const n = await tx(async (c) => {
    const slug = `${slugify(e.title) || 'bai'}-${randomCode(5).toLowerCase()}`;
    const { rows } = await c.query(
      `INSERT INTO exams(owner_id, title, kind, subject, grade, start_at, end_at, duration_min, max_attempts, score_policy, shuffle_questions,
                         shuffle_options, show_result, release_mode, tf_scoring, grace_seconds, rules_text, rules_url, background_file_id, rules_file_id, slug, is_test)
       SELECT $2, title || ' (bản sao)', kind, subject, grade, $3, $4, duration_min, max_attempts, score_policy, shuffle_questions, shuffle_options,
              show_result, release_mode, tf_scoring, grace_seconds, rules_text, rules_url, background_file_id, rules_file_id, $5, $6
         FROM exams WHERE id = $1 RETURNING *`, [e.id, req.user.id, now, end, slug, testMode]);
    await c.query(`INSERT INTO exam_questions(exam_id, question_id, position, points) SELECT $2, question_id, position, points FROM exam_questions WHERE exam_id = $1`, [e.id, rows[0].id]);
    if (req.user.role === 'admin' || e.owner_id === req.user.id) {
      await c.query(`INSERT INTO exam_classes(exam_id, class_id) SELECT $2, class_id FROM exam_classes WHERE exam_id = $1`, [e.id, rows[0].id]);
    }
    return rows[0];
  });
  await audit(req, 'sao_chep_bai', { type: 'exam', id: n.id, before: { from: e.id } });
  res.json({ exam: n });
}));

r.delete('/:id', staff, ah(async (req, res) => {
  const e = await loadExam(uuid(req.params.id), req.user);
  await q('UPDATE exams SET deleted_at = now() WHERE id = $1', [e.id]);
  await audit(req, 'xoa_bai', { type: 'exam', id: e.id, before: { title: e.title } });
  res.json({ ok: true });
}));

r.get('/:id/qr.svg', staff, ah(async (req, res) => {
  const e = await loadExam(uuid(req.params.id), req.user);
  const link = `${req.protocol}://${req.get('host')}/#/bai/${e.slug}`;
  const svg = await QRCode.toString(link, { type: 'svg', margin: 2, color: { dark: '#2D2D3A', light: '#FFFFFF' } });
  res.type('image/svg+xml').send(svg);
}));

// Xem trước như học sinh (không lưu)
r.get('/:id/preview', staff, ah(async (req, res) => {
  const e = await loadExam(uuid(req.params.id), req.user);
  const rows = await examQuestionRows(e.id);
  const snap = AT.buildSnapshot(e, rows);
  res.json({ exam: { title: e.title, durationMin: e.duration_min }, questions: AT.clientQuestions(snap),
    key: Object.fromEntries(snap.questions.map((sq) => [sq.qid, sq.correct])) });
}));

async function examQuestionRows(examId) {
  const { rows } = await q(
    `SELECT qq.*, eq.points AS points FROM exam_questions eq JOIN questions qq ON qq.id = eq.question_id
      WHERE eq.exam_id = $1 ORDER BY eq.position`, [examId]);
  return rows;
}

// ---------------- Kết quả & thống kê ----------------
async function examData(e) {
  await AT.finalizeOverdue(e.id); // tự nộp bài quá hạn trước khi thống kê
  const { rows: assigned } = await q(
    `SELECT u.id, u.username, u.full_name, c.name AS class_name FROM users u
       JOIN classes c ON c.id = u.class_id JOIN exam_classes ec ON ec.class_id = c.id
      WHERE ec.exam_id = $1 AND u.role = 'student' AND u.deleted_at IS NULL AND u.status <> 'pending'
      ORDER BY c.name, u.student_no`, [e.id]);
  const { rows: attempts } = await q(
    `SELECT a.id, a.student_id, a.attempt_no, a.submitted_at, a.submit_mode, a.receipt_code, a.student_name, a.class_name, u.username,
            r.score10, r.n_correct, r.n_partial, r.n_wrong, r.n_blank, r.n_pending, r.version AS result_version
       FROM attempts a JOIN results r ON r.attempt_id = a.id AND r.is_current JOIN users u ON u.id = a.student_id
      WHERE a.exam_id = $1 AND a.status = 'submitted' AND a.deleted_at IS NULL ORDER BY a.submitted_at`, [e.id]);
  const { rows: inprog } = await q(`SELECT count(*)::int AS n FROM attempts WHERE exam_id = $1 AND status = 'in_progress' AND deleted_at IS NULL`, [e.id]);
  const picked = ST.pickPerStudent(attempts, e.score_policy);
  return { assigned, attempts, picked, inProgress: inprog[0].n };
}

r.get('/:id/results', staff, ah(async (req, res) => {
  const e = await loadExam(uuid(req.params.id), req.user);
  const d = await examData(e);
  const sum = ST.summary(d.assigned, d.picked);
  res.json({
    exam: { id: e.id, title: e.title, subject: e.subject, grade: e.grade, scorePolicy: e.score_policy, endAt: e.end_at, status: e.status, slug: e.slug },
    summary: sum, inProgress: d.inProgress,
    rows: d.picked.sort((a, b) => a.class_name.localeCompare(b.class_name, 'vi') || a.username.localeCompare(b.username))
      .map((p) => ({ attemptId: p.id, studentId: p.student_id, username: p.username, fullName: p.student_name, className: p.class_name,
        attempts: p.attempts, submittedAt: p.submitted_at, submitMode: p.submit_mode, score10: p.policyScore, rank: S.rank(p.policyScore),
        nCorrect: p.n_correct, nPartial: p.n_partial, nWrong: p.n_wrong, nBlank: p.n_blank, nPending: p.n_pending, receipt: p.receipt_code })),
    allAttempts: d.attempts.map((a) => ({ attemptId: a.id, studentId: a.student_id, no: a.attempt_no, submittedAt: a.submitted_at, score10: a.score10 })),
  });
}));

async function analysis(e, d) {
  const { rows: qs } = await q(
    `SELECT qq.id, qq.type, qq.level, qq.topic, qq.content, qq.options, qq.answer, eq.position
       FROM exam_questions eq JOIN questions qq ON qq.id = eq.question_id WHERE eq.exam_id = $1 ORDER BY eq.position`, [e.id]);
  const ids = d.picked.map((p) => p.id);
  const { rows: ans } = ids.length ? await q(
    `SELECT attempt_id, question_id, status, earned, max_points, answer, answer_label FROM attempt_answers WHERE attempt_id = ANY($1)`, [ids]) : { rows: [] };
  const scoreBy = new Map(d.picked.map((p) => [p.id, p.score10]));
  return { qs, ans, ...ST.itemAnalysis(qs, ans, scoreBy) };
}

r.get('/:id/stats', staff, ah(async (req, res) => {
  const e = await loadExam(uuid(req.params.id), req.user);
  const d = await examData(e);
  const an = await analysis(e, d);
  res.json({ summary: ST.summary(d.assigned, d.picked), items: an.items, byLevel: an.byLevel, byTopic: an.byTopic });
}));

// Báo cáo in (PDF bằng chức năng In của trình duyệt)
r.get('/:id/report', staff, ah(async (req, res) => {
  const e = await loadExam(uuid(req.params.id), req.user);
  const d = await examData(e);
  const an = await analysis(e, d);
  const s = await settings.all();
  res.json({ school: s.school_name, exam: { title: e.title, subject: e.subject, grade: e.grade, startAt: e.start_at, endAt: e.end_at, kind: e.kind },
    summary: ST.summary(d.assigned, d.picked), items: an.items, byLevel: an.byLevel,
    rows: d.picked.sort((a, b) => a.class_name.localeCompare(b.class_name, 'vi') || a.username.localeCompare(b.username))
      .map((p) => ({ username: p.username, fullName: p.student_name, className: p.class_name, score10: p.policyScore, rank: S.rank(p.policyScore) })),
    by: req.user.full_name, at: new Date() });
}));

r.get('/:id/export.xlsx', staff, ah(async (req, res) => {
  const e = await loadExam(uuid(req.params.id), req.user);
  const d = await examData(e);
  const an = await analysis(e, d);
  const byAttempt = new Map();
  for (const a of an.ans) { if (!byAttempt.has(a.attempt_id)) byAttempt.set(a.attempt_id, new Map()); byAttempt.get(a.attempt_id).set(a.question_id, a); }
  const sym = { correct: '✓', partial: '½', wrong: '✗', blank: '—', pending: 'chờ chấm', graded: '' };
  const picked = d.picked.sort((a, b) => a.class_name.localeCompare(b.class_name, 'vi') || a.username.localeCompare(b.username));
  const detailHeader = ['Mã HS', 'Họ và tên', 'Lớp', 'Điểm', ...an.qs.map((x, i) => `Câu ${i + 1}`)];
  const detailRows = picked.map((p) => [p.username, p.student_name, p.class_name, Math.round(p.policyScore * 100) / 100,
    ...an.qs.map((x) => { const a = byAttempt.get(p.id) && byAttempt.get(p.id).get(x.id); if (!a) return ''; return `${a.answer_label || ''} ${a.status === 'graded' ? a.earned : sym[a.status]}`.trim(); })]);
  const buf = await excel.exportResults({
    exam: e,
    rows: picked.map((p) => ({ username: p.username, fullName: p.student_name, className: p.class_name, attempts: p.attempts, submittedAt: p.submitted_at,
      nCorrect: p.n_correct, nPartial: p.n_partial, nWrong: p.n_wrong, nBlank: p.n_blank, nPending: p.n_pending, score10: p.policyScore, rank: S.rank(p.policyScore), receipt: p.receipt_code })),
    detailHeader, detailRows, items: an.items,
  });
  await audit(req, 'xuat_bao_cao_excel', { type: 'exam', id: e.id });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="ket-qua-${e.slug}.xlsx"`);
  res.send(buf);
}));

// Chi tiết 1 bài làm (theo thứ tự học sinh đã thấy)
r.get('/:id/attempts/:aid', staff, ah(async (req, res) => {
  const e = await loadExam(uuid(req.params.id), req.user);
  const { rows } = await q('SELECT * FROM attempts WHERE id = $1 AND exam_id = $2', [uuid(req.params.aid), e.id]);
  const a = rows[0]; if (!a) throw notFound();
  const { rows: items } = await q('SELECT * FROM attempt_answers WHERE attempt_id = $1 ORDER BY position', [a.id]);
  const { rows: results } = await q('SELECT version, score10, reason, created_at, is_current FROM results WHERE attempt_id = $1 ORDER BY version', [a.id]);
  const snapBy = new Map(a.snapshot.questions.map((sq) => [sq.qid, sq]));
  res.json({
    attempt: { id: a.id, studentName: a.student_name, className: a.class_name, no: a.attempt_no, startedAt: a.started_at, submittedAt: a.submitted_at,
      submitMode: a.submit_mode, receipt: a.receipt_code, status: a.status },
    results,
    items: items.map((it) => { const sq = snapBy.get(it.question_id) || {}; return {
      no: it.position, qid: it.question_id, type: it.type, level: it.level, content: sq.content, options: sq.options, answer: it.answer,
      answerLabel: it.answer_label, correctLabel: it.correct_label, status: it.status, earned: it.earned, max: it.max_points, comment: it.teacher_comment }; }),
  });
}));

r.delete('/:id/attempts/:aid', staff, ah(async (req, res) => {
  const e = await loadExam(uuid(req.params.id), req.user);
  const reason = str(req.body.reason, { name: 'lý do', required: true, max: 300 });
  const { rows } = await q('UPDATE attempts SET deleted_at = now() WHERE id = $1 AND exam_id = $2 AND deleted_at IS NULL RETURNING id, student_name', [uuid(req.params.aid), e.id]);
  if (!rows[0]) throw notFound();
  await audit(req, 'xoa_bai_nop', { type: 'attempt', id: rows[0].id, before: rows[0], after: { reason } });
  res.json({ ok: true });
}));

// ---------------- Chấm tự luận ----------------
r.get('/:id/essays', staff, ah(async (req, res) => {
  const e = await loadExam(uuid(req.params.id), req.user);
  await AT.finalizeOverdue(e.id);
  const { rows } = await q(
    `SELECT aa.attempt_id, aa.question_id, aa.position, aa.answer, aa.status, aa.earned, aa.max_points, aa.teacher_comment,
            a.student_name, a.class_name, a.snapshot
       FROM attempt_answers aa JOIN attempts a ON a.id = aa.attempt_id
      WHERE a.exam_id = $1 AND a.deleted_at IS NULL AND aa.type = 'essay' AND aa.status IN ('pending','graded')
      ORDER BY aa.status DESC, a.class_name, a.student_name`, [e.id]);
  res.json({ essays: rows.map((r0) => {
    const sq = r0.snapshot.questions.find((x) => x.qid === r0.question_id) || {};
    return { attemptId: r0.attempt_id, questionId: r0.question_id, no: r0.position, studentName: r0.student_name, className: r0.class_name,
      content: sq.content, guide: sq.correct && sq.correct.guide, answer: r0.answer, status: r0.status, earned: r0.earned, max: r0.max_points, comment: r0.teacher_comment };
  }) });
}));

r.post('/:id/grade', staff, ah(async (req, res) => {
  const e = await loadExam(uuid(req.params.id), req.user);
  const attemptId = uuid(req.body.attemptId); const qid = uuid(req.body.questionId);
  const comment = str(req.body.comment, { name: 'nhận xét', max: 2000 });
  const out = await tx(async (c) => {
    const { rows } = await c.query(
      `SELECT aa.max_points, aa.status FROM attempt_answers aa JOIN attempts a ON a.id = aa.attempt_id
        WHERE aa.attempt_id = $1 AND aa.question_id = $2 AND a.exam_id = $3 AND aa.type = 'essay'`, [attemptId, qid, e.id]);
    if (!rows[0] || !['pending', 'graded'].includes(rows[0].status)) throw bad('Câu này không ở trạng thái chờ chấm.');
    const score = num(req.body.score, { name: 'Điểm', min: 0, max: Number(rows[0].max_points) });
    if (Math.abs(score * 4 - Math.round(score * 4)) > 1e-9) throw bad('Điểm chấm theo bước 0,25.');
    await c.query(`UPDATE attempt_answers SET status = 'graded', earned = $3, teacher_comment = $4, graded_by = $5, graded_at = now()
                    WHERE attempt_id = $1 AND question_id = $2`, [attemptId, qid, score, comment || null, req.user.id]);
    return AT.rescore(c, attemptId, { reason: 'Chấm tự luận', userId: req.user.id });
  });
  await audit(req, 'cham_tu_luan', { type: 'attempt', id: attemptId, after: { questionId: qid, score: req.body.score } });
  if (out && out.result.n_pending === 0) {
    await q(`INSERT INTO notifications(user_id, title, body, link, is_test) VALUES ($1,$2,$3,$4,$5)`,
      [out.attempt.student_id, 'Đã có điểm bài tự luận', `${e.title}: ${(Math.round(out.result.score10 * 100) / 100).toLocaleString('vi-VN')} điểm`, `#/ket-qua/${attemptId}`, out.attempt.is_test]);
  }
  res.json({ result: out && out.result });
}));

// ---------------- Chấm lại theo đáp án hiện tại trong ngân hàng (C07) ----------------
r.post('/:id/regrade', staff, ah(async (req, res) => {
  const e = await loadExam(uuid(req.params.id), req.user);
  const reason = str(req.body.reason, { name: 'lý do chấm lại', required: true, max: 300 });
  await AT.finalizeOverdue(e.id);
  const { rows: bank } = await q(`SELECT qq.id, qq.type, qq.answer FROM exam_questions eq JOIN questions qq ON qq.id = eq.question_id WHERE eq.exam_id = $1`, [e.id]);
  const bankBy = new Map(bank.map((b) => [b.id, b]));
  const { rows: atts } = await q(`SELECT id FROM attempts WHERE exam_id = $1 AND status = 'submitted' AND deleted_at IS NULL`, [e.id]);
  const update = (snap) => {
    for (const sq of snap.questions) {
      const b = bankBy.get(sq.qid);
      if (!b || b.type !== sq.type || sq.type === 'essay') continue;
      if (sq.type === 'mcq' && !sq.options.some((o) => o.id === b.answer.optionId)) continue;
      if (sq.type === 'tf' && !sq.options.every((o) => typeof (b.answer.map || {})[o.id] === 'boolean')) continue;
      sq.correct = b.answer;
    }
    return snap;
  };
  let changed = 0; const notify = [];
  await tx(async (c) => {
    for (const a of atts) {
      const out = await AT.rescore(c, a.id, { reason, userId: req.user.id, snapshotUpdate: update });
      if (out && out.changed) { changed++; notify.push(out); }
    }
  });
  for (const o of notify) {
    await q(`INSERT INTO notifications(user_id, title, body, link, is_test) VALUES ($1,$2,$3,$4,$5)`,
      [o.attempt.student_id, 'Điểm của em đã được cập nhật', `${e.title}: ${(Math.round(o.prev.score10 * 100) / 100).toLocaleString('vi-VN')} → ${(Math.round(o.result.score10 * 100) / 100).toLocaleString('vi-VN')} (${reason})`, `#/ket-qua/${o.attempt.id}`, o.attempt.is_test]);
  }
  await audit(req, 'cham_lai', { type: 'exam', id: e.id, after: { reason, attempts: atts.length, changed } });
  res.json({ attempts: atts.length, changed });
}));

// ---------------- Gia hạn / cho làm lại (B08) ----------------
r.get('/:id/extensions', staff, ah(async (req, res) => {
  const e = await loadExam(uuid(req.params.id), req.user);
  const { rows } = await q(`SELECT x.*, u.full_name, u.username, c.full_name AS by_name FROM extensions x JOIN users u ON u.id = x.student_id
                             LEFT JOIN users c ON c.id = x.created_by WHERE x.exam_id = $1 ORDER BY x.created_at DESC`, [e.id]);
  res.json({ extensions: rows });
}));

r.post('/:id/extensions', staff, ah(async (req, res) => {
  const e = await loadExam(uuid(req.params.id), req.user);
  const ids = (Array.isArray(req.body.studentIds) ? req.body.studentIds : []).map((x) => uuid(x));
  if (!ids.length) throw bad('Chọn ít nhất 1 học sinh.');
  const extraMinutes = int(req.body.extraMinutes, { name: 'Số phút thêm', min: 0, max: 600, def: 0 });
  const extraAttempts = int(req.body.extraAttempts, { name: 'Số lần làm thêm', min: 0, max: 10, def: 0 });
  const newEndAt = req.body.newEndAt ? new Date(req.body.newEndAt) : null;
  if (newEndAt && isNaN(newEndAt)) throw bad('Hạn mới không hợp lệ.');
  const reason = str(req.body.reason, { name: 'lý do', required: true, max: 300 });
  if (!extraMinutes && !extraAttempts && !newEndAt) throw bad('Chưa chọn nội dung gia hạn.');
  await tx(async (c) => {
    for (const sid of ids) {
      const { rows } = await c.query(`SELECT 1 FROM users u JOIN exam_classes ec ON ec.class_id = u.class_id WHERE u.id = $1 AND ec.exam_id = $2`, [sid, e.id]);
      if (!rows[0]) throw bad('Có học sinh không thuộc lớp được giao bài.');
      await c.query(`INSERT INTO extensions(exam_id, student_id, extra_minutes, new_end_at, extra_attempts, reason, created_by)
                     VALUES ($1,$2,$3,$4,$5,$6,$7)`, [e.id, sid, extraMinutes, newEndAt, extraAttempts, reason, req.user.id]);
      // Bài đang làm: cộng thêm thời gian ngay
      if (extraMinutes) await c.query(`UPDATE attempts SET bonus_seconds = bonus_seconds + $3 WHERE exam_id = $1 AND student_id = $2 AND status = 'in_progress'`, [e.id, sid, extraMinutes * 60]);
      if (newEndAt) await c.query(`UPDATE attempts SET deadline_at = GREATEST(deadline_at, LEAST($3::timestamptz, CASE WHEN $4::int IS NULL THEN $3::timestamptz ELSE started_at + make_interval(mins => $4::int) END))
                                    WHERE exam_id = $1 AND student_id = $2 AND status = 'in_progress'`, [e.id, sid, newEndAt, e.duration_min]);
    }
  });
  await audit(req, 'gia_han', { type: 'exam', id: e.id, after: { studentIds: ids, extraMinutes, extraAttempts, newEndAt, reason } });
  res.json({ ok: true });
}));

// Nhắc học sinh chưa nộp
r.post('/:id/remind', staff, ah(async (req, res) => {
  const e = await loadExam(uuid(req.params.id), req.user);
  const d = await examData(e);
  const sum = ST.summary(d.assigned, d.picked);
  for (const s of sum.notSubmitted) {
    await q(`INSERT INTO notifications(user_id, title, body, link, is_test) VALUES ($1,$2,$3,$4,$5)`,
      [s.id, 'Thầy cô nhắc em làm bài', `${e.title} – hạn ${new Date(e.end_at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}`, `#/bai/${e.slug}`, e.is_test]);
  }
  await audit(req, 'nhac_hoc_sinh', { type: 'exam', id: e.id, after: { count: sum.notSubmitted.length } });
  res.json({ reminded: sum.notSubmitted.length });
}));

module.exports = r;
module.exports.examQuestionRows = examQuestionRows;
