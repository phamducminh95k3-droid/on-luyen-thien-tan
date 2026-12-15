// Khởi tạo lần đầu: tạo DUY NHẤT 1 tài khoản Quản trị nếu hệ thống chưa có tài khoản nào (C01).
// Không tạo học sinh, giáo viên, câu hỏi hay điểm mẫu.
const { q } = require('./db');
const config = require('./config');
const { hashPassword } = require('./lib/auth');

async function bootstrap({ log = console.log } = {}) {
  const { rows } = await q('SELECT count(*)::int AS n FROM users');
  if (rows[0].n > 0) return false;
  await q(`INSERT INTO users(username, full_name, role, password_hash, must_change_password)
           VALUES ('Admin', 'Quản trị hệ thống', 'admin', $1, true)`, [await hashPassword(config.adminInitialPassword)]);
  await q(`INSERT INTO audit_log(action, after) VALUES ('khoi_tao_he_thong', '{"admin":"Admin"}')`);
  log('✔ Đã tạo tài khoản quản trị "Admin" (bắt buộc đổi mật khẩu ở lần đăng nhập đầu).');
  return true;
}
module.exports = { bootstrap };
