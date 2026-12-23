/**
 * Clinical rehabilitation biomechanics engine for KineSim Lab v5:
 * - Bilateral Left vs Right Limb Asymmetry Index (LSI %)
 * - Joint Axial Compression & Shear Contact Force Decomposition
 * - Multi-Phase Return-to-Sport (RTS) Progression Timeline
 */

/**
 * Computes side-by-side bilateral limb loading metrics & clinical LSI status.
 */
export function evaluateBilateralAsymmetry({
  bio,
  romRestrictionPct = 0,
  asymmetry = { active: false, injuredSide: 'L', deficitPct: 0.24 }
}) {
  const active = Boolean(asymmetry?.active);
  const injuredSide = asymmetry?.injuredSide === 'R' ? 'R' : 'L';
  const deficit = active ? Math.max(0, Math.min(0.65, Number(asymmetry.deficitPct) || 0)) : 0;

  const baseForce = Math.max(10, Number(bio?.muscleForceN || 0));
  const baseTorque = Math.max(1, Number(bio?.jointTorqueNm || 0));
  const baseGrfN = Math.max(10, Number(bio?.grfN || 0));
  const basePower = Math.abs(Number(bio?.powerW || 0));

  // Uninjured side absorbs compensatory share (up to ~65% of bilateral load)
  const injFactor = 1.0 - deficit;
  const compFactor = 1.0 + deficit * 0.42;

  const injForce = baseForce * injFactor;
  const healForce = baseForce * compFactor;
  const injTorque = baseTorque * injFactor;
  const healTorque = baseTorque * compFactor;
  const injPower = basePower * injFactor;
  const healPower = basePower * compFactor;

  const totalGrf = Math.max(1, injFactor + compFactor);
  const injSharePct = (injFactor / totalGrf) * 100;
  const healSharePct = (compFactor / totalGrf) * 100;

  const lsiPct = healTorque > 0 ? Math.round((injTorque / healTorque) * 100) : 100;
  const romLsi = Math.max(45, Math.round(100 - romRestrictionPct * 0.85 - deficit * 32));

  let status = 'SYMMETRIC';
  let statusClass = 'low';
  let note = 'Bilateral loading within healthy return-to-sport symmetry (LSI ≥ 90%).';
  if (active && lsiPct < 75) {
    status = 'HIGH ASYM';
    statusClass = 'high';
    note = `Marked offloading on ${injuredSide === 'L' ? 'Left' : 'Right'} limb (${lsiPct}% LSI). Prioritize unilateral isometric/controlled loading.`;
  } else if (active && lsiPct < 90) {
    status = 'MODERATE';
    statusClass = 'mod';
    note = `Residual asymmetry (${lsiPct}% LSI). Hold high-speed eccentric/plyometric progression until ≥ 90%.`;
  }

  const left = injuredSide === 'L'
    ? { forceN: injForce, torqueNm: injTorque, powerW: injPower, grfSharePct: injSharePct, grfN: baseGrfN * (injSharePct / 100), injured: active }
    : { forceN: healForce, torqueNm: healTorque, powerW: healPower, grfSharePct: healSharePct, grfN: baseGrfN * (healSharePct / 100), injured: false };
  const right = injuredSide === 'R'
    ? { forceN: injForce, torqueNm: injTorque, powerW: injPower, grfSharePct: injSharePct, grfN: baseGrfN * (injSharePct / 100), injured: active }
    : { forceN: healForce, torqueNm: healTorque, powerW: healPower, grfSharePct: healSharePct, grfN: baseGrfN * (healSharePct / 100), injured: false };

  return {
    active,
    injuredSide,
    deficitPct: deficit,
    lsiPct,
    romLsi,
    status,
    statusClass,
    note,
    left,
    right,
    leftGrfRatio: (bio?.grfRatio || 1.0) * (left.grfSharePct / 50),
    rightGrfRatio: (bio?.grfRatio || 1.0) * (right.grfSharePct / 50)
  };
}

/**
 * Decomposes instantaneous muscle-tendon force into axial joint compression
 * and anterior/posterior shear force components relative to joint angle.
 */
export function computeJointContactForces({
  bio,
  flex,
  exercise,
  bodyMassKg = 78
}) {
  const fMuscle = Math.max(0, Number(bio?.muscleForceN || 0));
  const alphaDeg = Number(bio?.dynamicAlphaDeg ?? flex?.pennationDeg ?? 12);
  const s = Number(bio?.s ?? 0.5);
  const bwN = Math.max(400, bodyMassKg * 9.81);

  // Effective tendon insertion angle varies dynamically through ROM
  const insDeg = Math.min(72, Math.max(8, alphaDeg + 18 + (1 - s) * 24));
  const insRad = (insDeg * Math.PI) / 180;

  // Axial compression along bone axis + gravitational joint reaction
  const axialMuscleN = fMuscle * Math.cos(insRad);
  const gravFactor = exercise?.bodyweightRatio ? 1.15 : 0.35;
  const compressionN = axialMuscleN + bwN * gravFactor * (bio?.grfRatio || 1.0) * 0.45;

  // Anterior/posterior shear component perpendicular to joint surface
  const shearN = fMuscle * Math.sin(insRad) + (bio?.viscousRestraintTorqueNm || 0) * 3.8;
  const shearLimitN = Math.max(220, bwN * 0.55);
  const compLimitN = Math.max(1200, bwN * 3.2);
  const shearRatio = shearN / shearLimitN;

  return {
    compressionN: Math.round(compressionN),
    shearN: Math.round(shearN),
    shearLimitN: Math.round(shearLimitN),
    compLimitN: Math.round(compLimitN),
    shearRisk: shearRatio >= 0.95 ? 'HIGH' : (shearRatio >= 0.7 ? 'ELEVATED' : 'SAFE'),
    insertionDeg: Number(insDeg.toFixed(1)),
    ratio: compressionN > 0 ? Number((shearN / compressionN).toFixed(2)) : 0
  };
}

/**
 * Generates a closed Torque-Angle Hysteresis viscoelastic loop across 0° -> ROM° -> 0°.
 * Area inside loop equals dissipated viscoelastic energy (Joules).
 */
export function computeHysteresisLoop({
  exercise,
  flex,
  loadKg = 16,
  bodyMassKg = 78,
  tempoSec = 3.0,
  passiveStiffness = 18,
  viscosityCoeff = 4.0,
  jointFriction = 0.012,
  articularDamping = 1.2
}) {
  const romDeg = Math.round(((exercise?.romRad || 1.85) * 180) / Math.PI);
  const g = 9.81;
  const effMass = exercise?.bodyweightRatio ? bodyMassKg * exercise.bodyweightRatio + loadKg : loadKg + bodyMassKg * 0.06;
  const momentArm = exercise?.momentArmM || 0.24;
  const romRad = exercise?.romRad || 1.85;
  const jointRadiusM = exercise?.bodyweightRatio ? 0.032 : 0.022;

  const points = [];
  let energyJ = 0;
  const steps = 16;
  for (let i = 0; i <= steps; i++) {
    const u = i / steps; // 0 (lengthened) -> 1 (flexed)
    const angleDeg = Math.round(u * romDeg);
    const lNorm = 1.0 + (0.5 - u) * (flex?.maxStrain || 0.2) * 1.35;
    const stretchRad = Math.max(0, (lNorm - 1.0) * romRad * 1.6);
    const angleFactor = 0.35 + 0.65 * Math.sin(u * Math.PI * 0.88 + 0.2);
    const activeNm = effMass * g * momentArm * angleFactor;
    const elasticNm = passiveStiffness * stretchRad;
    const speedFactor = Math.sin(u * Math.PI) * (Math.PI / Math.max(tempoSec, 0.8)) * romRad;

    const synDragNm = jointFriction * (effMass * g * 2.2) * jointRadiusM + articularDamping * speedFactor * 0.8;

    // Concentric (loading) vs Eccentric (unloading with viscous ligament restraint + synovial drag)
    const conTorque = activeNm + elasticNm * 0.85 + synDragNm * 0.55;
    const eccTorque = activeNm + elasticNm + viscosityCoeff * speedFactor + synDragNm;

    if (i > 0) {
      const dTheta = romRad / steps;
      energyJ += Math.max(0, (eccTorque - conTorque) * dTheta);
    }

    points.push({
      angleDeg,
      concentricNm: Number(conTorque.toFixed(1)),
      eccentricNm: Number(eccTorque.toFixed(1)),
      gapNm: Number(Math.max(0, eccTorque - conTorque).toFixed(1))
    });
  }

  return {
    points,
    dissipatedJ: Number(energyJ.toFixed(1)),
    peakEccNm: Math.max(...points.map((p) => p.eccentricNm)),
    romDeg
  };
}

/**
 * Builds a 4-phase Return-to-Sport (RTS) clinical progression timeline.
 */
export function buildRtsProgression({
  pathMetrics,
  asymmetry,
  passiveStiffness = 18
}) {
  const baseWeeks = Math.max(4, Number(pathMetrics?.recoveryWeeks || 0) || (asymmetry?.active ? 8 : 6));
  const totalWeeks = Math.min(28, baseWeeks + (asymmetry?.active && asymmetry.lsiPct < 75 ? 4 : 0) + (passiveStiffness > 45 ? 2 : 0));
  const startRet = Math.max(25, Math.min(92, Math.round((pathMetrics?.forceRetention ?? 0.9) * 100)));
  const startLsi = asymmetry?.active ? Math.min(94, asymmetry.lsiPct) : 92;

  const phases = [
    { name: 'Ph1 Iso', startPct: 0, endPct: 0.25 },
    { name: 'Ph2 Conc', startPct: 0.25, endPct: 0.55 },
    { name: 'Ph3 Ecc', startPct: 0.55, endPct: 0.82 },
    { name: 'Ph4 RTS', startPct: 0.82, endPct: 1.0 }
  ];

  const series = [];
  const stepCount = 12;
  for (let i = 0; i <= stepCount; i++) {
    const f = i / stepCount;
    const week = Math.round(f * totalWeeks);
    // Sigmoidal clinical recovery trajectory
    const sig = 1 - Math.exp(-3.4 * Math.pow(f, 1.15));
    const normSig = sig / (1 - Math.exp(-3.4));
    const retentionPct = Math.min(100, Math.round(startRet + (100 - startRet) * normSig));
    const lsiPct = Math.min(100, Math.round(startLsi + (98 - startLsi) * normSig));
    const loadCapPct = Math.min(100, Math.round(30 + 70 * Math.pow(f, 0.92)));
    const phaseObj = phases.find((p) => f <= p.endPct) || phases[3];

    series.push({
      week: `W${week}`,
      weekNum: week,
      phase: phaseObj.name,
      retentionPct,
      lsiPct,
      loadCapPct
    });
  }

  return {
    totalWeeks,
    rtsReadyWeek: Math.round(totalWeeks * 0.85),
    series
  };
}
