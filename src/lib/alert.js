// Gửi cảnh báo qua email (nếu cấu hình SMTP_URL + ALERT_EMAIL); luôn ghi ra log máy chủ.
const config = require('../config');
let transporter = null;

async function alert(subject, text) {
  console.warn(`[CẢNH BÁO] ${subject} — ${text}`);
  if (!config.smtp.url || !config.smtp.alertTo) return false;
  try {
    if (!transporter) transporter = require('nodemailer').createTransport(config.smtp.url);
    await transporter.sendMail({ from: config.smtp.from || config.smtp.alertTo, to: config.smtp.alertTo, subject: `[Ôn Luyện Thiện Tân] ${subject}`, text });
    return true;
  } catch (e) { console.error('Không gửi được email cảnh báo:', e.message); return false; }
}
module.exports = { alert };
