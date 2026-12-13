'use strict';

(() => {
  const root = document.querySelector('#motion-viewer');
  if (!root) return;

  const video = document.querySelector('#motion-video');
  const statusEl = document.querySelector('#motion-status');
  const errorEl = document.querySelector('#motion-error');
  const playBtn = document.querySelector('#motion-play');
  const stepButtons = Array.from(document.querySelectorAll('[data-motion-step]'));
  const slider = document.querySelector('#motion-timeline');
  const frameOut = document.querySelector('#motion-frame');
  const frameKindEl = document.querySelector('#motion-frame-kind');
  const labelEl = document.querySelector('#motion-label');
  const resetViewBtn = document.querySelector('#motion-reset-view');
  const anysplatToggle = document.querySelector('#motion-toggle-anysplat');
  const anysplatCard = document.querySelector('#motion-card-anysplat');
  const motionGrid = document.querySelector('#motion-grid');
  const demoButtons = Array.from(document.querySelectorAll('[data-motion-demo]'));

  const INPUT_FRAMES = new Set([0, 5, 10, 15]);
  const CORE_METHODS = ['dtgt', 'nopo4d', 'dggt'];
  const CLIP_LABELS = {
    3: 'Clip 1 · DUT-VTUAV Scene 06',
    4: 'Clip 2 · DUT-VTUAV Scene 21',
    5: 'Clip 3 · DUT-VTUAV Scene 24',
    1: 'Clip 4 · DUT-VTUAV Scene 03',
    2: 'Clip 5 · DUT-VTUAV Scene 04',
  };

  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  let isReducedMotion = reducedMotionQuery.matches;
  let userPaused = isReducedMotion;
  let visible = false;
  let startPromise = null;
  let ready = false;
  let showAnysplat = false;
  let manifest = null;
  let clip = null;
  let pendingClipId = 3;
  let activeLoadId = null;
  let videoURL = null;
  let abortVideoDecode = null;
  let requestSeq = 0;
  let anysplatSeq = 0;
  let currentFrame = -1;
  let progressRaf = null;

  // Camera state initialized to each clip's optimal fixed_view; supports gentle clamped orbit + zoom
  let baseYaw = 0;
  let basePitch = 0;
  let yaw = 0;
  let pitch = 0;
  let zoom = 1;
  let pan = [0, 0];

  const views = new Map();

  const VERTEX_SHADER = `
    attribute vec3 position;
    attribute vec4 rgba;
    uniform vec2 rotation;
    uniform vec2 pan;
    uniform vec4 fit;
    uniform float zoom;
    uniform float aspect;
    uniform float pointSize;
    varying vec4 color;
    void main() {
      float cy = cos(rotation.x), sy = sin(rotation.x);
      float cp = cos(rotation.y), sp = sin(rotation.y);
      vec3 p = vec3(cy * position.x + sy * position.z, position.y, -sy * position.x + cy * position.z);
      p = vec3(p.x, cp * p.y - sp * p.z, sp * p.y + cp * p.z);
      gl_Position = vec4(
        ((p.x - fit.x) * fit.z * zoom + pan.x) / aspect,
        (p.y - fit.y) * fit.z * zoom + pan.y,
        -p.z / fit.w,
        1.0
      );
      gl_PointSize = pointSize;
      color = rgba;
    }
  `;

  const FRAGMENT_SHADER = `
    precision mediump float;
    varying vec4 color;
    void main() {
      vec2 q = gl_PointCoord - 0.5;
      if (dot(q, q) > 0.25 || color.a < 0.5) discard;
      gl_FragColor = color;
    }
  `;

  function setSliderVisual(pos) {
    if (!slider) return;
    const min = Number(slider.min || 0);
    const max = Number(slider.max || 20);
    const clamped = Math.max(min, Math.min(max, pos));
    slider.valueAsNumber = clamped;
    const pct = max > min ? ((clamped - min) / (max - min)) * 100 : 0;
    slider.style.setProperty('--progress', `${Math.max(0, Math.min(100, pct)).toFixed(2)}%`);
  }

  function showPlayingState(playing) {
    if (!playBtn) return;
    playBtn.dataset.playing = String(playing);
    const lbl = playBtn.querySelector('[data-play-label]');
    if (lbl) lbl.textContent = playing ? 'Pause' : 'Play';
  }

  function showError(msg) {
    if (statusEl) statusEl.textContent = '';
    if (errorEl) {
      errorEl.textContent = msg;
      errorEl.hidden = false;
    }
  }

  function clearError() {
    if (errorEl) errorEl.hidden = true;
  }

  async function fetchPossiblyGzipped(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Could not load 4D geometry (${res.status}).`);
    const raw = await res.arrayBuffer();
    const bytes = new Uint8Array(raw);
    if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
      if (typeof DecompressionStream !== 'function') {
        throw new Error('Your browser does not support gzip DecompressionStream required for 4D point clouds.');
      }
      const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'));
      return new Response(stream).arrayBuffer();
    }
    return raw;
  }

  function setupGLResources(view) {
    const { gl } = view;
    const compile = (type, src) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        throw new Error(gl.getShaderInfoLog(sh) || 'Shader error');
      }
      return sh;
    };

    const program = gl.createProgram();
    gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX_SHADER));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) || 'Program link error');
    }

    const buffer = gl.createBuffer();
    const u = {};
    ['rotation', 'pan', 'fit', 'zoom', 'aspect', 'pointSize'].forEach((n) => {
      u[n] = gl.getUniformLocation(program, n);
    });

    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    let loc = gl.getAttribLocation(program, 'position');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 16, 0);
    loc = gl.getAttribLocation(program, 'rgba');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 4, gl.UNSIGNED_BYTE, true, 16, 12);

    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(13 / 255, 23 / 255, 32 / 255, 1);

    view.program = program;
    view.buffer = buffer;
    view.u = u;
    view.uploaded = -1;
  }

  function initMethodCanvas(method) {
    if (views.has(method)) return views.get(method);
    const canvas = root.querySelector(`[data-motion-method="${method}"]`);
    if (!canvas) throw new Error(`Missing 4D canvas for ${method}.`);
    const gl = canvas.getContext('webgl', { antialias: true, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL is unavailable in this browser.');

    const view = { method, canvas, gl, program: null, buffer: null, u: {}, count: 0, data: null, info: null, uploaded: -1 };
    setupGLResources(view);
    views.set(method, view);

    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      showError('WebGL context lost. Attempting automatic recovery…');
    });
    canvas.addEventListener('webglcontextrestored', () => {
      try {
        setupGLResources(view);
        if (ready && currentFrame >= 0 && view.data && view.info) {
          uploadFrameForView(view, currentFrame);
        }
        clearError();
        draw();
      } catch (err) {
        showError(err?.message || 'WebGL context could not be restored. Reload the page.');
      }
    });

    const pointers = new Map();
    let drag = null;
    const pinchDist = () => {
      const pts = Array.from(pointers.values());
      return Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    };
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      canvas.focus({ preventScroll: true });
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) {
        drag = { x: e.clientX, y: e.clientY, yaw, pitch };
      } else {
        drag = null;
      }
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!pointers.has(e.pointerId)) return;
      if (pointers.size === 2) {
        const oldDist = pinchDist();
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const newDist = pinchDist();
        if (oldDist > 0 && newDist > 0) {
          zoom = Math.max(0.75, Math.min(2.2, zoom * (newDist / oldDist)));
          draw();
        }
        return;
      }
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!drag) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      yaw = Math.max(baseYaw - 0.45, Math.min(baseYaw + 0.45, drag.yaw + dx * 0.005));
      pitch = Math.max(basePitch - 0.35, Math.min(basePitch + 0.35, drag.pitch + dy * 0.005));
      draw();
    });
    const endDrag = (e) => {
      pointers.delete(e.pointerId);
      if (pointers.size === 0) drag = null;
    };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('lostpointercapture', endDrag);
    canvas.addEventListener('dblclick', () => resetView());
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      zoom = Math.max(0.75, Math.min(2.2, zoom * Math.exp(-Math.max(-300, Math.min(300, e.deltaY)) * 0.001)));
      draw();
    }, { passive: false });
    canvas.addEventListener('keydown', (e) => {
      const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '+', '=', '-', 'r', 'R', '0'];
      if (!keys.includes(e.key)) return;
      e.preventDefault();
      if (e.key === 'ArrowLeft') yaw = Math.max(baseYaw - 0.45, yaw - 0.05);
      else if (e.key === 'ArrowRight') yaw = Math.min(baseYaw + 0.45, yaw + 0.05);
      else if (e.key === 'ArrowUp') pitch = Math.max(basePitch - 0.35, pitch - 0.05);
      else if (e.key === 'ArrowDown') pitch = Math.min(basePitch + 0.35, pitch + 0.05);
      else if (e.key === '+' || e.key === '=') zoom = Math.min(2.2, zoom * 1.1);
      else if (e.key === '-') zoom = Math.max(0.75, zoom / 1.1);
      else {
        resetView();
        return;
      }
      draw();
    });

    return view;
  }

  function activeMethods() {
    return showAnysplat ? [...CORE_METHODS, 'anysplat'] : CORE_METHODS;
  }

  function draw() {
    for (const method of activeMethods()) {
      const v = views.get(method);
      if (!v) continue;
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
      gl.uniform2f(u.rotation, yaw, pitch);
      gl.uniform2f(u.pan, pan[0], pan[1]);
      gl.uniform1f(u.zoom, zoom);
      gl.uniform1f(u.aspect, w / h);
      gl.uniform1f(u.pointSize, 3.0 * dpr * Math.sqrt(zoom));
      if (v.info) {
        const b = v.info.bounds;
        gl.uniform4f(
          u.fit,
          (b[0] + b[2]) / 2,
          (b[1] + b[3]) / 2,
          Math.min((1.8 * (w / h)) / Math.max(0.001, b[2] - b[0]), 1.8 / Math.max(0.001, b[3] - b[1])),
          Math.max(1, v.info.radius * 1.1),
        );
      }
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      if (v.count > 0) gl.drawArrays(gl.POINTS, 0, v.count);
    }
  }

  function uploadFrameForView(v, frameIndex) {
    if (!v || !v.data || !v.info) return;
    const range = v.info.frames[frameIndex];
    if (!range) return;
    if (v.uploaded !== range.offset) {
      v.gl.bindBuffer(v.gl.ARRAY_BUFFER, v.buffer);
      v.gl.bufferData(v.gl.ARRAY_BUFFER, new Uint8Array(v.data, range.offset, range.count * 16), v.gl.DYNAMIC_DRAW);
      v.uploaded = range.offset;
    }
    v.count = range.count;
  }

  function setFrame(frameIndex) {
    if (!ready || !manifest) return;
    const total = manifest.frames || 20;
    const t = Math.max(0, Math.min(total - 1, frameIndex));
    if (t === currentFrame) return;
    currentFrame = t;

    for (const method of activeMethods()) {
      uploadFrameForView(views.get(method), t);
    }

    const padded = String(t).padStart(2, '0');
    const isInput = INPUT_FRAMES.has(t);
    if (frameOut) frameOut.value = `${padded} / ${String(total - 1).padStart(2, '0')}`;
    if (frameKindEl) {
      frameKindEl.textContent = isInput ? 'Input Frame' : 'Held-Out Target';
      frameKindEl.classList.toggle('is-input-frame', isInput);
    }
    if (slider) {
      slider.setAttribute('aria-valuetext', `Frame ${padded} of ${total - 1}, ${isInput ? 'Input Frame' : 'Held-Out Target'}`);
    }
    root.dataset.frame = String(t);
    draw();
  }

  function resetView() {
    baseYaw = clip?.fixed_view?.yaw ?? 0;
    basePitch = clip?.fixed_view?.pitch ?? 0;
    yaw = baseYaw;
    pitch = basePitch;
    zoom = 1;
    pan = [0, 0];
    draw();
  }

  function startProgressLoop() {
    if (progressRaf !== null) return;
    const tickProgress = () => {
      if (ready && !video.paused && manifest) {
        setSliderVisual(video.currentTime * (manifest.fps || 5));
        progressRaf = requestAnimationFrame(tickProgress);
      } else {
        progressRaf = null;
      }
    };
    progressRaf = requestAnimationFrame(tickProgress);
  }

  function stopProgressLoop() {
    if (progressRaf !== null) {
      cancelAnimationFrame(progressRaf);
      progressRaf = null;
    }
  }

  async function playVideo() {
    if (!ready || !visible || userPaused || document.hidden) return;
    try {
      await video.play();
    } catch {
      showPlayingState(false);
    }
  }

  function pauseVideo(manual = true) {
    if (manual) userPaused = true;
    video.pause();
    stopProgressLoop();
    showPlayingState(false);
  }

  function seekToPosition(pos) {
    if (!ready || !manifest) return;
    const total = manifest.frames || 20;
    const fps = manifest.fps || 5;
    const clamped = Math.max(0, Math.min(total - 0.001, pos));
    video.currentTime = clamped / fps;
    setSliderVisual(clamped);
    setFrame(Math.min(total - 1, Math.floor(clamped)));
  }

  function getVideoCandidates(selectedClip) {
    const webm = selectedClip.video;
    const mp4 = webm.replace(/\.webm$/i, '.mp4');
    const canWebm = video.canPlayType('video/webm; codecs="vp9"') || video.canPlayType('video/webm');
    if (mp4 === webm) return [webm];
    return canWebm ? [webm, mp4] : [mp4, webm];
  }

  async function fetchVideoBlob(relPath) {
    const r = await fetch(`./assets/motion/${relPath}`);
    if (!r.ok) throw new Error(`Could not load reference thermal video (${r.status}).`);
    return r.blob();
  }

  async function decodeVideoBlob(blob, posterRel, token) {
    const candidateUrl = URL.createObjectURL(blob);
    try {
      video.poster = `./assets/motion/${posterRel}`;
      await new Promise((resolve, reject) => {
        const cleanup = () => {
          video.onloadeddata = null;
          video.onerror = null;
          abortVideoDecode = null;
        };
        abortVideoDecode = () => {
          cleanup();
          resolve();
        };
        video.onloadeddata = () => {
          cleanup();
          resolve();
        };
        video.onerror = () => {
          cleanup();
          reject(new Error('Reference thermal video could not be decoded.'));
        };
        video.src = candidateUrl;
        video.load();
      });
      if (token !== requestSeq) {
        URL.revokeObjectURL(candidateUrl);
        return false;
      }
      if (videoURL) URL.revokeObjectURL(videoURL);
      videoURL = candidateUrl;
      return true;
    } catch (err) {
      URL.revokeObjectURL(candidateUrl);
      throw err;
    }
  }

  async function ensureAnysplatLoaded() {
    if (!showAnysplat || !clip) return;
    const v = initMethodCanvas('anysplat');
    if (v.data && v.info === clip.methods.anysplat) {
      uploadFrameForView(v, Math.max(0, currentFrame));
      draw();
      return;
    }
    const token = requestSeq;
    const aToken = ++anysplatSeq;
    const targetClip = clip;
    if (statusEl) statusEl.textContent = 'Loading static AnySplat baseline…';
    try {
      const buf = await fetchPossiblyGzipped(`./assets/motion/${targetClip.methods.anysplat.file}`);
      if (token !== requestSeq || aToken !== anysplatSeq || !showAnysplat) return;
      v.data = buf;
      v.info = targetClip.methods.anysplat;
      v.uploaded = -1;
      uploadFrameForView(v, Math.max(0, currentFrame));
      if (statusEl) statusEl.textContent = '';
      draw();
    } catch (err) {
      if (token === requestSeq && aToken === anysplatSeq) {
        showError(err?.message || 'Failed to load AnySplat static cloud.');
      }
    }
  }

  function setActiveClipIndicators(id) {
    if (labelEl && CLIP_LABELS[id]) labelEl.textContent = CLIP_LABELS[id];
    demoButtons.forEach((btn) => {
      btn.setAttribute('aria-pressed', String(Number(btn.dataset.motionDemo) === id));
    });
  }

  async function loadDemo(id) {
    if (!manifest) return;
    activeLoadId = id;
    pendingClipId = id;
    const token = ++requestSeq;
    anysplatSeq++;
    ready = false;
    root.dataset.ready = 'false';
    clearError();
    setActiveClipIndicators(id);
    stopProgressLoop();
    if (abortVideoDecode) abortVideoDecode();
    video.onloadeddata = null;
    video.onerror = null;
    video.pause();
    video.removeAttribute('src');
    video.load();
    if (videoURL) {
      URL.revokeObjectURL(videoURL);
      videoURL = null;
    }

    if (playBtn) playBtn.disabled = true;
    if (slider) slider.disabled = true;
    stepButtons.forEach((b) => { b.disabled = true; });
    if (statusEl) statusEl.textContent = 'Loading synchronized 20-frame 4D sequence…';

    for (const v of views.values()) {
      v.data = null;
      v.info = null;
      v.count = 0;
      v.uploaded = -1;
    }
    draw();

    try {
      const selected = manifest.clips.find((c) => c.id === id);
      if (!selected) throw new Error(`Clip ${id} not found in motion manifest.`);

      const methodsToLoad = activeMethods();
      methodsToLoad.forEach((m) => initMethodCanvas(m));

      const videoCandidates = getVideoCandidates(selected);
      const primaryBlobPromise = fetchVideoBlob(videoCandidates[0]).catch((err) => ({ __error: err }));
      const [buffers, primaryResult] = await Promise.all([
        Promise.all(methodsToLoad.map((m) => fetchPossiblyGzipped(`./assets/motion/${selected.methods[m].file}`))),
        primaryBlobPromise,
      ]);
      if (token !== requestSeq) return;

      clip = selected;
      methodsToLoad.forEach((m, idx) => {
        const v = views.get(m);
        v.data = buffers[idx];
        v.info = clip.methods[m];
      });

      if (labelEl) labelEl.textContent = CLIP_LABELS[id] || `DUT-VTUAV · Scene ${clip.source_scene}`;
      setActiveClipIndicators(id);

      let decoded = false;
      let lastVideoErr = null;
      for (let i = 0; i < videoCandidates.length; i += 1) {
        if (token !== requestSeq) return;
        try {
          const blob = i === 0
            ? (primaryResult && primaryResult.__error ? (() => { throw primaryResult.__error; })() : primaryResult)
            : await fetchVideoBlob(videoCandidates[i]);
          if (token !== requestSeq) return;
          const kept = await decodeVideoBlob(blob, clip.poster, token);
          if (!kept) return;
          decoded = true;
          break;
        } catch (err) {
          lastVideoErr = err;
        }
      }
      if (!decoded) {
        throw lastVideoErr || new Error('Reference thermal video could not be decoded.');
      }
      if (token !== requestSeq) return;

      ready = true;
      root.dataset.ready = 'true';
      root.dataset.clip = String(id);
      if (playBtn) playBtn.disabled = false;
      if (slider) slider.disabled = false;
      stepButtons.forEach((b) => { b.disabled = false; });

      currentFrame = -1;
      resetView();
      setSliderVisual(0);
      setFrame(0);
      if (statusEl) statusEl.textContent = '';

      // If user toggled + AnySplat ON while this clip was downloading, load it now
      if (showAnysplat && views.get('anysplat')?.info !== clip.methods.anysplat) {
        void ensureAnysplatLoaded();
      }

      if (isReducedMotion) {
        pauseVideo(true);
      } else {
        await playVideo();
      }
    } catch (err) {
      if (token !== requestSeq) return;
      activeLoadId = null;
      showError(err?.message || 'Unable to load dynamic 4D sequence.');
    }
  }

  function start() {
    if (startPromise) return startPromise;
    startPromise = (async () => {
      if (window.location.protocol === 'file:') {
        showError('Synchronized 4D binary sequences require serving over HTTP (e.g., python -m http.server) or viewing on GitHub Pages.');
        return;
      }

      try {
        CORE_METHODS.forEach((m) => initMethodCanvas(m));
        const res = await fetch('./assets/motion/manifest.json');
        if (!res.ok) throw new Error('Motion manifest is unavailable.');
        manifest = await res.json();
        await loadDemo(pendingClipId);
      } catch (err) {
        showError(err?.message || 'Unable to initialize dynamic 4D viewer.');
      }
    })();
    return startPromise;
  }

  demoButtons.forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.dataset.motionDemo);
      pendingClipId = id;
      setActiveClipIndicators(id);
      await start();
      if (manifest && (activeLoadId !== id || (errorEl && !errorEl.hidden))) {
        void loadDemo(id);
      }
    });
  });

  playBtn?.addEventListener('click', () => {
    if (!ready) return;
    if (video.paused) {
      userPaused = false;
      void playVideo();
    } else {
      pauseVideo(true);
    }
  });

  stepButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!ready || !manifest) return;
      pauseVideo(true);
      const total = manifest.frames || 20;
      const delta = Number(btn.dataset.motionStep);
      const next = (Math.max(0, currentFrame) + delta + total) % total;
      seekToPosition(next + 0.05);
    });
  });

  slider?.addEventListener('input', () => {
    if (!ready) return;
    pauseVideo(true);
    seekToPosition(slider.valueAsNumber);
  });

  slider?.addEventListener('keydown', (event) => {
    if (!ready || !manifest) return;
    const dirs = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 };
    const delta = dirs[event.key];
    if (!delta) return;
    event.preventDefault();
    pauseVideo(true);
    const total = manifest.frames || 20;
    const next = (Math.max(0, currentFrame) + delta + total) % total;
    seekToPosition(next + 0.05);
  });

  resetViewBtn?.addEventListener('click', () => resetView());

  anysplatToggle?.addEventListener('click', async () => {
    showAnysplat = !showAnysplat;
    anysplatToggle.setAttribute('aria-pressed', String(showAnysplat));
    if (anysplatCard) anysplatCard.hidden = !showAnysplat;
    if (motionGrid) motionGrid.classList.toggle('has-anysplat', showAnysplat);
    if (showAnysplat) {
      try {
        initMethodCanvas('anysplat');
      } catch (err) {
        showError(err?.message || 'Unable to initialize AnySplat WebGL viewport.');
        return;
      }
      if (ready && clip) {
        await ensureAnysplatLoaded();
      } else {
        draw();
      }
    } else {
      draw();
    }
  });

  video.addEventListener('play', () => {
    showPlayingState(true);
    startProgressLoop();
  });

  video.addEventListener('pause', () => {
    showPlayingState(false);
    stopProgressLoop();
  });

  video.addEventListener('seeked', () => {
    if (!ready || !manifest) return;
    const fps = manifest.fps || 5;
    setFrame(Math.min((manifest.frames || 20) - 1, Math.floor(video.currentTime * fps + 0.02)));
  });

  if (video.requestVideoFrameCallback) {
    const onVideoFrame = (_, meta) => {
      if (ready && manifest) {
        const fps = manifest.fps || 5;
        setFrame(Math.min((manifest.frames || 20) - 1, Math.floor(meta.mediaTime * fps + 0.02)));
      }
      video.requestVideoFrameCallback(onVideoFrame);
    };
    video.requestVideoFrameCallback(onVideoFrame);
  } else {
    const fallbackTick = () => {
      if (ready && !video.seeking && !video.paused && manifest) {
        const fps = manifest.fps || 5;
        setFrame(Math.min((manifest.frames || 20) - 1, Math.floor(video.currentTime * fps + 0.02)));
      }
      requestAnimationFrame(fallbackTick);
    };
    requestAnimationFrame(fallbackTick);
  }

  reducedMotionQuery.addEventListener('change', (event) => {
    isReducedMotion = event.matches;
    if (isReducedMotion) pauseVideo(true);
  });

  new ResizeObserver(() => draw()).observe(root);

  new IntersectionObserver(
    (entries) => {
      visible = entries[0].isIntersecting;
      if (visible) {
        if (!startPromise) void start();
        else void playVideo();
      } else {
        video.pause();
        stopProgressLoop();
      }
    },
    { threshold: 0.05 },
  ).observe(root);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      video.pause();
      stopProgressLoop();
    } else {
      void playVideo();
    }
  });
})();
