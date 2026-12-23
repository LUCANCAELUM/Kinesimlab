/**
 * AI-free interactive 3-point digital goniometer overlay for live webcam or local/URL form video.
 * Lets clinicians drag Proximal, Joint (Vertex), and Distal landmarks to compare measured
 * video angles directly against the 3D rig's joint kinematics.
 */
export const GONIOMETER_JOINTS = {
  elbowR: { label: 'Elbow Flexion', pts: [{ x: 0.36, y: 0.25 }, { x: 0.42, y: 0.56 }, { x: 0.64, y: 0.44 }] },
  kneeR: { label: 'Knee Flexion', pts: [{ x: 0.42, y: 0.22 }, { x: 0.56, y: 0.54 }, { x: 0.40, y: 0.84 }] },
  hipR: { label: 'Hip Hinge', pts: [{ x: 0.62, y: 0.22 }, { x: 0.42, y: 0.52 }, { x: 0.46, y: 0.84 }] },
  shoulderR: { label: 'Shoulder Flex', pts: [{ x: 0.45, y: 0.64 }, { x: 0.46, y: 0.28 }, { x: 0.72, y: 0.36 }] },
  spine: { label: 'Trunk Lean', pts: [{ x: 0.50, y: 0.82 }, { x: 0.50, y: 0.54 }, { x: 0.64, y: 0.22 }] }
};

export class VideoGoniometer {
  constructor(canvas, onAngleChange) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onAngleChange = onAngleChange;
    this.enabled = false;
    this.jointKey = 'elbowR';
    this.points = GONIOMETER_JOINTS.elbowR.pts.map((p) => ({ ...p }));
    this.draggingIdx = -1;
    this.measuredDeg = 0;
    this.rigDeg = 0;

    this._bindEvents();
  }

  _bindEvents() {
    const getNorm = (e) => {
      const r = this.canvas.getBoundingClientRect();
      return {
        x: Math.max(0.03, Math.min(0.97, (e.clientX - r.left) / Math.max(1, r.width))),
        y: Math.max(0.03, Math.min(0.97, (e.clientY - r.top) / Math.max(1, r.height)))
      };
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      const p = getNorm(e);
      let best = -1;
      let bestDist = 0.085;
      this.points.forEach((pt, idx) => {
        const d = Math.hypot(pt.x - p.x, pt.y - p.y);
        if (d < bestDist) {
          bestDist = d;
          best = idx;
        }
      });
      if (best >= 0) {
        this.draggingIdx = best;
        this.canvas.setPointerCapture?.(e.pointerId);
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.enabled || this.draggingIdx < 0) return;
      const p = getNorm(e);
      this.points[this.draggingIdx] = p;
      this.render(this.rigDeg);
    });

    const release = () => {
      this.draggingIdx = -1;
    };
    this.canvas.addEventListener('pointerup', release);
    this.canvas.addEventListener('pointercancel', release);
  }

  setEnabled(flag) {
    this.enabled = flag;
    this.canvas.style.pointerEvents = flag ? 'auto' : 'none';
    this.render(this.rigDeg);
  }

  setJoint(jointKey) {
    this.jointKey = jointKey;
    const preset = GONIOMETER_JOINTS[jointKey] || GONIOMETER_JOINTS.elbowR;
    this.points = preset.pts.map((p) => ({ ...p }));
    this.render(this.rigDeg);
  }

  computeAngleDeg() {
    const [a, b, c] = this.points;
    const v1x = a.x - b.x;
    const v1y = a.y - b.y;
    const v2x = c.x - b.x;
    const v2y = c.y - b.y;
    const m1 = Math.hypot(v1x, v1y);
    const m2 = Math.hypot(v2x, v2y);
    if (m1 < 1e-4 || m2 < 1e-4) return 0;
    const cos = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (m1 * m2)));
    const innerDeg = (Math.acos(cos) * 180) / Math.PI;
    // Flexion angle measured as anatomical deviation from straight line for elbow/knee/hip
    if (this.jointKey === 'elbowR' || this.jointKey === 'kneeR' || this.jointKey === 'hipR') {
      return Math.round(Math.max(0, 180 - innerDeg));
    }
    return Math.round(innerDeg);
  }

  render(rigDeg = 0) {
    this.rigDeg = Math.round(rigDeg || 0);
    const w = this.canvas.width;
    const h = this.canvas.height;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, w, h);
    if (!this.enabled) return;

    this.measuredDeg = this.computeAngleDeg();
    const diff = this.measuredDeg - this.rigDeg;
    const absDiff = Math.abs(diff);
    const statusColor = absDiff <= 6 ? '#10b981' : (absDiff <= 14 ? '#f59e0b' : '#f43f5e');

    const [a, b, c] = this.points.map((p) => ({ x: p.x * w, y: p.y * h }));

    // Protractor arc around joint vertex
    const ang1 = Math.atan2(a.y - b.y, a.x - b.x);
    const ang2 = Math.atan2(c.y - b.y, c.x - b.x);
    let delta = ang2 - ang1;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    ctx.fillStyle = `${statusColor}33`;
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.arc(b.x, b.y, 28, ang1, ang1 + delta, delta < 0);
    ctx.closePath();
    ctx.fill();

    // Segment lines
    ctx.strokeStyle = statusColor;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.stroke();

    // Draggable landmark handles
    const labels = ['P', 'J', 'D'];
    [a, b, c].forEach((pt, idx) => {
      ctx.fillStyle = idx === 1 ? statusColor : '#0f172a';
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, idx === 1 ? 8 : 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 8.5px ui-monospace, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(labels[idx], pt.x, pt.y + 0.5);
    });

    // Floating readout chip at vertex
    const text = `${this.measuredDeg}° (Δ${diff >= 0 ? '+' : ''}${diff}°)`;
    ctx.font = 'bold 10px ui-monospace, Menlo, monospace';
    const tw = ctx.measureText(text).width + 10;
    const rx = Math.max(4, Math.min(w - tw - 4, b.x - tw / 2));
    const ry = Math.max(6, b.y - 42);
    ctx.fillStyle = 'rgba(4, 8, 16, 0.88)';
    ctx.strokeStyle = statusColor;
    ctx.lineWidth = 1;
    ctx.fillRect(rx, ry, tw, 17);
    ctx.strokeRect(rx, ry, tw, 17);
    ctx.fillStyle = statusColor;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, rx + 5, ry + 8.5);

    if (this.onAngleChange) {
      this.onAngleChange({ measuredDeg: this.measuredDeg, rigDeg: this.rigDeg, diff, statusColor });
    }
  }
}
