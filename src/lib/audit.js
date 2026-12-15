const { q } = require('../db');

/** Ghi 1 dòng nhật ký kiểm toán. Không bao giờ làm hỏng thao tác chính nếu ghi lỗi. */
async function audit(req, action, { type, id, before, after } = {}, client) {
  try {
    const u = req && req.user;
    const run = client ? client.query.bind(client) : q;
    await run(
      `INSERT INTO audit_log(user_id, username, role, action, target_type, target_id, before, after, ip, user_agent)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [u ? u.id : null, u ? u.username : null, u ? u.role : null, action, type || null, id ? String(id) : null,
        before === undefined ? null : JSON.stringify(before), after === undefined ? null : JSON.stringify(after),
        req ? (req.ip || (req.socket && req.socket.remoteAddress) || null) : null,
        req && req.headers ? String(req.headers['user-agent'] || '').slice(0, 300) : null]
    );
  } catch (e) {
    if (client) throw e; // trong giao dịch thì phải báo lỗi để rollback đồng bộ
    console.error('Không ghi được nhật ký:', e.message);
  }
}
module.exports = { audit };
