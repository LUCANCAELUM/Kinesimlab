import * as THREE from 'three';

function createCanvas(w = 512, h = 512) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function seededRandom(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/**
 * Generates crisp tangent-space normal map from a grayscale height canvas.
 */
function heightToNormalMap(heightCanvas, strength = 3.2) {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const src = heightCanvas.getContext('2d').getImageData(0, 0, w, h).data;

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
      // Sobel-like weighted kernel for clean organic curvature
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength * 0.25;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength * 0.25;
      const dz = 1.0;
      const invLen = 1.0 / Math.sqrt(dx * dx + dy * dy + dz * dz);

      const idx = (y * w + x) * 4;
      dst[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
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
 * 1024x1024 hyper-realistic striated skeletal muscle PBR texture suite:
 * - Albedo: rich arterial crimson, dark venous valleys, glistening fascia septa,
 *   branching micro-capillaries, feathered serrated aponeurosis tendon caps
 * - NormalMap: sharp Sobel tangent-space fascicle bundle relief
 * - RoughnessMap: wet epimysium glossy crests vs satin connective valleys
 * - AoMap: deep crevice occlusion between muscle bundles
 */
export function createMuscleFiberTextures(maxAnisotropy = 8) {
  const size = 1024;
  const rand = seededRandom(4207);

  const albedoC = createCanvas(size, size);
  const heightC = createCanvas(size, size);
  const roughC = createCanvas(size, size);
  const aoC = createCanvas(size, size);

  const aCtx = albedoC.getContext('2d');
  const hCtx = heightC.getContext('2d');
  const rCtx = roughC.getContext('2d');
  const oCtx = aoC.getContext('2d');

  // Deep realistic meat/muscle tissue base (warm arterial core, rich deep shadow edges)
  const baseGrad = aCtx.createLinearGradient(0, 0, size, 0);
  baseGrad.addColorStop(0.0, '#5a1015');
  baseGrad.addColorStop(0.2, '#8b191f');
  baseGrad.addColorStop(0.42, '#b0242b');
  baseGrad.addColorStop(0.56, '#9c1e24');
  baseGrad.addColorStop(0.78, '#7e151b');
  baseGrad.addColorStop(1.0, '#5a1015');
  aCtx.fillStyle = baseGrad;
  aCtx.fillRect(0, 0, size, size);

  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = '#626262'; // fairly wet satin tissue baseline
  rCtx.fillRect(0, 0, size, size);

  oCtx.fillStyle = '#e8e8e8';
  oCtx.fillRect(0, 0, size, size);

  // Macro fascicle ridges (18 bold plump rounded bundles + 3 sub-lobes each!)
  const macroBundles = 18;
  for (let i = 0; i < macroBundles; i++) {
    const u0 = i / macroBundles;
    const xCenter = (u0 + 0.5 / macroBundles) * size;
    const bw = size / macroBundles;

    const gH = hCtx.createLinearGradient(xCenter - bw * 0.5, 0, xCenter + bw * 0.5, 0);
    gH.addColorStop(0.0, '#0c0c0c');
    gH.addColorStop(0.12, '#626262');
    gH.addColorStop(0.28, '#dcdcdc');
    gH.addColorStop(0.42, '#a4a4a4'); // subtle sub-fascicle dimple
    gH.addColorStop(0.54, '#fcfcfc');
    gH.addColorStop(0.68, '#b8b8b8');
    gH.addColorStop(0.84, '#6e6e6e');
    gH.addColorStop(1.0, '#0c0c0c');
    hCtx.fillStyle = gH;
    hCtx.globalAlpha = 0.84;
    hCtx.fillRect(xCenter - bw * 0.5, 0, bw, size);

    const gA = aCtx.createLinearGradient(xCenter - bw * 0.5, 0, xCenter + bw * 0.5, 0);
    gA.addColorStop(0.0, 'rgba(22, 2, 5, 0.72)');
    gA.addColorStop(0.16, 'rgba(170, 38, 42, 0.08)');
    gA.addColorStop(0.5, 'rgba(232, 78, 68, 0.28)');
    gA.addColorStop(0.84, 'rgba(155, 32, 36, 0.08)');
    gA.addColorStop(1.0, 'rgba(22, 2, 5, 0.72)');
    aCtx.fillStyle = gA;
    aCtx.fillRect(xCenter - bw * 0.5, 0, bw, size);

    // AO deeply occludes inter-bundle canyons
    const gO = oCtx.createLinearGradient(xCenter - bw * 0.5, 0, xCenter + bw * 0.5, 0);
    gO.addColorStop(0.0, 'rgba(32, 32, 32, 0.94)');
    gO.addColorStop(0.18, 'rgba(210, 210, 210, 0.14)');
    gO.addColorStop(0.82, 'rgba(210, 210, 210, 0.14)');
    gO.addColorStop(1.0, 'rgba(32, 32, 32, 0.94)');
    oCtx.fillStyle = gO;
    oCtx.fillRect(xCenter - bw * 0.5, 0, bw, size);

    // Roughness: crests are slicker/wetter (darker), valleys are slightly rougher
    const gR = rCtx.createLinearGradient(xCenter - bw * 0.5, 0, xCenter + bw * 0.5, 0);
    gR.addColorStop(0.0, 'rgba(150, 150, 150, 0.68)');
    gR.addColorStop(0.5, 'rgba(38, 38, 38, 0.62)');
    gR.addColorStop(1.0, 'rgba(150, 150, 150, 0.68)');
    rCtx.fillStyle = gR;
    rCtx.fillRect(xCenter - bw * 0.5, 0, bw, size);
  }
  hCtx.globalAlpha = 1.0;

  // Fine myofibril individual strands (360 curved organic lines)
  const strandCount = 360;
  for (let i = 0; i < strandCount; i++) {
    const xBase = (i / strandCount) * size;
    const isFascia = i % 20 === 0 || rand() > 0.94;
    const isDeep = i % 20 === 10;
    const freq = 0.008 + rand() * 0.008;
    const amp = 1.8 + rand() * 2.8;
    const ph = rand() * Math.PI * 2;
    const lw = isFascia ? (1.4 + rand() * 2.1) : (1.1 + rand() * 1.4);

    aCtx.beginPath();
    hCtx.beginPath();
    rCtx.beginPath();
    for (let y = 0; y <= size; y += 24) {
      const px = xBase + Math.sin(y * freq + ph) * amp;
      if (y === 0) {
        aCtx.moveTo(px, y); hCtx.moveTo(px, y); rCtx.moveTo(px, y);
      } else {
        aCtx.lineTo(px, y); hCtx.lineTo(px, y); rCtx.lineTo(px, y);
      }
    }

    if (isFascia) {
      // Silvery-pink glistening endomysium connective fiber
      aCtx.strokeStyle = `rgba(242, 212, 200, ${0.24 + rand() * 0.24})`;
      hCtx.strokeStyle = 'rgba(248, 248, 248, 0.72)';
      rCtx.strokeStyle = 'rgba(42, 42, 42, 0.65)';
    } else if (isDeep) {
      // Dark venous striation crease
      aCtx.strokeStyle = `rgba(38, 4, 7, ${0.42 + rand() * 0.25})`;
      hCtx.strokeStyle = 'rgba(20, 20, 20, 0.85)';
      rCtx.strokeStyle = 'rgba(135, 135, 135, 0.62)';
    } else {
      const warm = rand() > 0.45;
      aCtx.strokeStyle = warm
        ? `rgba(${188 + Math.floor(rand() * 44)}, ${46 + Math.floor(rand() * 34)}, ${44 + Math.floor(rand() * 26)}, ${0.24 + rand() * 0.22})`
        : `rgba(${68 + Math.floor(rand() * 24)}, ${9 + Math.floor(rand() * 10)}, ${13 + Math.floor(rand() * 10)}, ${0.28 + rand() * 0.22})`;
      hCtx.strokeStyle = warm ? 'rgba(220, 220, 220, 0.52)' : 'rgba(48, 48, 48, 0.52)';
      rCtx.strokeStyle = warm ? 'rgba(54, 54, 54, 0.48)' : 'rgba(104, 104, 104, 0.48)';
    }
    aCtx.lineWidth = lw;
    hCtx.lineWidth = lw;
    rCtx.lineWidth = lw;
    aCtx.stroke();
    hCtx.stroke();
    rCtx.stroke();
  }

  // Fine sarcomere horizontal cross-striations (hyper-detailed close-up realism)
  for (let y = 0; y < size; y += 3) {
    const even = ((y / 3) | 0) % 2 === 0;
    aCtx.fillStyle = even ? 'rgba(255, 220, 210, 0.028)' : 'rgba(24, 0, 2, 0.036)';
    aCtx.fillRect(0, y, size, 1.2);
    hCtx.fillStyle = even ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';
    hCtx.fillRect(0, y, size, 1.2);
  }

  // Delicate biological marbling / micro-capillary vascular branching
  for (let v = 0; v < 26; v++) {
    let vx = rand() * size;
    let vy = rand() * size;
    aCtx.beginPath();
    aCtx.moveTo(vx, vy);
    const steps = 14 + Math.floor(rand() * 16);
    for (let s = 0; s < steps; s++) {
      vx += (rand() - 0.5) * 14;
      vy += (rand() - 0.2) * 28;
      aCtx.lineTo(vx, vy);
    }
    aCtx.strokeStyle = v % 3 === 0 ? 'rgba(62, 16, 42, 0.26)' : 'rgba(248, 228, 218, 0.14)';
    aCtx.lineWidth = 0.8 + rand() * 1.1;
    aCtx.stroke();
  }

  // Fine biological wet moisture speckles on epimysium sheen
  for (let m = 0; m < 1800; m++) {
    const mx = rand() * size;
    const my = rand() * size;
    const mr = 0.7 + rand() * 2.2;
    rCtx.fillStyle = rand() > 0.5 ? 'rgba(22, 22, 22, 0.35)' : 'rgba(130, 130, 130, 0.25)';
    rCtx.beginPath();
    rCtx.arc(mx, my, mr, 0, Math.PI * 2);
    rCtx.fill();
  }

  // Organic serrated aponeurosis / tendon blend at proximal & distal ends
  for (let x = 0; x < size; x += 2) {
    const n1 = Math.sin(x * 0.035) * 0.5 + Math.sin(x * 0.11) * 0.3 + (rand() - 0.5) * 0.28;
    const topLen = 108 + n1 * 56;
    const botLen = 108 - n1 * 56;

    const tg = aCtx.createLinearGradient(0, 0, 0, topLen);
    tg.addColorStop(0.0, 'rgba(244, 236, 222, 0.98)');
    tg.addColorStop(0.42, 'rgba(232, 214, 194, 0.72)');
    tg.addColorStop(0.75, 'rgba(218, 178, 162, 0.24)');
    tg.addColorStop(1.0, 'rgba(228, 214, 196, 0.0)');
    aCtx.fillStyle = tg;
    aCtx.fillRect(x, 0, 3, topLen);

    const bg = aCtx.createLinearGradient(0, size, 0, size - botLen);
    bg.addColorStop(0.0, 'rgba(244, 236, 222, 0.98)');
    bg.addColorStop(0.42, 'rgba(232, 214, 194, 0.72)');
    bg.addColorStop(0.75, 'rgba(218, 178, 162, 0.24)');
    bg.addColorStop(1.0, 'rgba(228, 214, 196, 0.0)');
    aCtx.fillStyle = bg;
    aCtx.fillRect(x, size - botLen, 3, botLen);

    // Tendon ends are smoother & more pearlescent
    rCtx.fillStyle = 'rgba(72, 72, 72, 0.75)';
    rCtx.fillRect(x, 0, 3, topLen * 0.58);
    rCtx.fillRect(x, size - botLen * 0.58, 3, botLen * 0.58);
  }

  const map = new THREE.CanvasTexture(albedoC);
  const normalMap = heightToNormalMap(heightC, 4.1);
  const clearcoatNormalMap = heightToNormalMap(heightC, 1.85);
  const roughnessMap = new THREE.CanvasTexture(roughC);
  const aoMap = new THREE.CanvasTexture(aoC);

  [map, normalMap, clearcoatNormalMap, roughnessMap, aoMap].forEach((t) => {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = maxAnisotropy;
  });
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, normalMap, clearcoatNormalMap, roughnessMap, aoMap };
}

/**
 * Cortical bone PBR texture set with ivory periosteum, longitudinal lamellae & micro-porosity.
 */
export function createBoneTextures(maxAnisotropy = 8) {
  const size = 512;
  const rand = seededRandom(9911);
  const albedoC = createCanvas(size, size);
  const heightC = createCanvas(size, size);
  const roughC = createCanvas(size, size);

  const aCtx = albedoC.getContext('2d');
  const hCtx = heightC.getContext('2d');
  const rCtx = roughC.getContext('2d');

  // Warm natural ivory bone base with slightly darker metaphyseal ends
  const endGrad = aCtx.createLinearGradient(0, 0, 0, size);
  endGrad.addColorStop(0.0, '#c8b99c');
  endGrad.addColorStop(0.18, '#e3dac7');
  endGrad.addColorStop(0.82, '#e3dac7');
  endGrad.addColorStop(1.0, '#c2b294');
  aCtx.fillStyle = endGrad;
  aCtx.fillRect(0, 0, size, size);

  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = '#787878';
  rCtx.fillRect(0, 0, size, size);

  // Longitudinal Haversian grain
  for (let i = 0; i < 140; i++) {
    const x = rand() * size;
    const bright = i % 2 === 0;
    aCtx.fillStyle = bright ? 'rgba(250, 246, 236, 0.22)' : 'rgba(176, 162, 138, 0.18)';
    aCtx.fillRect(x, 0, 1.5 + rand() * 3.5, size);
    hCtx.fillStyle = bright ? 'rgba(155,155,155,0.22)' : 'rgba(105,105,105,0.22)';
    hCtx.fillRect(x, 0, 1.5 + rand() * 3, size);
  }

  // Trabecular micro-pits
  for (let i = 0; i < 3200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.6 + rand() * 2.1;
    const dark = rand() > 0.44;
    aCtx.fillStyle = dark ? 'rgba(148, 134, 110, 0.24)' : 'rgba(252, 248, 240, 0.22)';
    aCtx.beginPath(); aCtx.arc(x, y, r, 0, Math.PI * 2); aCtx.fill();

    hCtx.fillStyle = dark ? 'rgba(64,64,64,0.38)' : 'rgba(192,192,192,0.32)';
    hCtx.beginPath(); hCtx.arc(x, y, r, 0, Math.PI * 2); hCtx.fill();
  }

  const map = new THREE.CanvasTexture(albedoC);
  const normalMap = heightToNormalMap(heightC, 1.8);
  const roughnessMap = new THREE.CanvasTexture(roughC);
  [map, normalMap, roughnessMap].forEach((t) => {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = maxAnisotropy;
  });
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, normalMap, roughnessMap };
}

/**
 * Glossy braided fibrous collagen tendon / aponeurosis PBR set.
 */
export function createTendonTextures(maxAnisotropy = 8) {
  const size = 512;
  const rand = seededRandom(3312);
  const albedoC = createCanvas(size, size);
  const heightC = createCanvas(size, size);
  const aCtx = albedoC.getContext('2d');
  const hCtx = heightC.getContext('2d');

  aCtx.fillStyle = '#e7dfd0';
  aCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 180; i++) {
    const x = (i / 180) * size;
    const bright = i % 2 === 0;
    aCtx.strokeStyle = bright ? 'rgba(255, 253, 248, 0.55)' : 'rgba(182, 170, 148, 0.40)';
    hCtx.strokeStyle = bright ? 'rgba(225, 225, 225, 0.65)' : 'rgba(42, 42, 42, 0.65)';
    aCtx.lineWidth = 1.6 + rand() * 1.4;
    hCtx.lineWidth = 1.6 + rand() * 1.4;

    aCtx.beginPath();
    hCtx.beginPath();
    for (let y = 0; y <= size; y += 32) {
      const px = x + Math.sin(y * 0.025 + i * 0.25) * 1.6;
      if (y === 0) { aCtx.moveTo(px, y); hCtx.moveTo(px, y); }
      else { aCtx.lineTo(px, y); hCtx.lineTo(px, y); }
    }
    aCtx.stroke();
    hCtx.stroke();
  }

  const map = new THREE.CanvasTexture(albedoC);
  const normalMap = heightToNormalMap(heightC, 2.2);
  [map, normalMap].forEach((t) => {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = maxAnisotropy;
  });
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, normalMap };
}

/**
 * Brushed dark clinical motion-capture lab floor texture.
 */
export function createStudioFloorTexture(maxAnisotropy = 8) {
  const size = 1024;
  const c = createCanvas(size, size);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#090f19';
  ctx.fillRect(0, 0, size, size);

  const rg = ctx.createRadialGradient(size / 2, size / 2, 40, size / 2, size / 2, size * 0.72);
  rg.addColorStop(0, 'rgba(30, 52, 82, 0.16)');
  rg.addColorStop(1, 'rgba(4, 7, 13, 0.38)');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.055)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= size; i += 32) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(size, i); ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= size; i += 128) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(size, i); ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.32)';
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
  tex.anisotropy = maxAnisotropy;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Circular angular calibration dial decal texture beneath subject.
 */
export function createProtractorDecalTexture(maxAnisotropy = 8) {
  const size = 1024;
  const c = createCanvas(size, size);
  const ctx = c.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;
  ctx.clearRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(cx, cy, 440, 0, Math.PI * 2); ctx.stroke();

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(cx, cy, 355, 0, Math.PI * 2); ctx.stroke();

  for (let deg = 0; deg < 360; deg += 5) {
    const rad = (deg * Math.PI) / 180;
    const major = deg % 30 === 0;
    const mid = deg % 15 === 0;
    const r0 = major ? 404 : (mid ? 418 : 428);
    ctx.strokeStyle = major ? 'rgba(125, 211, 252, 0.72)' : 'rgba(56, 189, 248, 0.30)';
    ctx.lineWidth = major ? 3 : 1.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(rad) * r0, cy + Math.sin(rad) * r0);
    ctx.lineTo(cx + Math.cos(rad) * 440, cy + Math.sin(rad) * 440);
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

  ctx.strokeStyle = 'rgba(249, 115, 22, 0.25)';
  ctx.lineWidth = 2;
  ctx.setLineDash([12, 10]);
  ctx.beginPath();
  ctx.moveTo(cx - 430, cy); ctx.lineTo(cx + 430, cy);
  ctx.moveTo(cx, cy - 430); ctx.lineTo(cx, cy + 430);
  ctx.stroke();
  ctx.setLineDash([]);

  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = maxAnisotropy;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Soft radial ambient occlusion contact shadow beneath the subject's feet.
 */
export function createContactShadowTexture() {
  const size = 256;
  const c = createCanvas(size, size);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 10, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, 'rgba(0, 0, 0, 0.78)');
  g.addColorStop(0.45, 'rgba(0, 0, 0, 0.40)');
  g.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Brushed radial studio floor roughness map (slick reflective center plinth fading to matte horizon).
 */
export function createFloorRoughnessTexture(maxAnisotropy = 8) {
  const size = 512;
  const c = createCanvas(size, size);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 18, size / 2, size / 2, size * 0.52);
  g.addColorStop(0.0, '#3e3e3e'); // subtle museum floor reflection near subject
  g.addColorStop(0.42, '#6c6c6c');
  g.addColorStop(1.0, '#c8c8c8'); // matte horizon falloff
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = maxAnisotropy;
  return tex;
}
