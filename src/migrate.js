// Chạy các tệp db/migrations/*.sql chưa áp dụng, theo thứ tự tên tệp.
const fs = require('fs');
const path = require('path');
const { pool } = require('./db');

async function migrate({ log = console.log } = {}) {
  await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  const dir = path.join(__dirname, '..', 'db', 'migrations');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  const { rows } = await pool.query('SELECT version FROM schema_migrations');
  const done = new Set(rows.map((r) => r.version));
  for (const f of files) {
    if (done.has(f)) continue;
    const sql = fs.readFileSync(path.join(dir, f), 'utf8');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations(version) VALUES ($1)', [f]);
      await client.query('COMMIT');
      log(`✔ Đã áp dụng migration ${f}`);
    } catch (e) {
      await client.query('ROLLBACK');
      throw new Error(`Migration ${f} lỗi: ${e.message}`);
    } finally {
      client.release();
    }
  }
}

async function schemaVersion() {
  const { rows } = await pool.query('SELECT max(version) AS v FROM schema_migrations');
  return rows[0].v;
}

if (require.main === module) {
  migrate().then(() => pool.end()).catch((e) => { console.error(e.message); process.exit(1); });
}
module.exports = { migrate, schemaVersion };
