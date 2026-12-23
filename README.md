# KineSim Lab v2 — Hyper-Realistic Biomechanics & FE Simulation Suite

A complete, installable biomechanics simulation system integrating:
1. **MoveKit Exercise Database** (`movekit-dev/exercise-database`) — Live CDN fetch with offline cached dataset, filtering, muscle targeting, and kinematic exercise profiles.
2. **Articulated 3D Human Muscle Rig** (`robin38n/human-muscle-rig`) — Hyper-realistic WebGL2 PBR rendering featuring ACES Filmic tone mapping, procedural PMREM studio HDR lighting, high-resolution procedural striated muscle fiber albedo/bump/roughness textures, cortical bone micro-textures, aponeurosis sheen, sculpted fusiform muscle bellies, dynamic activation/strain heatmaps, X-Ray skeleton mode, and unobstructed Flexbox viewport with `ResizeObserver`.
3. **Flexodeal Finite-Element Workbench** (`sfu-nml/flexodeal`) — Exact pennation/aponeurosis kinematics (`α₀`, `θ₀`, `L_f`), contractile voxel schematic canvas, and one-click export of `parameters.prm`, `activation.dat`, `bdy_strain.dat`, and `markers.dat` plus CLI commands.
4. **Synchronized Reference Video Engine** — Load local MP4/WebM files, direct URLs, or YouTube embeds side-by-side with the 3D rig with speed control (`0.25x`–`2x`), looping, and phase-synced rep animation.

---

## Quick Start / Installation

### Option A: One-Click Local Server (Python)
```bash
# Linux / macOS
chmod +x install.sh start.sh
./install.sh
./start.sh
```
```powershell
# Windows
start.bat
```
Then open **http://localhost:8000** in your browser.

### Option B: Node.js / Vite Development Server
```bash
npm install
npm run dev
```
Then open **http://localhost:5173**.

### Option C: Docker Compose
```bash
docker compose up --build
```
Then open **http://localhost:8000**.

---

## Project Architecture

```text
KineSim-Lab-v2/
├── index.html                    # Main application entry point (works standalone or via Vite)
├── package.json                  # Node.js / Vite / Three.js dependencies & scripts
├── vite.config.js                # Vite build & proxy configuration
├── requirements.txt              # Python FastAPI backend dependencies
├── Dockerfile                    # Containerized deployment image
├── docker-compose.yml            # Multi-service launch definition
├── install.sh / start.sh / start.bat
├── backend/
│   ├── main.py                   # FastAPI server: serves UI, caches MoveKit data, generates Flexodeal zips
│   └── flexodeal_engine.py       # Pure-Python Flexodeal geometry & .prm/.dat file generator
└── src/
    ├── css/
    │   └── styles.css            # Dark clinical studio UI, unobstructed Flexbox layout
    ├── data/
    │   └── exercises.js          # MoveKit CDN loader + comprehensive offline exercise database
    ├── simulation/
    │   └── flexodeal.js          # Exact pennation trigonometry, FE config & file exporter
    ├── scene/
    │   ├── pbrTextures.js        # Procedural high-res striated muscle, bone, tendon & lab floor PBR maps
    │   ├── MuscleRig.js          # Sculpted anatomical 3D rig with FK animation & strain heatmaps
    │   └── SceneManager.js       # WebGL2 PBR renderer, PMREM studio HDR, shadows, ResizeObserver
    └── app.js                    # State controller, video sync, UI bindings, animation loop
```
