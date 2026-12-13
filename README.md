# DTGT: Feedforward 4D Reconstruction of Dynamic Thermal Scenes — Project Page

Static academic project page for **DTGT** (`ICML 2027` submission), built with plain HTML, CSS, and vanilla JavaScript (zero external CDNs, zero build step) for static HTTP hosting (e.g., GitHub Pages with `.nojekyll`).

## Local Preview

Run a local static server from `site-demo/` (required for WebGL binary point-cloud datasets fetched from `assets/motion/` and `assets/clouds-v2/`):

```powershell
python -m http.server 8123 --bind 127.0.0.1
```

Then open [http://127.0.0.1:8123/](http://127.0.0.1:8123/).

## Integrated Data & Assets

- **Dynamic 4D WebGL Point Clouds (`assets/motion/`, `motion-viewer.js`)**: Five synchronized 20-frame aerial thermal clips from `DUT-VTUAV` (`demo3` Scene 06, `demo4` Scene 21, `demo5` Scene 24, `demo1` Scene 03, `demo2` Scene 04), each pairing a 5 fps reference video (`.webm` + `.mp4` fallback) with synchronized `DTGT (Ours)`, `NoPo4D`, `DGGT`, and optional static `AnySplat` expected-depth 4D surfaces.
- **Novel-View 3D Point Clouds (`assets/clouds-v2/`, `clouds-viewer.js`)**: Nine interactive linked-camera target-time 3D surface scenes across `DUT-VTUAV` (scenes 17, 22, 12), `Dynamic_LTR` (scenes 22, 13, 26), and `FLIR_ADAS` (scenes 11, 08, 17) comparing `AnySplat`, `NoPo4D`, `DGGT`, and `DTGT (Ours)` with `Detail ROI` / `Full Scene`, `Model Color` / `Reference Color`, and point-size controls.
- **Held-Out Multi-Method Novel-View Wipe (`assets/render-comparison/`, `app.js`)**: Five held-out test cases across `DUT-VTUAV`, `Dynamic_LTR`, and `FLIR_ADAS` comparing Ground Truth against `DTGT (Ours)`, `PhysIR-Splat`, `AnySplat`, `NoPoSplat`, `NoPo4D`, and `DGGT` with verified per-image full-frame PSNR readouts.
- **20-Frame Sequence Playback (`assets/frames/`, `assets/inputs/`, `app.js`)**: Full 20-frame Ground Truth vs. `DTGT (Ours)` sequence on `Dynamic_LTR` `scene22` explicitly distinguishing the 4 observed input frames (`00, 05, 10, 15`) from 16 held-out targets.
- **Manuscript Figures & Benchmarks (`assets/paper/`)**: High-resolution Figures 1, 2, 6, 13, and 14 plus verbatim Abstract and Tables 1–9 (including fine-tuned baselines, dynamic segmentation, ThermoInst composition, and corrected Table 6/8 ablations) synced from the near-final ICML 2027 manuscript.
- **Preserved `scene17` Assets (Immutable)**: `assets/scene17.*`, `assets/scene17-cloud.js`, `viewer.js`, `assets/compare/*`, `assets/mask-*.*`, and `tools/prepare_assets.py` remain untouched and live in `#comparison` (Scene 17 Baselines tab) and `#analysis` (Temporal Motion Masks & Static/Dynamic Cloud tabs).
- **Self-hosted Typography (`assets/fonts/`)**: Local WOFF2 subsets for `Source Serif 4`, `IBM Plex Sans`, and `IBM Plex Mono`.

## Remaining Placeholders

Search for `<!-- REPLACE:` in `index.html` once double-blind review concludes:
1. Final author list and institutional affiliations (header & BibTeX).
2. Public Paper / arXiv PDF URL and public Code / ThermoInst dataset release links.
