const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const A = require('./lib/auth');
const { HttpError } = require('./lib/http');
const jobs = require('./lib/jobs');
const { q } = require('./db');

const app = express();
app.set('trust proxy', 1); // Render/Heroku đặt máy chủ sau proxy HTTPS
app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'blob:', 'https:'], mediaSrc: ["'self'", 'blob:', 'https:'],
      frameSrc: ['https://www.youtube.com', 'https://www.youtube-nocookie.com', 'https://drive.google.com'],
      connectSrc: ["'self'"], objectSrc: ["'self'"], frameAncestors: ["'self'"],
    },
  },
  crossOriginEmbedderPolicy: false,
}));
app.use(express.json({ limit: '2mb' }));
app.use(cookieParser());

// Ping nhẹ — KHÔNG chạm CSDL (dùng cho dịch vụ giữ máy chủ thức, không đánh thức CSDL)
app.get('/api/ping', (req, res) => res.json({ ok: true, t: Date.now() }));
// Kiểm tra sức khỏe đầy đủ — có chạm CSDL
app.get('/api/health', async (req, res) => {
  try { await q('SELECT 1'); res.json({ ok: true, db: true }); }
  catch (e) { res.status(503).json({ ok: false, db: false }); }
});

app.use('/api', (req, res, next) => { jobs.touch(); next(); });
app.use(A.session);
app.use(A.csrf);
app.use(A.maintenance);

app.use('/api/public', require('./routes/public'));
app.use('/api/auth', require('./routes/auth').router);
app.use('/api', require('./routes/people'));
app.use('/api/questions', require('./routes/questions'));
app.use('/api/exams', require('./routes/exams'));
app.use('/api/student', require('./routes/student'));
app.use('/api', require('./routes/system'));

app.use('/api', (req, res) => res.status(404).json({ error: 'Không tìm thấy chức năng.' }));

// Giao diện (SPA tĩnh)
const pub = path.join(__dirname, '..', 'public');
app.use(express.static(pub, { index: 'index.html', maxAge: '1h', setHeaders: (res, p) => { if (/\.(html|js|css)$/.test(p)) res.setHeader('Cache-Control', 'no-cache'); } })); // JS/CSS luôn kiểm tra bản mới (ETag)
app.get('*', (req, res) => res.sendFile(path.join(pub, 'index.html')));

// Xử lý lỗi chung
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, ...(err.extra || {}) });
  if (err && err.type === 'entity.too.large') return res.status(413).json({ error: 'Dữ liệu gửi lên quá lớn.' });
  if (err && err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Tệp quá lớn.' });
  if (err && err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
  jobs.recordError();
  console.error(err);
  res.status(500).json({ error: 'Đã xảy ra lỗi phía máy chủ. Vui lòng thử lại.' });
});

module.exports = app;
