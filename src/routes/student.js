// Phía học sinh: danh sách bài, bắt đầu, tự lưu, nộp, xem kết quả
const express = require('express');
const multer = require('multer');
const { q, tx } = require('../db');
const { ah, bad, notFound, forbidden, conflict, str, uuid, HttpError } = require('../lib/http');
const A = require('../lib/auth');
const { audit } = require('../lib/audit');
const AT = require('../lib/attempts');
const S = require('../lib/scoring');
const storage = require('../lib/storage');
const jobs = require('../lib/jobs');
const { examQuestionRows } = require('./exams');

const r = express.Router();
const student = A.requireRole('student');
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 6 * 1024 * 1024 } });

/** Thông tin bài + quyền làm của 1 học sinh (đã tính gia hạn) */
async function examForStudent(where, param, user) {
  const { rows } = await q(
    `SELECT e.* FROM exams e JOIN exam_classes ec ON ec.exam_id = e.id
      WHERE ${where} AND ec.class_id = $2 AND e.status = 'published' AND e.deleted_at IS NULL`, [param, user.class_id]);
  const e = rows[0];
  if (!e) throw notFound('Không tìm thấy bài, hoặc bài không được giao cho lớp của em.');
  const { rows: ext } = await q(
    `SELECT COALESCE(sum(extra_minutes),0)::int AS mins, COALESCE(sum(extra_attempts),0)::int AS att, max(new_end_at) AS end_at
       FROM extensions WHERE exam_id = $1 AND student_id = $2`, [e.id, user.id]);
  const x = ext[0];
  const endAt = x.end_at && new Date(x.end_at) > new Date(e.end_at) ? new Date(x.end_at) : new Date(e.end_at);
  const { rows: at } = await q(
    `SELECT a.id, a.status, a.attempt_no, a.submitted_at, r.score10, r.n_pending
       FROM attempts a LEFT JOIN results r ON r.attempt_id = a.id AND r.is_current
      WHERE a.exam_id = $1 AND a.student_id = $2 AND a.deleted_at IS NULL ORDER BY a.attempt_no`, [e.id, user.id]);
  const maxAttempts = e.max_attempts + x.att;
  const now = Date.now();
  const state = now < new Date(e.start_at).getTime() ? 'chua_mo' : now > endAt.getTime() ? 'da_dong' : 'dang_mo';
  const inProgress = at.find((a) => a.status === 'in_progress');
  const used = at.length;
  const released = e.release_mode === 'immediate' || now > new Date(e.end_at).getTime();
  return { e, endAt, extraMinutes: x.mins, maxAttempts, used, state, inProgress, attempts: at, released,
    canStart: state === 'dang_mo' && (inProgress || used < maxAttempts) };
}

function attemptScore(e, attempts) {
  const done = attempts.filter((a) => a.status === 'submitted' && a.score10 !== null);
  if (!done.length) return null;
  if (e.score_policy === 'last') return done[done.length - 1].score10;
  if (e.score_policy === 'average') return done.reduce((s, a) => s + a.score10, 0) / done.length;
  return Math.max(...done.map((a) => a.score10));
}

r.get('/exams', student, ah(async (req, res) => {
  await AT.finalizeOverdue();
  const { rows } = await q(
    `SELECT e.id, e.slug FROM exams e JOIN exam_classes ec ON ec.exam_id = e.id
      WHERE ec.class_id = $1 AND e.status = 'published' AND e.deleted_at IS NULL ORDER BY e.end_at`, [req.user.class_id]);
  const out = [];
  for (const row of rows) {
    const s = await examForStudent('e.id = $1', row.id, req.user);
    out.push({ id: s.e.id, slug: s.e.slug, title: s.e.title, subject: s.e.subject, kind: s.e.kind, startAt: s.e.start_at, endAt: s.endAt,
      durationMin: s.e.duration_min, state: s.state, used: s.used, maxAttempts: s.maxAttempts, inProgressId: s.inProgress ? s.inProgress.id : null,
      score: s.released ? attemptScore(s.e, s.attempts) : null, released: s.released, pending: s.attempts.some((a) => a.n_pending > 0),
      lastAttemptId: s.attempts.length ? s.attempts[s.attempts.length - 1].id : null, canStart: !!s.canStart });
  }
  res.json({ exams: out });
}));

r.get('/exams/:slug', student, ah(async (req, res) => {
  const s = await examForStudent('e.slug = $1', str(req.params.slug, { name: 'link', max: 80 }), req.user);
  const { rows: n } = await q('SELECT count(*)::int AS n FROM exam_questions WHERE exam_id = $1', [s.e.id]);
  res.json({ exam: { id: s.e.id, slug: s.e.slug, title: s.e.title, subject: s.e.subject, kind: s.e.kind, startAt: s.e.start_at, endAt: s.endAt,
    durationMin: s.e.duration_min, extraMinutes: s.extraMinutes, questions: n[0].n, rulesText: s.e.rules_text, rulesUrl: s.e.rules_url,
    rulesFileUrl: s.e.rules_file_id ? `/api/files/${s.e.rules_file_id}` : null,
    backgroundUrl: s.e.background_file_id ? `/api/files/${s.e.background_file_id}` : null },
  state: s.state, used: s.used, maxAttempts: s.maxAttempts, canStart: !!s.canStart, inProgressId: s.inProgress ? s.inProgress.id : null,
  attempts: s.attempts.map((a) => ({ id: a.id, no: a.attempt_no, status: a.status, submittedAt: a.submitted_at, score10: s.released ? a.score10 : null, pending: a.n_pending > 0 })) });
}));

function attemptView(a, e) {
  return { attemptId: a.id, attemptNo: a.attempt_no, deadline: AT.effectiveDeadline(a), serverNow: new Date(),
    exam: { title: e.title, subject: e.subject, backgroundUrl: e.background_file_id ? `/api/files/${e.background_file_id}` : null, slug: e.slug },
    questions: AT.clientQuestions(a.snapshot), draft: a.draft || {}, deviceId: a.device_id };
}

r.post('/exams/:slug/start', student, ah(async (req, res) => {
  const deviceId = str(req.body.deviceId, { name: 'thiết bị', required: true, max: 80 });
  const s = await examForStudent('e.slug = $1', str(req.params.slug, { name: 'link', max: 80 }), req.user);
  if (s.inProgress) {
    const { rows } = await q('UPDATE attempts SET device_id = $2 WHERE id = $1 RETURNING *', [s.inProgress.id, deviceId]);
    jobs.touchAttempt();
    return res.json(attemptView(rows[0], s.e));
  }
  if (s.state === 'chua_mo') throw bad('Bài chưa đến giờ mở.');
  if (s.state === 'da_dong') throw bad('Bài đã đóng.');
  if (s.used >= s.maxAttempts) throw bad('Em đã dùng hết số lần làm bài.');
  const qrows = await examQuestionRows(s.e.id);
  if (!qrows.length) throw bad('Bài chưa có câu hỏi.');
  const snap = AT.buildSnapshot(s.e, qrows);
  const start = new Date();
  const byDuration = s.e.duration_min ? new Date(start.getTime() + (s.e.duration_min + s.extraMinutes) * 60000) : null;
  const deadline = byDuration && byDuration < s.endAt ? byDuration : s.endAt;
  const a = await tx(async (c) => {
    const { rows } = await c.query(
      `INSERT INTO attempts(exam_id, student_id, attempt_no, started_at, deadline_at, snapshot, device_id, student_name, class_name, is_test)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [s.e.id, req.user.id, s.used + 1, start, deadline, JSON.stringify(snap), deviceId, req.user.full_name, req.user.class_name, s.e.is_test]);
    return rows[0];
  }).catch((err) => { if (err.code === '23505') throw conflict('Em vừa bắt đầu bài này ở nơi khác. Hãy tải lại trang.'); throw err; });
  jobs.touchAttempt();
  await audit(req, 'bat_dau_lam_bai', { type: 'attempt', id: a.id, after: { exam: s.e.id } });
  res.json(attemptView(a, s.e));
}));

async function myAttempt(id, user, lock) {
  const { rows } = await q(`SELECT a.*, e.title, e.subject, e.background_file_id, e.slug, e.grace_seconds, e.show_result, e.release_mode, e.end_at
                              FROM attempts a JOIN exams e ON e.id = a.exam_id WHERE a.id = $1 AND a.deleted_at IS NULL`, [id]);
  const a = rows[0];
  if (!a) throw notFound('Không tìm thấy bài làm.');
  if (a.student_id !== user.id) throw forbidden('Đây không phải bài của em.');
  return a;
}

r.get('/attempts/:id', student, ah(async (req, res) => {
  const a = await myAttempt(uuid(req.params.id), req.user);
  if (a.status === 'submitted') return res.json({ submitted: true, attemptId: a.id });
  if (Date.now() > AT.effectiveDeadline(a).getTime() + a.grace_seconds * 1000) {
    await AT.submitAttempt(a.id, { mode: 'het_gio' });
    return res.json({ submitted: true, attemptId: a.id });
  }
  res.json({ ...attemptView(a, a), otherDevice: req.query.deviceId && a.device_id !== req.query.deviceId });
}));

r.post('/attempts/:id/takeover', student, ah(async (req, res) => {
  const deviceId = str(req.body.deviceId, { name: 'thiết bị', required: true, max: 80 });
  const a = await myAttempt(uuid(req.params.id), req.user);
  if (a.status !== 'in_progress') return res.json({ submitted: true, attemptId: a.id });
  await q('UPDATE attempts SET device_id = $2 WHERE id = $1', [a.id, deviceId]);
  await audit(req, 'doi_thiet_bi_lam_bai', { type: 'attempt', id: a.id });
  a.device_id = deviceId;
  res.json(attemptView(a, a));
}));

// Tự lưu nháp: gửi TOÀN BỘ câu trả lời hiện có (bỏ qua được nếu trùng lặp)
r.patch('/attempts/:id/draft', student, ah(async (req, res) => {
  const id = uuid(req.params.id);
  const deviceId = str(req.body.deviceId, { name: 'thiết bị', required: true, max: 80 });
  const a = await myAttempt(id, req.user);
  if (a.status === 'submitted') return res.status(410).json({ error: 'Bài đã nộp.', submitted: true, attemptId: a.id });
  if (a.device_id && a.device_id !== deviceId) throw conflict('Bài đang được làm trên thiết bị khác.', { code: 'other_device' });
  const deadline = AT.effectiveDeadline(a).getTime();
  if (Date.now() > deadline + a.grace_seconds * 1000) {
    await AT.submitAttempt(a.id, { mode: 'het_gio' });
    return res.status(410).json({ error: 'Đã hết giờ, bài đã được nộp tự động.', submitted: true, attemptId: a.id });
  }
  const clean = AT.sanitizeAnswers(a.snapshot, req.body.answers);
  await q(`UPDATE attempts SET draft = $2, draft_saved_at = now() WHERE id = $1 AND status = 'in_progress'`, [a.id, JSON.stringify(clean)]);
  jobs.touchAttempt();
  res.json({ ok: true, savedAt: new Date(), deadline: AT.effectiveDeadline(a), answered: Object.keys(clean).length });
}));

r.post('/attempts/:id/submit', student, ah(async (req, res) => {
  const id = uuid(req.params.id);
  await myAttempt(id, req.user);
  const out = await AT.submitAttempt(id, { finalAnswers: req.body.answers, deviceId: req.body.deviceId, studentId: req.user.id })
    .catch((e) => { if (e.status) throw new HttpError(e.status, e.message, e.code ? { code: e.code } : undefined); throw e; });
  if (!out.already) await audit(req, 'nop_bai', { type: 'attempt', id, after: { receipt: out.attempt.receipt_code, mode: out.attempt.submit_mode } });
  res.json({ attemptId: id, receipt: out.attempt.receipt_code, submittedAt: out.attempt.submitted_at || new Date(),
    answered: Object.keys(out.attempt.draft || {}).length, total: out.attempt.snapshot.questions.length, already: out.already });
}));

// Kết quả theo cài đặt hiển thị của bài
r.get('/attempts/:id/result', student, ah(async (req, res) => {
  const a = await myAttempt(uuid(req.params.id), req.user);
  if (a.status !== 'submitted') throw bad('Bài chưa nộp.');
  const { rows } = await q('SELECT * FROM results WHERE attempt_id = $1 AND is_current', [a.id]);
  const r0 = rows[0];
  const released = a.release_mode === 'immediate' || Date.now() > new Date(a.end_at).getTime();
  const base = { attemptId: a.id, title: a.title, subject: a.subject, receipt: a.receipt_code, submittedAt: a.submitted_at, submitMode: a.submit_mode,
    total: a.snapshot.questions.length, answered: Object.keys(a.draft || {}).length, released, releaseAt: a.end_at, slug: a.slug };
  if (!released) return res.json(base);
  const out = { ...base, score10: r0.score10, rank: S.rank(r0.score10), nCorrect: r0.n_correct, nPartial: r0.n_partial, nWrong: r0.n_wrong,
    nBlank: r0.n_blank, nPending: r0.n_pending, version: r0.version, reason: r0.reason, showResult: a.show_result };
  if (a.show_result !== 'score') {
    const { rows: items } = await q('SELECT * FROM attempt_answers WHERE attempt_id = $1 ORDER BY position', [a.id]);
    const snapBy = new Map(a.snapshot.questions.map((sq) => [sq.qid, sq]));
    out.items = items.map((it) => {
      const sq = snapBy.get(it.question_id);
      const o = { no: it.position, qid: it.question_id, type: it.type, content: sq.content, status: it.status, earned: it.earned, max: it.max_points,
        answerLabel: it.answer_label, comment: it.teacher_comment,
        options: (sq.options || []).map((x, k) => ({ id: x.id, text: x.text, label: sq.type === 'mcq' ? S.MCQ_LABELS[k] : `${S.TF_LABELS[k]})` })),
        answer: it.answer };
      if (a.show_result === 'full') { o.correctLabel = it.correct_label; o.correct = sq.type === 'essay' ? null : sq.correct; o.explanation = sq.explanation; }
      return o;
    });
  }
  res.json(out);
}));

r.post('/attempts/:id/report', student, ah(async (req, res) => {
  const a = await myAttempt(uuid(req.params.id), req.user);
  if (a.status !== 'submitted') throw bad('Em chỉ báo lỗi câu hỏi sau khi nộp bài.');
  const qid = uuid(req.body.questionId);
  if (!a.snapshot.questions.some((x) => x.qid === qid)) throw bad('Câu hỏi không thuộc bài này.');
  const message = str(req.body.message, { name: 'nội dung', required: true, max: 1000 });
  await q(`INSERT INTO question_reports(question_id, exam_id, attempt_id, student_id, message, is_test) VALUES ($1,$2,$3,$4,$5,$6)`,
    [qid, a.exam_id, a.id, req.user.id, message, a.is_test]);
  res.json({ ok: true });
}));

// Tải ảnh/PDF bài tự luận (tối đa 5 tệp mỗi câu — kiểm ở sanitize)
r.post('/attempts/:id/files', student, upload.single('file'), ah(async (req, res) => {
  const a = await myAttempt(uuid(req.params.id), req.user);
  if (a.status !== 'in_progress') throw bad('Bài đã nộp.');
  if (!req.file) throw bad('Chưa chọn tệp.');
  const f = await storage.saveUpload({ buffer: req.file.buffer, mime: req.file.mimetype, name: req.file.originalname, kind: 'essay',
    ownerId: req.user.id, isTest: a.is_test, allowed: ['image', 'pdf'] });
  res.json({ file: { id: f.id, name: f.original_name, mime: f.mime, url: `/api/files/${f.id}` } });
}));

module.exports = r;
