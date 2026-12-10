# Lumen — Photo & Video Gallery

A clean, modern, responsive photo and video gallery website featuring a Home section selector, dedicated **Photos** and **Videos** views, dark/light theme support, public browsing, and password-protected uploads.

## Features

- **Home Screen**: Displays side-by-side **Photos** and **Videos** cards (stacked on mobile) with cover previews and live item counts.
- **Public Viewing**:
  - **Photos**: Responsive masonry layout sorted newest first, plus a full-screen lightbox with next/previous navigation, caption/date display, and a download button.
  - **Videos**: Responsive grid with video frame thumbnails, play icon overlay, duration pill, and an HTML5 modal video player (play, pause, volume, fullscreen, and scrub bar).
  - **Dark / Light Theme**: Instant toggle in the top navigation bar saved to `localStorage`.
- **Password-Protected Uploads**:
  - Validated exclusively on the backend against `UPLOAD_PASSWORD` from `.env` (never hardcoded in frontend JS).
  - Unlocks uploads via an `HttpOnly` session cookie until logout or browser session close.
  - Drag-and-drop and multi-file browse for `JPG`, `PNG`, `WEBP`, `GIF`, `MP4`, `WEBM`, and `MOV`, with optional caption/title and live progress bar.
- **Modular Storage Architecture**:
  - Local files are stored under `/uploads/photos` and `/uploads/videos` with metadata in SQLite (`data/gallery.db`).
  - Storage operations go through `storage/index.js` (`saveFile`, `deleteFile`, `getPublicUrl`), making it straightforward to add a Supabase Storage or Cloudinary adapter alongside `storage/localStorageProvider.js`.

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure environment variables in `.env` (copy from `.env.example` if needed):
   ```env
   PORT=3000
   UPLOAD_PASSWORD=admin123
   STORAGE_PROVIDER=local
   ```
3. Start the server:
   ```bash
   npm start
   ```
4. Open `http://localhost:3000` in your browser.

## Changing `UPLOAD_PASSWORD`

1. Open `.env` in the project root.
2. Update `UPLOAD_PASSWORD=your-new-strong-password`.
3. Restart the server (`npm start`). Any existing upload session cookies signed with the previous password are automatically invalidated.

## Live Deployment (Full-Stack Parity with `localhost:3000`)

- **GitHub Pages (Static UI)**: `.github/workflows/static.yml` publishes `./public` directly to GitHub Pages so `https://dinshu-18s.github.io/web-photos/` serves `index.html` cleanly with relative asset paths (`./styles.css`, `./config.js`, `./app.js`).
- **Node.js Backend (`render.yaml`)**: Because GitHub Pages only hosts static files, deploy this repository to Render (using the included `render.yaml` Blueprint) or Railway/Fly.io to get full-stack parity (password-protected uploads, `/uploads/photos`, `/uploads/videos`, and SQLite persistence).
- **Linking GitHub Pages to the Backend**: Set `window.LUMEN_API_BASE = 'https://your-service.onrender.com'` in `public/config.js` and `ALLOWED_ORIGIN=https://dinshu-18s.github.io` on the backend, or open the Render/Railway URL directly.
