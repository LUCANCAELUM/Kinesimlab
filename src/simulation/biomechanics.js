/**
 * Hill-type muscle mechanics & real-time biomechanical telemetry engine.
 * Models:
 *   F_m(t) = F_0 * [a(t) * f_l(L_norm) * f_v(V_norm) + f_p(L_norm)] * cos(alpha(t))
 */

export function forceLengthActive(lNorm) {
  // Gaussian-like sarcomere overlap curve peaking at L_norm = 1.0
  const x = (lNorm - 1.0) / 0.45;
  return Math.max(0.05, Math.exp(-x * x * 1.1));
}

export function forceLengthPassive(lNorm, stiffnessScale = 1.0) {
  if (lNorm <= 1.0) return 0;
  const strain = lNorm - 1.0;
  const scale = Math.max(0, Number.isFinite(stiffnessScale) ? stiffnessScale : 1.0);
  return Math.min(1.4, 2.8 * strain * strain * scale);
}

export function forceVelocity(vNorm) {
  // vNorm < 0 => concentric shortening; vNorm > 0 => eccentric lengthening
  if (vNorm <= 0) {
    // Hill hyperbola: shortening lowers force capacity
    return Math.max(0.18, (1 + vNorm) / (1 - vNorm / 0.25));
  }
  // Eccentric force enhancement saturating near 1.4x F_0
  return Math.min(1.42, 1.0 + 0.42 * (1 - Math.exp(-vNorm * 3.5)));
}

/**
 * Evaluates instantaneous biomechanics state at current normalized rep phase [0..1].
 */
export function evaluateBiomechanics({
  exercise,
  flex,
  kin,
  phase,
  loadKg = 16,
  bodyMassKg = 78,
  tempoSec = 3.0,
  fatigue = 0,
  passiveStiffness = 18,
  viscosityCoeff = 4.0,
  jointFriction = 0.012,
  articularDamping = 1.2
}) {
  // Smooth rep cycle wave: 0 (start) -> 1 (peak contraction) -> 0 (end)
  const s = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);
  const dsDt = (Math.PI / Math.max(tempoSec, 0.5)) * Math.sin(phase * Math.PI * 2); // derivative of s

  // Detect contraction phase
  let contractionPhase = 'ISOMETRIC';
  if (Math.abs(dsDt) < 0.08) contractionPhase = 'ISOMETRIC';
  else if (dsDt > 0) contractionPhase = 'CONCENTRIC';
  else contractionPhase = 'ECCENTRIC';

  // Normalized fiber length around optimal L_0=1.0
  const lNorm = 1.0 + (0.5 - s) * flex.maxStrain * 1.35;
  // Normalized contraction velocity (negative during shortening)
  const vNorm = -dsDt * flex.maxStrain * 1.1;

  const kPassive = Math.max(0, Number.isFinite(passiveStiffness) ? passiveStiffness : 18);
  const cViscous = Math.max(0, Number.isFinite(viscosityCoeff) ? viscosityCoeff : 4.0);
  const muJoint = Math.max(0, Number.isFinite(jointFriction) ? jointFriction : 0.012);
  const bArtic = Math.max(0, Number.isFinite(articularDamping) ? articularDamping : 1.2);
  const stiffnessScale = kPassive / 18;

  const fl = forceLengthActive(lNorm);
  const fp = forceLengthPassive(lNorm, stiffnessScale);
  const fv = forceVelocity(vNorm);

  // Instantaneous pennation angle increases as muscle belly thickens during shortening
  const alphaRad = (flex.pennationDeg * Math.PI) / 180;
  const dynamicAlphaRad = Math.atan(Math.tan(alphaRad) * (1.0 + (1.0 - lNorm) * 0.75));
  const dynamicAlphaDeg = (dynamicAlphaRad * 180) / Math.PI;

  // Activation scaled by fatigue factor (slight neuromuscular drift)
  const fatigueScale = Math.max(0.55, 1.0 - fatigue * 0.35);
  const baseAct = (0.14 + 0.86 * s) * flex.peakActivation * fatigueScale;

  // Joint external torque estimation from exercise moment arm & load
  const g = 9.81;
  const effectiveMassKg = exercise?.bodyweightRatio
    ? bodyMassKg * exercise.bodyweightRatio + loadKg
    : loadKg + bodyMassKg * 0.06;
  const momentArmM = exercise?.momentArmM || 0.24;
  const romRad = exercise?.romRad || 1.9;
  const jointAngleFactor = 0.35 + 0.65 * Math.sin(Math.min(1, Math.max(0, s)) * Math.PI * 0.88 + 0.2);
  const activeJointTorqueNm = effectiveMassKg * g * momentArmM * jointAngleFactor;

  // Kelvin-Voigt viscoelastic ligament & capsule restraint (elastic stretch + eccentric viscous damping)
  const angularVelRadS = Math.abs(dsDt) * romRad;
  const eccAngVelRadS = dsDt < 0 ? angularVelRadS : 0;
  const stretchAngleRad = Math.max(0, (lNorm - 1.0) * romRad * 1.6);
  const passiveElasticTorqueNm = kPassive * stretchAngleRad;
  const viscousRestraintTorqueNm = cViscous * eccAngVelRadS;
  const viscoelasticTorqueNm = passiveElasticTorqueNm + viscousRestraintTorqueNm;

  // Instantaneous Hill-type muscle force (N) including viscoelastic passive contribution
  const activeComponent = baseAct * fl * fv;
  const fMax = Math.max(kin.maxIsometricForceN || 450, 120);
  const passiveTensionN = (viscoelasticTorqueNm / Math.max(momentArmM, 0.08)) * 0.18;
  const muscleForceN = Math.max(0, fMax * (activeComponent + fp * 0.35) * Math.cos(dynamicAlphaRad) + passiveTensionN);

  // Synovial fluid Stribeck friction & squeeze-film articular damping across active ROM
  const jointRadiusM = exercise?.bodyweightRatio ? 0.032 : 0.022;
  const jointReactionN = Math.max(120, muscleForceN + effectiveMassKg * g * 0.8);
  const stribeckFactor = 0.65 + 0.35 * Math.exp(-angularVelRadS / 0.45);
  const jointFrictionTorqueNm = muJoint * jointReactionN * jointRadiusM * stribeckFactor;
  const squeezeFilmFactor = 1.0 + 0.25 * (1.0 - Math.sin(Math.min(1, Math.max(0, s)) * Math.PI));
  const articularDampingTorqueNm = bArtic * angularVelRadS * squeezeFilmFactor;
  const synovialDragTorqueNm = jointFrictionTorqueNm + articularDampingTorqueNm;

  const jointTorqueNm = activeJointTorqueNm + viscoelasticTorqueNm + synovialDragTorqueNm;

  // Instantaneous mechanical power (W) — eccentric viscous restraint & synovial drag increase dissipation
  const powerW = contractionPhase === 'ECCENTRIC'
    ? -(activeJointTorqueNm * 0.65 + viscoelasticTorqueNm + synovialDragTorqueNm) * angularVelRadS
    : activeJointTorqueNm * angularVelRadS + passiveElasticTorqueNm * angularVelRadS * 0.25 + synovialDragTorqueNm * angularVelRadS;

  // Ground reaction force ratio relative to standing body weight
  const grfAccel = -Math.cos(phase * Math.PI * 2) * (exercise?.dynamicGrf || 0.22);
  const totalWeightRatio = (bodyMassKg + loadKg) / Math.max(bodyMassKg, 40);
  const grfRatio = Math.max(0.55, totalWeightRatio * (1.0 + grfAccel));

  // Build multi-muscle activation map from exercise EMG profile
  const activationMap = {};
  if (exercise?.emgWeights) {
    Object.entries(exercise.emgWeights).forEach(([muscle, weight]) => {
      const isAntagonist = exercise.antagonists?.includes(muscle);
      const val = isAntagonist
        ? (0.08 + 0.28 * (1 - s)) * Math.abs(weight) * fatigueScale
        : (0.10 + 0.90 * s) * weight * flex.peakActivation * fatigueScale;
      activationMap[muscle] = Math.min(1.0, Math.max(0, val));
    });
  } else {
    activationMap[flex.muscleName] = baseAct;
  }

  return {
    s,
    phase,
    contractionPhase,
    lNorm,
    vNorm,
    fl,
    fp,
    fv,
    dynamicAlphaDeg,
    primaryAct: Math.min(1, Math.max(0, baseAct)),
    muscleForceN,
    activeJointTorqueNm,
    passiveStiffness: kPassive,
    viscosityCoeff: cViscous,
    passiveElasticTorqueNm,
    viscousRestraintTorqueNm,
    viscoelasticTorqueNm,
    jointFriction: muJoint,
    articularDamping: bArtic,
    jointFrictionTorqueNm,
    articularDampingTorqueNm,
    synovialDragTorqueNm,
    jointTorqueNm,
    powerW,
    grfRatio,
    grfN: grfRatio * bodyMassKg * g,
    activationMap,
    metabolicRateKcalMin: 2.2 + (Math.abs(powerW) / 14.5) + (loadKg * 0.08)
  };
}

/**
 * Draws Hill-Type Force-Length & Force-Velocity dual diagnostic chart.
 */
export function drawHillCurves(canvas, bio) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = '#050a12';
  ctx.fillRect(0, 0, w, h);

  const half = w * 0.5;
  const pad = { l: 22, r: 10, t: 18, b: 18 };

  const drawPanel = (ox, title, xMinLabel, xMaxLabel) => {
    const pw = half - pad.l - pad.r;
    const ph = h - pad.t - pad.b;

    // Grid
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.1)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = pad.t + (ph * i) / 4;
      ctx.beginPath(); ctx.moveTo(ox + pad.l, y); ctx.lineTo(ox + pad.l + pw, y); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.beginPath();
    ctx.moveTo(ox + pad.l, pad.t);
    ctx.lineTo(ox + pad.l, pad.t + ph);
    ctx.lineTo(ox + pad.l + pw, pad.t + ph);
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 9px monospace';
    ctx.fillText(title, ox + pad.l, 11);
    ctx.font = '8px monospace';
    ctx.fillStyle = '#64748b';
    ctx.fillText(xMinLabel, ox + pad.l, h - 5);
    ctx.fillText(xMaxLabel, ox + pad.l + pw - 22, h - 5);
    return { x0: ox + pad.l, y0: pad.t, pw, ph };
  };

  // Left: Force-Length (L_norm 0.5 -> 1.5)
  const flBox = drawPanel(0, 'FORCE-LENGTH', '0.5L₀', '1.5L₀');
  // Active curve
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  for (let i = 0; i <= 50; i++) {
    const ln = 0.5 + (i / 50) * 1.0;
    const f = forceLengthActive(ln);
    const x = flBox.x0 + (i / 50) * flBox.pw;
    const y = flBox.y0 + flBox.ph * (1 - Math.min(1.4, f) / 1.45);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Passive viscoelastic curve (scales dynamically with passive joint stiffness Kp)
  const stiffnessScale = (bio.passiveStiffness ?? 18) / 18;
  ctx.strokeStyle = '#f97316';
  ctx.lineWidth = 1.4;
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  for (let i = 0; i <= 50; i++) {
    const ln = 0.5 + (i / 50) * 1.0;
    const f = forceLengthPassive(ln, stiffnessScale);
    const x = flBox.x0 + (i / 50) * flBox.pw;
    const y = flBox.y0 + flBox.ph * (1 - Math.min(1.4, f) / 1.45);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.setLineDash([]);

  // Operating point dot on F-L (active) & passive curve
  const opLx = flBox.x0 + Math.min(1, Math.max(0, (bio.lNorm - 0.5) / 1.0)) * flBox.pw;
  const opLy = flBox.y0 + flBox.ph * (1 - Math.min(1.4, bio.fl) / 1.45);
  ctx.fillStyle = '#fef08a';
  ctx.beginPath(); ctx.arc(opLx, opLy, 4, 0, Math.PI * 2); ctx.fill();
  if (bio.fp > 0.01) {
    const opPy = flBox.y0 + flBox.ph * (1 - Math.min(1.4, bio.fp) / 1.45);
    ctx.fillStyle = '#f97316';
    ctx.beginPath(); ctx.arc(opLx, opPy, 3, 0, Math.PI * 2); ctx.fill();
  }

  // Right: Force-Velocity (V_norm -1.0 -> +0.8)
  const fvBox = drawPanel(half, 'FORCE-VELOCITY', 'Con-', 'Ecc+');
  ctx.strokeStyle = '#10b981';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  for (let i = 0; i <= 50; i++) {
    const vn = -0.85 + (i / 50) * 1.65;
    const f = forceVelocity(vn);
    const x = fvBox.x0 + (i / 50) * fvBox.pw;
    const y = fvBox.y0 + fvBox.ph * (1 - Math.min(1.5, f) / 1.55);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Operating point dot on F-V (glows violet when eccentric viscous restraint is active)
  const opVx = fvBox.x0 + Math.min(1, Math.max(0, (bio.vNorm + 0.85) / 1.65)) * fvBox.pw;
  const opVy = fvBox.y0 + fvBox.ph * (1 - Math.min(1.5, bio.fv) / 1.55);
  const hasVisc = (bio.viscousRestraintTorqueNm || 0) > 0.2;
  if (hasVisc) {
    ctx.strokeStyle = 'rgba(192, 132, 252, 0.75)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(opVx, opVy, 6.5, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.fillStyle = hasVisc ? '#c084fc' : '#ef4444';
  ctx.beginPath(); ctx.arc(opVx, opVy, 4, 0, Math.PI * 2); ctx.fill();
}

/**
 * Draws a scrolling multi-channel EMG & Force oscilloscope canvas.
 */
export function drawEmgOscilloscope(canvas, history, primaryName = 'Primary') {
  if (!canvas || !history || history.length < 2) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = '#040810';
  ctx.fillRect(0, 0, w, h);

  // Grid
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
  ctx.lineWidth = 1;
  for (let y = 20; y < h; y += 22) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
  }
  for (let x = 0; x < w; x += 36) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
  }

  const drawChannel = (getter, color, maxVal = 1.0, dashed = false) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    if (dashed) ctx.setLineDash([4, 3]);
    ctx.beginPath();
    history.forEach((pt, idx) => {
      const x = (idx / (history.length - 1)) * w;
      const v = Math.min(1, Math.max(0, getter(pt) / maxVal));
      const y = h - 10 - v * (h - 26);
      if (idx === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.setLineDash([]);
  };

  drawChannel((p) => p.primaryAct, '#ef4444', 1.0);
  drawChannel((p) => p.synergistAct, '#38bdf8', 1.0);
  drawChannel((p) => p.torqueNorm, '#f59e0b', 1.0, true);

  // Compact Legend
  ctx.font = '9px monospace';
  ctx.fillStyle = '#ef4444';
  ctx.fillText(`● ${primaryName.slice(0, 14)} EMG`, 8, 12);
  ctx.fillStyle = '#38bdf8';
  ctx.fillText('● Synergist', 132, 12);
  ctx.fillStyle = '#f59e0b';
  ctx.fillText('⋯ Torque', 214, 12);
}
