# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Computer vision, 3D/4D reconstruction, and infrared perception researchers, reviewers, and technical readers inspecting dynamic thermal reconstruction outputs in desktop and mobile browsers over static HTTP (e.g., GitHub Pages or local `python -m http.server`).

## Product Purpose

Present the academic research project showcase and interactive inspection environment for **DTGT: Feedforward 4D Reconstruction of Dynamic Thermal Scenes** (ICML 2027 submission), strictly aligned with the collaborator demo's curated scenes and compared methods while incorporating the near-final manuscript's complete analytical evidence: synchronized 20-frame 4D WebGL point clouds across 3 curated `DUT-VTUAV` clips (`NoPo4D`, `DGGT`, `DTGT`), linked 4-method novel-view 3D point clouds across 5 curated scenes (`DUT-VTUAV`, `Dynamic_LTR`, `FLIR_ADAS` comparing `AnySplat`, `NoPo4D`, `DGGT`, `DTGT`), 5-case × 6-method held-out novel-view rendering Split-Wipe and live Magma error-map (`|Pred − GT|`) comparisons with per-image PSNR (`PhysIR-Splat`, `AnySplat`, `NoPoSplat`, `NoPo4D`, `DGGT`, `DTGT`), crisp vector Figure 2 (`method.svg`), interactive Speed–Accuracy Pareto and cross-benchmark PSNR charts, verbatim Abstract and Figures 1/2/6/9–14, Tables 1–9 benchmarks (including ThermoInst fine-tuned baselines, ablations, and dynamic segmentation), ThermoInst dataset composition & annotations, and BibTeX citation metadata.

## Positioning

Pairs synchronized 5 fps infrared videos and real-time WebGL 3D/4D point-cloud inspection with split-wipe 2D novel-view comparators and publication-grade tables—zero external CDN or backend runtime requirements.

## Operating Context

Static HTML, CSS, and vanilla JavaScript project deployed as a static site (`.nojekyll`, relative `./` paths) and served over static HTTP (`https://ylingu.github.io/infrared-reconstruction-demo/` or `python -m http.server`). Pre-bundled media (`assets/frames/`, `assets/render-comparison/`, `assets/paper/`, `assets/scene17-cloud.js`) work offline too, while WebGL binary clouds (`assets/clouds-v2/`, `assets/motion/`) load on demand via `fetch()` over HTTP with clear graceful fallbacks on `file://`.

## Capabilities and Constraints

- Full English academic conference project page structure across nine sections: Abstract (`#abstract`), Dynamic 4D Reconstruction (`#dynamic-4d`), Novel-View 3D Point Clouds (`#clouds`), Novel-View Synthesis & 2D Comparisons (`#comparison`), Method Overview (`#method`), Quantitative Results (`#results`), ThermoInst Dataset (`#thermoinst`), Downstream Analysis & Motion Inspection (`#analysis`, retaining `#masks` and `#reconstruction` anchors), and BibTeX (`#bibtex`).
- Immutable legacy dataset assets: never modify, crop, move, or re-encode pre-existing `assets/scene17.*`, `assets/mask-*.*`, `assets/compare/*`, `assets/scene17-cloud.js`, `viewer.js`, or `tools/prepare_assets.py`, and never touch `../.git`.
- Strict scientific attribution: distinguish `Reference` (Ground Truth), `Ours` (`DTGT`), and `Baseline` (`AnySplat`, `NoPoSplat`, `NoPo4D`, `DGGT`, `PhysIR-Splat`, `DGGT + TAPIP3D`, `DGGT + RIFE`, `PhysIR (Default TI)`). Keep approximate `scene17` cloud labeled `Approximate Geometry Preview` and distinguish 4 observed input frames (`00, 05, 10, 15`) from 16 held-out targets.
- Anonymous review compliance: keep authors anonymous (`Anonymous Authors`), and keep Paper PDF / Code / Dataset links pending (`Under Review` / `Coming Soon`) until public release.
- Responsive interactive playback: continuous silent 5 fps autoplay loops by default, while honoring `prefers-reduced-motion: reduce` by starting paused and snapping transitions without motion.

## Brand Commitments

- Beihang University (BUAA) screen VI color identity (`#005BAC` Beihang Blue, `#003DA6` Hover Blue, `#009BDE` Sky Focus, `#EAF3FC` Soft Tint).
- Dual-modality thermal data encoding distinguishing static scene structure (`#6EC8BD`) from dynamic motion regions (`#FF9E57`).

## Evidence on Hand

- `assets/motion/`: 5 synchronized 20-frame aerial thermal clips (`DUT-VTUAV` scenes 06, 21, 24, 03, 04) with `.webm`/`.mp4` reference videos and gzip-compressed WebGL 4D surfaces for `DTGT`, `NoPo4D`, `DGGT`, and `AnySplat`.
- `assets/clouds-v2/`: 9 linked-camera target-time expected-depth 3D surface scenes across `DUT-VTUAV`, `Dynamic_LTR`, and `FLIR_ADAS` for `AnySplat`, `NoPo4D`, `DGGT`, and `DTGT`.
- `assets/render-comparison/`: 5 curated held-out test cases across all 3 datasets comparing GT against `DTGT` and 5 baselines with verified full-image PSNR.
- `assets/frames/` and `assets/inputs/`: 20-frame GT vs. `DTGT` sequence (`Dynamic_LTR` `scene22`) with 4 input frames (`00, 05, 10, 15`).
- `assets/paper/`: High-resolution Figures 1, 2, 6, 13, and 14 synced from the near-final `DTGT_ICML2027` manuscript alongside verbatim Abstract and Tables 1–9.
- Preserved `scene17` assets: `assets/scene17.*`, `assets/scene17-cloud.js`, `assets/compare/*`, `assets/mask-*.*`.

## Product Principles

- **Scientific honesty over cosmetic completeness**: Never fabricate metrics, never obscure figure pixels with floating UI badges, never mislabel baselines as `Ours`, and state exact visualization protocols.
- **Direct artifact inspection first**: Put live 4D/3D WebGL point clouds and split-wipe frame comparators directly inline without forcing modal flows.
- **Zero-dependency portability**: Bundle fonts, icons, scripts, and data locally with relative paths and no external CDNs.
- **Accessible precision**: Support keyboard navigation, pointer/touch scrubbing, legible typography (`>= 12px` floor), WCAG AA contrast across light and dark viewports, and `prefers-reduced-motion`.

## Accessibility & Inclusion

- Meet WCAG 2.1 AA contrast (`>= 4.5:1` text and controls, `>= 3:1` large text and focus indicators) across both light paper surfaces and dark optical viewports.
- Full keyboard accessibility for 3D orbit/zoom/reset (`Arrow` keys, `+/-`, `Home`, `R`, `0`), timeline seek sliders, split-wipe curtain sliders, figure enlarge `<dialog>`, and ARIA tablists.
- Non-color cues (text labels, pressed states, `Input Frame` / `Held-Out Target` badges) accompany color differentiation everywhere.
