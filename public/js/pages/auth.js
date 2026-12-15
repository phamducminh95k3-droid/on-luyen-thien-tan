import { get, post } from '../api.js';
import { h, clear, toast, errToast, field, select, pwInput, modal } from '../ui.js';
import { app, go, refreshUser, refreshInfo } from '../main.js';

function hero(sub) {
  const i = app.info || {};
  return h('div', { class: 'auth-hero' }, h('img', { src: i.logoUrl || '/img/logo.svg', alt: 'Logo trường' }), h('h1', null, i.appName || 'Ôn Luyện'), h('div', { class: 'muted' }, sub || i.schoolName));
}

export async function login({ main }) {
  const user = h('input', { type: 'text', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', placeholder: 'Ví dụ: 6A-001 hoặc minh.pd' });
  const pw = pwInput({ placeholder: 'Mật khẩu' });
  const msg = h('div', { class: 'err', role: 'alert' });
  const btn = h('button', { class: 'btn big block', type: 'submit' }, 'Đăng nhập');
  const form = h('form', { class: 'card', onsubmit: async (e) => {
    e.preventDefault(); msg.textContent = ''; btn.disabled = true;
    try {
      await post('/api/auth/login', { username: user.value.trim(), password: pw.input.value });
      await Promise.all([refreshUser(), refreshInfo()]);
      const back = sessionStorage.getItem('olt_back'); sessionStorage.removeItem('olt_back');
      if (back && back !== '#/dang-nhap') location.hash = back; else go('/');
    } catch (err) { msg.textContent = err.message; btn.disabled = false; pw.input.select(); }
  } },
  field('Tài khoản đăng nhập', user), field('Mật khẩu', pw), msg, btn,
  h('p', { class: 'center muted', style: { marginTop: '14px' } }, 'Học sinh chưa có tài khoản? ', h('a', { href: '#/dang-ky' }, 'Đăng ký bằng mã lớp')),
  h('p', { class: 'center muted small' }, 'Quên mật khẩu: học sinh nhờ giáo viên chủ nhiệm, giáo viên nhờ quản trị đặt lại.'));
  clear(main, h('div', { class: 'narrow' }, hero(), form));
  setTimeout(() => user.focus(), 50);
}

const PRIVACY = 'Thông tin em nhập (họ tên, ngày sinh, giới tính, lớp) chỉ dùng để thầy cô quản lý bài làm của lớp và phân biệt học sinh trùng tên. '
  + 'Chỉ giáo viên phụ trách lớp và quản trị của trường được xem. Nhà trường không thu số điện thoại, địa chỉ hay số định danh. '
  + 'Dữ liệu được lưu trong năm học và xóa hoặc lưu trữ theo quyết định của nhà trường. Em nên đọc thông báo này cùng bố mẹ.';

export async function register({ main }) {
  const { classes } = await get('/api/public/classes');
  if (!classes.length) {
    clear(main, h('div', { class: 'narrow' }, hero('Đăng ký tài khoản học sinh'), h('div', { class: 'card center' },
      h('p', null, 'Hiện chưa có lớp nào mở đăng ký. Em hãy hỏi giáo viên chủ nhiệm nhé.'), h('a', { class: 'btn sec', href: '#/dang-nhap' }, 'Về trang đăng nhập'))));
    return;
  }
  const name = h('input', { type: 'text', autocomplete: 'name', placeholder: 'Ví dụ: Nguyễn Thị Lan' });
  const day = select([['', 'Ngày'], ...Array.from({ length: 31 }, (_, i) => [i + 1, String(i + 1).padStart(2, '0')])], '');
  const month = select([['', 'Tháng'], ...Array.from({ length: 12 }, (_, i) => [i + 1, String(i + 1).padStart(2, '0')])], '');
  const yNow = new Date().getFullYear();
  const year = select([['', 'Năm'], ...Array.from({ length: 12 }, (_, i) => [yNow - 10 - i, String(yNow - 10 - i)])], '');
  let gender = '';
  const gSeg = h('div', { class: 'seg', role: 'radiogroup' }, [['nam', 'Nam'], ['nu', 'Nữ']].map(([v, t]) => h('button', { type: 'button', role: 'radio', onclick: (e) => {
    gender = v; gSeg.querySelectorAll('button').forEach((b) => { b.classList.remove('on'); b.setAttribute('aria-checked', 'false'); }); e.target.classList.add('on'); e.target.setAttribute('aria-checked', 'true'); } }, t)));
  const cls = select([['', '— Chọn lớp —'], ...classes.map((c) => [c.id, c.name])], '');
  const code = h('input', { type: 'text', autocapitalize: 'characters', autocomplete: 'off', placeholder: 'Ví dụ: 6A@123' });
  const pw1 = pwInput({ autocomplete: 'new-password', placeholder: 'Ít nhất 6 ký tự' }); const pw2 = pwInput({ autocomplete: 'new-password' });
  const agree = h('input', { type: 'checkbox' });
  const msg = h('div', { class: 'err', role: 'alert' });
  const btn = h('button', { class: 'btn big block', type: 'submit' }, 'Đăng ký');
  const form = h('form', { class: 'card', onsubmit: async (e) => {
    e.preventDefault(); msg.textContent = '';
    if (!gender) { msg.textContent = 'Em chưa chọn giới tính.'; return; }
    if (pw1.input.value !== pw2.input.value) { msg.textContent = 'Hai lần nhập mật khẩu chưa giống nhau.'; return; }
    btn.disabled = true;
    try {
      const r = await post('/api/auth/register', { fullName: name.value, day: day.value, month: month.value, year: year.value, gender, classId: cls.value,
        joinCode: code.value.trim(), password: pw1.input.value, agree: agree.checked });
      await modal('Đăng ký thành công!', h('div', { class: 'center' }, h('p', null, 'Mã đăng nhập của em là:'),
        h('div', { class: 'receipt' }, h('code', { style: { fontSize: '1.8em' } }, r.username)),
        h('p', { style: { marginTop: '12px' } }, 'Em hãy ghi lại mã này. Lần sau đăng nhập bằng mã này và mật khẩu em vừa đặt.'),
        r.pending ? h('p', { class: 'tag warn' }, 'Tài khoản cần thầy cô duyệt trước khi dùng.') : null),
      [{ label: 'Chép mã', cls: 'sec', onClick: async () => { await navigator.clipboard.writeText(r.username).catch(() => {}); toast('Đã chép mã.', 'ok'); return false; } }, { label: 'Đến trang đăng nhập', value: true }], { locked: true });
      go('/dang-nhap');
    } catch (err) { msg.textContent = err.message; btn.disabled = false; }
  } },
  field('Họ và tên', name),
  h('div', { class: 'f' }, h('span', { style: { display: 'block', fontWeight: 600, marginBottom: '5px', fontSize: '.92em' } }, 'Ngày tháng năm sinh'), h('div', { class: 'grid', style: { gridTemplateColumns: '1fr 1fr 1.3fr' } }, day, month, year)),
  h('div', { class: 'f', style: { marginBottom: '14px' } }, h('span', { style: { display: 'block', fontWeight: 600, marginBottom: '5px', fontSize: '.92em' } }, 'Giới tính'), gSeg),
  field('Lớp', cls), field('Mã lớp (thầy cô cung cấp)', code, 'Mã lớp chỉ dùng để vào đúng lớp. Mật khẩu đăng nhập em tự đặt ở dưới.'),
  field('Mật khẩu của em', pw1), field('Nhập lại mật khẩu', pw2),
  h('div', { class: 'card soft small' }, h('b', null, 'Thông báo về dữ liệu cá nhân'), h('p', { style: { margin: '6px 0' } }, PRIVACY)),
  h('label', { class: 'check' }, agree, h('span', null, 'Em đã đọc và đồng ý với thông báo trên.')),
  msg, btn, h('p', { class: 'center' }, h('a', { href: '#/dang-nhap' }, '← Quay lại đăng nhập')));
  clear(main, h('div', { class: 'narrow' }, hero('Đăng ký tài khoản học sinh'), form));
}

export async function changePassword({ main }) {
  const forced = app.user.mustChangePassword;
  const old = pwInput(); const n1 = pwInput({ autocomplete: 'new-password' }); const n2 = pwInput({ autocomplete: 'new-password' });
  const msg = h('div', { class: 'err', role: 'alert' });
  const rule = app.user.role === 'student' ? 'Ít nhất 6 ký tự.' : 'Ít nhất 8 ký tự, gồm cả chữ và số.';
  const form = h('form', { class: 'card', onsubmit: async (e) => {
    e.preventDefault(); msg.textContent = '';
    if (n1.input.value !== n2.input.value) { msg.textContent = 'Hai lần nhập mật khẩu mới chưa giống nhau.'; return; }
    try {
      await post('/api/auth/change-password', { oldPassword: old.input.value, newPassword: n1.input.value });
      await refreshUser(); toast('Đã đổi mật khẩu.', 'ok'); go('/');
    } catch (err) { msg.textContent = err.message; }
  } },
  h('h1', null, forced ? 'Đổi mật khẩu lần đầu' : 'Đổi mật khẩu'),
  forced ? h('p', { class: 'card soft' }, 'Để bảo vệ tài khoản, bạn cần đổi mật khẩu được cấp trước khi sử dụng.') : null,
  field(forced ? 'Mật khẩu được cấp' : 'Mật khẩu hiện tại', old), field('Mật khẩu mới', n1, rule), field('Nhập lại mật khẩu mới', n2), msg,
  h('button', { class: 'btn big block', type: 'submit' }, 'Lưu mật khẩu mới'),
  forced ? h('p', { class: 'center' }, h('button', { type: 'button', class: 'btn ghost', onclick: async () => { await post('/api/auth/logout'); app.user = null; go('/dang-nhap'); } }, 'Đăng xuất')) : null);
  clear(main, h('div', { class: 'narrow' }, form));
}
