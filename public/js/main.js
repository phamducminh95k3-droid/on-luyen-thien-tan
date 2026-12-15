import { get, post, on } from './api.js';
import { h, clear, toast, errToast, modal, store, spinner } from './ui.js';
import * as Auth from './pages/auth.js';
import * as Student from './pages/student.js';
import * as Take from './pages/take.js';
import * as Teacher from './pages/teacher.js';
import * as Exams from './pages/exams.js';
import * as Admin from './pages/admin.js';
import * as Help from './pages/help.js';

export const app = { info: null, user: null };
const root = document.getElementById('root');

// ---------------- Bảng định tuyến ----------------
const ROUTES = [
  ['/dang-nhap', Auth.login, { public: true, bare: true }],
  ['/dang-ky', Auth.register, { public: true, bare: true }],
  ['/doi-mat-khau', Auth.changePassword, { any: true }],
  ['/thiet-lap', Admin.setup, { roles: ['admin'] }],
  ['/huong-dan', Help.page, { any: true }],
  // Học sinh
  ['/', (c) => (app.user.role === 'student' ? Student.home(c) : Teacher.dashboard(c)), { any: true }],
  ['/bai/:slug', (c) => (app.user.role === 'student' ? Student.intro(c) : Exams.bySlug(c)), { any: true }],
  ['/lam-bai/:id', Take.page, { roles: ['student'], take: true }],
  ['/ket-qua/:id', Student.result, { roles: ['student'] }],
  // Giáo viên
  ['/lop', Teacher.classes, { roles: ['admin', 'teacher'] }],
  ['/lop/:id', Teacher.classDetail, { roles: ['admin', 'teacher'] }],
  ['/cau-hoi', Teacher.questions, { roles: ['admin', 'teacher'] }],
  ['/cau-hoi/nhap-excel', Teacher.importQuestions, { roles: ['admin', 'teacher'] }],
  ['/cau-hoi/:id', Teacher.questionEditor, { roles: ['admin', 'teacher'] }],
  ['/bai-thi', Exams.list, { roles: ['admin', 'teacher'] }],
  ['/bai-thi/:id', Exams.detail, { roles: ['admin', 'teacher'] }],
  ['/bai-thi/:id/:tab', Exams.detail, { roles: ['admin', 'teacher'] }],
  ['/bao-cao/:id', Exams.report, { roles: ['admin', 'teacher'] }],
  ['/bai-lam/:exam/:id', Exams.attemptDetail, { roles: ['admin', 'teacher'] }],
  ['/bao-loi', Teacher.reports, { roles: ['admin', 'teacher'] }],
  ['/thung-rac', Admin.trash, { roles: ['admin', 'teacher'] }],
  // Quản trị
  ['/quan-tri/giao-vien', Admin.staff, { roles: ['admin'] }],
  ['/quan-tri/nam-hoc', Admin.years, { roles: ['admin'] }],
  ['/quan-tri/cai-dat', Admin.settingsPage, { roles: ['admin'] }],
  ['/quan-tri/sao-luu', Admin.backups, { roles: ['admin'] }],
  ['/quan-tri/tinh-trang', Admin.status, { roles: ['admin'] }],
  ['/quan-tri/nhat-ky', Admin.audit, { roles: ['admin'] }],
];

function match(path) {
  for (const [pat, fn, opt] of ROUTES) {
    const a = pat.split('/'); const b = path.split('/');
    if (a.length !== b.length) continue;
    const params = {}; let okk = true;
    for (let i = 0; i < a.length; i++) {
      if (a[i].startsWith(':')) params[a[i].slice(1)] = decodeURIComponent(b[i]);
      else if (a[i] !== b[i]) { okk = false; break; }
    }
    if (okk) return { fn, opt, params };
  }
  return null;
}
export const go = (path) => { if (location.hash === `#${path}`) render(); else location.hash = path; };
export const currentPath = () => (location.hash.replace(/^#/, '').split('?')[0] || '/');

// ---------------- Khung trang ----------------
const NAV = {
  student: [['/', 'Bài của em'], ['/huong-dan', 'Hướng dẫn']],
  teacher: [['/', 'Tổng quan'], ['/lop', 'Lớp học'], ['/cau-hoi', 'Ngân hàng câu hỏi'], ['/bai-thi', 'Bài ôn & kiểm tra'], ['/bao-loi', 'Báo lỗi câu hỏi'], ['/thung-rac', 'Thùng rác'], ['/huong-dan', 'Hướng dẫn']],
  admin: [['/', 'Tổng quan'], ['/quan-tri/nam-hoc', 'Năm học & lớp'], ['/quan-tri/giao-vien', 'Giáo viên'], ['/lop', 'Học sinh'], ['/cau-hoi', 'Câu hỏi'], ['/bai-thi', 'Bài ôn & kiểm tra'],
    ['/bao-loi', 'Báo lỗi'], ['/quan-tri/sao-luu', 'Sao lưu'], ['/quan-tri/tinh-trang', 'Tình trạng'], ['/quan-tri/nhat-ky', 'Nhật ký'], ['/thung-rac', 'Thùng rác'], ['/quan-tri/cai-dat', 'Cài đặt'], ['/huong-dan', 'Hướng dẫn']],
};
let unread = 0;

function topbar() {
  const i = app.info || {};
  const actions = h('div', { class: 'top-actions' });
  if (app.user) {
    const bell = h('button', { class: 'icon-btn', 'aria-label': 'Thông báo', onclick: (e) => openNotes(e.currentTarget) }, '🔔', unread ? h('span', { class: 'dot' }, String(unread)) : null);
    const me = h('button', { class: 'icon-btn', 'aria-label': 'Tài khoản', onclick: (e) => openMenu(e.currentTarget) }, h('span', { class: 'hide-sm', style: { fontSize: '.8em', fontWeight: 700, maxWidth: '160px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, app.user.fullName), ' ☰');
    actions.append(h('div', { style: { position: 'relative' } }, bell), h('div', { style: { position: 'relative' } }, me));
  }
  return h('header', { class: 'topbar' }, h('div', { class: 'topbar-in' },
    h('a', { class: 'brand', href: '#/' }, h('img', { src: i.logoUrl || '/img/logo.svg', alt: 'Logo trường' }), h('span', { style: { minWidth: 0 } }, h('b', null, i.appName || 'Ôn Luyện'), h('small', null, i.schoolName || ''))),
    actions));
}
function closeMenus() { document.querySelectorAll('.menu').forEach((m) => m.remove()); }
document.addEventListener('click', (e) => { if (!e.target.closest('.menu') && !e.target.closest('.icon-btn')) closeMenus(); });

async function openNotes(btn) {
  closeMenus();
  const m = h('div', { class: 'menu' }, spinner()); btn.parentElement.appendChild(m);
  try {
    const d = await get('/api/notifications');
    clear(m, d.notifications.length ? d.notifications.map((n) => h('a', { class: `note ${n.read_at ? '' : 'unread'}`, href: n.link || '#/', onclick: closeMenus },
      h('b', null, n.title), h('div', null, n.body), h('div', { class: 'muted small' }, new Date(n.created_at).toLocaleString('vi-VN')))) : h('div', { class: 'note' }, 'Chưa có thông báo nào.'));
    if (d.unread) { await post('/api/notifications/read'); unread = 0; const dot = btn.querySelector('.dot'); if (dot) dot.remove(); }
  } catch (e) { clear(m, h('div', { class: 'note' }, e.message)); }
}
function openMenu(btn) {
  closeMenus();
  const fs = store.get('olt_fs', 0);
  const m = h('div', { class: 'menu' },
    h('div', { class: 'note' }, h('b', null, app.user.fullName), h('div', { class: 'muted small' }, `${app.user.username} · ${{ admin: 'Quản trị', teacher: 'Giáo viên', student: `Học sinh lớp ${app.user.className || ''}` }[app.user.role]}`)),
    h('button', { onclick: () => { store.set('olt_fs', (fs + 1) % 3); applyPrefs(); closeMenus(); } }, `Aa  Cỡ chữ: ${['Vừa', 'Lớn', 'Rất lớn'][(fs + 1) % 3]}`),
    h('button', { onclick: () => { store.set('olt_hc', !store.get('olt_hc', false)); applyPrefs(); closeMenus(); } }, store.get('olt_hc', false) ? '◐  Tắt tương phản cao' : '◐  Bật tương phản cao'),
    h('a', { href: '#/doi-mat-khau', onclick: closeMenus }, '🔑  Đổi mật khẩu'),
    h('a', { href: '#/huong-dan', onclick: closeMenus }, '❓  Hướng dẫn sử dụng'),
    h('button', { onclick: logout }, '↩  Đăng xuất'),
    h('button', { onclick: async () => { closeMenus(); if (await modal('Đăng xuất khỏi mọi thiết bị?', h('p', null, 'Mọi máy đang đăng nhập tài khoản này sẽ phải đăng nhập lại.'), [{ label: 'Hủy', cls: 'sec', value: false }, { label: 'Đăng xuất hết', value: true }])) { await post('/api/auth/logout-all'); app.user = null; go('/dang-nhap'); } } }, '⏏  Đăng xuất mọi thiết bị'));
  btn.parentElement.appendChild(m);
}
async function logout() { closeMenus(); try { await post('/api/auth/logout'); } catch (_) { /* bỏ qua */ } app.user = null; go('/dang-nhap'); }

export function applyPrefs() {
  const fs = store.get('olt_fs', 0);
  document.documentElement.classList.toggle('fs-1', fs === 1); document.documentElement.classList.toggle('fs-2', fs === 2);
  document.documentElement.classList.toggle('hc', !!store.get('olt_hc', false));
}

function frame(path, opt) {
  const kids = [topbar()];
  const i = app.info || {};
  if (i.maintenance) kids.push(h('div', { class: 'banner maint' }, `🛠 ${i.maintenance.message || 'Hệ thống đang bảo trì.'}`));
  if (app.user && app.user.role !== 'student' && i.mode !== 'van_hanh') kids.push(h('div', { class: 'banner test' }, '⚠ Chế độ THỬ NGHIỆM — dữ liệu tạo lúc này có thể được xóa sạch khi Quản trị chuyển sang Vận hành.'));
  if (app.user && !opt.bare && !opt.take && !app.user.mustChangePassword) {
    const items = NAV[app.user.role] || [];
    const curTop = '/' + (path.split('/')[1] || '');
    kids.push(h('nav', { class: 'nav', 'aria-label': 'Điều hướng' }, h('div', { class: 'nav-in' }, items.map(([href, label]) => {
      const on = href === '/' ? path === '/' : (path === href || path.startsWith(href + '/') || (curTop === href && href !== '/quan-tri'));
      return h('a', { href: `#${href}`, class: on ? 'on' : '' }, label);
    }))));
  }
  const main = h('main', { id: 'main' });
  kids.push(main);
  clear(root, kids);
  return main;
}

let renderSeq = 0;
export async function render() {
  const seq = ++renderSeq;
  const path = currentPath();
  const m = match(path);
  if (window.__leave) { const fn = window.__leave; window.__leave = null; try { fn(); } catch (_) { /* bỏ qua */ } }
  if (!m) { const main = frame(path, {}); clear(main, h('div', { class: 'card center' }, h('h1', null, 'Không tìm thấy trang'), h('a', { class: 'btn', href: '#/' }, 'Về trang chủ'))); return; }
  if (!m.opt.public && !app.user) { sessionStorage.setItem('olt_back', location.hash); return go('/dang-nhap'); }
  if (app.user && m.opt.public && path !== '/dang-ky') return go('/');
  if (app.user && app.user.mustChangePassword && path !== '/doi-mat-khau') return go('/doi-mat-khau');
  if (app.user && app.user.role === 'admin' && app.info && !app.info.setupDone && !app.user.mustChangePassword && path !== '/thiet-lap') return go('/thiet-lap');
  if (m.opt.roles && !m.opt.roles.includes(app.user.role)) return go('/');
  const main = frame(path, m.opt);
  main.append(spinner());
  try {
    await m.fn({ params: m.params, main: clear(main), path, query: new URLSearchParams(location.hash.split('?')[1] || '') });
  } catch (e) {
    if (seq !== renderSeq) return;
    if (e.status === 401) return;
    clear(main, h('div', { class: 'card center' }, h('h2', null, 'Không mở được trang'), h('p', null, e.message), h('button', { class: 'btn', onclick: render }, 'Thử lại')));
  }
  if (seq === renderSeq) window.scrollTo(0, 0);
}

export async function refreshUser() {
  const d = await get('/api/auth/me');
  app.user = d.user;
  return d.user;
}
export async function refreshInfo() { app.info = await get('/api/public/info'); document.title = app.info.appName || 'Ôn Luyện'; return app.info; }

async function pollNotes() {
  if (!app.user || document.hidden) return;
  try { const d = await get('/api/notifications', { quiet: true }); if (d.unread !== unread) { unread = d.unread; const t = document.querySelector('.topbar'); if (t) t.replaceWith(topbar()); } } catch (_) { /* bỏ qua */ }
}

on('auth', () => { if (app.user) { app.user = null; toast('Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.', 'bad'); sessionStorage.setItem('olt_back', location.hash); go('/dang-nhap'); } });
on('password', async () => { await refreshUser().catch(() => {}); go('/doi-mat-khau'); });
on('maintenance', (d) => { if (app.info && !app.info.maintenance) { app.info.maintenance = { message: d.error }; } });

window.addEventListener('hashchange', render);
(async function boot() {
  applyPrefs();
  try { await Promise.all([refreshInfo(), refreshUser()]); }
  catch (e) { clear(root, h('main', null, h('div', { class: 'card center' }, h('h2', null, 'Chưa kết nối được máy chủ'), h('p', null, 'Máy chủ có thể đang khởi động (khoảng 1 phút). Vui lòng đợi rồi tải lại trang.'), h('button', { class: 'btn', onclick: () => location.reload() }, 'Tải lại')))); return; }
  await render();
  if (app.user) pollNotes();
  setInterval(pollNotes, 60000);
})().catch(errToast);
