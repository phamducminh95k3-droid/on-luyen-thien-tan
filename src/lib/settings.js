const { q } = require('../db');

const DEFAULTS = {
  school_name: 'Trường TH-THCS Thiện Tân',
  app_name: 'Ôn Luyện Thiện Tân',
  logo_file_id: null,
  mode: 'thu_nghiem',              // thu_nghiem | van_hanh
  setup_done: false,
  maintenance: { on: false, message: '', until: null, started_at: null },
  subjects: ['Toán', 'Ngữ văn', 'Tiếng Anh', 'Khoa học tự nhiên', 'Lịch sử và Địa lí', 'Giáo dục công dân', 'Tin học', 'Công nghệ'],
  heartbeat: null,
  last_backup_ok: null,
};

let cache = null;
let cacheAt = 0;

async function all() {
  if (cache && Date.now() - cacheAt < 5000) return cache;
  const { rows } = await q('SELECT key, value FROM settings');
  const out = { ...DEFAULTS };
  for (const r of rows) out[r.key] = r.value;
  cache = out; cacheAt = Date.now();
  return out;
}
async function get(key) { return (await all())[key]; }
async function set(key, value, client) {
  const run = client ? client.query.bind(client) : q;
  await run(`INSERT INTO settings(key, value, updated_at) VALUES ($1, $2, now())
             ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [key, JSON.stringify(value)]);
  cache = null;
}
const invalidate = () => { cache = null; };
const isTestMode = async () => (await get('mode')) !== 'van_hanh';

module.exports = { all, get, set, invalidate, isTestMode, DEFAULTS };
