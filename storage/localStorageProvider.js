const fs = require('fs');
const path = require('path');

/**
 * Local filesystem storage provider.
 * Stores media under /uploads/photos and /uploads/videos.
 * Implements the same interface ({ init, saveFile, deleteFile, getPublicUrl })
 * as future cloud providers (e.g., Supabase Storage, Cloudinary).
 */
class LocalStorageProvider {
  constructor(uploadsRoot) {
    this.name = 'local';
    this.uploadsRoot = path.resolve(uploadsRoot);
    this.photosDir = path.join(this.uploadsRoot, 'photos');
    this.videosDir = path.join(this.uploadsRoot, 'videos');
  }

  init() {
    fs.mkdirSync(this.photosDir, { recursive: true });
    fs.mkdirSync(this.videosDir, { recursive: true });
  }

  _folderForType(type) {
    return type === 'video' ? 'videos' : 'photos';
  }

  async saveFile({ tempPath, filename, type }) {
    this.init();
    const folder = this._folderForType(type);
    const targetDir = folder === 'videos' ? this.videosDir : this.photosDir;
    const destPath = path.join(targetDir, filename);

    try {
      fs.renameSync(tempPath, destPath);
    } catch (err) {
      if (err.code === 'EXDEV') {
        fs.copyFileSync(tempPath, destPath);
        fs.unlinkSync(tempPath);
      } else {
        throw err;
      }
    }

    const storageKey = `${folder}/${filename}`;
    return {
      provider: this.name,
      storageKey,
      url: this.getPublicUrl({ storageKey, filename, type }),
    };
  }

  getPublicUrl({ storageKey, filename, type }) {
    if (storageKey) {
      const segments = storageKey.split('/').map((seg) => encodeURIComponent(seg));
      return `/uploads/${segments.join('/')}`;
    }
    const folder = this._folderForType(type);
    return `/uploads/${folder}/${encodeURIComponent(filename)}`;
  }

  async deleteFile({ storageKey, filename, type }) {
    const candidates = [];
    if (storageKey) {
      candidates.push(path.resolve(this.uploadsRoot, storageKey));
    }
    if (filename) {
      candidates.push(path.resolve(this.uploadsRoot, this._folderForType(type), filename));
      candidates.push(path.resolve(this.uploadsRoot, filename));
    }

    for (const candidate of candidates) {
      if (
        candidate.startsWith(this.uploadsRoot + path.sep) &&
        fs.existsSync(candidate) &&
        fs.statSync(candidate).isFile()
      ) {
        fs.unlinkSync(candidate);
        return true;
      }
    }
    return false;
  }
}

module.exports = { LocalStorageProvider };
