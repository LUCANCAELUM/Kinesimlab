# KineSim Lab v3.0

**Interactive Hyper-3D Biomechanics Studio, Real-Time EMG Spectral Workbench & Flexodeal Finite Element Pathology Lab**

![KineSim Lab v3.0 Hyper-3D Biomechanics Studio](./docs/images/hero-studio.jpg)

KineSim Lab v3.0 is a full-stack Node.js + Vite + Three.js biomechanics workstation designed for visualizing human musculoskeletal motion, computing Hill-type contractile dynamics, analyzing live surface electromyography (sEMG) spectra, and generating finite-element (FE) input bundles for the Flexodeal continuum-mechanics solver—including an interactive muscle tear and fatigue micro-trauma pathology simulator.

---

## Table of Contents

- [Key Features](#key-features)
  - [Hyper-3D Écorché Muscle Rig & Biological PBR Pipeline](#hyper-3d-écorché-muscle-rig--biological-pbr-pipeline)
  - [Hill-Type Biomechanics & Live sEMG Spectral Telemetry](#hill-type-biomechanics--live-semg-spectral-telemetry)
  - [Flexodeal FE Workbench & Pathology Simulation Mode](#flexodeal-fe-workbench--pathology-simulation-mode)
  - [12-Exercise MoveKit Database & Reference Video Sync](#12-exercise-movekit-database--reference-video-sync)
- [Architecture & Project Structure](#architecture--project-structure)
- [Quick Start](#quick-start)
- [Controls & Viewport Guide](#controls--viewport-guide)
- [Mathematical Models](#mathematical-models)
- [Backend API Reference](#backend-api-reference)
- [Exported File Formats](#exported-file-formats)
- [Docker & Legacy Files Note](#docker--legacy-files-note)
- [License & Attribution](#license--attribution)

---

## Key Features

### Hyper-3D Écorché Muscle Rig & Biological PBR Pipeline

![KineSim Lab Hyper-3D Anatomical Muscle Striations](./docs/images/muscle-anatomy.jpg)

Every anatomical structure in KineSim Lab is procedurally generated in WebGL with zero external texture dependencies, delivering studio-grade organic depth and crisp high-frequency muscle striations:

- **1024×1024 Procedural Skeletal Muscle PBR Suite (`src/scene/pbrTextures.js`)**: Synthesizes 18 macro fascicle bundle ridges, 360 curved myofibrils, endomysium fascia, micro-capillary branching, and serrated aponeurosis tendon caps alongside Sobel tangent-space `normalMap`, crevice `aoMap`, and glistening epimysium `roughnessMap`.
- **Additional Material Suites**: 512×512 cortical bone (`map`, `normalMap`, `roughnessMap`), 512×512 braided collagen tendon fibers, 1024×1024 studio laboratory floor with protractor dial markings, and a radial contact-shadow decal—all tuned with GPU-supported `maxAnisotropy`.
- **Sculpted Multi-Head Geometry (`src/scene/MuscleRig.js`)**: Uses vertex-displaced 3D fascicle ridges, asymmetric muscle-belly tapering, `bendX`/`bendZ` bone-wrapping curves, `uv2` coordinates for ambient occlusion, and computed tangent vectors across layered anatomical groups:
  - **Upper Torso & Shoulders**: 3-band Pectoralis Major, 5-lobe multipennate Deltoids, 3-part Trapezius, 3-layer Latissimus Dorsi, 4-slip Serratus Anterior, 8-pack Rectus Abdominis with tendinous intersections and Linea Alba, and the Thoracolumbar Fascia diamond.
  - **Arms & Forearms**: 2-head Biceps Brachii + Brachialis, 3-head horseshoe Triceps, sculpted forearm bellies, and articulated hands with thumb and four fingers.
  - **Lower Body**: Sculpted Glutes, Quadriceps (Vastus Medialis Obliquus, Vastus Lateralis, Rectus Femoris), Sartorius, glistening Iliotibial (IT) bands, Hamstrings, Adductor Magnus, diamond Gastrocnemius + Soleus + thick Achilles tendon, Tibialis Anterior, Peroneus, and arched anatomical feet with five toes.
  - **Axial Skeleton & Head**: Sculpted cranium, brow, nasal ridge, zygomatic arches, mandible, Masseter, Temporalis, Sternocleidomastoid (SCM), 8 pairs of flattened ribs, and intervertebral discs.
- **Custom Subsurface Scattering (SSS) Shader**: Enhances muscle materials via `onBeforeCompile` with a Fresnel arterial subsurface glow that is preserved across every cloned muscle group so backlighting naturally warms thin fiber edges.
- **Studio Softbox Lighting (`src/scene/SceneManager.js`)**: Combines `RoomEnvironment` IBL, warm key / cool rim / amber kicker / fill directional lights, `RectAreaLightUniformsLib` photographic warm & cool strip softboxes, radial contact shadow decal, `polygonOffset` protractor dial, and damped camera preset transitions. Automatically detects software WebGL (SwiftShader/llvmpipe) to keep rendering responsive without altering scene geometry or simulation logic.

---

### Hill-Type Biomechanics & Live sEMG Spectral Telemetry

- **Real-Time Hill-Type Engine (`src/simulation/biomechanics.js`)**: Evaluates active force-length, passive elastic force-length, and concentric/eccentric force-velocity curves every frame for the selected muscle group and exercise phase.
- **Multi-Mode Heatmap Visualization**: Toggle instantly between **PBR** (realistic biological tissue), **EMG** (neural activation intensity), and **FE** (von Mises / tensile stress distribution) across the entire 3D figure.
- **Live sEMG Oscilloscope**: Renders continuous time-domain surface EMG waveforms responsive to muscle activation, contraction phase, and load.
- **Spectral EMG Frequency Distribution (Recharts Island — `src/components/EmgSpectrumChart.jsx`)**: Displays a live **20–460 Hz** Welch Power Spectral Density (PSD) `AreaChart` segmented into motor unit recruitment bands:
  - **Type I (Slow Oxidative)**: `20–90 Hz` (Cyan)
  - **Type IIa (Fast Oxidative-Glycolytic)**: `90–210 Hz` (Amber)
  - **Type IIx (Fast Glycolytic)**: `210–460 Hz` (Rose)
  - Tracks live **MDF** (Median Frequency), **MPF** (Mean Power Frequency), band power percentages, and triggers a **`SHIFT ↓`** spectral compression alert when fatigue or tissue pathology pushes median firing frequencies downward.
- **Comparison Snapshots & CSV Export**: Save biomechanical snapshots to `localStorage` (`kinesim_snapshots_v3`) for side-by-side comparison, or export full session history as `kinesim_telemetry.csv`.

---

### Flexodeal FE Workbench & Pathology Simulation Mode

![KineSim Lab Flexodeal FE Mesh & Pathology Tear Simulation](./docs/images/fe-pathology.jpg)

The right-hand **Flexodeal FE** tab bridges real-time kinematics with continuum finite-element preprocessing (`src/simulation/flexodeal.js`):

- **Architectural Parameter Controls**: Adjust muscle length, width, thickness, aponeurosis geometry, pennation angle, peak activation, maximum longitudinal strain, global mesh refinements, simulation duration, time steps, and specific tension (kPa).
- **Derived Continuum Metrics**: Computes optimal fiber length ($L_f$), effective pennation angle ($\theta_0$), muscle volume ($\text{cm}^3$), PCSA ($\text{cm}^2$), architectural gear ratio (AGR), maximum isometric force ($F_{\max}$), and peak muscle stress (kPa).
- **Interactive Pathology Simulation Mode**:
  - **5 Clinical Presets**: Healthy Baseline, Grade I Strain (Micro-tear), Grade II Partial Tear, Fatigue Micro-Trauma, and MTJ Avulsion Tear.
  - **Interactive Voxel Mesh Schematic**: Displays intact fascicles, ruptured void cavities, retracted fiber stubs, crack-tip stress concentration halos, micro-fissures, and myotendinous junction (MTJ) shear avulsion zones. **Click directly on the FE mesh** to relocate the tear epicenter in real time.
  - **Cyclic Fatigue Accumulation**: Use **`+10 Cyclic Reps`** to simulate repetitive sarcomere Z-disc disruption and watch damage fractions, void percentage, residual force retention, estimated recovery weeks, and crack-tip $K_t$ update live alongside **3D trauma highlighting** on the anatomical rig.
  - **Reset Damage**: Return instantly to baseline intact tissue.
- **One-Click Solver Exports**: Download individual `.prm`/`.dat` input files or call the Express backend to stream a deflated ZIP bundle ready for `./build/flexodeal parameters.prm`.

---

### 12-Exercise MoveKit Database & Reference Video Sync

The left panel integrates a curated catalog of **12 articulated 3D exercises** (`src/data/exercises.js`), enriched with coaching cues, antagonist mappings, moment arms, ROM radians, bodyweight ratios, dynamic Ground Reaction Forces (GRF), and optional live metadata cached from `movekit-dev/exercise-database`:

| Exercise | Category | Biomechanical Prop |
| :--- | :--- | :--- |
| Dumbbell Bicep Curl | Isolation | `dumbbell` |
| Barbell Back Squat | Compound | `barbell_back` |
| Overhead Shoulder Press | Compound | `dumbbell` |
| Standing / Flat Chest Press | Compound | `barbell_hands` |
| Romanian Deadlift (RDL) | Hinge | `barbell_hands` |
| Bent-Over Barbell Row | Compound | `barbell_hands` |
| Dumbbell Lateral Raise | Isolation | `dumbbell` |
| Standing Calf Raise | Isolation | `none` |
| Alternating Forward Lunge | Unilateral | `dumbbell` |
| Overhead Tricep Extension | Isolation | `dumbbell` |
| Barbell Good Morning | Hinge | `barbell_back` |
| Alternating High Knee Drive | Core | `none` |

The **Ref Video** tab lets you load a local video file, direct URL, or YouTube link, mirror the video horizontally, synchronize playback with the 3D exercise phase, and record **form checkpoints** (`+ Mark Phase`).

---

## Architecture & Project Structure

```text
KineSim-Lab/
├── server.js                        # Express 5 server, API routes, Vite middleware / SPA fallback
├── vite.config.js                   # Vite 6 config (esbuild automatic JSX, port 3000, sourcemaps)
├── package.json                     # Scripts & dependencies (Node.js v22, Express 5, Three.js, React 19, Recharts, JSZip)
├── index.html                       # Application shell, topbar controls, 3D viewport & 3-tab lab panel
├── metadata.json                    # App metadata and description
├── docs/
│   └── images/
│       ├── hero-studio.jpg          # Studio hero banner showcase
│       ├── muscle-anatomy.jpg       # Close-up écorché muscle PBR texture showcase
│       └── fe-pathology.jpg         # Flexodeal FE mesh & pathology tear showcase
├── src/
│   ├── app.js                       # State orchestration, UI bindings, animation loop, snapshot persistence
│   ├── css/
│   │   └── styles.css               # Dark laboratory theme, responsive sidebars, telemetry styling
│   ├── components/
│   │   └── EmgSpectrumChart.jsx     # React + Recharts 20–460 Hz sEMG PSD chart island
│   ├── data/
│   │   └── exercises.js             # 12 curated 3D exercises, EMG weights, cues & MoveKit loader
│   ├── scene/
│   │   ├── pbrTextures.js           # 1024px muscle, 512px bone/tendon, floor & contact shadow generators
│   │   ├── MuscleRig.js             # Hyper-3D sculpted anatomical rig, SSS shader & joint kinematics
│   │   └── SceneManager.js          # Three.js renderer, softbox lighting, shadows, cameras & software GL guard
│   └── simulation/
│       ├── biomechanics.js          # Hill-type force-length/velocity math, curves & EMG oscilloscope
│       └── flexodeal.js             # Pennation/PCSA solver, voxel damage field, pathology metrics & exports
├── Dockerfile                       # Legacy container definition (see note below)
└── docker-compose.yml               # Legacy compose file (see note below)
```

---

## Quick Start

### Prerequisites

- **Node.js** `>= 20` (tested on `v22.24.0`)
- **npm** `>= 10`

### Installation & Local Development

```bash
# Install dependencies
npm install

# Start the Express 5 + Vite 6 development server on http://0.0.0.0:3000
npm run dev
```

### Production Build & Start

```bash
# Build client bundle into dist/
npm run build

# Run Express 5 production server (serves dist/ + API routes on port 3000)
npm start
```

### Syntax & Lint Check

```bash
# Runs node --check across server, scene, simulation, and data modules
npm run lint
```

### Available npm Scripts

| Script | Command | Purpose |
| :--- | :--- | :--- |
| `npm run dev` | `node server.js` | Launches Express API + Vite dev middleware on port `3000` |
| `npm run build` | `vite build` | Produces production bundle + sourcemaps in `dist/` |
| `npm run preview` | `vite preview --host 0.0.0.0 --port 3000` | Previews static build without Express API routes |
| `npm start` | `NODE_ENV=production node server.js` | Serves production `dist/` assets + `/api/*` endpoints |
| `npm run lint` | `node --check ...` | Syntax-checks backend and core simulation/scene modules |

---

## Controls & Viewport Guide

### Topbar Controls
- **`« Exercises` / `Lab Panel »`**: Collapse or expand the left exercise catalog and right laboratory panel for unobstructed 3D inspection.
- **View Modes**: Switch muscle shading between **PBR** tissue, **EMG** activation heatmap, and **FE** stress heatmap.
- **`X-Ray`**: Reveals underlying cortical bone, ribs, and intervertebral discs through translucent musculature.
- **`Vectors`**: Toggles 3D Ground Reaction Force (GRF) and Center of Mass (CoM) vector arrows.
- **`Props`**: Shows or hides exercise equipment (dumbbells, back barbell, hand barbell).

### Camera & Transport
- **Orbit / Zoom / Pan**: Drag to orbit, scroll to zoom, right-drag to pan around the anatomical model.
- **Camera Presets**: Smoothly damped transitions to **`3/4 Hero`**, **`Front`**, **`Side`**, **`Back`**, **`Upper`**, and **`Lower`**.
- **Playback & Scrubber**: **`Pause` / Play**, **`‹` / `›`** step ±5% through the repetition cycle, or scrub continuously along the phase timeline.
- **Hover / Click Muscle**: Hover to inspect live muscle activation and anatomical details; click to focus telemetry and Flexodeal FE parameters on that muscle group.

### Flexodeal Pathology Controls
- Select a pathology preset or toggle pathology mode manually, adjust severity, tear location, and micro-trauma sliders, **click anywhere inside the voxel schematic canvas** to reposition the tear epicenter, and click **`+10 Cyclic Reps`** to simulate fatigue progression.

---

## Mathematical Models

### 1. Hill-Type Muscle Architecture & Force
For pennation angle $\alpha_0$, thickness $T$, length $L$, width $W$, and specific tension $\sigma_0$:

$$L_f = \min\!\left(\frac{T}{\sin \alpha_0},\ 0.95\,L\right), \qquad V = 0.78\,L\,W\,T$$

$$\text{PCSA} = \frac{V}{L_f}\cos\alpha_0, \qquad F_{\max} = \text{PCSA}\cdot \sigma_0, \qquad F_{\text{peak}} = F_{\max}\cdot a \cdot \cos\alpha_0$$

Architectural gear ratio (AGR) is approximated as $\text{AGR} = 1.0 + 0.35\sin\alpha_0$.

### 2. Inglis Crack-Tip Stress Concentration (Pathology Mode)
Given normalized tear severity $s$, ruptured void fraction $f_v$, and peak boundary crack-tip intensity $c_{\max}$:

$$K_t = \min\!\left(4.2,\ 1.0 + 1.85\sqrt{\max(0.02,\ 0.65\,s + 1.4\,f_v)} + 0.65\,c_{\max}\right)$$

$$\sigma_{\text{tear}} = K_t \cdot \sigma_{\text{peak}}$$

Residual contractile force retention scales downward with mean continuum damage $\bar{d}$ and void fraction $f_v$:

$$R_F = \max\!\left(0.18,\ 1.0 - 0.72\,\bar{d} - 0.45\,f_v\right)$$

### 3. Stulen–DeLuca sEMG Power Spectral Density
Live spectral power across $f \in [20, 460]\text{ Hz}$ combines activation/load-driven high-frequency motor unit recruitment (Henneman's size principle) with fatigue- and pathology-driven spectral compression:

$$S(f) \propto \frac{f_H^4 f^2}{(f^2 + f_L^2)(f^4 + f_H^4)}$$

Increasing fatigue or tissue damage lowers both $f_L$ and $f_H$, shifting Median Frequency (**MDF**) and Mean Power Frequency (**MPF**) to the left and activating the **`SHIFT ↓`** warning indicator.

---

## Backend API Reference

All routes are served by `server.js` (Express 5) on port `3000`.

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Returns service status, runtime version, and uptime in seconds |
| `GET` | `/api/movekit/exercises` | Proxies and caches up to 120 exercises from `movekit-dev/exercise-database` (30-min TTL) with graceful offline fallback |
| `POST` | `/api/flexodeal/kinematics` | Computes fiber length, $\theta_0$, volume, PCSA, $F_{\max}$, peak force, peak stress, and AGR |
| `POST` | `/api/flexodeal/export` | Streams a deflated ZIP bundle containing Flexodeal input files and optional `damage_field.dat` |

### Sample `POST /api/flexodeal/kinematics` Request

```json
{
  "muscle_name": "Biceps Brachii",
  "muscle_length": 0.28,
  "muscle_width": 0.045,
  "muscle_thickness": 0.032,
  "aponeurosis_length": 0.14,
  "aponeurosis_thickness": 0.0025,
  "pennation_deg": 12.0,
  "peak_activation": 0.9,
  "max_strain": 0.2,
  "num_refinements": 3,
  "time_steps": 200,
  "duration": 2.0,
  "specific_tension_kpa": 300
}
```

### Sample `POST /api/flexodeal/export` Pathology Extension

Include the optional `pathology` object to embed the continuum damage block in `parameters.prm` and bundle `damage_field.dat`:

```json
{
  "muscle_name": "Biceps Brachii",
  "pathology": {
    "enabled": true,
    "type": "partial_tear",
    "severity": 0.62,
    "location": 0.48,
    "micro_trauma": 0.42,
    "cycles": 20
  }
}
```

---

## Exported File Formats

| File | Description |
| :--- | :--- |
| `parameters.prm` | Complete Flexodeal mesh, material, simulation, and optional pathology subsections |
| `activation.dat` | Time-series neural excitation profile (`time(s) activation(0..1)`) |
| `bdy_strain.dat` | Prescribed longitudinal boundary strain schedule (`time(s) longitudinal_strain`) |
| `markers.dat` | 3D tendon, aponeurosis, midline, and belly centroid tracking coordinates |
| `damage_field.dat` | Per-voxel continuum damage grid (`row col u_norm v_norm damage_index local_stress_kpa state`), included when Pathology Mode is active |
| `kinesim_telemetry.csv` | Exported session telemetry table from the Telemetry tab |
| `flexodeal_<muscle>[_pathology].zip` | Compressed solver bundle generated server-side via `JSZip` (includes `README.txt`) |

To run the exported bundle in Flexodeal:

```bash
./build/flexodeal parameters.prm
```

---

## Docker & Legacy Files Note

The repository originated from an imported v2 archive (`LUCANCAELUM/Kinesimlab`). While the existing `Dockerfile` and `docker-compose.yml` remain in the root directory from the earlier Python FastAPI architecture, **KineSim Lab v3.0 runs entirely on Node.js (`v22`), Express 5, and Vite 6** via `npm run dev` or `npm run build && npm start`.

---

## License & Attribution

Built upon the imported `LUCANCAELUM/Kinesimlab` repository and modernized to KineSim Lab v3.0 with Three.js, React 19, Recharts, Express 5, Vite 6, and JSZip. Optional exercise catalog enrichment references `movekit-dev/exercise-database`.
