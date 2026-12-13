'use strict';

(() => {
  const root = document.querySelector('#clouds-viewer');
  if (!root) return;

  const statusEl = document.querySelector('#cloud-status');
  const errorEl = document.querySelector('#cloud-error');
  const scenesContainer = document.querySelector('#cloud-scenes');
  const filterButtons = Array.from(document.querySelectorAll('[data-cloud-filter]'));
  const viewModeButtons = Array.from(document.querySelectorAll('[data-cloud-view]'));
  const colorModeButtons = Array.from(document.querySelectorAll('[data-cloud-color]'));
  const sizeInput = document.querySelector('#cloud-size');
  const sizeOutput = document.querySelector('#cloud-size-value');
  const resetBtn = document.querySelector('#cloud-reset');
  const refCanvas = document.querySelector('#cloud-reference');
  const activeLabelEl = document.querySelector('#cloud-active-label');
  const metaDatasetEl = document.querySelector('#cloud-meta-dataset');
  const metaTargetEl = document.querySelector('#cloud-meta-target');
  const metaPointsEl = document.querySelector('#cloud-meta-points');

  const METHODS = ['anysplat', 'nopo4d', 'dggt', 'dtgt'];
  const FEATURED_KEYS = ['17', '22', '12', 'dynamic6', 'flir11'];
  const SCENE_ORDER = ['17', '22', '12', 'dynamic6', 'flir11', 'dynamic2', 'dynamic9', 'flir8', 'flir17'];
  const SCENE_META = {
    '17': { dataset: 'DUT-VTUAV', displayDataset: 'DUT-VTUAV', shortLabel: 'DUT · Scene 17', fullLabel: 'DUT-VTUAV · Scene 17' },
    '22': { dataset: 'DUT-VTUAV', displayDataset: 'DUT-VTUAV', shortLabel: 'DUT · Scene 22', fullLabel: 'DUT-VTUAV · Scene 22' },
    '12': { dataset: 'DUT-VTUAV', displayDataset: 'DUT-VTUAV', shortLabel: 'DUT · Scene 12', fullLabel: 'DUT-VTUAV · Scene 12' },
    dynamic6: { dataset: 'Dynamic-LTR', displayDataset: 'Dynamic_LTR', shortLabel: 'LTR · Scene 22', fullLabel: 'Dynamic_LTR · Scene 22' },
    flir11: { dataset: 'FLIR-ADAS', displayDataset: 'FLIR_ADAS', shortLabel: 'FLIR · Scene 11', fullLabel: 'FLIR_ADAS · Scene 11' },
    dynamic2: { dataset: 'Dynamic-LTR', displayDataset: 'Dynamic_LTR', shortLabel: 'LTR · Scene 13', fullLabel: 'Dynamic_LTR · Scene 13' },
    dynamic9: { dataset: 'Dynamic-LTR', displayDataset: 'Dynamic_LTR', shortLabel: 'LTR · Scene 26', fullLabel: 'Dynamic_LTR · Scene 26' },
    flir8: { dataset: 'FLIR-ADAS', displayDataset: 'FLIR_ADAS', shortLabel: 'FLIR · Scene 08', fullLabel: 'FLIR_ADAS · Scene 08' },
    flir17: { dataset: 'FLIR-ADAS', displayDataset: 'FLIR_ADAS', shortLabel: 'FLIR · Scene 17', fullLabel: 'FLIR_ADAS · Scene 17' },
  };

  const MAX_CACHE_SCENES = 4;
  const cacheOrder = [];
  const sceneCache = new Map();

  let manifest = null;
  let startPromise = null;
  let activeFilter = 'featured';
  let activeScene = '17';
  let activeLoadScene = null;
  let loadedScene = null;
  let detailMode = true;
  let colorMode = 1; // 1 = model color, 0 = target reference color
  let yaw = 0;
  let pitch = 0;
  let zoom = 2.6;
  let pan = [0, 0];
  let requestSeq = 0;

  const views = [];
  const referenceImg = new Image();
  referenceImg.onload = () => drawReference();

  const VERTEX_SHADER = `
    attribute vec3 position;
    attribute vec3 referenceColor;
    attribute vec3 modelColor;
    uniform vec2 rotation;
    uniform vec2 pan;
    uniform vec3 center;
    uniform vec4 projection;
    uniform float zoom;
    uniform float aspect;
    uniform float pointSize;
    uniform float colorMode;
    uniform float overview;
    uniform vec4 orbitFit;
    varying vec3 color;
    void main() {
      float cy = cos(rotation.x), sy = sin(rotation.x);
      float cp = cos(rotation.y), sp = sin(rotation.y);
      vec3 p = vec3(cy * position.x + sy * position.z, position.y, -sy * position.x + cy * position.z);
      p = vec3(p.x, cp * p.y - sp * p.z, sp * p.y + cp * p.z);
      vec3 orbit = p;
      p += center;
      float d = -p.z;
      gl_Position = vec4(
        (projection.x * p.x + projection.z * d) * zoom + pan.x * d / aspect,
        (projection.y * p.y + projection.w * d) * zoom + pan.y * d,
        1.00002 * d - 0.002,
        d
      );
      if (overview > 0.5) {
        gl_Position = vec4(
          ((orbit.x - orbitFit.x) * orbitFit.z * zoom + pan.x) / aspect,
          (orbit.y - orbitFit.y) * orbitFit.z * zoom + pan.y,
          -orbit.z / orbitFit.w,
          1.0
        );
      }
      gl_PointSize = pointSize;
      color = mix(referenceColor, modelColor, colorMode);
    }
  `;

  const FRAGMENT_SHADER = `
    precision mediump float;
    varying vec3 color;
    void main() {
      vec2 p = gl_PointCoord - 0.5;
      if (dot(p, p) > 0.25) discard;
      gl_FragColor = vec4(color, 1.0);
    }
  `;

  function updateSliderVisual(slider) {
    if (!slider) return;
    const min = Number(slider.min || 0);
    const max = Number(slider.max || 1);
    const val = Number.isFinite(slider.valueAsNumber) ? slider.valueAsNumber : min;
    const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
    slider.style.setProperty('--progress', `${Math.max(0, Math.min(100, pct)).toFixed(2)}%`);
    if (sizeOutput) sizeOutput.value = `${val.toFixed(2)}×`;
  }

  function showError(message) {
    if (statusEl) statusEl.textContent = '';
    if (errorEl) {
      errorEl.textContent = message;
      errorEl.hidden = false;
    }
  }

  function clearError() {
    if (errorEl) errorEl.hidden = true;
  }

  function setupGLResources(view) {
    const { gl } = view;
    const compileShader = (type, src) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        throw new Error(gl.getShaderInfoLog(sh) || 'Shader compilation failed.');
      }
      return sh;
    };

    const program = gl.createProgram();
    gl.attachShader(program, compileShader(gl.VERTEX_SHADER, VERTEX_SHADER));
    gl.attachShader(program, compileShader(gl.FRAGMENT_SHADER, FRAGMENT_SHADER));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) || 'Program linking failed.');
    }

    gl.useProgram(program);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    ['position', 'referenceColor', 'modelColor'].forEach((name, idx) => {
      const loc = gl.getAttribLocation(program, name);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 36, idx * 12);
    });

    const uniforms = {};
    [
      'rotation', 'pan', 'center', 'projection', 'zoom',
      'aspect', 'pointSize', 'colorMode', 'overview', 'orbitFit',
    ].forEach((n) => {
      uniforms[n] = gl.getUniformLocation(program, n);
    });

    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(13 / 255, 23 / 255, 32 / 255, 1);

    view.program = program;
    view.buffer = buffer;
    view.u = uniforms;
  }

  function initCanvas(method) {
    const canvas = root.querySelector(`[data-cloud-method="${method}"]`);
    if (!canvas) throw new Error(`Missing point-cloud canvas for ${method}.`);
    const gl = canvas.getContext('webgl', { antialias: true, preserveDrawingBuffer: true });
    if (!gl) {
      throw new Error('WebGL is unavailable in this browser. Enable hardware acceleration to inspect interactive 3D point clouds.');
    }

    const view = { method, canvas, gl, program: null, buffer: null, u: {}, count: 0, info: null, bounds: null };
    setupGLResources(view);
    views.push(view);

    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      showError('WebGL context lost. Attempting automatic recovery…');
    });
    canvas.addEventListener('webglcontextrestored', () => {
      try {
        setupGLResources(view);
        if (loadedScene && sceneCache.has(loadedScene)) {
          const idx = METHODS.indexOf(method);
          const arr = sceneCache.get(loadedScene)?.[idx];
          if (arr) {
            view.gl.bindBuffer(view.gl.ARRAY_BUFFER, view.buffer);
            view.gl.bufferData(view.gl.ARRAY_BUFFER, arr, view.gl.STATIC_DRAW);
            view.count = arr.length / 9;
          }
        }
        clearError();
        drawAll();
      } catch (err) {
        showError(err?.message || 'WebGL context could not be restored. Reload the page.');
      }
    });

    const pointers = new Map();
    let dragState = null;

    const pinchDist = () => {
      const pts = Array.from(pointers.values());
      return Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    };

    canvas.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0 && event.button !== 2) return;
      canvas.focus({ preventScroll: true });
      canvas.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.size === 1) {
        dragState = {
          x: event.clientX,
          y: event.clientY,
          yaw,
          pitch,
          pan: [...pan],
          isPan: event.shiftKey || event.button !== 0,
        };
      } else {
        dragState = null;
      }
    });

    canvas.addEventListener('pointermove', (event) => {
      if (!pointers.has(event.pointerId)) return;
      if (pointers.size === 2) {
        const oldDist = pinchDist();
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        const newDist = pinchDist();
        if (oldDist > 0 && newDist > 0) {
          zoom = Math.max(0.25, Math.min(10, zoom * (newDist / oldDist)));
          drawAll();
        }
        return;
      }
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (!dragState) return;
      const dx = event.clientX - dragState.x;
      const dy = event.clientY - dragState.y;
      if (dragState.isPan) {
        pan = [
          dragState.pan[0] + (dx * 2) / Math.max(1, canvas.clientHeight),
          dragState.pan[1] - (dy * 2) / Math.max(1, canvas.clientHeight),
        ];
      } else {
        yaw = dragState.yaw + dx * 0.007;
        pitch = Math.max(-1.4, Math.min(1.4, dragState.pitch + dy * 0.007));
      }
      drawAll();
    });

    const releasePointer = (event) => {
      pointers.delete(event.pointerId);
      if (pointers.size === 0) dragState = null;
    };
    canvas.addEventListener('pointerup', releasePointer);
    canvas.addEventListener('pointercancel', releasePointer);
    canvas.addEventListener('lostpointercapture', releasePointer);
    canvas.addEventListener('contextmenu', (event) => event.preventDefault());
    canvas.addEventListener('dblclick', () => resetView());

    canvas.addEventListener('wheel', (event) => {
      event.preventDefault();
      const delta = event.deltaMode === 1 ? event.deltaY * 18 : event.deltaY;
      zoom = Math.max(0.25, Math.min(10, zoom * Math.exp(-Math.max(-400, Math.min(400, delta)) * 0.0012)));
      drawAll();
    }, { passive: false });

    canvas.addEventListener('keydown', (event) => {
      const handled = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '+', '=', '-', 'r', 'R', '0', 'Home'];
      if (!handled.includes(event.key)) return;
      event.preventDefault();
      if (event.key === 'ArrowLeft') yaw -= 0.07;
      else if (event.key === 'ArrowRight') yaw += 0.07;
      else if (event.key === 'ArrowUp') pitch = Math.max(-1.4, pitch - 0.07);
      else if (event.key === 'ArrowDown') pitch = Math.min(1.4, pitch + 0.07);
      else if (event.key === '+' || event.key === '=') zoom = Math.min(10, zoom * 1.12);
      else if (event.key === '-') zoom = Math.max(0.25, zoom / 1.12);
      else {
        resetView();
        return;
      }
      drawAll();
    });
  }

  function drawReference() {
    if (!refCanvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(refCanvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(refCanvas.clientHeight * dpr));
    if (refCanvas.width !== w || refCanvas.height !== h) {
      refCanvas.width = w;
      refCanvas.height = h;
    }
    const ctx = refCanvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#0D1720';
    ctx.fillRect(0, 0, w, h);
    if (!referenceImg.complete || !referenceImg.naturalWidth || !manifest) return;

    const iw = referenceImg.naturalWidth;
    const ih = referenceImg.naturalHeight;
    const scale = Math.min(w / iw, h / ih) * (detailMode ? 2.6 : 0.92);
    const refKey = loadedScene || activeScene;
    let cx = iw / 2;
    let cy = ih / 2;
    if (detailMode && manifest.detail_regions?.[refKey]) {
      const [x, y, rw, rh] = manifest.detail_regions[refKey];
      cx = x + rw / 2;
      cy = y + rh / 2;
    }
    ctx.drawImage(referenceImg, w / 2 - cx * scale, h / 2 - cy * scale, iw * scale, ih * scale);

    // Draw subtle detail ROI box in full-scene mode so reader can see where Detail ROI focuses
    if (!detailMode && manifest.detail_regions?.[refKey]) {
      const [x, y, rw, rh] = manifest.detail_regions[refKey];
      const rx = w / 2 - cx * scale + x * scale;
      const ry = h / 2 - cy * scale + y * scale;
      ctx.strokeStyle = '#FF9E57';
      ctx.lineWidth = Math.max(1.5, 1.5 * dpr);
      ctx.strokeRect(rx, ry, rw * scale, rh * scale);
    }
  }

  function drawAll() {
    drawReference();
    const sizeScale = Number(sizeInput?.value || 2);
    for (const v of views) {
      const { gl, canvas, u } = v;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
      const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
      gl.useProgram(v.program);

      if (v.info) {
        const info = v.info;
        const K = info.intrinsics;
        const [iw, ih] = info.raw_resolution;
        const aspect = w / h;
        const fit = Math.min(1, aspect / (iw / ih));
        const fitx = (fit * (iw / ih)) / aspect;
        gl.uniform3f(u.center, info.center[0] / info.scale, info.center[1] / info.scale, info.center[2] / info.scale);
        gl.uniform4f(
          u.projection,
          ((2 * K[0][0]) / iw) * fitx,
          ((2 * K[1][1]) / ih) * fit,
          ((2 * K[0][2]) / iw - 1) * fitx,
          (1 - (2 * K[1][2]) / ih) * fit,
        );
      }

      gl.uniform1f(u.overview, 0);
      if (v.bounds) {
        const b = v.bounds;
        const aspect = w / h;
        const factor = Math.min((1.75 * aspect) / Math.max(0.001, b[2] - b[0]), 1.75 / Math.max(0.001, b[3] - b[1]));
        gl.uniform4f(u.orbitFit, (b[0] + b[2]) / 2, (b[1] + b[3]) / 2, factor, b[4]);
      }

      gl.uniform2f(u.rotation, yaw, pitch);
      const offset = [...pan];
      const sceneKeyForRoi = loadedScene || activeScene;
      if (detailMode && manifest && v.info && manifest.detail_regions?.[sceneKeyForRoi]) {
        const [x, y, rw, rh] = manifest.detail_regions[sceneKeyForRoi];
        const [iw, ih] = v.info.raw_resolution;
        const aspect = w / h;
        const fit = Math.min(1, aspect / (iw / ih));
        const fitx = (fit * (iw / ih)) / aspect;
        offset[0] -= ((2 * (x + rw / 2)) / iw - 1) * fitx * zoom * aspect;
        offset[1] -= (1 - (2 * (y + rh / 2)) / ih) * fit * zoom;
      }

      gl.uniform2f(u.pan, offset[0], offset[1]);
      gl.uniform1f(u.zoom, zoom);
      gl.uniform1f(u.aspect, w / h);

      const [sourceWidth, sourceHeight] = v.info?.raw_resolution || [w, h];
      const sourcePixelScale = Math.min(w / sourceWidth, h / sourceHeight);
      const pointDiameter = Math.max(2, Math.ceil(1 + Math.SQRT2 * sizeScale * sourcePixelScale * zoom));
      gl.uniform1f(u.pointSize, pointDiameter);
      gl.uniform1f(u.colorMode, colorMode);

      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      if (v.count > 0) gl.drawArrays(gl.POINTS, 0, v.count);
    }
  }

  function resetView() {
    yaw = 0;
    pitch = 0;
    zoom = detailMode ? 2.6 : 0.92;
    pan = [0, 0];
    drawAll();
  }

  function evictCacheIfNeeded(sceneKey) {
    const idx = cacheOrder.indexOf(sceneKey);
    if (idx !== -1) cacheOrder.splice(idx, 1);
    cacheOrder.push(sceneKey);
    while (cacheOrder.length > MAX_CACHE_SCENES) {
      const oldest = cacheOrder.shift();
      sceneCache.delete(oldest);
    }
  }

  async function fetchSceneBuffers(sceneKey) {
    if (sceneCache.has(sceneKey)) {
      evictCacheIfNeeded(sceneKey);
      return sceneCache.get(sceneKey);
    }
    const entries = manifest.scenes[sceneKey];
    const arrays = await Promise.all(
      METHODS.map(async (method) => {
        const res = await fetch(`./assets/clouds-v2/${entries[method].file}`);
        if (!res.ok) throw new Error(`Could not load ${method} 3D point cloud (${res.status}).`);
        return new Float32Array(await res.arrayBuffer());
      }),
    );
    sceneCache.set(sceneKey, arrays);
    evictCacheIfNeeded(sceneKey);
    return arrays;
  }

  async function loadScene(sceneKey) {
    if (!manifest || !manifest.scenes[sceneKey]) return;
    activeScene = sceneKey;
    activeLoadScene = sceneKey;
    loadedScene = null;
    const token = ++requestSeq;
    clearError();
    if (statusEl) statusEl.textContent = 'Loading four matched 3D point clouds…';
    root.dataset.ready = 'false';

    scenesContainer?.querySelectorAll('[data-cloud-scene]').forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.cloudScene === sceneKey));
    });

    for (const v of views) v.count = 0;
    drawAll();

    try {
      const entries = manifest.scenes[sceneKey];
      const buffers = await fetchSceneBuffers(sceneKey);
      if (token !== requestSeq) return;

      loadedScene = sceneKey;
      views.forEach((v, i) => {
        const arr = buffers[i];
        v.info = entries[METHODS[i]];
        v.gl.bindBuffer(v.gl.ARRAY_BUFFER, v.buffer);
        v.gl.bufferData(v.gl.ARRAY_BUFFER, arr, v.gl.STATIC_DRAW);
        v.count = arr.length / 9;

        const cy = Math.cos(0.015);
        const sy = Math.sin(0.015);
        const cp = Math.cos(0.18);
        const sp = Math.sin(0.18);
        let xmin = Infinity;
        let xmax = -Infinity;
        let ymin = Infinity;
        let ymax = -Infinity;
        let radius = 0;
        for (let j = 0; j < arr.length; j += 9) {
          const x = cy * arr[j] + sy * arr[j + 2];
          const z = -sy * arr[j] + cy * arr[j + 2];
          const y = cp * arr[j + 1] - sp * z;
          if (x < xmin) xmin = x;
          if (x > xmax) xmax = x;
          if (y < ymin) ymin = y;
          if (y > ymax) ymax = y;
          const r = Math.hypot(arr[j], arr[j + 1], arr[j + 2]);
          if (r > radius) radius = r;
        }
        v.bounds = [xmin, ymin, xmax, ymax, Math.max(1, radius * 1.1)];
      });

      const meta = SCENE_META[sceneKey] || {
        dataset: manifest.cases[sceneKey].dataset,
        displayDataset: manifest.cases[sceneKey].dataset,
        fullLabel: sceneKey,
      };
      const targetFrame = String(manifest.target_frames[sceneKey]).padStart(2, '0');
      const counts = METHODS.map((m) => entries[m]?.count || 0).filter((c) => c > 0);
      const minCount = counts.length ? Math.min(...counts) : 0;
      const maxCount = counts.length ? Math.max(...counts) : 0;

      if (activeLabelEl) activeLabelEl.textContent = `${meta.fullLabel} · Frame ${targetFrame}`;
      if (metaDatasetEl) metaDatasetEl.textContent = meta.displayDataset;
      if (metaTargetEl) metaTargetEl.textContent = `Frame ${targetFrame} (held-out)`;
      if (metaPointsEl) {
        metaPointsEl.textContent = minCount === maxCount
          ? maxCount.toLocaleString()
          : `${minCount.toLocaleString()}–${maxCount.toLocaleString()}`;
      }

      scenesContainer?.querySelectorAll('[data-cloud-scene]').forEach((btn) => {
        btn.setAttribute('aria-pressed', String(btn.dataset.cloudScene === sceneKey));
      });

      referenceImg.src = `./assets/clouds-v2/${manifest.cases[sceneKey].reference}`;
      if (refCanvas) {
        refCanvas.setAttribute('aria-label', `Fixed reference image for ${meta.fullLabel}, frame ${targetFrame}`);
      }

      if (statusEl) statusEl.textContent = '';
      root.dataset.ready = 'true';
      root.dataset.scene = sceneKey;
      resetView();
    } catch (err) {
      if (token !== requestSeq) return;
      activeLoadScene = null;
      loadedScene = null;
      showError(err?.message || 'Failed to load 3D point-cloud data.');
    }
  }

  function getFilteredKeys(filter) {
    if (filter === 'featured') return FEATURED_KEYS;
    if (filter === 'all') return SCENE_ORDER;
    return SCENE_ORDER.filter((key) => SCENE_META[key]?.dataset === filter);
  }

  function renderSceneThumbnails() {
    if (!scenesContainer || !manifest) return;
    const keys = getFilteredKeys(activeFilter);
    scenesContainer.replaceChildren();

    keys.forEach((key) => {
      const info = manifest.cases[key];
      const meta = SCENE_META[key];
      const frame = String(manifest.target_frames[key]).padStart(2, '0');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'thumb-btn';
      btn.dataset.cloudScene = key;
      btn.setAttribute('aria-pressed', String(key === activeScene));

      const img = document.createElement('img');
      img.src = `./assets/clouds-v2/${info.reference}`;
      img.alt = '';
      img.loading = 'lazy';

      const title = document.createElement('span');
      title.className = 'thumb-title';
      title.textContent = meta.shortLabel;

      const sub = document.createElement('span');
      sub.className = 'thumb-meta';
      sub.textContent = `Frame ${frame}`;

      btn.append(img, title, sub);
      btn.addEventListener('click', async () => {
        activeScene = key;
        await start();
        if (manifest && (activeLoadScene !== key || (errorEl && !errorEl.hidden))) {
          void loadScene(key);
        }
      });
      scenesContainer.append(btn);
    });
  }

  function setFilter(filter) {
    activeFilter = filter;
    filterButtons.forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.cloudFilter === filter));
    });
    if (!manifest) return;
    const visibleKeys = getFilteredKeys(filter);
    const needsSwitch = !visibleKeys.includes(activeScene) && visibleKeys.length > 0;
    if (needsSwitch) {
      activeScene = visibleKeys[0];
    }
    renderSceneThumbnails();
    if (needsSwitch || activeLoadScene !== activeScene || (errorEl && !errorEl.hidden)) {
      void loadScene(activeScene);
    }
  }

  function start() {
    if (startPromise) return startPromise;
    startPromise = (async () => {
      if (window.location.protocol === 'file:') {
        showError('Interactive WebGL point-cloud binaries require serving over HTTP (e.g., python -m http.server) or viewing on GitHub Pages.');
        return;
      }

      try {
        for (const method of METHODS) initCanvas(method);
        const res = await fetch('./assets/clouds-v2/manifest.json');
        if (!res.ok) throw new Error('Point-cloud manifest is unavailable.');
        manifest = await res.json();
        const visibleKeys = getFilteredKeys(activeFilter);
        if (!visibleKeys.includes(activeScene) && visibleKeys.length > 0) {
          activeScene = visibleKeys[0];
        }
        renderSceneThumbnails();
        await loadScene(activeScene);
      } catch (err) {
        showError(err?.message || 'Unable to initialize 3D point-cloud viewer.');
      }
    })();
    return startPromise;
  }

  filterButtons.forEach((btn) => {
    btn.addEventListener('click', async () => {
      const filter = btn.dataset.cloudFilter;
      activeFilter = filter;
      filterButtons.forEach((sib) => {
        sib.setAttribute('aria-pressed', String(sib === btn));
      });
      await start();
      setFilter(filter);
    });
  });

  viewModeButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      detailMode = btn.dataset.cloudView === 'detail';
      viewModeButtons.forEach((sib) => {
        sib.setAttribute('aria-pressed', String(sib === btn));
      });
      resetView();
    });
  });

  colorModeButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      colorMode = btn.dataset.cloudColor === 'model' ? 1 : 0;
      colorModeButtons.forEach((sib) => {
        sib.setAttribute('aria-pressed', String(sib === btn));
      });
      drawAll();
    });
  });

  sizeInput?.addEventListener('input', () => {
    updateSliderVisual(sizeInput);
    drawAll();
  });

  resetBtn?.addEventListener('click', () => resetView());

  updateSliderVisual(sizeInput);
  new ResizeObserver(() => drawAll()).observe(root);

  const observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        void start();
        observer.disconnect();
      }
    },
    { rootMargin: '350px' },
  );
  observer.observe(root);
})();
