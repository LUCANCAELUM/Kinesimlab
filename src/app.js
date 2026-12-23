import { loadExercises } from './data/exercises.js';
import {
  computeFlexodealKinematics,
  computePathologyMetrics,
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

const SNAPSHOT_KEY = 'kinesim_snapshots_v3';

function loadSnapshots() {
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveSnapshots(list) {
  try {
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota issues
  }
}

const state = {
  exercises: [],
  activeExercise: null,
  activeCategory: 'All',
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
    fatigue: 0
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
  lastBio: null,
  history: [],
  snapshots: loadSnapshots(),
  checkpoints: []
};

const el = (id) => document.getElementById(id);

const sceneMgr = new SceneManager(
  el('canvas-wrap'),
  (muscleName) => selectMuscle(muscleName),
  (muscleName, x, y) => updateHoverTooltip(muscleName, x, y)
);

// Populate muscle selector dropdown
const muscleSelect = el('flex-muscle-select');
sceneMgr.rig.getMuscleNames().forEach((name) => {
  const opt = document.createElement('option');
  opt.value = name;
  opt.textContent = name;
  muscleSelect.appendChild(opt);
});
muscleSelect.addEventListener('change', (e) => selectMuscle(e.target.value));

function updateHoverTooltip(muscleName, x, y) {
  const tip = el('hover-tooltip');
  if (!muscleName || !state.lastBio) {
    tip.style.display = 'none';
    return;
  }
  const act = state.lastBio.activationMap[muscleName] ?? 0;
  const estForce = (state.lastBio.muscleForceN * Math.max(0.12, act)).toFixed(0);
  const estStrain = (state.flex.maxStrain * act * 100).toFixed(1);
  tip.innerHTML = `<strong style="color:#38bdf8">${muscleName}</strong><br/>EMG: ${(act * 100).toFixed(0)}% · F≈${estForce} N · ε≈${estStrain}%`;
  tip.style.left = `${Math.min(x + 14, el('canvas-wrap').clientWidth - 190)}px`;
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
      saveSnapshots(state.snapshots);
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
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-vmode]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const mode = btn.dataset.vmode;
    sceneMgr.rig.setVisualMode(mode);

    const legend = el('heatmap-legend');
    if (mode === 'anatomical') {
      legend.style.display = 'none';
    } else {
      legend.style.display = 'block';
      el('legend-title').textContent = mode === 'thermal' ? 'EMG ACTIVATION' : 'FE STRAIN / STRESS';
      el('legend-bar').className = `legend-bar ${mode}`;
    }
  });
});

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

// Flexodeal Sliders
el('sl-pennation').addEventListener('input', (e) => { state.flex.pennationDeg = parseFloat(e.target.value); updateFlexodealUI(); });
el('sl-length').addEventListener('input', (e) => { state.flex.lengthM = parseFloat(e.target.value); updateFlexodealUI(); });
el('sl-width').addEventListener('input', (e) => { state.flex.widthM = parseFloat(e.target.value); updateFlexodealUI(); });
el('sl-thick').addEventListener('input', (e) => { state.flex.thicknessM = parseFloat(e.target.value); updateFlexodealUI(); });
el('sl-act').addEventListener('input', (e) => { state.flex.peakActivation = parseFloat(e.target.value); updateFlexodealUI(); });
el('sl-strain').addEventListener('input', (e) => { state.flex.maxStrain = parseFloat(e.target.value); updateFlexodealUI(); });
el('sl-tension').addEventListener('input', (e) => { state.flex.specificTensionKpa = parseFloat(e.target.value); updateFlexodealUI(); });
el('sl-refine').addEventListener('input', (e) => { state.flex.refinements = parseInt(e.target.value, 10); updateFlexodealUI(); });

// Pathology Mode Toggle & Controls
function applyPathologyPreset(key) {
  const p = PATHOLOGY_PRESETS[key] || PATHOLOGY_PRESETS.grade2;
  state.pathology.preset = key;
  state.pathology.type = p.type;
  state.pathology.severity = p.severity;
  state.pathology.location = p.location;
  state.pathology.microTrauma = p.microTrauma;
  el('sl-p-sev').value = p.severity;
  el('sl-p-loc').value = p.location;
  el('sl-p-fat').value = p.microTrauma;
  updateFlexodealUI();
}

document.querySelectorAll('[data-femode]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-femode]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const isPath = btn.dataset.femode === 'pathology';
    state.pathology.enabled = isPath;
    el('pathology-card').style.display = isPath ? 'flex' : 'none';
    el('voxel-canvas').classList.toggle('path-active', isPath);
    if (isPath && state.pathology.type === 'none') {
      applyPathologyPreset(el('path-preset').value || 'grade2');
    } else {
      updateFlexodealUI();
    }
  });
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
  saveSnapshots(state.snapshots);
  renderSnapshots();
});

el('btn-csv').addEventListener('click', () => {
  if (state.history.length === 0) return;
  downloadTextFile('kinesim_telemetry.csv', buildTelemetryCsv(state.history), 'text/csv;charset=utf-8');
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

// Reference Video controls
const vidBox = el('video-box');
let currentVideoEl = null;

function setVideoUrl(url) {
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

  if (state.autoAnimate && state.activeExercise) {
    const prevPhase = state.phase;
    state.phase = (state.phase + (dt * state.speed) / Math.max(state.subject.tempoSec, 0.8)) % 1;
    state.elapsedS += dt * state.speed;
    if (state.phase < prevPhase) {
      state.repCount += 1;
      el('rep-badge').textContent = `REP ${state.repCount}`;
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
    fatigue: state.subject.fatigue
  });
  // Scale live force capacity by pathology retention when Pathology Sim is active
  if (state.pathology.enabled) {
    bio.muscleForceN *= pathMetrics.forceRetention;
  }
  state.lastBio = bio;

  // Apply multi-muscle heatmap + 3D pathology trauma alert overlay + joints + GRF vectors
  sceneMgr.rig.setPathologyOverlay(
    state.pathology.enabled && state.pathology.type !== 'none',
    Math.max(state.pathology.severity, state.pathology.microTrauma * 0.7),
    state.elapsedS * 0.7
  );
  sceneMgr.rig.applyActivationMap(bio.activationMap, state.flex.muscleName);
  sceneMgr.rig.applyJoints(state.joints, bio.grfRatio);
  sceneMgr.render(dt);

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
    mountEmgSpectrum(el('emg-spectrum-root'), spectrum);
  }
}
requestAnimationFrame(animate);
