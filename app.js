'use strict';

const formatFrame = (frame) => String(frame).padStart(2, '0');
const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

/* ============================================================
   Split-Wipe Curtain Controller
   ============================================================ */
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

/* ============================================================
   Accessible Searchable Tabs (hidden="until-found" + beforematch)
   ============================================================ */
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
      const isMatch = panel.dataset[dataPanelAttr] === key;
      if (isMatch) {
        panel.removeAttribute('hidden');
      } else {
        // Browsers without hidden="until-found" automatically fall back to boolean hidden
        panel.hidden = 'until-found';
      }
    }
    if (typeof targetTab.scrollIntoView === 'function') {
      targetTab.scrollIntoView({ block: 'nearest', inline: 'nearest', container: 'nearest' });
    }
    if (focusTab) targetTab.focus();
    onActivate(key);
    window.__syncScrollFades?.();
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

  // Sync active tab when browser Find-in-Page matches text inside a hidden="until-found" panel
  panels.forEach((panel) => {
    panel.addEventListener('beforematch', () => {
      const key = panel.dataset[dataPanelAttr];
      const matchTab = tabs.find((t) => t.dataset[dataTabAttr] === key);
      if (matchTab) activate(matchTab, false);
    });
  });

  return { activate };
}

/* ============================================================
   Authentic 256-Entry Matplotlib Magma LUT for Live Error Maps
   ============================================================ */
const MAGMA_STOPS = [
  [0.0, 0, 0, 4],
  [0.14, 28, 16, 68],
  [0.29, 79, 18, 123],
  [0.43, 129, 37, 129],
  [0.57, 181, 54, 122],
  [0.71, 229, 80, 100],
  [0.86, 251, 135, 97],
  [0.95, 254, 194, 135],
  [1.0, 252, 253, 191],
];

const MAGMA_LUT = (() => {
  const lut = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i += 1) {
    const t = i / 255;
    let s0 = MAGMA_STOPS[0];
    let s1 = MAGMA_STOPS[MAGMA_STOPS.length - 1];
    for (let k = 0; k < MAGMA_STOPS.length - 1; k += 1) {
      if (t >= MAGMA_STOPS[k][0] && t <= MAGMA_STOPS[k + 1][0]) {
        s0 = MAGMA_STOPS[k];
        s1 = MAGMA_STOPS[k + 1];
        break;
      }
    }
    const span = Math.max(1e-6, s1[0] - s0[0]);
    const u = (t - s0[0]) / span;
    lut[i * 3] = Math.round(s0[1] + (s1[1] - s0[1]) * u);
    lut[i * 3 + 1] = Math.round(s0[2] + (s1[2] - s0[2]) * u);
    lut[i * 3 + 2] = Math.round(s0[3] + (s1[3] - s0[3]) * u);
  }
  return lut;
})();

/* ============================================================
   Section 4: Novel-View Synthesis (5 Collaborator Cases × 6 Methods)
   Split Wipe + Live Magma Absolute Error Map (|Pred - GT|)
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

const RENDER_CASE_DIMS = {
  1: [518, 294],
  2: [518, 294],
  3: [518, 350],
  4: [518, 350],
  5: [518, 420],
};

// Aligned strictly with collaborator render-comparison.js methods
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
    this.layoutEl = document.querySelector('#render-wipe-layout');
    this.modeButtons = Array.from(document.querySelectorAll('[data-render-mode]'));
    this.modeWipeEl = document.querySelector('#render-mode-wipe');
    this.modeErrorEl = document.querySelector('#render-mode-error');
    this.stage = document.querySelector('#render-wipe-stage');
    this.handle = document.querySelector('#render-wipe-handle');
    this.gtImg = document.querySelector('#render-gt-img');
    this.predImg = document.querySelector('#render-pred-img');
    this.errGtImg = document.querySelector('#render-err-gt');
    this.errPredImg = document.querySelector('#render-err-pred');
    this.errFrames = Array.from(document.querySelectorAll('#render-mode-error .still-frame'));
    this.errPredCard = document.querySelector('#render-err-pred-card');
    this.errPredTitle = document.querySelector('#render-err-pred-title');
    this.errPredRole = document.querySelector('#render-err-pred-role');
    this.errCanvas = document.querySelector('#render-error-canvas');
    this.errMaeReadout = document.querySelector('#render-mae-readout');
    this.errNote = document.querySelector('#render-error-note');
    this.rightBadge = document.querySelector('#render-right-badge');
    this.caseLabel = document.querySelector('#render-case-label');
    this.psnrList = document.querySelector('#render-psnr-list');
    this.marginNote = document.querySelector('#render-margin-note');
    this.statusEl = document.querySelector('#render-status');
    this.errorEl = document.querySelector('#render-error');

    this.cases = RENDER_FALLBACK_CASES;
    this.caseIndex = 0;
    this.method = 'DTGT';
    this.viewMode = 'wipe';
    this.reqSeq = 0;
    this.imageCache = new Map();
    this.scratchA = document.createElement('canvas');
    this.scratchB = document.createElement('canvas');
    this.lastLoadedPair = null;

    bindSplitWipe(this.stage, this.handle, 50);

    this.modeButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextMode = btn.dataset.renderMode;
        if (nextMode === this.viewMode) return;
        this.viewMode = nextMode;
        if (this.layoutEl) this.layoutEl.dataset.mode = nextMode;
        this.modeButtons.forEach((s) => s.setAttribute('aria-pressed', String(s === btn)));
        if (this.modeWipeEl) this.modeWipeEl.hidden = nextMode !== 'wipe';
        if (this.modeErrorEl) this.modeErrorEl.hidden = nextMode !== 'error';
        if (nextMode === 'error' && this.lastLoadedPair) {
          this.renderErrorMap(this.lastLoadedPair.gt, this.lastLoadedPair.pred);
        }
      });
    });

    // Populate selectors immediately from embedded fallback metadata so controls are ready without layout flash
    this.renderSelectors();
    void this.init();
  }

  async init() {
    let manifestUpdated = false;
    if (window.location.protocol !== 'file:') {
      try {
        const res = await fetch('./assets/render-comparison/manifest.json');
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.cases) && data.cases.length > 0) {
            this.cases = data.cases;
            manifestUpdated = true;
          }
        }
      } catch {
        // Fallback metadata already populated
      }
    }

    if (manifestUpdated) this.renderSelectors();
    await this.update();
  }

  formatSceneName(c, idx) {
    const raw = String(c.original_scene || '').replace(/^scene/i, '');
    const padded = /^\d+$/.test(raw) ? raw.padStart(2, '0') : raw;
    return `demo_${idx + 1} · ${c.dataset} Scene ${padded}`;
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
      const [dimW, dimH] = RENDER_CASE_DIMS[c.id] || [518, 350];
      img.src = `./${c.images.gt}`;
      img.width = dimW;
      img.height = dimH;
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';

      const title = document.createElement('span');
      title.className = 'thumb-title';
      const shortDs = c.dataset === 'DUT-VTUAV' ? 'DUT' : c.dataset === 'Dynamic_LTR' ? 'LTR' : 'FLIR';
      const raw = String(c.original_scene || '').replace(/^scene/i, '');
      const padded = /^\d+$/.test(raw) ? raw.padStart(2, '0') : raw;
      title.textContent = `demo_${idx + 1} · ${shortDs} ${padded}`;

      const sub = document.createElement('span');
      sub.className = 'thumb-meta';
      sub.textContent = `Held-out f${formatFrame(c.frame)}`;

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
    window.__syncScrollFades?.();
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

  renderErrorMap(gtImg, predImg) {
    if (!this.errCanvas || !gtImg || !predImg) return;
    const w = gtImg.naturalWidth || 518;
    const h = gtImg.naturalHeight || 350;
    this.errCanvas.width = w;
    this.errCanvas.height = h;
    const outCtx = this.errCanvas.getContext('2d');
    if (!outCtx) return;

    try {
      this.scratchA.width = w;
      this.scratchA.height = h;
      this.scratchB.width = w;
      this.scratchB.height = h;
      const ctxA = this.scratchA.getContext('2d', { willReadFrequently: true });
      const ctxB = this.scratchB.getContext('2d', { willReadFrequently: true });
      ctxA.drawImage(gtImg, 0, 0, w, h);
      ctxB.drawImage(predImg, 0, 0, w, h);

      const dataA = ctxA.getImageData(0, 0, w, h).data;
      const dataB = ctxB.getImageData(0, 0, w, h).data;
      const out = outCtx.createImageData(w, h);
      const dst = out.data;

      // Fixed shared scale across all 6 methods: 0..64 intensity error -> 0..255 Magma LUT
      const SCALE = 255 / 64;
      let sumErr = 0;
      const pixels = w * h;
      for (let i = 0; i < dataA.length; i += 4) {
        const diff = (
          Math.abs(dataA[i] - dataB[i]) +
          Math.abs(dataA[i + 1] - dataB[i + 1]) +
          Math.abs(dataA[i + 2] - dataB[i + 2])
        ) / 3;
        sumErr += diff;
        const idx = Math.min(255, Math.round(diff * SCALE)) * 3;
        dst[i] = MAGMA_LUT[idx];
        dst[i + 1] = MAGMA_LUT[idx + 1];
        dst[i + 2] = MAGMA_LUT[idx + 2];
        dst[i + 3] = 255;
      }

      outCtx.putImageData(out, 0, 0);
      const mae = sumErr / Math.max(1, pixels);
      if (this.errMaeReadout) this.errMaeReadout.textContent = `MAE ${mae.toFixed(2)} / 255`;
      if (this.errNote) this.errNote.hidden = true;
    } catch {
      outCtx.fillStyle = '#0D1720';
      outCtx.fillRect(0, 0, w, h);
      if (this.errMaeReadout) this.errMaeReadout.textContent = 'HTTP required';
      if (this.errNote) {
        this.errNote.textContent = 'Live pixel-wise error map computation requires serving over HTTP (e.g., python -m http.server or GitHub Pages); Split Wipe works offline.';
        this.errNote.hidden = false;
      }
    }
  }

  renderPsnrTable(c) {
    if (!this.psnrList) return;
    const psnrs = c.full_image_psnr || {};
    const vals = RENDER_METHODS.map((m) => psnrs[m.key]).filter((v) => Number.isFinite(v));
    const minVal = vals.length ? Math.min(...vals) : 15;
    const maxVal = vals.length ? Math.max(...vals) : 40;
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

      const pct = Number.isFinite(val) && maxVal > minVal
        ? 22 + ((val - minVal) / (maxVal - minVal)) * 78
        : 100;
      btn.style.setProperty('--bar-pct', `${pct.toFixed(1)}%`);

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

      this.lastLoadedPair = { gt: gtLoaded, pred: predLoaded };
      const natW = gtLoaded.naturalWidth || 518;
      const natH = gtLoaded.naturalHeight || 294;
      const ratio = `${natW} / ${natH}`;

      this.gtImg.width = natW;
      this.gtImg.height = natH;
      this.predImg.width = natW;
      this.predImg.height = natH;
      this.gtImg.src = gtLoaded.src;
      this.predImg.src = predLoaded.src;
      this.stage.style.aspectRatio = ratio;

      this.errFrames.forEach((frame) => {
        frame.style.aspectRatio = ratio;
      });
      if (this.errGtImg) {
        this.errGtImg.width = natW;
        this.errGtImg.height = natH;
        this.errGtImg.src = gtLoaded.src;
      }
      if (this.errPredImg) {
        this.errPredImg.width = natW;
        this.errPredImg.height = natH;
        this.errPredImg.src = predLoaded.src;
      }
      if (this.errPredTitle) this.errPredTitle.textContent = meta.label.replace(' (Ours)', '');
      if (this.errPredRole) {
        this.errPredRole.textContent = meta.role;
        this.errPredRole.className = `role-badge ${this.method === 'DTGT' ? 'is-ours-badge' : 'is-baseline'}`;
      }
      if (this.errPredCard) {
        this.errPredCard.classList.toggle('is-ours-panel', this.method === 'DTGT');
      }

      const sceneText = `${this.formatSceneName(c, this.caseIndex)} · Frame ${formatFrame(c.frame)}`;
      this.gtImg.alt = `${sceneText} · Reference Ground Truth`;
      this.predImg.alt = `${sceneText} · ${meta.label}`;
      if (this.errGtImg) this.errGtImg.alt = this.gtImg.alt;
      if (this.errPredImg) this.errPredImg.alt = this.predImg.alt;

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
      if (this.viewMode === 'error') {
        this.renderErrorMap(gtLoaded, predLoaded);
      }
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
   Interactive SVG Pareto Chart Readout (Table 2)
   ============================================================ */
function initParetoChart() {
  const readout = document.querySelector('#pareto-readout');
  const points = Array.from(document.querySelectorAll('[data-chart-method]'));
  if (!readout || points.length === 0) return;

  const selectPoint = (target) => {
    points.forEach((pt) => {
      const active = pt === target;
      pt.classList.toggle('is-active', active);
      pt.setAttribute('aria-pressed', String(active));
    });
    const info = target.getAttribute('data-chart-info');
    if (info) readout.textContent = info;
  };

  points.forEach((pt) => {
    pt.addEventListener('pointerenter', () => selectPoint(pt));
    pt.addEventListener('focus', () => selectPoint(pt));
    pt.addEventListener('click', () => selectPoint(pt));
    pt.addEventListener('keydown', (event) => {
      if (!event.isComposing && event.key === 'Enter') {
        event.preventDefault();
        selectPoint(pt);
      } else if (event.key === ' ') {
        event.preventDefault();
      }
    });
    pt.addEventListener('keyup', (event) => {
      if (event.key === ' ') selectPoint(pt);
    });
  });
}

/* ============================================================
   Modern Scroll Enhancements + Fallbacks
   - Native CSS scroll-target-group Scrollspy + IntersectionObserver fallback
   - CSS Scroll Progress Bar fallback
   - Horizontal Fade-Edge IntersectionObserver fallback
   ============================================================ */
function initScrollEnhancements() {
  const navLinks = Array.from(document.querySelectorAll('.top-nav a[href^="#"]'));
  const sections = navLinks
    .map((link) => document.querySelector(link.getAttribute('href')))
    .filter(Boolean);

  if (CSS.supports('scroll-target-group', 'auto')) {
    const syncAriaCurrent = () => {
      const active = document.querySelector('.top-nav a:target-current');
      navLinks.forEach((link) => {
        if (link === active) link.setAttribute('aria-current', 'true');
        else link.removeAttribute('aria-current');
      });
    };
    syncAriaCurrent();
    document.addEventListener('scrollend', syncAriaCurrent, { passive: true });
  } else if (sections.length > 0 && typeof IntersectionObserver === 'function') {
    const activateNav = (id) => {
      navLinks.forEach((link) => {
        const isActive = link.getAttribute('href') === id;
        link.classList.toggle('target-current', isActive);
        if (isActive) link.setAttribute('aria-current', 'true');
        else link.removeAttribute('aria-current');
      });
    };
    const observer = new IntersectionObserver(
      (entries) => {
        const visibleEntry = entries.find((e) => e.isIntersecting);
        if (!visibleEntry) return;
        activateNav(`#${visibleEntry.target.id}`);
      },
      { rootMargin: '-28% 0px -60% 0px', threshold: 0 },
    );
    sections.forEach((sec) => observer.observe(sec));

    const lastSection = sections[sections.length - 1];
    let bottomTick = false;
    window.addEventListener('scroll', () => {
      if (bottomTick) return;
      bottomTick = true;
      requestAnimationFrame(() => {
        bottomTick = false;
        const nearBottom = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 24;
        if (nearBottom && lastSection) activateNav(`#${lastSection.id}`);
      });
    }, { passive: true });
  }

  // Fallback for reading progress bar when CSS scroll-driven animations are unsupported
  if (!CSS.supports('animation-timeline', 'scroll()') && !reducedMotionQuery.matches) {
    const bar = document.querySelector('#scroll-progress');
    if (bar) {
      let ticking = false;
      const updateBar = () => {
        ticking = false;
        const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
        const ratio = Math.max(0, Math.min(1, window.scrollY / maxScroll));
        bar.style.setProperty('--scroll-progress', ratio.toFixed(4));
      };
      window.addEventListener('scroll', () => {
        if (!ticking) {
          ticking = true;
          requestAnimationFrame(updateBar);
        }
      }, { passive: true });
      updateBar();
    }
  }

  // Fallback for horizontal scroller edge fades when scroll-driven animations are unsupported
  const updateScrollerFade = (scroller) => {
    const maxScroll = scroller.scrollWidth - scroller.clientWidth;
    const hasOverflow = maxScroll > 2;
    scroller.classList.toggle('more-start', hasOverflow && scroller.scrollLeft > 2);
    scroller.classList.toggle('more-end', hasOverflow && scroller.scrollLeft < maxScroll - 2);
  };

  const syncTableScroll = (scroller) => {
    scroller.classList.toggle('is-scrolled-x', scroller.scrollLeft > 2);
  };

  const scrollerFades = Array.from(document.querySelectorAll('.scroller-fade'));
  const tableScrollers = Array.from(document.querySelectorAll('.table-scroll'));
  const supportsScrollTimeline = CSS.supports('animation-timeline', 'scroll()');

  if (!supportsScrollTimeline) {
    scrollerFades.forEach((scroller) => {
      scroller.addEventListener('scroll', () => updateScrollerFade(scroller), { passive: true });
      if (typeof ResizeObserver === 'function') {
        new ResizeObserver(() => updateScrollerFade(scroller)).observe(scroller);
      }
      updateScrollerFade(scroller);
    });
  }

  tableScrollers.forEach((scroller) => {
    scroller.addEventListener('scroll', () => syncTableScroll(scroller), { passive: true });
    if (typeof ResizeObserver === 'function') {
      new ResizeObserver(() => syncTableScroll(scroller)).observe(scroller);
    }
    syncTableScroll(scroller);
  });

  window.__syncScrollFades = () => {
    if (!supportsScrollTimeline) scrollerFades.forEach(updateScrollerFade);
    tableScrollers.forEach(syncTableScroll);
  };
}

/* ============================================================
   Accessible High-Res Figure Lightbox (<dialog closedby="any">)
   Includes:
   - Pointerdown+pointerup light-dismiss fallback when closedby is unsupported
   - Top-layer discrete display/overlay exit animation fallback
   - Instant cached opening, stale-load guard, and 100% vector zoom
   ============================================================ */
let supportsDisplayTransition;
function canTransitionDisplay() {
  if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
  if (!window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = 'none';
  supportsDisplayTransition = getComputedStyle(probe).display === 'block';
  probe.remove();
  return supportsDisplayTransition;
}

function supportsTopLayerExit() {
  return Boolean(window.CSS?.supports?.('overlay', 'auto')) && canTransitionDisplay();
}

function initLightbox() {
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

  if (!lightbox || !lightboxImg || !lightboxCaption || !lightboxClose) return;

  let lightboxLoadSeq = 0;

  const makePlaceholder = (width, height) => {
    const w = Math.max(1, Math.round(Number(width) || 1));
    const h = Math.max(1, Math.round(Number(height) || 1));
    return `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}'/%3E`;
  };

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

  const resetLightboxState = () => {
    lightboxLoadSeq += 1;
    lightbox.removeAttribute('data-closing');
    setLightboxZoom(false);
    lightbox.dataset.loading = 'false';
    lightboxImg.hidden = false;
    lightboxImg.src = LIGHTBOX_EMPTY_SRC;
    hideLightboxStatus();
  };

  const closeTopLayer = async () => {
    if (!lightbox.open) return;
    if (typeof lightbox.close !== 'function') {
      lightbox.removeAttribute('open');
      resetLightboxState();
      return;
    }
    if (!supportsTopLayerExit()) {
      if (lightbox.hasAttribute('data-closing')) return;
      lightbox.setAttribute('data-closing', '');
      const animations = typeof lightbox.getAnimations === 'function'
        ? lightbox.getAnimations({ subtree: true })
        : [];
      if (animations.length > 0) {
        await Promise.race([
          Promise.allSettled(animations.map((a) => a.finished)),
          new Promise((r) => setTimeout(r, 400)),
        ]);
      }
      if (!lightbox.hasAttribute('data-closing')) return;
      lightbox.removeAttribute('data-closing');
    }
    lightbox.close();
  };

  document.querySelectorAll('[data-enlarge]').forEach((trigger) => {
    trigger.addEventListener('click', () => {
      const seq = ++lightboxLoadSeq;
      lightbox.removeAttribute('data-closing');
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

      if (intrinsicW > 0 && intrinsicH > 0) {
        lightboxImg.width = intrinsicW;
        lightboxImg.height = intrinsicH;
        lightbox.style.setProperty('--lightbox-natural-w', `${intrinsicW}px`);
      } else {
        lightboxImg.width = 1;
        lightboxImg.height = 1;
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
        lightboxImg.src = intrinsicW > 0 && intrinsicH > 0 ? makePlaceholder(intrinsicW, intrinsicH) : LIGHTBOX_EMPTY_SRC;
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
  lightboxClose.addEventListener('click', () => { void closeTopLayer(); });

  // Route native cancel (Esc / closedby light dismiss) through exit animation fallback when needed
  lightbox.addEventListener('cancel', (event) => {
    if (!supportsTopLayerExit()) {
      event.preventDefault();
      void closeTopLayer();
    }
  });

  // Fallback light-dismiss for browsers without native <dialog closedby="any">
  const supportsNativeClosedBy = 'closedBy' in HTMLDialogElement.prototype && lightbox.closedBy === 'any';
  if (!supportsNativeClosedBy) {
    const isOutside = (e) => {
      if (e.target !== lightbox) return false;
      const r = lightbox.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    lightbox.addEventListener('pointerdown', (e) => {
      pressedOutside = isOutside(e);
    });
    lightbox.addEventListener('pointerup', (e) => {
      if (pressedOutside && isOutside(e)) {
        pressedOutside = false;
        void closeTopLayer();
      } else {
        pressedOutside = false;
      }
    });
    lightbox.addEventListener('pointercancel', () => {
      pressedOutside = false;
    });
  }

  lightbox.addEventListener('close', () => {
    lightbox.returnValue = '';
    resetLightboxState();
  });
}

/* ============================================================
   BibTeX Copy & Back to Top
   ============================================================ */
function initBibtexCopy() {
  const copyBibtexButton = document.querySelector('#copy-bibtex');
  const copyStatus = document.querySelector('#copy-status');
  if (!copyBibtexButton) return;

  const fallbackCopyText = (text) => {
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
  };

  copyBibtexButton.addEventListener('click', async () => {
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
        ? 'BibTeX entry copied to clipboard.'
        : 'Copy unavailable. Select the BibTeX block manually.';
      copyStatus.hidden = false;
    }
    const label = copyBibtexButton.querySelector('span');
    if (copied && label) {
      label.textContent = 'Copied';
      setTimeout(() => {
        label.textContent = 'Copy BibTeX';
      }, 1800);
    }
  });
}

/* ============================================================
   Initialize All Interactive Modules
   ============================================================ */
new MultiMethodRenderComparison();
initTabGroup('[data-result-tab]', '[data-result-panel]', 'resultTab', 'resultPanel');
initTabGroup('[data-dataset-tab]', '[data-dataset-panel]', 'datasetTab', 'datasetPanel');
initTabGroup('[data-ablation-tab]', '[data-ablation-panel]', 'ablationTab', 'ablationPanel');
initParetoChart();
initScrollEnhancements();
initLightbox();
initBibtexCopy();

document.querySelector('#back-to-top')?.addEventListener('click', (event) => {
  event.preventDefault();
  window.scrollTo({ top: 0, behavior: reducedMotionQuery.matches ? 'auto' : 'smooth' });
});
