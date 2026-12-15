const { stripDiacritics } = require('./scoring');
/** Tên đăng nhập không dấu: "Phạm Đức Minh" → gợi ý "minh.pd" */
function suggestUsername(fullName) {
  const parts = stripDiacritics(fullName).toLowerCase().replace(/[^a-z\s]/g, '').split(/\s+/).filter(Boolean);
  if (!parts.length) return '';
  const last = parts.pop();
  return parts.length ? `${last}.${parts.map((p) => p[0]).join('')}` : last;
}
const validUsername = (u) => /^[a-z0-9][a-z0-9._-]{2,39}$/i.test(u);
function randomDigits(n) {
  const crypto = require('crypto');
  let s = ''; for (let i = 0; i < n; i++) s += crypto.randomInt(10); return s;
}
function randomCode(n) {
  const crypto = require('crypto');
  const al = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = ''; for (let i = 0; i < n; i++) s += al[crypto.randomInt(al.length)]; return s;
}
function slugify(s) {
  return stripDiacritics(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
}
module.exports = { suggestUsername, validUsername, randomDigits, randomCode, slugify };
