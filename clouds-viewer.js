'use strict';

(() => {
  const root = document.querySelector('#clouds-viewer');
  const section = document.querySelector('#clouds');
  if (!root) return;

  const statusEl = document.querySelector('#cloud-status');
  const errorEl = document.querySelector('#cloud-error');
  const sceneButtons = Array.from(document.querySelectorAll('[data-cloud-scene]'));
  const viewModeButtons = Array.from(document.querySelectorAll('[data-cloud-view]'));
  const sizeInput = document.querySelector('#cloud-size');
  const sizeOutput = document.querySelector('#cloud-size-value');
  const resetBtn = document.querySelector('#cloud-reset');
  const refCanvas = document.querySelector('#cloud-reference');
  const activeLabelEl = document.querySelector('#cloud-active-label');
  const metaDatasetEl = document.querySelector('#cloud-meta-dataset');
  const metaTargetEl = document.querySelector('#cloud-meta-target');
  const metaPointsEl = document.querySelector('#cloud-meta-points');

  // Aligned strictly with collaborator UI: 5 selected scenes × 4 compared methods
  const METHODS = ['anysplat', 'nopo4d', 'dggt', 'dtgt'];
  const SCENE_META = {
    '17': { demo: 'demo_1', displayDataset: 'DUT-VTUAV', fullLabel: 'demo_1 · DUT-VTUAV Scene 17' },
    '22': { demo: 'demo_2', displayDataset: 'DUT-VTUAV', fullLabel: 'demo_2 · DUT-VTUAV Scene 22' },
    '12': { demo: 'demo_3', displayDataset: 'DUT-VTUAV', fullLabel: 'demo_3 · DUT-VTUAV Scene 12' },
    dynamic6: { demo: 'demo_4', displayDataset: 'Dynamic_LTR', fullLabel: 'demo_4 · Dynamic_LTR Scene 22' },
    flir11: { demo: 'demo_5', displayDataset: 'FLIR_ADAS', fullLabel: 'demo_5 · FLIR_ADAS Scene 11' },
  };

  const MAX_CACHE_SCENES = 5;
  const SHARED_FOCAL_RATIO = 1.35;
  const MAX_SCENE_DEPTH_SPAN = 0.65;
  const DEPTH_CLAMP_MIN = 0.25;
  const DEPTH_CLAMP_MAX = 2.2;
  const REF_METHOD = 'dtgt';
  const cacheOrder = [];
  const sceneCache = new Map();

  let manifest = null;
  let startPromise = null;
  let activeScene = '17';
  let activeLoadScene = null;
  let loadedScene = null;
  let detailMode = true;
  let yaw = 0;
  let pitch = 0;
  let zoom = 2.6;
  let pan = [0, 0];
  let requestSeq = 0;
  let renderSkipped = false;

  const views = [];
  const referenceImg = new Image();
  let referenceLoadedScene = '17';
  let referencePendingScene = '17';
  referenceImg.onload = () => {
    referenceLoadedScene = referencePendingScene;
    drawReference();
  };
  referenceImg.onerror = () => {
    referencePendingScene = null;
  };
  referenceImg.src = './assets/clouds-v2/scene17-reference.webp';

  const VERTEX_SHADER = `
    attribute vec3 position;
    attribute vec3 referenceColor;
    attribute vec3 modelColor;
    uniform vec2 rotation;
    uniform vec2 pan;
    uniform vec3 rawCenter;
    uniform float rawScale;
    uniform vec2 rayScale;
    uniform vec2 rayOffset;
    uniform vec2 depthGauge;
    uniform vec3 pivot;
    uniform vec4 projection;
    uniform float zoom;
    uniform float aspect;
    uniform float pointSize;
    uniform float colorMode;
    varying vec3 color;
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
          (projection.x * p.x + projection.z * d) * zoom + pan.x * d / aspect,
          (projection.y * p.y + projection.w * d) * zoom + pan.y * d,
          zClip,
          d
        );
        gl_PointSize = pointSize;
      }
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
    root.dataset.loading = 'false';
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
      'rotation', 'pan', 'rawCenter', 'rawScale', 'rayScale', 'rayOffset',
      'depthGauge', 'pivot', 'projection', 'zoom', 'aspect', 'pointSize', 'colorMode',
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

    const view = { method, canvas, gl, program: null, buffer: null, u: {}, count: 0, info: null, calib: null };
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
          const cached = sceneCache.get(loadedScene);
          const arr = cached?.buffers?.[idx];
          if (arr) {
            view.gl.bindBuffer(view.gl.ARRAY_BUFFER, view.buffer);
            view.gl.bufferData(view.gl.ARRAY_BUFFER, arr, view.gl.STATIC_DRAW);
            view.count = arr.length / 9;
          }
          if (cached?.calibrations?.[idx]) {
            view.calib = cached.calibrations[idx];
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
      try { canvas.setPointerCapture(event.pointerId); } catch {}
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
      if (!pointers.delete(event.pointerId)) return;
      if (pointers.size === 1) {
        const remaining = pointers.values().next().value;
        dragState = {
          x: remaining.x,
          y: remaining.y,
          yaw,
          pitch,
          pan: [...pan],
          isPan: false,
        };
      } else {
        dragState = null;
      }
    };
    canvas.addEventListener('pointerup', releasePointer);
    canvas.addEventListener('pointercancel', releasePointer);
    canvas.addEventListener('lostpointercapture', releasePointer);
    canvas.addEventListener('contextmenu', (event) => event.preventDefault());
    canvas.addEventListener('dblclick', () => resetView());

    canvas.addEventListener('wheel', (event) => {
      event.preventDefault();
      const delta = event.deltaMode === 1 ? event.deltaY * 18 : event.deltaMode === 2 ? event.deltaY * 240 : event.deltaY;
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
    if (!refCanvas || renderSkipped) return;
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
    if (!referenceImg.complete || !referenceImg.naturalWidth) return;

    const iw = referenceImg.naturalWidth;
    const ih = referenceImg.naturalHeight;
    const region = manifest?.detail_regions?.[referenceLoadedScene] || null;
    const scale = Math.min(w / iw, h / ih) * (detailMode && region ? 2.6 : 0.92);
    let cx = iw / 2;
    let cy = ih / 2;
    if (detailMode && region) {
      const [x, y, rw, rh] = region;
      cx = x + rw / 2;
      cy = y + rh / 2;
    }
    ctx.drawImage(referenceImg, w / 2 - cx * scale, h / 2 - cy * scale, iw * scale, ih * scale);

    if (!detailMode && region) {
      const [x, y, rw, rh] = region;
      const rx = w / 2 - cx * scale + x * scale;
      const ry = h / 2 - cy * scale + y * scale;
      ctx.strokeStyle = '#FF9E57';
      ctx.lineWidth = Math.max(1.5, 1.5 * dpr);
      ctx.strokeRect(rx, ry, rw * scale, rh * scale);
    }
  }

  function drawAll() {
    if (renderSkipped) return;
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

      if (v.info && v.calib) {
        const c = v.calib;
        const [iw, ih] = v.info.raw_resolution;
        const aspect = w / h;
        const fit = Math.min(1, aspect / (iw / ih));
        const fitx = (fit * (iw / ih)) / aspect;
        const piv = detailMode ? c.roiPivot : c.fullPivot;
        gl.uniform3f(u.rawCenter, c.rawCenter[0], c.rawCenter[1], c.rawCenter[2]);
        gl.uniform1f(u.rawScale, c.rawScale);
        gl.uniform2f(u.rayScale, c.rayScale[0], c.rayScale[1]);
        gl.uniform2f(u.rayOffset, c.rayOffset[0], c.rayOffset[1]);
        gl.uniform2f(u.depthGauge, c.depthGauge[0], c.depthGauge[1]);
        gl.uniform3f(u.pivot, piv[0], piv[1], piv[2]);
        gl.uniform4f(
          u.projection,
          ((2 * c.sharedFocal) / iw) * fitx,
          ((2 * c.sharedFocal) / ih) * fit,
          0,
          0,
        );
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
      // Always display authentic pre-refinement model colors (aligned with collaborator clouds.js)
      gl.uniform1f(u.colorMode, 1);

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

  function calibrateSceneClouds(entries, buffers, roi) {
    const rawStats = METHODS.map((method, idx) => {
      const info = entries[method];
      const arr = buffers[idx];
      const [iw, ih] = info.raw_resolution;
      const K = info.intrinsics;
      const fx = K[0][0];
      const fy = K[1][1];
      const cx = K[0][2];
      const cy = K[1][2];
      const C = info.center;
      const s = info.scale;
      const zGrid = new Float32Array(iw * ih);
      const zs = [];

      for (let j = 0; j < arr.length; j += 9) {
        const X = arr[j] * s + C[0];
        const Y = arr[j + 1] * s + C[1];
        const Z = -(arr[j + 2] * s + C[2]);
        if (!Number.isFinite(Z) || Z <= 1e-5) continue;
        zs.push(Z);
        const ui = Math.round(fx * (X / Z) + cx);
        const vi = Math.round(-fy * (Y / Z) + cy);
        if (ui >= 0 && ui < iw && vi >= 0 && vi < ih) {
          zGrid[vi * iw + ui] = Z;
        }
      }
      const zSorted = Float32Array.from(zs).sort();
      return {
        method,
        info,
        iw,
        ih,
        fx,
        fy,
        cx,
        cy,
        zGrid,
        zP05: sortedQuantile(zSorted, 0.05),
        zP50: sortedQuantile(zSorted, 0.5),
        zP95: sortedQuantile(zSorted, 0.95),
      };
    });

    const refIdx = Math.max(0, METHODS.indexOf(REF_METHOD));
    const ref = rawStats[refIdx];
    const refSpan = (ref.zP95 - ref.zP05) / Math.max(1e-6, ref.zP50);
    const sceneScale = refSpan > MAX_SCENE_DEPTH_SPAN ? MAX_SCENE_DEPTH_SPAN / refSpan : 1;
    const sceneShift = 1 - sceneScale;

    const refZCanon = new Float32Array(ref.zGrid.length);
    const refMappedAll = [];
    const refMappedRoi = [];
    const [refRx, refRy, refRw, refRh] = roi || [0, 0, ref.iw, ref.ih];
    for (let vi = 0; vi < ref.ih; vi += 1) {
      const rowOff = vi * ref.iw;
      for (let ui = 0; ui < ref.iw; ui += 1) {
        const z = ref.zGrid[rowOff + ui];
        if (z > 0) {
          const zc = sceneScale * (z / Math.max(1e-6, ref.zP50)) + sceneShift;
          refZCanon[rowOff + ui] = zc;
          const zClamped = Math.max(DEPTH_CLAMP_MIN, Math.min(DEPTH_CLAMP_MAX, zc));
          refMappedAll.push(zClamped);
          if (roi && ui >= refRx && ui <= refRx + refRw && vi >= refRy && vi <= refRy + refRh) {
            refMappedRoi.push(zClamped);
          }
        }
      }
    }

    const refFullPivotZ = sortedTrimmedMean(Float32Array.from(refMappedAll).sort(), 0.05, 0.95);
    const refRoiSorted = Float32Array.from(refMappedRoi).sort();
    // When an ROI spans a large foreground-vs-background depth discontinuity (IQR > 0.08),
    // use a lower foreground quantile (p15) instead of the bimodal median/p25 cliff so all methods pivot on the subject.
    const refRoiIQR = refRoiSorted.length >= 10
      ? sortedQuantile(refRoiSorted, 0.75) - sortedQuantile(refRoiSorted, 0.25)
      : 0;
    const roiQuantile = refRoiIQR > 0.08 ? 0.15 : 0.5;
    const sharedFullPivot = [0, 0, -refFullPivotZ];

    return rawStats.map((st, idx) => {
      const { info, iw, ih, fx, fy, cx, cy, zGrid } = st;
      const sharedFocal = SHARED_FOCAL_RATIO * iw;
      const cxShared = iw / 2;
      const cyShared = ih / 2;
      const depthGauge = idx === refIdx
        ? [sceneScale / Math.max(1e-6, ref.zP50), sceneShift]
        : fitDepthGauge(zGrid, refZCanon);

      const mappedRoi = [];
      const arr = buffers[idx];
      const C = info.center;
      const s = info.scale;
      const [rx, ry, rw, rh] = roi || [0, 0, iw, ih];
      if (roi) {
        for (let j = 0; j < arr.length; j += 9) {
          const X = arr[j] * s + C[0];
          const Y = arr[j + 1] * s + C[1];
          const zRaw = -(arr[j + 2] * s + C[2]);
          if (!Number.isFinite(zRaw) || zRaw <= 1e-5) continue;
          const u = fx * (X / zRaw) + cx;
          const v = -fy * (Y / zRaw) + cy;
          if (u >= rx && u <= rx + rw && v >= ry && v <= ry + rh) {
            const zView = Math.max(DEPTH_CLAMP_MIN, Math.min(DEPTH_CLAMP_MAX, depthGauge[0] * zRaw + depthGauge[1]));
            mappedRoi.push(zView);
          }
        }
      }

      const zRoi = mappedRoi.length >= 10
        ? sortedQuantile(Float32Array.from(mappedRoi).sort(), roiQuantile)
        : refFullPivotZ;

      const roiCenterU = roi ? rx + rw / 2 : cxShared;
      const roiCenterV = roi ? ry + rh / 2 : cyShared;
      const roiPivot = [
        ((roiCenterU - cxShared) / sharedFocal) * zRoi,
        -((roiCenterV - cyShared) / sharedFocal) * zRoi,
        -zRoi,
      ];

      return {
        rawCenter: C,
        rawScale: s,
        rayScale: [fx / sharedFocal, fy / sharedFocal],
        rayOffset: [(cx - cxShared) / sharedFocal, (cyShared - cy) / sharedFocal],
        depthGauge,
        fullPivot: sharedFullPivot,
        roiPivot,
        sharedFocal,
      };
    });
  }

  async function fetchSceneData(sceneKey) {
    if (sceneCache.has(sceneKey)) {
      evictCacheIfNeeded(sceneKey);
      return sceneCache.get(sceneKey);
    }
    const entries = manifest.scenes[sceneKey];
    const buffers = await Promise.all(
      METHODS.map(async (method) => {
        const res = await fetch(`./assets/clouds-v2/${entries[method].file}`);
        if (!res.ok) throw new Error(`Could not load ${method} 3D point cloud (${res.status}).`);
        return new Float32Array(await res.arrayBuffer());
      }),
    );
    const calibrations = calibrateSceneClouds(entries, buffers, manifest.detail_regions?.[sceneKey] || null);
    const data = { buffers, calibrations };
    sceneCache.set(sceneKey, data);
    evictCacheIfNeeded(sceneKey);
    return data;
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
    root.dataset.loading = 'true';

    sceneButtons.forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.cloudScene === sceneKey));
    });

    if (manifest.cases?.[sceneKey]?.reference) {
      const nextRefSrc = `./assets/clouds-v2/${manifest.cases[sceneKey].reference}`;
      if (referencePendingScene !== sceneKey) {
        referencePendingScene = sceneKey;
        referenceImg.src = nextRefSrc;
      }
    }

    for (const v of views) v.count = 0;
    drawAll();

    try {
      const entries = manifest.scenes[sceneKey];
      const { buffers, calibrations } = await fetchSceneData(sceneKey);
      if (token !== requestSeq) return;

      loadedScene = sceneKey;
      views.forEach((v, i) => {
        const arr = buffers[i];
        v.info = entries[METHODS[i]];
        v.calib = calibrations[i];
        v.gl.bindBuffer(v.gl.ARRAY_BUFFER, v.buffer);
        v.gl.bufferData(v.gl.ARRAY_BUFFER, arr, v.gl.STATIC_DRAW);
        v.count = arr.length / 9;
      });

      const meta = SCENE_META[sceneKey] || {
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

      if (referencePendingScene !== sceneKey) {
        referencePendingScene = sceneKey;
        referenceImg.src = `./assets/clouds-v2/${manifest.cases[sceneKey].reference}`;
      }
      if (refCanvas) {
        refCanvas.setAttribute('aria-label', `Fixed reference image for ${meta.fullLabel}, frame ${targetFrame}`);
      }

      if (statusEl) statusEl.textContent = '';
      root.dataset.ready = 'true';
      root.dataset.loading = 'false';
      root.dataset.scene = sceneKey;
      resetView();
    } catch (err) {
      if (token !== requestSeq) return;
      activeLoadScene = null;
      loadedScene = null;
      showError(err?.message || 'Failed to load 3D point-cloud data.');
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
        await loadScene(activeScene);
      } catch (err) {
        showError(err?.message || 'Unable to initialize 3D point-cloud viewer.');
      }
    })();
    return startPromise;
  }

  sceneButtons.forEach((btn) => {
    btn.addEventListener('click', async () => {
      const key = btn.dataset.cloudScene;
      if (!key || !SCENE_META[key]) return;
      activeScene = key;
      sceneButtons.forEach((sib) => sib.setAttribute('aria-pressed', String(sib === btn)));
      await start();
      if (manifest && (activeLoadScene !== key || (errorEl && !errorEl.hidden))) {
        void loadScene(key);
      }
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

  sizeInput?.addEventListener('input', () => {
    updateSliderVisual(sizeInput);
    drawAll();
  });

  resetBtn?.addEventListener('click', () => resetView());

  updateSliderVisual(sizeInput);
  new ResizeObserver(() => drawAll()).observe(root);

  let dprMedia = null;
  function onDprChange() {
    watchDpr();
    drawAll();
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
    if (!renderSkipped) {
      if (!startPromise) void start();
      else drawAll();
    }
  });

  if (window.location.protocol === 'file:') {
    void start();
  } else {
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
  }
})();
