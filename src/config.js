// Cấu hình đọc từ biến môi trường (xem .env.example). Tên biến khớp bản mẫu exam-system-api.
const fs = require('fs');
const path = require('path');

// Nạp .env đơn giản (không cần thư viện dotenv)
const envFile = path.join(__dirname, '..', '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}

const env = process.env;
const isProd = env.NODE_ENV === 'production';

function required(name, devDefault) {
  if (env[name]) return env[name];
  if (!isProd && devDefault !== undefined) return devDefault;
  throw new Error(`Thiếu biến môi trường ${name}`);
}

module.exports = {
  isProd,
  port: Number(env.PORT || 4000),
  databaseUrl: required('DATABASE_URL', 'postgres://postgres:postgres@localhost:5432/on_luyen'),
  databaseSsl: env.DATABASE_SSL === 'true' || /sslmode=require/.test(env.DATABASE_URL || ''),
  jwtSecret: required('JWT_ACCESS_SECRET', 'dev-secret-chi-dung-khi-phat-trien'),
  adminInitialPassword: env.ADMIN_INITIAL_PASSWORD || 'Abc@123',
  teacherInitialPassword: env.TEACHER_INITIAL_PASSWORD || 'Thientan@2026',
  // Khóa mã hóa bản sao lưu (chuỗi bất kỳ, càng dài càng tốt). Không có → bản sao lưu không mã hóa + cảnh báo.
  backupKey: env.BACKUP_ENCRYPTION_KEY || '',
  backupKeepInternal: Number(env.BACKUP_KEEP_INTERNAL || 7),
  // Bí mật cho lệnh sao lưu tự động gọi từ bên ngoài (GitHub Actions / cron-job.org)
  cronSecret: env.CRON_SECRET || '',
  storage: {
    endpoint: env.STORAGE_ENDPOINT || '',
    region: env.STORAGE_REGION || 'auto',
    accessKeyId: env.STORAGE_ACCESS_KEY_ID || '',
    secretAccessKey: env.STORAGE_SECRET_ACCESS_KEY || '',
    bucket: env.STORAGE_BUCKET || '',
    forcePathStyle: env.STORAGE_FORCE_PATH_STYLE === 'true',
  },
  smtp: {
    url: env.SMTP_URL || '',            // ví dụ smtps://user:pass@smtp.gmail.com:465
    from: env.SMTP_FROM || '',
    alertTo: env.ALERT_EMAIL || '',
  },
  appVersion: require('../package.json').version,
};
