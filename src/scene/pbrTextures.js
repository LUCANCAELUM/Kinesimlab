import * as THREE from 'three';

function createCanvas(w = 512, h = 512) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/**
 * Generates tangent-space normal map from a grayscale height canvas.
 */
function heightToNormalMap(heightCanvas, strength = 2.4) {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const srcCtx = heightCanvas.getContext('2d');
  const src = srcCtx.getImageData(0, 0, w, h).data;

  const normalC = createCanvas(w, h);
  const dstCtx = normalC.getContext('2d');
  const dstImg = dstCtx.createImageData(w, h);
  const dst = dstImg.data;

  const sample = (x, y) => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    return src[(wy * w + wx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const t = sample(x, y - 1);
      const b = sample(x, y + 1);

      const dx = (l - r) * strength;
      const dy = (t - b) * strength;
      const dz = 1.0;
      const invLen = 1.0 / Math.sqrt(dx * dx + dy * dy + dz * dz);

      const idx = (y * w + x) * 4;
      dst[idx] = Math.round((dx * invLen * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }
  dstCtx.putImageData(dstImg, 0, 0);
  const tex = new THREE.CanvasTexture(normalC);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/**
 * High-resolution procedural striated skeletal muscle fiber PBR texture set:
 * albedo (with epimysium fascia bands & aponeurosis collar fade),
 * tangent-space normalMap, and roughnessMap.
 */
export function createMuscleFiberTextures() {
  const size = 512;
  const albedoC = createCanvas(size, size);
  const heightC = createCanvas(size, size);
  const roughC = createCanvas(size, size);

  const aCtx = albedoC.getContext('2d');
  const hCtx = heightC.getContext('2d');
  const rCtx = roughC.getContext('2d');

  // Rich anatomical crimson base with longitudinal belly shading
  const baseGrad = aCtx.createLinearGradient(0, 0, size, 0);
  baseGrad.addColorStop(0.0, '#6c171d');
  baseGrad.addColorStop(0.22, '#961e27');
  baseGrad.addColorStop(0.5, '#b62a33');
  baseGrad.addColorStop(0.78, '#931c25');
  baseGrad.addColorStop(1.0, '#67141a');
  aCtx.fillStyle = baseGrad;
  aCtx.fillRect(0, 0, size, size);

  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = '#6c6c6c';
  rCtx.fillRect(0, 0, size, size);

  // Subtle macro fascicle bundles with natural fiber curvature
  const bundleCount = 240;
  for (let i = 0; i < bundleCount; i++) {
    const xBase = (i / bundleCount) * size;
    const isFascia = i % 16 === 0;
    const isDeepGroove = i % 16 === 8;
    const waveFreq = 0.015 + (i % 5) * 0.002;
    const phase = i * 0.61;
    const width = isFascia ? 2.1 : 1.0 + (i % 4) * 0.55;

    aCtx.beginPath();
    hCtx.beginPath();
    rCtx.beginPath();
    for (let y = 0; y <= size; y += 16) {
      const sway = Math.sin(y * waveFreq + phase) * 2.4;
      const px = xBase + sway;
      if (y === 0) {
        aCtx.moveTo(px, y);
        hCtx.moveTo(px, y);
        rCtx.moveTo(px, y);
      } else {
        aCtx.lineTo(px, y);
        hCtx.lineTo(px, y);
        rCtx.lineTo(px, y);
      }
    }

    if (isFascia) {
      aCtx.strokeStyle = 'rgba(244, 210, 202, 0.30)';
      hCtx.strokeStyle = 'rgba(235, 235, 235, 0.8)';
      rCtx.strokeStyle = 'rgba(38, 38, 38, 0.65)';
    } else if (isDeepGroove) {
      aCtx.strokeStyle = 'rgba(46, 5, 10, 0.34)';
      hCtx.strokeStyle = 'rgba(28, 28, 28, 0.85)';
      rCtx.strokeStyle = 'rgba(130, 130, 130, 0.55)';
    } else {
      const bright = Math.sin(i * 0.53) > 0;
      aCtx.strokeStyle = bright ? 'rgba(225, 68, 72, 0.25)' : 'rgba(64, 10, 15, 0.28)';
      hCtx.strokeStyle = bright ? 'rgba(208, 208, 208, 0.55)' : 'rgba(54, 54, 54, 0.55)';
      rCtx.strokeStyle = bright ? 'rgba(72, 72, 72, 0.45)' : 'rgba(112, 112, 112, 0.45)';
    }
    aCtx.lineWidth = width;
    hCtx.lineWidth = width;
    rCtx.lineWidth = width;
    aCtx.stroke();
    hCtx.stroke();
    rCtx.stroke();
  }

  // Fine sarcomere cross-striations
  for (let y = 0; y < size; y += 4) {
    const even = (y / 4) % 2 === 0;
    aCtx.fillStyle = even ? 'rgba(255, 216, 204, 0.032)' : 'rgba(28, 0, 0, 0.042)';
    aCtx.fillRect(0, y, size, 1.5);
    hCtx.fillStyle = even ? 'rgba(255,255,255,0.065)' : 'rgba(0,0,0,0.065)';
    hCtx.fillRect(0, y, size, 1.5);
  }

  // Organic tendon / aponeurosis collar blend at proximal and distal ends
  const tendonGrad = aCtx.createLinearGradient(0, 0, 0, size);
  tendonGrad.addColorStop(0.0, 'rgba(232, 222, 204, 0.85)');
  tendonGrad.addColorStop(0.07, 'rgba(226, 214, 198, 0.48)');
  tendonGrad.addColorStop(0.16, 'rgba(226, 214, 198, 0.0)');
  tendonGrad.addColorStop(0.84, 'rgba(226, 214, 198, 0.0)');
  tendonGrad.addColorStop(0.93, 'rgba(226, 214, 198, 0.48)');
  tendonGrad.addColorStop(1.0, 'rgba(232, 222, 204, 0.85)');
  aCtx.fillStyle = tendonGrad;
  aCtx.fillRect(0, 0, size, size);

  const map = new THREE.CanvasTexture(albedoC);
  const normalMap = heightToNormalMap(heightC, 2.2);
  const roughnessMap = new THREE.CanvasTexture(roughC);
  [map, roughnessMap].forEach((t) => {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
  });
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, normalMap, roughnessMap };
}

/**
 * Cortical bone PBR texture set with porous trabecular micro-relief.
 */
export function createBoneTextures() {
  const size = 256;
  const albedoC = createCanvas(size, size);
  const heightC = createCanvas(size, size);
  const aCtx = albedoC.getContext('2d');
  const hCtx = heightC.getContext('2d');

  aCtx.fillStyle = '#ddd3bf';
  aCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, size, size);

  // Subtle longitudinal lamellae
  for (let i = 0; i < 60; i++) {
    const x = Math.random() * size;
    aCtx.fillStyle = i % 2 === 0 ? 'rgba(190, 178, 155, 0.16)' : 'rgba(248, 244, 234, 0.14)';
    aCtx.fillRect(x, 0, 2 + Math.random() * 4, size);
  }

  // Porosity micro-pits
  for (let i = 0; i < 1800; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = Math.random() * 2.0;
    const dark = Math.random() > 0.45;
    aCtx.fillStyle = dark ? 'rgba(164, 150, 128, 0.25)' : 'rgba(248, 244, 234, 0.24)';
    aCtx.beginPath();
    aCtx.arc(x, y, r, 0, Math.PI * 2);
    aCtx.fill();

    hCtx.fillStyle = dark ? 'rgba(72,72,72,0.35)' : 'rgba(182,182,182,0.35)';
    hCtx.beginPath();
    hCtx.arc(x, y, r, 0, Math.PI * 2);
    hCtx.fill();
  }

  const map = new THREE.CanvasTexture(albedoC);
  const normalMap = heightToNormalMap(heightC, 1.5);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, normalMap };
}

/**
 * Tendon / aponeurosis glossy fibrous collagen texture.
 */
export function createTendonTextures() {
  const size = 256;
  const c = createCanvas(size, size);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#e8dfd0';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 96; i++) {
    const x = (i / 96) * size;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,252,245,0.45)' : 'rgba(195,182,162,0.35)';
    ctx.fillRect(x, 0, 1.6, size);
  }
  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  return { map };
}

/**
 * Brushed dark clinical motion-capture lab floor texture.
 */
export function createStudioFloorTexture() {
  const size = 1024;
  const c = createCanvas(size, size);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#090f19';
  ctx.fillRect(0, 0, size, size);

  // Subtle radial matte variation
  const rg = ctx.createRadialGradient(size / 2, size / 2, 40, size / 2, size / 2, size * 0.72);
  rg.addColorStop(0, 'rgba(30, 52, 82, 0.16)');
  rg.addColorStop(1, 'rgba(4, 7, 13, 0.35)');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, size, size);

  // Sub-grid (10 cm precision feel)
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= size; i += 32) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(size, i); ctx.stroke();
  }

  // Primary metric grid
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= size; i += 128) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(size, i); ctx.stroke();
  }

  // Small crosshair fiducials
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
  ctx.lineWidth = 2;
  for (let x = 0; x <= size; x += 256) {
    for (let y = 0; y <= size; y += 256) {
      ctx.beginPath();
      ctx.moveTo(x - 6, y); ctx.lineTo(x + 6, y);
      ctx.moveTo(x, y - 6); ctx.lineTo(x, y + 6);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Circular angular calibration dial decal texture beneath subject.
 */
export function createProtractorDecalTexture() {
  const size = 1024;
  const c = createCanvas(size, size);
  const ctx = c.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;

  ctx.clearRect(0, 0, size, size);

  // Outer dashed circle
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, 440, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 355, 0, Math.PI * 2);
  ctx.stroke();

  // Degree ticks
  for (let deg = 0; deg < 360; deg += 5) {
    const rad = (deg * Math.PI) / 180;
    const major = deg % 30 === 0;
    const mid = deg % 15 === 0;
    const r0 = major ? 404 : (mid ? 418 : 428);
    const r1 = 440;
    ctx.strokeStyle = major ? 'rgba(125, 211, 252, 0.72)' : 'rgba(56, 189, 248, 0.30)';
    ctx.lineWidth = major ? 3 : 1.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(rad) * r0, cy + Math.sin(rad) * r0);
    ctx.lineTo(cx + Math.cos(rad) * r1, cy + Math.sin(rad) * r1);
    ctx.stroke();

    if (major) {
      ctx.save();
      ctx.translate(cx + Math.cos(rad) * 378, cy + Math.sin(rad) * 378);
      ctx.rotate(rad + Math.PI / 2);
      ctx.fillStyle = 'rgba(186, 230, 253, 0.72)';
      ctx.font = 'bold 20px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${deg}°`, 0, 0);
      ctx.restore();
    }
  }

  // Axis crosshairs (Anterior / Posterior / Lateral)
  ctx.strokeStyle = 'rgba(249, 115, 22, 0.25)';
  ctx.lineWidth = 2;
  ctx.setLineDash([12, 10]);
  ctx.beginPath();
  ctx.moveTo(cx - 430, cy); ctx.lineTo(cx + 430, cy);
  ctx.moveTo(cx, cy - 430); ctx.lineTo(cx, cy + 430);
  ctx.stroke();
  ctx.setLineDash([]);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
