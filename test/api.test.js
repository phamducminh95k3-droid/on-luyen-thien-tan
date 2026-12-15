// Kiểm thử toàn luồng trên PostgreSQL thật (cần TEST_DATABASE_URL hoặc Postgres cục bộ).
// Chạy: TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/on_luyen_test npm test
const test = require('node:test');
const assert = require('node:assert');
const { Client } = require('pg');

const TEST_URL = process.env.TEST_DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/on_luyen_test';
process.env.DATABASE_URL = TEST_URL;
process.env.BACKUP_ENCRYPTION_KEY = 'khoa-thu-nghiem-rat-dai-0123456789';
process.env.CRON_SECRET = 'bi-mat-cron-thu';

let base; let server; let db;

async function resetDb() {
  const u = new URL(TEST_URL); const name = u.pathname.slice(1); u.pathname = '/postgres';
  const c = new Client({ connectionString: u.toString() });
  await c.connect();
  await c.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await c.query(`CREATE DATABASE ${name}`);
  await c.end();
}

/** Trình duyệt giả: giữ cookie phiên */
function browser() {
  let cookie = '';
  const call = async (method, path, body, { raw, form } = {}) => {
    const headers = { 'x-requested-with': 'olt' };
    if (cookie) headers.cookie = cookie;
    let payload;
    if (form) payload = form; else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(base + path, { method, headers, body: payload });
    const sc = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const c of sc) { const kv = c.split(';')[0]; cookie = kv.endsWith('=') ? '' : kv; }
    if (raw) return res;
    const data = await res.json().catch(() => ({}));
    return { status: res.status, ...data };
  };
  return { get: (p, o) => call('GET', p, undefined, o), post: (p, b, o) => call('POST', p, b, o), put: (p, b) => call('PUT', p, b),
    patch: (p, b) => call('PATCH', p, b), del: (p, b) => call('DELETE', p, b), raw: call };
}
const ok = (r, msg) => { assert.ok(r.status === 200, `${msg || ''} → HTTP ${r.status}: ${r.error || ''}`); return r; };
const count = async (t) => (await db.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n;

test.before(async () => {
  await resetDb();
  const { migrate } = require('../src/migrate');
  const { bootstrap } = require('../src/bootstrap');
  await migrate({ log: () => {} });
  await bootstrap({ log: () => {} });
  const app = require('../src/app');
  server = app.listen(0); base = `http://127.0.0.1:${server.address().port}`;
  db = new Client({ connectionString: TEST_URL }); await db.connect();
});
test.after(async () => { server.close(); await db.end(); await require('../src/db').pool.end(); });

const S = {}; // trạng thái chia sẻ giữa các bước

test('C01: CSDL khởi tạo rỗng — chỉ đúng 1 tài khoản Admin, không dữ liệu mẫu', async () => {
  assert.strictEqual(await count('users'), 1);
  for (const t of ['school_years', 'classes', 'questions', 'exams', 'attempts', 'results', 'files', 'notifications']) assert.strictEqual(await count(t), 0, t);
});

test('Đăng nhập Admin, bắt buộc đổi mật khẩu, khóa sau 5 lần sai', async () => {
  S.admin = browser();
  assert.strictEqual((await S.admin.post('/api/auth/login', { username: 'admin', password: 'sai' })).status, 400);
  ok(await S.admin.post('/api/auth/login', { username: 'Admin', password: 'Abc@123' }));
  assert.strictEqual((await S.admin.get('/api/admin/settings')).status, 428, 'phải đổi mật khẩu trước');
  assert.strictEqual((await S.admin.post('/api/auth/change-password', { oldPassword: 'Abc@123', newPassword: 'ngan' })).status, 400);
  ok(await S.admin.post('/api/auth/change-password', { oldPassword: 'Abc@123', newPassword: 'QuanTri2026' }));
  ok(await S.admin.get('/api/admin/settings'));
  // Thiếu header chống CSRF → bị chặn
  const r = await fetch(base + '/api/auth/logout', { method: 'POST' });
  assert.strictEqual(r.status, 403);
});

test('Năm học, tạo nhanh 12 lớp, giáo viên, phân công', async () => {
  const y = ok(await S.admin.post('/api/years', { name: '2026-2027' }));
  S.yearId = y.year.id;
  const q = ok(await S.admin.post('/api/classes/quick', { yearId: S.yearId }));
  assert.strictEqual(q.created.length, 12);
  const cls = ok(await S.admin.get('/api/classes')).classes;
  S.c6A = cls.find((c) => c.name === '6A').id; S.c6B = cls.find((c) => c.name === '6B').id;
  const t = ok(await S.admin.post('/api/staff', { fullName: 'Phạm Đức Minh', username: 'minh.pd' }));
  assert.strictEqual(t.initialPassword, 'Thientan@2026');
  S.teacherId = t.user.id;
  ok(await S.admin.put(`/api/classes/${S.c6A}/teachers`, { teacherIds: [S.teacherId] }));
  S.gv = browser();
  ok(await S.gv.post('/api/auth/login', { username: 'minh.pd', password: 'Thientan@2026' }));
  ok(await S.gv.post('/api/auth/change-password', { oldPassword: 'Thientan@2026', newPassword: 'GiaoVien2026' }));
  assert.strictEqual(ok(await S.gv.get('/api/classes')).classes.length, 1, 'GV chỉ thấy lớp được phân công');
  assert.strictEqual((await S.gv.get(`/api/classes/${S.c6B}/students`)).status, 403);
});

test('C02: Học sinh đăng ký bằng mã lớp, mật khẩu riêng, chống trùng', async () => {
  const pub = ok(await browser().get('/api/public/classes'));
  assert.strictEqual(pub.classes.length, 12);
  const reg = (b) => browser().post('/api/auth/register', { fullName: 'Nguyễn Thị Lan', day: 5, month: 9, year: 2014, gender: 'nu', classId: S.c6A,
    joinCode: '6A@123', password: 'lan12345', agree: true, ...b });
  assert.strictEqual((await reg({ joinCode: '6B@123' })).status, 400, 'sai mã lớp');
  const a = ok(await reg({}));
  assert.strictEqual(a.username, '6A-001');
  assert.strictEqual((await reg({ fullName: 'nguyen thi lan' })).status, 400, 'trùng học sinh');
  const b = ok(await reg({ fullName: 'Trần Văn Bình', gender: 'nam', password: 'binh12345' }));
  assert.strictEqual(b.username, '6A-002');
  S.hs1 = browser(); ok(await S.hs1.post('/api/auth/login', { username: '6A-001', password: 'lan12345' }));
  S.hs2 = browser(); ok(await S.hs2.post('/api/auth/login', { username: '6a-002', password: 'binh12345' }));
  assert.strictEqual((await browser().post('/api/auth/login', { username: '6A-001', password: 'binh12345' })).status, 400, 'không dùng mật khẩu của bạn khác');
});

test('Ngân hàng câu hỏi: 4 dạng câu + nhập Excel có xem trước và báo lỗi từng dòng', async () => {
  const base = { subject: 'Lịch sử và Địa lí', grade: 6, topic: 'Bài 1', level: 'NB', points: 1 };
  S.qMcq = ok(await S.gv.post('/api/questions', { ...base, type: 'mcq', content: 'Thủ đô của Việt Nam?', options: ['Huế', 'Hà Nội', 'Đà Nẵng', 'Cần Thơ'], answer: { index: 1 } })).question;
  S.qTf = ok(await S.gv.post('/api/questions', { ...base, level: 'TH', type: 'tf', content: 'Xét các ý', options: ['Ý 1', 'Ý 2', 'Ý 3', 'Ý 4'], answer: { values: [true, false, true, true] } })).question;
  S.qShort = ok(await S.gv.post('/api/questions', { ...base, level: 'VD', type: 'short', content: '1/2 = ? (số thập phân)', answer: { accepted: '0,5' } })).question;
  S.qEssay = ok(await S.gv.post('/api/questions', { ...base, level: 'VD', type: 'essay', content: 'Viết đoạn văn', points: 2, answer: { guide: 'Đủ ý' } })).question;
  assert.strictEqual((await S.gv.post('/api/questions', { ...base, type: 'mcq', content: 'x', options: ['a', 'b'], answer: { index: 0 } })).status, 400);
  // Excel
  const ExcelJS = require('exceljs');
  const tpl = await S.gv.raw('GET', '/api/questions/template.xlsx', undefined, { raw: true });
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(Buffer.from(await tpl.arrayBuffer()));
  const ws = wb.getWorksheet('Cau_hoi');
  ws.addRow(['TN', 'NB', 'Toán', 6, 'Số', '2+2=?', '3', '4', '5', '6', 'B', 0.5]);
  ws.addRow(['DS', 'TH', 'Toán', 6, 'Số', 'Xét', 'a', 'b', 'c', 'd', 'ĐSĐS', 1]);
  ws.addRow(['TN', 'NB', 'Toán', 6, 'Số', 'Câu lỗi', '1', '2', '3', '4', 'E', 1]);
  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  const mk = () => { const f = new FormData(); f.append('file', new Blob([buf]), 'de.xlsx'); return f; };
  const pv = ok(await S.gv.raw('POST', '/api/questions/import?preview=1', undefined, { form: mk() }));
  assert.strictEqual(pv.total, 3); assert.strictEqual(pv.valid, 2);
  assert.match(pv.rows[2].errors[0], /Đáp án "E"/);
  assert.strictEqual(pv.rows[2].row, 4, 'báo đúng số dòng Excel');
  assert.strictEqual((await S.gv.raw('POST', '/api/questions/import', undefined, { form: mk() })).status, 400, 'còn dòng lỗi');
  const f2 = mk(); f2.append('skipErrors', 'true');
  assert.strictEqual(ok(await S.gv.raw('POST', '/api/questions/import', undefined, { form: f2 })).imported, 2);
});

test('Trạng thái rỗng: bài chưa có ai nộp → mọi chỉ số bằng 0', async () => {
  const now = Date.now();
  const e = ok(await S.gv.post('/api/exams', { title: 'Ôn tập Bài 1', subject: 'Lịch sử và Địa lí', grade: 6, classIds: [S.c6A],
    startAt: new Date(now - 60000), endAt: new Date(now + 3600000), durationMin: 30, maxAttempts: 2, showResult: 'full' }));
  S.exam = e.exam;
  assert.strictEqual((await S.gv.post('/api/exams', { title: 'x', subject: 's', grade: 6, classIds: [S.c6B], startAt: new Date(), endAt: new Date(now + 1000) })).status, 403, 'không giao bài cho lớp không phụ trách');
  ok(await S.gv.put(`/api/exams/${S.exam.id}/questions`, { items: [S.qMcq, S.qTf, S.qShort, S.qEssay].map((x) => ({ questionId: x.id, points: x.points })) }));
  ok(await S.gv.post(`/api/exams/${S.exam.id}/publish`, {}));
  const r = ok(await S.gv.get(`/api/exams/${S.exam.id}/results`));
  assert.strictEqual(r.rows.length, 0); assert.strictEqual(r.summary.submitted, 0);
  assert.strictEqual(r.summary.avg, 0); assert.strictEqual(r.summary.max, 0); assert.strictEqual(r.summary.assigned, 2);
});

test('C03–C05: làm bài, tự lưu, chặn thiết bị khác, nộp nguyên tử và chống trùng, chấm theo mã', async () => {
  const list = ok(await S.hs1.get('/api/student/exams')).exams;
  assert.strictEqual(list.length, 1);
  const v = ok(await S.hs1.post(`/api/student/exams/${S.exam.slug}/start`, { deviceId: 'dt-1' }));
  S.att1 = v.attemptId;
  assert.strictEqual(v.questions.length, 4);
  assert.ok(!JSON.stringify(v).includes('optionId') && !JSON.stringify(v).includes('accepted'), 'không lộ đáp án');
  const qm = v.questions.find((x) => x.type === 'mcq'); const qt = v.questions.find((x) => x.type === 'tf');
  const right = S.qMcq.options[1].id; // "Hà Nội"
  assert.ok(qm.options.some((o) => o.id === right));
  const tfIds = S.qTf.options.map((o) => o.id);
  const answers = { [qm.qid]: right, [qt.qid]: { [tfIds[0]]: true, [tfIds[1]]: false, [tfIds[2]]: true, [tfIds[3]]: false }, [S.qShort.id]: ' 0.5 ', [S.qEssay.id]: { text: 'Bài văn của em', files: [] } };
  const d = ok(await S.hs1.patch(`/api/student/attempts/${S.att1}/draft`, { deviceId: 'dt-1', answers }));
  assert.strictEqual(d.answered, 4);
  // Mở trên thiết bị khác → bị chặn lưu
  assert.strictEqual((await S.hs1.patch(`/api/student/attempts/${S.att1}/draft`, { deviceId: 'dt-2', answers })).status, 409);
  // Học sinh khác không xem/nộp được bài này
  assert.strictEqual((await S.hs2.post(`/api/student/attempts/${S.att1}/submit`, { deviceId: 'x', answers })).status, 403);
  // Nộp 3 lần liên tiếp → chỉ 1 bài
  const subs = await Promise.all([1, 2, 3].map(() => S.hs1.post(`/api/student/attempts/${S.att1}/submit`, { deviceId: 'dt-1', answers })));
  subs.forEach((s) => ok(s));
  assert.strictEqual(new Set(subs.map((s) => s.receipt)).size, 1);
  assert.strictEqual(subs.filter((s) => !s.already).length, 1);
  const { rows } = await db.query('SELECT count(*)::int AS n FROM attempt_answers WHERE attempt_id = $1', [S.att1]);
  assert.strictEqual(rows[0].n, 4, 'lưu đủ 4 dòng chi tiết');
  // Điểm: MCQ 1 + ĐS 3/4 ý = 0,5 + TLN 1 + TL chờ chấm → 2,5/5 = 5,0
  const res = ok(await S.hs1.get(`/api/student/attempts/${S.att1}/result`));
  assert.strictEqual(res.score10, 5); assert.strictEqual(res.nPending, 1); assert.strictEqual(res.nPartial, 1);
  assert.ok(res.items.find((x) => x.type === 'mcq').correctLabel, 'hiển thị đáp án khi chọn "full"');
});

test('Chấm tự luận, chấm lại có phiên bản sau khi sửa đáp án', async () => {
  const es = ok(await S.gv.get(`/api/exams/${S.exam.id}/essays`)).essays;
  assert.strictEqual(es.length, 1);
  assert.strictEqual((await S.gv.post(`/api/exams/${S.exam.id}/grade`, { attemptId: S.att1, questionId: S.qEssay.id, score: 1.3 })).status, 400, 'bước 0,25');
  const g = ok(await S.gv.post(`/api/exams/${S.exam.id}/grade`, { attemptId: S.att1, questionId: S.qEssay.id, score: 1.5, comment: 'Tốt' }));
  assert.strictEqual(g.result.score10, 8); // (2,5 + 1,5)/5
  // Sửa đáp án câu nhiều lựa chọn sang "Huế" → chấm lại → câu đó thành sai, tự luận giữ 1,5
  const cur = ok(await S.gv.get(`/api/questions/${S.qMcq.id}`)).question;
  const upd = ok(await S.gv.put(`/api/questions/${S.qMcq.id}`, { ...cur, options: cur.options, answer: { index: 0 } }));
  assert.ok(upd.answerChanged); assert.strictEqual(upd.question.options[1].id, S.qMcq.options[1].id, 'giữ nguyên mã phương án');
  const rg = ok(await S.gv.post(`/api/exams/${S.exam.id}/regrade`, { reason: 'Sửa đáp án câu 1' }));
  assert.strictEqual(rg.changed, 1);
  const det = ok(await S.gv.get(`/api/exams/${S.exam.id}/attempts/${S.att1}`));
  assert.strictEqual(det.results.length, 3, 'giữ đủ các phiên bản điểm');
  assert.strictEqual(det.results.find((x) => x.is_current).score10, 6);
  const n = ok(await S.hs1.get('/api/notifications'));
  assert.ok(n.notifications.some((x) => /cập nhật/.test(x.title)));
  // Trả lại đáp án đúng
  ok(await S.gv.put(`/api/questions/${S.qMcq.id}`, { ...cur, answer: { index: 1 } }));
  ok(await S.gv.post(`/api/exams/${S.exam.id}/regrade`, { reason: 'Hoàn tác' }));
});

test('Thống kê, phân tích câu hỏi, xuất Excel', async () => {
  const st = ok(await S.gv.get(`/api/exams/${S.exam.id}/stats`));
  assert.strictEqual(st.summary.submitted, 1); assert.strictEqual(st.summary.notSubmitted.length, 1);
  assert.strictEqual(st.summary.ranks['Tốt'], 1);
  assert.strictEqual(st.items.length, 4);
  const x = await S.gv.raw('GET', `/api/exams/${S.exam.id}/export.xlsx`, undefined, { raw: true });
  assert.strictEqual(x.status, 200);
  const ExcelJS = require('exceljs'); const wb = new ExcelJS.Workbook(); await wb.xlsx.load(Buffer.from(await x.arrayBuffer()));
  assert.deepStrictEqual(wb.worksheets.map((w) => w.name), ['Bang_diem', 'Chi_tiet_tung_cau', 'Phan_tich_cau_hoi']);
});

test('Hết giờ: bài quá hạn được tự nộp phần đã lưu', async () => {
  const v = ok(await S.hs2.post(`/api/student/exams/${S.exam.slug}/start`, { deviceId: 'b-1' }));
  const qm = v.questions.find((x) => x.type === 'mcq');
  ok(await S.hs2.patch(`/api/student/attempts/${v.attemptId}/draft`, { deviceId: 'b-1', answers: { [qm.qid]: S.qMcq.options[1].id } }));
  await db.query(`UPDATE attempts SET deadline_at = now() - interval '10 minutes' WHERE id = $1`, [v.attemptId]);
  const r = await S.hs2.patch(`/api/student/attempts/${v.attemptId}/draft`, { deviceId: 'b-1', answers: {} });
  assert.strictEqual(r.status, 410);
  const res = ok(await S.hs2.get(`/api/student/attempts/${v.attemptId}/result`));
  assert.strictEqual(res.submitMode, 'het_gio'); assert.strictEqual(res.nCorrect, 1, 'giữ phần đã lưu trước khi hết giờ');
});

test('Gia hạn và cho làm lại', async () => {
  ok(await S.gv.post(`/api/exams/${S.exam.id}/extensions`, { studentIds: [(await db.query(`SELECT id FROM users WHERE username='6A-002'`)).rows[0].id], extraAttempts: 1, reason: 'Mất mạng' }));
  const e = ok(await S.hs2.get(`/api/student/exams/${S.exam.slug}`));
  assert.strictEqual(e.maxAttempts, 3); assert.ok(e.canStart);
});

test('B05: Thùng rác — câu đã dùng chỉ ngừng sử dụng; bài xóa khôi phục được', async () => {
  const d = ok(await S.gv.del(`/api/questions/${S.qMcq.id}`));
  assert.ok(d.deactivated);
  ok(await S.gv.del(`/api/exams/${S.exam.id}`));
  assert.strictEqual(ok(await S.hs1.get('/api/student/exams')).exams.length, 0);
  const t = ok(await S.gv.get('/api/trash'));
  assert.ok(t.items.some((i) => i.type === 'exam'));
  ok(await S.gv.post('/api/trash/restore', { type: 'exam', id: S.exam.id }));
  assert.strictEqual(ok(await S.hs1.get('/api/student/exams')).exams.length, 1);
  ok(await S.gv.post(`/api/questions/${S.qMcq.id}/active`, { active: true }));
});

test('B02: Sao lưu mã hóa, kiểm tra, phục hồi toàn bộ và phục hồi một bài', async () => {
  const before = { attempts: await count('attempts'), answers: await count('attempt_answers'), results: await count('results'), users: await count('users') };
  const b = ok(await S.admin.post('/api/admin/backups', { note: 'thử' })).backup;
  assert.ok(b.encrypted);
  const v = ok(await S.admin.post(`/api/admin/backups/${b.id}/verify`, {}));
  assert.ok(v.ok, v.note);
  // Sự cố: xóa nhầm toàn bộ bài làm
  await db.query('DELETE FROM attempts'); assert.strictEqual(await count('attempt_answers'), 0);
  const dry = ok(await S.admin.post('/api/admin/restore', { backupId: b.id, scope: 'exam', examId: S.exam.id, dryRun: true }));
  assert.strictEqual(dry.rows.attempts, before.attempts);
  assert.strictEqual((await S.admin.post('/api/admin/restore', { backupId: b.id, scope: 'exam', examId: S.exam.id })).status, 400, 'thiếu câu xác nhận');
  ok(await S.admin.post('/api/admin/restore', { backupId: b.id, scope: 'exam', examId: S.exam.id, confirm: 'PHUC HOI' }));
  assert.strictEqual(await count('attempts'), before.attempts); assert.strictEqual(await count('attempt_answers'), before.answers);
  // Phục hồi toàn bộ từ TỆP tải về
  const dl = await S.admin.raw('GET', `/api/admin/backups/${b.id}/download`, undefined, { raw: true });
  const file = Buffer.from(await dl.arrayBuffer());
  await db.query(`DELETE FROM attempts`); await db.query(`UPDATE users SET full_name = 'BỊ SỬA' WHERE role = 'student'`);
  const f = new FormData(); f.append('file', new Blob([file]), 'x.oltbak'); f.append('scope', 'full'); f.append('confirm', 'PHUC HOI');
  ok(await S.admin.raw('POST', '/api/admin/restore', undefined, { form: f }));
  assert.strictEqual(await count('results'), before.results); assert.strictEqual(await count('users'), before.users);
  assert.strictEqual((await db.query(`SELECT count(*)::int AS n FROM users WHERE full_name = 'BỊ SỬA'`)).rows[0].n, 0);
  // Mã băm toàn vẹn của bài nộp vẫn khớp sau phục hồi
  const S2 = require('../src/lib/scoring');
  const { rows } = await db.query(`SELECT a.id, a.draft, a.snapshot, r.integrity_hash FROM attempts a JOIN results r ON r.attempt_id = a.id AND r.is_current WHERE a.status='submitted'`);
  for (const a of rows) {
    const { rows: g } = await db.query(`SELECT question_id, earned FROM attempt_answers WHERE attempt_id = $1 AND status = 'graded'`, [a.id]);
    const sc = S2.scoreAttempt(a.snapshot, a.draft, Object.fromEntries(g.map((x) => [x.question_id, Number(x.earned)])));
    assert.strictEqual(S2.integrityHash(a.id, a.draft, sc), a.integrity_hash);
  }
  // Tệp bị sửa 1 byte → từ chối
  file[file.length - 5] ^= 0xff;
  const f2 = new FormData(); f2.append('file', new Blob([file]), 'x.oltbak'); f2.append('dryRun', 'true');
  assert.strictEqual((await S.admin.raw('POST', '/api/admin/restore', undefined, { form: f2 })).status, 400);
  // Lệnh sao lưu tự động theo lịch
  const cron = await fetch(base + '/api/cron/backup', { method: 'POST', headers: { 'x-cron-secret': 'bi-mat-cron-thu' } });
  assert.strictEqual(cron.status, 200);
  assert.strictEqual((await fetch(base + '/api/cron/backup', { method: 'POST', headers: { 'x-cron-secret': 'sai' } })).status, 403);
});

test('B03: Bảo trì chặn học sinh, tắt bảo trì cộng bù thời gian cho bài đang làm', async () => {
  // Các phiên cũ bị vô hiệu sau phục hồi toàn bộ? (token_version giữ nguyên trong bản sao lưu → vẫn dùng được)
  const v = ok(await S.hs1.post(`/api/student/exams/${S.exam.slug}/start`, { deviceId: 'dt-1' }));
  ok(await S.admin.post('/api/admin/maintenance', { on: true, message: 'Nâng cấp' }));
  assert.strictEqual((await S.hs1.get('/api/student/exams')).status, 503);
  await db.query(`UPDATE settings SET value = jsonb_set(value, '{started_at}', to_jsonb((now() - interval '5 minutes')::text)) WHERE key = 'maintenance'`);
  require('../src/lib/settings').invalidate();
  const off = ok(await S.admin.post('/api/admin/maintenance', { on: false }));
  assert.ok(off.bonusSeconds >= 299);
  const { rows } = await db.query('SELECT bonus_seconds FROM attempts WHERE id = $1', [v.attemptId]);
  assert.ok(rows[0].bonus_seconds >= 299);
  ok(await S.hs1.post(`/api/student/attempts/${v.attemptId}/submit`, { deviceId: 'dt-1' }));
});

test('Nhật ký kiểm toán chỉ ghi thêm; trang tình trạng có cảnh báo', async () => {
  await assert.rejects(db.query('DELETE FROM audit_log'));
  const a = ok(await S.admin.get('/api/admin/audit?action=nop_bai'));
  assert.ok(a.entries.length >= 1);
  const st = ok(await S.admin.get('/api/admin/status'));
  assert.ok(st.warnings.some((w) => /THỬ NGHIỆM/.test(w)));
});

test('C01: Chuyển sang Vận hành — xóa sạch dữ liệu thử nghiệm, giữ cấu trúc lớp/giáo viên', async () => {
  assert.strictEqual((await S.admin.post('/api/admin/go-live', { confirm: 'sai' })).status, 400);
  const g = ok(await S.admin.post('/api/admin/go-live', { confirm: 'XOA DU LIEU THU NGHIEM', keepStructure: true, keepContent: false }));
  assert.ok(g.preBackupId);
  for (const t of ['attempts', 'attempt_answers', 'results', 'questions', 'exams', 'notifications', 'extensions']) assert.strictEqual(await count(t), 0, t);
  assert.strictEqual((await db.query(`SELECT count(*)::int AS n FROM users WHERE role = 'student'`)).rows[0].n, 0);
  assert.strictEqual(await count('classes'), 12);
  assert.strictEqual((await db.query(`SELECT count(*)::int AS n FROM users WHERE role IN ('admin','teacher')`)).rows[0].n, 2);
  assert.strictEqual((await db.query(`SELECT value FROM settings WHERE key = 'mode'`)).rows[0].value, 'van_hanh');
  const r = ok(await S.gv.get('/api/dashboard'));
  assert.strictEqual(r.submissions, 0); assert.strictEqual(r.exams, 0);
});
