import React from 'react';
import { createRoot } from 'react-dom/client';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend
} from 'recharts';

let compareRoot = null;

function CompareBarChart({ scenarioA, scenarioB }) {
  if (!scenarioA || !scenarioB) {
    return (
      <div style={{ fontSize: 11, color: '#8ea3be', fontStyle: 'italic', padding: '14px 6px', textAlign: 'center' }}>
        Capture both Scenario A and Scenario B to visualize normalized deltas.
      </div>
    );
  }

  // Normalize each metric to percentage of max(A, B) so mixed units compare cleanly
  const pairs = [
    { key: 'Force', a: scenarioA.forceN, b: scenarioB.forceN, unit: 'N' },
    { key: 'Torque', a: scenarioA.torqueNm, b: scenarioB.torqueNm, unit: 'N·m' },
    { key: 'Stress', a: scenarioA.peakStressKpa, b: scenarioB.peakStressKpa, unit: 'kPa' },
    { key: 'Retention', a: scenarioA.retentionPct, b: scenarioB.retentionPct, unit: '%' },
    { key: 'MDF', a: scenarioA.mdfHz, b: scenarioB.mdfHz, unit: 'Hz' }
  ];

  const data = pairs.map((p) => {
    const mx = Math.max(1, p.a, p.b);
    return {
      metric: p.key,
      A: Number(((p.a / mx) * 100).toFixed(1)),
      B: Number(((p.b / mx) * 100).toFixed(1)),
      rawA: `${p.a.toFixed(1)} ${p.unit}`,
      rawB: `${p.b.toFixed(1)} ${p.unit}`
    };
  });

  return (
    <div style={{ width: '100%', height: 170 }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
          <CartesianGrid stroke="rgba(148,163,184,0.14)" strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="metric" tick={{ fill: '#94a3b8', fontSize: 10 }} axisLine={{ stroke: 'rgba(148,163,184,0.2)' }} tickLine={false} />
          <YAxis domain={[0, 100]} tick={{ fill: '#64748b', fontSize: 9 }} axisLine={false} tickLine={false} unit="%" />
          <Tooltip
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const row = payload[0].payload;
              return (
                <div style={{ background: 'rgba(6,11,20,0.96)', border: '1px solid #38bdf8', borderRadius: 5, padding: '6px 9px', fontSize: 10.5, fontFamily: 'var(--font-mono)', color: '#e2e8f0' }}>
                  <div style={{ fontWeight: 700, marginBottom: 3 }}>{row.metric}</div>
                  <div style={{ color: '#38bdf8' }}>A: {row.rawA}</div>
                  <div style={{ color: '#fb7185' }}>B: {row.rawB}</div>
                </div>
              );
            }}
          />
          <Legend wrapperStyle={{ fontSize: 10 }} />
          <Bar dataKey="A" name={scenarioA.label || 'Scenario A'} fill="#38bdf8" radius={[3, 3, 0, 0]} />
          <Bar dataKey="B" name={scenarioB.label || 'Scenario B'} fill="#fb7185" radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function mountCompareChart(container, scenarioA, scenarioB) {
  if (!container) return;
  if (!compareRoot || compareRoot._container !== container) {
    compareRoot = createRoot(container);
    compareRoot._container = container;
  }
  compareRoot.render(<CompareBarChart scenarioA={scenarioA} scenarioB={scenarioB} />);
}
