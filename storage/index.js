const path = require('path');
const { LocalStorageProvider } = require('./localStorageProvider');

/**
 * Storage provider factory.
 * Swap or extend this switch to support cloud backends such as
 * Supabase Storage or Cloudinary without changing route handlers.
 */
function createStorageProvider({ uploadsDir }) {
  const providerName = String(process.env.STORAGE_PROVIDER || 'local').toLowerCase();

  switch (providerName) {
    case 'local':
    default: {
      const provider = new LocalStorageProvider(path.resolve(uploadsDir));
      provider.init();
      return provider;
    }
  }
}

module.exports = { createStorageProvider };
