// SAO LƯU & PHỤC HỒI (B02)
// Định dạng tệp .oltbak: "OLTB1" + cờ(1 byte: 1=mã hóa) + [salt 16 | iv 12 | tag 16] + nội dung (JSON nén gzip)
const crypto = require('crypto');
const zlib = require('zlib');
const config = require('../config');
const { q, tx, pool } = require('../db');
const { schemaVersion } = require('../migrate');
const storage = require('./storage');
const { alert } = require('./alert');
const settings = require('./settings');

// Thứ tự chèn khi phục hồi (bảng cha trước)
const TABLES = ['settings', 'school_years', 'classes', 'users', 'teacher_classes', 'files', 'questions', 'question_versions', 'exams',
  'exam_classes', 'exam_questions', 'extensions', 'attempts', 'attempt_answers', 'results', 'notifications', 'question_reports', 'audit_log'];
const MAGIC = Buffer.from('OLTB1');

async function columnTypes(client) {
  const { rows } = await client.query(
    `SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ANY($1)`, [TABLES]);
  const m = {};
  for (const r of rows) { (m[r.table_name] ||= {})[r.column_name] = r.data_type; }
  return m;
}

async function dump() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY'); // ảnh chụp nhất quán
    const types = await columnTypes(client);
    const tables = {}; const counts = {};
    for (const t of TABLES) {
      const { rows } = await client.query(`SELECT * FROM ${t}`);
      for (const row of rows) for (const [col, ty] of Object.entries(types[t])) if (ty === 'bytea' && row[col]) row[col] = row[col].toString('base64');
      tables[t] = rows; counts[t] = rows.length;
    }
    await client.query('COMMIT');
    return { meta: { app: 'on-luyen-thien-tan', appVersion: config.appVersion, schema: await schemaVersion(), createdAt: new Date(), counts }, tables };
  } finally { client.release(); }
}

function keyFrom(secret, salt) { return crypto.scryptSync(secret, salt, 32); }

function pack(obj) {
  const gz = zlib.gzipSync(Buffer.from(JSON.stringify(obj)), { level: 6 });
  if (!config.backupKey) return Buffer.concat([MAGIC, Buffer.from([0]), gz]);
  const salt = crypto.randomBytes(16); const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', keyFrom(config.backupKey, salt), iv);
  const enc = Buffer.concat([c.update(gz), c.final()]);
  return Buffer.concat([MAGIC, Buffer.from([1]), salt, iv, c.getAuthTag(), enc]);
}

function unpack(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 6 || !buf.subarray(0, 5).equals(MAGIC)) throw new Error('Tệp không phải bản sao lưu của hệ thống.');
  let gz;
  if (buf[5] === 1) {
    if (!config.backupKey) throw new Error('Bản sao lưu được mã hóa nhưng máy chủ chưa cấu hình BACKUP_ENCRYPTION_KEY.');
    const salt = buf.subarray(6, 22); const iv = buf.subarray(22, 34); const tag = buf.subarray(34, 50);
    const d = crypto.createDecipheriv('aes-256-gcm', keyFrom(config.backupKey, salt), iv);
    d.setAuthTag(tag);
    try { gz = Buffer.concat([d.update(buf.subarray(50)), d.final()]); } catch (_) { throw new Error('Không giải mã được: sai khóa hoặc tệp đã bị sửa/hỏng.'); }
  } else gz = buf.subarray(6);
  let obj;
  try { obj = JSON.parse(zlib.gunzipSync(gz).toString('utf8')); } catch (_) { throw new Error('Tệp sao lưu bị hỏng.'); }
  if (!obj.meta || !obj.tables) throw new Error('Tệp sao lưu thiếu dữ liệu.');
  for (const t of Object.keys(obj.meta.counts)) {
    if (!Array.isArray(obj.tables[t]) || obj.tables[t].length !== obj.meta.counts[t]) throw new Error(`Số dòng bảng ${t} không khớp — tệp không toàn vẹn.`);
  }
  return obj;
}
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

/** Tạo bản sao lưu; lưu nội bộ (giữ N bản) và đẩy lên S3 nếu có cấu hình */
async function createBackup({ kind = 'manual', note = '', userId = null } = {}) {
  try {
    const obj = await dump();
    const buf = pack(obj);
    const hash = sha(buf);
    const locations = ['db'];
    if (storage.s3Enabled()) {
      const key = `backups/${new Date().toISOString().replace(/[:.]/g, '-')}-${kind}.oltbak`;
      await storage.putObject(key, buf);
      locations.push(`s3:${key}`);
    }
    const { rows } = await q(
      `INSERT INTO backups(kind, note, size_bytes, sha256, encrypted, counts, locations, data, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id, created_at, kind, size_bytes, sha256, encrypted, counts, locations`,
      [kind, note, buf.length, hash, !!config.backupKey, JSON.stringify(obj.meta.counts), JSON.stringify(locations), buf, userId]);
    // Giữ N bản nội bộ gần nhất (bản trước-phục-hồi giữ riêng 3 bản)
    await q(`UPDATE backups SET data = NULL WHERE data IS NOT NULL AND id NOT IN (
               SELECT id FROM backups WHERE data IS NOT NULL ORDER BY created_at DESC LIMIT $1)`, [config.backupKeepInternal]);
    await settings.set('last_backup_ok', { at: new Date(), id: rows[0].id });
    return { ...rows[0], buffer: buf };
  } catch (e) {
    await alert('Sao lưu thất bại', e.message);
    await settings.set('last_backup_error', { at: new Date(), message: e.message }).catch(() => {});
    throw e;
  }
}

/** Kiểm tra 1 bản sao lưu: giải mã, so mã băm, đếm dòng (không ghi đè dữ liệu) */
async function verifyBuffer(buf, expectedSha) {
  if (expectedSha && sha(buf) !== expectedSha) throw new Error('Mã băm không khớp — tệp đã bị thay đổi hoặc hỏng.');
  const obj = unpack(buf);
  return obj.meta;
}
async function verifyStored(id) {
  const { rows } = await q('SELECT data, sha256 FROM backups WHERE id = $1', [id]);
  if (!rows[0] || !rows[0].data) throw new Error('Bản sao lưu không còn lưu trong hệ thống (đã quá số bản giữ lại).');
  let ok = true; let note = 'Hợp lệ';
  try { await verifyBuffer(rows[0].data, rows[0].sha256); } catch (e) { ok = false; note = e.message; }
  await q('UPDATE backups SET verified_at = now(), verify_ok = $2, verify_note = $3 WHERE id = $1', [id, ok, note]);
  if (!ok) await alert('Bản sao lưu không hợp lệ', note);
  return { ok, note };
}

async function currentCounts() {
  const out = {};
  for (const t of TABLES) out[t] = (await q(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n;
  return out;
}

async function insertRows(c, table, rows, types) {
  if (!rows.length) return;
  const cols = Object.keys(types[table]).filter((col) => col in rows[0]);
  const conv = (col, v) => {
    if (v === null || v === undefined) return null;
    const ty = types[table][col];
    if (ty === 'jsonb' || ty === 'json') return JSON.stringify(v);
    if (ty === 'bytea') return Buffer.from(v, 'base64');
    return v;
  };
  const B = 200;
  for (let i = 0; i < rows.length; i += B) {
    const chunk = rows.slice(i, i + B); const params = [];
    const values = chunk.map((row) => `(${cols.map((col) => { params.push(conv(col, row[col])); return `$${params.length}`; }).join(',')})`);
    await c.query(`INSERT INTO ${table} (${cols.map((x) => `"${x}"`).join(',')}) VALUES ${values.join(',')}`, params);
  }
}

/**
 * Phục hồi. scope: 'full' (toàn bộ) | 'exam' (chỉ bài nộp của 1 bài kiểm tra). dryRun → chỉ báo cáo.
 * Luôn tự sao lưu dữ liệu hiện tại trước khi ghi đè.
 */
async function restore(buf, { scope = 'full', examId = null, dryRun = false, userId = null, expectedSha = null } = {}) {
  if (expectedSha && sha(buf) !== expectedSha) throw new Error('Mã băm không khớp.');
  const obj = unpack(buf);
  const cur = await schemaVersion();
  if (obj.meta.schema !== cur) throw new Error(`Bản sao lưu thuộc phiên bản CSDL ${obj.meta.schema}, hệ thống đang ở ${cur}. Không phục hồi trực tiếp được.`);
  if (scope === 'exam') {
    const exam = obj.tables.exams.find((e) => e.id === examId);
    if (!exam) throw new Error('Không tìm thấy bài này trong bản sao lưu.');
    const atts = obj.tables.attempts.filter((a) => a.exam_id === examId);
    const ids = new Set(atts.map((a) => a.id));
    const sub = {
      exams: [exam], exam_classes: obj.tables.exam_classes.filter((x) => x.exam_id === examId),
      exam_questions: obj.tables.exam_questions.filter((x) => x.exam_id === examId), extensions: obj.tables.extensions.filter((x) => x.exam_id === examId),
      attempts: atts, attempt_answers: obj.tables.attempt_answers.filter((x) => ids.has(x.attempt_id)), results: obj.tables.results.filter((x) => ids.has(x.attempt_id)),
    };
    const report = { meta: obj.meta, scope, exam: exam.title, rows: Object.fromEntries(Object.entries(sub).map(([k, v]) => [k, v.length])) };
    if (dryRun) return report;
    const pre = await createBackup({ kind: 'pre_restore', note: `Trước khi phục hồi bài "${exam.title}"`, userId });
    await tx(async (c) => {
      const types = await columnTypes(c);
      await c.query(`DELETE FROM results WHERE attempt_id IN (SELECT id FROM attempts WHERE exam_id = $1)`, [examId]);
      await c.query(`DELETE FROM attempt_answers WHERE attempt_id IN (SELECT id FROM attempts WHERE exam_id = $1)`, [examId]);
      await c.query(`DELETE FROM question_reports WHERE exam_id = $1`, [examId]);
      await c.query(`DELETE FROM attempts WHERE exam_id = $1`, [examId]);
      await c.query(`DELETE FROM extensions WHERE exam_id = $1`, [examId]);
      await c.query(`DELETE FROM exam_questions WHERE exam_id = $1`, [examId]);
      await c.query(`DELETE FROM exam_classes WHERE exam_id = $1`, [examId]);
      await c.query(`DELETE FROM exams WHERE id = $1`, [examId]);
      // Câu hỏi/học sinh bị thiếu (đã xóa cứng) → lấy lại từ bản sao lưu
      const qids = new Set(sub.exam_questions.map((x) => x.question_id));
      const { rows: haveQ } = await c.query('SELECT id FROM questions WHERE id = ANY($1)', [[...qids]]);
      const have = new Set(haveQ.map((x) => x.id));
      await insertRows(c, 'questions', obj.tables.questions.filter((x) => qids.has(x.id) && !have.has(x.id)), types);
      for (const t of ['exams', 'exam_classes', 'exam_questions', 'extensions', 'attempts', 'attempt_answers', 'results']) await insertRows(c, t, sub[t], types);
    });
    return { ...report, preBackupId: pre.id };
  }
  const report = { meta: obj.meta, scope: 'full', current: await currentCounts() };
  if (dryRun) return report;
  const pre = await createBackup({ kind: 'pre_restore', note: 'Trước khi phục hồi toàn bộ', userId });
  await tx(async (c) => {
    const types = await columnTypes(c);
    await c.query(`TRUNCATE ${TABLES.join(', ')} CASCADE`);
    for (const t of TABLES) await insertRows(c, t, obj.tables[t], types);
    await c.query(`SELECT setval('audit_log_id_seq', GREATEST((SELECT COALESCE(max(id),0) FROM audit_log), 1))`);
  });
  settings.invalidate();
  return { ...report, preBackupId: pre.id };
}

module.exports = { createBackup, verifyBuffer, verifyStored, restore, unpack, pack, dump, currentCounts, TABLES, sha };
