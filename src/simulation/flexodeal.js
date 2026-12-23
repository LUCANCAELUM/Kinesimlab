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

export function buildParameterFile(params, kin) {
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
 * Calls Express backend to download a full zipped Flexodeal simulation bundle.
 */
export async function downloadFlexodealZip(params) {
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
    specific_tension_kpa: params.specificTensionKpa || 300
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
  a.download = `flexodeal_${params.muscleName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.zip`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Renders an upgraded Finite-Element Pennate Muscle Quad-Mesh Voxel Schematic
 * with stress heatmap, aponeurosis shear, dynamic angle arc, and numbered marker nodes.
 */
export function drawVoxelSchematic(canvas, params, kin, phase, liveAct = null) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Dark engineering canvas + subtle grid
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

  const marginX = 30;
  const baseY = h * 0.52;
  const lenPx = (w - marginX * 2) * (1 - strain * 0.28);
  const thickPx = 50 * (1 + strain * 0.26);

  const x0 = (w - lenPx) * 0.5;
  const x1 = x0 + lenPx;
  const topY = baseY - thickPx * 0.5;
  const botY = baseY + thickPx * 0.5;
  const shear = Math.cos((params.pennationDeg * Math.PI) / 180) * 18 * (1 + strain * 0.5);

  // Render quad FE elements colored by local stress concentration
  const cols = 6 + (params.refinements || 3);
  const rows = 4;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const u0 = c / cols;
      const u1 = (c + 1) / cols;
      const v0 = r / rows;
      const v1 = (r + 1) / rows;

      // Stress peaks near center belly & shear edges
      const cx = (u0 + u1) * 0.5;
      const cy = (v0 + v1) * 0.5;
      const bellyFactor = 0.55 + 0.45 * Math.sin(cx * Math.PI);
      const shearFactor = 0.8 + 0.25 * Math.abs(cy - 0.5) * 2;
      const localStress = Math.min(1, act * bellyFactor * shearFactor);

      const p = (u, v) => ({
        x: x0 + u * lenPx + v * shear * 0.8,
        y: botY - v * thickPx
      });

      const a = p(u0, v0);
      const b = p(u1, v0);
      const d = p(u1, v1);
      const e = p(u0, v1);

      const red = Math.round(60 + localStress * 192);
      const grn = Math.round(32 + (1 - Math.abs(localStress - 0.45) * 1.8) * 115);
      const blu = Math.round(135 * (1 - localStress) + 25);

      ctx.fillStyle = `rgba(${red}, ${Math.max(20, grn)}, ${Math.max(25, blu)}, 0.88)`;
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.26)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(d.x, d.y);
      ctx.lineTo(e.x, e.y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  // Pennate fiber direction overlays
  const numFibers = 9;
  ctx.strokeStyle = `rgba(255, 242, 220, ${0.35 + act * 0.55})`;
  ctx.lineWidth = 1.25;
  for (let i = 1; i < numFibers; i++) {
    const u = i / numFibers;
    ctx.beginPath();
    ctx.moveTo(x0 + u * lenPx, botY);
    ctx.lineTo(x0 + u * lenPx + shear * 0.8, topY);
    ctx.stroke();
  }

  // Rigid aponeurosis collagen sheets
  ctx.strokeStyle = '#f1f5f9';
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(x0 - 12, botY); ctx.lineTo(x1 + 4, botY); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x0 + shear * 0.8 - 4, topY); ctx.lineTo(x1 + shear * 0.8 + 12, topY); ctx.stroke();

  // Pennation angle arc indicator
  const arcCx = x0 + lenPx * 0.22;
  const arcRad = 20;
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.arc(arcCx, botY, arcRad, -Math.atan2(thickPx, shear * 0.8), 0);
  ctx.stroke();

  // Numbered FE tracking markers
  const markers = [
    { x: x0, y: botY, n: '1' },
    { x: x0 + lenPx * 0.5 + shear * 0.4, y: baseY, n: '2' },
    { x: x1 + shear * 0.8, y: topY, n: '3' }
  ];
  markers.forEach((m) => {
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath(); ctx.arc(m.x, m.y, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#040810';
    ctx.font = 'bold 7px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(m.n, m.x, m.y + 0.5);
  });
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  // Readout labels
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '10px monospace';
  ctx.fillText(`α=${kin.alpha0Deg.toFixed(1)}°  σ≈${(kin.peakStressKpa * Math.max(0.15, act / Math.max(0.1, params.peakActivation))).toFixed(0)} kPa`, 8, 14);
  ctx.fillStyle = '#38bdf8';
  ctx.fillText(`a(t)=${(act * 100).toFixed(0)}%`, w - 66, 14);
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(`ε=${(strain * 100).toFixed(1)}%  AGR=${kin.gearRatio.toFixed(2)}`, 8, h - 7);
  ctx.fillText(`Lf=${kin.fiberLengthM.toFixed(3)}m`, w - 76, h - 7);
}
