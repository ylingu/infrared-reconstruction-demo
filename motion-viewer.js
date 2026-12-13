'use strict';

(() => {
  const root = document.querySelector('#motion-viewer');
  const section = document.querySelector('#dynamic-4d');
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
  const demoButtons = Array.from(document.querySelectorAll('[data-motion-demo]'));

  const INPUT_FRAMES = new Set([0, 5, 10, 15]);
  // Aligned strictly with collaborator UI: 3 dynamic 4D methods (NoPo4D, DGGT, DTGT) across 3 selected clips
  const METHODS = ['dtgt', 'nopo4d', 'dggt'];
  const CLIP_LABELS = {
    3: 'demo_1 · DUT-VTUAV Scene 06',
    4: 'demo_2 · DUT-VTUAV Scene 21',
    5: 'demo_3 · DUT-VTUAV Scene 24',
  };

  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  let isReducedMotion = reducedMotionQuery.matches;
  let userPaused = isReducedMotion;
  let visible = false;
  let renderSkipped = false;
  let startPromise = null;
  let ready = false;
  let manifest = null;
  let clip = null;
  let pendingClipId = 3;
  let activeLoadId = null;
  let videoURL = null;
  let abortVideoDecode = null;
  let requestSeq = 0;
  let currentFrame = -1;
  let progressRaf = null;

  // Initialized head-on aligned with the reference thermal video; supports clamped linked orbit, pan & zoom
  const SHARED_FOCAL_RATIO = 1.35;
  const IMAGE_ASPECT = 518 / 294;
  const BASE_FIT_SCALE = 0.94;
  const MAX_CLIP_DEPTH_SPAN = 0.5;
  const DEPTH_CLAMP_MIN = 0.25;
  const DEPTH_CLAMP_MAX = 2.2;
  const GRID_W = 259;
  const GRID_H = 147;
  const REF_METHOD = 'dtgt';
  const MAX_YAW_DELTA = 0.65;
  const MAX_PITCH_DELTA = 0.45;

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
    uniform vec3 rawCenter;
    uniform float rawScale;
    uniform vec2 rayScale;
    uniform vec2 rayOffset;
    uniform vec2 depthGauge;
    uniform vec3 pivot;
    uniform vec2 projection;
    uniform float zoom;
    uniform float aspect;
    uniform float pointSize;
    varying vec4 color;
    void main() {
      vec3 raw = position * rawScale + rawCenter;
      float zRaw = max(1e-4, -raw.z);
      vec2 ray = vec2(raw.x * rayScale.x, raw.y * rayScale.y) / zRaw + rayOffset;
      float zView = clamp(depthGauge.x * zRaw + depthGauge.y, ${DEPTH_CLAMP_MIN.toFixed(2)}, ${DEPTH_CLAMP_MAX.toFixed(2)});
      vec3 pCam = vec3(ray * zView, -zView);
      vec3 rel = pCam - pivot;
      float cy = cos(rotation.x), sy = sin(rotation.x);
      float cp = cos(rotation.y), sp = sin(rotation.y);
      vec3 r = vec3(cy * rel.x + sy * rel.z, rel.y, -sy * rel.x + cy * rel.z);
      r = vec3(r.x, cp * r.y - sp * r.z, sp * r.y + cp * r.z);
      vec3 p = r + pivot;
      float d = -p.z;
      if (d <= 0.08) {
        gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
        gl_PointSize = 0.0;
      } else {
        float nearP = 0.05;
        float farP = 20.0;
        float zClip = ((farP + nearP) * d - 2.0 * farP * nearP) / (farP - nearP);
        gl_Position = vec4(
          projection.x * p.x * zoom + pan.x * d / aspect,
          projection.y * p.y * zoom + pan.y * d,
          zClip,
          d
        );
        gl_PointSize = pointSize;
      }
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
    root.dataset.loading = 'false';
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
        throw new Error(gl.getShaderInfoLog(sh) || 'Shader compilation error');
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
    [
      'rotation', 'pan', 'rawCenter', 'rawScale', 'rayScale', 'rayOffset',
      'depthGauge', 'pivot', 'projection', 'zoom', 'aspect', 'pointSize',
    ].forEach((n) => {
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

    const view = { method, canvas, gl, program: null, buffer: null, u: {}, count: 0, data: null, info: null, calib: null, uploaded: -1 };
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
      if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2) return;
      canvas.focus({ preventScroll: true });
      try { canvas.setPointerCapture(e.pointerId); } catch {}
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) {
        drag = {
          x: e.clientX,
          y: e.clientY,
          yaw,
          pitch,
          pan: [...pan],
          isPan: e.shiftKey || e.button !== 0,
        };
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
      if (drag.isPan) {
        pan = [
          drag.pan[0] + (dx * 2) / Math.max(1, canvas.clientHeight),
          drag.pan[1] - (dy * 2) / Math.max(1, canvas.clientHeight),
        ];
      } else {
        yaw = Math.max(baseYaw - MAX_YAW_DELTA, Math.min(baseYaw + MAX_YAW_DELTA, drag.yaw + dx * 0.005));
        pitch = Math.max(basePitch - MAX_PITCH_DELTA, Math.min(basePitch + MAX_PITCH_DELTA, drag.pitch + dy * 0.005));
      }
      draw();
    });
    const endDrag = (e) => {
      if (!pointers.delete(e.pointerId)) return;
      if (pointers.size === 1) {
        const remaining = pointers.values().next().value;
        drag = {
          x: remaining.x,
          y: remaining.y,
          yaw,
          pitch,
          pan: [...pan],
          isPan: false,
        };
      } else {
        drag = null;
      }
    };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('lostpointercapture', endDrag);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('dblclick', () => resetView());
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const delta = e.deltaMode === 1 ? e.deltaY * 18 : e.deltaMode === 2 ? e.deltaY * 240 : e.deltaY;
      zoom = Math.max(0.75, Math.min(2.2, zoom * Math.exp(-Math.max(-300, Math.min(300, delta)) * 0.001)));
      draw();
    }, { passive: false });
    canvas.addEventListener('keydown', (e) => {
      const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '+', '=', '-', 'r', 'R', '0', 'Home'];
      if (!keys.includes(e.key)) return;
      e.preventDefault();
      if (e.key === 'ArrowLeft') yaw = Math.max(baseYaw - MAX_YAW_DELTA, yaw - 0.05);
      else if (e.key === 'ArrowRight') yaw = Math.min(baseYaw + MAX_YAW_DELTA, yaw + 0.05);
      else if (e.key === 'ArrowUp') pitch = Math.max(basePitch - MAX_PITCH_DELTA, pitch - 0.05);
      else if (e.key === 'ArrowDown') pitch = Math.min(basePitch + MAX_PITCH_DELTA, pitch + 0.05);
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

  function draw() {
    if (renderSkipped) return;
    for (const method of METHODS) {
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
      const aspect = w / h;
      const fit = Math.min(1, aspect / IMAGE_ASPECT);
      const fitx = (fit * IMAGE_ASPECT) / aspect;
      const gridSpacing = (Math.min(w, h * IMAGE_ASPECT) * BASE_FIT_SCALE * zoom) / GRID_W;
      const pointDiameter = Math.max(2, Math.min(Math.round(20 * dpr), Math.ceil(1.35 * gridSpacing + 0.75)));
      gl.viewport(0, 0, w, h);
      gl.useProgram(v.program);
      gl.uniform2f(u.rotation, yaw, pitch);
      gl.uniform2f(u.pan, pan[0], pan[1]);
      gl.uniform1f(u.zoom, zoom * BASE_FIT_SCALE);
      gl.uniform1f(u.aspect, aspect);
      gl.uniform1f(u.pointSize, pointDiameter);
      if (v.calib) {
        const c = v.calib;
        gl.uniform3f(u.rawCenter, c.rawCenter[0], c.rawCenter[1], c.rawCenter[2]);
        gl.uniform1f(u.rawScale, c.rawScale);
        gl.uniform2f(u.rayScale, c.rayScale[0], c.rayScale[1]);
        gl.uniform2f(u.rayOffset, c.rayOffset[0], c.rayOffset[1]);
        gl.uniform2f(u.depthGauge, c.depthGauge[0], c.depthGauge[1]);
        gl.uniform3f(u.pivot, c.pivot[0], c.pivot[1], c.pivot[2]);
        gl.uniform2f(
          u.projection,
          2 * SHARED_FOCAL_RATIO * fitx,
          2 * SHARED_FOCAL_RATIO * IMAGE_ASPECT * fit,
        );
      }
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      if (v.count > 0 && v.calib) gl.drawArrays(gl.POINTS, 0, v.count);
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

    for (const method of METHODS) {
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

  function sortedQuantile(sorted, p) {
    if (!sorted.length) return 1;
    const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(p * (sorted.length - 1))));
    return sorted[idx];
  }

  function sortedTrimmedMean(sorted, loP = 0.05, hiP = 0.95) {
    if (!sorted.length) return 1;
    const lo = Math.floor(loP * (sorted.length - 1));
    const hi = Math.max(lo, Math.floor(hiP * (sorted.length - 1)));
    let sum = 0;
    for (let i = lo; i <= hi; i += 1) sum += sorted[i];
    return sum / (hi - lo + 1);
  }

  function fitDepthGauge(zSrcGrid, zRefGrid) {
    const srcVals = [];
    const refVals = [];
    const len = Math.min(zSrcGrid.length, zRefGrid.length);
    for (let i = 0; i < len; i += 1) {
      const zs = zSrcGrid[i];
      const zr = zRefGrid[i];
      if (zs > 0 && zr > 0) {
        srcVals.push(zs);
        refVals.push(zr);
      }
    }
    if (srcVals.length < 20) return [1, 0];

    const sSorted = Float32Array.from(srcVals).sort();
    const rSorted = Float32Array.from(refVals).sort();
    const sP005 = sortedQuantile(sSorted, 0.005);
    const sP01 = sortedQuantile(sSorted, 0.01);
    const sLo = sortedQuantile(sSorted, 0.05);
    const sHi = sortedQuantile(sSorted, 0.95);
    const rP01 = sortedQuantile(rSorted, 0.01);
    const rLo = sortedQuantile(rSorted, 0.05);
    const rHi = sortedQuantile(rSorted, 0.95);
    const medX = sortedQuantile(sSorted, 0.5);
    const medY = sortedQuantile(rSorted, 0.5);

    let n = 0;
    let sx = 0;
    let sy = 0;
    let sxx = 0;
    let syy = 0;
    let sxy = 0;
    for (let i = 0; i < srcVals.length; i += 1) {
      const x = srcVals[i];
      const y = refVals[i];
      if (x >= sLo && x <= sHi && y >= rLo && y <= rHi) {
        n += 1;
        sx += x;
        sy += y;
        sxx += x * x;
        syy += y * y;
        sxy += x * y;
      }
    }
    if (n < 10) return [medY / Math.max(1e-6, medX), 0];

    const varX = n * sxx - sx * sx;
    const varY = n * syy - sy * sy;
    const cov = n * sxy - sx * sy;
    const corr = varX > 1e-12 && varY > 1e-12 ? cov / Math.sqrt(varX * varY) : 0;
    const meanX = sx / n;
    const meanY = sy / n;

    // Strictly monotonic positive linear gauge (a > 0): aligns global depth scale & shift
    // while guarding near-tail quantiles (p05, p01, p005) against negative/clamped blowup.
    let a = corr >= 0.25 && cov > 0 ? cov / varX : medY / Math.max(1e-6, medX);
    let b = meanY - a * meanX;

    const minP05 = Math.max(0.65 * rLo, 0.45);
    const minP01 = Math.max(0.75 * rP01, 0.55);
    const minP005 = Math.max(0.65 * rP01, 0.48);
    let aMax = Infinity;
    if (meanX > sLo + 1e-5 && meanY > minP05) aMax = Math.min(aMax, (meanY - minP05) / (meanX - sLo));
    if (meanX > sP01 + 1e-5 && meanY > minP01) aMax = Math.min(aMax, (meanY - minP01) / (meanX - sP01));
    if (meanX > sP005 + 1e-5 && meanY > minP005) aMax = Math.min(aMax, (meanY - minP005) / (meanX - sP005));
    if (a > aMax) {
      a = Math.max(0.05, aMax);
      b = meanY - a * meanX;
    }
    return [a, b];
  }

  const IS_LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

  function calibrateClipMethods(selectedClip, buffers) {
    const fullGridCount = GRID_W * GRID_H;
    const rawStats = METHODS.map((method, idx) => {
      const info = selectedClip.methods[method];
      const rawBuf = buffers[idx];
      const C = info.center;
      const s = info.scale;
      let uxMin = Infinity;
      let uxMax = -Infinity;
      let uyMin = Infinity;
      let uyMax = -Infinity;

      // Fixed predicted camera timestamp is t = 7; only scan additional frames if t = 7 has missing pixels.
      const refFrameIdx = Math.min(7, Math.max(0, info.frames.length - 1));
      const fr7 = info.frames[refFrameIdx];
      const framesToScan = (fr7 && fr7.count >= fullGridCount)
        ? [fr7]
        : info.frames;

      for (const fr of framesToScan) {
        if (!fr || !fr.count) continue;
        if (IS_LITTLE_ENDIAN && (fr.offset & 3) === 0) {
          const f32 = new Float32Array(rawBuf, fr.offset, fr.count * 4);
          for (let i = 0; i < f32.length; i += 4) {
            const X = f32[i] * s + C[0];
            const Y = f32[i + 1] * s + C[1];
            const Z = -(f32[i + 2] * s + C[2]);
            if (!Number.isFinite(Z) || Z <= 1e-5) continue;
            const ux = X / Z;
            const uy = Y / Z;
            if (ux < uxMin) uxMin = ux;
            if (ux > uxMax) uxMax = ux;
            if (uy < uyMin) uyMin = uy;
            if (uy > uyMax) uyMax = uy;
          }
        } else {
          const dv = new DataView(rawBuf, fr.offset, fr.count * 16);
          for (let i = 0; i < fr.count; i += 1) {
            const base = i * 16;
            const X = dv.getFloat32(base, true) * s + C[0];
            const Y = dv.getFloat32(base + 4, true) * s + C[1];
            const Z = -(dv.getFloat32(base + 8, true) * s + C[2]);
            if (!Number.isFinite(Z) || Z <= 1e-5) continue;
            const ux = X / Z;
            const uy = Y / Z;
            if (ux < uxMin) uxMin = ux;
            if (ux > uxMax) uxMax = ux;
            if (uy < uyMin) uyMin = uy;
            if (uy > uyMax) uyMax = uy;
          }
        }
      }

      if (!Number.isFinite(uxMin) || uxMax <= uxMin) {
        uxMin = -0.5;
        uxMax = 0.5;
      }
      if (!Number.isFinite(uyMin) || uyMax <= uyMin) {
        uyMin = -0.5 / IMAGE_ASPECT;
        uyMax = 0.5 / IMAGE_ASPECT;
      }
      const uxSpan = Math.max(1e-6, uxMax - uxMin);
      const uySpan = Math.max(1e-6, uyMax - uyMin);
      const uxMid = 0.5 * (uxMin + uxMax);
      const uyMid = 0.5 * (uyMin + uyMax);

      const zGrid = new Float32Array(GRID_W * GRID_H);
      const zs = [];
      if (fr7 && fr7.count) {
        if (IS_LITTLE_ENDIAN && (fr7.offset & 3) === 0) {
          const f32 = new Float32Array(rawBuf, fr7.offset, fr7.count * 4);
          for (let i = 0; i < f32.length; i += 4) {
            const X = f32[i] * s + C[0];
            const Y = f32[i + 1] * s + C[1];
            const Z = -(f32[i + 2] * s + C[2]);
            if (!Number.isFinite(Z) || Z <= 1e-5) continue;
            zs.push(Z);
            const un = (X / Z - uxMid) / uxSpan;
            const vn = (Y / Z - uyMid) / uySpan;
            const gi = Math.min(GRID_W - 1, Math.max(0, Math.round((un + 0.5) * (GRID_W - 1))));
            const gj = Math.min(GRID_H - 1, Math.max(0, Math.round((0.5 - vn) * (GRID_H - 1))));
            zGrid[gj * GRID_W + gi] = Z;
          }
        } else {
          const dv = new DataView(rawBuf, fr7.offset, fr7.count * 16);
          for (let i = 0; i < fr7.count; i += 1) {
            const base = i * 16;
            const X = dv.getFloat32(base, true) * s + C[0];
            const Y = dv.getFloat32(base + 4, true) * s + C[1];
            const Z = -(dv.getFloat32(base + 8, true) * s + C[2]);
            if (!Number.isFinite(Z) || Z <= 1e-5) continue;
            zs.push(Z);
            const un = (X / Z - uxMid) / uxSpan;
            const vn = (Y / Z - uyMid) / uySpan;
            const gi = Math.min(GRID_W - 1, Math.max(0, Math.round((un + 0.5) * (GRID_W - 1))));
            const gj = Math.min(GRID_H - 1, Math.max(0, Math.round((0.5 - vn) * (GRID_H - 1))));
            zGrid[gj * GRID_W + gi] = Z;
          }
        }
      }
      const zSorted = Float32Array.from(zs).sort();
      return {
        info,
        uxMid,
        uyMid,
        uxSpan,
        uySpan,
        zGrid,
        zs,
        zP05: sortedQuantile(zSorted, 0.05),
        zP50: sortedQuantile(zSorted, 0.5),
        zP95: sortedQuantile(zSorted, 0.95),
      };
    });

    const refIdx = Math.max(0, METHODS.indexOf(REF_METHOD));
    const ref = rawStats[refIdx];
    const refSpan = (ref.zP95 - ref.zP05) / Math.max(1e-6, ref.zP50);
    const sceneScale = refSpan > MAX_CLIP_DEPTH_SPAN ? MAX_CLIP_DEPTH_SPAN / refSpan : 1;
    const sceneShift = 1 - sceneScale;

    const refZCanon = new Float32Array(ref.zGrid.length);
    for (let i = 0; i < ref.zGrid.length; i += 1) {
      const z = ref.zGrid[i];
      if (z > 0) refZCanon[i] = sceneScale * (z / Math.max(1e-6, ref.zP50)) + sceneShift;
    }

    const refDepthGauge = [sceneScale / Math.max(1e-6, ref.zP50), sceneShift];
    const refMapped = ref.zs.map((z) => Math.max(DEPTH_CLAMP_MIN, Math.min(DEPTH_CLAMP_MAX, refDepthGauge[0] * z + refDepthGauge[1])));
    const sharedPivot = [0, 0, -sortedTrimmedMean(Float32Array.from(refMapped).sort(), 0.05, 0.95)];

    return rawStats.map((st, idx) => {
      const depthGauge = idx === refIdx
        ? refDepthGauge
        : fitDepthGauge(st.zGrid, refZCanon);

      return {
        rawCenter: st.info.center,
        rawScale: st.info.scale,
        rayScale: [
          1 / (st.uxSpan * SHARED_FOCAL_RATIO),
          1 / (st.uySpan * IMAGE_ASPECT * SHARED_FOCAL_RATIO),
        ],
        rayOffset: [
          -st.uxMid / (st.uxSpan * SHARED_FOCAL_RATIO),
          -st.uyMid / (st.uySpan * IMAGE_ASPECT * SHARED_FOCAL_RATIO),
        ],
        depthGauge,
        pivot: sharedPivot,
      };
    });
  }

  function resetView() {
    baseYaw = 0;
    basePitch = 0;
    yaw = baseYaw;
    pitch = basePitch;
    zoom = 1;
    pan = [0, 0];
    draw();
  }

  function startProgressLoop() {
    if (progressRaf !== null) return;
    const tickProgress = () => {
      if (ready && !video.paused && !renderSkipped && manifest) {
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

  async function playVideo(forceVisible = false) {
    if (!ready || (!visible && !forceVisible) || renderSkipped || userPaused || document.hidden) return;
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
    ready = false;
    root.dataset.ready = 'false';
    root.dataset.loading = 'true';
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
      v.calib = null;
      v.count = 0;
      v.uploaded = -1;
    }
    draw();

    try {
      const selected = manifest.clips.find((c) => c.id === id);
      if (!selected) throw new Error(`Demo ${id} not found in motion manifest.`);

      METHODS.forEach((m) => initMethodCanvas(m));

      const videoCandidates = getVideoCandidates(selected);
      const primaryBlobPromise = fetchVideoBlob(videoCandidates[0]).catch((err) => ({ __error: err }));
      const [buffers, primaryResult] = await Promise.all([
        Promise.all(METHODS.map((m) => fetchPossiblyGzipped(`./assets/motion/${selected.methods[m].file}`))),
        primaryBlobPromise,
      ]);
      if (token !== requestSeq) return;

      clip = selected;
      const calibrations = calibrateClipMethods(clip, buffers);
      METHODS.forEach((m, idx) => {
        const v = views.get(m);
        v.data = buffers[idx];
        v.info = clip.methods[m];
        v.calib = calibrations[idx];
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
      root.dataset.loading = 'false';
      root.dataset.clip = String(id);
      if (playBtn) playBtn.disabled = false;
      if (slider) slider.disabled = false;
      stepButtons.forEach((b) => { b.disabled = false; });

      currentFrame = -1;
      resetView();
      setSliderVisual(0);
      setFrame(0);
      if (statusEl) statusEl.textContent = '';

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
        METHODS.forEach((m) => initMethodCanvas(m));
        const res = await fetch('./assets/motion/selected-manifest.json');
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
      visible = true;
      void playVideo(true);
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
      if (ready && manifest && !renderSkipped) {
        const fps = manifest.fps || 5;
        setFrame(Math.min((manifest.frames || 20) - 1, Math.floor(meta.mediaTime * fps + 0.02)));
      }
      video.requestVideoFrameCallback(onVideoFrame);
    };
    video.requestVideoFrameCallback(onVideoFrame);
  } else {
    const fallbackTick = () => {
      if (ready && !video.seeking && !video.paused && !renderSkipped && manifest) {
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

  let dprMedia = null;
  function onDprChange() {
    watchDpr();
    draw();
  }
  function watchDpr() {
    if (dprMedia) dprMedia.removeEventListener('change', onDprChange);
    if (typeof window.matchMedia === 'function') {
      dprMedia = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
      dprMedia.addEventListener('change', onDprChange);
    }
  }
  watchDpr();

  section?.addEventListener('contentvisibilityautostatechange', (event) => {
    renderSkipped = Boolean(event.skipped);
    if (renderSkipped) {
      video.pause();
      stopProgressLoop();
    } else {
      draw();
      if (visible) void playVideo();
    }
  });

  if (window.location.protocol === 'file:') {
    void start();
  } else {
    new IntersectionObserver(
      (entries) => {
        const latest = entries[entries.length - 1];
        visible = Boolean(latest?.isIntersecting);
        if (visible) {
          if (!startPromise) void start();
          else void playVideo();
        } else {
          video.pause();
          stopProgressLoop();
        }
      },
      { rootMargin: '250px', threshold: 0.05 },
    ).observe(root);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      video.pause();
      stopProgressLoop();
    } else {
      void playVideo();
    }
  });
})();
