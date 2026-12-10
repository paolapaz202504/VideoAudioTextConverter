/**
 * MediaPress Studio Frontend Application
 * Implemented with Object-Oriented JavaScript.
 * Supports real-time upload progress tracking and FFmpeg SSE task progress.
 */
class MediaPressApp {
  constructor() {
    this.currentMode = 'compress'; // 'compress' | 'convert'
    this.selectedFiles = [];
    this.tasks = new Map();
    this.uploadingJobs = new Map(); // Active upload tracking
    this.eventSource = null;
    this.currentUser = null;
    this.refreshTimer = null;
    this.sseRetryTimer = null;
    this.googleEnabled = false;

    this.cacheDomElements();
    this.bindEvents();
    this.updateIcons();
    this.bootstrapAuth();
  }

  cacheDomElements() {
    this.tabCompress = document.getElementById('tabCompress');
    this.tabVideoToVideo = document.getElementById('tabVideoToVideo');
    this.tabConvert = document.getElementById('tabConvert');
    this.tabAudioToText = document.getElementById('tabAudioToText');
    this.compressSettings = document.getElementById('compressSettings');
    this.videoToVideoSettings = document.getElementById('videoToVideoSettings');
    this.convertSettings = document.getElementById('convertSettings');
    this.audioToTextSettings = document.getElementById('audioToTextSettings');
    this.whisperEngineNotice = document.getElementById('whisperEngineNotice');
    this.submitBtnText = document.getElementById('submitBtnText');
    this.dropzone = document.getElementById('dropzone');
    this.dropzoneHint = document.getElementById('dropzoneHint');
    this.fileInput = document.getElementById('fileInput');
    this.fileListContainer = document.getElementById('fileListContainer');
    this.selectedFilesList = document.getElementById('selectedFilesList');
    this.fileCount = document.getElementById('fileCount');
    this.clearFilesBtn = document.getElementById('clearFilesBtn');
    this.compressionSlider = document.getElementById('compressionSlider');
    this.compressionValue = document.getElementById('compressionValue');
    this.compressTargetFormat = document.getElementById('compressTargetFormat');
    this.videoToVideoTargetFormat = document.getElementById('videoToVideoTargetFormat');
    this.videoToVideoResolution = document.getElementById('videoToVideoResolution');
    this.videoToVideoQuality = document.getElementById('videoToVideoQuality');
    this.convertTargetFormat = document.getElementById('convertTargetFormat');
    this.audioBitrate = document.getElementById('audioBitrate');
    this.whisperModel = document.getElementById('whisperModel');
    this.whisperLanguage = document.getElementById('whisperLanguage');
    this.mediaForm = document.getElementById('mediaForm');
    this.submitBtn = document.getElementById('submitBtn');
    this.queueList = document.getElementById('queueList');
    this.emptyQueueState = document.getElementById('emptyQueueState');
    this.queueBadge = document.getElementById('queueBadge');

    // Auth & Changelog elements
    this.authOverlay = document.getElementById('authOverlay');
    this.authErrorBox = document.getElementById('authErrorBox');
    this.googleLoginBtn = document.getElementById('googleLoginBtn');
    this.googleStatusHint = document.getElementById('googleStatusHint');
    this.adminLoginForm = document.getElementById('adminLoginForm');
    this.adminLoginBtn = document.getElementById('adminLoginBtn');
    this.loginUsername = document.getElementById('loginUsername');
    this.loginPassword = document.getElementById('loginPassword');
    this.userHeaderBox = document.getElementById('userHeaderBox');
    this.userAvatar = document.getElementById('userAvatar');
    this.userFallbackIcon = document.getElementById('userFallbackIcon');
    this.userDisplayName = document.getElementById('userDisplayName');
    this.logoutBtn = document.getElementById('logoutBtn');
    this.versionBadgeBtn = document.getElementById('versionBadgeBtn');
    this.appVersionText = document.getElementById('appVersionText');
    this.changelogModal = document.getElementById('changelogModal');
    this.closeChangelogBtn = document.getElementById('closeChangelogBtn');
  }

  bindEvents() {
    // Mode tabs
    this.tabCompress.addEventListener('click', () => this.switchMode('compress'));
    this.tabVideoToVideo.addEventListener('click', () => this.switchMode('video-to-video'));
    this.tabConvert.addEventListener('click', () => this.switchMode('convert'));
    this.tabAudioToText.addEventListener('click', () => this.switchMode('audio-to-text'));

    // Slider change
    this.compressionSlider.addEventListener('input', (e) => this.handleSliderChange(e.target.value));

    // Drag and drop
    ['dragenter', 'dragover'].forEach((eventName) => {
      this.dropzone.addEventListener(eventName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.dropzone.classList.add('drag-over');
      });
    });

    ['dragleave', 'drop'].forEach((eventName) => {
      this.dropzone.addEventListener(eventName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.dropzone.classList.remove('drag-over');
      });
    });

    this.dropzone.addEventListener('drop', (e) => {
      const files = Array.from(e.dataTransfer.files);
      if (files.length > 0) {
        this.addFiles(files);
      }
    });

    // File input change
    this.fileInput.addEventListener('change', (e) => {
      const files = Array.from(e.target.files);
      if (files.length > 0) {
        this.addFiles(files);
      }
    });

    // Clear files
    this.clearFilesBtn.addEventListener('click', () => this.clearFiles());

    // Form submit
    this.mediaForm.addEventListener('submit', (e) => this.handleSubmit(e));

    // Auth & Changelog events
    this.adminLoginForm.addEventListener('submit', (e) => this.handleAdminLogin(e));
    this.googleLoginBtn.addEventListener('click', () => this.handleGoogleLogin());
    this.logoutBtn.addEventListener('click', () => this.handleLogout());

    this.versionBadgeBtn.addEventListener('click', () => this.toggleChangelogModal(true));
    this.closeChangelogBtn.addEventListener('click', () => this.toggleChangelogModal(false));
    this.changelogModal.addEventListener('click', (e) => {
      if (e.target === this.changelogModal) this.toggleChangelogModal(false);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !this.changelogModal.classList.contains('hidden')) {
        this.toggleChangelogModal(false);
      }
    });

    // Listen for same-origin Google OAuth popup callback messages
    window.addEventListener('message', (event) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'MEDIAPRESS_OAUTH_SUCCESS' && data.user) {
        this.onAuthenticated(data.user);
      } else if (data.type === 'MEDIAPRESS_OAUTH_ERROR') {
        this.showAuthError(data.message || 'No se pudo completar el inicio de sesión con Google.');
      }
    });
  }

  toggleChangelogModal(show) {
    if (show) {
      this.changelogModal.classList.remove('hidden');
    } else {
      this.changelogModal.classList.add('hidden');
    }
    this.updateIcons();
  }

  showAuthError(message) {
    if (!message) {
      this.authErrorBox.classList.add('hidden');
      this.authErrorBox.textContent = '';
      return;
    }
    this.authErrorBox.textContent = message;
    this.authErrorBox.classList.remove('hidden');
  }

  async bootstrapAuth() {
    try {
      const cfgRes = await fetch('/api/auth/config', { credentials: 'same-origin' });
      if (cfgRes.ok) {
        const cfg = await cfgRes.json();
        this.googleEnabled = Boolean(cfg.googleEnabled);
        if (cfg.version && this.appVersionText) {
          this.appVersionText.textContent = `v${cfg.version}`;
        }
        if (this.whisperEngineNotice) {
          if (cfg.transcriptionProvider === 'groq') {
            this.whisperEngineNotice.innerHTML =
              'Transcripción en la nube con <strong>Groq Whisper</strong> (alta velocidad). Genera texto con marcas de tiempo <code>[hh:mm:ss]</code>.';
          } else if (cfg.transcriptionProvider === 'openai') {
            this.whisperEngineNotice.innerHTML =
              'Transcripción en la nube con <strong>OpenAI Whisper API</strong>. Genera texto con marcas de tiempo <code>[hh:mm:ss]</code>.';
          } else {
            this.whisperEngineNotice.innerHTML =
              'Transcripción local con <strong>OpenAI Whisper (DEV)</strong>. Genera texto con marcas de tiempo <code>[hh:mm:ss]</code>.';
          }
        }
        if (!this.googleEnabled) {
          this.googleLoginBtn.disabled = true;
          this.googleStatusHint.textContent = 'Google OAuth pendiente de configurar en el servidor. Usa acceso administrador mientras tanto.';
          this.googleStatusHint.classList.remove('hidden');
        }
      }
    } catch {
      // Non-fatal
    }

    const user = await this.checkSession();
    if (user) {
      this.onAuthenticated(user);
    } else {
      this.showLoginOverlay();
    }
  }

  async checkSession() {
    try {
      const res = await fetch('/api/auth/me', { credentials: 'same-origin' });
      if (res.ok) {
        const data = await res.json();
        if (data.authenticated && data.user) return data.user;
      }

      // Attempt silent refresh using HttpOnly refresh cookie
      const refRes = await fetch('/api/auth/refresh', {
        method: 'POST',
        credentials: 'same-origin'
      });
      if (refRes.ok) {
        const refData = await refRes.json();
        if (refData.user) return refData.user;
      }
    } catch {
      // Not authenticated
    }
    return null;
  }

  showLoginOverlay(message = '') {
    this.currentUser = null;
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = null;
    }
    if (this.sseRetryTimer) {
      clearTimeout(this.sseRetryTimer);
      this.sseRetryTimer = null;
    }

    this.userHeaderBox.classList.add('hidden');
    this.userHeaderBox.classList.remove('flex');
    this.authOverlay.classList.remove('hidden');
    this.showAuthError(message);
    this.updateIcons();
  }

  onAuthenticated(user) {
    this.currentUser = user;
    this.showAuthError('');
    this.authOverlay.classList.add('hidden');

    this.userDisplayName.textContent = user.name || user.username || user.email;
    if (user.avatar) {
      this.userAvatar.src = user.avatar;
      this.userAvatar.classList.remove('hidden');
      this.userFallbackIcon.classList.add('hidden');
    } else {
      this.userAvatar.classList.add('hidden');
      this.userFallbackIcon.classList.remove('hidden');
    }
    this.userHeaderBox.classList.remove('hidden');
    this.userHeaderBox.classList.add('flex');

    this.initSseConnection();

    // Schedule silent token refresh every 20 minutes
    if (this.refreshTimer) clearInterval(this.refreshTimer);
    this.refreshTimer = setInterval(async () => {
      try {
        const r = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'same-origin' });
        if (!r.ok) {
          this.showLoginOverlay('Tu sesión expiró. Inicia sesión nuevamente.');
        }
      } catch {
        // Retry on next cycle
      }
    }, 20 * 60 * 1000);

    this.updateIcons();
  }

  handleGoogleLogin() {
    this.showAuthError('');
    if (!this.googleEnabled) {
      this.showAuthError('Google OAuth aún no está configurado en el servidor.');
      return;
    }

    const width = 500;
    const height = 620;
    const left = Math.max(0, Math.round((window.screen.width - width) / 2));
    const top = Math.max(0, Math.round((window.screen.height - height) / 2));
    const popup = window.open(
      '/api/auth/google',
      'MediaPressGoogleOAuth',
      `width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes`
    );

    // Fallback to full-page redirect if popup was blocked by browser
    if (!popup || popup.closed) {
      window.location.href = '/api/auth/google';
      return;
    }

    const pollTimer = setInterval(async () => {
      if (popup.closed) {
        clearInterval(pollTimer);
        if (!this.currentUser) {
          const user = await this.checkSession();
          if (user) this.onAuthenticated(user);
        }
      }
    }, 600);
  }

  async handleAdminLogin(e) {
    e.preventDefault();
    this.showAuthError('');
    this.adminLoginBtn.disabled = true;

    try {
      const res = await fetch('/api/auth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          grant_type: 'password',
          username: this.loginUsername.value.trim(),
          password: this.loginPassword.value
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.user) {
        this.showAuthError(data.message || 'Credenciales inválidas.');
        return;
      }

      this.loginPassword.value = '';
      this.onAuthenticated(data.user);
    } catch {
      this.showAuthError('Error de conexión con el servidor de autenticación.');
    } finally {
      this.adminLoginBtn.disabled = false;
    }
  }

  async handleLogout() {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } catch {
      // Ignore network error on logout
    }
    this.tasks.clear();
    this.uploadingJobs.clear();
    this.renderQueue();
    this.showLoginOverlay();
  }

  updateIcons() {
    if (window.lucide) {
      window.lucide.createIcons();
    }
  }

  switchMode(mode) {
    if (this.currentMode === mode) return;
    this.currentMode = mode;

    [this.tabCompress, this.tabVideoToVideo, this.tabConvert, this.tabAudioToText].forEach((tab) => {
      if (tab) {
        tab.classList.remove('active');
        tab.classList.add('text-slate-400');
      }
    });

    this.compressSettings.classList.add('hidden');
    this.videoToVideoSettings.classList.add('hidden');
    this.convertSettings.classList.add('hidden');
    this.audioToTextSettings.classList.add('hidden');

    if (mode === 'compress') {
      this.tabCompress.classList.add('active');
      this.tabCompress.classList.remove('text-slate-400');
      this.compressSettings.classList.remove('hidden');
      this.submitBtnText.textContent = 'Iniciar Compresión';
      if (this.dropzoneHint) {
        this.dropzoneHint.textContent = 'MP4, MKV, MOV, AVI, WEBM, MP3, WAV, AAC, FLAC (Sin límite de tamaño)';
      }
    } else if (mode === 'video-to-video') {
      this.tabVideoToVideo.classList.add('active');
      this.tabVideoToVideo.classList.remove('text-slate-400');
      this.videoToVideoSettings.classList.remove('hidden');
      this.submitBtnText.textContent = 'Convertir Formato de Video';
      if (this.dropzoneHint) {
        this.dropzoneHint.textContent = 'Selecciona un video de origen (MP4, MKV, MOV, AVI, WEBM, FLV, WMV, etc.)';
      }
    } else if (mode === 'audio-to-text') {
      this.tabAudioToText.classList.add('active');
      this.tabAudioToText.classList.remove('text-slate-400');
      this.audioToTextSettings.classList.remove('hidden');
      this.submitBtnText.textContent = 'Transcribir Audio a Texto';
      if (this.dropzoneHint) {
        this.dropzoneHint.textContent = 'MP3, WAV, AAC, M4A, OGG, FLAC o Videos (Transcribe con marcas [hh:mm:ss])';
      }
    } else {
      this.tabConvert.classList.add('active');
      this.tabConvert.classList.remove('text-slate-400');
      this.convertSettings.classList.remove('hidden');
      this.submitBtnText.textContent = 'Extraer y Convertir a Audio';
      if (this.dropzoneHint) {
        this.dropzoneHint.textContent = 'Selecciona videos de origen para extraer pistas de audio';
      }
    }
    this.updateIcons();
  }

  handleSliderChange(value) {
    let desc = 'Equilibrado';
    if (value <= 30) desc = 'Baja pérdida';
    else if (value >= 75) desc = 'Máximo ahorro';
    this.compressionValue.textContent = `${value}% (${desc})`;
  }

  addFiles(newFiles) {
    this.selectedFiles = [...this.selectedFiles, ...newFiles];
    this.renderSelectedFiles();
  }

  clearFiles() {
    this.selectedFiles = [];
    this.fileInput.value = '';
    this.renderSelectedFiles();
  }

  renderSelectedFiles() {
    this.selectedFilesList.innerHTML = '';
    const count = this.selectedFiles.length;
    this.fileCount.textContent = count;

    if (count === 0) {
      this.fileListContainer.classList.add('hidden');
      return;
    }

    this.fileListContainer.classList.remove('hidden');

    this.selectedFiles.forEach((file, index) => {
      const li = document.createElement('li');
      li.className = 'flex items-center justify-between bg-slate-950/70 px-3 py-2 rounded-xl border border-slate-800 text-slate-300';

      const isVideo = file.type.startsWith('video/') || /\.(mp4|mkv|mov|avi|webm)$/i.test(file.name);
      const iconName = isVideo ? 'video' : 'music';

      li.innerHTML = `
        <div class="flex items-center gap-2 truncate pr-2">
          <i data-lucide="${iconName}" class="w-4 h-4 text-indigo-400 shrink-0"></i>
          <span class="truncate font-medium text-xs">${this.escapeHtml(file.name)}</span>
          <span class="text-slate-500 text-[11px] shrink-0">(${this.formatBytes(file.size)})</span>
        </div>
        <button type="button" data-index="${index}" class="remove-single-file text-slate-500 hover:text-rose-400 transition-colors p-1">
          <i data-lucide="x" class="w-3.5 h-3.5"></i>
        </button>
      `;

      li.querySelector('.remove-single-file').addEventListener('click', (e) => {
        const idx = parseInt(e.currentTarget.getAttribute('data-index'), 10);
        this.selectedFiles.splice(idx, 1);
        this.renderSelectedFiles();
      });

      this.selectedFilesList.appendChild(li);
    });

    this.updateIcons();
  }

  /**
   * Upload with real-time XHR progress tracking.
   */
  uploadWithProgress(url, formData, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', url, true);
      xhr.withCredentials = true;

      xhr.upload.addEventListener('progress', (e) => {
        if (e.lengthComputable) {
          const percent = Math.min(100, Math.round((e.loaded / e.total) * 100));
          onProgress({
            loaded: e.loaded,
            total: e.total,
            percent: percent
          });
        }
      });

      xhr.addEventListener('load', () => {
        if (xhr.status === 401) {
          this.showLoginOverlay('Tu sesión expiró. Inicia sesión nuevamente.');
          reject(new Error('Sesión expirada. Por favor inicia sesión nuevamente.'));
          return;
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            const data = JSON.parse(xhr.responseText);
            resolve(data);
          } catch (e) {
            reject(new Error('Respuesta inválida del servidor'));
          }
        } else {
          try {
            const errData = JSON.parse(xhr.responseText);
            reject(new Error(errData.message || `Error del servidor HTTP ${xhr.status}`));
          } catch {
            reject(new Error(`Error del servidor HTTP ${xhr.status}: ${xhr.statusText}`));
          }
        }
      });

      xhr.addEventListener('error', () => {
        reject(new Error('Error de conexión o fallo de red durante la subida'));
      });

      xhr.addEventListener('abort', () => {
        reject(new Error('Subida cancelada'));
      });

      xhr.send(formData);
    });
  }

  async handleSubmit(e) {
    e.preventDefault();

    if (this.selectedFiles.length === 0) {
      alert('Por favor selecciona al menos un archivo para procesar.');
      return;
    }

    const filesToUpload = [...this.selectedFiles];
    const totalBytes = filesToUpload.reduce((acc, f) => acc + f.size, 0);

    const formData = new FormData();
    filesToUpload.forEach((file) => {
      formData.append('files', file);
    });

    let endpoint = '/api/media/compress';
    if (this.currentMode === 'compress') {
      endpoint = '/api/media/compress';
      formData.append('compressionPercent', this.compressionSlider.value);
      formData.append('targetFormat', this.compressTargetFormat.value);
    } else if (this.currentMode === 'video-to-video') {
      endpoint = '/api/media/video-to-video';
      formData.append('targetFormat', this.videoToVideoTargetFormat.value);
      formData.append('resolution', this.videoToVideoResolution.value);
      formData.append('videoQuality', this.videoToVideoQuality.value);
    } else if (this.currentMode === 'audio-to-text') {
      endpoint = '/api/media/audio-to-text';
      formData.append('model', this.whisperModel.value);
      formData.append('language', this.whisperLanguage.value);
    } else {
      endpoint = '/api/media/video-to-audio';
      formData.append('targetFormat', this.convertTargetFormat.value);
      formData.append('audioBitrate', this.audioBitrate.value);
    }

    // Generate temporary upload tracking item
    const uploadId = `upload_${Date.now()}`;
    const uploadJob = {
      id: uploadId,
      filenames: filesToUpload.map((f) => f.name).join(', '),
      totalBytes: totalBytes,
      loadedBytes: 0,
      percent: 0,
      phase: 'uploading' // 'uploading' | 'processing' | 'done' | 'failed'
    };

    this.uploadingJobs.set(uploadId, uploadJob);
    this.renderQueue();

    this.submitBtn.disabled = true;
    const originalText = this.submitBtnText.textContent;
    this.submitBtnText.textContent = 'Subiendo al servidor...';

    // Clear input list now so user can queue more if desired
    this.clearFiles();

    try {
      const data = await this.uploadWithProgress(endpoint, formData, (prog) => {
        uploadJob.loadedBytes = prog.loaded;
        uploadJob.totalBytes = prog.total;
        uploadJob.percent = prog.percent;
        if (prog.percent >= 100) {
          uploadJob.phase = 'server_queued';
        }
        this.updateUploadCard(uploadJob);
      });

      // Upload finished and queued in backend
      this.uploadingJobs.delete(uploadId);

      if (Array.isArray(data.tasks)) {
        data.tasks.forEach((t) => this.tasks.set(t.id, t));
      }

      this.renderQueue();
    } catch (err) {
      console.error(err);
      uploadJob.phase = 'failed';
      uploadJob.errorMessage = err.message;
      this.updateUploadCard(uploadJob);
      alert(`Error durante la subida: ${err.message}`);
    } finally {
      this.submitBtn.disabled = false;
      this.submitBtnText.textContent = originalText;
    }
  }

  initSseConnection() {
    if (this.eventSource) {
      this.eventSource.close();
    }

    this.eventSource = new EventSource('/api/media/events');

    this.eventSource.addEventListener('snapshot', (e) => {
      const taskList = JSON.parse(e.data);
      this.tasks.clear();
      taskList.forEach((t) => this.tasks.set(t.id, t));
      this.renderQueue();
    });

    this.eventSource.addEventListener('taskProgress', (e) => {
      const { id, progress } = JSON.parse(e.data);
      const task = this.tasks.get(id);
      if (task) {
        task.progress = progress;
        task.status = 'processing';
        this.updateTaskCardProgress(task);
      }
    });

    this.eventSource.addEventListener('taskUpdated', (e) => {
      const updated = JSON.parse(e.data);
      this.tasks.set(updated.id, updated);
      this.renderQueue();
    });

    this.eventSource.addEventListener('taskCompleted', (e) => {
      const completed = JSON.parse(e.data);
      this.tasks.set(completed.id, completed);
      this.renderQueue();
    });

    this.eventSource.addEventListener('taskFailed', (e) => {
      const failed = JSON.parse(e.data);
      this.tasks.set(failed.id, failed);
      this.renderQueue();
    });

    this.eventSource.onerror = async () => {
      if (!this.currentUser) return;
      if (this.eventSource) {
        this.eventSource.close();
        this.eventSource = null;
      }
      const stillValid = await this.checkSession();
      if (!stillValid) {
        this.showLoginOverlay('Tu sesión expiró. Inicia sesión nuevamente.');
        return;
      }
      console.warn('SSE connection interrupted, retrying in 3s...');
      this.sseRetryTimer = setTimeout(() => this.initSseConnection(), 3000);
    };
  }

  renderQueue() {
    const taskArray = Array.from(this.tasks.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );

    const totalCount = taskArray.length + this.uploadingJobs.size;
    this.queueBadge.textContent = `${totalCount} tarea(s)`;

    if (totalCount === 0) {
      this.emptyQueueState.classList.remove('hidden');
      this.queueList.querySelectorAll('.task-item').forEach((el) => el.remove());
      return;
    }

    this.emptyQueueState.classList.add('hidden');
    this.queueList.innerHTML = '';

    // Render active uploads first
    this.uploadingJobs.forEach((job) => {
      const card = this.createUploadCardElement(job);
      this.queueList.appendChild(card);
    });

    // Render backend tasks
    taskArray.forEach((task) => {
      const card = this.createTaskCardElement(task);
      this.queueList.appendChild(card);
    });

    this.updateIcons();
  }

  createUploadCardElement(job) {
    const card = document.createElement('div');
    card.id = `job-${job.id}`;
    card.className = 'task-item bg-slate-950/80 border border-indigo-500/40 rounded-xl p-4 shadow-md space-y-3';

    let statusText = 'Subiendo al servidor...';
    let badge = `<span class="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 font-semibold animate-pulse"><i data-lucide="arrow-up-circle" class="w-3 h-3"></i> Subiendo</span>`;

    if (job.phase === 'server_queued') {
      statusText = 'Subida completada. Encolando en FFmpeg...';
      badge = `<span class="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 border border-amber-500/30 font-semibold"><i data-lucide="clock" class="w-3 h-3"></i> Encolando</span>`;
    } else if (job.phase === 'failed') {
      statusText = 'Error en la subida';
      badge = `<span class="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md bg-rose-500/20 text-rose-300 border border-rose-500/30 font-semibold"><i data-lucide="alert-circle" class="w-3 h-3"></i> Error</span>`;
    }

    card.innerHTML = `
      <div class="flex items-start justify-between gap-3">
        <div class="truncate">
          <p class="font-semibold text-xs sm:text-sm text-slate-100 truncate" title="${this.escapeHtml(job.filenames)}">
            ${this.escapeHtml(job.filenames)}
          </p>
          <div class="mt-0.5 text-xs text-slate-400">
            <span class="upload-bytes-text">${this.formatBytes(job.loadedBytes)} de ${this.formatBytes(job.totalBytes)}</span>
          </div>
        </div>
        <div class="shrink-0 upload-badge">
          ${badge}
        </div>
      </div>

      <div class="space-y-1.5">
        <div class="flex justify-between text-[11px] text-slate-400">
          <span class="upload-status-text">${statusText}</span>
          <span class="upload-percent font-bold text-indigo-400">${job.percent}%</span>
        </div>
        <div class="w-full bg-slate-900 rounded-full h-2 overflow-hidden border border-slate-800">
          <div class="upload-progress-fill h-full bg-gradient-to-r from-sky-400 via-indigo-500 to-violet-500 progress-animated transition-all duration-150" style="width: ${job.percent}%"></div>
        </div>
      </div>
    `;

    return card;
  }

  updateUploadCard(job) {
    const card = document.getElementById(`job-${job.id}`);
    if (!card) {
      this.renderQueue();
      return;
    }

    const fill = card.querySelector('.upload-progress-fill');
    const pct = card.querySelector('.upload-percent');
    const bytesText = card.querySelector('.upload-bytes-text');
    const statusText = card.querySelector('.upload-status-text');

    if (fill) fill.style.width = `${job.percent}%`;
    if (pct) pct.textContent = `${job.percent}%`;
    if (bytesText) bytesText.textContent = `${this.formatBytes(job.loadedBytes)} de ${this.formatBytes(job.totalBytes)}`;

    if (job.phase === 'server_queued' && statusText) {
      statusText.textContent = 'Subida lista. Iniciando FFmpeg en cola...';
    }
  }

  updateTaskCardProgress(task) {
    const card = document.getElementById(`task-${task.id}`);
    if (!card) {
      this.renderQueue();
      return;
    }

    const progressBar = card.querySelector('.progress-fill');
    const progressLabel = card.querySelector('.progress-percent');
    if (progressBar) progressBar.style.width = `${task.progress}%`;
    if (progressLabel) progressLabel.textContent = `${task.progress}%`;
  }

  createTaskCardElement(task) {
    const card = document.createElement('div');
    card.id = `task-${task.id}`;
    card.className = 'task-item bg-slate-950/70 border border-slate-800 rounded-xl p-4 transition-all duration-200 hover:border-slate-700 shadow-sm space-y-3';

    // Status badge rendering
    let statusBadge = '';
    if (task.status === 'completed') {
      statusBadge = `<span class="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-semibold"><i data-lucide="check-circle-2" class="w-3 h-3"></i> Listo</span>`;
    } else if (task.status === 'processing') {
      statusBadge = `<span class="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 font-semibold animate-pulse"><i data-lucide="loader-2" class="w-3 h-3 animate-spin"></i> Procesando</span>`;
    } else if (task.status === 'failed') {
      statusBadge = `<span class="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md bg-rose-500/10 text-rose-400 border border-rose-500/20 font-semibold"><i data-lucide="alert-circle" class="w-3 h-3"></i> Error</span>`;
    } else {
      statusBadge = `<span class="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-400 border border-amber-500/20 font-semibold"><i data-lucide="clock" class="w-3 h-3"></i> En cola</span>`;
    }

    // Size comparison and savings
    let sizeDetails = `Tamaño original: ${this.formatBytes(task.originalSize)}`;
    if (task.status === 'completed' && task.finalSize) {
      const savedBytes = task.originalSize - task.finalSize;
      const savedPct = task.originalSize > 0 ? ((savedBytes / task.originalSize) * 100).toFixed(1) : 0;
      const isReduction = savedBytes > 0;

      sizeDetails = `
        <div class="flex items-center gap-2 flex-wrap text-xs">
          <span>${this.formatBytes(task.originalSize)} &rarr; <strong class="text-white">${this.formatBytes(task.finalSize)}</strong></span>
          ${isReduction ? `<span class="text-emerald-400 bg-emerald-500/10 px-1.5 py-0.2 rounded font-bold">-${savedPct}%</span>` : ''}
        </div>
      `;
    }

    // Download, error or processing state
    let actionArea = '';
    if (task.status === 'completed' && task.downloadUrl) {
      const downloadLabel = task.actionType === 'audio-to-text' ? 'Descargar Transcripción (.TXT)' : `Descargar (${task.options?.targetFormat?.toUpperCase() || 'FILE'})`;
      actionArea = `
        <div class="flex items-center justify-between pt-1 border-t border-slate-900">
          <span class="text-[11px] text-slate-500 flex items-center gap-1">
            <i data-lucide="clock-4" class="w-3 h-3"></i> Expira en 24h
          </span>
          <a href="${task.downloadUrl}" download="${task.outputFilename}" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-xs shadow-md shadow-emerald-900/30 transition-all">
            <i data-lucide="download" class="w-3.5 h-3.5"></i> ${downloadLabel}
          </a>
        </div>
      `;
    } else if (task.status === 'failed') {
      actionArea = `
        <div class="text-xs text-rose-300 bg-rose-500/10 p-3 rounded-lg border border-rose-500/20 space-y-1">
          <div class="font-semibold flex items-center gap-1">
            <i data-lucide="alert-triangle" class="w-3.5 h-3.5 text-rose-400"></i>
            Error en el procesamiento:
          </div>
          <p class="text-[11px] text-rose-200 break-words font-mono bg-black/30 p-1.5 rounded">
            ${this.escapeHtml(task.errorMessage || 'No se pudo procesar el archivo multimedia.')}
          </p>
        </div>
      `;
    } else if (task.status === 'processing') {
      const statusTitle = task.actionType === 'audio-to-text' ? 'Transcribiendo con OpenAI Whisper...' : 'Codificando con FFmpeg...';
      actionArea = `
        <div class="space-y-1.5">
          <div class="flex justify-between text-[11px] text-slate-400">
            <span>${statusTitle}</span>
            <span class="progress-percent font-bold text-indigo-400">${task.progress}%</span>
          </div>
          <div class="w-full bg-slate-900 rounded-full h-2 overflow-hidden border border-slate-800">
            <div class="progress-fill h-full bg-gradient-to-r from-indigo-500 to-violet-500 progress-animated transition-all duration-300" style="width: ${task.progress}%"></div>
          </div>
        </div>
      `;
    } else {
      actionArea = `
        <p class="text-[11px] text-amber-400/80 flex items-center gap-1">
          <i data-lucide="loader" class="w-3 h-3 animate-spin"></i> Esperando turno en la cola de procesamiento...
        </p>
      `;
    }

    // Action badge rendering
    let actionBadge = '';
    if (task.actionType === 'audio-to-text') {
      actionBadge = `<span class="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-300 border border-emerald-500/30 font-medium shrink-0"><i data-lucide="file-text" class="w-3 h-3"></i> Audio a Texto (Whisper)</span>`;
    } else if (task.actionType === 'video-to-video') {
      actionBadge = `<span class="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-400 border border-blue-500/20 font-medium shrink-0"><i data-lucide="film" class="w-3 h-3"></i> Video a Video (${task.options?.targetFormat?.toUpperCase() || 'MP4'})</span>`;
    } else if (task.actionType === 'video-to-audio') {
      actionBadge = `<span class="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-violet-500/10 text-violet-400 border border-violet-500/20 font-medium shrink-0"><i data-lucide="music" class="w-3 h-3"></i> Video a Audio (${task.options?.targetFormat?.toUpperCase() || 'MP3'})</span>`;
    } else if (task.actionType === 'compress-audio') {
      actionBadge = `<span class="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-medium shrink-0"><i data-lucide="disc" class="w-3 h-3"></i> Comprimir Audio</span>`;
    } else {
      actionBadge = `<span class="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 font-medium shrink-0"><i data-lucide="minimize-2" class="w-3 h-3"></i> Comprimir Video</span>`;
    }

    card.innerHTML = `
      <div class="flex items-start justify-between gap-3">
        <div class="truncate">
          <div class="flex items-center gap-2 mb-1">
            ${actionBadge}
          </div>
          <p class="font-semibold text-xs sm:text-sm text-slate-200 truncate" title="${this.escapeHtml(task.originalFilename)}">
            ${this.escapeHtml(task.originalFilename)}
          </p>
          <div class="mt-0.5 text-slate-400">
            ${sizeDetails}
          </div>
        </div>
        <div class="shrink-0">
          ${statusBadge}
        </div>
      </div>
      ${actionArea}
    `;

    return card;
  }

  formatBytes(bytes, decimals = 1) {
    if (!bytes || bytes === 0) return '0 B';
    const k = 1024;
    const dm = decimals < 0 ? 0 : decimals;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
  }

  escapeHtml(str) {
    if (!str) return '';
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }
}

// Instantiate on DOMContentLoaded
document.addEventListener('DOMContentLoaded', () => {
  window.app = new MediaPressApp();
});
