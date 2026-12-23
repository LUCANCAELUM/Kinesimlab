# KineSim Lab — v5 Clinical Rehab & 3D Biomechanics Studio

KineSim Lab is an interactive **3D biomechanics, clinical rehabilitation, and finite-element (FE) muscle pathology workbench** running on a full-stack **Node.js / Express 5 + Vite 6 + Three.js WebGL2 + React 19 / Recharts** architecture.

![KineSim Lab 3D Biomechanics Studio](docs/images/hero-studio.jpg)

---

## Highlights (v5 Clinical Rehab Suite)

### Hyper-3D Anatomical Rig & Studio Stage
- **Sculpted Écorché Muscle Model**: High-resolution fusiform muscle bellies with 3D fascicle grooves, Sobel normal/clearcoat maps, ambient occlusion crevices, dual-lobe Fresnel subsurface scattering, polished orbital sclera globes, and superficial bilateral **cephalic** & **great saphenous veins**.
- **Anatomical Layer Dissection Slider**: Smoothly peel layers from `0.0` (Bone) → `1.0` (Deep) → `2.0` (Superficial Muscles) → `3.0` (Fascia & Tendons) → `4.0` (Translucent Skin Dermis).
- **Interactive 3D Clipping Slice Plane**: Toggle `Y` (axial), `X` (sagittal), or `Z` (coronal) cross-section planes to slice cleanly through both the full human rig and the volumetric 3D FE tear specimen.
- **3D Muscle Line-of-Action & Moment-Arm Arc (`LOA`)**: Projects live origin-to-insertion vectors, perpendicular lever moment arms, and sweep arcs directly on the selected muscle's primary joint pivot.
- **Living Motion & Studio Polish**: Curved crane-arc camera transitions, elastic **Rig ↔ FE3D** morph transitions, damped exercise-to-exercise joint blending, thoracic breathing expansion, cervical gaze stabilization, gyroscopic Center-of-Mass (CoM) gimbal, pulsing bilateral GRF ripple rings, beveled dual-tier studio dais, cyclorama lighting dome, and **Cinematic Auto-Tour Presentation Mode**.

![Hyper-Realistic Muscle Fascicle Anatomy](docs/images/muscle-anatomy.jpg)

### Clinical Biomechanics & Viscoelastic Restraint
- **Hill-Type Active + Passive Engine**: Real-time $F_m(t) = F_0 [a(t) \cdot f_l(L_{\text{norm}}) \cdot f_v(V_{\text{norm}}) + f_p(L_{\text{norm}})] \cos\alpha(t)$ coupled with dynamic pennation angle $\alpha(t)$, Poisson volume-preserving muscle bulge, tendon tension glow, and neuromuscular fatigue tremor.
- **Kelvin-Voigt Viscoelastic Ligament Restraint**: Dedicated Pro Controls sliders for **Passive Joint Stiffness ($K_p$, N·m/rad)** and **Viscosity Coefficient ($C_v$, N·m·s/rad)** simulating rate-dependent ligament restraint and energy dissipation during eccentric movements, updating the dashed passive Hill curve live.
- **Bilateral Left vs Right Limb Asymmetry Mode**: Toggle unilateral deficit (`0–60%`), select injured limb (`L`/`R`), inspect live **Limb Symmetry Index (LSI %)** status, and view asymmetric bilateral GRF arrows & contact ripples directly in 3D.
- **ROM Deficit & Clinical Impingement Overlay**: Normative active ROM ceilings with pulsing 3D joint impingement halo rings highlighting painful arcs and simulated stiffness restrictions.

### Interactive 3D Volumetric FE Pathology Workbench
- **Chamfered Hexahedral Tear Mesh**: Interactive `RoundedBoxGeometry` voxel specimen with machined caliper end-clamps, sweeping longitudinal stress-flow ring, staggered wave assembly animation, and helical contraction twist.
- **Tear, Micro-Trauma & MTJ Avulsion Modes**: Visualize internal void cavities, retracted fiber stubs, crack-tip stress concentration halos ($K_t$), and **click any 3D voxel** to relocate the tear epicenter live.
- **Peak Strain-Rate Tendon Avulsion Alarm**: Monitors instantaneous and peak longitudinal strain rate (`%/s`) against a damage-degraded MTJ avulsion yield threshold.
- **Exportable Solver Bundles**: One-click **ZIP bundle** containing `parameter_file.prm`, `damage_field.dat`, `activation.dat`, `strain.dat`, `markers.dat`, plus CSV telemetry.

![Volumetric FE Tear Mesh & Pathology Simulation](docs/images/fe-pathology.jpg)

### Telemetry, Charts & Clinical Workflow
- **Live EMG Oscilloscope & Spectral PSD (Recharts)**: Real-time multi-channel EMG traces alongside Welch-style Power Spectral Density bands (**Type I**, **Type IIa**, **Type IIx**) with live **MDF / MPF** frequency compression alerts.
- **4 Clinical Rehab Recharts Islands**:
  - **Bilateral Limb Symmetry & Balance** (`Torque`, `GRF %`, `Power`)
  - **Torque-Angle Viscoelastic Hysteresis Loop** (Concentric load vs Eccentric unload + dissipated energy `J`)
  - **Joint Compression & Shear Force Breakdown** (with shear risk status & insertion angle)
  - **Multi-Phase Return-to-Sport (RTS) Progression** (`Ph1 Iso` → `Ph2 Conc` → `Ph3 Ecc` → `Ph4 RTS`)
- **Multi-Rep Fatigue Simulator & Custom Protocol Builder**: Built-in clinical presets plus user-defined `Sets × Reps @ %1RM`, eccentric `Tempo`, and `Rest` intervals coupled optionally into FE micro-trauma.
- **AI-Free Video & Webcam Digital Goniometer**: Local video upload or live camera feed with an interactive 3-point angle protractor overlay synced against the 3D rig.
- **Local-Only Patient Cohort Folders & Reports**: Organize snapshots, Scenario A vs B clinical comparisons (with Recharts delta chart), and angle checks per patient folder in `localStorage`, with JSON import/export and standalone printable HTML/PDF clinical reports.
- **Responsive Desktop & Tablet Layout**: Docked 3-column studio layout on desktop, gracefully reflowing to stacked viewport-first layout on tablets and narrow screens.

---

## Project Architecture

```text
├── server.js                      # Express 5 server & REST API (/api/health, /api/movekit, /api/flexodeal)
├── index.html                     # Main studio UI & modal layout
├── vite.config.js                 # Vite 6 config (esbuild automatic JSX for Recharts islands)
├── package.json
├── docs/images/                   # Illustrated README assets
│   ├── hero-studio.jpg
│   ├── muscle-anatomy.jpg
│   └── fe-pathology.jpg
└── src/
    ├── app.js                     # Application controller, animation loop & event wiring
    ├── css/styles.css             # Dark clinical theme + tablet responsive rules
    ├── data/exercises.js          # 12 articulated MoveKit exercises & EMG profiles
    ├── scene/
    │   ├── SceneManager.js        # WebGL2 renderer, cyclorama, dais, slice plane, camera swoops & auto-tour
    │   ├── MuscleRig.js           # Sculpted écorché rig, SSS shader, veins, asymmetry, LOA arcs & ROM halos
    │   ├── VolumetricFeMesh.js    # Interactive 3D chamfered FE tear mesh & stress-flow ring
    │   └── pbrTextures.js         # Procedural muscle/tendon/bone/floor PBR texture generators
    ├── simulation/
    │   ├── biomechanics.js        # Hill-type + Kelvin-Voigt viscoelastic engine & canvas renderers
    │   ├── flexodeal.js           # FE kinematics, voxel damage field, avulsion strain-rate risk & exports
    │   ├── asymmetry.js           # Bilateral LSI, joint compression/shear, hysteresis loop & RTS plan
    │   ├── romDeficit.js          # Clinical active ROM ceilings & impingement mapping
    │   ├── workoutSim.js          # Multi-rep fatigue presets & custom protocol builder
    │   ├── patientStore.js        # Local-only patient cohort folder persistence
    │   ├── poseTracker.js         # AI-free webcam/video 3-point digital goniometer
    │   └── reportExport.js        # Comparison summary, JSON export & printable HTML/PDF report builder
    └── components/
        ├── EmgSpectrumChart.jsx   # Recharts live spectral EMG PSD chart
        ├── CompareChart.jsx       # Recharts Scenario A vs B comparison bar chart
        └── ClinicalCharts.jsx     # Recharts Symmetry, Hysteresis, Joint Loads & RTS chart islands
```

---

## API Endpoints

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Server health status & version check |
| `GET` | `/api/movekit/exercises` | Exercise database metadata |
| `POST` | `/api/flexodeal/kinematics` | Server-side Flexodeal kinematics summary |
| `POST` | `/api/flexodeal/export` | Solver parameter export helper |

---

## Getting Started

```bash
# Install dependencies
npm install

# Start development server (Express 5 + Vite middleware on port 3000)
npm run dev

# Syntax-check all core JS modules
npm run lint

# Build production bundle
npm run build

# Start production server
npm start
```

> **Note:** All patient cohort folders, snapshots, and Scenario A/B comparisons stay strictly in browser `localStorage` with zero external cloud tracking. Use **Export JSON** or **Clinical Report (HTML/Print)** to archive or share sessions.
