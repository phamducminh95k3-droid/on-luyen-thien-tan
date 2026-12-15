// Kiểm tra & chuẩn hóa câu hỏi (dùng chung cho nhập tay, nhập Excel, sửa câu)
const crypto = require('crypto');
const { bad } = require('./http');

const TYPES = ['mcq', 'tf', 'short', 'essay'];
const LEVELS = ['NB', 'TH', 'VD'];
const newId = () => 'o' + crypto.randomBytes(5).toString('hex');

/**
 * input: { subject, grade, topic, level, type, content, options:[{id?,text}], answer, points, explanation, mediaUrl, mediaFileId }
 * answer theo dạng: mcq {index 0-3 | optionId}; tf {values:[bool×4]}; short {accepted:[..]|string, tolerance, diacritics}; essay {guide}
 * prev: câu cũ (khi sửa) — giữ nguyên MÃ phương án theo vị trí để bài đã làm không bị lệch.
 */
function normalizeQuestion(input, prev, subjects) {
  const errs = [];
  const subject = (input.subject || '').toString().trim();
  if (!subject) errs.push('Thiếu môn học');
  const grade = Number(input.grade);
  if (![6, 7, 8, 9].includes(grade)) errs.push('Khối phải là 6, 7, 8 hoặc 9');
  const level = (input.level || '').toString().trim().toUpperCase();
  if (!LEVELS.includes(level)) errs.push('Mức độ phải là NB, TH hoặc VD');
  const type = (input.type || '').toString().trim();
  if (!TYPES.includes(type)) errs.push('Dạng câu phải là TN, DS, TLN hoặc TL');
  const content = (input.content || '').toString().trim();
  if (!content) errs.push('Thiếu nội dung câu hỏi');
  if (content.length > 5000) errs.push('Nội dung quá dài (tối đa 5000 ký tự)');
  let points = typeof input.points === 'string' ? Number(input.points.replace(',', '.')) : Number(input.points);
  if (input.points === undefined || input.points === null || input.points === '') points = 1;
  if (!Number.isFinite(points) || points <= 0 || points > 100) errs.push('Điểm phải là số dương');
  if (prev && prev.type !== type) errs.push('Không đổi được dạng câu của câu đã có — hãy tạo câu mới');

  let options = []; let answer = {};
  if (type === 'mcq' || type === 'tf') {
    const raw = Array.isArray(input.options) ? input.options : [];
    const texts = raw.map((o) => (typeof o === 'string' ? o : (o && o.text) || '').toString().trim());
    if (texts.length !== 4 || texts.some((t) => !t)) errs.push(type === 'mcq' ? 'Cần đủ 4 phương án A, B, C, D' : 'Cần đủ 4 ý a, b, c, d');
    options = texts.map((text, i) => ({ id: (prev && prev.options[i] && prev.options[i].id) || newId(), text: text.slice(0, 1000) }));
    if (type === 'mcq') {
      const a = input.answer || {};
      let idx = a.index !== undefined ? Number(a.index) : options.findIndex((o) => o.id === a.optionId);
      if (!(idx >= 0 && idx <= 3)) { errs.push('Chưa chọn đáp án đúng (A, B, C hoặc D)'); idx = 0; }
      answer = { optionId: options[idx] && options[idx].id };
    } else {
      const vals = (input.answer && input.answer.values) || [];
      if (vals.length !== 4 || vals.some((v) => v !== true && v !== false)) errs.push('Chưa chọn Đúng/Sai cho đủ 4 ý');
      answer = { map: Object.fromEntries(options.map((o, i) => [o.id, vals[i] === true])) };
    }
  } else if (type === 'short') {
    const a = input.answer || {};
    const acc = Array.isArray(a.accepted) ? a.accepted : (a.accepted || '').toString().split('|');
    const accepted = acc.map((s) => s.toString().trim()).filter(Boolean);
    if (!accepted.length) errs.push('Chưa nhập đáp án cho câu trả lời ngắn');
    const tol = a.tolerance === '' || a.tolerance === undefined || a.tolerance === null ? 0 : Number(String(a.tolerance).replace(',', '.'));
    if (!Number.isFinite(tol) || tol < 0) errs.push('Sai số cho phép không hợp lệ');
    answer = { accepted, tolerance: tol || 0, diacritics: a.diacritics !== false };
  } else if (type === 'essay') {
    answer = { guide: ((input.answer && input.answer.guide) || '').toString().slice(0, 5000) };
  }
  const mediaUrl = (input.mediaUrl || '').toString().trim();
  if (mediaUrl && !/^https?:\/\//i.test(mediaUrl)) errs.push('Link media phải bắt đầu bằng http:// hoặc https://');
  if (errs.length) return { errors: errs };
  return {
    value: {
      subject: subject.slice(0, 80), grade, topic: (input.topic || '').toString().trim().slice(0, 200), level, type,
      content, options, answer, points: Math.round(points * 100) / 100,
      explanation: (input.explanation || '').toString().trim().slice(0, 5000),
      media_url: mediaUrl || null, media_file_id: input.mediaFileId || null,
    },
  };
}

function assertQuestion(input, prev) {
  const r = normalizeQuestion(input, prev);
  if (r.errors) throw bad(r.errors.join('; '));
  return r.value;
}

module.exports = { normalizeQuestion, assertQuestion, TYPES, LEVELS };
