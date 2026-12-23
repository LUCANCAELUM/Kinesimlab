import { downloadTextFile } from './flexodeal.js';

/**
 * Generates deterministic clinical guidance comparing Scenario A (Baseline) vs Scenario B (Comparison).
 */
export function buildClinicalSummary(a, b) {
  if (!a || !b) return 'Capture both Scenario A and Scenario B to evaluate load tolerance and tissue risk deltas.';
  const forceDiff = b.forceN - a.forceN;
  const stressDiff = b.peakStressKpa - a.peakStressKpa;
  const mdfDiff = b.mdfHz - a.mdfHz;
  const notes = [];

  if (b.voidPct > a.voidPct + 4) {
    notes.push(`Marked structural discontinuity (+${(b.voidPct - a.voidPct).toFixed(1)}% void area): restrict eccentric overload and prioritize isometric pain-free loading.`);
  } else if (b.damagedPct > a.damagedPct + 8) {
    notes.push(`Elevated focal micro-trauma (+${(b.damagedPct - a.damagedPct).toFixed(1)}% damaged voxels): monitor post-session soreness and cap volume at 2×8 sub-maximal sets.`);
  }

  if (forceDiff < -a.forceN * 0.15) {
    notes.push(`Significant contractile deficit (${Math.round(forceDiff)} N, ${Math.round((forceDiff / Math.max(1, a.forceN)) * 100)}%): target graded progressive resistance before return-to-sport.`);
  } else if (forceDiff > a.forceN * 0.12) {
    notes.push(`Improved force capacity (+${Math.round(forceDiff)} N): tissue demonstrates positive load tolerance progression.`);
  }

  if (mdfDiff <= -12) {
    notes.push(`Substantial sEMG spectral compression (ΔMDF ${mdfDiff} Hz) indicates accelerated motor-unit fatigue or impaired conduction.`);
  }

  if (stressDiff > 40) {
    notes.push(`Peak crack-tip/tissue stress increased by +${Math.round(stressDiff)} kPa (Kt ${b.kt.toFixed(2)}×); reduce external load or moment arm.`);
  }

  if (notes.length === 0) {
    notes.push('Metrics remain closely matched within normal clinical variance (±10%). Continue scheduled progression.');
  }
  return notes.join(' ');
}

/**
 * Exports full clinical session state as downloadable JSON (compatible with Import JSON).
 */
export function exportSessionJson(payload) {
  const filename = `kinesim_clinical_session_${new Date().toISOString().slice(0, 10)}.json`;
  downloadTextFile(filename, JSON.stringify({ version: '4.0-clinical', exportedAt: new Date().toISOString(), ...payload }, null, 2), 'application/json');
}

/**
 * Generates a standalone printable HTML/PDF clinical report file (iframe-safe, zero window.open).
 */
export function buildClinicalReportHtml({
  scenarioA,
  scenarioB,
  snapshots = [],
  checkpoints = [],
  angleChecks = [],
  notes = ''
}) {
  const summary = buildClinicalSummary(scenarioA, scenarioB);
  const ts = new Date().toLocaleString();

  const row = (label, va, vb, unit = '', invertGood = false) => {
    const numA = Number(va ?? 0);
    const numB = Number(vb ?? 0);
    const d = numB - numA;
    const isZero = Math.abs(d) < 0.05;
    const good = invertGood ? d < 0 : d > 0;
    const color = isZero ? '#475569' : (good ? '#047857' : '#be123c');
    return `<tr>
      <td>${label}</td>
      <td>${numA.toFixed(1)} ${unit}</td>
      <td>${numB.toFixed(1)} ${unit}</td>
      <td style="color:${color};font-weight:700;">${d >= 0 ? '+' : ''}${d.toFixed(1)} ${unit}</td>
    </tr>`;
  };

  const compareHtml = scenarioA && scenarioB ? `
    <section>
      <h2>Side-by-Side Scenario Comparison</h2>
      <div class="cols">
        <div class="box"><strong>Scenario A: ${scenarioA.label}</strong><br/>${scenarioA.exercise} · ${scenarioA.muscle}<br/>Load: ${scenarioA.loadKg} kg · Fatigue: ${Math.round(scenarioA.fatigue * 100)}%<br/>Pathology: ${scenarioA.gradeLabel}</div>
        <div class="box"><strong>Scenario B: ${scenarioB.label}</strong><br/>${scenarioB.exercise} · ${scenarioB.muscle}<br/>Load: ${scenarioB.loadKg} kg · Fatigue: ${Math.round(scenarioB.fatigue * 100)}%<br/>Pathology: ${scenarioB.gradeLabel}</div>
      </div>
      <table>
        <thead><tr><th>Metric</th><th>Scenario A</th><th>Scenario B</th><th>Delta (B − A)</th></tr></thead>
        <tbody>
          ${row('Peak Muscle Force', scenarioA.forceN, scenarioB.forceN, 'N')}
          ${row('Joint Torque', scenarioA.torqueNm, scenarioB.torqueNm, 'N·m')}
          ${row('Mechanical Power', scenarioA.powerW, scenarioB.powerW, 'W')}
          ${row('Peak Tissue Stress', scenarioA.peakStressKpa, scenarioB.peakStressKpa, 'kPa', true)}
          ${row('Crack-Tip Factor Kt', scenarioA.kt, scenarioB.kt, '×', true)}
          ${row('Damaged Voxel Area', scenarioA.damagedPct, scenarioB.damagedPct, '%', true)}
          ${row('Force Retention', scenarioA.retentionPct, scenarioB.retentionPct, '%')}
          ${row('sEMG Median Freq (MDF)', scenarioA.mdfHz, scenarioB.mdfHz, 'Hz')}
          ${row('Est. Recovery Window', scenarioA.recoveryWeeks, scenarioB.recoveryWeeks, 'wks', true)}
        </tbody>
      </table>
      <div class="summary"><strong>Clinical Interpretation:</strong> ${summary}</div>
    </section>
  ` : '';

  const snapRows = snapshots.map((s) => `<tr><td>${s.exercise}</td><td>${s.muscle}</td><td>${s.loadKg} kg</td><td>${s.forceN} N</td><td>${s.torqueNm} N·m</td></tr>`).join('');
  const angRows = angleChecks.map((a) => `<tr><td>${a.joint}</td><td>${a.measuredDeg}°</td><td>${a.rigDeg}°</td><td>${a.diff >= 0 ? '+' : ''}${a.diff}°</td><td>${a.phasePct}%</td></tr>`).join('');
  const cpRows = checkpoints.map((c) => `<li>${c.label} — ${Math.round(c.phase * 100)}% (${c.phaseType})</li>`).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>KineSim Lab Clinical Biomechanics Report</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; margin: 28px auto; max-width: 860px; line-height: 1.45; }
  header { border-bottom: 2px solid #0284c7; padding-bottom: 10px; margin-bottom: 18px; display: flex; justify-content: space-between; align-items: baseline; }
  h1 { margin: 0; font-size: 20px; color: #0369a1; }
  h2 { font-size: 14px; text-transform: uppercase; letter-spacing: 0.4px; color: #0f172a; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin-top: 20px; }
  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 12px; }
  .box { border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px; background: #f8fafc; font-size: 12px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 8px; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
  th { background: #e2e8f0; }
  .summary { margin-top: 12px; padding: 10px 12px; border-left: 4px solid #0284c7; background: #f0f9ff; font-size: 12.5px; }
  .notes { white-space: pre-wrap; border: 1px solid #cbd5e1; padding: 10px; border-radius: 6px; background: #fff; font-size: 12px; min-height: 44px; }
  @media print { body { margin: 12px; } }
</style>
</head>
<body>
  <header>
    <h1>KineSim Lab — Clinical Biomechanics Report</h1>
    <span style="font-size:11px;color:#475569;">Generated: ${ts}</span>
  </header>
  ${compareHtml}
  ${snapRows ? `<section><h2>Captured Force &amp; Load Snapshots</h2><table><thead><tr><th>Exercise</th><th>Muscle</th><th>Load</th><th>Force</th><th>Torque</th></tr></thead><tbody>${snapRows}</tbody></table></section>` : ''}
  ${angRows ? `<section><h2>Digital Goniometer Angle Checks</h2><table><thead><tr><th>Joint</th><th>Video Angle</th><th>3D Rig</th><th>Delta</th><th>Phase</th></tr></thead><tbody>${angRows}</tbody></table></section>` : ''}
  ${cpRows ? `<section><h2>Form Checkpoints</h2><ul>${cpRows}</ul></section>` : ''}
  <section><h2>Clinician Notes</h2><div class="notes">${notes || 'No clinician notes entered.'}</div></section>
</body>
</html>`;
}
