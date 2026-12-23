import express from 'express';
import JSZip from 'jszip';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// In-memory cache for MoveKit exercise catalog
let moveKitCache = {
  fetchedAt: 0,
  source: 'offline',
  exercises: []
};
const CACHE_TTL_MS = 1000 * 60 * 30; // 30 minutes

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function computeFlexodealKinematics(raw = {}) {
  const muscle_name = String(raw.muscle_name || 'Biceps Brachii');
  const muscle_length = clamp(Number(raw.muscle_length ?? 0.28), 0.05, 1.0);
  const muscle_width = clamp(Number(raw.muscle_width ?? 0.045), 0.01, 0.4);
  const muscle_thickness = clamp(Number(raw.muscle_thickness ?? 0.032), 0.005, 0.2);
  const aponeurosis_length = clamp(Number(raw.aponeurosis_length ?? 0.14), 0.02, 0.8);
  const aponeurosis_thickness = clamp(Number(raw.aponeurosis_thickness ?? 0.0025), 0.0005, 0.02);
  const pennation_deg = clamp(Number(raw.pennation_deg ?? 12.0), 1, 50);
  const peak_activation = clamp(Number(raw.peak_activation ?? 0.9), 0, 1);
  const max_strain = clamp(Number(raw.max_strain ?? 0.2), 0, 0.6);
  const num_refinements = Math.round(clamp(Number(raw.num_refinements ?? 3), 1, 6));
  const time_steps = Math.round(clamp(Number(raw.time_steps ?? 200), 20, 2000));
  const duration = clamp(Number(raw.duration ?? 2.0), 0.2, 30);
  const specific_tension_kpa = clamp(Number(raw.specific_tension_kpa ?? 300), 100, 600);

  const alphaRad = (pennation_deg * Math.PI) / 180;
  const sinA = Math.max(Math.sin(alphaRad), 1e-4);
  let fiberLength = muscle_thickness / sinA;
  fiberLength = Math.min(fiberLength, muscle_length * 0.95);
  const thetaRad = Math.asin(clamp(muscle_thickness / Math.max(fiberLength, 1e-5), -1, 1));
  const thetaDeg = (thetaRad * 180) / Math.PI;

  const volumeM3 = muscle_length * muscle_width * muscle_thickness * 0.78;
  const pcsaM2 = (volumeM3 / Math.max(fiberLength, 1e-5)) * Math.cos(alphaRad);
  const pcsaCm2 = pcsaM2 * 1e4;
  const maxIsometricForceN = pcsaM2 * specific_tension_kpa * 1000;
  const peakForceN = maxIsometricForceN * peak_activation * Math.cos(alphaRad);
  const peakStressKpa = (peakForceN / Math.max(pcsaM2, 1e-6)) / 1000;
  const architecturalGearRatio = Math.tan(alphaRad) > 1e-4 ? 1.0 + 0.35 * Math.sin(alphaRad) : 1.0;

  return {
    cfg: {
      muscle_name,
      muscle_length,
      muscle_width,
      muscle_thickness,
      aponeurosis_length,
      aponeurosis_thickness,
      pennation_deg,
      peak_activation,
      max_strain,
      num_refinements,
      time_steps,
      duration,
      specific_tension_kpa
    },
    alpha0_deg: Number(pennation_deg.toFixed(3)),
    theta0_deg: Number(thetaDeg.toFixed(3)),
    fiber_length_m: Number(fiberLength.toFixed(4)),
    volume_cm3: Number((volumeM3 * 1e6).toFixed(2)),
    pcsa_cm2: Number(pcsaCm2.toFixed(2)),
    pcsa_index: Number((pcsaCm2 / 100).toFixed(4)),
    max_isometric_force_n: Number(maxIsometricForceN.toFixed(2)),
    estimated_force_n: Number(peakForceN.toFixed(2)),
    peak_stress_kpa: Number(peakStressKpa.toFixed(1)),
    gear_ratio: Number(architecturalGearRatio.toFixed(3))
  };
}

function seededNoise(r, c, seed = 13) {
  const x = Math.sin(r * 127.1 + c * 311.7 + seed * 74.7) * 43758.5453;
  return x - Math.floor(x);
}

function generateDamageFieldDat(cfg, kin, pathology) {
  const cols = 10 + cfg.num_refinements * 2;
  const rows = 6;
  const sev = clamp(Number(pathology?.severity ?? 0), 0, 1);
  const fat = clamp(Number(pathology?.micro_trauma ?? 0), 0, 1);
  const loc = clamp(Number(pathology?.location ?? 0.5), 0.1, 0.9);
  const type = String(pathology?.type || 'none');
  const mtjTop = loc >= 0.5;

  const lines = [
    `# Flexodeal Voxel Damage Field — ${cfg.muscle_name}`,
    `# Type=${type} | Severity=${sev.toFixed(3)} | FatigueMicroTrauma=${fat.toFixed(3)} | Location=${loc.toFixed(3)}`,
    '# row col u_norm v_norm damage_index local_stress_kpa state'
  ];

  let damagedCount = 0;
  let voidCount = 0;
  let maxCrack = 0;

  for (let r = 0; r < rows; r++) {
    const cy = (r + 0.5) / rows;
    for (let c = 0; c < cols; c++) {
      const cx = (c + 0.5) / cols;
      const n = seededNoise(r, c, type.length * 19 + 7);
      const dx = (cx - loc) / (0.11 + sev * 0.14);
      const dyBase = type === 'mtj_tear'
        ? (mtjTop ? (1 - cy) : cy) / (0.28 + sev * 0.34)
        : (cy - 0.5) / (0.22 + sev * 0.36);
      const ellipseDist = Math.sqrt(dx * dx + dyBase * dyBase);

      let focal = 0;
      if (type === 'fatigue') {
        const bellyBias = 0.45 + 0.55 * Math.sin(cx * Math.PI);
        focal = Math.max(0, (n * 0.85 + 0.25) * bellyBias * (sev * 0.72));
      } else if (type === 'mtj_tear') {
        focal = ellipseDist < 1.25 ? Math.pow(Math.max(0, 1 - ellipseDist / 1.25), 1.1) * sev * 1.35 : 0;
      } else {
        focal = ellipseDist < 1.2 ? Math.pow(Math.max(0, 1 - ellipseDist / 1.2), 1.05) * sev * 1.28 : 0;
      }
      const bellyWeight = 0.5 + 0.5 * Math.sin(cx * Math.PI);
      const stochastic = (n > (0.78 - fat * 0.58) ? (0.28 + 0.55 * n) : 0.14 * n) * fat * bellyWeight;
      const damage = clamp(focal + stochastic, 0, 1);
      const voidThreshold = type === 'partial_tear' || type === 'mtj_tear' ? 0.62 : (type === 'micro_strain' ? 0.86 : 0.82);
      const isVoid = sev >= 0.18 && damage >= voidThreshold;
      const nearBoundary = type === 'fatigue' ? 0 : Math.exp(-Math.pow((ellipseDist - 0.92) / 0.34, 2));
      const crackTip = Math.min(1, nearBoundary * sev * (type === 'partial_tear' || type === 'mtj_tear' ? 1.25 : 0.75));
      if (damage >= 0.22) damagedCount++;
      if (isVoid) voidCount++;
      if (crackTip > maxCrack) maxCrack = crackTip;

      const localStress = isVoid ? 0 : kin.peak_stress_kpa * (1 + crackTip * 1.4);
      const state = isVoid ? 'RUPTURED_VOID' : (damage >= 0.25 ? 'MICRO_TRAUMA' : 'INTACT');
      lines.push(`${r} ${c} ${cx.toFixed(4)} ${cy.toFixed(4)} ${damage.toFixed(4)} ${localStress.toFixed(2)} ${state}`);
    }
  }

  const total = cols * rows;
  const damagedPct = (damagedCount / total) * 100;
  const voidPct = (voidCount / total) * 100;
  const kt = Math.min(4.2, 1 + 1.85 * Math.sqrt(Math.max(0.02, sev * 0.65 + (voidPct / 100) * 1.4)) + maxCrack * 0.65);
  return { content: lines.join('\n') + '\n', damagedPct, voidPct, kt };
}

function generateParameterFile(cfg, kin, pathology = null, dmgSummary = null) {
  const pathBlock = pathology?.enabled && pathology.type !== 'none'
    ? `
subsection Pathology / Damage Model
  set Damage model enabled         = true
  set Pathology type               = ${pathology.type}
  set Tear severity (0..1)         = ${Number(pathology.severity || 0).toFixed(3)}
  set Tear location (normalized)   = ${Number(pathology.location || 0.5).toFixed(3)}
  set Fatigue micro-trauma (0..1)  = ${Number(pathology.micro_trauma || 0).toFixed(3)}
  set Accumulated cycles           = ${Math.round(Number(pathology.cycles || 0))}
  set Damaged voxel fraction (%)   = ${(dmgSummary?.damagedPct ?? 0).toFixed(2)}
  set Crack-tip Kt factor          = ${(dmgSummary?.kt ?? 1).toFixed(3)}
  set Damage field input file      = damage_field.dat
end
`
    : '';

  return `# Flexodeal Parameter File — Generated by KineSim Lab v3
# Muscle: ${cfg.muscle_name}
# Solver: Hill-Type Hyperelastic Transverse Isotropic FE

subsection Mesh Parameters
  set Muscle length                = ${cfg.muscle_length.toFixed(4)}
  set Muscle width                 = ${cfg.muscle_width.toFixed(4)}
  set Muscle thickness             = ${cfg.muscle_thickness.toFixed(4)}
  set Aponeurosis length           = ${cfg.aponeurosis_length.toFixed(4)}
  set Aponeurosis thickness        = ${cfg.aponeurosis_thickness.toFixed(5)}
  set Pennation angle (deg)        = ${cfg.pennation_deg.toFixed(2)}
  set Number of global refinements = ${cfg.num_refinements}
end

subsection Material Parameters
  set Specific tension (kPa)       = ${cfg.specific_tension_kpa.toFixed(1)}
  set Optimal fiber length (m)     = ${kin.fiber_length_m.toFixed(4)}
  set PCSA (cm^2)                  = ${kin.pcsa_cm2.toFixed(2)}
  set Volume (cm^3)                = ${kin.volume_cm3.toFixed(2)}
  set Incompressibility penalty    = 1.0e6
end
${pathBlock}
subsection Simulation Parameters
  set Number of time steps         = ${cfg.time_steps}
  set Total duration (s)           = ${cfg.duration.toFixed(3)}
  set Activation input file        = activation.dat
  set Boundary strain file         = bdy_strain.dat
  set Marker file                  = markers.dat
end

# Derived Kinematics
# L_f = ${kin.fiber_length_m} m | theta_0 = ${kin.theta0_deg} deg | F_max = ${kin.max_isometric_force_n} N | AGR = ${kin.gear_ratio}
`;
}

function generateActivationDat(cfg) {
  const lines = ['# time(s) activation(0..1)'];
  for (let i = 0; i <= cfg.time_steps; i++) {
    const t = cfg.duration * (i / cfg.time_steps);
    const wave = 0.5 - 0.5 * Math.cos((2.0 * Math.PI * i) / cfg.time_steps);
    lines.push(`${t.toFixed(6)} ${(cfg.peak_activation * wave).toFixed(6)}`);
  }
  return lines.join('\n') + '\n';
}

function generateStrainDat(cfg) {
  const lines = ['# time(s) longitudinal_strain'];
  for (let i = 0; i <= cfg.time_steps; i++) {
    const t = cfg.duration * (i / cfg.time_steps);
    const strain = cfg.max_strain * Math.sin((Math.PI * i) / cfg.time_steps);
    lines.push(`${t.toFixed(6)} ${strain.toFixed(6)}`);
  }
  return lines.join('\n') + '\n';
}

function generateMarkersDat(cfg) {
  const L = cfg.muscle_length;
  const W = cfg.muscle_width;
  const T = cfg.muscle_thickness;
  return [
    '# x(m) y(m) z(m) label',
    `0.0000 0.0000 0.0000 origin_tendon`,
    `${(L * 0.25).toFixed(4)} 0.0000 ${T.toFixed(4)} prox_aponeurosis`,
    `${(L * 0.5).toFixed(4)} ${(W * 0.5).toFixed(4)} ${(T * 0.5).toFixed(4)} belly_centroid`,
    `${(L * 0.75).toFixed(4)} 0.0000 ${T.toFixed(4)} dist_aponeurosis`,
    `${L.toFixed(4)} 0.0000 0.0000 insertion_tendon`,
    `${(L * 0.5).toFixed(4)} 0.0000 0.0000 deep_midline`,
    `${(L * 0.5).toFixed(4)} 0.0000 ${T.toFixed(4)} superficial_midline`
  ].join('\n') + '\n';
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'KineSim Lab v3',
      runtime: `Node.js ${process.version}`,
      uptime_s: Math.round(process.uptime())
    });
  });

  app.get('/api/movekit/exercises', async (_req, res) => {
    const now = Date.now();
    if (moveKitCache.exercises.length > 0 && now - moveKitCache.fetchedAt < CACHE_TTL_MS) {
      return res.json({ source: moveKitCache.source, count: moveKitCache.exercises.length, exercises: moveKitCache.exercises });
    }

    const url = 'https://raw.githubusercontent.com/movekit-dev/exercise-database/main/exercises.json';
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 6000);
      const r = await fetch(url, { signal: controller.signal });
      clearTimeout(timeout);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const data = await r.json();
      const list = Array.isArray(data) ? data : (Array.isArray(data?.exercises) ? data.exercises : []);
      moveKitCache = {
        fetchedAt: now,
        source: 'live',
        exercises: list.slice(0, 120)
      };
      return res.json({ source: 'live', count: moveKitCache.exercises.length, exercises: moveKitCache.exercises });
    } catch {
      return res.json({ source: 'offline-fallback', count: 0, exercises: [] });
    }
  });

  app.post('/api/flexodeal/kinematics', (req, res) => {
    const kin = computeFlexodealKinematics(req.body || {});
    res.json(kin);
  });

  app.post('/api/flexodeal/export', async (req, res) => {
    try {
      const body = req.body || {};
      const kin = computeFlexodealKinematics(body);
      const { cfg } = kin;
      const pathology = body.pathology?.enabled ? body.pathology : null;
      const dmg = pathology ? generateDamageFieldDat(cfg, kin, pathology) : null;

      const zip = new JSZip();
      zip.file('parameters.prm', generateParameterFile(cfg, kin, pathology, dmg));
      zip.file('activation.dat', generateActivationDat(cfg));
      zip.file('bdy_strain.dat', generateStrainDat(cfg));
      zip.file('markers.dat', generateMarkersDat(cfg));
      if (dmg) {
        zip.file('damage_field.dat', dmg.content);
      }
      zip.file(
        'README.txt',
        `KineSim Lab v3 — Flexodeal Simulation Bundle\nMuscle: ${cfg.muscle_name}\nPathology Mode: ${pathology ? pathology.type : 'disabled'}\nRun with: ./build/flexodeal parameters.prm\n`
      );

      const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
      const safeName = cfg.muscle_name.toLowerCase().replace(/[^a-z0-9]+/g, '_');
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="flexodeal_${safeName}${pathology ? '_pathology' : ''}.zip"`);
      res.send(buffer);
    } catch (err) {
      res.status(500).json({ error: 'Failed to generate Flexodeal ZIP bundle', detail: String(err) });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        host: '0.0.0.0',
        allowedHosts: true
      },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (req, res) => {
      if (req.path.startsWith('/api/')) {
        return res.status(404).json({ error: 'Not found' });
      }
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.sendFile(path.join(__dirname, 'index.html'));
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`KineSim Lab v3 server listening on http://0.0.0.0:${PORT} (${isProduction ? 'production' : 'development'})`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
