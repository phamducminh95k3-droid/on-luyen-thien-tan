const config = require('./config');
const app = require('./app');
const { migrate } = require('./migrate');
const { bootstrap } = require('./bootstrap');
const jobs = require('./lib/jobs');
const { pool } = require('./db');

async function main() {
  await migrate();
  await bootstrap();
  const n = await jobs.compensateDowntime();
  if (n) console.log(`Đã cộng bù thời gian sự cố cho ${n} bài đang làm.`);
  jobs.start();
  const server = app.listen(config.port, () => console.log(`Ôn Luyện Thiện Tân đang chạy ở cổng ${config.port}`));
  const shutdown = () => { jobs.stop(); server.close(() => pool.end().then(() => process.exit(0))); setTimeout(() => process.exit(0), 8000).unref(); };
  process.on('SIGTERM', shutdown); process.on('SIGINT', shutdown);
}
main().catch((e) => { console.error('Không khởi động được:', e.message); process.exit(1); });
