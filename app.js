'use strict';

const formatFrame = (frame) => String(frame).padStart(2, '0');
const seekPosition = (slider, position) => Math.max(0, Math.min(Number(slider.max) - 0.001, position));

const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
let isReducedMotion = reducedMotionQuery.matches;

function setSliderProgress(slider) {
  if (!slider) return;
  const min = Number(slider.min || 0);
  const max = Number(slider.max || 1);
  const val = Number.isFinite(slider.valueAsNumber) ? slider.valueAsNumber : min;
  const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
  slider.style.setProperty('--progress', `${Math.max(0, Math.min(100, pct)).toFixed(2)}%`);
}

function bindSeek(slider, seek) {
  if (!slider) return;
  slider.addEventListener('input', () => {
    setSliderProgress(slider);
    seek(seekPosition(slider, slider.valueAsNumber));
  });
  slider.addEventListener('keydown', (event) => {
    const directions = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 };
    const direction = directions[event.key];
    if (!direction) return;
    event.preventDefault();
    seek(seekPosition(slider, Math.floor(slider.valueAsNumber) + direction));
  });
}

function showPlaying(button, playing) {
  if (!button) return;
  button.dataset.playing = String(playing);
  const label = button.querySelector('[data-play-label]');
  if (label) label.textContent = playing ? 'Pause' : 'Play';
}

function isVideoSeekable(video) {
  return video.seekable.length > 0 && video.seekable.end(video.seekable.length - 1) > 0.01;
}

function bindSplitWipe(stage, handle, initialPct = 50) {
  if (!stage || !handle) return null;
  let wipePercent = initialPct;
  let dragging = false;

  const setWipePercent = (pct) => {
    wipePercent = Math.max(0, Math.min(100, pct));
    stage.style.setProperty('--wipe', `${wipePercent.toFixed(2)}%`);
    handle.setAttribute('aria-valuenow', String(Math.round(wipePercent)));
  };

  const updateFromClientX = (clientX) => {
    const rect = stage.getBoundingClientRect();
    if (!rect.width) return;
    setWipePercent(((clientX - rect.left) / rect.width) * 100);
  };

  stage.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    dragging = true;
    stage.setPointerCapture(event.pointerId);
    updateFromClientX(event.clientX);
  });

  stage.addEventListener('pointermove', (event) => {
    if (!dragging) return;
    updateFromClientX(event.clientX);
  });

  const stopDrag = (event) => {
    if (!dragging) return;
    dragging = false;
    if (stage.hasPointerCapture(event.pointerId)) {
      stage.releasePointerCapture(event.pointerId);
    }
  };

  stage.addEventListener('pointerup', stopDrag);
  stage.addEventListener('pointercancel', stopDrag);
  stage.addEventListener('lostpointercapture', () => {
    dragging = false;
  });

  handle.addEventListener('keydown', (event) => {
    const step = event.shiftKey ? 10 : 2;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      setWipePercent(wipePercent - step);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      setWipePercent(wipePercent + step);
    } else if (event.key === 'Home') {
      event.preventDefault();
      setWipePercent(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setWipePercent(100);
    }
  });

  setWipePercent(initialPct);
  return { setWipePercent };
}

function initTabGroup(tabSelector, panelSelector, dataTabAttr, dataPanelAttr, onActivate = () => {}) {
  const tabs = Array.from(document.querySelectorAll(tabSelector));
  const panels = Array.from(document.querySelectorAll(panelSelector));
  if (tabs.length === 0 || panels.length === 0) return null;

  const activate = (targetTab, focusTab = false) => {
    const key = targetTab.dataset[dataTabAttr];
    for (const tab of tabs) {
      const selected = tab === targetTab;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
    }
    for (const panel of panels) {
      panel.hidden = panel.dataset[dataPanelAttr] !== key;
    }
    if (focusTab) targetTab.focus();
    onActivate(key);
  };

  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => activate(tab));
    tab.addEventListener('keydown', (event) => {
      let nextIndex = null;
      if (event.key === 'ArrowRight') nextIndex = (index + 1) % tabs.length;
      else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + tabs.length) % tabs.length;
      else if (event.key === 'Home') nextIndex = 0;
      else if (event.key === 'End') nextIndex = tabs.length - 1;
      if (nextIndex === null) return;
      event.preventDefault();
      activate(tabs[nextIndex], true);
    });
  });

  return { activate };
}

/* ============================================================
   Synchronized HTML5 Video Playback Group (Masks + Scene 17)
   ============================================================ */
class PlaybackGroup {
  constructor(controls, videos, error, onFrame = () => {}, options = {}) {
    if (!controls || !videos || videos.length === 0) return;
    this.master = videos[0];
    this.followers = videos.slice(1);
    this.videos = videos;
    this.frameRate = Number(controls.dataset.frameRate || 5);
    this.slider = controls.querySelector('[data-seek]');
    this.frameCount = Number(this.slider.max);
    this.button = controls.querySelector('[data-play]');
    this.stepButtons = Array.from(controls.querySelectorAll('[data-step]'));
    this.position = controls.querySelector('[data-position]');
    this.error = error;
    this.onFrame = onFrame;
    this.displayedFrame = -1;
    this.progressAnimation = null;
    this.frameCallbackId = null;
    this.timeupdateAttached = false;
    this.pendingSeekTime = null;
    this.deferAutoplay = Boolean(options.deferAutoplay);
    this.isTabActive = typeof options.isTabActive === 'function' ? options.isTabActive : () => true;
    this.userPaused = isReducedMotion || this.deferAutoplay;
    this.visible = !options.observeVisibility;
    this.shouldPlay = !this.userPaused && this.visible && this.isTabActive() && !document.hidden && Boolean(this.master.autoplay);

    this.trackProgress = () => {
      this.updateProgress();
      this.progressAnimation = this.master.paused ? null : requestAnimationFrame(this.trackProgress);
    };

    this.button.addEventListener('click', () => this.togglePlayback());
    for (const stepButton of this.stepButtons) {
      stepButton.addEventListener('click', () => {
        this.stepBy(Number(stepButton.dataset.step));
      });
    }

    bindSeek(this.slider, (position) => this.seek(position));
    this.master.addEventListener('seeked', () => this.updateTime());
    this.master.addEventListener('play', () => this.setPlaying(true));
    this.master.addEventListener('pause', () => this.setPlaying(false));
    this.master.addEventListener('ended', () => this.pause());

    for (const video of this.videos) {
      video.addEventListener('error', () => this.fail());
      if (video.error) this.fail();
      if (window.location.protocol !== 'file:') {
        video.addEventListener('loadedmetadata', () => {
          void this.ensureSeekable(video);
        });
        if (video.readyState >= 1) {
          void this.ensureSeekable(video);
        }
      }
    }

    this.watchFrames();
    this.updateTime();

    if (isReducedMotion || this.deferAutoplay || !this.visible) {
      this.shouldPlay = false;
      for (const video of this.videos) {
        video.autoplay = false;
        video.pause();
      }
      this.seek(0);
      this.setPlaying(false);
    } else {
      this.setPlaying(!this.master.paused);
      if (this.master.autoplay && !this.button.disabled) {
        void this.play();
      }
    }

    if (options.observeVisibility && typeof IntersectionObserver === 'function') {
      const targetEl = options.observeTarget || controls;
      new IntersectionObserver(
        (entries) => {
          this.setVisible(entries.some((e) => e.isIntersecting));
        },
        { threshold: 0.05 },
      ).observe(targetEl);
    }
  }

  setVisible(isVisible) {
    this.visible = isVisible;
    if (!isVisible || document.hidden || !this.isTabActive()) {
      this.suspend();
    } else if (!this.userPaused && !isReducedMotion && !this.button.disabled) {
      void this.play();
    }
  }

  suspend() {
    this.shouldPlay = false;
    for (const video of this.videos) video.pause();
    this.setPlaying(false);
  }

  async ensureSeekable(video) {
    if (window.location.protocol === 'file:') return;
    if (video.dataset.blobHydrated || isVideoSeekable(video)) return;
    const sourceUrl = video.currentSrc || video.src;
    if (!sourceUrl || sourceUrl.startsWith('blob:')) return;

    video.dataset.blobHydrated = 'pending';
    try {
      const response = await fetch(sourceUrl);
      if (!response.ok) {
        delete video.dataset.blobHydrated;
        return;
      }
      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);
      const targetTime = this.pendingSeekTime !== null ? this.pendingSeekTime : this.master.currentTime;

      video.dataset.blobHydrated = 'done';
      video.addEventListener('loadedmetadata', () => {
        const applyTime = this.pendingSeekTime !== null
          ? this.pendingSeekTime
          : (video === this.master ? targetTime : this.master.currentTime);
        if (Number.isFinite(applyTime)) {
          video.currentTime = Math.max(0, Math.min(applyTime, video.duration || applyTime));
        }
        if (video === this.master) {
          this.pendingSeekTime = null;
          this.watchFrames();
        }
        if (this.shouldPlay && !isReducedMotion) {
          void video.play().catch(() => {});
        } else {
          video.pause();
        }
      }, { once: true });

      video.src = blobUrl;
    } catch {
      delete video.dataset.blobHydrated;
    }
  }

  watchFrames() {
    if (!this.master.requestVideoFrameCallback) {
      if (!this.timeupdateAttached) {
        this.timeupdateAttached = true;
        this.master.addEventListener('timeupdate', () => this.updateTime());
      }
      return;
    }
    if (this.frameCallbackId !== null && this.master.cancelVideoFrameCallback) {
      this.master.cancelVideoFrameCallback(this.frameCallbackId);
      this.frameCallbackId = null;
    }
    const onVideoFrame = (_, { mediaTime }) => {
      this.updateTime(mediaTime);
      this.frameCallbackId = this.master.requestVideoFrameCallback(onVideoFrame);
    };
    this.frameCallbackId = this.master.requestVideoFrameCallback(onVideoFrame);
  }

  setPlaying(playing) {
    showPlaying(this.button, playing);
    if (playing) {
      if (this.progressAnimation === null) this.trackProgress();
      return;
    }
    cancelAnimationFrame(this.progressAnimation);
    this.progressAnimation = null;
    this.updateProgress();
  }

  pause(manual = true) {
    if (manual) this.userPaused = true;
    this.shouldPlay = false;
    for (const video of this.videos) video.pause();
    this.setPlaying(false);
  }

  togglePlayback() {
    if (!this.master.paused) {
      this.pause(true);
      return;
    }
    this.userPaused = false;
    if (this.master.ended) this.seek(0);
    void this.play();
  }

  stepBy(delta) {
    this.pause(true);
    const current = this.displayedFrame >= 0 ? this.displayedFrame : Math.floor(this.slider.valueAsNumber);
    const next = (current + delta + this.frameCount) % this.frameCount;
    this.seek(seekPosition(this.slider, next + 0.05));
  }

  async play() {
    if (!this.visible || !this.isTabActive() || document.hidden) return;
    this.shouldPlay = true;
    try {
      await Promise.all(this.videos.map((video) => video.play()));
    } catch (error) {
      if (error.name === 'AbortError') return;
      if (error.name === 'NotAllowedError') {
        this.pause();
        return;
      }
      this.fail();
    }
  }

  seek(position) {
    const clamped = seekPosition(this.slider, position);
    const time = clamped / this.frameRate;
    if (window.location.protocol !== 'file:' && !isVideoSeekable(this.master)) {
      this.pendingSeekTime = time;
    } else {
      this.pendingSeekTime = null;
      for (const video of this.videos) {
        if (video.readyState > 0) {
          video.currentTime = Math.min(time, video.duration || time);
        } else {
          video.currentTime = time;
        }
      }
    }
    this.slider.valueAsNumber = clamped;
    setSliderProgress(this.slider);
    this.updateFrame(Math.min(this.frameCount - 1, Math.floor(clamped)));
  }

  updateProgress() {
    if (this.pendingSeekTime !== null) return;
    if (window.location.protocol !== 'file:' && this.master.paused && !isVideoSeekable(this.master)) return;
    this.slider.valueAsNumber = Math.min(this.frameCount, this.master.currentTime * this.frameRate);
    setSliderProgress(this.slider);
  }

  updateTime(mediaTime = this.master.currentTime) {
    if (this.pendingSeekTime !== null) return;
    if (window.location.protocol !== 'file:' && this.master.paused && !isVideoSeekable(this.master)) return;
    const time = this.master.currentTime;
    const maxDrift = 0.5 / this.frameRate;
    for (const video of this.followers) {
      if (video.readyState > 0 && !video.seeking && Math.abs(video.currentTime - time) > maxDrift) {
        video.currentTime = Math.min(time, video.duration);
      }
    }
    const frame = Math.min(this.frameCount - 1, Math.floor(mediaTime * this.frameRate + 0.02));
    this.updateFrame(frame);
  }

  updateFrame(frame) {
    if (frame === this.displayedFrame) return;
    this.displayedFrame = frame;
    this.slider.setAttribute('aria-valuetext', `Frame ${formatFrame(frame)} of ${formatFrame(this.frameCount - 1)}`);
    this.position.value = `${formatFrame(frame)} / ${formatFrame(this.frameCount - 1)}`;
    this.onFrame(frame);
  }

  fail() {
    this.pause();
    this.button.disabled = true;
    this.slider.disabled = true;
    for (const stepButton of this.stepButtons) stepButton.disabled = true;
    if (this.error) this.error.hidden = false;
  }
}

/* ============================================================
   Section 5A: Held-Out Multi-Method Wipe (5 Cases × 6 Methods)
   ============================================================ */
const RENDER_FALLBACK_CASES = [
  {
    id: 1,
    dataset: 'DUT-VTUAV',
    original_scene: 'scene2',
    frame: 7,
    images: {
      gt: 'assets/render-comparison/demo1/gt.png',
      DTGT: 'assets/render-comparison/demo1/DTGT.png',
      PhysIR: 'assets/render-comparison/demo1/PhysIR.png',
      AnySplat: 'assets/render-comparison/demo1/AnySplat.png',
      NoPoSplat: 'assets/render-comparison/demo1/NoPoSplat.png',
      NoPo4D: 'assets/render-comparison/demo1/NoPo4D.png',
      DGGT: 'assets/render-comparison/demo1/DGGT.png',
    },
    full_image_psnr: { DTGT: 33.7123, PhysIR: 28.082, AnySplat: 26.2315, NoPoSplat: 23.2666, NoPo4D: 27.6211, DGGT: 24.975 },
  },
  {
    id: 2,
    dataset: 'DUT-VTUAV',
    original_scene: 'scene13',
    frame: 14,
    images: {
      gt: 'assets/render-comparison/demo2/gt.png',
      DTGT: 'assets/render-comparison/demo2/DTGT.png',
      PhysIR: 'assets/render-comparison/demo2/PhysIR.png',
      AnySplat: 'assets/render-comparison/demo2/AnySplat.png',
      NoPoSplat: 'assets/render-comparison/demo2/NoPoSplat.png',
      NoPo4D: 'assets/render-comparison/demo2/NoPo4D.png',
      DGGT: 'assets/render-comparison/demo2/DGGT.png',
    },
    full_image_psnr: { DTGT: 40.0466, PhysIR: 33.6263, AnySplat: 30.8524, NoPoSplat: 28.3404, NoPo4D: 31.6563, DGGT: 33.2116 },
  },
  {
    id: 3,
    dataset: 'Dynamic_LTR',
    original_scene: 'scene13',
    frame: 14,
    images: {
      gt: 'assets/render-comparison/demo3/gt.png',
      DTGT: 'assets/render-comparison/demo3/DTGT.png',
      PhysIR: 'assets/render-comparison/demo3/PhysIR.png',
      AnySplat: 'assets/render-comparison/demo3/AnySplat.png',
      NoPoSplat: 'assets/render-comparison/demo3/NoPoSplat.png',
      NoPo4D: 'assets/render-comparison/demo3/NoPo4D.png',
      DGGT: 'assets/render-comparison/demo3/DGGT.png',
    },
    full_image_psnr: { DTGT: 31.682, PhysIR: 25.9627, AnySplat: 20.8016, NoPoSplat: 22.7643, NoPo4D: 25.4719, DGGT: 22.5468 },
  },
  {
    id: 4,
    dataset: 'Dynamic_LTR',
    original_scene: 'scene23',
    frame: 17,
    images: {
      gt: 'assets/render-comparison/demo4/gt.png',
      DTGT: 'assets/render-comparison/demo4/DTGT.png',
      PhysIR: 'assets/render-comparison/demo4/PhysIR.png',
      AnySplat: 'assets/render-comparison/demo4/AnySplat.png',
      NoPoSplat: 'assets/render-comparison/demo4/NoPoSplat.png',
      NoPo4D: 'assets/render-comparison/demo4/NoPo4D.png',
      DGGT: 'assets/render-comparison/demo4/DGGT.png',
    },
    full_image_psnr: { DTGT: 26.6808, PhysIR: 23.4607, AnySplat: 21.1383, NoPoSplat: 20.6107, NoPo4D: 22.19, DGGT: 21.5854 },
  },
  {
    id: 5,
    dataset: 'FLIR_ADAS',
    original_scene: 'scene14',
    frame: 17,
    images: {
      gt: 'assets/render-comparison/demo5/gt.png',
      DTGT: 'assets/render-comparison/demo5/DTGT.png',
      PhysIR: 'assets/render-comparison/demo5/PhysIR.png',
      AnySplat: 'assets/render-comparison/demo5/AnySplat.png',
      NoPoSplat: 'assets/render-comparison/demo5/NoPoSplat.png',
      NoPo4D: 'assets/render-comparison/demo5/NoPo4D.png',
      DGGT: 'assets/render-comparison/demo5/DGGT.png',
    },
    full_image_psnr: { DTGT: 35.7117, PhysIR: 27.1228, AnySplat: 26.7387, NoPoSplat: 23.7234, NoPo4D: 21.9238, DGGT: 17.6109 },
  },
];

const RENDER_METHODS = [
  { key: 'DTGT', label: 'DTGT (Ours)', role: 'Ours' },
  { key: 'PhysIR', label: 'PhysIR-Splat', role: 'Baseline' },
  { key: 'AnySplat', label: 'AnySplat', role: 'Baseline' },
  { key: 'NoPoSplat', label: 'NoPoSplat', role: 'Baseline' },
  { key: 'NoPo4D', label: 'NoPo4D', role: 'Baseline' },
  { key: 'DGGT', label: 'DGGT', role: 'Baseline' },
];

class MultiMethodRenderComparison {
  constructor() {
    this.root = document.querySelector('#render-wipe-panel');
    if (!this.root) return;

    this.caseStrip = document.querySelector('#render-case-strip');
    this.methodStrip = document.querySelector('#render-method-strip');
    this.stage = document.querySelector('#render-wipe-stage');
    this.handle = document.querySelector('#render-wipe-handle');
    this.gtImg = document.querySelector('#render-gt-img');
    this.predImg = document.querySelector('#render-pred-img');
    this.rightBadge = document.querySelector('#render-right-badge');
    this.caseLabel = document.querySelector('#render-case-label');
    this.psnrList = document.querySelector('#render-psnr-list');
    this.marginNote = document.querySelector('#render-margin-note');
    this.statusEl = document.querySelector('#render-status');
    this.errorEl = document.querySelector('#render-error');

    this.cases = RENDER_FALLBACK_CASES;
    this.caseIndex = 0;
    this.method = 'DTGT';
    this.reqSeq = 0;
    this.imageCache = new Map();

    bindSplitWipe(this.stage, this.handle, 50);
    void this.init();
  }

  async init() {
    if (window.location.protocol !== 'file:') {
      try {
        const res = await fetch('./assets/render-comparison/manifest.json');
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.cases) && data.cases.length > 0) {
            this.cases = data.cases;
          }
        }
      } catch {
        // Fallback metadata already populated
      }
    }

    this.renderSelectors();
    await this.update();
  }

  formatSceneName(c) {
    const raw = String(c.original_scene || '').replace(/^scene/i, '');
    const padded = /^\d+$/.test(raw) ? raw.padStart(2, '0') : raw;
    return `${c.dataset} · Scene ${padded}`;
  }

  renderSelectors() {
    this.caseStrip.replaceChildren();
    this.cases.forEach((c, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'thumb-btn';
      btn.dataset.renderCase = String(idx);
      btn.setAttribute('aria-pressed', String(idx === this.caseIndex));

      const img = document.createElement('img');
      img.src = `./${c.images.gt}`;
      img.alt = '';
      img.loading = 'lazy';

      const title = document.createElement('span');
      title.className = 'thumb-title';
      const shortDs = c.dataset === 'DUT-VTUAV' ? 'DUT' : c.dataset === 'Dynamic_LTR' ? 'LTR' : 'FLIR';
      const raw = String(c.original_scene || '').replace(/^scene/i, '');
      const padded = /^\d+$/.test(raw) ? raw.padStart(2, '0') : raw;
      title.textContent = `${shortDs} · Scene ${padded}`;

      const sub = document.createElement('span');
      sub.className = 'thumb-meta';
      sub.textContent = `Frame ${formatFrame(c.frame)}`;

      btn.append(img, title, sub);
      btn.addEventListener('click', () => {
        if (idx === this.caseIndex && (!this.errorEl || this.errorEl.hidden)) return;
        this.caseIndex = idx;
        void this.update();
      });
      this.caseStrip.append(btn);
    });

    this.methodStrip.replaceChildren();
    RENDER_METHODS.forEach((m) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `seg-btn${m.key === 'DTGT' ? ' is-ours-seg' : ''}`;
      btn.dataset.renderMethod = m.key;
      btn.textContent = m.label;
      btn.setAttribute('aria-pressed', String(m.key === this.method));
      btn.addEventListener('click', () => {
        if (m.key === this.method && (!this.errorEl || this.errorEl.hidden)) return;
        this.method = m.key;
        void this.update();
      });
      this.methodStrip.append(btn);
    });
  }

  loadImage(src) {
    if (!this.imageCache.has(src)) {
      const p = new Promise((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = () => {
          this.imageCache.delete(src);
          reject(new Error(`Failed to load ${src}`));
        };
        im.src = src;
      });
      this.imageCache.set(src, p);
    }
    return this.imageCache.get(src);
  }

  renderPsnrTable(c) {
    if (!this.psnrList) return;
    const psnrs = c.full_image_psnr || {};
    const dtgtScore = psnrs.DTGT ?? 0;
    const baselineScores = RENDER_METHODS.filter((m) => m.key !== 'DTGT').map((m) => psnrs[m.key] ?? 0);
    const bestBaseline = Math.max(...baselineScores);

    this.psnrList.replaceChildren();
    RENDER_METHODS.forEach((m) => {
      const val = psnrs[m.key];
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'psnr-row-btn';
      if (m.key === 'DTGT') btn.classList.add('is-ours');
      btn.setAttribute('aria-pressed', String(m.key === this.method));

      const nameSpan = document.createElement('span');
      nameSpan.className = 'psnr-method';
      nameSpan.textContent = m.label;

      const valSpan = document.createElement('span');
      valSpan.className = 'psnr-val';
      valSpan.textContent = Number.isFinite(val) ? `${val.toFixed(2)} dB` : '—';

      btn.append(nameSpan, valSpan);
      btn.addEventListener('click', () => {
        if (m.key === this.method && (!this.errorEl || this.errorEl.hidden)) return;
        this.method = m.key;
        void this.update();
      });
      li.append(btn);
      this.psnrList.append(li);
    });

    if (this.marginNote && Number.isFinite(dtgtScore) && Number.isFinite(bestBaseline)) {
      const delta = dtgtScore - bestBaseline;
      this.marginNote.textContent = `DTGT leads the strongest baseline by +${delta.toFixed(2)} dB on this held-out frame.`;
    }
  }

  async update() {
    const token = ++this.reqSeq;
    const c = this.cases[this.caseIndex];
    const meta = RENDER_METHODS.find((m) => m.key === this.method) || RENDER_METHODS[0];

    if (this.errorEl) this.errorEl.hidden = true;
    if (this.statusEl) this.statusEl.textContent = 'Loading comparison frame…';

    try {
      const [gtLoaded, predLoaded] = await Promise.all([
        this.loadImage(`./${c.images.gt}`),
        this.loadImage(`./${c.images[this.method]}`),
      ]);
      if (token !== this.reqSeq) return;

      this.gtImg.src = gtLoaded.src;
      this.predImg.src = predLoaded.src;
      this.stage.style.aspectRatio = `${gtLoaded.naturalWidth} / ${gtLoaded.naturalHeight}`;

      const sceneText = `${this.formatSceneName(c)} · Frame ${formatFrame(c.frame)}`;
      this.gtImg.alt = `${sceneText} · Reference Ground Truth`;
      this.predImg.alt = `${sceneText} · ${meta.label}`;
      if (this.caseLabel) this.caseLabel.textContent = sceneText;
      if (this.rightBadge) {
        this.rightBadge.textContent = `${meta.role} · ${meta.label.replace(' (Ours)', '')}`;
        this.rightBadge.classList.toggle('is-ours-hud', this.method === 'DTGT');
      }

      this.caseStrip.querySelectorAll('[data-render-case]').forEach((b) => {
        b.setAttribute('aria-pressed', String(Number(b.dataset.renderCase) === this.caseIndex));
      });
      this.methodStrip.querySelectorAll('[data-render-method]').forEach((b) => {
        b.setAttribute('aria-pressed', String(b.dataset.renderMethod === this.method));
      });

      this.renderPsnrTable(c);
      if (this.statusEl) this.statusEl.textContent = '';
      this.root.dataset.ready = 'true';
    } catch {
      if (token !== this.reqSeq) return;
      if (this.statusEl) this.statusEl.textContent = '';
      if (this.errorEl) this.errorEl.hidden = false;
    }
  }
}

/* ============================================================
   Section 5B: 20-Frame Sequence Playback (Dynamic_LTR scene22)
   ============================================================ */
class Sequence20Playback {
  constructor() {
    this.panel = document.querySelector('#panel-comp-seq20');
    this.controls = document.querySelector('#seq20-controls');
    if (!this.panel || !this.controls) return;

    this.frameCount = 20;
    this.frameRate = 5;
    this.inputFrames = new Set([0, 5, 10, 15]);
    this.initialized = false;
    this.active = false;
    this.userPaused = isReducedMotion;
    this.viewMode = 'wipe';
    this.position = 0;
    this.frameIndex = -1;
    this.animation = null;
    this.gtFrames = [];
    this.renderFrames = [];

    this.wipeWrap = document.querySelector('#seq20-wipe-wrap');
    this.sideWrap = document.querySelector('#seq20-side-wrap');
    this.stage = document.querySelector('#seq20-wipe-stage');
    this.handle = document.querySelector('#seq20-wipe-handle');
    this.wipeGt = document.querySelector('#seq20-wipe-gt');
    this.wipeRender = document.querySelector('#seq20-wipe-render');
    this.sideGt = document.querySelector('#seq20-side-gt');
    this.sideRender = document.querySelector('#seq20-side-render');
    this.playBtn = this.controls.querySelector('[data-play]');
    this.stepButtons = Array.from(this.controls.querySelectorAll('[data-step]'));
    this.slider = this.controls.querySelector('[data-seek]');
    this.readout = this.controls.querySelector('[data-position]');
    this.kindBadge = document.querySelector('#seq20-frame-kind');
    this.errorEl = document.querySelector('#seq20-error');
    this.modeButtons = Array.from(document.querySelectorAll('[data-seq20-mode]'));
    this.jumpButtons = Array.from(document.querySelectorAll('[data-seq20-jump]'));
    this.inputButtons = Array.from(document.querySelectorAll('[data-seq20-input]'));

    bindSplitWipe(this.stage, this.handle, 50);

    this.tick = (now) => {
      const pos = Math.max(0, ((now - this.startTime) * this.frameRate) / 1000);
      this.renderAt(pos % this.frameCount);
      this.animation = requestAnimationFrame(this.tick);
    };

    this.playBtn.addEventListener('click', () => {
      if (this.animation === null) {
        this.userPaused = false;
        this.play();
      } else {
        this.userPaused = true;
        this.pause();
      }
    });

    for (const stepBtn of this.stepButtons) {
      stepBtn.addEventListener('click', () => {
        this.userPaused = true;
        this.pause();
        const delta = Number(stepBtn.dataset.step);
        const next = (Math.max(0, this.frameIndex) + delta + this.frameCount) % this.frameCount;
        this.renderAt(next, true);
        this.resetClock();
      });
    }

    bindSeek(this.slider, (pos) => {
      this.renderAt(pos);
      this.resetClock();
    });

    this.modeButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.viewMode = btn.dataset.seq20Mode;
        this.modeButtons.forEach((s) => s.setAttribute('aria-pressed', String(s === btn)));
        this.wipeWrap.hidden = this.viewMode !== 'wipe';
        this.sideWrap.hidden = this.viewMode !== 'side';
      });
    });

    [...this.jumpButtons, ...this.inputButtons].forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = Number(btn.dataset.seq20Jump ?? btn.dataset.seq20Input);
        if (!Number.isFinite(target)) return;
        this.userPaused = true;
        this.pause();
        this.renderAt(target, true);
        this.resetClock();
      });
    });

    setSliderProgress(this.slider);
  }

  async ensureLoaded() {
    if (this.initialized) return;
    this.initialized = true;
    if (this.errorEl) this.errorEl.hidden = true;

    const loadImg = (src) =>
      new Promise((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = () => reject(new Error(`Failed to load ${src}`));
        im.src = src;
      });

    try {
      const indices = Array.from({ length: this.frameCount }, (_, i) => i);
      const [gts, renders] = await Promise.all([
        Promise.all(indices.map((i) => loadImg(`./assets/frames/${formatFrame(i)}-gt.webp`))),
        Promise.all(indices.map((i) => loadImg(`./assets/frames/${formatFrame(i)}-render.webp`))),
      ]);
      this.gtFrames = gts;
      this.renderFrames = renders;

      this.playBtn.disabled = false;
      this.slider.disabled = false;
      this.stepButtons.forEach((b) => { b.disabled = false; });
      this.renderAt(7, true); // Start on held-out frame 07 for immediate visual contrast
      if (this.active && !this.userPaused && !isReducedMotion) {
        this.play();
      } else {
        showPlaying(this.playBtn, false);
      }
    } catch {
      this.initialized = false;
      if (this.errorEl) this.errorEl.hidden = false;
    }
  }

  setTabActive(isActive) {
    this.active = isActive;
    if (isActive) {
      if (!this.initialized) {
        void this.ensureLoaded();
      } else if (!this.userPaused && !isReducedMotion) {
        this.play();
      }
    } else {
      this.pause();
    }
  }

  resetClock() {
    this.startTime = performance.now() - (this.position / this.frameRate) * 1000;
  }

  play() {
    if (this.animation !== null || !this.gtFrames.length) return;
    this.resetClock();
    showPlaying(this.playBtn, true);
    this.animation = requestAnimationFrame(this.tick);
  }

  pause() {
    cancelAnimationFrame(this.animation);
    this.animation = null;
    showPlaying(this.playBtn, false);
  }

  renderAt(pos, force = false) {
    this.position = pos;
    this.slider.valueAsNumber = pos;
    setSliderProgress(this.slider);

    const idx = Math.min(this.frameCount - 1, Math.floor(pos));
    if (!force && idx === this.frameIndex) return;
    this.frameIndex = idx;

    const gt = this.gtFrames[idx];
    const pred = this.renderFrames[idx];
    if (gt && pred) {
      const f = formatFrame(idx);
      this.wipeGt.src = gt.src;
      this.wipeRender.src = pred.src;
      this.sideGt.src = gt.src;
      this.sideRender.src = pred.src;
      this.wipeGt.alt = `Frame ${f} · Ground Truth (Reference)`;
      this.wipeRender.alt = `Frame ${f} · DTGT (Ours)`;
      this.sideGt.alt = `Frame ${f} · Ground Truth (Reference)`;
      this.sideRender.alt = `Frame ${f} · DTGT (Ours)`;
    }

    const padded = formatFrame(idx);
    const isInput = this.inputFrames.has(idx);
    this.readout.value = `Frame ${padded} / 19`;
    this.slider.setAttribute('aria-valuetext', `Frame ${padded} of 19, ${isInput ? 'Input Frame' : 'Held-Out Target'}`);
    if (this.kindBadge) {
      this.kindBadge.textContent = isInput ? 'Input Frame' : 'Held-Out Target';
      this.kindBadge.classList.toggle('is-input-frame', isInput);
    }

    this.jumpButtons.forEach((btn) => {
      btn.setAttribute('aria-pressed', String(Number(btn.dataset.seq20Jump) === idx));
    });
    this.inputButtons.forEach((btn) => {
      btn.setAttribute('aria-pressed', String(Number(btn.dataset.seq20Input) === idx));
    });
  }
}

/* ============================================================
   Section 5C: Preserved Scene 17 12-Frame Baseline Comparison
   ============================================================ */
const interpolationFrames = [1, 2, 3, 4, 6, 7, 8, 9, 11, 12, 13, 14];
const BASELINE_LABELS = {
  tapip3d: 'DGGT + TAPIP3D',
  rife: 'DGGT + RIFE',
};

class ComparisonPlayback {
  constructor(controls) {
    if (!controls) return;
    this.controls = controls;
    this.baselineButtons = Array.from(document.querySelectorAll('[data-baseline]'));
    this.viewModeButtons = Array.from(document.querySelectorAll('[data-view-mode]'));
    this.sideContainer = document.querySelector('#comparison-side');
    this.wipeContainer = document.querySelector('#comparison-wipe');
    this.baselineCaption = document.querySelector('#baseline-caption');
    this.error = document.querySelector('#comparison-error');
    this.slider = controls.querySelector('[data-seek]');
    this.button = controls.querySelector('[data-play]');
    this.stepButtons = Array.from(controls.querySelectorAll('[data-step]'));
    this.readout = controls.querySelector('[data-position]');
    this.frameRate = Number(controls.dataset.frameRate || 5);

    this.slots = ['compare-reference', 'compare-baseline', 'compare-physir'].map((id) => ({
      id,
      container: document.getElementById(id).parentElement,
    }));

    this.wipeStage = document.querySelector('#wipe-stage');
    this.wipeHandle = document.querySelector('#wipe-handle');
    this.wipeLeftImg = document.querySelector('#wipe-left-img');
    this.wipeRightImg = document.querySelector('#wipe-right-img');
    this.wipeLeftBadge = document.querySelector('#wipe-left-badge');
    this.wipeRightBadge = document.querySelector('#wipe-right-badge');
    this.wipeLeftSelect = document.querySelector('#wipe-left-select');
    this.wipeRightSelect = document.querySelector('#wipe-right-select');

    this.initialized = false;
    this.active = false;
    this.userPaused = isReducedMotion;
    this.position = 0;
    this.frameIndex = 0;
    this.animation = null;
    this.singleFrames = new Map();
    this.frameSets = new Map();
    this.selection = 0;
    this.selectedBaseline = 'tapip3d';
    this.activeBaseline = null;
    this.viewMode = 'side';

    bindSplitWipe(this.wipeStage, this.wipeHandle, 50);

    this.tick = (now) => {
      const position = Math.max(0, ((now - this.startTime) * this.frameRate) / 1000);
      this.renderAt(position % interpolationFrames.length);
      this.animation = requestAnimationFrame(this.tick);
    };

    this.button.addEventListener('click', () => {
      if (this.animation === null) {
        this.userPaused = false;
        this.play();
      } else {
        this.userPaused = true;
        this.pause();
      }
    });

    for (const stepButton of this.stepButtons) {
      stepButton.addEventListener('click', () => {
        this.userPaused = true;
        this.pause();
        const delta = Number(stepButton.dataset.step);
        const total = interpolationFrames.length;
        const current = Math.floor(this.position);
        const next = (current + delta + total) % total;
        this.renderAt(next, true);
        this.resetClock();
      });
    }

    bindSeek(this.slider, (position) => {
      this.renderAt(position);
      this.resetClock();
    });

    for (const button of this.baselineButtons) {
      button.addEventListener('click', () => {
        const nextMethod = button.dataset.baseline;
        if (nextMethod === this.selectedBaseline) return;
        this.selectedBaseline = nextMethod;
        for (const sibling of this.baselineButtons) {
          sibling.setAttribute('aria-pressed', String(sibling === button));
        }
        void this.selectBaseline(nextMethod);
      });
    }

    for (const button of this.viewModeButtons) {
      button.addEventListener('click', () => this.setViewMode(button.dataset.viewMode));
    }

    this.wipeLeftSelect.addEventListener('change', () => this.renderWipeFrame(this.frameIndex));
    this.wipeRightSelect.addEventListener('change', () => this.renderWipeFrame(this.frameIndex));
    setSliderProgress(this.slider);
  }

  setTabActive(isActive) {
    this.active = isActive;
    if (isActive) {
      if (!this.initialized) {
        this.initialized = true;
        void this.initProgressive();
      } else if (!this.userPaused && !isReducedMotion) {
        this.play();
      }
    } else {
      this.pause();
    }
  }

  loadSingleFrame(folder, frameNumber) {
    const key = `${folder}/${frameNumber}`;
    if (!this.singleFrames.has(key)) {
      const promise = (async () => {
        const image = new Image();
        const file = String(frameNumber).padStart(5, '0');
        image.src = `./assets/compare/${folder}/${file}.png`;
        await image.decode();
        return image;
      })().catch((error) => {
        this.singleFrames.delete(key);
        throw error;
      });
      this.singleFrames.set(key, promise);
    }
    return this.singleFrames.get(key);
  }

  loadFrames(folder) {
    if (!this.frameSets.has(folder)) {
      const load = Promise.all(
        interpolationFrames.map((frame) => this.loadSingleFrame(folder, frame)),
      ).catch((error) => {
        this.frameSets.delete(folder);
        throw error;
      });
      this.frameSets.set(folder, load);
    }
    return this.frameSets.get(folder);
  }

  async initProgressive() {
    this.error.hidden = true;
    try {
      const firstFrame = interpolationFrames[0];
      const initialImages = await Promise.all([
        this.loadSingleFrame('reference', firstFrame),
        this.loadSingleFrame('tapip3d', firstFrame),
        this.loadSingleFrame('physir', firstFrame),
      ]);
      this.frames = initialImages.map((img) => [img]);
      this.labels = ['Reference · Ground Truth', `Baseline · ${BASELINE_LABELS.tapip3d}`, 'Baseline · PhysIR (Default TI)'];
      this.activeBaseline = 'tapip3d';
      this.renderAt(0, true);

      await this.selectBaseline('tapip3d', true);

      const preloadRife = () => {
        void this.loadFrames('rife').catch(() => {});
      };
      if ('requestIdleCallback' in window) {
        window.requestIdleCallback(preloadRife, { timeout: 1500 });
      } else {
        setTimeout(preloadRife, 900);
      }
    } catch {
      const label = this.button.querySelector('[data-play-label]');
      if (label) label.textContent = 'Unavailable';
      this.error.hidden = false;
    }
  }

  async selectBaseline(method, isInitial = false) {
    const selection = ++this.selection;
    const label = BASELINE_LABELS[method];
    this.error.hidden = true;

    try {
      const frames = await Promise.all(['reference', method, 'physir'].map((folder) => this.loadFrames(folder)));
      if (selection !== this.selection) return;

      this.activeBaseline = method;
      this.frames = frames;
      this.labels = ['Reference · Ground Truth', `Baseline · ${label}`, 'Baseline · PhysIR (Default TI)'];
      this.baselineCaption.textContent = label;
      this.updateDggtSelectLabels(label);
      this.renderAt(this.position, true);

      if (isInitial) {
        this.slider.disabled = false;
        this.button.disabled = false;
        for (const stepButton of this.stepButtons) stepButton.disabled = false;
        if (this.active && !this.userPaused && !isReducedMotion) {
          this.play();
        } else {
          showPlaying(this.button, false);
        }
      }
    } catch {
      if (selection !== this.selection) return;
      if (this.activeBaseline) {
        this.selectedBaseline = this.activeBaseline;
        for (const sibling of this.baselineButtons) {
          sibling.setAttribute('aria-pressed', String(sibling.dataset.baseline === this.activeBaseline));
        }
      } else {
        showPlaying(this.button, false);
      }
      this.error.hidden = false;
    }
  }

  updateDggtSelectLabels(label) {
    for (const select of [this.wipeLeftSelect, this.wipeRightSelect]) {
      const dggtOption = select.querySelector('option[value="dggt"]');
      if (dggtOption) dggtOption.textContent = `${label} (Baseline)`;
    }
  }

  setViewMode(mode) {
    if (mode !== 'side' && mode !== 'wipe') return;
    this.viewMode = mode;
    for (const button of this.viewModeButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.viewMode === mode));
    }
    this.sideContainer.hidden = mode !== 'side';
    this.wipeContainer.hidden = mode !== 'wipe';
    this.renderWipeFrame(this.frameIndex);
  }

  resolveLayerImage(choice, index) {
    const paneIndex = choice === 'reference' ? 0 : choice === 'dggt' ? 1 : 2;
    const set = this.frames?.[paneIndex];
    const image = set?.[index] || set?.[0];
    return {
      src: image?.src || '',
      label: this.labels?.[paneIndex] || '',
    };
  }

  renderWipeFrame(index) {
    if (!this.frames) return;
    const left = this.resolveLayerImage(this.wipeLeftSelect.value, index);
    const right = this.resolveLayerImage(this.wipeRightSelect.value, index);
    const frameLabel = `Frame ${formatFrame(interpolationFrames[index])}`;

    if (left.src && this.wipeLeftImg.src !== left.src) this.wipeLeftImg.src = left.src;
    if (right.src && this.wipeRightImg.src !== right.src) this.wipeRightImg.src = right.src;

    this.wipeLeftImg.alt = `${frameLabel} left layer: ${left.label}`;
    this.wipeRightImg.alt = `${frameLabel} right layer: ${right.label}`;
    this.wipeLeftBadge.textContent = left.label;
    this.wipeRightBadge.textContent = right.label;
  }

  resetClock() {
    this.startTime = performance.now() - (this.position / this.frameRate) * 1000;
  }

  play() {
    if (this.animation !== null || !this.frames) return;
    this.resetClock();
    showPlaying(this.button, true);
    this.animation = requestAnimationFrame(this.tick);
  }

  pause() {
    cancelAnimationFrame(this.animation);
    this.animation = null;
    showPlaying(this.button, false);
  }

  renderAt(position, methodChanged = false) {
    this.position = position;
    this.slider.valueAsNumber = position;
    setSliderProgress(this.slider);

    const maxAvailable = (this.frames?.[0]?.length || 1) - 1;
    const index = Math.min(maxAvailable, Math.floor(position));
    if (!methodChanged && index === this.frameIndex) return;

    this.frameIndex = index;
    const frameNum = formatFrame(interpolationFrames[index]);
    const readoutText = `Frame ${frameNum} · ${index + 1}/${interpolationFrames.length}`;
    this.readout.value = readoutText;
    this.slider.setAttribute('aria-valuetext', readoutText);

    this.slots.forEach(({ id, container }, pane) => {
      const image = this.frames[pane][index];
      if (!image) return;
      image.id = id;
      image.alt = `Frame ${frameNum} · ${this.labels[pane]}`;
      container.replaceChildren(image);
    });

    this.renderWipeFrame(index);
  }
}

/* ============================================================
   Initialize All Interactive Sections
   ============================================================ */
new MultiMethodRenderComparison();
const seq20Playback = new Sequence20Playback();
const comparisonPlayback = new ComparisonPlayback(document.querySelector('#comparison-controls'));

initTabGroup('[data-comp-tab]', '[data-comp-panel]', 'compTab', 'compPanel', (key) => {
  seq20Playback?.setTabActive?.(key === 'seq20');
  comparisonPlayback?.setTabActive?.(key === 'scene17');
});

initTabGroup('[data-result-tab]', '[data-result-panel]', 'resultTab', 'resultPanel');
initTabGroup('[data-dataset-tab]', '[data-dataset-panel]', 'datasetTab', 'datasetPanel');

/* Preserved Scene 17 Motion Masks & Approximate 3D Preview */
const canvas = document.querySelector('#point-cloud');
const sourceVideo = document.querySelector('#source-video');
const presetButtons = Array.from(document.querySelectorAll('[data-preset]'));
const layerButtons = Array.from(document.querySelectorAll('[data-layer]'));
const resetButton = document.querySelector('#reset-view');

function syncPresetButtons(activePreset) {
  for (const button of presetButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.preset === activePreset));
  }
}

const pointCloud =
  canvas && window.demoCloud && canvas.getContext('2d', { alpha: false }) && typeof PointCloudViewer === 'function'
    ? new PointCloudViewer(canvas, window.demoCloud, {
        reducedMotion: isReducedMotion,
        onCameraChange: syncPresetButtons,
      })
    : null;

if (pointCloud) {
  for (const button of presetButtons) {
    button.addEventListener('click', () => {
      pointCloud.setPreset(button.dataset.preset);
    });
  }
  resetButton?.addEventListener('click', () => pointCloud.reset());
  for (const button of layerButtons) {
    button.addEventListener('click', () => {
      pointCloud.setLayerFilter(button.dataset.layer);
      for (const sibling of layerButtons) {
        sibling.setAttribute('aria-pressed', String(sibling === button));
      }
    });
  }
} else if (resetButton) {
  resetButton.disabled = true;
  for (const button of [...presetButtons, ...layerButtons]) button.disabled = true;
  const helpEl = document.querySelector('#cloud-help');
  if (helpEl) helpEl.textContent = '3D point cloud preview failed to initialize.';
}

let activeAnalysisTab = 'masks';
const analysisSection = document.querySelector('#analysis');

const maskPlayback = new PlaybackGroup(
  document.querySelector('#mask-controls'),
  Array.from(document.querySelectorAll('#panel-analysis-masks video')),
  document.querySelector('#mask-error'),
  () => {},
  {
    observeVisibility: true,
    observeTarget: analysisSection,
    isTabActive: () => activeAnalysisTab === 'masks',
  },
);

const reconstructionPlayback = sourceVideo
  ? new PlaybackGroup(
      document.querySelector('#reconstruction-controls'),
      [sourceVideo],
      document.querySelector('#source-error'),
      (frame) => pointCloud?.setFrame(frame),
      {
        deferAutoplay: true,
        observeVisibility: true,
        observeTarget: analysisSection,
        isTabActive: () => activeAnalysisTab === 'scene17',
      },
    )
  : null;

const analysisTabs = initTabGroup('[data-analysis-tab]', '[data-analysis-panel]', 'analysisTab', 'analysisPanel', (key) => {
  activeAnalysisTab = key;
  if (key === 'scene17') {
    pointCloud?.resize?.();
    maskPlayback?.suspend?.();
    if (!isReducedMotion) {
      if (reconstructionPlayback) reconstructionPlayback.userPaused = false;
      void reconstructionPlayback?.play?.();
    }
  } else {
    reconstructionPlayback?.suspend?.();
    if (!isReducedMotion) {
      maskPlayback.userPaused = false;
      void maskPlayback?.play?.();
    }
  }
});

function syncAnalysisHash() {
  if (!analysisTabs) return;
  if (window.location.hash === '#reconstruction') {
    const tab = document.querySelector('#tab-analysis-scene17');
    if (tab) analysisTabs.activate(tab);
  } else if (window.location.hash === '#masks') {
    const tab = document.querySelector('#tab-analysis-masks');
    if (tab) analysisTabs.activate(tab);
  }
}

syncAnalysisHash();
window.addEventListener('hashchange', syncAnalysisHash);

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    maskPlayback?.suspend?.();
    reconstructionPlayback?.suspend?.();
    seq20Playback?.pause?.();
    comparisonPlayback?.pause?.();
  } else if (!isReducedMotion) {
    if (activeAnalysisTab === 'scene17') {
      if (reconstructionPlayback && !reconstructionPlayback.userPaused) void reconstructionPlayback.play();
    } else if (!maskPlayback.userPaused) {
      void maskPlayback.play();
    }
    if (seq20Playback?.active && !seq20Playback.userPaused) seq20Playback.play();
    if (comparisonPlayback?.active && !comparisonPlayback.userPaused) comparisonPlayback.play();
  }
});

if (typeof IntersectionObserver === 'function') {
  const comparisonSection = document.querySelector('#comparison');
  if (comparisonSection) {
    new IntersectionObserver(
      (entries) => {
        const inView = entries.some((e) => e.isIntersecting);
        if (!inView) {
          seq20Playback?.pause?.();
          comparisonPlayback?.pause?.();
        } else if (!document.hidden && !isReducedMotion) {
          if (seq20Playback?.active && !seq20Playback.userPaused) seq20Playback.play();
          if (comparisonPlayback?.active && !comparisonPlayback.userPaused) comparisonPlayback.play();
        }
      },
      { threshold: 0.05 },
    ).observe(comparisonSection);
  }
}

reducedMotionQuery.addEventListener('change', (event) => {
  isReducedMotion = event.matches;
  pointCloud?.setReducedMotion?.(isReducedMotion);
  if (isReducedMotion) {
    reconstructionPlayback?.pause?.();
    maskPlayback?.pause?.();
    seq20Playback?.pause?.();
    comparisonPlayback?.pause?.();
  }
});

/* ============================================================
   Accessible High-Res Figure Lightbox (<dialog>)
   ============================================================ */
const lightbox = document.querySelector('#lightbox');
const lightboxHeader = lightbox?.querySelector('.lightbox-header');
const lightboxBody = document.querySelector('#lightbox-body');
const lightboxImg = document.querySelector('#lightbox-image');
const lightboxCaption = document.querySelector('#lightbox-caption');
const lightboxStatus = document.querySelector('#lightbox-status');
const lightboxZoom = document.querySelector('#zoom-lightbox');
const lightboxZoomLabel = document.querySelector('#zoom-lightbox-label');
const lightboxClose = document.querySelector('#close-lightbox');
const LIGHTBOX_EMPTY_SRC = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1' height='1'/%3E";
let lastEnlargeTrigger = null;
let lightboxLoadSeq = 0;

function makeLightboxPlaceholder(width, height) {
  const w = Math.max(1, Math.round(Number(width) || 1));
  const h = Math.max(1, Math.round(Number(height) || 1));
  return `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}'/%3E`;
}

if (lightbox && lightboxImg && lightboxCaption && lightboxClose) {
  const syncLightboxBounds = () => {
    if (!lightbox.open) return;
    const headerHeight = lightboxHeader ? Math.ceil(lightboxHeader.getBoundingClientRect().height) : 64;
    const maxDialogHeight = Math.floor(window.innerHeight * 0.92);
    const bodyMaxHeight = Math.max(120, maxDialogHeight - headerHeight - 2);
    lightbox.style.setProperty('--lightbox-body-max-h', `${bodyMaxHeight}px`);
  };

  const setLightboxZoom = (zoomed) => {
    lightbox.dataset.zoomed = String(zoomed);
    if (lightboxZoom) {
      lightboxZoom.setAttribute('aria-pressed', String(zoomed));
      lightboxZoom.setAttribute('aria-label', zoomed ? 'Fit diagram to viewport' : 'Zoom diagram to full size');
    }
    if (lightboxZoomLabel) {
      lightboxZoomLabel.textContent = zoomed ? 'Fit' : '100%';
    }
    if (lightboxBody) {
      lightboxBody.scrollTop = 0;
      lightboxBody.scrollLeft = 0;
    }
  };

  const toggleLightboxZoom = () => {
    if (lightbox.dataset.loading === 'true' || lightboxImg.hidden) return;
    setLightboxZoom(lightbox.dataset.zoomed !== 'true');
  };

  const showLightboxStatus = (message, isError = false) => {
    if (!lightboxStatus) return;
    lightboxStatus.textContent = message;
    lightboxStatus.classList.toggle('is-error', isError);
    lightboxStatus.hidden = false;
  };

  const hideLightboxStatus = () => {
    if (!lightboxStatus) return;
    lightboxStatus.textContent = '';
    lightboxStatus.classList.remove('is-error');
    lightboxStatus.hidden = true;
  };

  document.querySelectorAll('[data-enlarge]').forEach((trigger) => {
    trigger.addEventListener('click', () => {
      const seq = ++lightboxLoadSeq;
      lastEnlargeTrigger = trigger;
      const targetSrc = trigger.dataset.enlarge;
      const caption = trigger.dataset.caption || '';
      const sourceImg = trigger.closest('.paper-figure')?.querySelector('img');
      const intrinsicW = Number(sourceImg?.getAttribute('width')) || sourceImg?.naturalWidth || 0;
      const intrinsicH = Number(sourceImg?.getAttribute('height')) || sourceImg?.naturalHeight || 0;

      lightboxCaption.textContent = caption;
      lightboxImg.alt = caption;
      lightboxImg.hidden = false;
      setLightboxZoom(false);
      hideLightboxStatus();

      if (intrinsicW > 0) {
        lightbox.style.setProperty('--lightbox-natural-w', `${intrinsicW}px`);
      } else {
        lightbox.style.removeProperty('--lightbox-natural-w');
      }

      const sourceMatches =
        Boolean(sourceImg) &&
        sourceImg.complete &&
        sourceImg.naturalWidth > 0 &&
        new URL(sourceImg.src, window.location.href).href === new URL(targetSrc, window.location.href).href;

      if (sourceMatches) {
        lightbox.dataset.loading = 'false';
        lightboxImg.src = targetSrc;
      } else {
        lightbox.dataset.loading = 'true';
        lightboxImg.src = intrinsicW > 0 && intrinsicH > 0 ? makeLightboxPlaceholder(intrinsicW, intrinsicH) : LIGHTBOX_EMPTY_SRC;
        showLightboxStatus('Loading figure…', false);
        const preload = new Image();
        preload.onload = () => {
          if (seq !== lightboxLoadSeq) return;
          lightboxImg.src = targetSrc;
          lightbox.dataset.loading = 'false';
          hideLightboxStatus();
          if (!intrinsicW && preload.naturalWidth > 1) {
            lightbox.style.setProperty('--lightbox-natural-w', `${preload.naturalWidth}px`);
          }
          syncLightboxBounds();
        };
        preload.onerror = () => {
          if (seq !== lightboxLoadSeq) return;
          lightbox.dataset.loading = 'false';
          lightboxImg.hidden = true;
          showLightboxStatus('Failed to load enlarged figure. Reload the page or verify local media files.', true);
          syncLightboxBounds();
        };
        preload.src = targetSrc;
      }

      if (typeof lightbox.showModal === 'function') {
        lightbox.showModal();
      } else {
        lightbox.setAttribute('open', '');
      }
      syncLightboxBounds();
      requestAnimationFrame(syncLightboxBounds);
    });
  });

  lightboxZoom?.addEventListener('click', toggleLightboxZoom);
  lightboxImg.addEventListener('click', toggleLightboxZoom);
  window.addEventListener('resize', syncLightboxBounds);

  const resetLightboxState = () => {
    lightboxLoadSeq++;
    setLightboxZoom(false);
    lightbox.dataset.loading = 'false';
    lightboxImg.hidden = false;
    lightboxImg.src = LIGHTBOX_EMPTY_SRC;
    hideLightboxStatus();
  };

  const closeLightbox = () => {
    if (typeof lightbox.close === 'function') {
      lightbox.close();
    } else {
      lightbox.removeAttribute('open');
      resetLightboxState();
      lastEnlargeTrigger?.focus?.();
    }
  };

  lightboxClose.addEventListener('click', closeLightbox);
  lightbox.addEventListener('click', (event) => {
    if (event.target !== lightbox) return;
    const rect = lightbox.getBoundingClientRect();
    if (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    ) {
      closeLightbox();
    }
  });
  lightbox.addEventListener('close', () => {
    resetLightboxState();
    lastEnlargeTrigger?.focus?.();
  });
}

/* ============================================================
   BibTeX Copy & Back to Top
   ============================================================ */
const copyBibtexButton = document.querySelector('#copy-bibtex');
const copyStatus = document.querySelector('#copy-status');

function fallbackCopyText(text) {
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  const ok = document.execCommand('copy');
  document.body.removeChild(area);
  return ok;
}

copyBibtexButton?.addEventListener('click', async () => {
  const entry = document.querySelector('#bibtex-entry')?.textContent.trim() || '';
  let copied = false;
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(entry);
      copied = true;
    } catch {
      copied = fallbackCopyText(entry);
    }
  } else {
    copied = fallbackCopyText(entry);
  }
  if (copyStatus) {
    copyStatus.textContent = copied
      ? 'Copied BibTeX entry to clipboard.'
      : 'Unable to access clipboard automatically; select and copy the citation block manually.';
    copyStatus.hidden = false;
  }
});

const backToTopLink = document.querySelector('#back-to-top');
backToTopLink?.addEventListener('click', (event) => {
  event.preventDefault();
  window.scrollTo({
    top: 0,
    behavior: isReducedMotion ? 'auto' : 'smooth',
  });
});
