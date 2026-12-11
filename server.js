require('dotenv').config();

const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');
const { createStorageProvider } = require('./storage');

const PORT = Number(process.env.PORT) || 3000;
const UPLOAD_PASSWORD = String(process.env.UPLOAD_PASSWORD || 'admin123');
const ALLOWED_ORIGIN = String(process.env.ALLOWED_ORIGIN || '').trim();
const SESSION_COOKIE_NAME = 'lumen_upload_session';

const ROOT_DIR = __dirname;
const UPLOADS_DIR = path.join(ROOT_DIR, 'uploads');
const TEMP_UPLOADS_DIR = path.join(UPLOADS_DIR, '.tmp');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const DB_PATH = path.join(DATA_DIR, 'gallery.db');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(TEMP_UPLOADS_DIR, { recursive: true });
fs.mkdirSync(DATA_DIR, { recursive: true });

const storageProvider = createStorageProvider({ uploadsDir: UPLOADS_DIR });

// SQLite setup (built-in node:sqlite)
function openGalleryDatabase(dbPath) {
  const conn = new DatabaseSync(dbPath);
  try {
    conn.exec(`PRAGMA journal_mode = DELETE;`);
  } catch {
    // Continue if journal mode pragma cannot switch
  }
  conn.exec(`
    CREATE TABLE IF NOT EXISTS media (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL CHECK(type IN ('photo', 'video')),
      filename TEXT NOT NULL,
      original_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size INTEGER NOT NULL,
      caption TEXT NOT NULL DEFAULT '',
      storage_provider TEXT NOT NULL DEFAULT 'local',
      storage_key TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_media_type_created ON media(type, created_at DESC);
  `);

  const existingColumns = new Set(
    conn.prepare(`PRAGMA table_info(media)`).all().map((col) => col.name)
  );
  if (!existingColumns.has('storage_provider')) {
    conn.exec(`ALTER TABLE media ADD COLUMN storage_provider TEXT NOT NULL DEFAULT 'local'`);
  }
  if (!existingColumns.has('storage_key')) {
    conn.exec(`ALTER TABLE media ADD COLUMN storage_key TEXT NOT NULL DEFAULT ''`);
  }
  return conn;
}

let db;
try {
  db = openGalleryDatabase(DB_PATH);
  db.prepare(`SELECT COUNT(*) AS count FROM media`).get();
} catch (err) {
  console.warn('Recovering SQLite database after initialization error:', err.message);
  try {
    if (db) db.close();
  } catch {}
  for (const suffix of ['', '-wal', '-shm']) {
    const file = `${DB_PATH}${suffix}`;
    if (fs.existsSync(file)) fs.unlinkSync(file);
  }
  db = openGalleryDatabase(DB_PATH);
}

const PHOTO_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);
const VIDEO_EXTENSIONS = new Set(['.mp4', '.webm', '.mov']);

const PHOTO_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const VIDEO_MIMES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-m4v',
]);

function classifyMedia(originalName, mimeType) {
  const ext = path.extname(originalName || '').toLowerCase();
  const mime = String(mimeType || '').toLowerCase().split(';')[0].trim();

  if (PHOTO_EXTENSIONS.has(ext) && (PHOTO_MIMES.has(mime) || mime === '' || mime === 'application/octet-stream')) {
    return { type: 'photo', ext };
  }
  if (VIDEO_EXTENSIONS.has(ext) && (VIDEO_MIMES.has(mime) || mime === '' || mime === 'application/octet-stream')) {
    return { type: 'video', ext };
  }
  if (PHOTO_MIMES.has(mime) && !ext) {
    const extMap = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' };
    return { type: 'photo', ext: extMap[mime] || '.jpg' };
  }
  if (VIDEO_MIMES.has(mime) && !ext) {
    const extMap = { 'video/mp4': '.mp4', 'video/webm': '.webm', 'video/quicktime': '.mov' };
    return { type: 'video', ext: extMap[mime] || '.mp4' };
  }
  return null;
}

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest();
}

function getSigningKey() {
  return crypto.createHash('sha256').update(`web-photos-auth:${UPLOAD_PASSWORD}`).digest();
}

function verifyPassword(candidate) {
  if (typeof candidate !== 'string' || candidate.length === 0) return false;
  return crypto.timingSafeEqual(sha256(candidate), sha256(UPLOAD_PASSWORD));
}

function createSessionToken() {
  const nonce = crypto.randomBytes(16).toString('hex');
  const issuedAt = Date.now().toString(36);
  const payload = `${nonce}.${issuedAt}`;
  const sig = crypto.createHmac('sha256', getSigningKey()).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

function verifySessionToken(token) {
  if (typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [nonce, issuedAt, sig] = parts;
  if (!nonce || !issuedAt || !sig || !/^[a-f0-9]{64}$/i.test(sig)) return false;

  const payload = `${nonce}.${issuedAt}`;
  const expectedSig = crypto.createHmac('sha256', getSigningKey()).update(payload).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(expectedSig, 'hex'));
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const cookies = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(val);
      } catch {
        cookies[key] = val;
      }
    }
  }
  return cookies;
}

function extractSessionToken(req) {
  const cookies = parseCookies(req);
  if (cookies[SESSION_COOKIE_NAME]) {
    return cookies[SESSION_COOKIE_NAME];
  }
  const header = req.get('authorization') || '';
  if (header.toLowerCase().startsWith('bearer ')) {
    return header.slice(7).trim();
  }
  return '';
}

function buildCookieAttributes(req) {
  const isSecure = req.secure || req.get('x-forwarded-proto') === 'https';
  const isCrossOrigin = Boolean(ALLOWED_ORIGIN);
  const parts = [
    'HttpOnly',
    isCrossOrigin && isSecure ? 'SameSite=None' : 'SameSite=Lax',
    'Path=/',
  ];
  if (isSecure || (isCrossOrigin && isSecure)) {
    parts.push('Secure');
  }
  return parts;
}

function setSessionCookie(req, res, token) {
  const parts = [`${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`, ...buildCookieAttributes(req)];
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req, res) {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    ...buildCookieAttributes(req),
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
  ];
  res.setHeader('Set-Cookie', parts.join('; '));
}

function requireUploadAuth(req, res, next) {
  const token = extractSessionToken(req);
  if (!verifySessionToken(token)) {
    return res.status(401).json({
      ok: false,
      error: 'Upload session is locked or expired. Please enter the upload password.',
    });
  }
  return next();
}

const tempStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    fs.mkdirSync(TEMP_UPLOADS_DIR, { recursive: true });
    cb(null, TEMP_UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const classified = classifyMedia(file.originalname, file.mimetype);
    const ext = classified ? classified.ext : path.extname(file.originalname || '').toLowerCase();
    const safeName = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`;
    cb(null, safeName);
  },
});

const upload = multer({
  storage: tempStorage,
  limits: {
    fileSize: 250 * 1024 * 1024, // 250 MB per file
    files: 20,
  },
  fileFilter: (_req, file, cb) => {
    const classified = classifyMedia(file.originalname, file.mimetype);
    if (!classified) {
      const err = new Error(
        `Unsupported file "${file.originalname}". Allowed formats: JPG, PNG, WEBP, GIF, MP4, WEBM, MOV.`
      );
      err.statusCode = 400;
      return cb(err);
    }
    return cb(null, true);
  },
});

function formatMediaRow(row) {
  const url = storageProvider.getPublicUrl({
    storageKey: row.storage_key,
    filename: row.filename,
    type: row.type,
  });
  return {
    id: row.id,
    type: row.type,
    filename: row.filename,
    originalName: row.original_name,
    mimeType: row.mime_type,
    size: row.size,
    caption: row.caption,
    createdAt: row.created_at,
    url,
  };
}

function insertMediaRecord(record) {
  db.prepare(`
    INSERT INTO media (id, type, filename, original_name, mime_type, size, caption, storage_provider, storage_key, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    record.id,
    record.type,
    record.filename,
    record.original_name,
    record.mime_type,
    record.size,
    record.caption,
    record.storage_provider,
    record.storage_key,
    record.created_at
  );
}

function listMediaRecords() {
  return db
    .prepare(`
      SELECT id, type, filename, original_name, mime_type, size, caption, storage_provider, storage_key, created_at
      FROM media
      ORDER BY created_at DESC, rowid DESC
    `)
    .all();
}

function getMediaRecordById(id) {
  return db
    .prepare(`
      SELECT id, type, filename, original_name, mime_type, size, caption, storage_provider, storage_key, created_at
      FROM media
      WHERE id = ?
    `)
    .get(id);
}

function deleteMediaRecordById(id) {
  db.prepare(`DELETE FROM media WHERE id = ?`).run(id);
}

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

// Security headers & optional cross-origin support (e.g. GitHub Pages frontend -> Render backend)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (ALLOWED_ORIGIN) {
    const allowedList = ALLOWED_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean);
    const reqOrigin = req.get('origin');
    if (reqOrigin && allowedList.includes(reqOrigin)) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    }
    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
  }
  return next();
});

// Block direct access to .tmp directory while serving /uploads/photos and /uploads/videos
app.use('/uploads/.tmp', (_req, res) => res.status(404).send('Not found'));

app.use(
  '/uploads',
  express.static(UPLOADS_DIR, {
    fallthrough: false,
    maxAge: '7d',
    setHeaders: (res, filePath) => {
      if (filePath.toLowerCase().endsWith('.mov')) {
        res.setHeader('Content-Type', 'video/quicktime');
      }
    },
  })
);

app.use(express.static(PUBLIC_DIR));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, storageProvider: storageProvider.name });
});

// Auth endpoints (HTTP-only session cookie)
app.get('/api/auth/session', (req, res) => {
  const token = extractSessionToken(req);
  res.json({ authenticated: verifySessionToken(token) });
});

app.post('/api/auth/verify', (req, res) => {
  const password = req.body?.password;
  if (!verifyPassword(password)) {
    return res.status(401).json({
      ok: false,
      error: 'Incorrect upload password. Please try again.',
    });
  }
  const token = createSessionToken();
  setSessionCookie(req, res, token);
  return res.json({ ok: true, authenticated: true });
});

app.post('/api/auth/logout', (req, res) => {
  clearSessionCookie(req, res);
  res.json({ ok: true, authenticated: false });
});

// Public media listing
app.get('/api/media', (_req, res) => {
  const rows = listMediaRecords();
  const items = rows.map(formatMediaRow);
  const photos = items.filter((item) => item.type === 'photo');
  const videos = items.filter((item) => item.type === 'video');

  res.json({
    photos,
    videos,
    counts: {
      photos: photos.length,
      videos: videos.length,
      total: items.length,
    },
  });
});

// Protected upload endpoint
app.post(
  '/api/upload',
  requireUploadAuth,
  upload.fields([
    { name: 'files', maxCount: 20 },
    { name: 'file', maxCount: 1 },
  ]),
  async (req, res) => {
    const files = [
      ...((req.files && req.files.files) || []),
      ...((req.files && req.files.file) || []),
    ];

    if (files.length === 0) {
      return res.status(400).json({
        ok: false,
        error: 'Please select at least one image or video file to upload.',
      });
    }

    const sharedCaption =
      typeof req.body?.caption === 'string' ? req.body.caption.trim().slice(0, 300) : '';

    let perFileCaptions = null;
    if (typeof req.body?.captions === 'string') {
      try {
        const parsed = JSON.parse(req.body.captions);
        if (Array.isArray(parsed)) perFileCaptions = parsed;
      } catch {
        perFileCaptions = null;
      }
    }

    const createdItems = [];
    const storedObjects = [];
    try {
      for (let i = 0; i < files.length; i += 1) {
        const file = files[i];
        const classified = classifyMedia(file.originalname, file.mimetype);
        if (!classified) {
          throw Object.assign(new Error(`Unsupported file "${file.originalname}".`), {
            statusCode: 400,
          });
        }

        const stored = await storageProvider.saveFile({
          tempPath: file.path,
          filename: file.filename,
          type: classified.type,
        });
        storedObjects.push({
          storageKey: stored.storageKey,
          filename: file.filename,
          type: classified.type,
        });

        const rawCaption =
          perFileCaptions && typeof perFileCaptions[i] === 'string'
            ? perFileCaptions[i].trim().slice(0, 300)
            : sharedCaption;

        const record = {
          id: crypto.randomUUID(),
          type: classified.type,
          filename: file.filename,
          original_name: path.basename(file.originalname || file.filename),
          mime_type: file.mimetype || (classified.type === 'photo' ? 'image/jpeg' : 'video/mp4'),
          size: file.size,
          caption: rawCaption,
          storage_provider: stored.provider,
          storage_key: stored.storageKey,
          created_at: new Date().toISOString(),
        };

        insertMediaRecord(record);
        createdItems.push(formatMediaRow(record));
      }
    } catch (err) {
      for (const file of files) {
        if (file.path && fs.existsSync(file.path)) {
          fs.unlinkSync(file.path);
        }
      }
      for (const storedObj of storedObjects) {
        await storageProvider.deleteFile(storedObj).catch(() => {});
      }
      return res.status(err.statusCode || 500).json({
        ok: false,
        error: err.message || 'Failed to save uploaded media.',
      });
    }

    return res.status(201).json({
      ok: true,
      items: createdItems,
    });
  }
);

// Protected delete endpoint
app.delete('/api/media/:id', requireUploadAuth, async (req, res) => {
  const row = getMediaRecordById(req.params.id);
  if (!row) {
    return res.status(404).json({ ok: false, error: 'Media item not found.' });
  }

  deleteMediaRecordById(row.id);

  await storageProvider.deleteFile({
    storageKey: row.storage_key,
    filename: row.filename,
    type: row.type,
  });

  return res.json({ ok: true, id: row.id });
});

// Centralized error handler
app.use((err, req, res, _next) => {
  if (err instanceof multer.MulterError) {
    const message =
      err.code === 'LIMIT_FILE_SIZE'
        ? 'File exceeds the 250 MB upload limit.'
        : err.code === 'LIMIT_FILE_COUNT'
          ? 'You can upload up to 20 files at once.'
          : err.message;
    return res.status(400).json({ ok: false, error: message });
  }

  if (req.path.startsWith('/api/')) {
    return res.status(err.statusCode || 500).json({
      ok: false,
      error: err.message || 'Internal server error.',
    });
  }

  if (err.status === 404 || err.statusCode === 404) {
    return res.status(404).send('Not found');
  }

  return res.status(err.statusCode || 500).send(err.message || 'Server error');
});

app.listen(PORT, () => {
  console.log(`Gallery server running at http://localhost:${PORT}`);
});
