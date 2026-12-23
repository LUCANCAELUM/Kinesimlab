import React from 'react';
import { createRoot } from 'react-dom/client';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceArea,
  ReferenceLine
} from 'recharts';

const BAND_LABELS = {
  type1: { name: 'Type I (Slow)', color: '#22d3ee', range: '20–90 Hz' },
  type2a: { name: 'Type IIa (Fast Ox)', color: '#f59e0b', range: '90–210 Hz' },
  type2x: { name: 'Type IIx (Fast Gly)', color: '#f43f5e', range: '210–460 Hz' }
};

function classifyBand(hz) {
  if (hz < 90) return BAND_LABELS.type1;
  if (hz < 210) return BAND_LABELS.type2a;
  return BAND_LABELS.type2x;
}

/**
 * Generates realistic sEMG Power Spectral Density (Welch PSD approximation)
 * incorporating Henneman's size principle (load/activation -> higher Hz)
 * and fatigue/pathology spectral compression (left-shift of MDF/MPF).
 */
export function computeEmgSpectrum({
  primaryAct = 0.5,
  loadKg = 16,
  fatigue = 0,
  pathologyActive = false,
  pathologySeverity = 0,
  contractionPhase = 'CONCENTRIC',
  elapsedS = 0
}) {
  const act = Math.max(0.06, Math.min(1, primaryAct));
  const loadNorm = Math.max(0, Math.min(1, loadKg / 120));
  const dmgShift = pathologyActive ? pathologySeverity * 0.28 : 0;
  const totalFatigue = Math.min(1, fatigue + dmgShift);

  // Spectral center frequency shifts right with recruitment/load and left with fatigue
  const recruitmentShift = 1.0 + act * 0.34 + loadNorm * 0.28 + (contractionPhase === 'CONCENTRIC' ? 0.08 : -0.04);
  const fatigueCompression = 1.0 - totalFatigue * 0.42;
  const fLow = 58 * Math.max(0.55, fatigueCompression);
  const fHigh = 175 * recruitmentShift * Math.max(0.58, fatigueCompression);

  const bins = [];
  let totalPower = 0;
  let weightedFreqSum = 0;
  let pType1 = 0;
  let pType2a = 0;
  let pType2x = 0;
  const df = 20;

  for (let hz = 20; hz <= 460; hz += df) {
    // Stulen-DeLuca shaped sEMG spectrum
    const num = Math.pow(fHigh, 4) * Math.pow(hz, 2);
    const den = (Math.pow(hz, 2) + Math.pow(fLow, 2)) * (Math.pow(hz, 4) + Math.pow(fHigh, 4));
    const baseShape = (num / Math.max(1e-6, den)) * 3.8;

    // Slight physiological motor unit firing burst ripple
    const ripple = 1.0 + 0.075 * Math.sin(elapsedS * 5.2 + hz * 0.045) + 0.045 * Math.cos(elapsedS * 8.1 - hz * 0.07);
    const ampScale = 12 + act * 86 + loadNorm * 24;
    // Fatigue boosts low-frequency synchronization slightly while attenuating high-Hz tail
    const fatBoost = hz < 100 ? (1 + totalFatigue * 0.48) : (1 - totalFatigue * (hz / 620));
    const power = Math.max(0.2, baseShape * ampScale * Math.max(0.18, fatBoost) * ripple);

    totalPower += power;
    weightedFreqSum += power * hz;
    if (hz < 90) pType1 += power;
    else if (hz < 210) pType2a += power;
    else pType2x += power;

    bins.push({
      hz,
      power: Number(power.toFixed(1)),
      band: classifyBand(hz).name
    });
  }

  // Median Frequency (MDF) where cumulative power reaches 50%
  let cum = 0;
  let mdf = 120;
  for (let i = 0; i < bins.length; i++) {
    cum += bins[i].power;
    if (cum >= totalPower * 0.5) {
      mdf = bins[i].hz;
      break;
    }
  }

  const mpf = totalPower > 0 ? weightedFreqSum / totalPower : 0;
  return {
    bins,
    mdfHz: Math.round(mdf),
    mpfHz: Math.round(mpf),
    type1Pct: totalPower > 0 ? Math.round((pType1 / totalPower) * 100) : 0,
    type2aPct: totalPower > 0 ? Math.round((pType2a / totalPower) * 100) : 0,
    type2xPct: totalPower > 0 ? Math.round((pType2x / totalPower) * 100) : 0,
    compressed: totalFatigue >= 0.35
  };
}

function CustomTooltip({ active, payload }) {
  if (!active || !payload || !payload.length) return null;
  const pt = payload[0].payload;
  const band = classifyBand(pt.hz);
  return (
    <div style={{
      background: 'rgba(6, 11, 20, 0.96)',
      border: `1px solid ${band.color}`,
      borderRadius: '5px',
      padding: '5px 8px',
      fontFamily: 'var(--font-mono)',
      fontSize: '10px',
      color: '#e2e8f0'
    }}>
      <div style={{ color: band.color, fontWeight: 700 }}>{pt.hz} Hz · {band.name}</div>
      <div>PSD: <strong>{pt.power}</strong> µV²/Hz</div>
    </div>
  );
}

function EmgSpectrumChart({ spectrum }) {
  if (!spectrum) return null;
  const { bins, mdfHz, mpfHz, type1Pct, type2aPct, type2xPct, compressed } = spectrum;

  return (
    <div className="spectrum-widget">
      <div className="spectrum-meta">
        <div className="spec-stat">
          <span>MDF</span>
          <strong style={{ color: compressed ? '#fb7185' : '#38bdf8' }}>{mdfHz} Hz</strong>
        </div>
        <div className="spec-stat">
          <span>MPF</span>
          <strong style={{ color: '#e2e8f0' }}>{mpfHz} Hz</strong>
        </div>
        {compressed && <span className="spec-alert">SHIFT ↓</span>}
      </div>

      <div style={{ width: '100%', height: 132 }}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={bins} margin={{ top: 8, right: 6, left: -24, bottom: 0 }}>
            <defs>
              <linearGradient id="emgBandGrad" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#22d3ee" stopOpacity={0.78} />
                <stop offset="22%" stopColor="#22d3ee" stopOpacity={0.55} />
                <stop offset="28%" stopColor="#f59e0b" stopOpacity={0.7} />
                <stop offset="52%" stopColor="#f59e0b" stopOpacity={0.55} />
                <stop offset="58%" stopColor="#f43f5e" stopOpacity={0.72} />
                <stop offset="100%" stopColor="#f43f5e" stopOpacity={0.42} />
              </linearGradient>
              <linearGradient id="emgStrokeGrad" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#22d3ee" />
                <stop offset="25%" stopColor="#f59e0b" />
                <stop offset="55%" stopColor="#f43f5e" />
                <stop offset="100%" stopColor="#fb7185" />
              </linearGradient>
            </defs>

            <ReferenceArea x1={20} x2={90} fill="#22d3ee" fillOpacity={0.08} />
            <ReferenceArea x1={90} x2={210} fill="#f59e0b" fillOpacity={0.07} />
            <ReferenceArea x1={210} x2={460} fill="#f43f5e" fillOpacity={0.07} />

            <CartesianGrid stroke="rgba(56,189,248,0.1)" strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="hz"
              type="number"
              domain={[20, 460]}
              tick={{ fill: '#8ea3be', fontSize: 9, fontFamily: 'monospace' }}
              tickCount={5}
              unit="Hz"
              stroke="rgba(148,163,184,0.28)"
            />
            <YAxis
              tick={{ fill: '#64748b', fontSize: 8.5, fontFamily: 'monospace' }}
              stroke="rgba(148,163,184,0.22)"
              width={44}
            />
            <Tooltip content={<CustomTooltip />} />
            <ReferenceLine
              x={mdfHz}
              stroke={compressed ? '#fb7185' : '#38bdf8'}
              strokeDasharray="3 2"
              strokeWidth={1.5}
              label={{ value: 'MDF', position: 'insideTopRight', fill: compressed ? '#fda4af' : '#7dd3fc', fontSize: 8.5, fontFamily: 'monospace' }}
            />
            <Area
              type="monotone"
              dataKey="power"
              stroke="url(#emgStrokeGrad)"
              strokeWidth={2}
              fill="url(#emgBandGrad)"
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      <div className="mu-band-row">
        <div className="mu-pill type1">
          <span className="dot" />
          <span>I {type1Pct}%</span>
        </div>
        <div className="mu-pill type2a">
          <span className="dot" />
          <span>IIa {type2aPct}%</span>
        </div>
        <div className="mu-pill type2x">
          <span className="dot" />
          <span>IIx {type2xPct}%</span>
        </div>
      </div>
    </div>
  );
}

let spectrumRoot = null;

export function mountEmgSpectrum(containerEl, spectrumData) {
  if (!containerEl) return;
  if (!spectrumRoot) {
    spectrumRoot = createRoot(containerEl);
  }
  spectrumRoot.render(<EmgSpectrumChart spectrum={spectrumData} />);
}
