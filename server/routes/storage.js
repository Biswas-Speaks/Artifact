'use strict';
const crypto = require('crypto');
const multer = require('multer');
const cloudinary = require('cloudinary').v2;
const C = require('../config');
const { q, transaction } = require('../db');
const { withQuota, quotaError, imageUsage } = require('../services/storage-quota');
const { limitError } = require('../services/limits');
const {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
} = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');

// ── S3 / R2 client ──────────────────────────────────────────────────────────

const s3 = new S3Client({
  region: 'auto',
  endpoint: `https://${C.E.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId:     C.E.R2_ACCESS_KEY_ID     || '',
    secretAccessKey: C.E.R2_SECRET_ACCESS_KEY || '',
  },
  requestChecksumCalculation: 'WHEN_REQUIRED',
  responseChecksumValidation: 'WHEN_REQUIRED',
});


const r2Configured = () => !!(C.E.R2_ACCOUNT_ID && C.E.R2_ACCESS_KEY_ID && C.E.R2_SECRET_ACCESS_KEY && C.E.R2_BUCKET);
const cloudinaryConfigured = () => !!(C.E.CLOUDINARY_CLOUD_NAME && C.E.CLOUDINARY_API_KEY && C.E.CLOUDINARY_API_SECRET);
const MAX_FILE_BYTES = 200 * 1024 * 1024;

module.exports = function register(router, { requireDB, requireAuth, requireUUID, wrap, badRequest }) {
/** Reject uploads early when the storage provider has no credentials. */
const requireProvider = (check, label) => (_req, res, next) =>
  check() ? next() : badRequest(res, `${label} storage is not configured on this server`, 503);

const sanitiseFileName = (name) =>
  String(name || '').replace(/[^\w.\- ]+/g, '_').replace(/\s+/g, '-').slice(0, 120);

const filePublicUrl = async (key) => {
  if (C.E.R2_PUBLIC_URL) {
    return `${C.E.R2_PUBLIC_URL.replace(/\/$/, '')}/${key.split('/').map(encodeURIComponent).join('/')}`;
  }
  try {
    return await getSignedUrl(s3, new GetObjectCommand({ Bucket: C.E.R2_BUCKET, Key: key }), { expiresIn: 7 * 86_400 });
  } catch (err) {
    console.error('[r2] signed url error for key:', key, err.message);
    return null;
  }
};

router.post('/files/presign', requireDB, requireAuth, requireProvider(r2Configured, 'File'), wrap(async (req, res) => {
  const name = sanitiseFileName(req.body?.name);
  const size = Number(req.body?.size) || 0;
  const mime = /^[\w.+-]+\/[\w.+-]+$/.test(String(req.body?.type || '')) ? String(req.body.type).slice(0, 100) : 'application/octet-stream';

  if (!name) return badRequest(res, 'File name is required');
  if (!Number.isSafeInteger(size) || size <= 0) return badRequest(res, 'File size must be a positive integer');
  if (size > MAX_FILE_BYTES) return badRequest(res, 'File too large (max 200 MB)');

  const key = `${req.uid}/${crypto.randomUUID()}/${name}`;
  const record = await withQuota(req.uid, async (query, limits) => {
    const { rows: usage } = await query("SELECT COALESCE(SUM(size),0) AS total FROM files WHERE user_id=$1 AND status IN ('ready','pending')", [req.uid]);
    if (Number(usage[0].total) + size > limits.fileMB * 1024 * 1024) throw limitError('fileMB', Math.ceil(Number(usage[0].total) / 1048576), limits.fileMB, 'File storage limit reached. Delete files, upgrade your plan or add a Storage Boost.');
    const { rows } = await query("INSERT INTO files (user_id,key,name,size,mime,confirmed,status) VALUES ($1,$2,$3,$4,$5,FALSE,'pending') RETURNING id", [req.uid, key, name, size, mime]);
    return rows[0];
  });

  let uploadUrl;
  try {
    uploadUrl = await getSignedUrl(
    s3,
    new PutObjectCommand({ Bucket: C.E.R2_BUCKET, Key: key, ContentType: mime, ContentLength: size }),
    { expiresIn: 900 }
  );

  } catch (error) {
    await q("DELETE FROM files WHERE id=$1 AND status='pending'", [record.id]);
    throw error;
  }
  res.json({ id: record.id, url: uploadUrl, type: mime });
}));

/** Confirm upload — HeadObject to verify real size against quota, then mark ready. */
router.post('/files/:id/confirm', requireDB, requireAuth, requireUUID, requireProvider(r2Configured, 'File'), wrap(async (req, res) => {
  const { rows } = await q(
    `SELECT id,key,size,user_id FROM files WHERE id=$1 AND user_id=$2`,
    [req.params.id, req.uid]
  );
  if (!rows[0]) return badRequest(res, 'File not found or already confirmed', 404);

  const fileRec = rows[0];

  // A temporary provider failure must not discard the reservation.
  let head;
  try { head = await s3.send(new HeadObjectCommand({ Bucket: C.E.R2_BUCKET, Key: fileRec.key })); }
  catch { return badRequest(res, 'Upload not found yet. Retry confirmation shortly.', 409); }
  const realSize = Number(head.ContentLength);
  if (!Number.isSafeInteger(realSize) || realSize <= 0 || realSize > MAX_FILE_BYTES) return badRequest(res, 'Invalid uploaded size');
  await withQuota(req.uid, async (query, limits) => {
    const { rows: current } = await query('SELECT status,size FROM files WHERE id=$1 AND user_id=$2 FOR UPDATE', [fileRec.id, req.uid]);
    if (!current[0]) throw quotaError('Upload expired; upload again');
    if (current[0].status === 'ready') return;
    const { rows: usage } = await query("SELECT COALESCE(SUM(size),0) AS total FROM files WHERE user_id=$1 AND id<>$2 AND status IN ('ready','pending')", [req.uid, fileRec.id]);
    if (Number(usage[0].total) + realSize > limits.fileMB * 1024 * 1024) throw limitError('fileMB', Math.ceil(Number(usage[0].total) / 1048576), limits.fileMB, 'Storage limit exceeded; delete this pending upload or retry after freeing space');
    await query("UPDATE files SET confirmed=TRUE,status='ready',size=$1 WHERE id=$2", [realSize, fileRec.id]);
  });
  res.json({ ok: true, size: realSize });
}));

router.get('/files', requireDB, requireAuth, wrap(async (req, res) => {
  if (!r2Configured()) return res.json({ items: [], configured: false });
  const { rows } = await q(
    `SELECT id,key,name,size,created_at FROM files WHERE user_id=$1 AND status='ready' ORDER BY created_at DESC`,
    [req.uid]
  );
  const items = (await Promise.all(
    rows.map(async (f) => {
      const link = await filePublicUrl(f.key);
      if (!link) return null;
      return { id: f.id, name: f.name, size: Number(f.size), created_at: f.created_at, link };
    })
  )).filter(Boolean);
  res.json({ items });
}));

router.delete('/files/:id', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
  await transaction(async query => {
    const { rows } = await query('DELETE FROM files WHERE id=$1 AND user_id=$2 RETURNING key', [req.params.id, req.uid]);
    if (rows[0]) await enqueueCleanup(query, 'r2', rows[0].key);
  });
  res.json({ ok: true });
}));

// ══════════════════════════════════════════════════════════════════
//  IMAGES — Cloudinary  (Part 1: bytes + image storage quota)
// ══════════════════════════════════════════════════════════════════

cloudinary.config({
  cloud_name: C.E.CLOUDINARY_CLOUD_NAME,
  api_key:    C.E.CLOUDINARY_API_KEY,
  api_secret: C.E.CLOUDINARY_API_SECRET,
  secure:     true,
});

const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits:  { fileSize: C.MAX_IMAGE_BYTES, files: 1 },
  fileFilter: (_req, file, cb) =>
    /^image\//.test(file.mimetype)
      ? cb(null, true)
      : cb(Object.assign(new Error('Images only'), { status: 400 })),
});

const toSlug = (s) =>
  String(s || '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

router.get('/images', requireDB, requireAuth, wrap(async (req, res) => {
  const { rows } = await q(
    'SELECT id,name,url,bytes FROM images WHERE user_id=$1 ORDER BY created_at DESC',
    [req.uid]
  );
  res.json({ items: rows });
}));

router.post('/images', requireDB, requireAuth, requireProvider(cloudinaryConfigured, 'Image'), imageUpload.single('file'), wrap(async (req, res) => {
  if (!req.file) return badRequest(res, 'No image received');

  const baseName = toSlug(req.file.originalname.replace(/\.[^.]+$/, '')) || 'image';
  const publicId = `biswa-artifacts/${req.uid}/${crypto.randomUUID()}`;
  const reservation = await withQuota(req.uid, async (query, limits) => {
    const usage = await imageUsage(query, req.uid);
    if (usage.count >= limits.images) throw limitError('images', usage.count, limits.images);
    if (usage.bytes + req.file.size > limits.imageMB * 1024 * 1024) throw limitError('imageMB', Math.ceil(usage.bytes / 1048576), limits.imageMB);
    const { rows } = await query('INSERT INTO upload_reservations (user_id,public_id,bytes) VALUES ($1,$2,$3) RETURNING id', [req.uid, publicId, req.file.size]);
    return rows[0];
  });
  try {
    const result = await new Promise((resolve, reject) => cloudinary.uploader.upload_stream(
      { public_id: publicId, resource_type: 'image', timeout: 60000 }, (error, data) => error ? reject(error) : resolve(data)
    ).end(req.file.buffer));
    const realBytes = Number(result.bytes);
    if (!Number.isSafeInteger(realBytes) || realBytes <= 0) throw new Error('Image provider returned invalid size');
    const image = await withQuota(req.uid, async (query, limits) => {
      const { rows: held } = await query('DELETE FROM upload_reservations WHERE id=$1 RETURNING id', [reservation.id]);
      if (!held[0]) throw quotaError('Upload reservation expired; retry');
      const usage = await imageUsage(query, req.uid);
      if (usage.count >= limits.images) throw limitError('images', usage.count, limits.images);
      if (usage.bytes + realBytes > limits.imageMB * 1024 * 1024) throw limitError('imageMB', Math.ceil(usage.bytes / 1048576), limits.imageMB);
      const { rows } = await query('INSERT INTO images (user_id,public_id,name,url,bytes) VALUES ($1,$2,$3,$4,$5) RETURNING id,name,url,bytes', [req.uid, publicId, baseName, result.secure_url, realBytes]);
      return rows[0];
    });
    res.json(image);
  } catch (error) {
    await transaction(async query => {
      await query('DELETE FROM upload_reservations WHERE id=$1', [reservation.id]);
      await enqueueCleanup(query, 'cloudinary', publicId);
    });
    throw error;
  }
}));

router.put('/images/:id', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
  const name = toSlug(req.body?.name);
  if (!name) return badRequest(res, 'Name is required');

  const { rows } = await q('UPDATE images SET name=$1 WHERE id=$2 AND user_id=$3 RETURNING id,name,url,bytes', [name, req.params.id, req.uid]);
  if (!rows[0]) return badRequest(res, 'Image not found', 404);
  res.json(rows[0]);
}));

router.delete('/images/:id', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
  await transaction(async query => {
    const { rows } = await query('DELETE FROM images WHERE id=$1 AND user_id=$2 RETURNING public_id', [req.params.id, req.uid]);
    if (rows[0]) await enqueueCleanup(query, 'cloudinary', rows[0].public_id);
  });
  res.json({ ok: true });
}));
};

async function enqueueCleanup(query, provider, key) {
  await query('INSERT INTO storage_cleanup (provider,object_key) VALUES ($1,$2) ON CONFLICT DO NOTHING', [provider, key]);
}

/** Expire abandoned reservations, then retry durable object deletions in bounded batches. */
async function cleanup() {
  const { rows: staleUsers } = await q(`SELECT user_id FROM files WHERE status='pending' AND created_at<now()-INTERVAL '1 hour'
    UNION SELECT user_id FROM upload_reservations WHERE created_at<now()-INTERVAL '1 hour' LIMIT 50`);
  for (const { user_id: uid } of staleUsers) {
    await transaction(async query => {
      await query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [uid]);
      const files = await query("DELETE FROM files WHERE user_id=$1 AND status='pending' AND created_at<now()-INTERVAL '1 hour' RETURNING key", [uid]);
      const images = await query("DELETE FROM upload_reservations WHERE user_id=$1 AND created_at<now()-INTERVAL '1 hour' RETURNING public_id", [uid]);
      for (const file of files.rows) await enqueueCleanup(query, 'r2', file.key);
      for (const image of images.rows) await enqueueCleanup(query, 'cloudinary', image.public_id);
    });
  }
  const { rows: jobs } = await q(`WITH due AS (SELECT id FROM storage_cleanup WHERE retry_at<=now() ORDER BY retry_at LIMIT 50 FOR UPDATE SKIP LOCKED)
    UPDATE storage_cleanup SET retry_at=now()+INTERVAL '5 minutes' WHERE id IN (SELECT id FROM due) RETURNING *`);
  for (const job of jobs) {
    try {
      if (job.provider === 'r2' ? !r2Configured() : !cloudinaryConfigured()) continue; // retried once configured
      if (job.provider === 'r2') await s3.send(new DeleteObjectCommand({ Bucket: C.E.R2_BUCKET, Key: job.object_key }));
      else {
        const result = await cloudinary.uploader.destroy(job.object_key, { timeout: 15000 });
        if (!['ok', 'not found'].includes(result.result)) throw new Error('Deletion not acknowledged');
      }
      await q('DELETE FROM storage_cleanup WHERE id=$1', [job.id]);
    } catch (error) { console.error('[storage cleanup] retry scheduled:', error.message); }
  }
}
module.exports.cleanup = cleanup;
