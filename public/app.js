(() => {
  'use strict';

  const THEME_STORAGE_KEY = 'lumen_theme';
  const API_BASE = String(window.LUMEN_API_BASE || '').replace(/\/+$/, '');
  const FETCH_CREDENTIALS = API_BASE ? 'include' : 'same-origin';
  const PHOTO_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);
  const VIDEO_EXTS = new Set(['.mp4', '.webm', '.mov']);

  function apiUrl(endpoint) {
    return `${API_BASE}${endpoint}`;
  }

  function resolveMediaUrl(url) {
    if (!url) return '';
    if (/^https?:\/\//i.test(url) || url.startsWith('./')) return url;
    return `${API_BASE}${url}`;
  }

  function getInitialTab() {
    if (window.location.hash === '#photos') return 'photos';
    if (window.location.hash === '#videos') return 'videos';
    return 'home';
  }

  const state = {
    activeTab: getInitialTab(),
    photos: [],
    videos: [],
    isUnlocked: false,
    staticHostMode: false,
    lightboxIndex: -1,
    activeVideo: null,
    queuedFiles: [],
    isUploading: false,
  };

  // DOM references
  const brandHomeLink = document.getElementById('brand-home-link');
  const tabHomeBtn = document.getElementById('tab-home');
  const tabPhotosBtn = document.getElementById('tab-photos');
  const tabVideosBtn = document.getElementById('tab-videos');
  const countPhotosEl = document.getElementById('count-photos');
  const countVideosEl = document.getElementById('count-videos');

  const sectionHome = document.getElementById('section-home');
  const sectionPhotos = document.getElementById('section-photos');
  const sectionVideos = document.getElementById('section-videos');

  const homePhotosCover = document.getElementById('home-photos-cover');
  const homeVideosCover = document.getElementById('home-videos-cover');
  const homePhotosCount = document.getElementById('home-photos-count');
  const homeVideosCount = document.getElementById('home-videos-count');

  const photosMeta = document.getElementById('photos-meta');
  const videosMeta = document.getElementById('videos-meta');
  const photosLoading = document.getElementById('photos-loading');
  const photosEmpty = document.getElementById('photos-empty');
  const photosGrid = document.getElementById('photos-grid');
  const videosEmpty = document.getElementById('videos-empty');
  const videosGrid = document.getElementById('videos-grid');

  const themeToggleBtn = document.getElementById('theme-toggle-btn');
  const openUploadBtn = document.getElementById('open-upload-btn');
  const sessionBadge = document.getElementById('session-badge');

  // Lightbox
  const lightboxModal = document.getElementById('lightbox-modal');
  const lightboxStage = document.getElementById('lightbox-stage');
  const lightboxImg = document.getElementById('lightbox-img');
  const lightboxCounter = document.getElementById('lightbox-counter');
  const lightboxCaption = document.getElementById('lightbox-caption');
  const lightboxDate = document.getElementById('lightbox-date');
  const lightboxPrevBtn = document.getElementById('lightbox-prev-btn');
  const lightboxNextBtn = document.getElementById('lightbox-next-btn');
  const lightboxCloseBtn = document.getElementById('lightbox-close-btn');
  const lightboxDownloadBtn = document.getElementById('lightbox-download-btn');
  const lightboxDeleteBtn = document.getElementById('lightbox-delete-btn');

  // Video Modal
  const videoModal = document.getElementById('video-modal');
  const videoModalTitle = document.getElementById('video-modal-title');
  const videoModalDate = document.getElementById('video-modal-date');
  const modalVideoPlayer = document.getElementById('modal-video-player');
  const videoCloseBtn = document.getElementById('video-close-btn');
  const videoDeleteBtn = document.getElementById('video-delete-btn');

  // Upload Modal
  const uploadModal = document.getElementById('upload-modal');
  const uploadModalTitle = document.getElementById('upload-modal-title');
  const uploadModalSubtitle = document.getElementById('upload-modal-subtitle');
  const uploadCloseBtn = document.getElementById('upload-close-btn');
  const lockSessionBtn = document.getElementById('lock-session-btn');

  const authForm = document.getElementById('auth-form');
  const passwordInput = document.getElementById('upload-password-input');
  const togglePasswordBtn = document.getElementById('toggle-password-btn');
  const authError = document.getElementById('auth-error');
  const unlockBtn = document.getElementById('unlock-btn');

  const uploadForm = document.getElementById('upload-form');
  const dropzone = document.getElementById('dropzone');
  const fileInput = document.getElementById('file-input');
  const selectedFilesWrap = document.getElementById('selected-files-wrap');
  const selectedFilesCount = document.getElementById('selected-files-count');
  const selectedFilesList = document.getElementById('selected-files-list');
  const clearFilesBtn = document.getElementById('clear-files-btn');
  const captionInput = document.getElementById('caption-input');
  const uploadError = document.getElementById('upload-error');
  const uploadProgressWrap = document.getElementById('upload-progress-wrap');
  const uploadProgressStatus = document.getElementById('upload-progress-status');
  const uploadProgressPct = document.getElementById('upload-progress-pct');
  const uploadProgressBar = document.getElementById('upload-progress-bar');
  const submitUploadBtn = document.getElementById('submit-upload-btn');

  const toastEl = document.getElementById('toast');
  let toastTimer = null;

  // Utilities
  function showToast(message) {
    toastEl.textContent = message;
    toastEl.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.classList.add('hidden');
    }, 3600);
  }

  function formatDate(isoString) {
    if (!isoString) return '';
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return '';
    return new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(date);
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    const val = bytes / Math.pow(1024, idx);
    return `${val >= 10 || idx === 0 ? Math.round(val) : val.toFixed(1)} ${units[idx]}`;
  }

  function formatDuration(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return '';
    const total = Math.floor(seconds);
    const hrs = Math.floor(total / 3600);
    const mins = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    if (hrs > 0) {
      return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
    return `${mins}:${String(secs).padStart(2, '0')}`;
  }

  function stripExtension(filename) {
    return String(filename || 'Untitled').replace(/\.[^/.]+$/, '');
  }

  function getFileExtension(name) {
    const match = /\.[^/.]+$/.exec(String(name || '').toLowerCase());
    return match ? match[0] : '';
  }

  function classifyClientFile(file) {
    const ext = getFileExtension(file.name);
    const mime = String(file.type || '').toLowerCase();
    if (PHOTO_EXTS.has(ext) || mime.startsWith('image/')) {
      if (mime && !['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'].includes(mime)) {
        return null;
      }
      return PHOTO_EXTS.has(ext) || mime.startsWith('image/') ? 'photo' : null;
    }
    if (VIDEO_EXTS.has(ext) || mime.startsWith('video/')) {
      if (mime && !['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v'].includes(mime)) {
        return null;
      }
      return VIDEO_EXTS.has(ext) || mime.startsWith('video/') ? 'video' : null;
    }
    return null;
  }

  function syncBodyModalState() {
    const anyOpen =
      !lightboxModal.classList.contains('hidden') ||
      !videoModal.classList.contains('hidden') ||
      !uploadModal.classList.contains('hidden');
    document.body.classList.toggle('modal-open', anyOpen);
  }

  // Theme Toggle
  function applyTheme(theme) {
    const next = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Ignore storage failures
    }
    themeToggleBtn.setAttribute(
      'aria-label',
      next === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'
    );
    themeToggleBtn.setAttribute(
      'title',
      next === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'
    );
  }

  // Auth / Session (HTTP-only cookie managed by server)
  function setUnlocked(unlocked) {
    state.isUnlocked = Boolean(unlocked);
    sessionBadge.classList.toggle('hidden', !state.isUnlocked);
    lightboxDeleteBtn.classList.toggle('hidden', !state.isUnlocked);
    videoDeleteBtn.classList.toggle('hidden', !state.isUnlocked);
    lockSessionBtn.classList.toggle('hidden', !state.isUnlocked);

    if (state.isUnlocked) {
      authForm.classList.add('hidden');
      uploadForm.classList.remove('hidden');
      uploadModalTitle.textContent = 'Upload Media';
      uploadModalSubtitle.textContent =
        'Photos and videos are automatically sorted into their sections.';
    } else {
      uploadForm.classList.add('hidden');
      authForm.classList.remove('hidden');
      uploadModalTitle.textContent = 'Unlock Uploader';
      uploadModalSubtitle.textContent =
        'Enter the upload password to unlock uploads for this browser session.';
    }
  }

  async function syncServerSession() {
    try {
      const res = await fetch(apiUrl('/api/auth/session'), { credentials: FETCH_CREDENTIALS });
      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('application/json')) {
        if (res.status === 404 || !contentType.includes('application/json')) {
          state.staticHostMode = true;
        }
        setUnlocked(false);
        return;
      }
      state.staticHostMode = false;
      const data = await res.json();
      setUnlocked(Boolean(data.authenticated));
    } catch {
      setUnlocked(false);
    }
  }

  // Tab Navigation
  function switchTab(tabName) {
    if (tabName === 'photos' || tabName === 'videos') {
      state.activeTab = tabName;
    } else {
      state.activeTab = 'home';
    }

    const isHome = state.activeTab === 'home';
    const isPhotos = state.activeTab === 'photos';
    const isVideos = state.activeTab === 'videos';

    tabHomeBtn.classList.toggle('active', isHome);
    tabHomeBtn.setAttribute('aria-selected', String(isHome));
    tabPhotosBtn.classList.toggle('active', isPhotos);
    tabPhotosBtn.setAttribute('aria-selected', String(isPhotos));
    tabVideosBtn.classList.toggle('active', isVideos);
    tabVideosBtn.setAttribute('aria-selected', String(isVideos));

    sectionHome.classList.toggle('hidden', !isHome);
    sectionPhotos.classList.toggle('hidden', !isPhotos);
    sectionVideos.classList.toggle('hidden', !isVideos);

    if (window.location.hash !== `#${state.activeTab}`) {
      history.replaceState(null, '', `#${state.activeTab}`);
    }
  }

  // Home Cards Rendering
  function renderHomeCards() {
    const photoCount = state.photos.length;
    const videoCount = state.videos.length;

    homePhotosCount.textContent = `${photoCount} ${photoCount === 1 ? 'item' : 'items'}`;
    homeVideosCount.textContent = `${videoCount} ${videoCount === 1 ? 'item' : 'items'}`;

    const existingPhotoCover = homePhotosCover.querySelector('img');
    if (existingPhotoCover) existingPhotoCover.remove();
    const photoPlaceholder = homePhotosCover.querySelector('.home-card-placeholder');

    if (state.photos[0]) {
      const img = document.createElement('img');
      img.src = state.photos[0].url;
      img.alt = state.photos[0].caption || 'Latest photo';
      homePhotosCover.prepend(img);
      photoPlaceholder.classList.add('hidden');
    } else {
      photoPlaceholder.classList.remove('hidden');
    }

    const existingVideoCover = homeVideosCover.querySelector('video');
    if (existingVideoCover) existingVideoCover.remove();
    const videoPlaceholder = homeVideosCover.querySelector('.home-card-placeholder');

    if (state.videos[0]) {
      const vid = document.createElement('video');
      vid.src = `${state.videos[0].url}#t=0.1`;
      vid.preload = 'metadata';
      vid.muted = true;
      vid.playsInline = true;
      vid.setAttribute('aria-hidden', 'true');
      homeVideosCover.prepend(vid);
      videoPlaceholder.classList.add('hidden');
    } else {
      videoPlaceholder.classList.remove('hidden');
    }
  }

  // Gallery Rendering
  function renderPhotos() {
    photosLoading.classList.add('hidden');
    countPhotosEl.textContent = String(state.photos.length);

    if (state.photos.length === 0) {
      photosGrid.classList.add('hidden');
      photosGrid.innerHTML = '';
      photosEmpty.classList.remove('hidden');
      photosMeta.textContent = 'Curated still photography';
      return;
    }

    photosEmpty.classList.add('hidden');
    photosGrid.classList.remove('hidden');
    photosMeta.textContent = `${state.photos.length} ${state.photos.length === 1 ? 'photo' : 'photos'}`;

    const fragment = document.createDocumentFragment();
    state.photos.forEach((photo, index) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'photo-card';
      card.setAttribute(
        'aria-label',
        photo.caption ? `View photo: ${photo.caption}` : `View photo ${index + 1}`
      );
      card.addEventListener('click', () => openLightbox(index));

      const img = document.createElement('img');
      img.src = photo.url;
      img.alt = photo.caption || stripExtension(photo.originalName);
      img.loading = 'lazy';
      img.decoding = 'async';
      card.appendChild(img);

      const overlay = document.createElement('div');
      overlay.className = 'photo-overlay';

      if (photo.caption) {
        const captionEl = document.createElement('span');
        captionEl.className = 'photo-overlay-caption';
        captionEl.textContent = photo.caption;
        overlay.appendChild(captionEl);
      }

      const dateEl = document.createElement('span');
      dateEl.className = 'photo-overlay-date';
      dateEl.textContent = formatDate(photo.createdAt);
      overlay.appendChild(dateEl);

      card.appendChild(overlay);
      fragment.appendChild(card);
    });

    photosGrid.innerHTML = '';
    photosGrid.appendChild(fragment);
  }

  function renderVideos() {
    countVideosEl.textContent = String(state.videos.length);

    if (state.videos.length === 0) {
      videosGrid.classList.add('hidden');
      videosGrid.innerHTML = '';
      videosEmpty.classList.remove('hidden');
      videosMeta.textContent = 'Motion clips and reels';
      return;
    }

    videosEmpty.classList.add('hidden');
    videosGrid.classList.remove('hidden');
    videosMeta.textContent = `${state.videos.length} ${state.videos.length === 1 ? 'video' : 'videos'}`;

    const fragment = document.createDocumentFragment();
    state.videos.forEach((video) => {
      const titleText = video.caption || stripExtension(video.originalName);
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'video-card';
      card.setAttribute('aria-label', `Play video: ${titleText}`);
      card.addEventListener('click', () => openVideoModal(video));

      const thumbWrap = document.createElement('div');
      thumbWrap.className = 'video-thumb-wrap';

      const previewVideo = document.createElement('video');
      previewVideo.src = `${video.url}#t=0.1`;
      previewVideo.preload = 'metadata';
      previewVideo.muted = true;
      previewVideo.playsInline = true;
      previewVideo.setAttribute('aria-hidden', 'true');

      const durationPill = document.createElement('span');
      durationPill.className = 'video-duration-pill hidden';

      previewVideo.addEventListener('loadedmetadata', () => {
        if (Number.isFinite(previewVideo.duration) && previewVideo.duration > 0) {
          durationPill.textContent = formatDuration(previewVideo.duration);
          durationPill.classList.remove('hidden');
        }
      });

      const playBadge = document.createElement('span');
      playBadge.className = 'video-play-badge';
      playBadge.setAttribute('aria-hidden', 'true');
      playBadge.innerHTML =
        '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5-11-6.5z"/></svg>';

      thumbWrap.appendChild(previewVideo);
      thumbWrap.appendChild(playBadge);
      thumbWrap.appendChild(durationPill);

      const body = document.createElement('div');
      body.className = 'video-card-body';

      const titleEl = document.createElement('h3');
      titleEl.className = 'video-card-title';
      titleEl.textContent = titleText;

      const metaEl = document.createElement('div');
      metaEl.className = 'video-card-meta';
      metaEl.textContent = `${formatDate(video.createdAt)} • ${formatBytes(video.size)}`;

      body.appendChild(titleEl);
      body.appendChild(metaEl);

      card.appendChild(thumbWrap);
      card.appendChild(body);
      fragment.appendChild(card);
    });

    videosGrid.innerHTML = '';
    videosGrid.appendChild(fragment);
  }

  async function loadStaticManifest() {
    try {
      const staticRes = await fetch('./media.json', { cache: 'no-store' });
      const staticType = staticRes.headers.get('content-type') || '';
      if (staticRes.ok && staticType.includes('application/json')) {
        const manifest = await staticRes.json();
        state.photos = Array.isArray(manifest.photos)
          ? manifest.photos.map((item) => ({ ...item, url: resolveMediaUrl(item.url) }))
          : [];
        state.videos = Array.isArray(manifest.videos)
          ? manifest.videos.map((item) => ({ ...item, url: resolveMediaUrl(item.url) }))
          : [];
      } else {
        state.photos = [];
        state.videos = [];
      }
    } catch {
      state.photos = [];
      state.videos = [];
    }
    renderHomeCards();
    renderPhotos();
    renderVideos();
  }

  async function loadMedia() {
    try {
      const res = await fetch(apiUrl('/api/media'));
      const contentType = res.headers.get('content-type') || '';
      if (res.status === 404 || !contentType.includes('application/json')) {
        state.staticHostMode = true;
        await loadStaticManifest();
        return;
      }
      if (!res.ok) throw new Error('Failed to load gallery media.');
      state.staticHostMode = false;
      const data = await res.json();
      state.photos = Array.isArray(data.photos)
        ? data.photos.map((item) => ({ ...item, url: resolveMediaUrl(item.url) }))
        : [];
      state.videos = Array.isArray(data.videos)
        ? data.videos.map((item) => ({ ...item, url: resolveMediaUrl(item.url) }))
        : [];
      renderHomeCards();
      renderPhotos();
      renderVideos();
    } catch (err) {
      photosLoading.classList.add('hidden');
      if (state.staticHostMode || !API_BASE) {
        state.staticHostMode = true;
        await loadStaticManifest();
        return;
      }
      renderHomeCards();
      renderPhotos();
      renderVideos();
      showToast(err.message || 'Could not load media.');
    }
  }

  // Lightbox Controls
  function renderLightboxItem() {
    const photo = state.photos[state.lightboxIndex];
    if (!photo) {
      closeLightbox();
      return;
    }

    lightboxImg.src = photo.url;
    lightboxImg.alt = photo.caption || stripExtension(photo.originalName);
    lightboxCounter.textContent = `${state.lightboxIndex + 1} / ${state.photos.length}`;
    lightboxCaption.textContent = photo.caption || stripExtension(photo.originalName);
    lightboxDate.textContent = formatDate(photo.createdAt);
    lightboxDownloadBtn.href = photo.url;
    lightboxDownloadBtn.setAttribute('download', photo.originalName || photo.filename || 'photo');

    const disableNav = state.photos.length <= 1;
    lightboxPrevBtn.disabled = disableNav;
    lightboxNextBtn.disabled = disableNav;
  }

  function openLightbox(index) {
    if (index < 0 || index >= state.photos.length) return;
    state.lightboxIndex = index;
    renderLightboxItem();
    lightboxModal.classList.remove('hidden');
    syncBodyModalState();
    lightboxCloseBtn.focus();
  }

  function closeLightbox() {
    if (lightboxModal.classList.contains('hidden')) return;
    lightboxModal.classList.add('hidden');
    lightboxImg.src = '';
    state.lightboxIndex = -1;
    syncBodyModalState();
  }

  function stepLightbox(delta) {
    if (state.photos.length <= 1 || state.lightboxIndex < 0) return;
    state.lightboxIndex = (state.lightboxIndex + delta + state.photos.length) % state.photos.length;
    renderLightboxItem();
  }

  // Touch swipe inside Lightbox
  let touchStartX = 0;
  let touchStartY = 0;
  lightboxStage.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length !== 1) return;
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
    },
    { passive: true }
  );

  lightboxStage.addEventListener(
    'touchend',
    (e) => {
      if (e.changedTouches.length !== 1) return;
      const dx = e.changedTouches[0].clientX - touchStartX;
      const dy = e.changedTouches[0].clientY - touchStartY;
      if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
        stepLightbox(dx < 0 ? 1 : -1);
      }
    },
    { passive: true }
  );

  // Video Modal Controls
  function openVideoModal(video) {
    state.activeVideo = video;
    videoModalTitle.textContent = video.caption || stripExtension(video.originalName);
    videoModalDate.textContent = `${formatDate(video.createdAt)} • ${formatBytes(video.size)}`;
    modalVideoPlayer.src = video.url;
    modalVideoPlayer.load();
    videoModal.classList.remove('hidden');
    syncBodyModalState();
    modalVideoPlayer.play().catch(() => {
      // Autoplay may be blocked by browser policy; native controls remain ready.
    });
  }

  function closeVideoModal() {
    if (videoModal.classList.contains('hidden')) return;
    modalVideoPlayer.pause();
    modalVideoPlayer.removeAttribute('src');
    modalVideoPlayer.load();
    videoModal.classList.add('hidden');
    state.activeVideo = null;
    syncBodyModalState();
  }

  // Delete Media (only when upload session is unlocked)
  async function deleteMediaItem(id) {
    if (!state.isUnlocked) return;
    const confirmed = window.confirm('Permanently delete this item from the gallery?');
    if (!confirmed) return;

    try {
      const res = await fetch(apiUrl(`/api/media/${encodeURIComponent(id)}`), {
        method: 'DELETE',
        credentials: FETCH_CREDENTIALS,
      });
      const data = await res.json();
      if (res.status === 401) {
        setUnlocked(false);
        showToast('Upload session expired. Please unlock again.');
        return;
      }
      if (!res.ok) {
        throw new Error(data.error || 'Could not delete item.');
      }

      const wasLightbox = !lightboxModal.classList.contains('hidden');
      const prevIndex = state.lightboxIndex;
      const wasVideo = !videoModal.classList.contains('hidden');

      await loadMedia();

      if (wasLightbox) {
        if (state.photos.length === 0) {
          closeLightbox();
        } else {
          state.lightboxIndex = Math.min(prevIndex, state.photos.length - 1);
          renderLightboxItem();
        }
      }
      if (wasVideo) {
        closeVideoModal();
      }
      showToast('Media deleted.');
    } catch (err) {
      showToast(err.message || 'Delete failed.');
    }
  }

  // Upload Modal Controls
  async function openUploadModal() {
    authError.classList.add('hidden');
    authError.textContent = '';
    uploadError.classList.add('hidden');
    uploadError.textContent = '';
    await syncServerSession();
    if (state.staticHostMode && !state.isUnlocked) {
      authError.textContent =
        'GitHub Pages hosts static files only. To add photos or videos using only GitHub, upload them into public/media/photos or public/media/videos in your repository.';
      authError.classList.remove('hidden');
    }
    uploadModal.classList.remove('hidden');
    syncBodyModalState();
    if (!state.isUnlocked) {
      passwordInput.focus();
    }
  }

  function closeUploadModal() {
    if (state.isUploading) return;
    uploadModal.classList.add('hidden');
    syncBodyModalState();
  }

  function clearQueuedFiles() {
    state.queuedFiles.forEach((entry) => URL.revokeObjectURL(entry.previewUrl));
    state.queuedFiles = [];
    fileInput.value = '';
    renderQueuedFiles();
  }

  function renderQueuedFiles() {
    const count = state.queuedFiles.length;
    submitUploadBtn.disabled = count === 0 || state.isUploading;

    if (count === 0) {
      selectedFilesWrap.classList.add('hidden');
      selectedFilesList.innerHTML = '';
      return;
    }

    selectedFilesWrap.classList.remove('hidden');
    selectedFilesCount.textContent = `${count} ${count === 1 ? 'file' : 'files'} selected`;

    const fragment = document.createDocumentFragment();
    state.queuedFiles.forEach((entry, idx) => {
      const li = document.createElement('li');
      li.className = 'selected-file-item';

      if (entry.kind === 'photo') {
        const img = document.createElement('img');
        img.className = 'selected-file-thumb';
        img.src = entry.previewUrl;
        img.alt = entry.file.name;
        li.appendChild(img);
      } else {
        const vid = document.createElement('video');
        vid.className = 'selected-file-thumb';
        vid.src = entry.previewUrl;
        vid.muted = true;
        vid.playsInline = true;
        li.appendChild(vid);
      }

      const info = document.createElement('div');
      info.className = 'selected-file-info';

      const nameEl = document.createElement('div');
      nameEl.className = 'selected-file-name';
      nameEl.textContent = entry.file.name;

      const metaEl = document.createElement('div');
      metaEl.className = 'selected-file-meta';
      metaEl.textContent = `${entry.kind === 'photo' ? 'Photo' : 'Video'} • ${formatBytes(entry.file.size)}`;

      info.appendChild(nameEl);
      info.appendChild(metaEl);

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'remove-file-btn';
      removeBtn.setAttribute('aria-label', `Remove ${entry.file.name}`);
      removeBtn.textContent = '×';
      removeBtn.disabled = state.isUploading;
      removeBtn.addEventListener('click', () => {
        URL.revokeObjectURL(entry.previewUrl);
        state.queuedFiles.splice(idx, 1);
        renderQueuedFiles();
      });

      li.appendChild(info);
      li.appendChild(removeBtn);
      fragment.appendChild(li);
    });

    selectedFilesList.innerHTML = '';
    selectedFilesList.appendChild(fragment);
  }

  function addFilesToQueue(fileList) {
    uploadError.classList.add('hidden');
    uploadError.textContent = '';

    const rejected = [];
    for (const file of Array.from(fileList)) {
      if (state.queuedFiles.length >= 20) {
        rejected.push(`${file.name} (max 20 files per batch)`);
        continue;
      }
      const kind = classifyClientFile(file);
      if (!kind) {
        rejected.push(file.name);
        continue;
      }
      state.queuedFiles.push({
        file,
        kind,
        previewUrl: URL.createObjectURL(file),
      });
    }

    if (rejected.length > 0) {
      uploadError.textContent = `Skipped unsupported file(s): ${rejected.join(', ')}. Allowed: JPG, PNG, WEBP, GIF, MP4, WEBM, MOV.`;
      uploadError.classList.remove('hidden');
    }

    fileInput.value = '';
    renderQueuedFiles();
  }

  // Event Listeners
  brandHomeLink.addEventListener('click', (e) => {
    e.preventDefault();
    switchTab('home');
  });

  tabHomeBtn.addEventListener('click', () => switchTab('home'));
  tabPhotosBtn.addEventListener('click', () => switchTab('photos'));
  tabVideosBtn.addEventListener('click', () => switchTab('videos'));

  document.querySelectorAll('[data-navigate-tab]').forEach((card) => {
    card.addEventListener('click', () => {
      switchTab(card.getAttribute('data-navigate-tab'));
    });
  });

  themeToggleBtn.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme') || 'dark';
    applyTheme(current === 'dark' ? 'light' : 'dark');
  });

  openUploadBtn.addEventListener('click', openUploadModal);
  document.querySelectorAll('[data-open-upload]').forEach((btn) => {
    btn.addEventListener('click', openUploadModal);
  });

  uploadCloseBtn.addEventListener('click', closeUploadModal);
  uploadModal.addEventListener('click', (e) => {
    if (e.target === uploadModal) closeUploadModal();
  });

  lockSessionBtn.addEventListener('click', async () => {
    try {
      await fetch(apiUrl('/api/auth/logout'), { method: 'POST', credentials: FETCH_CREDENTIALS });
    } catch {
      // Ignore network errors on logout
    }
    clearQueuedFiles();
    setUnlocked(false);
    passwordInput.value = '';
    passwordInput.focus();
    showToast('Upload session locked.');
  });

  togglePasswordBtn.addEventListener('click', () => {
    const isPassword = passwordInput.type === 'password';
    passwordInput.type = isPassword ? 'text' : 'password';
    togglePasswordBtn.textContent = isPassword ? 'Hide' : 'Show';
    togglePasswordBtn.setAttribute('aria-label', isPassword ? 'Hide password' : 'Show password');
  });

  authForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    authError.classList.add('hidden');
    authError.textContent = '';

    const password = passwordInput.value;
    if (!password) {
      authError.textContent = 'Please enter the upload password.';
      authError.classList.remove('hidden');
      return;
    }

    unlockBtn.disabled = true;
    unlockBtn.textContent = 'Verifying...';

    try {
      const res = await fetch(apiUrl('/api/auth/verify'), {
        method: 'POST',
        credentials: FETCH_CREDENTIALS,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const contentType = res.headers.get('content-type') || '';
      if (res.status === 404 || !contentType.includes('application/json')) {
        state.staticHostMode = true;
        authError.textContent =
          'Uploads require the Node.js backend server. Run "npm start" locally or deploy server.js and set LUMEN_API_BASE in public/config.js.';
        authError.classList.remove('hidden');
        return;
      }
      const data = await res.json();

      if (!res.ok || !data.ok) {
        authError.textContent = data.error || 'Incorrect upload password. Please try again.';
        authError.classList.remove('hidden');
        passwordInput.focus();
        passwordInput.select();
        return;
      }

      passwordInput.value = '';
      setUnlocked(true);
      showToast('Uploader unlocked for this session.');
    } catch {
      authError.textContent = 'Network error verifying password. Please try again.';
      authError.classList.remove('hidden');
    } finally {
      unlockBtn.disabled = false;
      unlockBtn.textContent = 'Unlock Uploader';
    }
  });

  // Dropzone events
  dropzone.addEventListener('click', () => {
    if (!state.isUploading) fileInput.click();
  });

  dropzone.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && !state.isUploading) {
      e.preventDefault();
      fileInput.click();
    }
  });

  fileInput.addEventListener('change', () => {
    if (fileInput.files && fileInput.files.length > 0) {
      addFilesToQueue(fileInput.files);
    }
  });

  ['dragenter', 'dragover'].forEach((eventName) => {
    dropzone.addEventListener(eventName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!state.isUploading) dropzone.classList.add('drag-over');
    });
  });

  ['dragleave', 'drop'].forEach((eventName) => {
    dropzone.addEventListener(eventName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropzone.classList.remove('drag-over');
    });
  });

  dropzone.addEventListener('drop', (e) => {
    if (state.isUploading) return;
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      addFilesToQueue(e.dataTransfer.files);
    }
  });

  window.addEventListener('dragover', (e) => {
    if (!uploadModal.classList.contains('hidden')) e.preventDefault();
  });
  window.addEventListener('drop', (e) => {
    if (!uploadModal.classList.contains('hidden')) e.preventDefault();
  });

  clearFilesBtn.addEventListener('click', () => {
    if (!state.isUploading) clearQueuedFiles();
  });

  uploadForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (state.isUploading || state.queuedFiles.length === 0) return;

    uploadError.classList.add('hidden');
    uploadError.textContent = '';

    const formData = new FormData();
    state.queuedFiles.forEach((entry) => {
      formData.append('files', entry.file);
    });
    const caption = captionInput.value.trim();
    if (caption) {
      formData.append('caption', caption);
    }

    state.isUploading = true;
    submitUploadBtn.disabled = true;
    submitUploadBtn.textContent = 'Uploading...';
    uploadProgressWrap.classList.remove('hidden');
    uploadProgressBar.style.width = '0%';
    uploadProgressPct.textContent = '0%';
    uploadProgressStatus.textContent = 'Uploading media...';
    renderQueuedFiles();

    const xhr = new XMLHttpRequest();
    xhr.open('POST', apiUrl('/api/upload'), true);
    xhr.withCredentials = true;

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable) {
        const pct = Math.min(100, Math.round((evt.loaded / evt.total) * 100));
        uploadProgressBar.style.width = `${pct}%`;
        uploadProgressPct.textContent = `${pct}%`;
        if (pct === 100) {
          uploadProgressStatus.textContent = 'Processing upload...';
        }
      }
    };

    xhr.onload = async () => {
      state.isUploading = false;
      submitUploadBtn.textContent = 'Upload Media';
      uploadProgressWrap.classList.add('hidden');

      let data = {};
      try {
        data = JSON.parse(xhr.responseText || '{}');
      } catch {
        data = {};
      }

      if (xhr.status === 401) {
        setUnlocked(false);
        authError.textContent = data.error || 'Upload session expired. Please enter the password.';
        authError.classList.remove('hidden');
        renderQueuedFiles();
        return;
      }

      if (xhr.status < 200 || xhr.status >= 300 || !data.ok) {
        uploadError.textContent = data.error || 'Upload failed. Please try again.';
        uploadError.classList.remove('hidden');
        renderQueuedFiles();
        return;
      }

      const items = Array.isArray(data.items) ? data.items : [];
      const uploadedPhotos = items.filter((item) => item.type === 'photo').length;
      const uploadedVideos = items.filter((item) => item.type === 'video').length;

      captionInput.value = '';
      clearQueuedFiles();
      closeUploadModal();
      await loadMedia();

      if (uploadedVideos > 0 && uploadedPhotos === 0) {
        switchTab('videos');
      } else if (uploadedPhotos > 0 && uploadedVideos === 0) {
        switchTab('photos');
      } else if (items[0]) {
        switchTab(items[0].type === 'video' ? 'videos' : 'photos');
      }

      const parts = [];
      if (uploadedPhotos > 0) parts.push(`${uploadedPhotos} ${uploadedPhotos === 1 ? 'photo' : 'photos'}`);
      if (uploadedVideos > 0) parts.push(`${uploadedVideos} ${uploadedVideos === 1 ? 'video' : 'videos'}`);
      showToast(`Uploaded ${parts.join(' and ')}.`);
    };

    xhr.onerror = () => {
      state.isUploading = false;
      submitUploadBtn.textContent = 'Upload Media';
      uploadProgressWrap.classList.add('hidden');
      uploadError.textContent = 'Network error during upload. Please try again.';
      uploadError.classList.remove('hidden');
      renderQueuedFiles();
    };

    xhr.send(formData);
  });

  // Lightbox & Video Modal events
  lightboxPrevBtn.addEventListener('click', () => stepLightbox(-1));
  lightboxNextBtn.addEventListener('click', () => stepLightbox(1));
  lightboxCloseBtn.addEventListener('click', closeLightbox);
  lightboxModal.addEventListener('click', (e) => {
    if (e.target === lightboxModal || e.target === lightboxStage) {
      closeLightbox();
    }
  });
  lightboxDeleteBtn.addEventListener('click', () => {
    const photo = state.photos[state.lightboxIndex];
    if (photo) deleteMediaItem(photo.id);
  });

  videoCloseBtn.addEventListener('click', closeVideoModal);
  videoModal.addEventListener('click', (e) => {
    if (e.target === videoModal) closeVideoModal();
  });
  videoDeleteBtn.addEventListener('click', () => {
    if (state.activeVideo) deleteMediaItem(state.activeVideo.id);
  });

  // Global keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (!lightboxModal.classList.contains('hidden')) {
      if (e.key === 'Escape') closeLightbox();
      else if (e.key === 'ArrowLeft') stepLightbox(-1);
      else if (e.key === 'ArrowRight') stepLightbox(1);
      return;
    }

    if (!videoModal.classList.contains('hidden')) {
      if (e.key === 'Escape') closeVideoModal();
      return;
    }

    if (!uploadModal.classList.contains('hidden')) {
      if (e.key === 'Escape') closeUploadModal();
    }
  });

  // Initialize app
  applyTheme(document.documentElement.getAttribute('data-theme') || 'dark');
  switchTab(state.activeTab);
  syncServerSession();
  loadMedia();
})();
