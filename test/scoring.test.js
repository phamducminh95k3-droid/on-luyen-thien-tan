// Kiểm thử chấm điểm (đặc tả C03): 1.000 lượt làm bài ngẫu nhiên có trộn câu và trộn phương án,
// đối chiếu với bộ chấm độc lập viết theo cách khác (tra theo nội dung phương án). Sai lệch phải = 0.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const S = require('../src/lib/scoring');
const AT = require('../src/lib/attempts');

const rnd = (n) => crypto.randomInt(n);
const id = () => 'o' + crypto.randomBytes(4).toString('hex');

function randomBank(n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const type = ['mcq', 'mcq', 'tf', 'short', 'essay'][rnd(5)];
    const qid = crypto.randomUUID();
    const base = { id: qid, version: 1, level: ['NB', 'TH', 'VD'][rnd(3)], topic: 't', content: `Câu gốc ${i}`, points: [0.25, 0.5, 1][rnd(3)], explanation: '' };
    if (type === 'mcq') {
      const options = [0, 1, 2, 3].map((k) => ({ id: id(), text: `PA-${i}-${k}` }));
      out.push({ ...base, type, options, answer: { optionId: options[rnd(4)].id }, correctText: null });
    } else if (type === 'tf') {
      const options = [0, 1, 2, 3].map((k) => ({ id: id(), text: `Y-${i}-${k}` }));
      out.push({ ...base, type, options, answer: { map: Object.fromEntries(options.map((o) => [o.id, rnd(2) === 1])) } });
    } else if (type === 'short') {
      out.push({ ...base, type, options: [], answer: { accepted: [String(rnd(100) / 4).replace('.', ',')], tolerance: 0, diacritics: true } });
    } else out.push({ ...base, type, options: [], answer: { guide: '' } });
  }
  return out;
}

// Bộ chấm ĐỘC LẬP: tra theo câu gốc trong ngân hàng + nội dung phương án (không dùng snapshot.correct, không dùng vị trí)
function oracle(bank, snapshot, answers, tfMode) {
  const byId = new Map(bank.map((b) => [b.id, b]));
  let earned = 0; let total = 0;
  for (const sq of snapshot.questions) {
    const b = byId.get(sq.qid); total += b.points;
    const a = answers[sq.qid];
    if (b.type === 'mcq') {
      if (a === undefined) continue;
      const chosenText = sq.options.find((o) => o.id === a).text;
      const rightText = b.options.find((o) => o.id === b.answer.optionId).text;
      if (chosenText === rightText) earned += b.points;
    } else if (b.type === 'tf') {
      if (!a) continue;
      let right = 0;
      for (const o of b.options) if (a[o.id] === b.answer.map[o.id]) right++;
      earned += b.points * (tfMode === 'equal' ? right / 4 : [0, 0.1, 0.25, 0.5, 1][right]);
    } else if (b.type === 'short') {
      if (a === undefined) continue;
      if (Number(String(a).trim().replace(',', '.')) === Number(b.answer.accepted[0].replace(',', '.'))) earned += b.points;
    }
  }
  return { earned, total, score10: total ? (earned / total) * 10 : 0 };
}

test('1.000 lượt làm bài ngẫu nhiên: chấm khớp tuyệt đối với bộ chấm độc lập', () => {
  let mismatches = 0;
  for (let k = 0; k < 1000; k++) {
    const bank = randomBank(5 + rnd(30));
    const exam = { shuffle_questions: true, shuffle_options: true, tf_scoring: rnd(2) ? 'cv7991' : 'equal' };
    const snap = AT.buildSnapshot(exam, bank);
    const answers = {};
    for (const sq of snap.questions) {
      if (rnd(6) === 0) continue; // bỏ trống
      if (sq.type === 'mcq') answers[sq.qid] = sq.options[rnd(4)].id;
      else if (sq.type === 'tf') { const m = {}; sq.options.forEach((o) => { if (rnd(5)) m[o.id] = rnd(2) === 1; }); if (Object.keys(m).length) answers[sq.qid] = m; }
      else if (sq.type === 'short') answers[sq.qid] = rnd(2) ? ` ${sq.correct.accepted[0].replace(',', rnd(2) ? '.' : ',')} ` : String(rnd(100));
      else answers[sq.qid] = { text: 'bài làm', files: [] };
    }
    const r = S.scoreAttempt(snap, AT.sanitizeAnswers(snap, answers));
    const o = oracle(bank, snap, answers, exam.tf_scoring);
    assert.strictEqual(r.items.length, bank.length, 'phải đủ số câu');
    if (Math.abs(r.earned - Math.round(o.earned * 10000) / 10000) > 1e-9 || Math.abs(r.total - o.total) > 1e-9) mismatches++;
  }
  assert.strictEqual(mismatches, 0);
});

test('Trộn phương án: chọn đúng nội dung → đúng, dù nhãn hiển thị khác nhau giữa hai học sinh', () => {
  const opts = [{ id: 'a1', text: 'Huế' }, { id: 'a2', text: 'Hà Nội' }, { id: 'a3', text: 'Đà Nẵng' }, { id: 'a4', text: 'TP.HCM' }];
  const q1 = { qid: 'q', type: 'mcq', points: 1, options: [opts[1], opts[0], opts[2], opts[3]], correct: { optionId: 'a2' } };
  const q2 = { qid: 'q', type: 'mcq', points: 1, options: [opts[3], opts[2], opts[0], opts[1]], correct: { optionId: 'a2' } };
  const r1 = S.scoreQuestion(q1, 'a2'); const r2 = S.scoreQuestion(q2, 'a2');
  assert.strictEqual(r1.status, 'correct'); assert.strictEqual(r1.answerLabel, 'A');
  assert.strictEqual(r2.status, 'correct'); assert.strictEqual(r2.answerLabel, 'D');
  assert.strictEqual(S.scoreQuestion(q1, 'a1').status, 'wrong');
  assert.strictEqual(S.scoreQuestion(q1, undefined).status, 'blank');
  assert.strictEqual(S.scoreQuestion(q1, 'ma-la').status, 'wrong'); // mã không thuộc câu → sai, không lỗi
});

test('Đúng–Sai: 0/1/2/3/4 ý đúng → 0 / 10% / 25% / 50% / 100%', () => {
  const o = ['a', 'b', 'c', 'd'].map((x) => ({ id: x, text: x }));
  const sq = { qid: 'q', type: 'tf', points: 1, options: o, correct: { map: { a: true, b: false, c: true, d: true } } };
  const cases = [[{ a: false, b: true, c: false, d: false }, 0, 'wrong'], [{ a: true, b: true, c: false, d: false }, 0.1, 'partial'],
    [{ a: true, b: false, c: false, d: false }, 0.25, 'partial'], [{ a: true, b: false, c: true, d: false }, 0.5, 'partial'],
    [{ a: true, b: false, c: true, d: true }, 1, 'correct']];
  for (const [ans, pts, st] of cases) { const r = S.scoreQuestion(sq, ans); assert.strictEqual(r.earned, pts); assert.strictEqual(r.status, st); }
  // Bỏ trống 1 ý = tính sai ý đó
  assert.strictEqual(S.scoreQuestion(sq, { a: true, b: false, c: true }).earned, 0.5);
  assert.strictEqual(S.scoreQuestion(sq, {}).status, 'blank');
  assert.strictEqual(S.scoreQuestion(sq, { a: true, b: false }, 'equal').earned, 0.5);
});

test('Trả lời ngắn: chuẩn hóa dấu thập phân, khoảng trắng, hoa/thường, sai số, dấu tiếng Việt', () => {
  const sq = { qid: 'q', type: 'short', points: 1, correct: { accepted: ['0,5'], tolerance: 0, diacritics: true } };
  for (const a of ['0,5', '0.5', ' 0.5 ', '0.50', '.5']) assert.strictEqual(S.scoreQuestion(sq, a).status, 'correct', a);
  assert.strictEqual(S.scoreQuestion(sq, '0.51').status, 'wrong');
  assert.strictEqual(S.scoreQuestion(sq, '   ').status, 'blank');
  const tol = { ...sq, correct: { accepted: ['3,14'], tolerance: 0.01 } };
  assert.strictEqual(S.scoreQuestion(tol, '3.15').status, 'correct');
  assert.strictEqual(S.scoreQuestion(tol, '3.16').status, 'wrong');
  const txt = { ...sq, correct: { accepted: ['Hà Nội', 'Ha Noi'], diacritics: true } };
  assert.strictEqual(S.scoreQuestion(txt, '  hà   nội. ').status, 'correct');
  assert.strictEqual(S.scoreQuestion(txt, 'Hà Nam').status, 'wrong');
  const nod = { ...sq, correct: { accepted: ['Hà Nội'], diacritics: false } };
  assert.strictEqual(S.scoreQuestion(nod, 'ha noi').status, 'correct');
});

test('Tự luận: có bài → chờ chấm; trống → không nộp; điểm GV được cộng khi chấm lại', () => {
  const sq = { qid: 'q', type: 'essay', points: 2, correct: {} };
  assert.strictEqual(S.scoreQuestion(sq, { text: 'abc', files: [] }).status, 'pending');
  assert.strictEqual(S.scoreQuestion(sq, { text: '', files: [] }).status, 'blank');
  const r = S.scoreAttempt({ tf_scoring: 'cv7991', questions: [sq] }, { q: { text: 'x' } }, { q: 1.5 });
  assert.strictEqual(r.items[0].status, 'graded'); assert.strictEqual(r.earned, 1.5); assert.strictEqual(r.score10, 7.5);
});

test('Ảnh chụp đề không chứa đáp án ở bản gửi trình duyệt', () => {
  const bank = randomBank(20);
  const snap = AT.buildSnapshot({ shuffle_questions: true, shuffle_options: true, tf_scoring: 'cv7991' }, bank);
  const view = JSON.stringify(AT.clientQuestions(snap));
  assert.ok(!view.includes('correct') && !view.includes('accepted') && !view.includes('optionId') && !view.includes('explanation'));
  for (const b of bank.filter((x) => x.type === 'short')) assert.ok(!view.includes(`"${b.answer.accepted[0]}"`));
});

test('Làm sạch câu trả lời: bỏ mã câu lạ, mã phương án lạ', () => {
  const bank = randomBank(10).map((b) => ({ ...b, type: 'mcq', options: [0, 1, 2, 3].map((k) => ({ id: id(), text: String(k) })) }));
  bank.forEach((b) => { b.answer = { optionId: b.options[0].id }; });
  const snap = AT.buildSnapshot({ shuffle_questions: false, shuffle_options: false }, bank);
  const clean = AT.sanitizeAnswers(snap, { [bank[0].id]: bank[0].options[1].id, [bank[1].id]: 'gia-mao', khong_co: 'x' });
  assert.deepStrictEqual(Object.keys(clean), [bank[0].id]);
});

test('Xếp mức theo thang điểm 10', () => {
  assert.strictEqual(S.rank(8), 'Tốt'); assert.strictEqual(S.rank(7.99), 'Khá'); assert.strictEqual(S.rank(6.5), 'Khá');
  assert.strictEqual(S.rank(5), 'Đạt'); assert.strictEqual(S.rank(4.99), 'Chưa đạt');
});
