/**
 * Multi-Rep Workout & Progressive Fatigue Simulator for sports science & clinical rehab protocols.
 */
export const WORKOUT_PRESETS = {
  rehab_iso: {
    id: 'rehab_iso',
    label: 'Rehab Tolerance (2×8)',
    sets: 2,
    repsPerSet: 8,
    restSec: 8,
    loadPct: 45,
    fatigueRate: 0.025,
    recoveryRate: 0.06,
    note: 'Low-to-moderate tendon loading focused on pain-free control and motor recruitment.'
  },
  hypertrophy: {
    id: 'hypertrophy',
    label: 'Hypertrophy Block (3×10)',
    sets: 3,
    repsPerSet: 10,
    restSec: 6,
    loadPct: 72,
    fatigueRate: 0.042,
    recoveryRate: 0.045,
    note: 'Sustained metabolic demand inducing progressive Type I → IIa/IIx recruitment shift.'
  },
  eccentric: {
    id: 'eccentric',
    label: 'Eccentric Overload (4×6)',
    sets: 4,
    repsPerSet: 6,
    restSec: 8,
    loadPct: 88,
    fatigueRate: 0.058,
    recoveryRate: 0.04,
    note: 'High-tension tendon remodeling protocol; elevates peak stress & micro-trauma risk.'
  },
  stress_test: {
    id: 'stress_test',
    label: 'Fatigue Stress Test (1×20)',
    sets: 1,
    repsPerSet: 20,
    restSec: 4,
    loadPct: 65,
    fatigueRate: 0.052,
    recoveryRate: 0.02,
    note: 'Continuous failure-approach set demonstrating rapid sEMG MDF compression.'
  }
};

export function createWorkoutState(presetId = 'rehab_iso') {
  const p = WORKOUT_PRESETS[presetId] || WORKOUT_PRESETS.rehab_iso;
  return {
    active: false,
    resting: false,
    presetId: p.id,
    sets: p.sets,
    repsPerSet: p.repsPerSet,
    restSec: p.restSec,
    loadPct: p.loadPct,
    fatigueRate: p.fatigueRate,
    recoveryRate: p.recoveryRate,
    currentSet: 1,
    currentRep: 0,
    restRemaining: 0,
    cumulativeFatigue: 0,
    tendonStrainIndex: 0,
    peakForceDecay: [],
    completed: false
  };
}

/**
 * Builds a custom multi-rep / eccentric overload workout protocol state.
 */
export function createCustomWorkoutState({
  label = 'Custom Protocol',
  sets = 3,
  repsPerSet = 8,
  loadPct = 70,
  restSec = 6,
  tempoSec = 4.0
} = {}) {
  const s = Math.max(1, Math.min(10, Math.round(Number(sets) || 3)));
  const r = Math.max(1, Math.min(30, Math.round(Number(repsPerSet) || 8)));
  const lp = Math.max(10, Math.min(100, Math.round(Number(loadPct) || 70)));
  const rest = Math.max(2, Math.min(30, Math.round(Number(restSec) || 6)));
  const tempo = Math.max(1.2, Math.min(6.0, Number(tempoSec) || 4.0));
  return {
    active: false,
    resting: false,
    presetId: 'custom',
    label,
    sets: s,
    repsPerSet: r,
    restSec: rest,
    loadPct: lp,
    tempoSec: tempo,
    fatigueRate: 0.02 + (lp / 100) * 0.042 + (tempo >= 4.0 ? 0.01 : 0),
    recoveryRate: 0.052 - (lp / 100) * 0.018,
    currentSet: 1,
    currentRep: 0,
    restRemaining: 0,
    cumulativeFatigue: 0,
    tendonStrainIndex: 0,
    peakForceDecay: [],
    completed: false
  };
}

/**
 * Advances progressive fatigue on each completed repetition.
 */
export function onWorkoutRepCompleted(ws, peakForceN, maxStrain = 0.2) {
  if (!ws.active || ws.resting || ws.completed) return ws;

  ws.currentRep += 1;
  const loadMult = 0.6 + (ws.loadPct / 100) * 0.8;
  ws.cumulativeFatigue = Math.min(1, ws.cumulativeFatigue + ws.fatigueRate * loadMult);
  ws.tendonStrainIndex = Math.min(1, ws.tendonStrainIndex + maxStrain * 0.14 * loadMult);
  ws.peakForceDecay.push({
    rep: ws.peakForceDecay.length + 1,
    forceN: Math.round(peakForceN),
    fatigue: ws.cumulativeFatigue
  });
  if (ws.peakForceDecay.length > 40) ws.peakForceDecay.shift();

  if (ws.currentRep >= ws.repsPerSet) {
    if (ws.currentSet >= ws.sets) {
      ws.completed = true;
      ws.active = false;
    } else {
      ws.resting = true;
      ws.restRemaining = ws.restSec;
    }
  }
  return ws;
}

/**
 * Updates rest countdown & partial phosphocreatine fatigue recovery.
 */
export function tickWorkoutRest(ws, dt) {
  if (!ws.active || !ws.resting) return false;
  ws.restRemaining -= dt;
  ws.cumulativeFatigue = Math.max(0.05, ws.cumulativeFatigue - ws.recoveryRate * dt);
  if (ws.restRemaining <= 0) {
    ws.resting = false;
    ws.restRemaining = 0;
    ws.currentSet += 1;
    ws.currentRep = 0;
    return true; // Rest complete, resume reps
  }
  return false;
}

/**
 * Draws the live peak-force decay curve across completed reps.
 */
export function drawForceDecaySparkline(canvas, history = []) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = '#040810';
  ctx.fillRect(0, 0, w, h);

  // Subtle horizontal guides
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 1;
  for (let i = 1; i <= 3; i++) {
    const y = (h / 4) * i;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  if (history.length < 1) {
    ctx.fillStyle = '#64748b';
    ctx.font = '10px ui-monospace, Menlo, monospace';
    ctx.fillText('Start protocol to log rep force decay…', 10, h / 2 + 3);
    return;
  }

  const maxF = Math.max(100, ...history.map((d) => d.forceN)) * 1.12;
  const minF = Math.min(...history.map((d) => d.forceN)) * 0.72;
  const padX = 12;
  const padY = 10;
  const plotW = w - padX * 2;
  const plotH = h - padY * 2;

  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 2;
  ctx.beginPath();
  history.forEach((pt, idx) => {
    const x = history.length === 1 ? w / 2 : padX + (idx / (history.length - 1)) * plotW;
    const y = padY + plotH * (1 - (pt.forceN - minF) / Math.max(1, maxF - minF));
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  history.forEach((pt, idx) => {
    const x = history.length === 1 ? w / 2 : padX + (idx / (history.length - 1)) * plotW;
    const y = padY + plotH * (1 - (pt.forceN - minF) / Math.max(1, maxF - minF));
    ctx.fillStyle = pt.fatigue > 0.6 ? '#fb7185' : (pt.fatigue > 0.3 ? '#f59e0b' : '#6ee7b7');
    ctx.beginPath();
    ctx.arc(x, y, 2.8, 0, Math.PI * 2);
    ctx.fill();
  });

  const last = history[history.length - 1];
  const first = history[0];
  const decayPct = first.forceN > 0 ? Math.round((1 - last.forceN / first.forceN) * 100) : 0;
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '9.5px ui-monospace, Menlo, monospace';
  ctx.fillText(`R1:${first.forceN}N`, 6, 11);
  ctx.fillStyle = decayPct >= 15 ? '#fda4af' : '#7dd3fc';
  ctx.fillText(`Decay:${decayPct >= 0 ? '-' : '+'}${Math.abs(decayPct)}%`, w - 74, 11);
}
