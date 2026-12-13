# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Computer vision, 3D/4D reconstruction, and infrared perception researchers, reviewers, and technical readers inspecting dynamic thermal reconstruction outputs in desktop and mobile browsers over static HTTP (e.g., GitHub Pages or local `python -m http.server`).

## Product Purpose

Present the academic research project showcase and interactive inspection environment for **DTGT: Feedforward 4D Reconstruction of Dynamic Thermal Scenes** (ICML 2027 submission), strictly aligned with the collaborator demo's curated scenes and compared methods while incorporating the near-final manuscript's complete analytical evidence: synchronized 20-frame 4D WebGL point clouds across 3 curated `DUT-VTUAV` clips (`NoPo4D`, `DGGT`, `DTGT`), linked 4-method novel-view 3D point clouds across 5 curated scenes (`DUT-VTUAV`, `Dynamic_LTR`, `FLIR_ADAS` comparing `AnySplat`, `NoPo4D`, `DGGT`, `DTGT`), 5-case × 6-method held-out novel-view rendering Split-Wipe and live Magma error-map (`|Pred − GT|`) comparisons with per-image PSNR (`PhysIR-Splat`, `AnySplat`, `NoPoSplat`, `NoPo4D`, `DGGT`, `DTGT`), crisp vector Figure 2 (`method.svg`), interactive Speed–Accuracy Pareto and cross-benchmark PSNR charts, verbatim Abstract and Figures 1/2/6/8–14, Tables 1–9 benchmarks (including ThermoInst fine-tuned baselines, ablations, and dynamic segmentation), ThermoInst dataset composition & annotations, and BibTeX citation metadata.

## Positioning

Pairs synchronized 5 fps infrared videos and real-time WebGL 3D/4D point-cloud inspection with split-wipe 2D novel-view comparators and publication-grade tables—zero external CDN or backend runtime requirements.

## Operating Context

Static HTML, CSS, and vanilla JavaScript project deployed as a static site (`.nojekyll`, relative `./` paths) and served over static HTTP (`https://ylingu.github.io/infrared-reconstruction-demo/` or `python -m http.server`). Pre-bundled media (`assets/render-comparison/`, `assets/paper/`) work offline for Split Wipe and paper figures, while WebGL binary point clouds (`assets/clouds-v2/`, `assets/motion/`) and live Magma error-map pixel readback require static HTTP with clear graceful fallbacks on `file://`.

## Capabilities and Constraints

- Full English academic conference project page structure across nine sections: Abstract (`#abstract`), Dynamic 4D Reconstruction (`#dynamic-4d`), Novel-View 3D Point Clouds (`#clouds`), Novel-View Synthesis (`#comparison`), Method Overview (`#method`), Quantitative Evaluation (`#results`), ThermoInst Dataset (`#thermoinst`), Component Ablations & Downstream Evaluation (`#analysis`), and BibTeX (`#bibtex`).
- Immutable legacy dataset assets: never modify, crop, move, or re-encode pre-existing `assets/scene17.*`, `assets/mask-*.*`, `assets/compare/*`, `assets/scene17-cloud.js`, `viewer.js`, or `tools/prepare_assets.py`, and never touch `../.git`; these files remain untouched on disk and are no longer loaded or shown in the aligned UI.
- Strict scientific attribution & collaborator alignment: display only scenes and compared methods aligned with the collaborator UI (`3` Dynamic 4D clips × `3` dynamic methods; `5` 3D cloud scenes × `4` methods; `5` novel-view synthesis cases × `6` methods), distinguish `Reference` (Ground Truth), `Ours` (`DTGT`), and `Baseline` (`PhysIR-Splat`, `AnySplat`, `NoPoSplat`, `NoPo4D`, `DGGT`), and distinguish 4 observed input frames (`00, 05, 10, 15`) from 16 held-out targets.
- Anonymous review compliance: keep authors anonymous (`Anonymous Authors`), strip any internal server paths from manifests, and keep Paper PDF / Code / Dataset links pending (`Under Review` / `Coming Soon`) until public release.
- Responsive interactive playback: continuous silent 5 fps autoplay loops by default, while honoring `prefers-reduced-motion: reduce` by starting paused and snapping transitions without motion.

## Brand Commitments

- Beihang University (BUAA) screen VI color identity (`#005BAC` Beihang Blue, `#003DA6` Hover Blue, `#009BDE` Sky Focus, `#EAF3FC` Soft Tint).
- Dual-modality thermal data encoding distinguishing static scene structure (`#6EC8BD`) from dynamic motion regions (`#FF9E57`).

## Evidence on Hand

- `assets/motion/`: 3 curated collaborator 20-frame aerial thermal clips (`DUT-VTUAV` scenes 06, 21, 24 via `selected-manifest.json`) with `.webm`/`.mp4` reference videos and gzip-compressed WebGL 4D surfaces for `DTGT`, `NoPo4D`, and `DGGT`.
- `assets/clouds-v2/`: 5 curated collaborator linked-camera target-time expected-depth 3D surface scenes (`17`, `22`, `12`, `dynamic6`, `flir11` across `DUT-VTUAV`, `Dynamic_LTR`, and `FLIR_ADAS`) for `AnySplat`, `NoPo4D`, `DGGT`, and `DTGT` with authentic model-rendered colors.
- `assets/render-comparison/`: 5 curated held-out test cases across all 3 datasets comparing GT against `DTGT` and 5 baselines (`PhysIR-Splat`, `AnySplat`, `NoPoSplat`, `NoPo4D`, `DGGT`) via Split Wipe and live shared-scale Magma `|Pred − GT|` error maps with verified full-image PSNR.
- `assets/paper/`: Crisp vector Figure 2 (`method.svg`) and high-resolution Figures 1, 6, 8, 9, 10, 11, 12, 13, and 14 synced from the near-final `DTGT_ICML2027` manuscript alongside verbatim Abstract, interactive Table 2 Pareto / Cross-Benchmark PSNR charts, and Tables 1–9.
- Untouched legacy files preserved on disk (excluded from UI): `assets/scene17.*`, `assets/scene17-cloud.js`, `viewer.js`, `assets/compare/*`, `assets/mask-*.*`, `tools/prepare_assets.py`.

## Product Principles

- **Scientific honesty over cosmetic completeness**: Never fabricate metrics, never obscure figure pixels with floating UI badges, never mislabel baselines as `Ours`, and state exact visualization protocols.
- **Direct artifact inspection first**: Put live 4D/3D WebGL point clouds and split-wipe frame comparators directly inline without forcing modal flows.
- **Zero-dependency portability**: Bundle fonts, icons, scripts, and data locally with relative paths and no external CDNs.
- **Accessible precision**: Support keyboard navigation, pointer/touch scrubbing, legible typography (`>= 12px` floor), WCAG AA contrast across light and dark viewports, and `prefers-reduced-motion`.

## Accessibility & Inclusion

- Meet WCAG 2.1 AA contrast (`>= 4.5:1` text and controls, `>= 3:1` large text and focus indicators) across both light paper surfaces and dark optical viewports.
- Full keyboard accessibility for 3D orbit/zoom/reset (`Arrow` keys, `+/-`, `Home`, `R`, `0`), timeline seek sliders, split-wipe curtain sliders, figure enlarge `<dialog>`, and ARIA tablists.
- Non-color cues (text labels, pressed states, `Input Frame` / `Held-Out Target` badges) accompany color differentiation everywhere.
