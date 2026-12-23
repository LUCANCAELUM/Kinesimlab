import React from 'react';
import { createRoot } from 'react-dom/client';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  ComposedChart,
  Area,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  Cell
} from 'recharts';

const tooltipStyle = {
  background: 'rgba(6, 11, 20, 0.96)',
  border: '1px solid rgba(56, 189, 248, 0.45)',
  borderRadius: '5px',
  fontFamily: 'var(--font-mono)',
  fontSize: '10px',
  color: '#e2e8f0'
};

function SymmetryChart({ data }) {
  if (!data) return null;
  const rows = [
    { metric: 'Torque', Left: Number(data.left.torqueNm.toFixed(1)), Right: Number(data.right.torqueNm.toFixed(1)) },
    { metric: 'GRF %', Left: Number(data.left.grfSharePct.toFixed(1)), Right: Number(data.right.grfSharePct.toFixed(1)) },
    { metric: 'Power', Left: Number(data.left.powerW.toFixed(0)), Right: Number(data.right.powerW.toFixed(0)) }
  ];
  return (
    <div style={{ width: '100%', height: 122 }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 8, right: 6, left: -24, bottom: 0 }}>
          <CartesianGrid stroke="rgba(56,189,248,0.1)" strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="metric" tick={{ fill: '#8ea3be', fontSize: 9, fontFamily: 'monospace' }} stroke="rgba(148,163,184,0.28)" />
          <YAxis tick={{ fill: '#64748b', fontSize: 8.5, fontFamily: 'monospace' }} width={42} stroke="rgba(148,163,184,0.2)" />
          <Tooltip contentStyle={tooltipStyle} />
          <Bar dataKey="Left" fill={data.left.injured ? '#f43f5e' : '#38bdf8'} radius={[3, 3, 0, 0]} isAnimationActive={false} />
          <Bar dataKey="Right" fill={data.right.injured ? '#f43f5e' : '#10b981'} radius={[3, 3, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function HysteresisChart({ loop }) {
  if (!loop || !loop.points) return null;
  return (
    <div>
      <div className="spectrum-meta" style={{ marginBottom: 4 }}>
        <div className="spec-stat"><span>Dissipated</span><strong style={{ color: '#c084fc' }}>{loop.dissipatedJ} J</strong></div>
        <div className="spec-stat"><span>Peak Ecc</span><strong style={{ color: '#fb7185' }}>{loop.peakEccNm.toFixed(1)} N·m</strong></div>
      </div>
      <div style={{ width: '100%', height: 126 }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={loop.points} margin={{ top: 6, right: 6, left: -24, bottom: 0 }}>
            <CartesianGrid stroke="rgba(56,189,248,0.1)" strokeDasharray="3 3" />
            <XAxis dataKey="angleDeg" tick={{ fill: '#8ea3be', fontSize: 9, fontFamily: 'monospace' }} unit="°" stroke="rgba(148,163,184,0.28)" />
            <YAxis tick={{ fill: '#64748b', fontSize: 8.5, fontFamily: 'monospace' }} width={42} stroke="rgba(148,163,184,0.2)" />
            <Tooltip contentStyle={tooltipStyle} />
            <Area type="monotone" dataKey="eccentricNm" name="Eccentric (Unload)" stroke="#c084fc" fill="rgba(192,132,252,0.18)" strokeWidth={2} isAnimationActive={false} />
            <Line type="monotone" dataKey="concentricNm" name="Concentric (Load)" stroke="#38bdf8" strokeWidth={2} dot={false} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function JointForcesChart({ contact }) {
  if (!contact) return null;
  const rows = [
    { name: 'Compression', force: contact.compressionN, limit: contact.compLimitN, color: '#38bdf8' },
    { name: 'Shear', force: contact.shearN, limit: contact.shearLimitN, color: contact.shearRisk === 'HIGH' ? '#f43f5e' : (contact.shearRisk === 'ELEVATED' ? '#f59e0b' : '#10b981') }
  ];
  return (
    <div>
      <div className="spectrum-meta" style={{ marginBottom: 4 }}>
        <div className="spec-stat"><span>Shear/Comp</span><strong>{contact.ratio}</strong></div>
        <div className="spec-stat"><span>Ins. Angle</span><strong>{contact.insertionDeg}°</strong></div>
        <span className={`risk-pill ${contact.shearRisk === 'HIGH' ? 'high' : (contact.shearRisk === 'ELEVATED' ? 'mod' : 'low')}`}>{contact.shearRisk}</span>
      </div>
      <div style={{ width: '100%', height: 112 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 12, left: 6, bottom: 0 }}>
            <CartesianGrid stroke="rgba(56,189,248,0.1)" strokeDasharray="3 3" horizontal={false} />
            <XAxis type="number" tick={{ fill: '#64748b', fontSize: 8.5, fontFamily: 'monospace' }} stroke="rgba(148,163,184,0.22)" />
            <YAxis type="category" dataKey="name" tick={{ fill: '#cbd5e1', fontSize: 9, fontFamily: 'monospace' }} width={72} stroke="rgba(148,163,184,0.24)" />
            <Tooltip contentStyle={tooltipStyle} />
            <Bar dataKey="force" name="Load (N)" radius={[0, 4, 4, 0]} isAnimationActive={false}>
              {rows.map((r, i) => <Cell key={i} fill={r.color} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function RtsChart({ rts }) {
  if (!rts || !rts.series) return null;
  return (
    <div>
      <div className="spectrum-meta" style={{ marginBottom: 4 }}>
        <div className="spec-stat"><span>Total Plan</span><strong style={{ color: '#38bdf8' }}>{rts.totalWeeks} wks</strong></div>
        <div className="spec-stat"><span>RTS Gate</span><strong style={{ color: '#6ee7b7' }}>Wk {rts.rtsReadyWeek}</strong></div>
      </div>
      <div style={{ width: '100%', height: 126 }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rts.series} margin={{ top: 6, right: 6, left: -24, bottom: 0 }}>
            <CartesianGrid stroke="rgba(56,189,248,0.1)" strokeDasharray="3 3" />
            <XAxis dataKey="week" tick={{ fill: '#8ea3be', fontSize: 8.5, fontFamily: 'monospace' }} stroke="rgba(148,163,184,0.28)" />
            <YAxis domain={[0, 105]} tick={{ fill: '#64748b', fontSize: 8.5, fontFamily: 'monospace' }} width={42} unit="%" stroke="rgba(148,163,184,0.2)" />
            <Tooltip contentStyle={tooltipStyle} />
            <ReferenceLine y={90} stroke="#10b981" strokeDasharray="3 2" strokeWidth={1.2} label={{ value: 'RTS 90%', position: 'insideBottomRight', fill: '#6ee7b7', fontSize: 8 }} />
            <Area type="monotone" dataKey="retentionPct" name="Tissue Retention %" stroke="#38bdf8" fill="rgba(56,189,248,0.16)" strokeWidth={2} isAnimationActive={false} />
            <Line type="monotone" dataKey="lsiPct" name="LSI Symmetry %" stroke="#10b981" strokeWidth={2} dot={false} isAnimationActive={false} />
            <Line type="monotone" dataKey="loadCapPct" name="Load Capacity %" stroke="#f59e0b" strokeDasharray="4 2" strokeWidth={1.6} dot={false} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

const roots = new Map();
function mountIsland(el, key, node) {
  if (!el) return;
  let root = roots.get(key);
  if (!root) {
    root = createRoot(el);
    roots.set(key, root);
  }
  root.render(node);
}

export function mountSymmetryChart(el, data) {
  mountIsland(el, 'symmetry', <SymmetryChart data={data} />);
}
export function mountHysteresisChart(el, loop) {
  mountIsland(el, 'hysteresis', <HysteresisChart loop={loop} />);
}
export function mountJointForcesChart(el, contact) {
  mountIsland(el, 'jointForces', <JointForcesChart contact={contact} />);
}
export function mountRtsChart(el, rts) {
  mountIsland(el, 'rts', <RtsChart rts={rts} />);
}
