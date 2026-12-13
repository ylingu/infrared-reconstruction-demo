# DTGT: Feedforward 4D Reconstruction of Dynamic Thermal Scenes — Project Page

Static academic project page for **DTGT** (`ICML 2027` submission), built with plain HTML, CSS, and vanilla JavaScript (zero external CDNs, zero build step) for static HTTP hosting (e.g., GitHub Pages with `.nojekyll`).

## Local Preview

Run a local static server from `site-demo/` (required for WebGL binary point-cloud datasets fetched from `assets/motion/` and `assets/clouds-v2/`):

```powershell
python -m http.server 8123 --bind 127.0.0.1
```

Then open [http://127.0.0.1:8123/](http://127.0.0.1:8123/).

## Integrated Data & Assets

- **Dynamic 4D WebGL Point Clouds (`assets/motion/selected-manifest.json`, `motion-viewer.js`)**: Three collaborator-aligned synchronized 20-frame aerial thermal clips from `DUT-VTUAV` (`demo3` Scene 06, `demo4` Scene 21, `demo5` Scene 24), pairing 5 fps reference videos (`.webm` + `.mp4` fallback) with synchronized `DTGT (Ours)`, `NoPo4D`, and `DGGT` expected-depth 4D surfaces.
- **Novel-View 3D Point Clouds (`assets/clouds-v2/manifest.json`, `clouds-viewer.js`)**: Five collaborator-aligned linked-camera target-time 3D surface scenes across `DUT-VTUAV` (scenes 17, 22, 12), `Dynamic_LTR` (scene 22 / `dynamic6`), and `FLIR_ADAS` (scene 11 / `flir11`) comparing `AnySplat`, `NoPo4D`, `DGGT`, and `DTGT (Ours)` with `Detail ROI` / `Full Scene` and point-size controls in model-rendered colors.
- **Held-Out Multi-Method Novel-View Synthesis (`assets/render-comparison/`, `app.js`)**: Five held-out test cases across `DUT-VTUAV`, `Dynamic_LTR`, and `FLIR_ADAS` comparing Ground Truth against `DTGT (Ours)`, `PhysIR-Splat`, `AnySplat`, `NoPoSplat`, `NoPo4D`, and `DGGT` via interactive Split Wipe and live shared-scale Magma `|Pred − GT|` error maps with per-image PSNR readouts.
- **Manuscript Figures & Benchmarks (`assets/paper/`)**: Crisp vector Figure 2 (`method.svg`), high-resolution Figures 1, 6, 8, 9, 10, 11, 12, 13, and 14, interactive Table 2 Speed–Accuracy Pareto and Cross-Benchmark PSNR charts, verbatim Abstract, and Tables 1–9 (including ThermoInst fine-tuned baselines, Tables 6 & 8 ablations, and Table 9 dynamic segmentation) synced from the near-final ICML 2027 manuscript.
- **Preserved Legacy Files (Immutable, Unused in UI)**: Pre-existing `assets/scene17.*`, `assets/scene17-cloud.js`, `viewer.js`, `assets/compare/*`, `assets/mask-*.*`, and `tools/prepare_assets.py` remain untouched on disk and are not loaded by the page.
- **Self-hosted Typography (`assets/fonts/`)**: Local WOFF2 subsets for `Source Serif 4`, `IBM Plex Sans`, and `IBM Plex Mono`.

## Remaining Placeholders

Search for `<!-- REPLACE:` in `index.html` once double-blind review concludes:
1. Final author list and institutional affiliations (header & BibTeX).
2. Public Paper / arXiv PDF URL and public Code / ThermoInst dataset release links.
