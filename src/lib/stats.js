// Thống kê & phân tích câu hỏi (C08) — hàm thuần
const { rank, MCQ_LABELS, TF_LABELS } = require('./scoring');

/** Chọn 1 kết quả đại diện cho mỗi học sinh theo chính sách nhiều lần làm */
function pickPerStudent(attempts, policy) {
  const by = new Map();
  for (const a of attempts) { if (!by.has(a.student_id)) by.set(a.student_id, []); by.get(a.student_id).push(a); }
  const out = [];
  for (const [sid, list] of by) {
    list.sort((x, y) => new Date(x.submitted_at) - new Date(y.submitted_at));
    let chosen; let score;
    if (policy === 'last') { chosen = list[list.length - 1]; score = chosen.score10; }
    else if (policy === 'average') { chosen = list[list.length - 1]; score = list.reduce((s, a) => s + a.score10, 0) / list.length; }
    else { chosen = list.reduce((b, a) => (a.score10 > b.score10 ? a : b), list[0]); score = chosen.score10; }
    out.push({ ...chosen, student_id: sid, policyScore: score, attempts: list.length, pendingAny: list.some((a) => a.n_pending > 0) });
  }
  return out;
}

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
function median(xs) {
  if (!xs.length) return null;
  const s = xs.slice().sort((a, b) => a - b); const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function summary(assigned, picked) {
  const scores = picked.map((p) => p.policyScore);
  const bins = Array(10).fill(0);
  for (const s of scores) bins[Math.min(9, Math.floor(s))]++;
  const ranks = { 'Tốt': 0, 'Khá': 0, 'Đạt': 0, 'Chưa đạt': 0 };
  for (const s of scores) ranks[rank(s)]++;
  const submittedIds = new Set(picked.map((p) => p.student_id));
  const classes = new Map();
  for (const s of assigned) {
    if (!classes.has(s.class_name)) classes.set(s.class_name, { className: s.class_name, assigned: 0, submitted: 0, scores: [] });
    classes.get(s.class_name).assigned++;
  }
  for (const p of picked) {
    const c = classes.get(p.class_name) || (classes.set(p.class_name, { className: p.class_name, assigned: 0, submitted: 0, scores: [] }), classes.get(p.class_name));
    c.submitted++; c.scores.push(p.policyScore);
  }
  return {
    assigned: assigned.length,
    submitted: picked.length,
    notSubmitted: assigned.filter((s) => !submittedIds.has(s.id)).map((s) => ({ id: s.id, username: s.username, fullName: s.full_name, className: s.class_name })),
    avg: mean(scores) ?? 0, median: median(scores) ?? 0,
    max: scores.length ? Math.max(...scores) : 0, min: scores.length ? Math.min(...scores) : 0,
    bins, ranks,
    byClass: [...classes.values()].sort((a, b) => a.className.localeCompare(b.className, 'vi'))
      .map((c) => ({ className: c.className, assigned: c.assigned, submitted: c.submitted, avg: mean(c.scores) ?? 0 })),
    pendingEssays: picked.filter((p) => p.pendingAny).length,
  };
}

/**
 * Phân tích câu hỏi.
 * questions: [{ id, position, type, level, topic, content, options(bank order) }]
 * answers: dòng attempt_answers của các bài được chọn: { attempt_id, question_id, status, earned, max_points, answer }
 * scoreByAttempt: Map attempt_id → điểm hệ 10
 */
function itemAnalysis(questions, answers, scoreByAttempt) {
  const byQ = new Map(questions.map((qq) => [qq.id, []]));
  for (const a of answers) if (byQ.has(a.question_id)) byQ.get(a.question_id).push(a);
  const items = questions.map((qq, idx) => {
    const list = byQ.get(qq.id);
    const n = list.length;
    const frac = (a) => (Number(a.max_points) > 0 ? Number(a.earned) / Number(a.max_points) : 0);
    const graded = qq.type === 'essay' ? list.filter((a) => a.status === 'graded' || a.status === 'blank') : list;
    const p = graded.length ? mean(graded.map(frac)) : null;
    let d = null;
    if (graded.length >= 4) {
      const sorted = graded.slice().sort((x, y) => (scoreByAttempt.get(y.attempt_id) || 0) - (scoreByAttempt.get(x.attempt_id) || 0));
      const k = Math.max(1, Math.round(sorted.length * 0.27));
      d = mean(sorted.slice(0, k).map(frac)) - mean(sorted.slice(-k).map(frac));
    }
    const blank = list.filter((a) => a.status === 'blank').length;
    let dist = null; let distArr = null;
    if (qq.type === 'mcq') {
      distArr = qq.options.map((o, i) => ({ label: MCQ_LABELS[i], text: o.text, correct: qq.answer && qq.answer.optionId === o.id, count: list.filter((a) => a.answer === o.id).length }));
      distArr.push({ label: 'Bỏ trống', count: blank });
      dist = distArr.map((x) => `${x.label}${x.correct ? '✓' : ''}: ${x.count}`).join('; ');
    } else if (qq.type === 'tf') {
      distArr = qq.options.map((o, i) => {
        const ok = list.filter((a) => a.answer && typeof a.answer === 'object' && a.answer[o.id] === (qq.answer.map || {})[o.id]).length;
        return { label: `${TF_LABELS[i]})`, text: o.text, rate: n ? ok / n : 0 };
      });
      dist = distArr.map((x) => `${x.label} đúng ${Math.round(x.rate * 100)}%`).join('; ');
    }
    const flag = graded.length >= 5 && p !== null && (p < 0.2 || (d !== null && d < 0.2));
    return {
      qid: qq.id, no: idx + 1, type: qq.type, typeLabel: { mcq: 'Nhiều lựa chọn', tf: 'Đúng–Sai', short: 'Trả lời ngắn', essay: 'Tự luận' }[qq.type],
      level: qq.level, topic: qq.topic, content: qq.content.slice(0, 200), n, blank, p, d, dist, distArr, flag,
    };
  });
  const group = (key) => {
    const m = new Map();
    for (const it of items) {
      if (it.p === null) continue;
      const k = it[key] || '(không ghi)';
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(it.p);
    }
    return [...m.entries()].map(([k, ps]) => ({ key: k, questions: ps.length, rate: mean(ps) }));
  };
  const order = { NB: 0, TH: 1, VD: 2 };
  return { items, byLevel: group('level').sort((a, b) => order[a.key] - order[b.key]), byTopic: group('topic') };
}

module.exports = { pickPerStudent, summary, itemAnalysis, mean, median };
