/**
 * THƯ VIỆN CHẤM ĐIỂM — hàm thuần, không truy cập CSDL, có kiểm thử riêng (test/scoring.test.js).
 *
 * Nguyên tắc bắt buộc (đặc tả C03, C07):
 *  - Mọi phép so sánh dùng MÃ CÂU (qid) và MÃ PHƯƠNG ÁN gốc, KHÔNG dùng số thứ tự hiển thị.
 *  - Chỉ chấm dựa trên ẢNH CHỤP ĐỀ (snapshot) tạo lúc học sinh bắt đầu làm bài.
 *  - Duyệt ĐỦ mọi câu của đề; câu bỏ trống → "blank", 0 điểm.
 */
const crypto = require('crypto');

const MCQ_LABELS = ['A', 'B', 'C', 'D', 'E', 'F'];
const TF_LABELS = ['a', 'b', 'c', 'd', 'e', 'f'];
// Thang điểm Đúng–Sai: đúng 0/1/2/3/4 ý → 0% / 10% / 25% / 50% / 100% điểm câu
const TF_CV7991 = [0, 0.1, 0.25, 0.5, 1];

/** Trộn mảng bằng bộ sinh số ngẫu nhiên mật mã (Fisher–Yates), trả về mảng mới */
function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function stripDiacritics(s) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
}

/** Chuẩn hóa câu trả lời ngắn trước khi so sánh */
function normalizeShort(s, { diacritics = true } = {}) {
  let t = (s ?? '').toString().normalize('NFC').trim().toLowerCase();
  t = t.replace(/\s+/g, ' ');
  t = t.replace(/[.!?;:…]+$/u, '').trim();               // bỏ dấu câu ở cuối
  t = t.replace(/(\d),(\d)/g, '$1.$2');                   // dấu phẩy thập phân = dấu chấm
  if (!diacritics) t = stripDiacritics(t);
  return t;
}

/** Đọc số từ chuỗi đã chuẩn hóa: "0.5", "-3", "1 000" → số; không phải số → null */
function parseNumber(t) {
  const s = t.replace(/\s/g, '');
  if (!/^[-+]?(\d+(\.\d+)?|\.\d+)$/.test(s)) return null;
  return Number(s);
}

// Điểm câu có thể tới 4 chữ số thập phân (vd 0,25 × 25% = 0,0625) — KHÔNG làm tròn ít hơn
const round4 = (x) => Math.round(x * 10000) / 10000;

/**
 * Chấm 1 câu.
 * @param sq  câu trong snapshot: { qid, type, points, options:[{id,text}] (đã theo thứ tự hiển thị), correct }
 * @param ans câu trả lời của học sinh (mcq: mã phương án; tf: {maY: true/false}; short: chuỗi; essay: {text, files})
 * @param tfMode 'cv7991' | 'equal'
 */
function scoreQuestion(sq, ans, tfMode = 'cv7991') {
  const max = Number(sq.points);
  const out = { status: 'blank', earned: 0, max, correctCount: null, answerLabel: null, correctLabel: null };

  if (sq.type === 'mcq') {
    const idx = sq.options.findIndex((o) => o.id === sq.correct.optionId);
    out.correctLabel = idx >= 0 ? MCQ_LABELS[idx] : '?';
    if (ans === null || ans === undefined || ans === '') return out;
    const chosen = sq.options.findIndex((o) => o.id === ans);
    if (chosen < 0) { out.status = 'wrong'; out.answerLabel = '?'; return out; } // mã không thuộc câu này
    out.answerLabel = MCQ_LABELS[chosen];
    if (ans === sq.correct.optionId) { out.status = 'correct'; out.earned = max; } else out.status = 'wrong';
    return out;
  }

  if (sq.type === 'tf') {
    const map = sq.correct.map || {};
    const given = ans && typeof ans === 'object' && !Array.isArray(ans) ? ans : {};
    out.correctLabel = sq.options.map((o, i) => `${TF_LABELS[i]}${map[o.id] ? 'Đ' : 'S'}`).join(' ');
    let answered = 0; let right = 0;
    const parts = [];
    sq.options.forEach((o, i) => {
      const v = given[o.id];
      if (v === true || v === false) {
        answered++;
        if (v === map[o.id]) right++;
        parts.push(`${TF_LABELS[i]}${v ? 'Đ' : 'S'}`);
      } else parts.push(`${TF_LABELS[i]}–`);
    });
    if (answered === 0) return out;                       // bỏ trống cả câu
    out.answerLabel = parts.join(' ');
    out.correctCount = right;
    const n = sq.options.length;
    const frac = tfMode === 'equal' || n !== 4 ? right / n : TF_CV7991[right];
    out.earned = round4(max * frac);
    out.status = right === n ? 'correct' : right === 0 ? 'wrong' : 'partial';
    return out;
  }

  if (sq.type === 'short') {
    const accepted = (sq.correct.accepted || []).filter((x) => String(x).trim() !== '');
    out.correctLabel = accepted.join(' | ');
    const raw = (ans ?? '').toString();
    const opts = { diacritics: sq.correct.diacritics !== false };
    const given = normalizeShort(raw, opts);
    if (!given) return out;
    out.answerLabel = raw.trim().slice(0, 200);
    const tol = Math.abs(Number(sq.correct.tolerance) || 0);
    const gNum = parseNumber(given);
    const ok = accepted.some((a) => {
      const na = normalizeShort(a, opts);
      const aNum = parseNumber(na);
      if (gNum !== null && aNum !== null) return Math.abs(gNum - aNum) <= tol + 1e-9;
      return na === given;
    });
    out.status = ok ? 'correct' : 'wrong';
    out.earned = ok ? max : 0;
    return out;
  }

  if (sq.type === 'essay') {
    const text = ans && typeof ans === 'object' ? (ans.text || '').trim() : (ans || '').toString().trim();
    const files = ans && typeof ans === 'object' && Array.isArray(ans.files) ? ans.files : [];
    if (!text && files.length === 0) return out;           // "Không nộp"
    out.status = 'pending';
    out.answerLabel = text ? text.slice(0, 80) : `${files.length} tệp`;
    return out;
  }

  throw new Error(`Dạng câu không hỗ trợ: ${sq.type}`);
}

/**
 * Chấm cả bài. Trả về danh sách kết quả từng câu (đủ 100% số câu) và tổng hợp.
 * essayScores: { [qid]: điểm GV đã chấm } — dùng khi chấm lại bài có tự luận đã chấm.
 */
function scoreAttempt(snapshot, answers, essayScores = {}) {
  const items = [];
  let earned = 0; let total = 0;
  const count = { correct: 0, partial: 0, wrong: 0, blank: 0, pending: 0, graded: 0 };
  snapshot.questions.forEach((sq, i) => {
    const r = scoreQuestion(sq, answers ? answers[sq.qid] : undefined, snapshot.tf_scoring);
    if (sq.type === 'essay' && r.status === 'pending' && essayScores[sq.qid] !== undefined && essayScores[sq.qid] !== null) {
      r.status = 'graded';
      r.earned = Math.min(Number(essayScores[sq.qid]), r.max);
    }
    items.push({ qid: sq.qid, position: i + 1, ...r });
    earned += r.earned; total += r.max;
    count[r.status] += 1;
  });
  if (items.length !== snapshot.questions.length) throw new Error('Lệch số câu khi chấm');
  const score10 = total > 0 ? (earned / total) * 10 : 0;
  return { items, earned: round4(earned), total, score10, count };
}

/** Mã băm toàn vẹn của 1 bài nộp (C04) */
function integrityHash(attemptId, answers, result) {
  const canonical = JSON.stringify({
    a: attemptId,
    i: result.items.map((it) => [it.qid, answers ? answers[it.qid] ?? null : null, it.status, it.earned]),
    s: Math.round(result.score10 * 10000) / 10000,
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

/** Xếp mức theo điểm hệ 10 (Tốt ≥ 8; Khá ≥ 6,5; Đạt ≥ 5; Chưa đạt < 5) */
function rank(score10) {
  if (score10 >= 8) return 'Tốt';
  if (score10 >= 6.5) return 'Khá';
  if (score10 >= 5) return 'Đạt';
  return 'Chưa đạt';
}

module.exports = {
  shuffle, normalizeShort, parseNumber, stripDiacritics, scoreQuestion, scoreAttempt, integrityHash, rank,
  MCQ_LABELS, TF_LABELS, TF_CV7991,
};
