import { loadExercises } from './data/exercises.js';
import {
  computeFlexodealKinematics,
  computePathologyMetrics,
  computeStrainRateRisk,
  PATHOLOGY_PRESETS,
  buildParameterFile,
  buildDamageFieldFile,
  buildActivationFile,
  buildStrainFile,
  buildMarkersFile,
  buildTelemetryCsv,
  downloadTextFile,
  downloadFlexodealZip,
  drawVoxelSchematic
} from './simulation/flexodeal.js';
import {
  evaluateBiomechanics,
  drawHillCurves,
  drawEmgOscilloscope
} from './simulation/biomechanics.js';
import { SceneManager } from './scene/SceneManager.js';
import { computeEmgSpectrum, mountEmgSpectrum } from './components/EmgSpectrumChart.jsx';
import { mountCompareChart } from './components/CompareChart.jsx';
import {
  WORKOUT_PRESETS,
  createWorkoutState,
  createCustomWorkoutState,
  onWorkoutRepCompleted,
  tickWorkoutRest,
  drawForceDecaySparkline
} from './simulation/workoutSim.js';
import { VideoGoniometer } from './simulation/poseTracker.js';
import {
  buildClinicalSummary,
  exportSessionJson,
  buildClinicalReportHtml
} from './simulation/reportExport.js';
import { evaluateRomDeficit } from './simulation/romDeficit.js';
import {
  evaluateBilateralAsymmetry,
  computeJointContactForces,
  computeHysteresisLoop,
  buildRtsProgression
} from './simulation/asymmetry.js';
import {
  loadPatientStore,
  savePatientStore,
  createPatientFolder,
  getActiveFolder
} from './simulation/patientStore.js';
import {
  mountSymmetryChart,
  mountHysteresisChart,
  mountJointForcesChart,
  mountRtsChart
} from './components/ClinicalCharts.jsx';

const SNAPSHOT_KEY = 'kinesim_snapshots_v3';
const COMPARE_KEY = 'kinesim_compare_v4';
const patientStore = loadPatientStore();
const activeInitFolder = getActiveFolder(patientStore);

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // Ignore storage quota issues
  }
}

const savedCompare = loadJson(COMPARE_KEY, { a: null, b: null, notes: '' });

const state = {
  exercises: [],
  activeExercise: null,
  activeCategory: 'All',
  stageView: 'rig',
  dissectionLevel: 3.0,
  autoAnimate: true,
  phase: 0, // normalized [0..1] per rep
  repCount: 0,
  speed: 1.0,
  elapsedS: 0,
  joints: {
    shoulderR: 10, shoulderL: 10,
    shoulderAbdR: 0, shoulderAbdL: 0,
    elbowR: 110, elbowL: 15,
    hipR: 0, hipL: 0,
    kneeR: 4, kneeL: 4,
    spine: 0,
    ankleLift: 0
  },
  subject: {
    loadKg: 16,
    bodyMassKg: 78,
    tempoSec: 3.0,
    fatigue: 0,
    passiveStiffness: 18,
    viscosityCoeff: 4.0,
    jointFriction: 0.012,
    articularDamping: 1.2
  },
  flex: {
    muscleName: 'Biceps Brachii',
    lengthM: 0.28,
    widthM: 0.045,
    thicknessM: 0.034,
    aponeurosisLengthM: 0.14,
    aponeurosisThicknessM: 0.0025,
    pennationDeg: 12,
    peakActivation: 0.90,
    maxStrain: 0.20,
    specificTensionKpa: 300,
    refinements: 3,
    timeSteps: 200,
    durationS: 2.0
  },
  pathology: {
    enabled: false,
    preset: 'grade2',
    type: 'partial_tear',
    severity: 0.62,
    location: 0.48,
    microTrauma: 0.42,
    cycles: 0
  },
  workout: createWorkoutState('rehab_iso'),
  compare: {
    a: savedCompare.a || null,
    b: savedCompare.b || null,
    notes: savedCompare.notes || ''
  },
  angleChecks: [],
  romRestriction: 0,
  showRomHalos: true,
  asymmetry: { active: false, injuredSide: 'L', deficitPct: 0.24 },
  slice: { axis: 'off', offset: 0.5 },
  activeClinicalChart: 'hyst',
  lastRom: null,
  lastBio: null,
  lastAsym: null,
  lastSpectrum: null,
  history: [],
  snapshots: activeInitFolder.snapshots?.length ? activeInitFolder.snapshots : loadJson(SNAPSHOT_KEY, []),
  checkpoints: []
};

const el = (id) => document.getElementById(id);

const sceneMgr = new SceneManager(
  el('canvas-wrap'),
  (muscleName) => selectMuscle(muscleName),
  (label, x, y, isVoxel = false) => updateHoverTooltip(label, x, y, isVoxel),
  (uNorm) => handle3dVoxelClick(uNorm)
);

function handle3dVoxelClick(uNorm) {
  if (!state.pathology.enabled) {
    setFeMode(true);
  }
  state.pathology.location = Math.min(0.9, Math.max(0.1, Number(uNorm.toFixed(2))));
  el('sl-p-loc').value = state.pathology.location;
  updateFlexodealUI();
}

// Populate muscle selector dropdown
const muscleSelect = el('flex-muscle-select');
sceneMgr.rig.getMuscleNames().forEach((name) => {
  const opt = document.createElement('option');
  opt.value = name;
  opt.textContent = name;
  muscleSelect.appendChild(opt);
});
muscleSelect.addEventListener('change', (e) => selectMuscle(e.target.value));

function updateHoverTooltip(label, x, y, isVoxel = false) {
  const tip = el('hover-tooltip');
  if (!label) {
    tip.style.display = 'none';
    return;
  }
  if (isVoxel) {
    tip.innerHTML = `<strong style="color:#fda4af">${label}</strong><br/>Click to move tear epicenter`;
  } else if (state.lastBio) {
    const act = state.lastBio.activationMap[label] ?? 0;
    const estForce = (state.lastBio.muscleForceN * Math.max(0.12, act)).toFixed(0);
    const estStrain = (state.flex.maxStrain * act * 100).toFixed(1);
    const romVal = state.lastRom?.muscleScores?.[label] ?? 0;
    const romTag = sceneMgr.rig.visualMode === 'rom'
      ? ` · ROM Def: ${(romVal * 100).toFixed(0)}%`
      : '';
    tip.innerHTML = `<strong style="color:#38bdf8">${label}</strong><br/>EMG: ${(act * 100).toFixed(0)}% · F≈${estForce} N · ε≈${estStrain}%${romTag}`;
  } else {
    return;
  }
  tip.style.left = `${Math.min(x + 14, el('canvas-wrap').clientWidth - 220)}px`;
  tip.style.top = `${Math.max(10, y - 34)}px`;
  tip.style.display = 'block';
}

function selectMuscle(name) {
  state.flex.muscleName = name;
  el('active-muscle-badge').textContent = `Inspect: ${name}`;
  muscleSelect.value = name;
  updateFlexodealUI();
}

function renderExerciseList(filter = '') {
  const list = el('exercise-list');
  list.innerHTML = '';
  const q = filter.trim().toLowerCase();
  const filtered = state.exercises.filter((ex) => {
    const matchCat = state.activeCategory === 'All' || ex.category === state.activeCategory;
    const matchQ = !q ||
      ex.name.toLowerCase().includes(q) ||
      ex.primaryMuscle.toLowerCase().includes(q) ||
      ex.category.toLowerCase().includes(q) ||
      ex.equipment.toLowerCase().includes(q);
    return matchCat && matchQ;
  });

  if (filtered.length === 0) {
    list.innerHTML = '<div class="empty-msg">No matching exercises found.</div>';
    return;
  }

  filtered.forEach((ex) => {
    const card = document.createElement('div');
    card.className = 'ex-card' + (state.activeExercise?.id === ex.id ? ' active' : '');
    card.innerHTML = `
      <div class="ex-title">${ex.name}</div>
      <div class="ex-meta">
        <span class="tag muscle">${ex.primaryMuscle}</span>
        <span class="tag">${ex.equipment}</span>
        <span>${ex.difficulty}</span>
      </div>
    `;
    card.addEventListener('click', () => activateExercise(ex));
    list.appendChild(card);
  });
}

function renderEmgBars(activationMap) {
  const container = el('emg-bars');
  const entries = Object.entries(activationMap || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);

  if (container.children.length !== entries.length) {
    container.innerHTML = entries
      .map(([name]) => `
        <div class="emg-row">
          <div class="emg-row-head"><span>${name}</span><strong class="emg-pct">0%</strong></div>
          <div class="emg-track"><div class="emg-fill" style="width:0%"></div></div>
        </div>
      `)
      .join('');
  }

  entries.forEach(([name, val], i) => {
    const row = container.children[i];
    if (!row) return;
    const head = row.querySelector('.emg-row-head span');
    const pct = row.querySelector('.emg-pct');
    const fill = row.querySelector('.emg-fill');
    if (head) head.textContent = name;
    if (pct) pct.textContent = `${Math.round(val * 100)}%`;
    if (fill) fill.style.width = `${Math.round(val * 100)}%`;
  });
}

function activateExercise(ex) {
  state.activeExercise = ex;
  state.flex.muscleName = ex.primaryMuscle;
  state.flex.pennationDeg = ex.pennationDeg;
  state.flex.lengthM = ex.lengthM;
  state.flex.thicknessM = ex.thicknessM;
  state.joints = { ...state.joints, shoulderAbdR: 0, shoulderAbdL: 0, ankleLift: 0, ...ex.defaultJoints };
  state.history = [];
  state.phase = 0;
  state.repCount = 0;
  el('rep-badge').textContent = 'REP 0';

  sceneMgr.rig.setEquipmentMode(ex.propMode || 'none');

  el('ex-detail-title').textContent = ex.name;
  el('ex-detail-desc').textContent = ex.description;
  el('active-ex-badge').textContent = `Exercise: ${ex.name}`;
  el('ex-cues').innerHTML = (ex.cues || []).map((c) => `<div class="cue-item">${c}</div>`).join('');

  el('sl-pennation').value = ex.pennationDeg;
  el('sl-length').value = ex.lengthM;
  el('sl-thick').value = ex.thicknessM;
  selectMuscle(ex.primaryMuscle);
  renderExerciseList(el('ex-search').value);
}

function updateFlexodealUI() {
  const kin = computeFlexodealKinematics(state.flex);
  const pm = computePathologyMetrics(state.flex, kin, state.pathology);

  el('val-pennation').textContent = `${state.flex.pennationDeg.toFixed(1)}°`;
  el('val-length').textContent = `${state.flex.lengthM.toFixed(3)} m`;
  el('val-width').textContent = `${state.flex.widthM.toFixed(3)} m`;
  el('val-thick').textContent = `${state.flex.thicknessM.toFixed(3)} m`;
  el('val-act').textContent = `${(state.flex.peakActivation * 100).toFixed(0)}%`;
  el('val-strain').textContent = `${(state.flex.maxStrain * 100).toFixed(0)}%`;
  el('val-tension').textContent = `${state.flex.specificTensionKpa} kPa`;
  el('val-refine').textContent = `${state.flex.refinements}`;

  el('kpi-alpha').textContent = `${kin.alpha0Deg.toFixed(1)}°`;
  el('kpi-theta').textContent = `${kin.theta0Deg.toFixed(1)}°`;
  el('kpi-lf').textContent = `${kin.fiberLengthM.toFixed(3)} m`;
  el('kpi-pcsa').textContent = `${kin.pcsaCm2.toFixed(1)} cm²`;
  el('kpi-vol').textContent = `${kin.volumeCm3.toFixed(0)} cm³`;
  el('kpi-force').textContent = `${(state.pathology.enabled ? pm.residualForceN : kin.peakForceN).toFixed(0)} N`;

  // Update Pathology KPI card
  el('val-p-sev').textContent = `${Math.round(state.pathology.severity * 100)}%`;
  el('val-p-loc').textContent = `${Math.round(state.pathology.location * 100)}%`;
  el('val-p-fat').textContent = `${Math.round(state.pathology.microTrauma * 100)}%`;
  el('path-cycles').textContent = `${state.pathology.cycles}`;
  el('path-dmg').textContent = `${pm.damagedPct.toFixed(1)}%`;
  el('path-stress').textContent = `${pm.peakTearStressKpa.toFixed(0)} kPa`;
  el('path-loss').textContent = `-${pm.forceLossPct.toFixed(0)}%`;
  el('path-kt').textContent = `${pm.stressFactorKt.toFixed(2)}×`;
  el('path-grade').textContent = pm.gradeLabel.split(' (')[0];
  el('path-heal').textContent = `${pm.recoveryWeeks} wks`;
  const rBadge = el('path-risk-badge');
  rBadge.textContent = pm.riskLevel;
  rBadge.className = `risk-pill ${pm.riskLevel.toLowerCase()}`;

  const presetObj = PATHOLOGY_PRESETS[state.pathology.preset];
  if (presetObj) el('path-note').textContent = presetObj.note;

  return kin;
}

function syncJointSliders() {
  ['shoulderR', 'shoulderAbdR', 'elbowR', 'hipR', 'kneeR', 'spine'].forEach((k) => {
    const inp = el(`j-${k}`);
    if (inp) {
      const val = Math.round(state.joints[k] || 0);
      inp.value = val;
      el(`jv-${k}`).textContent = `${val}°`;
    }
  });
}

function renderSnapshots() {
  const box = el('snapshot-list');
  if (state.snapshots.length === 0) {
    box.innerHTML = '<div class="empty-msg">Click Save to capture load/force snapshots for comparison.</div>';
    return;
  }
  box.innerHTML = state.snapshots.map((s, idx) => `
    <div class="snap-item">
      <div class="snap-info">
        <strong>${s.exercise} · ${s.loadKg} kg</strong>
        <span>${s.muscle} · F=${s.forceN}N · τ=${s.torqueNm}N·m</span>
      </div>
      <button class="snap-del" data-del="${idx}" title="Remove snapshot">×</button>
    </div>
  `).join('');

  box.querySelectorAll('[data-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.snapshots.splice(Number(btn.dataset.del), 1);
      saveJson(SNAPSHOT_KEY, state.snapshots);
      renderSnapshots();
    });
  });
}

function renderCheckpoints() {
  const box = el('checkpoint-list');
  if (state.checkpoints.length === 0) {
    box.innerHTML = '<div class="empty-msg">Mark bottom, sticking point, or lockout positions.</div>';
    return;
  }
  box.innerHTML = state.checkpoints.map((cp, idx) => `
    <div class="cp-item" data-phase="${cp.phase}">
      <span>${cp.label} (${Math.round(cp.phase * 100)}%)</span>
      <span style="color:#38bdf8">${cp.phaseType}</span>
    </div>
  `).join('');

  box.querySelectorAll('.cp-item').forEach((item) => {
    item.addEventListener('click', () => {
      setPlayState(false);
      state.phase = parseFloat(item.dataset.phase);
      el('phase-scrubber').value = state.phase;
      el('phase-pct').textContent = `${Math.round(state.phase * 100)}%`;
      if (state.activeExercise) {
        state.joints = { ...state.joints, ...state.activeExercise.evaluate(state.phase) };
        syncJointSliders();
      }
    });
  });
}

function setPlayState(playing) {
  state.autoAnimate = playing;
  const btn = el('btn-anim');
  btn.textContent = playing ? 'Pause' : 'Play';
  btn.classList.toggle('primary', playing);

  if (el('vid-sync').checked && currentVideoEl) {
    if (playing) currentVideoEl.play().catch(() => {});
    else currentVideoEl.pause();
  }
}

// Panel collapses
el('btn-toggle-left').addEventListener('click', () => {
  el('panel-left').classList.toggle('collapsed');
  setTimeout(() => sceneMgr.resize(), 220);
});
el('btn-toggle-right').addEventListener('click', () => {
  el('panel-right').classList.toggle('collapsed');
  setTimeout(() => sceneMgr.resize(), 220);
});

// Heatmap Mode Segmented Control
document.querySelectorAll('[data-vmode]').forEach((btn) => {
  btn.addEventListener('click', () => setVisualMode(btn.dataset.vmode));
});

// ROM Deficit & Impingement Controls
el('sl-rom-rest').addEventListener('input', (e) => {
  state.romRestriction = Number(e.target.value) / 100;
  el('val-rom-rest').textContent = `${e.target.value}%`;
});
el('chk-rom-halos').addEventListener('change', (e) => {
  state.showRomHalos = e.target.checked;
});

function renderRomBars(rom) {
  const badge = el('rom-status-badge');
  const noteEl = el('rom-alert-note');
  const box = el('rom-bars');
  if (!rom || !box) return;

  const worst = rom.worstJoint;
  const cls = worst.status === 'IMPINGEMENT' ? 'crit' : (worst.status === 'CAUTION' ? 'mod' : 'low');
  badge.textContent = worst.status;
  badge.className = `risk-pill ${cls}`;
  noteEl.textContent = worst.deficit >= 0.34
    ? `${worst.shortLabel}: ${worst.note}`
    : 'All joints within healthy functional ROM.';

  const keys = ['shoulderR', 'elbowR', 'hipR', 'kneeR', 'spine'];
  if (box.children.length !== keys.length) {
    box.innerHTML = keys.map((k) => `
      <div class="rom-row" data-rkey="${k}">
        <div class="rom-row-head"><span class="rn">—</span><span class="rv">0°</span></div>
        <div class="rom-track"><div class="rom-fill" style="width:0%;background:#10b981"></div></div>
      </div>
    `).join('');
  }
  keys.forEach((k, i) => {
    const info = rom.jointScores[k];
    const row = box.children[i];
    if (!info || !row) return;
    const pct = Math.round(info.deficit * 100);
    row.querySelector('.rn').textContent = info.shortLabel;
    row.querySelector('.rv').textContent = `${info.angleDeg}°/${info.limitDeg}° (${pct}%)`;
    const fill = row.querySelector('.rom-fill');
    fill.style.width = `${pct}%`;
    fill.style.background = info.status === 'IMPINGEMENT' ? '#f43f5e' : (info.status === 'CAUTION' ? '#f59e0b' : '#10b981');
  });
}

// Right panel tabs
document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const tab = btn.dataset.tab;
    el('tab-telemetry').style.display = tab === 'telemetry' ? 'flex' : 'none';
    el('tab-flexodeal').style.display = tab === 'flexodeal' ? 'flex' : 'none';
    el('tab-video').style.display = tab === 'video' ? 'flex' : 'none';
  });
});

// Category filter chips
document.querySelectorAll('#cat-filters .chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    document.querySelectorAll('#cat-filters .chip').forEach((c) => c.classList.remove('active'));
    chip.classList.add('active');
    state.activeCategory = chip.dataset.cat;
    renderExerciseList(el('ex-search').value);
  });
});

// Camera presets
document.querySelectorAll('[data-cam]').forEach((btn) => {
  btn.addEventListener('click', () => sceneMgr.setCameraPreset(btn.dataset.cam));
});

// Top toggles
el('btn-xray').addEventListener('click', (e) => {
  const next = !sceneMgr.rig.xRayMode;
  sceneMgr.rig.setXRay(next);
  e.target.classList.toggle('active', next);
});

el('btn-vectors').addEventListener('click', (e) => {
  const next = !sceneMgr.rig.showVectors;
  sceneMgr.rig.setShowVectors(next);
  e.target.classList.toggle('active', next);
});

el('btn-props').addEventListener('click', (e) => {
  const next = !sceneMgr.rig.showEquipment;
  sceneMgr.rig.setShowEquipment(next);
  e.target.classList.toggle('active', next);
});

// Transport controls
el('btn-anim').addEventListener('click', () => setPlayState(!state.autoAnimate));
el('btn-step-back').addEventListener('click', () => {
  setPlayState(false);
  state.phase = (state.phase - 0.05 + 1) % 1;
  el('phase-scrubber').value = state.phase;
  if (state.activeExercise) {
    state.joints = { ...state.joints, ...state.activeExercise.evaluate(state.phase) };
    syncJointSliders();
  }
});
el('btn-step-fwd').addEventListener('click', () => {
  setPlayState(false);
  state.phase = (state.phase + 0.05) % 1;
  el('phase-scrubber').value = state.phase;
  if (state.activeExercise) {
    state.joints = { ...state.joints, ...state.activeExercise.evaluate(state.phase) };
    syncJointSliders();
  }
});
el('phase-scrubber').addEventListener('input', (e) => {
  setPlayState(false);
  state.phase = parseFloat(e.target.value);
  if (state.activeExercise) {
    state.joints = { ...state.joints, ...state.activeExercise.evaluate(state.phase) };
    syncJointSliders();
  }
});
el('sim-speed').addEventListener('change', (e) => {
  state.speed = parseFloat(e.target.value);
  if (el('vid-sync').checked && currentVideoEl) {
    currentVideoEl.playbackRate = state.speed;
  }
});

// Subject & Load Sliders
el('sl-load').addEventListener('input', (e) => { state.subject.loadKg = parseFloat(e.target.value); el('val-load').textContent = `${state.subject.loadKg} kg`; });
el('sl-mass').addEventListener('input', (e) => { state.subject.bodyMassKg = parseFloat(e.target.value); el('val-mass').textContent = `${state.subject.bodyMassKg} kg`; });
el('sl-tempo').addEventListener('input', (e) => { state.subject.tempoSec = parseFloat(e.target.value); el('val-tempo').textContent = `${state.subject.tempoSec.toFixed(1)} s`; });
el('sl-fatigue').addEventListener('input', (e) => { state.subject.fatigue = parseFloat(e.target.value) / 100; el('val-fatigue').textContent = `${e.target.value}%`; });
el('sl-stiffness').addEventListener('input', (e) => {
  state.subject.passiveStiffness = parseFloat(e.target.value);
  el('val-stiffness').textContent = `${state.subject.passiveStiffness.toFixed(0)} N·m/rad`;
});
el('sl-viscosity').addEventListener('input', (e) => {
  state.subject.viscosityCoeff = parseFloat(e.target.value);
  el('val-viscosity').textContent = `${state.subject.viscosityCoeff.toFixed(1)} N·m·s/rad`;
});
el('sl-friction').addEventListener('input', (e) => {
  state.subject.jointFriction = parseFloat(e.target.value);
  el('val-friction').textContent = state.subject.jointFriction.toFixed(3);
});
el('sl-art-damp').addEventListener('input', (e) => {
  state.subject.articularDamping = parseFloat(e.target.value);
  el('val-art-damp').textContent = `${state.subject.articularDamping.toFixed(1)} N·m·s/rad`;
});

// Flexodeal Sliders
el('sl-pennation').addEventListener('input', (e) => { state.flex.pennationDeg = parseFloat(e.target.value); updateFlexodealUI(); });
el('sl-length').addEventListener('input', (e) => { state.flex.lengthM = parseFloat(e.target.value); updateFlexodealUI(); });
el('sl-width').addEventListener('input', (e) => { state.flex.widthM = parseFloat(e.target.value); updateFlexodealUI(); });
el('sl-thick').addEventListener('input', (e) => { state.flex.thicknessM = parseFloat(e.target.value); updateFlexodealUI(); });
el('sl-act').addEventListener('input', (e) => { state.flex.peakActivation = parseFloat(e.target.value); updateFlexodealUI(); });
el('sl-strain').addEventListener('input', (e) => { state.flex.maxStrain = parseFloat(e.target.value); updateFlexodealUI(); });
el('sl-tension').addEventListener('input', (e) => { state.flex.specificTensionKpa = parseFloat(e.target.value); updateFlexodealUI(); });
el('sl-refine').addEventListener('input', (e) => { state.flex.refinements = parseInt(e.target.value, 10); updateFlexodealUI(); });

function setStageView(view) {
  state.stageView = view;
  const isFe = view === 'fe3d';
  sceneMgr.setSceneView(view);
  document.querySelectorAll('[data-stage]').forEach((b) => b.classList.toggle('active', b.dataset.stage === view));
  el('dissect-bar').style.display = isFe ? 'none' : 'flex';
  el('fe-banner').style.display = isFe ? 'flex' : 'none';
  el('stage-badge').style.display = isFe ? 'inline-block' : 'none';
  el('btn-toggle-fe3d').textContent = isFe ? 'Return to 3D Rig' : 'Inspect 3D Voxel Block';
  if (isFe) {
    const kin = computeFlexodealKinematics(state.flex);
    sceneMgr.feMesh.rebuild(state.flex, state.pathology);
    sceneMgr.feMesh.updateAnimation(state.phase, state.lastBio?.primaryAct ?? 0.5, state.elapsedS, state.lastBio?.grfRatio ?? 1.0);
    if (!state.pathology.enabled) {
      el('fe-banner').querySelector('span').textContent = `3D Volumetric Mesh · ${kin.pcsaCm2.toFixed(1)} cm² PCSA · Click voxel to seed tear`;
    } else {
      el('fe-banner').querySelector('span').textContent = 'Click any 3D voxel to relocate tear epicenter';
    }
  }
}

document.querySelectorAll('[data-stage]').forEach((btn) => {
  btn.addEventListener('click', () => setStageView(btn.dataset.stage));
});
el('btn-back-rig').addEventListener('click', () => setStageView('rig'));
el('btn-toggle-fe3d').addEventListener('click', () => setStageView(state.stageView === 'fe3d' ? 'rig' : 'fe3d'));

// Anatomical Dissection Slider
const DISSECT_LABELS = ['Bone', 'Deep', 'Muscle', 'Fascia', 'Skin'];
function applyDissection(val) {
  state.dissectionLevel = Math.max(0, Math.min(4, Number(val)));
  sceneMgr.rig.setDissectionLevel(state.dissectionLevel);
  el('sl-dissect').value = state.dissectionLevel;
  const idx = Math.round(state.dissectionLevel);
  el('dissect-label').textContent = DISSECT_LABELS[idx] || 'Fascia';
  document.querySelectorAll('.tick-btn').forEach((b) => {
    b.classList.toggle('active', Number(b.dataset.dl) === idx);
  });
}
el('sl-dissect').addEventListener('input', (e) => applyDissection(e.target.value));
document.querySelectorAll('.tick-btn').forEach((b) => {
  b.addEventListener('click', () => applyDissection(b.dataset.dl));
});

// Guided Clinical Presets
function applyClinicalPreset(key) {
  document.querySelectorAll('.preset-btn').forEach((b) => b.classList.toggle('active', b.dataset.cpreset === key));
  if (key === 'rehab') {
    setStageView('rig');
    applyDissection(3.0);
    setFeMode(false);
    setVisualMode('anatomical');
    loadWorkoutPreset('rehab_iso');
    selectTab('telemetry');
  } else if (key === 'tear') {
    setFeMode(true);
    applyPathologyPreset('grade2');
    setStageView('fe3d');
    selectTab('flexodeal');
  } else if (key === 'tendon') {
    setStageView('rig');
    applyDissection(2.85);
    setFeMode(true);
    applyPathologyPreset('mtj');
    setVisualMode('strain');
    loadWorkoutPreset('eccentric');
    selectTab('flexodeal');
  } else if (key === 'fatigue') {
    setStageView('rig');
    applyDissection(2.4);
    setFeMode(true);
    applyPathologyPreset('fatigue');
    setVisualMode('thermal');
    loadWorkoutPreset('stress_test');
    state.subject.fatigue = 0.55;
    el('sl-fatigue').value = 55;
    el('val-fatigue').textContent = '55%';
    selectTab('telemetry');
  }
}

function setVisualMode(mode) {
  document.querySelectorAll('[data-vmode]').forEach((b) => b.classList.toggle('active', b.dataset.vmode === mode));
  sceneMgr.rig.setVisualMode(mode);
  const legend = el('heatmap-legend');
  if (mode === 'anatomical') {
    legend.style.display = 'none';
  } else {
    legend.style.display = 'block';
    const titles = {
      thermal: 'EMG ACTIVATION',
      strain: 'FE STRAIN / STRESS',
      rom: 'ROM DEFICIT / IMPINGEMENT'
    };
    el('legend-title').textContent = titles[mode] || 'HEATMAP';
    el('legend-bar').className = `legend-bar ${mode}`;
  }
}

function selectTab(tab) {
  document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  el('tab-telemetry').style.display = tab === 'telemetry' ? 'flex' : 'none';
  el('tab-flexodeal').style.display = tab === 'flexodeal' ? 'flex' : 'none';
  el('tab-video').style.display = tab === 'video' ? 'flex' : 'none';
}

document.querySelectorAll('.preset-btn').forEach((btn) => {
  btn.addEventListener('click', () => applyClinicalPreset(btn.dataset.cpreset));
});

// Pathology Mode Toggle & Controls
function applyPathologyPreset(key) {
  const p = PATHOLOGY_PRESETS[key] || PATHOLOGY_PRESETS.grade2;
  state.pathology.preset = key;
  state.pathology.type = p.type;
  state.pathology.severity = p.severity;
  state.pathology.location = p.location;
  state.pathology.microTrauma = p.microTrauma;
  el('path-preset').value = key;
  el('sl-p-sev').value = p.severity;
  el('sl-p-loc').value = p.location;
  el('sl-p-fat').value = p.microTrauma;
  updateFlexodealUI();
}

function setFeMode(isPath) {
  document.querySelectorAll('[data-femode]').forEach((b) => {
    b.classList.toggle('active', (b.dataset.femode === 'pathology') === isPath);
  });
  state.pathology.enabled = isPath;
  el('pathology-card').style.display = isPath ? 'flex' : 'none';
  el('voxel-canvas').classList.toggle('path-active', isPath);
  if (isPath && state.pathology.type === 'none') {
    applyPathologyPreset(el('path-preset').value || 'grade2');
  } else {
    updateFlexodealUI();
  }
}

document.querySelectorAll('[data-femode]').forEach((btn) => {
  btn.addEventListener('click', () => setFeMode(btn.dataset.femode === 'pathology'));
});

el('path-preset').addEventListener('change', (e) => applyPathologyPreset(e.target.value));
el('sl-p-sev').addEventListener('input', (e) => { state.pathology.severity = parseFloat(e.target.value); updateFlexodealUI(); });
el('sl-p-loc').addEventListener('input', (e) => { state.pathology.location = parseFloat(e.target.value); updateFlexodealUI(); });
el('sl-p-fat').addEventListener('input', (e) => { state.pathology.microTrauma = parseFloat(e.target.value); updateFlexodealUI(); });

el('btn-acc-reps').addEventListener('click', () => {
  if (state.pathology.type === 'none') {
    el('path-preset').value = 'fatigue';
    applyPathologyPreset('fatigue');
  }
  state.pathology.cycles += 10;
  // Cumulative cyclic strain rule: higher load & max strain accelerate micro-trauma
  const strainFactor = 0.05 + (state.flex.maxStrain * 0.14) + (state.subject.loadKg / 900);
  state.pathology.microTrauma = Math.min(1, state.pathology.microTrauma + strainFactor);
  state.pathology.severity = Math.min(1, state.pathology.severity + strainFactor * 0.65);
  el('sl-p-fat').value = state.pathology.microTrauma;
  el('sl-p-sev').value = state.pathology.severity;
  updateFlexodealUI();
});

el('btn-reset-dmg').addEventListener('click', () => {
  state.pathology.cycles = 0;
  state.pathology.severity = 0;
  state.pathology.microTrauma = 0;
  el('sl-p-sev').value = 0;
  el('sl-p-fat').value = 0;
  updateFlexodealUI();
});

// Click directly inside voxel FE mesh canvas to relocate tear epicenter
el('voxel-canvas').addEventListener('click', (e) => {
  if (!state.pathology.enabled) return;
  const rect = e.target.getBoundingClientRect();
  const u = Math.min(0.9, Math.max(0.1, (e.clientX - rect.left - 24) / Math.max(1, rect.width - 48)));
  state.pathology.location = Number(u.toFixed(2));
  el('sl-p-loc').value = state.pathology.location;
  updateFlexodealUI();
});

// Joint sliders
['shoulderR', 'shoulderAbdR', 'elbowR', 'hipR', 'kneeR', 'spine'].forEach((k) => {
  el(`j-${k}`).addEventListener('input', (e) => {
    setPlayState(false);
    const val = parseFloat(e.target.value);
    state.joints[k] = val;
    if (k === 'shoulderR') state.joints.shoulderL = val;
    if (k === 'shoulderAbdR') state.joints.shoulderAbdL = val;
    if (k === 'elbowR') state.joints.elbowL = val;
    if (k === 'hipR') state.joints.hipL = val;
    if (k === 'kneeR') state.joints.kneeL = val;
    el(`jv-${k}`).textContent = `${Math.round(val)}°`;
  });
});

// Snapshots & CSV export
el('btn-snap').addEventListener('click', () => {
  if (!state.lastBio || !state.activeExercise) return;
  state.snapshots.unshift({
    exercise: state.activeExercise.name.split(' ').slice(0, 2).join(' '),
    muscle: state.flex.muscleName,
    loadKg: state.subject.loadKg,
    forceN: state.lastBio.muscleForceN.toFixed(0),
    torqueNm: state.lastBio.jointTorqueNm.toFixed(1),
    ts: Date.now()
  });
  state.snapshots = state.snapshots.slice(0, 8);
  saveJson(SNAPSHOT_KEY, state.snapshots);
  persistActiveFolder();
  renderSnapshots();
});

el('btn-csv').addEventListener('click', () => {
  if (state.history.length === 0) return;
  downloadTextFile('kinesim_telemetry.csv', buildTelemetryCsv(state.history), 'text/csv;charset=utf-8');
});

// Multi-Rep Workout & Progressive Fatigue Simulator
function loadWorkoutPreset(presetId) {
  state.workout = createWorkoutState(presetId);
  el('wk-preset').value = presetId;
  const p = WORKOUT_PRESETS[presetId] || WORKOUT_PRESETS.rehab_iso;
  el('wk-note').textContent = p.note;
  updateWorkoutUI();
}

function updateWorkoutUI() {
  const ws = state.workout;
  el('wk-setrep').textContent = `${ws.currentSet}/${ws.sets} · ${ws.currentRep}/${ws.repsPerSet}`;
  el('wk-fat').textContent = `${Math.round(ws.cumulativeFatigue * 100)}%`;
  el('wk-tendon').textContent = `${Math.round(ws.tendonStrainIndex * 100)}%`;
  const badge = el('wk-status-badge');
  if (ws.completed) badge.textContent = 'Completed';
  else if (ws.resting) badge.textContent = `Rest ${Math.ceil(ws.restRemaining)}s`;
  else if (ws.active) badge.textContent = 'Running';
  else badge.textContent = 'Idle';
  el('btn-wk-start').textContent = ws.active ? 'Pause Protocol' : 'Start Protocol';
  drawForceDecaySparkline(el('wk-decay-canvas'), ws.peakForceDecay);
}

el('wk-preset').addEventListener('change', (e) => loadWorkoutPreset(e.target.value));
el('btn-wk-start').addEventListener('click', () => {
  if (state.workout.completed) {
    loadWorkoutPreset(state.workout.presetId);
  }
  state.workout.active = !state.workout.active;
  if (state.workout.active) {
    setPlayState(true);
    // Sync external load lightly with %1RM preset
    const loadKg = Math.round(state.subject.bodyMassKg * (state.workout.loadPct / 100) * 0.65);
    state.subject.loadKg = loadKg;
    el('sl-load').value = loadKg;
    el('val-load').textContent = `${loadKg} kg`;
  }
  updateWorkoutUI();
});
el('btn-wk-reset').addEventListener('click', () => {
  loadWorkoutPreset(state.workout.presetId === 'custom' ? 'rehab_iso' : state.workout.presetId);
  state.subject.fatigue = 0;
  el('sl-fatigue').value = 0;
  el('val-fatigue').textContent = '0%';
});

// Custom Workout & Eccentric Protocol Builder
el('btn-cb-apply').addEventListener('click', () => {
  const sets = parseInt(el('cb-sets').value, 10) || 3;
  const reps = parseInt(el('cb-reps').value, 10) || 8;
  const loadPct = parseInt(el('cb-load').value, 10) || 75;
  const tempoSec = parseFloat(el('cb-tempo').value) || 4.0;
  const restSec = parseInt(el('cb-rest').value, 10) || 8;
  state.workout = createCustomWorkoutState({
    label: `Custom (${sets}×${reps} @ ${loadPct}%)`,
    sets,
    repsPerSet: reps,
    loadPct,
    restSec,
    tempoSec
  });
  state.subject.tempoSec = tempoSec;
  el('sl-tempo').value = tempoSec;
  el('val-tempo').textContent = `${tempoSec.toFixed(1)} s`;
  el('wk-note').textContent = `Custom ${sets}×${reps} @ ${loadPct}% (${tempoSec.toFixed(1)}s tempo, ${restSec}s rest).`;
  updateWorkoutUI();
  el('btn-cb-apply').textContent = 'Applied ✓';
  setTimeout(() => { el('btn-cb-apply').textContent = 'Apply'; }, 1000);
});

// Local-only Patient Cohort Folders
function syncPatientFolderUI() {
  const sel = el('patient-select');
  if (!sel) return;
  sel.innerHTML = patientStore.folders
    .map((f) => `<option value="${f.id}" ${f.id === patientStore.activeId ? 'selected' : ''}>${f.name}</option>`)
    .join('');
  const af = getActiveFolder(patientStore);
  el('patient-meta').textContent = `Local folder · ${af.snapshots.length} snap · ${af.diagnosis}`;
}
function persistActiveFolder() {
  const af = getActiveFolder(patientStore);
  af.snapshots = state.snapshots;
  af.compare = state.compare;
  af.angleChecks = state.angleChecks;
  af.updatedAt = new Date().toISOString();
  savePatientStore(patientStore);
  syncPatientFolderUI();
}
function switchPatientFolder(id) {
  persistActiveFolder();
  patientStore.activeId = id;
  savePatientStore(patientStore);
  const af = getActiveFolder(patientStore);
  state.snapshots = Array.isArray(af.snapshots) ? [...af.snapshots] : [];
  state.compare = af.compare || { a: null, b: null, notes: '' };
  state.angleChecks = Array.isArray(af.angleChecks) ? [...af.angleChecks] : [];
  renderSnapshots();
  syncPatientFolderUI();
}
el('patient-select').addEventListener('change', (e) => switchPatientFolder(e.target.value));
el('btn-pat-new').addEventListener('click', () => {
  persistActiveFolder();
  const n = patientStore.folders.length + 1;
  const folder = createPatientFolder(
    `Patient #${n} · ${state.flex.muscleName.split(' ')[0]}`,
    state.pathology.enabled ? 'Pathology Rehab' : 'Performance Screen'
  );
  patientStore.folders.push(folder);
  patientStore.activeId = folder.id;
  state.snapshots = [];
  state.compare = { a: null, b: null, notes: '' };
  savePatientStore(patientStore);
  renderSnapshots();
  syncPatientFolderUI();
});
el('btn-pat-del').addEventListener('click', () => {
  if (patientStore.folders.length <= 1) return;
  const idx = patientStore.folders.findIndex((f) => f.id === patientStore.activeId);
  if (idx < 0) return;
  patientStore.folders.splice(idx, 1);
  patientStore.activeId = patientStore.folders[Math.max(0, idx - 1)].id;
  const af = getActiveFolder(patientStore);
  state.snapshots = Array.isArray(af.snapshots) ? [...af.snapshots] : [];
  state.compare = af.compare || { a: null, b: null, notes: '' };
  savePatientStore(patientStore);
  renderSnapshots();
  syncPatientFolderUI();
});
syncPatientFolderUI();

// Topbar LOA (Line-of-Action) & Cinematic Auto-Tour
el('btn-loa').addEventListener('click', () => {
  const active = !el('btn-loa').classList.contains('active');
  el('btn-loa').classList.toggle('active', active);
  sceneMgr.rig.setShowLineOfAction(active);
});
function stopTour() {
  el('btn-tour').classList.remove('active');
  el('tour-banner').style.display = 'none';
  sceneMgr.setTourMode(false);
}
el('btn-tour').addEventListener('click', () => {
  const active = !el('btn-tour').classList.contains('active');
  if (!active) { stopTour(); return; }
  el('btn-tour').classList.add('active');
  el('tour-banner').style.display = 'flex';
  sceneMgr.setTourMode(true, (ch) => {
    el('tour-chapter-label').textContent = ch.label;
    document.querySelectorAll('[data-stage]').forEach((b) => b.classList.toggle('active', b.dataset.stage === ch.view));
  });
});
el('btn-tour-stop').addEventListener('click', stopTour);

// Interactive 3D Anatomical Clipping Slice Plane
document.querySelectorAll('[data-slice]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const axis = btn.dataset.slice;
    state.slice.axis = axis;
    document.querySelectorAll('[data-slice]').forEach((b) => b.classList.toggle('active', b === btn));
    el('sl-slice').style.display = axis === 'off' ? 'none' : 'block';
    sceneMgr.setSlicePlane(axis, state.slice.offset);
  });
});
el('sl-slice').addEventListener('input', (e) => {
  state.slice.offset = parseFloat(e.target.value);
  sceneMgr.setSlicePlane(state.slice.axis, state.slice.offset);
});

// Bilateral Left vs Right Limb Asymmetry Controls
el('chk-asym').addEventListener('change', (e) => {
  state.asymmetry.active = e.target.checked;
});
el('asym-side').addEventListener('change', (e) => {
  state.asymmetry.injuredSide = e.target.value;
});
el('sl-asym-def').addEventListener('input', (e) => {
  const pct = parseFloat(e.target.value);
  state.asymmetry.deficitPct = pct / 100;
  el('val-asym-def').textContent = `${pct}%`;
});

// Clinical Rehab Analytics sub-tab switcher
document.querySelectorAll('[data-cchart]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.activeClinicalChart = btn.dataset.cchart;
    document.querySelectorAll('[data-cchart]').forEach((b) => b.classList.toggle('active', b === btn));
    el('cchart-hyst').style.display = btn.dataset.cchart === 'hyst' ? 'block' : 'none';
    el('cchart-joint').style.display = btn.dataset.cchart === 'joint' ? 'block' : 'none';
    el('cchart-rts').style.display = btn.dataset.cchart === 'rts' ? 'block' : 'none';
  });
});

// Clinical Side-by-Side Comparison & Report System
function buildScenarioSnapshot(label) {
  const kin = computeFlexodealKinematics(state.flex);
  const pm = computePathologyMetrics(state.flex, kin, state.pathology);
  const bio = state.lastBio || { muscleForceN: kin.peakForceN, jointTorqueNm: 0, powerW: 0 };
  return {
    label,
    exercise: state.activeExercise?.name || 'Exercise',
    muscle: state.flex.muscleName,
    loadKg: state.subject.loadKg,
    fatigue: state.subject.fatigue,
    passiveStiffness: state.subject.passiveStiffness,
    viscosityCoeff: state.subject.viscosityCoeff,
    jointFriction: state.subject.jointFriction,
    articularDamping: state.subject.articularDamping,
    forceN: Number(bio.muscleForceN.toFixed(1)),
    torqueNm: Number(bio.jointTorqueNm.toFixed(1)),
    viscoelasticTorqueNm: Number((bio.viscoelasticTorqueNm || 0).toFixed(1)),
    synovialDragTorqueNm: Number((bio.synovialDragTorqueNm || 0).toFixed(1)),
    powerW: Number(bio.powerW.toFixed(1)),
    peakStressKpa: Number(pm.peakTearStressKpa.toFixed(1)),
    kt: Number(pm.stressFactorKt.toFixed(2)),
    damagedPct: Number(pm.damagedPct.toFixed(1)),
    voidPct: Number(pm.voidPct.toFixed(1)),
    retentionPct: Number((pm.forceRetention * 100).toFixed(1)),
    gradeLabel: pm.gradeLabel,
    recoveryWeeks: pm.recoveryWeeks,
    mdfHz: state.lastSpectrum?.mdfHz ?? 112,
    flex: { ...state.flex },
    pathology: { ...state.pathology },
    capturedAt: new Date().toISOString()
  };
}

function captureScenario(slot) {
  state.compare[slot] = buildScenarioSnapshot(slot === 'a' ? 'Baseline A' : 'Scenario B');
  saveJson(COMPARE_KEY, state.compare);
  renderCompareModal();
}

function renderCompareModal() {
  const { a, b, notes } = state.compare;
  el('clinician-notes').value = notes || '';

  const fillMeta = (id, s) => {
    el(id).innerHTML = s
      ? `<strong>${s.exercise}</strong> · ${s.muscle}<br/>Load ${s.loadKg} kg · Fatigue ${Math.round(s.fatigue * 100)}% · ${s.gradeLabel}`
      : 'Not captured yet — click Capture above.';
  };
  fillMeta('cmp-meta-a', a);
  fillMeta('cmp-meta-b', b);

  if (a) {
    const kinA = computeFlexodealKinematics(a.flex);
    drawVoxelSchematic(el('cmp-vox-a'), a.flex, kinA, 0.45, 0.72, a.pathology);
  }
  if (b) {
    const kinB = computeFlexodealKinematics(b.flex);
    drawVoxelSchematic(el('cmp-vox-b'), b.flex, kinB, 0.45, 0.72, b.pathology);
  }

  mountCompareChart(el('compare-chart-root'), a, b);

  const tbl = el('compare-table-wrap');
  if (!a || !b) {
    tbl.innerHTML = '<div class="empty-msg">Capture both Scenario A and Scenario B to inspect exact clinical deltas.</div>';
  } else {
    const dRow = (label, va, vb, unit, invertGood = false) => {
      const d = vb - va;
      const color = Math.abs(d) < 0.05 ? '#94a3b8' : ((invertGood ? d < 0 : d > 0) ? '#6ee7b7' : '#fda4af');
      return `<tr><td>${label}</td><td>${va.toFixed(1)} ${unit}</td><td>${vb.toFixed(1)} ${unit}</td><td style="color:${color};font-weight:700;">${d >= 0 ? '+' : ''}${d.toFixed(1)} ${unit}</td></tr>`;
    };
    tbl.innerHTML = `<table class="cmp-table">
      <thead><tr><th>Biomechanical Metric</th><th>Scenario A</th><th>Scenario B</th><th>Δ (B − A)</th></tr></thead>
      <tbody>
        ${dRow('Muscle Force', a.forceN, b.forceN, 'N')}
        ${dRow('Joint Torque', a.torqueNm, b.torqueNm, 'N·m')}
        ${dRow('Viscoelastic τ', a.viscoelasticTorqueNm ?? 0, b.viscoelasticTorqueNm ?? 0, 'N·m', true)}
        ${dRow('Synovial Drag τ', a.synovialDragTorqueNm ?? 0, b.synovialDragTorqueNm ?? 0, 'N·m', true)}
        ${dRow('Mechanical Power', a.powerW, b.powerW, 'W')}
        ${dRow('Peak Tear Stress', a.peakStressKpa, b.peakStressKpa, 'kPa', true)}
        ${dRow('Crack-Tip Kt', a.kt, b.kt, '×', true)}
        ${dRow('Damaged Area', a.damagedPct, b.damagedPct, '%', true)}
        ${dRow('Force Retention', a.retentionPct, b.retentionPct, '%')}
        ${dRow('sEMG MDF', a.mdfHz, b.mdfHz, 'Hz')}
        ${dRow('Heal Estimate', a.recoveryWeeks, b.recoveryWeeks, 'wks', true)}
      </tbody>
    </table>`;
  }
  el('compare-summary').textContent = buildClinicalSummary(a, b);
}

function openCompareModal() {
  renderCompareModal();
  el('compare-modal').style.display = 'flex';
}

el('btn-open-compare').addEventListener('click', openCompareModal);
el('btn-open-compare-fe').addEventListener('click', openCompareModal);
el('btn-close-compare').addEventListener('click', () => { el('compare-modal').style.display = 'none'; });
el('btn-cap-a').addEventListener('click', () => { captureScenario('a'); el('btn-cap-a').textContent = 'Captured A ✓'; setTimeout(() => el('btn-cap-a').textContent = 'Capture A', 1000); });
el('btn-cap-b').addEventListener('click', () => { captureScenario('b'); el('btn-cap-b').textContent = 'Captured B ✓'; setTimeout(() => el('btn-cap-b').textContent = 'Capture B', 1000); });
el('btn-modal-cap-a').addEventListener('click', () => captureScenario('a'));
el('btn-modal-cap-b').addEventListener('click', () => captureScenario('b'));
el('btn-modal-swap').addEventListener('click', () => {
  const tmp = state.compare.a;
  state.compare.a = state.compare.b;
  state.compare.b = tmp;
  saveJson(COMPARE_KEY, state.compare);
  renderCompareModal();
});
el('clinician-notes').addEventListener('input', (e) => {
  state.compare.notes = e.target.value;
  saveJson(COMPARE_KEY, state.compare);
});

const doExportJson = () => exportSessionJson({
  subject: state.subject,
  flex: state.flex,
  pathology: state.pathology,
  snapshots: state.snapshots,
  compare: state.compare,
  checkpoints: state.checkpoints,
  angleChecks: state.angleChecks
});
el('btn-exp-json').addEventListener('click', doExportJson);
el('btn-report-json').addEventListener('click', doExportJson);

el('btn-imp-json').addEventListener('click', () => el('json-file-input').click());
el('json-file-input').addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(String(reader.result));
      if (Array.isArray(data.snapshots)) {
        state.snapshots = data.snapshots;
        saveJson(SNAPSHOT_KEY, state.snapshots);
        renderSnapshots();
      }
      if (data.compare) {
        state.compare = data.compare;
        saveJson(COMPARE_KEY, state.compare);
      }
      if (data.pathology) {
        state.pathology = { ...state.pathology, ...data.pathology };
        setFeMode(Boolean(state.pathology.enabled));
      }
      if (data.subject) {
        state.subject = { ...state.subject, ...data.subject };
        if (el('sl-stiffness')) {
          el('sl-stiffness').value = state.subject.passiveStiffness;
          el('val-stiffness').textContent = `${state.subject.passiveStiffness.toFixed(0)} N·m/rad`;
        }
        if (el('sl-viscosity')) {
          el('sl-viscosity').value = state.subject.viscosityCoeff;
          el('val-viscosity').textContent = `${state.subject.viscosityCoeff.toFixed(1)} N·m·s/rad`;
        }
        if (el('sl-friction')) {
          el('sl-friction').value = state.subject.jointFriction;
          el('val-friction').textContent = Number(state.subject.jointFriction).toFixed(3);
        }
        if (el('sl-art-damp')) {
          el('sl-art-damp').value = state.subject.articularDamping;
          el('val-art-damp').textContent = `${Number(state.subject.articularDamping).toFixed(1)} N·m·s/rad`;
        }
      }
      if (data.flex) {
        state.flex = { ...state.flex, ...data.flex };
        updateFlexodealUI();
      }
      if (Array.isArray(data.angleChecks)) {
        state.angleChecks = data.angleChecks;
        renderAngleChecks();
      }
      openCompareModal();
    } catch {
      el('btn-imp-json').textContent = 'Invalid JSON';
      setTimeout(() => el('btn-imp-json').textContent = 'Import JSON', 1400);
    }
  };
  reader.readAsText(file);
  e.target.value = '';
});

el('btn-report-html').addEventListener('click', () => {
  const html = buildClinicalReportHtml({
    scenarioA: state.compare.a,
    scenarioB: state.compare.b,
    snapshots: state.snapshots,
    checkpoints: state.checkpoints,
    angleChecks: state.angleChecks,
    notes: state.compare.notes
  });
  downloadTextFile(`kinesim_clinical_report_${new Date().toISOString().slice(0, 10)}.html`, html, 'text/html;charset=utf-8');
});

el('btn-report-print').addEventListener('click', () => {
  window.print();
});

// Flexodeal Exports
el('exp-zip').addEventListener('click', async () => {
  const btn = el('exp-zip');
  const prev = btn.textContent;
  btn.textContent = 'Generating ZIP…';
  try {
    await downloadFlexodealZip(state.flex, state.pathology);
    btn.textContent = 'Downloaded ZIP ✓';
  } catch {
    const kin = computeFlexodealKinematics(state.flex);
    const pm = computePathologyMetrics(state.flex, kin, state.pathology);
    downloadTextFile('parameters.prm', buildParameterFile(state.flex, kin, state.pathology, pm));
    btn.textContent = 'Exported .prm (fallback)';
  }
  setTimeout(() => (btn.textContent = prev), 1400);
});
el('exp-prm').addEventListener('click', () => {
  const kin = computeFlexodealKinematics(state.flex);
  const pm = computePathologyMetrics(state.flex, kin, state.pathology);
  downloadTextFile('parameters.prm', buildParameterFile(state.flex, kin, state.pathology, pm));
});
el('exp-dmg').addEventListener('click', () => {
  const kin = computeFlexodealKinematics(state.flex);
  downloadTextFile('damage_field.dat', buildDamageFieldFile(state.flex, kin, state.pathology));
});
el('exp-act').addEventListener('click', () => downloadTextFile('activation.dat', buildActivationFile(state.flex)));
el('exp-str').addEventListener('click', () => downloadTextFile('bdy_strain.dat', buildStrainFile(state.flex)));
el('exp-mrk').addEventListener('click', () => downloadTextFile('markers.dat', buildMarkersFile(state.flex)));
el('btn-copy-cli').addEventListener('click', () => {
  navigator.clipboard?.writeText('./build/flexodeal parameters.prm');
  el('btn-copy-cli').textContent = 'Copied CLI ✓';
  setTimeout(() => (el('btn-copy-cli').textContent = 'Copy CLI Command'), 1200);
});

// Reference Video + Live Webcam + AI-Free Digital Goniometer
const vidBox = el('video-box');
let currentVideoEl = null;
let webcamStream = null;
let lastGonioData = null;

const goniometer = new VideoGoniometer(el('gonio-canvas'), (res) => {
  lastGonioData = res;
  el('gn-vid').textContent = `${res.measuredDeg}°`;
  el('gn-rig').textContent = `${res.rigDeg}°`;
  const diffEl = el('gn-diff');
  diffEl.textContent = `${res.diff >= 0 ? '+' : ''}${res.diff}°`;
  diffEl.style.color = res.statusColor;
});

function stopWebcam() {
  if (webcamStream) {
    webcamStream.getTracks().forEach((t) => t.stop());
    webcamStream = null;
  }
  el('btn-webcam').textContent = 'Start Webcam';
  el('btn-webcam').classList.remove('danger');
}

el('btn-webcam').addEventListener('click', async () => {
  if (webcamStream) {
    stopWebcam();
    vidBox.innerHTML = 'Load a video, URL, or start live webcam';
    currentVideoEl = null;
    return;
  }
  try {
    webcamStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
    vidBox.innerHTML = '';
    const v = document.createElement('video');
    v.srcObject = webcamStream;
    v.autoplay = true;
    v.playsInline = true;
    v.muted = true;
    v.classList.toggle('mirrored', el('vid-mirror').checked);
    vidBox.appendChild(v);
    currentVideoEl = v;
    el('btn-webcam').textContent = 'Stop Webcam';
    el('btn-webcam').classList.add('danger');
  } catch {
    vidBox.textContent = 'Camera unavailable — load a local MP4/WebM or URL below.';
  }
});

el('gonio-enable').addEventListener('change', (e) => {
  const on = e.target.checked;
  goniometer.setEnabled(on);
  el('gonio-readout').style.display = on ? 'grid' : 'none';
  el('btn-save-angle').style.display = on ? 'block' : 'none';
});
el('gonio-joint').addEventListener('change', (e) => {
  goniometer.setJoint(e.target.value);
});

function renderAngleChecks() {
  const box = el('angle-log-list');
  if (!box) return;
  box.innerHTML = state.angleChecks.map((a) => `
    <div class="cp-item">
      <span>${a.joint} (${a.phasePct}%)</span>
      <span style="color:${Math.abs(a.diff) <= 6 ? '#6ee7b7' : (Math.abs(a.diff) <= 14 ? '#fde68a' : '#fda4af')}">Vid ${a.measuredDeg}° / Rig ${a.rigDeg}° (Δ${a.diff >= 0 ? '+' : ''}${a.diff}°)</span>
    </div>
  `).join('');
}

el('btn-save-angle').addEventListener('click', () => {
  if (!lastGonioData) return;
  const sel = el('gonio-joint');
  state.angleChecks.unshift({
    joint: sel.options[sel.selectedIndex].textContent,
    measuredDeg: lastGonioData.measuredDeg,
    rigDeg: lastGonioData.rigDeg,
    diff: lastGonioData.diff,
    phasePct: Math.round(state.phase * 100)
  });
  state.angleChecks = state.angleChecks.slice(0, 6);
  renderAngleChecks();
});

function setVideoUrl(url) {
  stopWebcam();
  vidBox.innerHTML = '';
  const ytMatch = url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([a-zA-Z0-9_-]{11})/);
  if (ytMatch) {
    const iframe = document.createElement('iframe');
    iframe.src = `https://www.youtube.com/embed/${ytMatch[1]}?loop=1&playlist=${ytMatch[1]}`;
    iframe.allow = 'autoplay; encrypted-media';
    iframe.allowFullscreen = true;
    vidBox.appendChild(iframe);
    currentVideoEl = null;
  } else {
    const v = document.createElement('video');
    v.src = url;
    v.controls = true;
    v.loop = true;
    v.muted = true;
    v.playsInline = true;
    v.playbackRate = parseFloat(el('vid-speed').value);
    if (el('vid-mirror').checked) v.classList.add('mirrored');
    v.play().catch(() => {});
    vidBox.appendChild(v);
    currentVideoEl = v;
  }
}

el('vid-file').addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (file) setVideoUrl(URL.createObjectURL(file));
});
el('btn-load-url').addEventListener('click', () => {
  const url = el('vid-url').value.trim();
  if (url) setVideoUrl(url);
});
el('vid-speed').addEventListener('change', (e) => {
  const sp = parseFloat(e.target.value);
  if (currentVideoEl) currentVideoEl.playbackRate = sp;
});
el('vid-mirror').addEventListener('change', (e) => {
  if (currentVideoEl) currentVideoEl.classList.toggle('mirrored', e.target.checked);
});
el('btn-add-mark').addEventListener('click', () => {
  const labels = ['Bottom', 'Mid-Con', 'Peak', 'Sticking Pt', 'Lockout'];
  const label = labels[state.checkpoints.length % labels.length];
  state.checkpoints.push({
    label,
    phase: state.phase,
    phaseType: state.lastBio?.contractionPhase || 'ISO'
  });
  renderCheckpoints();
});

// Search
el('ex-search').addEventListener('input', (e) => renderExerciseList(e.target.value));

// Initialize
(async () => {
  renderSnapshots();
  renderCheckpoints();
  renderAngleChecks();
  loadWorkoutPreset('rehab_iso');
  const loaded = await loadExercises();
  state.exercises = loaded.items;
  el('db-source').textContent = loaded.source;
  activateExercise(state.exercises[0]);

  if (window.innerWidth < 980) {
    el('panel-left').classList.add('collapsed');
    el('panel-right').classList.add('collapsed');
    sceneMgr.resize();
  }
})();

// Main Render & Physics Loop
let lastTime = performance.now();
let frames = 0;
let fpsTimer = 0;
let sampleTimer = 0;
let spectrumTimer = 0.2;

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;

  frames++;
  fpsTimer += dt;
  if (fpsTimer >= 0.5) {
    el('fps-counter').textContent = `${Math.round(frames / fpsTimer)} FPS`;
    frames = 0;
    fpsTimer = 0;
  }

  if (state.workout.active && state.workout.resting) {
    tickWorkoutRest(state.workout, dt * state.speed);
    state.subject.fatigue = state.workout.cumulativeFatigue;
    el('sl-fatigue').value = Math.round(state.subject.fatigue * 100);
    el('val-fatigue').textContent = `${Math.round(state.subject.fatigue * 100)}%`;
    updateWorkoutUI();
  } else if (state.autoAnimate && state.activeExercise) {
    const prevPhase = state.phase;
    state.phase = (state.phase + (dt * state.speed) / Math.max(state.subject.tempoSec, 0.8)) % 1;
    state.elapsedS += dt * state.speed;
    if (state.phase < prevPhase) {
      state.repCount += 1;
      el('rep-badge').textContent = `REP ${state.repCount}`;
      if (state.workout.active) {
        onWorkoutRepCompleted(state.workout, state.lastBio?.muscleForceN ?? 0, state.flex.maxStrain);
        state.subject.fatigue = state.workout.cumulativeFatigue;
        el('sl-fatigue').value = Math.round(state.subject.fatigue * 100);
        el('val-fatigue').textContent = `${Math.round(state.subject.fatigue * 100)}%`;
        if (el('wk-couple-dmg').checked && state.workout.tendonStrainIndex > 0.25) {
          state.pathology.cycles += 1;
          state.pathology.microTrauma = Math.min(1, state.pathology.microTrauma + 0.03);
          el('sl-p-fat').value = state.pathology.microTrauma;
          updateFlexodealUI();
        }
        updateWorkoutUI();
      }
    }
    const animAngles = state.activeExercise.evaluate(state.phase);
    state.joints = { ...state.joints, ...animAngles };
    syncJointSliders();
    el('phase-scrubber').value = state.phase;
  }
  el('phase-pct').textContent = `${Math.round(state.phase * 100)}%`;

  // Compute real-time Hill-type biomechanics & Flexodeal kinematics
  const kin = computeFlexodealKinematics(state.flex);
  const pathMetrics = computePathologyMetrics(state.flex, kin, state.pathology);
  const bio = evaluateBiomechanics({
    exercise: state.activeExercise,
    flex: state.flex,
    kin,
    phase: state.phase,
    loadKg: state.subject.loadKg,
    bodyMassKg: state.subject.bodyMassKg,
    tempoSec: state.subject.tempoSec,
    fatigue: state.subject.fatigue,
    passiveStiffness: state.subject.passiveStiffness,
    viscosityCoeff: state.subject.viscosityCoeff,
    jointFriction: state.subject.jointFriction,
    articularDamping: state.subject.articularDamping
  });
  // Scale live force capacity by pathology retention when Pathology Sim is active
  if (state.pathology.enabled) {
    bio.muscleForceN *= pathMetrics.forceRetention;
  }
  state.lastBio = bio;

  // Compute real-time clinical ROM deficit & bilateral limb asymmetry
  const rom = evaluateRomDeficit(state.joints, state.romRestriction);
  state.lastRom = rom;
  const asym = evaluateBilateralAsymmetry({
    bio,
    romRestrictionPct: state.romRestriction,
    asymmetry: state.asymmetry
  });
  state.lastAsym = asym;

  // Apply multi-muscle heatmap + asymmetry vectors + 3D pathology trauma alert + ROM impingement halos + joints
  sceneMgr.rig.setDynamicFatigue(state.subject.fatigue, state.elapsedS);
  sceneMgr.rig.setAsymmetry(asym);
  sceneMgr.rig.setRomOverlay(rom, state.showRomHalos);
  sceneMgr.rig.setPathologyOverlay(
    state.pathology.enabled && state.pathology.type !== 'none',
    Math.max(state.pathology.severity, state.pathology.microTrauma * 0.7),
    state.elapsedS * 0.7
  );
  sceneMgr.rig.applyActivationMap(bio.activationMap, state.flex.muscleName);
  sceneMgr.rig.applyJoints(state.joints, bio.grfRatio, dt);
  renderRomBars(rom);

  // Sync interactive 3D volumetric FE tear mesh when visible or mid-transition
  if (state.stageView === 'fe3d' || sceneMgr.stageTransition?.active) {
    sceneMgr.feMesh.rebuild(state.flex, state.pathology);
    sceneMgr.feMesh.updateAnimation(state.phase, bio.primaryAct, state.elapsedS, bio.grfRatio);
  }
  sceneMgr.render(dt, bio.grfRatio, bio.primaryAct);

  // Sync AI-free goniometer overlay against live 3D rig joint angle
  if (goniometer.enabled) {
    goniometer.render(state.joints[goniometer.jointKey] || 0);
  }

  // Update HUD & Telemetry Readouts
  const pBadge = el('phase-badge');
  pBadge.textContent = bio.contractionPhase;
  pBadge.className = 'phase-pill ' + (bio.contractionPhase === 'CONCENTRIC' ? 'con' : (bio.contractionPhase === 'ECCENTRIC' ? 'ecc' : 'iso'));
  el('hud-torque').textContent = `${bio.jointTorqueNm.toFixed(1)} N·m`;
  el('tel-force').textContent = `${bio.muscleForceN.toFixed(0)} N`;
  el('tel-torque').textContent = `${bio.jointTorqueNm.toFixed(1)} N·m`;
  el('tel-power').textContent = `${bio.powerW.toFixed(0)} W`;
  el('tel-grf').textContent = `${bio.grfRatio.toFixed(2)}×`;
  el('tel-alpha').textContent = `${bio.dynamicAlphaDeg.toFixed(1)}°`;
  el('tel-kcal').textContent = `${bio.metabolicRateKcalMin.toFixed(1)} kcal/m`;
  const elEl = el('val-elastic-nm');
  if (elEl) {
    elEl.textContent = `${bio.passiveElasticTorqueNm.toFixed(1)} N·m`;
    const visEl = el('val-viscous-nm');
    visEl.textContent = `${bio.viscousRestraintTorqueNm.toFixed(1)} N·m`;
    visEl.parentElement?.classList.toggle('active', bio.viscousRestraintTorqueNm > 0.2);
    el('val-ve-total').textContent = `${bio.viscoelasticTorqueNm.toFixed(1)} N·m`;
  }
  const frEl = el('val-fric-nm');
  if (frEl) {
    frEl.textContent = `${bio.jointFrictionTorqueNm.toFixed(2)} N·m`;
    const artEl = el('val-art-nm');
    artEl.textContent = `${bio.articularDampingTorqueNm.toFixed(2)} N·m`;
    artEl.parentElement?.classList.toggle('active', bio.articularDampingTorqueNm > 0.35);
    el('val-syn-total').textContent = `${bio.synovialDragTorqueNm.toFixed(2)} N·m`;
  }

  // Update Peak Strain-Rate Tendon Avulsion Alarm inside Flexodeal Pathology card
  if (state.pathology.enabled) {
    const sr = computeStrainRateRisk({
      flex: state.flex,
      pathology: state.pathology,
      phase: state.phase,
      tempoSec: state.subject.tempoSec,
      speed: state.speed,
      contractionPhase: bio.contractionPhase,
      loadKg: state.subject.loadKg
    });
    const alarmBox = el('strain-alarm-box');
    const alarmBadge = el('strain-alarm-badge');
    if (alarmBox && alarmBadge) {
      const cls = sr.status.toLowerCase();
      const breached = sr.liveRatePctS >= sr.thresholdPctS || sr.theoreticalPeakPctS >= sr.thresholdPctS || sr.alarmActive;
      alarmBox.className = `strain-alarm-box ${cls}${breached ? ' yield-breach' : ''}`;
      alarmBadge.className = `alarm-pill ${cls}`;
      alarmBadge.textContent = breached ? 'AVULSION ALARM' : sr.status;
      el('sr-live').textContent = `${sr.liveRatePctS.toFixed(1)}%/s`;
      el('sr-peak').textContent = `${sr.theoreticalPeakPctS.toFixed(1)}%/s`;
      el('sr-limit').textContent = `${sr.thresholdPctS.toFixed(1)}%/s`;
      const fillPct = Math.min(100, (sr.theoreticalPeakPctS / Math.max(1, sr.thresholdPctS * 1.35)) * 100);
      el('sr-fill').style.width = `${fillPct.toFixed(0)}%`;
      el('sr-thresh-mark').style.left = `${Math.min(92, (1 / 1.35) * 100).toFixed(0)}%`;
      el('sr-note').textContent = sr.note;
    }
  }

  // Sample oscilloscope buffer at ~30 Hz
  sampleTimer += dt;
  if (sampleTimer >= 0.033) {
    sampleTimer = 0;
    const secondary = state.activeExercise?.secondaryMuscles?.[0];
    const synAct = secondary ? (bio.activationMap[secondary] ?? 0.25 * bio.primaryAct) : 0.35 * bio.primaryAct;
    const maxTorqueRef = Math.max(40, (state.subject.loadKg + state.subject.bodyMassKg * 0.45) * 9.81 * 0.42);
    state.history.push({
      t: state.elapsedS,
      phase: bio.contractionPhase,
      primaryAct: bio.primaryAct,
      synergistAct: synAct,
      torqueNorm: Math.min(1, bio.jointTorqueNm / maxTorqueRef),
      forceN: bio.muscleForceN,
      torqueNm: bio.jointTorqueNm,
      powerW: bio.powerW,
      strain: state.flex.maxStrain * bio.s
    });
    if (state.history.length > 120) state.history.shift();
    renderEmgBars(bio.activationMap);
  }

  // Render active diagnostic canvases
  drawEmgOscilloscope(el('emg-canvas'), state.history, state.flex.muscleName);
  drawHillCurves(el('hill-canvas'), bio);
  drawVoxelSchematic(el('voxel-canvas'), state.flex, kin, state.phase, bio.primaryAct, state.pathology);

  // Update Recharts spectral EMG PSD (~10 Hz for smooth 60 FPS WebGL)
  spectrumTimer += dt;
  if (spectrumTimer >= 0.1) {
    spectrumTimer = 0;
    const spectrum = computeEmgSpectrum({
      primaryAct: bio.primaryAct,
      loadKg: state.subject.loadKg,
      fatigue: state.subject.fatigue,
      pathologyActive: state.pathology.enabled && state.pathology.type !== 'none',
      pathologySeverity: state.pathology.severity,
      contractionPhase: bio.contractionPhase,
      elapsedS: state.elapsedS
    });
    state.lastSpectrum = spectrum;
    mountEmgSpectrum(el('emg-spectrum-root'), spectrum);

    // Update Bilateral Symmetry badge & 4 Recharts Clinical Rehab Analytics charts
    const lsiBadge = el('asym-lsi-badge');
    if (lsiBadge) {
      lsiBadge.textContent = `${asym.lsiPct}% LSI`;
      lsiBadge.className = `risk-pill ${asym.statusClass}`;
      el('asym-note').textContent = asym.note;
    }
    mountSymmetryChart(el('symmetry-chart-root'), asym);
    if (state.activeClinicalChart === 'hyst') {
      mountHysteresisChart(el('hysteresis-chart-root'), computeHysteresisLoop({
        exercise: state.activeExercise,
        flex: state.flex,
        loadKg: state.subject.loadKg,
        bodyMassKg: state.subject.bodyMassKg,
        tempoSec: state.subject.tempoSec,
        passiveStiffness: state.subject.passiveStiffness,
        viscosityCoeff: state.subject.viscosityCoeff,
        jointFriction: state.subject.jointFriction,
        articularDamping: state.subject.articularDamping
      }));
    } else if (state.activeClinicalChart === 'joint') {
      mountJointForcesChart(el('joint-forces-chart-root'), computeJointContactForces({
        bio,
        flex: state.flex,
        exercise: state.activeExercise,
        bodyMassKg: state.subject.bodyMassKg
      }));
    } else if (state.activeClinicalChart === 'rts') {
      mountRtsChart(el('rts-chart-root'), buildRtsProgression({
        pathMetrics,
        asymmetry: asym,
        passiveStiffness: state.subject.passiveStiffness
      }));
    }
  }
}
requestAnimationFrame(animate);
