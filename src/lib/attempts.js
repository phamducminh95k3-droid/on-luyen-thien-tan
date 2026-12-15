// Lõi làm bài: ảnh chụp đề (C03), hạn chót, nộp bài nguyên tử (C04), chấm lại có phiên bản (C07)
const crypto = require('crypto');
const { q, tx } = require('../db');
const S = require('./scoring');
const { randomCode } = require('./text');

/** Tạo ảnh chụp đề cho 1 lượt làm bài */
function buildSnapshot(exam, rows) {
  // rows: câu hỏi của đề (đã kèm points của đề) theo position
  const ordered = exam.shuffle_questions ? S.shuffle(rows) : rows.slice();
  return {
    v: 1,
    tf_scoring: exam.tf_scoring,
    questions: ordered.map((qq) => ({
      qid: qq.id,
      version: qq.version,
      type: qq.type,
      level: qq.level,
      topic: qq.topic,
      points: Number(qq.points),
      content: qq.content,
      mediaFileId: qq.media_file_id,
      mediaUrl: qq.media_url,
      // Nhiều lựa chọn: trộn phương án nếu bật. Đúng–Sai: giữ thứ tự ý a→d (độ khó tăng dần)
      options: qq.type === 'mcq' && exam.shuffle_options ? S.shuffle(qq.options) : qq.options,
      correct: qq.answer,
      explanation: qq.explanation,
    })),
  };
}

/** Bản gửi cho trình duyệt: KHÔNG có đáp án, KHÔNG có lời giải */
function clientQuestions(snapshot) {
  return snapshot.questions.map((sq, i) => ({
    qid: sq.qid, no: i + 1, type: sq.type, points: sq.points, content: sq.content,
    mediaUrl: sq.mediaFileId ? `/api/files/${sq.mediaFileId}` : sq.mediaUrl || null,
    mediaIsLink: !sq.mediaFileId && !!sq.mediaUrl,
    options: (sq.options || []).map((o, k) => ({ id: o.id, text: o.text, label: sq.type === 'mcq' ? S.MCQ_LABELS[k] : `${S.TF_LABELS[k]})` })),
  }));
}

const effectiveDeadline = (a) => new Date(new Date(a.deadline_at).getTime() + (a.bonus_seconds || 0) * 1000);

/** Làm sạch câu trả lời theo dạng câu, bỏ mã câu lạ */
function sanitizeAnswers(snapshot, answers) {
  const out = {};
  if (!answers || typeof answers !== 'object') return out;
  for (const sq of snapshot.questions) {
    const v = answers[sq.qid];
    if (v === undefined || v === null) continue;
    if (sq.type === 'mcq') { if (typeof v === 'string' && sq.options.some((o) => o.id === v)) out[sq.qid] = v; }
    else if (sq.type === 'tf') {
      if (typeof v === 'object' && !Array.isArray(v)) {
        const m = {};
        for (const o of sq.options) if (v[o.id] === true || v[o.id] === false) m[o.id] = v[o.id];
        if (Object.keys(m).length) out[sq.qid] = m;
      }
    } else if (sq.type === 'short') { if (typeof v === 'string' || typeof v === 'number') out[sq.qid] = String(v).slice(0, 200); }
    else if (sq.type === 'essay') {
      const text = typeof v === 'object' ? (v.text || '').toString().slice(0, 20000) : String(v).slice(0, 20000);
      const files = typeof v === 'object' && Array.isArray(v.files) ? v.files.filter((f) => typeof f === 'string').slice(0, 5) : [];
      if (text || files.length) out[sq.qid] = { text, files };
    }
  }
  return out;
}

/** Ghi bảng chi tiết từng câu + kết quả (dùng chung cho nộp bài và chấm lại). Chạy TRONG giao dịch. */
async function writeScore(c, attempt, answers, scored, { version, reason, userId, comments = {} }) {
  await c.query('DELETE FROM attempt_answers WHERE attempt_id = $1', [attempt.id]);
  const snap = attempt.snapshot;
  for (let i = 0; i < scored.items.length; i++) {
    const it = scored.items[i]; const sq = snap.questions[i];
    if (it.qid !== sq.qid) throw new Error('Lệch câu khi ghi kết quả');
    await c.query(
      `INSERT INTO attempt_answers(attempt_id, position, question_id, question_version, type, level, topic, option_order, answer, answer_label,
                                   correct, correct_label, status, correct_count, earned, max_points, teacher_comment, graded_by, graded_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
      [attempt.id, it.position, sq.qid, sq.version, sq.type, sq.level, sq.topic || '', JSON.stringify((sq.options || []).map((o) => o.id)),
        answers[sq.qid] === undefined ? null : JSON.stringify(answers[sq.qid]), it.answerLabel, JSON.stringify(sq.correct || {}),
        it.correctLabel, it.status, it.correctCount, it.earned, it.max,
        comments[sq.qid] ? comments[sq.qid].comment : null, comments[sq.qid] ? comments[sq.qid].by : null, comments[sq.qid] ? comments[sq.qid].at : null]);
  }
  // Kiểm tra toàn vẹn: số dòng chi tiết phải bằng số câu của đề
  const { rows: cnt } = await c.query('SELECT count(*)::int AS n FROM attempt_answers WHERE attempt_id = $1', [attempt.id]);
  if (cnt[0].n !== snap.questions.length) throw new Error(`Lưu thiếu câu (${cnt[0].n}/${snap.questions.length}) — đã hủy`);
  await c.query('UPDATE results SET is_current = false WHERE attempt_id = $1', [attempt.id]);
  const hash = S.integrityHash(attempt.id, answers, scored);
  const { rows } = await c.query(
    `INSERT INTO results(attempt_id, version, n_correct, n_partial, n_wrong, n_blank, n_pending, earned, total_points, score10,
                         integrity_hash, reason, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
    [attempt.id, version, scored.count.correct, scored.count.partial, scored.count.wrong, scored.count.blank, scored.count.pending,
      scored.earned, scored.total, scored.score10, hash, reason || null, userId || null]);
  return rows[0];
}

/**
 * Nộp bài — nguyên tử & chống trùng: khóa dòng attempt; nếu đã nộp thì trả kết quả cũ.
 * finalAnswers: câu trả lời gửi kèm khi bấm nộp (undefined → dùng bản nháp).
 */
async function submitAttempt(attemptId, { finalAnswers, mode = 'tu_nop', deviceId, studentId } = {}) {
  return tx(async (c) => {
    const { rows } = await c.query('SELECT * FROM attempts WHERE id = $1 FOR UPDATE', [attemptId]);
    const a = rows[0];
    if (!a) throw Object.assign(new Error('Không tìm thấy bài làm.'), { status: 404 });
    if (studentId && a.student_id !== studentId) throw Object.assign(new Error('Không phải bài của em.'), { status: 403 });
    if (a.status === 'submitted') {
      const { rows: r } = await c.query('SELECT * FROM results WHERE attempt_id = $1 AND is_current', [a.id]);
      return { attempt: a, result: r[0], already: true };
    }
    if (deviceId && a.device_id && a.device_id !== deviceId) {
      throw Object.assign(new Error('Bài đang được làm trên thiết bị khác.'), { status: 409, code: 'other_device' });
    }
    const { rows: ex } = await c.query('SELECT grace_seconds FROM exams WHERE id = $1', [a.exam_id]);
    const grace = (ex[0] ? ex[0].grace_seconds : 120) * 1000;
    const deadline = effectiveDeadline(a).getTime();
    let answers = a.draft || {};
    if (finalAnswers !== undefined && Date.now() <= deadline + grace) answers = sanitizeAnswers(a.snapshot, finalAnswers);
    if (Date.now() > deadline + grace && mode === 'tu_nop') mode = 'het_gio';
    const scored = S.scoreAttempt(a.snapshot, answers);
    const receipt = `BN-${a.class_name}-${randomCode(6)}`;
    await c.query(`UPDATE attempts SET status = 'submitted', submitted_at = now(), submit_mode = $2, draft = $3, receipt_code = $4
                    WHERE id = $1`, [a.id, mode, JSON.stringify(answers), receipt]);
    a.draft = answers;
    const result = await writeScore(c, a, answers, scored, { version: 1 });
    return { attempt: { ...a, status: 'submitted', receipt_code: receipt, submit_mode: mode }, result, already: false };
  });
}

/** Tự nộp các bài đã quá hạn (+ thời gian ân hạn). examId tùy chọn. Trả về số bài đã nộp. */
async function finalizeOverdue(examId) {
  const p = []; let extra = '';
  if (examId) { p.push(examId); extra = ` AND a.exam_id = $1`; }
  const { rows } = await q(
    `SELECT a.id FROM attempts a JOIN exams e ON e.id = a.exam_id
      WHERE a.status = 'in_progress' AND a.deleted_at IS NULL${extra}
        AND now() > a.deadline_at + make_interval(secs => a.bonus_seconds + e.grace_seconds)`, p);
  let n = 0;
  for (const r of rows) {
    try { const out = await submitAttempt(r.id, { mode: 'het_gio' }); if (!out.already) n++; }
    catch (e) { console.error('Tự nộp lỗi', r.id, e.message); }
  }
  return n;
}

/** Chấm lại 1 bài đã nộp (giữ điểm tự luận đã chấm). Chạy trong giao dịch c. */
async function rescore(c, attemptId, { reason, userId, snapshotUpdate }) {
  const { rows } = await c.query('SELECT * FROM attempts WHERE id = $1 FOR UPDATE', [attemptId]);
  const a = rows[0];
  if (!a || a.status !== 'submitted') return null;
  if (snapshotUpdate) {
    a.snapshot = snapshotUpdate(a.snapshot) || a.snapshot;
    await c.query('UPDATE attempts SET snapshot = $2 WHERE id = $1', [a.id, JSON.stringify(a.snapshot)]);
  }
  const { rows: old } = await c.query('SELECT question_id, status, earned, teacher_comment, graded_by, graded_at FROM attempt_answers WHERE attempt_id = $1', [a.id]);
  const essayScores = {}; const comments = {};
  for (const o of old) {
    if (o.status === 'graded') essayScores[o.question_id] = Number(o.earned);
    if (o.teacher_comment || o.graded_by) comments[o.question_id] = { comment: o.teacher_comment, by: o.graded_by, at: o.graded_at };
  }
  const answers = a.draft || {};
  const scored = S.scoreAttempt(a.snapshot, answers, essayScores);
  const { rows: cur } = await c.query('SELECT * FROM results WHERE attempt_id = $1 AND is_current', [a.id]);
  const prev = cur[0];
  const { rows: mv } = await c.query('SELECT max(version)::int AS v FROM results WHERE attempt_id = $1', [a.id]);
  const result = await writeScore(c, a, answers, scored, { version: (mv[0].v || 0) + 1, reason, userId, comments });
  return { attempt: a, prev, result, changed: !prev || Math.abs(prev.score10 - result.score10) > 1e-9 };
}

const newDeviceId = () => crypto.randomUUID();

module.exports = { buildSnapshot, clientQuestions, effectiveDeadline, sanitizeAnswers, submitAttempt, finalizeOverdue, rescore, writeScore, newDeviceId };
