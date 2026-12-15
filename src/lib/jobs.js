// Việc chạy nền — thiết kế để KHÔNG đánh thức CSDL khi không có ai dùng (Neon tự ngủ sau 5 phút,
// tiết kiệm giờ chạy miễn phí): chỉ quét khi có hoạt động trong 30 phút gần nhất.
const { q } = require('../db');
const settings = require('./settings');
const { audit } = require('./audit');

let lastActivity = 0;       // lần cuối có yêu cầu API
let lastAttemptTouch = 0;   // lần cuối có bài đang làm được lưu/bắt đầu
let timer = null;
let lastPurgeDay = null;
const startedAt = new Date();
const errors = [];          // lỗi máy chủ trong 1 giờ gần nhất (cho trang tình trạng)

const touch = () => { lastActivity = Date.now(); };
const touchAttempt = () => { lastAttemptTouch = Date.now(); lastActivity = Date.now(); };
function recordError() { const now = Date.now(); errors.push(now); while (errors.length && errors[0] < now - 3600000) errors.shift(); }

async function tick() {
  const now = Date.now();
  if (now - lastActivity > 30 * 60000) return;
  const { finalizeOverdue } = require('./attempts');
  try {
    const n = await finalizeOverdue();
    if (n) console.log(`Tự nộp ${n} bài quá hạn`);
    // Nhịp tim: chỉ ghi khi đang có bài làm dở (phục vụ bù thời gian khi máy chủ sập)
    if (now - lastAttemptTouch < 15 * 60000) await settings.set('heartbeat', { at: new Date() });
    // Dọn Thùng rác quá 30 ngày (1 lần/ngày)
    const day = new Date().toISOString().slice(0, 10);
    if (lastPurgeDay !== day) { lastPurgeDay = day; await purgeTrash(); }
  } catch (e) { console.error('Lỗi việc nền:', e.message); }
}

async function purgeTrash() {
  // Chỉ xóa cứng những thứ không còn ai tham chiếu; phần còn lại giữ (an toàn hơn)
  const r1 = await q(`DELETE FROM questions WHERE deleted_at < now() - interval '30 days'
                        AND NOT EXISTS (SELECT 1 FROM exam_questions eq WHERE eq.question_id = questions.id)
                        AND NOT EXISTS (SELECT 1 FROM attempt_answers aa WHERE aa.question_id = questions.id)`);
  const r2 = await q(`DELETE FROM files WHERE deleted_at < now() - interval '30 days'`);
  if (r1.rowCount || r2.rowCount) await audit(null, 'don_thung_rac_tu_dong', { after: { questions: r1.rowCount, files: r2.rowCount } });
}

/** Khi khởi động: nếu máy chủ vừa ngừng đột ngột lúc có bài đang làm → cộng bù thời gian ngừng */
async function compensateDowntime() {
  const hb = await settings.get('heartbeat');
  if (!hb || !hb.at) return 0;
  const last = new Date(hb.at).getTime();
  const gap = Math.round((Date.now() - last) / 1000);
  if (gap < 120) return 0;
  const { rowCount } = await q(
    `UPDATE attempts SET bonus_seconds = bonus_seconds + $1
      WHERE status = 'in_progress' AND draft_saved_at > to_timestamp($2) - interval '5 minutes'`, [gap, last / 1000]);
  await settings.set('heartbeat', null);
  if (rowCount) await audit(null, 'bu_thoi_gian_su_co', { after: { seconds: gap, attempts: rowCount } });
  return rowCount;
}

function start() { if (!timer) { timer = setInterval(tick, 60000); timer.unref(); } }
const stop = () => { if (timer) clearInterval(timer); timer = null; };

module.exports = { touch, touchAttempt, start, stop, tick, compensateDowntime, purgeTrash, recordError, errors, startedAt,
  status: () => ({ lastActivity, lastAttemptTouch }) };
