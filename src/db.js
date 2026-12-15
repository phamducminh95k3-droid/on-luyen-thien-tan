const { Pool, types } = require('pg');
const config = require('./config');

// NUMERIC → số JS (điểm luôn nhỏ, không lo tràn)
types.setTypeParser(1700, (v) => (v === null ? null : Number(v)));
// INT8 (COUNT, BIGINT) → số
types.setTypeParser(20, (v) => (v === null ? null : Number(v)));

const pool = new Pool({
  connectionString: config.databaseUrl,
  ssl: config.databaseSsl ? { rejectUnauthorized: false } : undefined,
  max: Number(process.env.DB_POOL_MAX || 10),
  idleTimeoutMillis: 30000,
});
pool.on('error', (err) => console.error('Lỗi kết nối Postgres (idle):', err.message));

const q = (text, params) => pool.query(text, params);

/** Chạy fn(client) trong 1 giao dịch; lỗi → ROLLBACK toàn bộ. */
async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch (_) { /* bỏ qua */ }
    throw e;
  } finally {
    client.release();
  }
}

module.exports = { pool, q, tx };
