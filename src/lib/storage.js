// Lưu tệp: mặc định trong CSDL (bytea — chạy được trên gói miễn phí, không cần dịch vụ khác);
// nếu cấu hình STORAGE_* thì đẩy lên kho S3/R2/MinIO.
const crypto = require('crypto');
const config = require('../config');
const { q } = require('../db');
const { bad } = require('./http');

let sharp = null;
try { sharp = require('sharp'); } catch (_) { /* không có sharp → lưu ảnh gốc */ }

const s3Enabled = () => !!(config.storage.bucket && config.storage.accessKeyId && config.storage.secretAccessKey);
let s3client = null;
function s3() {
  if (!s3client) {
    const { S3Client } = require('@aws-sdk/client-s3');
    s3client = new S3Client({
      region: config.storage.region, endpoint: config.storage.endpoint || undefined,
      forcePathStyle: config.storage.forcePathStyle,
      credentials: { accessKeyId: config.storage.accessKeyId, secretAccessKey: config.storage.secretAccessKey },
    });
  }
  return s3client;
}

const MB = 1024 * 1024;
const RULES = {
  image: { mimes: /^image\/(png|jpe?g|webp|gif)$/, max: 5 * MB, label: 'Ảnh' },
  pdf: { mimes: /^application\/pdf$/, max: 20 * MB, label: 'Tệp PDF' },
  audio: { mimes: /^audio\//, max: 10 * MB, label: 'Âm thanh' },
  video: { mimes: /^video\//, max: 50 * MB, label: 'Video' },
};
function category(mime) {
  for (const [k, r] of Object.entries(RULES)) if (r.mimes.test(mime)) return k;
  return null;
}

/** Lưu 1 tệp tải lên; trả về bản ghi files (không kèm dữ liệu) */
async function saveUpload({ buffer, mime, name, kind, ownerId, isTest, allowed = ['image', 'pdf', 'audio', 'video'] }) {
  const cat = category(mime);
  if (!cat || !allowed.includes(cat)) throw bad('Định dạng tệp không được hỗ trợ ở mục này.');
  const rule = RULES[cat];
  if (buffer.length > rule.max) throw bad(`${rule.label} vượt quá ${rule.max / MB} MB.`);
  if (cat === 'video' && !s3Enabled()) {
    throw bad('Máy chủ chưa cấu hình kho lưu trữ tệp lớn. Vui lòng dán link YouTube hoặc Google Drive thay cho tải video lên.');
  }
  let data = buffer; let outMime = mime;
  if (cat === 'image' && sharp && mime !== 'image/gif') {
    const maxW = kind === 'logo' ? 600 : 1600;
    try {
      data = await sharp(buffer).rotate().resize({ width: maxW, height: maxW, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 80 }).toBuffer();
      outMime = 'image/webp';
    } catch (_) { throw bad('Không đọc được ảnh. Vui lòng chọn ảnh khác.'); }
  }
  const sha256 = crypto.createHash('sha256').update(data).digest('hex');
  let storage = 'db'; let s3Key = null; let dbData = data;
  if (s3Enabled() && cat !== 'image') {
    const { PutObjectCommand } = require('@aws-sdk/client-s3');
    s3Key = `files/${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}`;
    await s3().send(new PutObjectCommand({ Bucket: config.storage.bucket, Key: s3Key, Body: data, ContentType: outMime }));
    storage = 's3'; dbData = null;
  }
  const { rows } = await q(
    `INSERT INTO files(owner_id, kind, mime, original_name, size_bytes, sha256, storage, data, s3_key, is_test)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     RETURNING id, kind, mime, original_name, size_bytes, created_at`,
    [ownerId, kind, outMime, (name || '').slice(0, 200), data.length, sha256, storage, dbData, s3Key, !!isTest]);
  return rows[0];
}

async function readFile(id) {
  const { rows } = await q('SELECT id, kind, mime, original_name, storage, data, s3_key, owner_id, deleted_at FROM files WHERE id = $1', [id]);
  const f = rows[0];
  if (!f || f.deleted_at) return null;
  if (f.storage === 's3') {
    const { GetObjectCommand } = require('@aws-sdk/client-s3');
    const out = await s3().send(new GetObjectCommand({ Bucket: config.storage.bucket, Key: f.s3_key }));
    f.data = Buffer.from(await out.Body.transformToByteArray());
  }
  return f;
}

/** Tải 1 đối tượng bất kỳ lên S3 (dùng cho bản sao lưu) */
async function putObject(key, body, contentType = 'application/octet-stream') {
  const { PutObjectCommand } = require('@aws-sdk/client-s3');
  await s3().send(new PutObjectCommand({ Bucket: config.storage.bucket, Key: key, Body: body, ContentType: contentType }));
}

module.exports = { saveUpload, readFile, s3Enabled, putObject, category };
