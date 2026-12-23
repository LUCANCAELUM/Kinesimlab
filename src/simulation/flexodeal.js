export function computeFlexodealKinematics(params) {
  const alphaRad = (params.pennationDeg * Math.PI) / 180;
  const sinA = Math.max(Math.sin(alphaRad), 0.001);
  let fiberLength = params.thicknessM / sinA;
  if (fiberLength > params.lengthM * 0.95) {
    fiberLength = params.lengthM * 0.95;
  }
  const thetaRad = Math.asin(Math.min(1, Math.max(-1, params.thicknessM / Math.max(fiberLength, 1e-5))));
  const thetaDeg = (thetaRad * 180) / Math.PI;

  const volumeM3 = params.lengthM * params.widthM * params.thicknessM * 0.78;
  const pcsaM2 = (volumeM3 / Math.max(fiberLength, 1e-5)) * Math.cos(alphaRad);
  const pcsaCm2 = pcsaM2 * 1e4;
  const specificTensionPa = (params.specificTensionKpa || 300) * 1000;
  const maxIsometricForceN = pcsaM2 * specificTensionPa;
  const peakForceN = maxIsometricForceN * params.peakActivation * Math.cos(alphaRad);
  const peakStressKpa = (peakForceN / Math.max(pcsaM2, 1e-6)) / 1000;
  const gearRatio = 1.0 + 0.35 * Math.sin(alphaRad);

  return {
    alpha0Deg: params.pennationDeg,
    theta0Deg: thetaDeg,
    fiberLengthM: fiberLength,
    volumeCm3: volumeM3 * 1e6,
    pcsaCm2,
    pcsaIndex: pcsaCm2 / 100,
    maxIsometricForceN,
    peakForceN,
    peakStressKpa,
    gearRatio
  };
}

export const PATHOLOGY_PRESETS = {
  healthy: {
    label: 'Healthy Baseline',
    type: 'none',
    severity: 0,
    location: 0.5,
    microTrauma: 0,
    note: 'Intact myofibril bundles and uniform aponeurosis load transfer.'
  },
  grade1: {
    label: 'Grade I Strain (Micro-tear)',
    type: 'micro_strain',
    severity: 0.24,
    location: 0.54,
    microTrauma: 0.28,
    note: 'Localized microscopic fiber disruption (<5% CSA) with mild focal shear elevation.'
  },
  grade2: {
    label: 'Grade II Partial Tear',
    type: 'partial_tear',
    severity: 0.62,
    location: 0.48,
    microTrauma: 0.42,
    note: 'Macroscopic partial fiber discontinuity with sharp crack-tip stress concentration and fiber recoil.'
  },
  fatigue: {
    label: 'Fatigue Micro-Trauma',
    type: 'fatigue',
    severity: 0.36,
    location: 0.52,
    microTrauma: 0.78,
    note: 'Diffuse cyclic sarcomere Z-disc disruption accumulating across high-strain belly voxels.'
  },
  mtj: {
    label: 'MTJ Avulsion Tear',
    type: 'mtj_tear',
    severity: 0.58,
    location: 0.78,
    microTrauma: 0.35,
    note: 'Myotendinous junction shear separation along the collagen aponeurosis interface.'
  }
};

function seededNoise(r, c, seed = 13) {
  const x = Math.sin(r * 127.1 + c * 311.7 + seed * 74.7) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Computes per-voxel continuum damage index [0..1] across a cols x rows FE grid.
 */
export function computeVoxelDamageField(cols, rows, pathology) {
  const field = [];
  if (!pathology?.enabled || pathology.type === 'none' || (pathology.severity <= 0.005 && pathology.microTrauma <= 0.005)) {
    for (let r = 0; r < rows; r++) {
      const row = [];
      for (let c = 0; c < cols; c++) row.push({ damage: 0, isVoid: false, crackTip: 0 });
      field.push(row);
    }
    return field;
  }

  const sev = Math.max(0, Math.min(1, pathology.severity));
  const fat = Math.max(0, Math.min(1, pathology.microTrauma));
  const loc = Math.max(0.1, Math.min(0.9, pathology.location));
  const type = pathology.type;
  const mtjTop = loc >= 0.5;

  for (let r = 0; r < rows; r++) {
    const row = [];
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
        // Diffuse multi-site damage biased toward central belly
        const bellyBias = 0.45 + 0.55 * Math.sin(cx * Math.PI);
        focal = Math.max(0, (n * 0.85 + 0.25) * bellyBias * (sev * 0.72));
      } else if (type === 'mtj_tear') {
        focal = ellipseDist < 1.25 ? Math.pow(Math.max(0, 1 - ellipseDist / 1.25), 1.1) * sev * 1.35 : 0;
      } else {
        focal = ellipseDist < 1.2 ? Math.pow(Math.max(0, 1 - ellipseDist / 1.2), 1.05) * sev * 1.28 : 0;
      }

      // Distributed cyclic micro-trauma
      const bellyWeight = 0.5 + 0.5 * Math.sin(cx * Math.PI);
      const stochastic = (n > (0.78 - fat * 0.58) ? (0.28 + 0.55 * n) : 0.14 * n) * fat * bellyWeight;
      const damage = Math.min(1.0, Math.max(0, focal + stochastic));

      // Void threshold creates a visible physical tear gap
      const voidThreshold = type === 'partial_tear' || type === 'mtj_tear' ? 0.62 : (type === 'micro_strain' ? 0.86 : 0.82);
      const isVoid = sev >= 0.18 && damage >= voidThreshold;

      // Stress concentration intensifies right around torn void borders
      const nearBoundary = type === 'fatigue' ? 0 : Math.exp(-Math.pow((ellipseDist - 0.92) / 0.34, 2));
      const crackTip = Math.min(1, nearBoundary * sev * (type === 'partial_tear' || type === 'mtj_tear' ? 1.25 : 0.75));

      row.push({ damage, isVoid, crackTip });
    }
    field.push(row);
  }
  return field;
}

/**
 * Analytical fracture & continuum damage mechanics summary for Flexodeal Pathology Mode.
 */
export function computePathologyMetrics(params, kin, pathology) {
  if (!pathology?.enabled || pathology.type === 'none') {
    return {
      damagedPct: 0,
      voidPct: 0,
      stressFactorKt: 1.0,
      peakTearStressKpa: kin.peakStressKpa,
      forceRetention: 1.0,
      forceLossPct: 0,
      residualForceN: kin.peakForceN,
      riskLevel: 'LOW',
      gradeLabel: 'Grade 0 (Intact)',
      recoveryWeeks: 0
    };
  }

  const cols = 10 + (params.refinements || 3) * 2;
  const rows = 6;
  const field = computeVoxelDamageField(cols, rows, pathology);
  let total = cols * rows;
  let dmgSum = 0;
  let damagedCount = 0;
  let voidCount = 0;
  let maxCrack = 0;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cell = field[r][c];
      dmgSum += cell.damage;
      if (cell.damage >= 0.22) damagedCount++;
      if (cell.isVoid) voidCount++;
      if (cell.crackTip > maxCrack) maxCrack = cell.crackTip;
    }
  }

  const meanDamage = dmgSum / total;
  const damagedPct = (damagedCount / total) * 100;
  const voidPct = (voidCount / total) * 100;

  // Inglis crack-tip stress concentration factor Kt = 1 + 2 * sqrt(a / rho)
  const crackLenRatio = Math.max(0.02, pathology.severity * 0.65 + (voidPct / 100) * 1.4);
  const stressFactorKt = Math.min(4.2, 1.0 + 1.85 * Math.sqrt(crackLenRatio) + maxCrack * 0.65);
  const peakTearStressKpa = kin.peakStressKpa * stressFactorKt;

  // Residual contractile capacity after cross-sectional loss & fatigue degradation
  const forceRetention = Math.max(0.18, 1.0 - meanDamage * 0.72 - (voidPct / 100) * 0.45);
  const forceLossPct = (1.0 - forceRetention) * 100;
  const residualForceN = kin.peakForceN * forceRetention;

  let gradeLabel = 'Grade 0 (Intact)';
  let riskLevel = 'LOW';
  let recoveryWeeks = 0;
  if (voidPct >= 18 || forceLossPct >= 52) {
    gradeLabel = 'Grade III (Severe)';
    riskLevel = 'CRIT';
    recoveryWeeks = 14 + Math.round(forceLossPct * 0.14);
  } else if (voidPct >= 6 || forceLossPct >= 30) {
    gradeLabel = 'Grade II (Partial Tear)';
    riskLevel = 'HIGH';
    recoveryWeeks = 5 + Math.round(forceLossPct * 0.12);
  } else if (damagedPct >= 12 || forceLossPct >= 10) {
    gradeLabel = 'Grade I (Micro-tear)';
    riskLevel = 'MOD';
    recoveryWeeks = 1 + Math.round(damagedPct * 0.08);
  }

  return {
    damagedPct,
    voidPct,
    stressFactorKt,
    peakTearStressKpa,
    forceRetention,
    forceLossPct,
    residualForceN,
    riskLevel,
    gradeLabel,
    recoveryWeeks
  };
}

/**
 * Evaluates instantaneous and peak longitudinal strain rate (%/s) against
 * a damage-degraded tendon avulsion threshold at the myotendinous junction (MTJ).
 */
export function computeStrainRateRisk({
  flex,
  pathology,
  phase = 0,
  tempoSec = 3.0,
  speed = 1.0,
  contractionPhase = 'ISOMETRIC',
  loadKg = 16
}) {
  const maxStrain = Number(flex?.maxStrain ?? 0.2);
  const effTempo = Math.max(0.6, Number(tempoSec || 3.0) / Math.max(0.25, Number(speed || 1.0)));

  // Sinusoidal rep profile: eps(t) = maxStrain * sin(pi * p) -> |d(eps)/dt| = maxStrain * (pi / T) * |cos(pi * p)|
  const phaseRate = (Math.PI / effTempo) * Math.abs(Math.cos(phase * Math.PI));
  const eccMult = contractionPhase === 'ECCENTRIC' ? 1.24 : (contractionPhase === 'CONCENTRIC' ? 1.0 : 0.65);
  const loadMult = 0.85 + Math.min(0.65, Number(loadKg || 0) / 160);
  const mtjAmp = pathology?.enabled && pathology?.type === 'mtj_tear' ? 1.38 : (pathology?.type === 'partial_tear' ? 1.18 : 1.0);

  const liveRatePctS = maxStrain * 100 * phaseRate * eccMult * loadMult * mtjAmp;
  const theoreticalPeakPctS = maxStrain * 100 * (Math.PI / effTempo) * 1.24 * loadMult * mtjAmp;

  // Dynamic tendon avulsion threshold degrades with tear severity & cyclic micro-trauma
  const sev = pathology?.enabled ? Number(pathology.severity || 0) : 0;
  const micro = pathology?.enabled ? Number(pathology.microTrauma || 0) : 0;
  const thresholdPctS = Math.max(12, 34 - sev * 13.5 - micro * 7.5 - (pathology?.type === 'mtj_tear' ? 4.5 : 0));

  const ratio = liveRatePctS / Math.max(1, thresholdPctS);
  const peakRatio = theoreticalPeakPctS / Math.max(1, thresholdPctS);
  const riskPct = Math.min(100, Math.round(peakRatio * 72 + ratio * 28));

  let status = 'SAFE';
  let alarmActive = false;
  let note = 'Strain rate within collagen viscoelastic tolerance.';
  if (peakRatio >= 1.0 || ratio >= 0.92) {
    status = 'CRITICAL';
    alarmActive = true;
    note = pathology?.type === 'mtj_tear'
      ? 'High MTJ avulsion risk — slow eccentric tempo or reduce load immediately.'
      : 'Critical strain-rate surge — risk of acute tendon/aponeurosis avulsion.';
  } else if (peakRatio >= 0.72 || ratio >= 0.65) {
    status = 'ELEVATED';
    note = 'Elevated loading velocity near MTJ yield threshold. Monitor tempo.';
  }

  return {
    liveRatePctS,
    theoreticalPeakPctS,
    thresholdPctS,
    riskPct,
    status,
    alarmActive,
    note
  };
}

export function buildParameterFile(params, kin, pathology = null, pathMetrics = null) {
  const pathBlock = pathology?.enabled && pathology.type !== 'none'
    ? `
subsection Pathology / Damage Model
  set Damage model enabled         = true
  set Pathology type               = ${pathology.type}
  set Tear severity (0..1)         = ${pathology.severity.toFixed(3)}
  set Tear location (normalized)   = ${pathology.location.toFixed(3)}
  set Fatigue micro-trauma (0..1)  = ${pathology.microTrauma.toFixed(3)}
  set Accumulated cycles           = ${pathology.cycles || 0}
  set Damaged voxel fraction (%)   = ${(pathMetrics?.damagedPct ?? 0).toFixed(2)}
  set Crack-tip Kt factor          = ${(pathMetrics?.stressFactorKt ?? 1).toFixed(3)}
  set Residual force retention     = ${(pathMetrics?.forceRetention ?? 1).toFixed(3)}
  set Damage field input file      = damage_field.dat
end
`
    : '';

  return `# Flexodeal Parameter File — KineSim Lab v3
# Active Muscle: ${params.muscleName}
# Solver: Hill-Type Hyperelastic Transverse Isotropic FE

subsection Mesh Parameters
  set Muscle length                = ${params.lengthM.toFixed(4)}
  set Muscle width                 = ${params.widthM.toFixed(4)}
  set Muscle thickness             = ${params.thicknessM.toFixed(4)}
  set Aponeurosis length           = ${params.aponeurosisLengthM.toFixed(4)}
  set Aponeurosis thickness        = ${params.aponeurosisThicknessM.toFixed(5)}
  set Pennation angle (deg)        = ${params.pennationDeg.toFixed(2)}
  set Number of global refinements = ${params.refinements}
end

subsection Material Parameters
  set Specific tension (kPa)       = ${(params.specificTensionKpa || 300).toFixed(1)}
  set Optimal fiber length (m)     = ${kin.fiberLengthM.toFixed(4)}
  set PCSA (cm^2)                  = ${kin.pcsaCm2.toFixed(2)}
  set Volume (cm^3)                = ${kin.volumeCm3.toFixed(2)}
  set Incompressibility penalty    = 1.0e6
end
${pathBlock}
subsection Simulation Parameters
  set Number of time steps         = ${params.timeSteps}
  set Total duration (s)           = ${params.durationS.toFixed(3)}
  set Activation input file        = activation.dat
  set Boundary strain file         = bdy_strain.dat
  set Marker file                  = markers.dat
end

# Analytical Initialization: L_f = ${kin.fiberLengthM.toFixed(4)} m | theta_0 = ${kin.theta0Deg.toFixed(2)} deg | AGR = ${kin.gearRatio.toFixed(3)}
`;
}

export function buildDamageFieldFile(params, kin, pathology) {
  const cols = 10 + (params.refinements || 3) * 2;
  const rows = 6;
  const field = computeVoxelDamageField(cols, rows, pathology);
  const metrics = computePathologyMetrics(params, kin, pathology);
  const lines = [
    `# Flexodeal Voxel Damage Field — ${params.muscleName}`,
    `# Type=${pathology?.type || 'none'} | Grade=${metrics.gradeLabel} | Kt=${metrics.stressFactorKt.toFixed(2)}`,
    '# row col u_norm v_norm damage_index local_stress_kpa state'
  ];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cell = field[r][c];
      const u = (c + 0.5) / cols;
      const v = (r + 0.5) / rows;
      const localStress = cell.isVoid ? 0 : kin.peakStressKpa * (1 + cell.crackTip * (metrics.stressFactorKt - 1));
      const state = cell.isVoid ? 'RUPTURED_VOID' : (cell.damage >= 0.25 ? 'MICRO_TRAUMA' : 'INTACT');
      lines.push(`${r} ${c} ${u.toFixed(4)} ${v.toFixed(4)} ${cell.damage.toFixed(4)} ${localStress.toFixed(2)} ${state}`);
    }
  }
  return lines.join('\n') + '\n';
}

export function buildActivationFile(params) {
  const lines = ['# time(s) activation(0..1)'];
  for (let i = 0; i <= params.timeSteps; i++) {
    const t = params.durationS * (i / params.timeSteps);
    const act = params.peakActivation * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / params.timeSteps));
    lines.push(`${t.toFixed(6)} ${act.toFixed(6)}`);
  }
  return lines.join('\n') + '\n';
}

export function buildStrainFile(params) {
  const lines = ['# time(s) longitudinal_strain'];
  for (let i = 0; i <= params.timeSteps; i++) {
    const t = params.durationS * (i / params.timeSteps);
    const str = params.maxStrain * Math.sin((Math.PI * i) / params.timeSteps);
    lines.push(`${t.toFixed(6)} ${str.toFixed(6)}`);
  }
  return lines.join('\n') + '\n';
}

export function buildMarkersFile(params) {
  return [
    '# x(m) y(m) z(m) label',
    `0.0000 0.0000 0.0000 origin_tendon`,
    `${(params.lengthM * 0.25).toFixed(4)} 0.0000 ${params.thicknessM.toFixed(4)} prox_aponeurosis`,
    `${(params.lengthM * 0.5).toFixed(4)} ${(params.widthM * 0.5).toFixed(4)} ${(params.thicknessM * 0.5).toFixed(4)} belly_centroid`,
    `${(params.lengthM * 0.75).toFixed(4)} 0.0000 ${params.thicknessM.toFixed(4)} dist_aponeurosis`,
    `${params.lengthM.toFixed(4)} 0.0000 0.0000 insertion_tendon`
  ].join('\n') + '\n';
}

export function buildTelemetryCsv(history) {
  const header = 'time_s,phase,primary_emg,synergist_emg,force_n,torque_nm,power_w,strain_pct\n';
  const rows = history.map((p) =>
    `${p.t.toFixed(3)},${p.phase},${p.primaryAct.toFixed(4)},${p.synergistAct.toFixed(4)},${p.forceN.toFixed(2)},${p.torqueNm.toFixed(2)},${p.powerW.toFixed(2)},${(p.strain * 100).toFixed(2)}`
  );
  return header + rows.join('\n') + '\n';
}

export function downloadTextFile(filename, content, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Calls Express backend to download a full zipped Flexodeal simulation bundle (including optional pathology damage field).
 */
export async function downloadFlexodealZip(params, pathology = null) {
  const payload = {
    muscle_name: params.muscleName,
    muscle_length: params.lengthM,
    muscle_width: params.widthM,
    muscle_thickness: params.thicknessM,
    aponeurosis_length: params.aponeurosisLengthM,
    aponeurosis_thickness: params.aponeurosisThicknessM,
    pennation_deg: params.pennationDeg,
    peak_activation: params.peakActivation,
    max_strain: params.maxStrain,
    num_refinements: params.refinements,
    time_steps: params.timeSteps,
    duration: params.durationS,
    specific_tension_kpa: params.specificTensionKpa || 300,
    pathology: pathology?.enabled ? {
      enabled: true,
      type: pathology.type,
      severity: pathology.severity,
      location: pathology.location,
      micro_trauma: pathology.microTrauma,
      cycles: pathology.cycles || 0
    } : null
  };
  const res = await fetch('/api/flexodeal/export', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (!res.ok) throw new Error(`Export failed (${res.status})`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `flexodeal_${params.muscleName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}${pathology?.enabled ? '_pathology' : ''}.zip`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Renders the Finite-Element Pennate Muscle Quad-Mesh Voxel Schematic.
 * Supports Pathology Simulation Mode: tear cavity voids, retracted broken fibers,
 * crack-tip stress concentration halos, MTJ avulsion, and fatigue micro-trauma fissures.
 */
export function drawVoxelSchematic(canvas, params, kin, phase, liveAct = null, pathology = null) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Dark engineering canvas + grid
  ctx.fillStyle = '#040810';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
  ctx.lineWidth = 1;
  for (let x = 0; x < w; x += 20) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
  }
  for (let y = 0; y < h; y += 20) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
  }

  const wave = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);
  const act = liveAct !== null ? liveAct : params.peakActivation * wave;
  const strain = params.maxStrain * wave;
  const pathActive = Boolean(pathology?.enabled && pathology.type !== 'none');

  const marginX = 28;
  const baseY = h * 0.50;
  const lenPx = (w - marginX * 2) * (1 - strain * 0.25);
  const thickPx = 56 * (1 + strain * 0.24);

  const x0 = (w - lenPx) * 0.5;
  const x1 = x0 + lenPx;
  const topY = baseY - thickPx * 0.5;
  const botY = baseY + thickPx * 0.5;
  const shear = Math.cos((params.pennationDeg * Math.PI) / 180) * 18 * (1 + strain * 0.45);

  const cols = pathActive ? (10 + (params.refinements || 3) * 2) : (6 + (params.refinements || 3));
  const rows = pathActive ? 6 : 4;
  const damageField = pathActive ? computeVoxelDamageField(cols, rows, pathology) : null;

  const p = (u, v) => ({
    x: x0 + u * lenPx + v * shear * 0.8,
    y: botY - v * thickPx
  });

  // Render quad FE elements
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const u0 = c / cols;
      const u1 = (c + 1) / cols;
      const v0 = r / rows;
      const v1 = (r + 1) / rows;
      const cx = (u0 + u1) * 0.5;
      const cy = (v0 + v1) * 0.5;

      const bellyFactor = 0.55 + 0.45 * Math.sin(cx * Math.PI);
      const shearFactor = 0.8 + 0.25 * Math.abs(cy - 0.5) * 2;
      const baseStress = Math.min(1, act * bellyFactor * shearFactor);

      const cell = damageField ? damageField[r][c] : { damage: 0, isVoid: false, crackTip: 0 };

      // Slight element recoil displacement near a tear void
      const recoil = cell.isVoid ? 0 : (cell.crackTip * Math.sin((cx - (pathology?.location || 0.5)) * 18) * 1.4);
      const a = p(u0, v0);
      const b = p(u1, v0);
      const d = p(u1, v1);
      const e = p(u0, v1);

      if (cell.isVoid) {
        // Ruptured void cavity (torn gap)
        ctx.fillStyle = 'rgba(12, 4, 14, 0.96)';
        ctx.strokeStyle = 'rgba(244, 63, 94, 0.72)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.lineTo(d.x, d.y);
        ctx.lineTo(e.x, e.y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Draw jagged ruptured fiber stubs inside void
        const mx = (a.x + b.x + d.x + e.x) * 0.25;
        const my = (a.y + b.y + d.y + e.y) * 0.25;
        ctx.strokeStyle = 'rgba(251, 113, 133, 0.82)';
        ctx.lineWidth = 1.05;
        ctx.beginPath();
        ctx.moveTo(a.x + 1, a.y - 1);
        ctx.lineTo(mx - 1.5, my - 1.5);
        ctx.moveTo(d.x - 1, d.y + 1);
        ctx.lineTo(mx + 1.5, my + 1.5);
        ctx.stroke();
        continue;
      }

      let fillCol;
      let strokeCol = 'rgba(226, 232, 240, 0.24)';

      if (pathActive) {
        if (cell.crackTip > 0.35) {
          // Hot crack-tip stress concentration zone (electric magenta -> incandescent white-orange)
          const k = Math.min(1, cell.crackTip + act * 0.35);
          fillCol = `rgba(255, ${Math.round(52 + k * 140)}, ${Math.round(135 - k * 85)}, 0.94)`;
          strokeCol = 'rgba(254, 240, 138, 0.55)';
        } else if (cell.damage >= 0.22) {
          // Fatigue / micro-trauma amber-crimson ramp
          const dVal = Math.min(1, cell.damage);
          fillCol = `rgba(${Math.round(165 + dVal * 88)}, ${Math.round(125 - dVal * 95)}, ${Math.round(35 + (1 - dVal) * 28)}, 0.92)`;
          strokeCol = 'rgba(253, 186, 116, 0.42)';
        } else {
          // Intact tissue (cool clinical slate-blue -> cyan baseline for high contrast)
          fillCol = `rgba(${Math.round(28 + baseStress * 36)}, ${Math.round(78 + baseStress * 76)}, ${Math.round(128 + baseStress * 62)}, 0.85)`;
        }
      } else {
        const red = Math.round(60 + baseStress * 192);
        const grn = Math.round(32 + (1 - Math.abs(baseStress - 0.45) * 1.8) * 115);
        const blu = Math.round(135 * (1 - baseStress) + 25);
        fillCol = `rgba(${red}, ${Math.max(20, grn)}, ${Math.max(25, blu)}, 0.88)`;
      }

      ctx.fillStyle = fillCol;
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = pathActive && cell.crackTip > 0.35 ? 1.1 : 0.75;
      ctx.beginPath();
      ctx.moveTo(a.x + recoil, a.y);
      ctx.lineTo(b.x + recoil, b.y);
      ctx.lineTo(d.x + recoil, d.y);
      ctx.lineTo(e.x + recoil, e.y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Micro-fissure cracks drawn across fatigued sarcomere voxels
      if (pathActive && cell.damage >= 0.24) {
        const mx = (a.x + b.x + d.x + e.x) * 0.25 + recoil;
        const my = (a.y + b.y + d.y + e.y) * 0.25;
        const angle = (seededNoise(r, c, 91) - 0.5) * 2.2;
        const len = 3 + cell.damage * 4.5;
        ctx.strokeStyle = cell.damage >= 0.48 ? '#fef08a' : 'rgba(255, 224, 178, 0.72)';
        ctx.lineWidth = cell.damage >= 0.48 ? 1.15 : 0.85;
        ctx.beginPath();
        ctx.moveTo(mx - Math.cos(angle) * len * 0.5, my - Math.sin(angle) * len * 0.5);
        ctx.lineTo(mx + Math.cos(angle) * len * 0.5, my + Math.sin(angle) * len * 0.5);
        ctx.stroke();
      }
    }
  }

  // Pennate fiber lines (dashed near tear zone when pathology active)
  const numFibers = 9;
  ctx.strokeStyle = pathActive
    ? `rgba(255, 240, 230, ${0.22 + act * 0.32})`
    : `rgba(255, 242, 220, ${0.35 + act * 0.55})`;
  ctx.lineWidth = 1.15;
  for (let i = 1; i < numFibers; i++) {
    const u = i / numFibers;
    const isNearTear = pathActive && pathology.type !== 'fatigue' && Math.abs(u - pathology.location) < 0.08 + pathology.severity * 0.08;
    if (isNearTear) ctx.setLineDash([4, 5]);
    else ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(x0 + u * lenPx, botY);
    ctx.lineTo(x0 + u * lenPx + shear * 0.8, topY);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Rigid aponeurosis collagen sheets (highlighted red/amber if MTJ avulsion)
  const mtjTop = pathActive && pathology.type === 'mtj_tear' && pathology.location >= 0.5;
  const mtjBot = pathActive && pathology.type === 'mtj_tear' && pathology.location < 0.5;
  ctx.lineWidth = 4;
  ctx.strokeStyle = mtjBot ? '#fb7185' : '#f1f5f9';
  ctx.beginPath(); ctx.moveTo(x0 - 12, botY + (mtjBot ? 3 : 0)); ctx.lineTo(x1 + 4, botY + (mtjBot ? 3 : 0)); ctx.stroke();
  ctx.strokeStyle = mtjTop ? '#fb7185' : '#f1f5f9';
  ctx.beginPath(); ctx.moveTo(x0 + shear * 0.8 - 4, topY - (mtjTop ? 3 : 0)); ctx.lineTo(x1 + shear * 0.8 + 12, topY - (mtjTop ? 3 : 0)); ctx.stroke();

  // Pulsing target crosshair at tear epicenter
  if (pathActive && pathology.type !== 'fatigue') {
    const ey = pathology.type === 'mtj_tear' ? (mtjTop ? 0.88 : 0.12) : 0.5;
    const ep = p(pathology.location, ey);
    const pulse = 7 + Math.sin(phase * Math.PI * 6) * 2.2;
    ctx.strokeStyle = 'rgba(254, 240, 138, 0.9)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(ep.x, ep.y, pulse, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(ep.x - pulse - 3, ep.y); ctx.lineTo(ep.x + pulse + 3, ep.y);
    ctx.moveTo(ep.x, ep.y - pulse - 3); ctx.lineTo(ep.x, ep.y + pulse + 3);
    ctx.stroke();
  }

  // Pennation angle arc indicator (healthy mode)
  if (!pathActive) {
    const arcCx = x0 + lenPx * 0.22;
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(arcCx, botY, 20, -Math.atan2(thickPx, shear * 0.8), 0);
    ctx.stroke();
  }

  // Numbered FE tracking markers
  const markers = [
    { x: x0, y: botY, n: '1' },
    { x: x0 + lenPx * 0.5 + shear * 0.4, y: baseY, n: '2' },
    { x: x1 + shear * 0.8, y: topY, n: '3' }
  ];
  markers.forEach((m) => {
    ctx.fillStyle = pathActive ? '#fb7185' : '#38bdf8';
    ctx.beginPath(); ctx.arc(m.x, m.y, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#040810';
    ctx.font = 'bold 7px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(m.n, m.x, m.y + 0.5);
  });
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  // Readout labels & pathology legend
  ctx.font = '9.5px monospace';
  if (pathActive) {
    const metrics = computePathologyMetrics(params, kin, pathology);
    ctx.fillStyle = '#fda4af';
    ctx.fillText(`PATHOLOGY: ${pathology.type.toUpperCase()} · Kt=${metrics.stressFactorKt.toFixed(2)}`, 8, 13);
    ctx.fillStyle = '#fde047';
    ctx.fillText(`${(metrics.damagedPct).toFixed(0)}% dmg`, w - 52, 13);

    // Compact legend at bottom
    const leg = [
      { c: '#347ab4', l: 'Intact' },
      { c: '#f59e0b', l: 'Micro' },
      { c: '#ff5287', l: 'Peak σ' },
      { c: '#0c040e', s: '#fb7185', l: 'Void' }
    ];
    let lx = 8;
    ctx.font = '8.5px monospace';
    leg.forEach((it) => {
      ctx.fillStyle = it.c;
      ctx.fillRect(lx, h - 13, 8, 7);
      if (it.s) {
        ctx.strokeStyle = it.s;
        ctx.lineWidth = 0.9;
        ctx.strokeRect(lx, h - 13, 8, 7);
      }
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(it.l, lx + 11, h - 6);
      lx += 48;
    });
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('Click mesh to move tear', w - 116, h - 6);
  } else {
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(`α=${kin.alpha0Deg.toFixed(1)}°  σ≈${(kin.peakStressKpa * Math.max(0.15, act / Math.max(0.1, params.peakActivation))).toFixed(0)} kPa`, 8, 14);
    ctx.fillStyle = '#38bdf8';
    ctx.fillText(`a(t)=${(act * 100).toFixed(0)}%`, w - 66, 14);
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(`ε=${(strain * 100).toFixed(1)}%  AGR=${kin.gearRatio.toFixed(2)}`, 8, h - 7);
    ctx.fillText(`Lf=${kin.fiberLengthM.toFixed(3)}m`, w - 76, h - 7);
  }
}
