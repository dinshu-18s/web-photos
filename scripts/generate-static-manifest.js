const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const MEDIA_DIR = path.join(PUBLIC_DIR, 'media');
const PHOTOS_DIR = path.join(MEDIA_DIR, 'photos');
const VIDEOS_DIR = path.join(MEDIA_DIR, 'videos');
const CAPTIONS_PATH = path.join(MEDIA_DIR, 'captions.json');
const OUTPUT_PATH = path.join(PUBLIC_DIR, 'media.json');

const PHOTO_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);
const VIDEO_EXTS = new Set(['.mp4', '.webm', '.mov']);

function loadCaptions() {
  if (!fs.existsSync(CAPTIONS_PATH)) return {};
  try {
    const raw = JSON.parse(fs.readFileSync(CAPTIONS_PATH, 'utf8'));
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

function getCreatedAt(filePath) {
  try {
    const rel = path.relative(ROOT_DIR, filePath).split(path.sep).join('/');
    const iso = execFileSync('git', ['log', '-1', '--format=%cI', '--', rel], {
      cwd: ROOT_DIR,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (iso) return iso;
  } catch {
    // Fallback to file mtime when not in a git commit
  }
  return fs.statSync(filePath).mtime.toISOString();
}

function scanDir(dirPath, allowedExts, type, captions) {
  if (!fs.existsSync(dirPath)) return [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  const items = [];

  for (const entry of entries) {
    if (!entry.isFile() || entry.name.startsWith('.')) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (!allowedExts.has(ext)) continue;

    const fullPath = path.join(dirPath, entry.name);
    const stat = fs.statSync(fullPath);
    const folder = type === 'video' ? 'videos' : 'photos';
    const caption =
      typeof captions[`${folder}/${entry.name}`] === 'string'
        ? captions[`${folder}/${entry.name}`]
        : typeof captions[entry.name] === 'string'
          ? captions[entry.name]
          : '';

    items.push({
      id: `${folder}-${entry.name}`,
      type,
      filename: entry.name,
      originalName: entry.name,
      size: stat.size,
      caption,
      createdAt: getCreatedAt(fullPath),
      url: `./media/${folder}/${encodeURIComponent(entry.name)}`,
    });
  }

  items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return items;
}

const captions = loadCaptions();
const photos = scanDir(PHOTOS_DIR, PHOTO_EXTS, 'photo', captions);
const videos = scanDir(VIDEOS_DIR, VIDEO_EXTS, 'video', captions);

const manifest = {
  photos,
  videos,
  counts: {
    photos: photos.length,
    videos: videos.length,
    total: photos.length + videos.length,
  },
};

fs.writeFileSync(OUTPUT_PATH, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
console.log(`Generated public/media.json (${photos.length} photos, ${videos.length} videos)`);
