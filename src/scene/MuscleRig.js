import * as THREE from 'three';
import { createMuscleFiberTextures, createBoneTextures, createTendonTextures } from './pbrTextures.js';

const _tmpV1 = new THREE.Vector3();
const _tmpV2 = new THREE.Vector3();

/**
 * Creates a hyper-3D sculpted anatomical muscle belly BufferGeometry with:
 * - Asymmetric organic fusiform taper (bellyOffset)
 * - Real 3D physical longitudinal fascicle ridges (catches grazing studio highlights!)
 * - Optional longitudinal arc curve (bendX / bendZ) so muscles wrap around bones
 * - Built-in uv2 for crevice aoMap and computeTangents() for crisp Sobel normal maps
 */
function createSculptedMuscleGeometry(length, radiusMax, {
  radialSegs = 36,
  heightSegs = 28,
  bellyOffset = 0.52,
  endRatio = 0.14,
  fascicleCount = 9,
  fascicleDepth = 0.072,
  bendX = 0,
  bendZ = 0,
  flatZ = 1.0,
  twist = 0.12
} = {}) {
  const pts = [];
  for (let i = 0; i <= heightSegs; i++) {
    const t = i / heightSegs;
    const y = (t - 0.5) * length;
    const warped = t < bellyOffset
      ? (t / bellyOffset) * 0.5
      : 0.5 + ((t - bellyOffset) / (1 - bellyOffset)) * 0.5;
    const taper = Math.pow(Math.sin(warped * Math.PI), 0.70);
    const r = Math.max(radiusMax * endRatio, radiusMax * taper);
    pts.push(new THREE.Vector2(r, y));
  }

  const geo = new THREE.LatheGeometry(pts, radialSegs);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i);

    const t = Math.min(1, Math.max(0, y / Math.max(length, 1e-4) + 0.5));
    const envelope = Math.sin(t * Math.PI); // 0 at tendons, 1 at belly center
    const angle = Math.atan2(z, x) + t * twist;

    // Sharper rounded fascicle bundle domes separated by crisp deep inter-bundle canyons
    const rawWave = Math.abs(Math.sin(angle * fascicleCount * 0.5));
    const ridge = Math.pow(rawWave, 0.72);
    const micro = 0.022 * Math.sin(angle * fascicleCount * 1.5 + t * 2.4);
    const disp = 1.0 + (ridge * fascicleDepth + micro) * Math.pow(envelope, 0.72);

    x *= disp;
    z *= disp * flatZ;

    // Natural anatomical wrap curve around underlying bone
    const curveFactor = Math.sin(t * Math.PI);
    x += bendX * curveFactor;
    z += bendZ * curveFactor;

    pos.setXYZ(i, x, y, z);
  }

  // Copy UV to uv2 so aoMap darkens every physical groove
  geo.setAttribute('uv2', new THREE.BufferAttribute(new Float32Array(uv.array), 2));
  geo.computeVertexNormals();
  try {
    geo.computeTangents();
  } catch {
    // Graceful fallback if degenerate poles occur
  }
  return geo;
}

/**
 * Creates a curved tubular rib arch with natural flattening and sternal taper.
 */
function createRibArchGeometry(rx, rz, drop, radius = 0.0085, side = 1) {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(side * 0.018, 0.008, -0.095),
    new THREE.Vector3(side * rx * 0.72, -drop * 0.18, -rz * 0.76),
    new THREE.Vector3(side * rx, -drop * 0.52, -0.004),
    new THREE.Vector3(side * rx * 0.80, -drop * 0.84, rz * 0.78),
    new THREE.Vector3(side * 0.022, -drop, rz * 0.96)
  ]);
  const geo = new THREE.TubeGeometry(curve, 22, radius, 10, false);
  geo.scale(1.0, 0.72, 1.0); // Realistic flattened rib blade
  geo.computeVertexNormals();
  return geo;
}

/**
 * Dual-lobe biological Fresnel subsurface scattering + wet arterial wrap-glow shader
 * directly injected into MeshPhysicalMaterial while preserving PBR normals & shadows.
 */
function enhanceBiologicalMaterial(mat) {
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <dithering_fragment>',
      `
      // Multi-lobe living-tissue Fresnel subsurface scattering (arterial crimson + deep amber edge)
      vec3 sssV = normalize(vViewPosition);
      vec3 sssN = normalize(normal);
      float ndv = max(dot(sssN, sssV), 0.0);
      float sssBroad = pow(1.0 - ndv, 2.2);
      float sssTight = pow(1.0 - ndv, 4.4);
      vec3 sssDeep = vec3(0.46, 0.045, 0.032) * sssBroad * 0.34;
      vec3 sssWarm = vec3(0.95, 0.24, 0.12) * sssTight * 0.32;
      // Subtle translucent backlight warmth along side/upper fascicle crests
      float backWarm = clamp(0.5 + 0.5 * sssN.y, 0.0, 1.0) * pow(1.0 - ndv, 2.6);
      gl_FragColor.rgb += sssDeep + sssWarm + vec3(0.28, 0.05, 0.04) * backWarm * 0.18;
      #include <dithering_fragment>
      `
    );
  };
  mat.customProgramCacheKey = () => 'kinesim-bio-sss-v2';
  return mat;
}

/**
 * Maps normalized activation [0..1] to RGB for Anatomical, EMG Thermal, or FE Strain heatmaps.
 */
function sampleHeatmapColor(t, mode) {
  const v = Math.max(0, Math.min(1, t));
  if (mode === 'thermal') {
    if (v < 0.33) {
      const k = v / 0.33;
      return [0.06 + 0.04 * k, 0.14 + 0.56 * k, 0.42 + 0.42 * k];
    } else if (v < 0.66) {
      const k = (v - 0.33) / 0.33;
      return [0.10 + 0.85 * k, 0.70 + 0.05 * k, 0.84 - 0.72 * k];
    } else {
      const k = (v - 0.66) / 0.34;
      return [0.95 + 0.05 * k, 0.75 - 0.58 * k, 0.12 - 0.08 * k];
    }
  }
  if (mode === 'strain') {
    if (v < 0.35) {
      const k = v / 0.35;
      return [0.08, 0.28 + 0.48 * k, 0.45 - 0.05 * k];
    } else if (v < 0.7) {
      const k = (v - 0.35) / 0.35;
      return [0.08 + 0.88 * k, 0.76 + 0.08 * k, 0.40 - 0.30 * k];
    } else {
      const k = (v - 0.7) / 0.3;
      return [0.96, 0.84 - 0.66 * k, 0.10 + 0.25 * k];
    }
  }
  if (mode === 'rom') {
    if (v < 0.34) {
      const k = v / 0.34;
      return [0.06 + 0.14 * k, 0.48 + 0.24 * k, 0.42 - 0.14 * k];
    } else if (v < 0.66) {
      const k = (v - 0.34) / 0.32;
      return [0.20 + 0.78 * k, 0.72 + 0.04 * k, 0.28 - 0.22 * k];
    } else {
      const k = (v - 0.66) / 0.34;
      return [0.98, 0.76 - 0.68 * k, 0.06 + 0.38 * k];
    }
  }
  return [0.80 * v, 0.14 * v, 0.05 * v];
}

export class HumanMuscleRig {
  constructor(maxAnisotropy = 8) {
    this.root = new THREE.Group();
    this.muscles = new Map();
    this.bones = [];
    this.tendons = [];
    this.fasciaMeshes = [];
    this.skinMeshes = [];
    this.joints = {};
    this.props = {};
    this.xRayMode = false;
    this.dissectionLevel = 3.0; // 0=Bone, 1=Deep, 2=Superficial, 3=Fascia/Tendon, 4=Skin
    this.visualMode = 'anatomical';
    this.selectedMuscleName = 'Biceps Brachii';
    this.hoveredMuscleName = null;
    this.showVectors = true;
    this.showEquipment = true;
    this.currentActivations = new Map();
    this.pathologyOverlay = null;
    this.romData = null;
    this.showRomHalos = false;
    this.romHalos = new Map();
    this.dynamicFatigue = 0;
    this.elapsedS = 0;
    this.lastForceRatio = 1.0;
    this.showLineOfAction = false;
    this.asymmetry = { active: false, injuredSide: 'L', deficitPct: 0, leftGrfRatio: 1.0, rightGrfRatio: 1.0 };
    this._loaTmpA = new THREE.Vector3();
    this._loaTmpB = new THREE.Vector3();
    this._loaTmpJ = new THREE.Vector3();
    this._loaDir = new THREE.Vector3();

    const muscleTex = createMuscleFiberTextures(maxAnisotropy);
    const boneTex = createBoneTextures(maxAnisotropy);
    const tendonTex = createTendonTextures(maxAnisotropy);

    // Hyper-realistic wet glistening striated muscle physical material + dual-lobe SSS
    this.baseMuscleMat = enhanceBiologicalMaterial(new THREE.MeshPhysicalMaterial({
      map: muscleTex.map,
      normalMap: muscleTex.normalMap,
      normalScale: new THREE.Vector2(1.85, 1.85),
      clearcoatNormalMap: muscleTex.clearcoatNormalMap,
      clearcoatNormalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: muscleTex.roughnessMap,
      aoMap: muscleTex.aoMap,
      aoMapIntensity: 0.94,
      roughness: 0.30,
      metalness: 0.04,
      clearcoat: 0.78,
      clearcoatRoughness: 0.18,
      sheen: 0.56,
      sheenRoughness: 0.32,
      sheenColor: new THREE.Color('#ffaca0'),
      envMapIntensity: 1.24
    }));

    // Subtle venous blue-indigo superficial vessel material (cephalic & saphenous veins)
    this.veinMat = new THREE.MeshPhysicalMaterial({
      color: 0x26395c,
      roughness: 0.24,
      metalness: 0.05,
      clearcoat: 0.65,
      clearcoatRoughness: 0.2,
      emissive: 0x0b162e,
      emissiveIntensity: 0.25
    });

    // Pearlescent fibrous collagen tendon / aponeurosis fascia
    this.tendonMat = new THREE.MeshPhysicalMaterial({
      map: tendonTex.map,
      normalMap: tendonTex.normalMap,
      normalScale: new THREE.Vector2(1.05, 1.05),
      color: 0xf4ecde,
      roughness: 0.24,
      metalness: 0.05,
      clearcoat: 0.62,
      clearcoatRoughness: 0.16,
      sheen: 0.65,
      sheenRoughness: 0.26,
      sheenColor: new THREE.Color('#fff9f0'),
      envMapIntensity: 1.18
    });

    // Translucent fascia sheet (linea alba, IT band, thoracolumbar diamond)
    this.fasciaMat = new THREE.MeshPhysicalMaterial({
      map: tendonTex.map,
      normalMap: tendonTex.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      color: 0xeae1d0,
      roughness: 0.34,
      metalness: 0.04,
      clearcoat: 0.52,
      transparent: true,
      opacity: 0.88
    });

    // Realistic cortical bone
    this.boneMat = new THREE.MeshPhysicalMaterial({
      map: boneTex.map,
      normalMap: boneTex.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: boneTex.roughnessMap,
      roughness: 0.46,
      metalness: 0.04,
      clearcoat: 0.18,
      clearcoatRoughness: 0.5
    });

    // Hyaline articular cartilage
    this.jointMat = new THREE.MeshPhysicalMaterial({
      color: 0xc2daf2,
      roughness: 0.16,
      metalness: 0.05,
      clearcoat: 0.85,
      clearcoatRoughness: 0.15,
      transparent: true,
      opacity: 0.62
    });

    this.metalDarkMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.28,
      metalness: 0.90
    });

    this.metalChromeMat = new THREE.MeshStandardMaterial({
      color: 0xdbe4ee,
      roughness: 0.14,
      metalness: 0.96
    });

    this.rubberMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.84,
      metalness: 0.06
    });

    // Translucent clinical dermis envelope (visible when dissection > 3.0)
    this.skinMat = new THREE.MeshPhysicalMaterial({
      color: 0xe6c3ab,
      roughness: 0.44,
      metalness: 0.02,
      clearcoat: 0.14,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      side: THREE.FrontSide
    });

    this._buildSkeletonAndMuscles();
    this._buildSkinEnvelope();
    this._buildRomHalos();
    this._buildProps();
    this._buildForceVectors();
    this._buildLineOfAction();
    this.setDissectionLevel(3.0);
  }

  _buildRomHalos() {
    const specs = [
      { key: 'shoulderR', radius: 0.095 },
      { key: 'shoulderL', radius: 0.095 },
      { key: 'elbowR', radius: 0.065 },
      { key: 'elbowL', radius: 0.065 },
      { key: 'hipR', radius: 0.105 },
      { key: 'hipL', radius: 0.105 },
      { key: 'kneeR', radius: 0.082 },
      { key: 'kneeL', radius: 0.082 },
      { key: 'spine', radius: 0.125, offset: [0, 0.08, 0] }
    ];
    specs.forEach(({ key, radius, offset }) => {
      const joint = this.joints[key];
      if (!joint) return;
      const mat = new THREE.MeshBasicMaterial({
        color: 0x10b981,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
        side: THREE.DoubleSide
      });
      const sphere = new THREE.Mesh(new THREE.SphereGeometry(radius, 20, 16), mat);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(radius * 1.18, 0.0055, 8, 32),
        new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.0, depthWrite: false })
      );
      ring.rotation.x = Math.PI / 2;
      const group = new THREE.Group();
      if (offset) group.position.set(offset[0], offset[1], offset[2]);
      group.visible = false;
      group.renderOrder = 14;
      group.add(sphere, ring);
      joint.add(group);
      this.romHalos.set(key, { group, sphere, ring });
    });
  }

  setRomOverlay(romData, showHalos = false) {
    this.romData = romData;
    this.showRomHalos = showHalos;
    const active = (this.visualMode === 'rom' || showHalos) && romData?.jointScores;
    this.romHalos.forEach((entry, key) => {
      const info = active ? romData.jointScores[key] : null;
      if (!info) {
        entry.group.visible = false;
        return;
      }
      const d = info.deficit;
      // Show mild halo in full ROM mode; show only caution/impingement when used as overlay
      if (!this.showRomHalos && this.visualMode === 'rom' && d < 0.05) {
        entry.group.visible = false;
        return;
      }
      if (this.visualMode !== 'rom' && this.showRomHalos && d < 0.30) {
        entry.group.visible = false;
        return;
      }
      entry.group.visible = true;
      const [r, g, b] = sampleHeatmapColor(d, 'rom');
      const pulse = info.status === 'IMPINGEMENT'
        ? 0.55 + 0.45 * Math.sin(this.elapsedS * 8.5)
        : (info.status === 'CAUTION' ? 0.8 + 0.2 * Math.sin(this.elapsedS * 4.0) : 1.0);
      const scale = 0.92 + d * 0.26 + (info.status === 'IMPINGEMENT' ? pulse * 0.14 : 0);
      entry.group.scale.setScalar(scale);
      entry.sphere.material.color.setRGB(r, g, b);
      entry.sphere.material.opacity = (0.12 + d * 0.34) * (info.status === 'IMPINGEMENT' ? (0.65 + 0.35 * pulse) : 1);
      entry.ring.material.color.setRGB(r, g, b);
      entry.ring.material.opacity = (0.28 + d * 0.65) * pulse;
      entry.ring.rotation.z = this.elapsedS * (0.6 + d * 2.2);
    });
  }

  _addMuscle(name, parent, length, radius, pos, rot = [0, 0, 0], scale = [1, 1, 1], opts = {}) {
    const mat = this.baseMuscleMat.clone();
    // Preserve custom onBeforeCompile SSS shader on clone!
    mat.onBeforeCompile = this.baseMuscleMat.onBeforeCompile;
    mat.customProgramCacheKey = this.baseMuscleMat.customProgramCacheKey;

    const geom = createSculptedMuscleGeometry(length, radius, opts);
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    mesh.scale.set(scale[0], scale[1], scale[2]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const deepNames = new Set([
      'Erector Spinae',
      'Serratus Anterior',
      'Sternocleidomastoid'
    ]);
    const isDeep = Boolean(opts.deep) || deepNames.has(name) || (opts.bellyOffset === 0.48 && name === 'Biceps Brachii') || (name === 'Gastrocnemius' && opts.bellyOffset === 0.56) || (name === 'Hamstrings' && length === 0.305);

    mesh.userData = {
      type: 'muscle',
      muscleName: name,
      layer: isDeep ? 'deep' : 'superficial',
      baseScale: mesh.scale.clone(),
      basePos: mesh.position.clone()
    };
    parent.add(mesh);

    if (!this.muscles.has(name)) this.muscles.set(name, []);
    this.muscles.get(name).push(mesh);
    return mesh;
  }

  _addTendon(parent, geom, pos, rot = [0, 0, 0], scale = [1, 1, 1], mat = this.tendonMat) {
    const tMat = mat.clone();
    const mesh = new THREE.Mesh(geom, tMat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    mesh.scale.set(scale[0], scale[1], scale[2]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = {
      baseScale: mesh.scale.clone(),
      isFascia: mat === this.fasciaMat
    };
    parent.add(mesh);
    this.tendons.push(mesh);
    if (mat === this.fasciaMat) this.fasciaMeshes.push(mesh);
    return mesh;
  }

  _addBone(parent, geom, pos, rot = [0, 0, 0], scale = [1, 1, 1]) {
    const mesh = new THREE.Mesh(geom, this.boneMat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    mesh.scale.set(scale[0], scale[1], scale[2]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    this.bones.push(mesh);
    return mesh;
  }

  _buildSkeletonAndMuscles() {
    // Pelvis root (~0.97m above floor)
    const pelvis = new THREE.Group();
    pelvis.position.set(0, 0.97, 0);
    this.root.add(pelvis);
    this.joints.pelvis = pelvis;

    // Anatomically sculpted pelvis (sacrum, curved iliac crests, acetabula, pubic bridge)
    this._addBone(pelvis, new THREE.CylinderGeometry(0.118, 0.086, 0.115, 20), [0, -0.01, -0.012], [0.08, 0, 0], [1.22, 1.0, 0.72]);
    [-1, 1].forEach((s) => {
      this._addBone(pelvis, new THREE.SphereGeometry(0.098, 22, 16), [s * 0.116, 0.032, -0.004], [0.1, -s * 0.2, -s * 0.44], [0.64, 0.94, 1.08]);
      // Iliac crest rim tendon
      this._addTendon(pelvis, new THREE.TorusGeometry(0.072, 0.009, 10, 22, Math.PI * 1.1), [s * 0.122, 0.072, -0.002], [Math.PI / 2 - 0.15, -s * 0.35, -s * 0.2]);
      // Sculpted Gluteus Maximus (2 layered plump fascicle bundles!)
      this._addMuscle('Gluteus Maximus', pelvis, 0.185, 0.076, [s * 0.076, -0.018, -0.072], [0.16, 0, -s * 0.18], [1.05, 1.0, 0.86], { bellyOffset: 0.46, fascicleCount: 11, fascicleDepth: 0.08, bendZ: -0.018 });
      this._addMuscle('Gluteus Maximus', pelvis, 0.155, 0.062, [s * 0.106, -0.032, -0.064], [0.12, -s * 0.22, -s * 0.28], [0.95, 1.0, 0.82], { bellyOffset: 0.52, fascicleCount: 9, fascicleDepth: 0.07 });
      // Gluteus Medius fan crest
      this._addMuscle('Gluteus Medius', pelvis, 0.122, 0.048, [s * 0.136, 0.038, -0.022], [0.06, -s * 0.15, -s * 0.36], [0.85, 1.0, 0.94], { fascicleCount: 8, fascicleDepth: 0.075 });
    });
    // Pubic symphysis + sacral fascia sheet
    this._addBone(pelvis, new THREE.CylinderGeometry(0.026, 0.022, 0.125, 12), [0, -0.056, 0.056], [0, 0, Math.PI / 2]);
    this._addTendon(pelvis, new THREE.SphereGeometry(0.072, 16, 12), [0, 0.038, -0.088], [0.1, 0, 0], [1.05, 1.25, 0.22], this.fasciaMat);

    // Spine pivot (L5/S1)
    const spine = new THREE.Group();
    spine.position.set(0, 0.068, 0);
    pelvis.add(spine);
    this.joints.spine = spine;

    // Articulated lumbar/thoracic vertebrae + spinous processes + intervertebral discs
    for (let i = 0; i < 8; i++) {
      const y = 0.024 + i * 0.058;
      this._addBone(spine, new THREE.CylinderGeometry(0.026 - i * 0.0007, 0.028 - i * 0.0007, 0.036, 14), [0, y, -0.032]);
      // Cartilage disc
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.025 - i * 0.0007, 0.025 - i * 0.0007, 0.012, 12), this.jointMat);
      disc.position.set(0, y + 0.025, -0.032);
      spine.add(disc);
      // Spinous fin
      this._addBone(spine, new THREE.CapsuleGeometry(0.006, 0.032, 4, 8), [0, y - 0.008, -0.066], [1.15, 0, 0]);
    }

    // Thoracolumbar Fascia glistening diamond sheet
    this._addTendon(spine, new THREE.OctahedronGeometry(0.095, 1), [0, 0.145, -0.084], [0, 0, 0], [0.92, 1.55, 0.14], this.fasciaMat);

    // Erector Spinae, Sculpted 8-Pack Rectus Abdominis & Oblique digitations
    [-1, 1].forEach((s) => {
      this._addMuscle('Erector Spinae', spine, 0.39, 0.036, [s * 0.044, 0.215, -0.068], [0, 0, -s * 0.05], [1.0, 1.0, 0.92], { fascicleCount: 9, fascicleDepth: 0.08, bendZ: -0.01 });
      this._addMuscle('External Obliques', spine, 0.23, 0.042, [s * 0.126, 0.142, 0.032], [0.14, -s * 0.22, s * 0.14], [0.68, 1.0, 1.12], { fascicleCount: 10, fascicleDepth: 0.085, bendX: s * 0.01 });
      this._addMuscle('External Obliques', spine, 0.165, 0.032, [s * 0.104, 0.062, 0.064], [0.22, -s * 0.35, s * 0.32], [0.76, 1.0, 0.85], { fascicleCount: 7, fascicleDepth: 0.075 });

      // Asymmetric sculpted 8-pack abdominal blocks
      for (let row = 0; row < 4; row++) {
        const y = 0.046 + row * 0.063;
        const hScale = row === 0 ? 1.24 : (row === 3 ? 0.92 : 1.0);
        const wScale = row === 0 ? 0.92 : 1.12;
        this._addMuscle('Rectus Abdominis', spine, 0.056 * hScale, 0.032, [s * 0.036, y, 0.098 - row * 0.002], [0.04, -s * 0.08, 0], [wScale, 1.0, 0.56], { fascicleCount: 6, fascicleDepth: 0.065, bendZ: 0.008 });
        // Tendinous horizontal intersection
        if (row < 3) {
          this._addTendon(spine, new THREE.CylinderGeometry(0.0045, 0.0045, 0.068, 8), [s * 0.036, y + 0.032, 0.104], [0, 0, Math.PI / 2], [1, 1, 0.5], this.fasciaMat);
        }
      }
    });
    // Linea alba central collagen seam
    this._addTendon(spine, new THREE.CapsuleGeometry(0.0045, 0.27, 4, 8), [0, 0.145, 0.106], [0, 0, 0], [1, 1, 0.5], this.fasciaMat);

    // Ribcage / Thoracic Group
    const ribcage = new THREE.Group();
    ribcage.position.set(0, 0.36, 0);
    spine.add(ribcage);
    this.joints.ribcage = ribcage;

    // 9 pairs of tapered curved flattened ribs
    const ribSpecs = [
      { y: 0.152, rx: 0.118, rz: 0.088, drop: 0.030 },
      { y: 0.128, rx: 0.142, rz: 0.106, drop: 0.038 },
      { y: 0.102, rx: 0.158, rz: 0.119, drop: 0.044 },
      { y: 0.075, rx: 0.166, rz: 0.126, drop: 0.048 },
      { y: 0.046, rx: 0.166, rz: 0.126, drop: 0.050 },
      { y: 0.017, rx: 0.160, rz: 0.120, drop: 0.048 },
      { y: -0.012, rx: 0.148, rz: 0.112, drop: 0.044 },
      { y: -0.040, rx: 0.132, rz: 0.098, drop: 0.038 }
    ];
    ribSpecs.forEach((r) => {
      [-1, 1].forEach((s) => {
        const ribGeo = createRibArchGeometry(r.rx, r.rz, r.drop, 0.0085, s);
        this._addBone(ribcage, ribGeo, [0, r.y, 0.004]);
      });
    });

    // Sculpted Manubrium & Sternum
    this._addBone(ribcage, new THREE.CylinderGeometry(0.028, 0.019, 0.058, 12), [0, 0.120, 0.116], [-0.14, 0, 0], [1.15, 1.0, 0.36]);
    this._addBone(ribcage, new THREE.CapsuleGeometry(0.016, 0.135, 6, 12), [0, 0.022, 0.126], [0, 0, 0], [1.1, 1.0, 0.38]);

    [-1, 1].forEach((s) => {
      // S-curved Clavicle
      const clavCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(s * 0.022, 0.142, 0.106),
        new THREE.Vector3(s * 0.098, 0.156, 0.088),
        new THREE.Vector3(s * 0.175, 0.152, 0.038),
        new THREE.Vector3(s * 0.214, 0.144, 0.006)
      ]);
      this._addBone(ribcage, new THREE.TubeGeometry(clavCurve, 16, 0.0115, 10, false), [0, 0, 0]);

      // Contoured Scapula plate + scapular spine ridge
      this._addBone(ribcage, new THREE.SphereGeometry(0.072, 16, 12), [s * 0.108, 0.076, -0.104], [0.15, -s * 0.22, s * 0.18], [0.78, 1.18, 0.18]);
      this._addBone(ribcage, new THREE.CapsuleGeometry(0.009, 0.11, 4, 8), [s * 0.125, 0.126, -0.108], [0, 0, Math.PI / 2 - s * 0.22]);

      // Pectoralis Major: 3 sweeping hyper-3D fan bundles (Clavicular, Sternal, Costal)
      this._addMuscle('Pectoralis Major', ribcage, 0.175, 0.038, [s * 0.102, 0.116, 0.102], [0.18, -s * 0.34, -s * 1.14], [1.0, 1.0, 0.56], { fascicleCount: 9, fascicleDepth: 0.085, bendZ: 0.018 });
      this._addMuscle('Pectoralis Major', ribcage, 0.182, 0.048, [s * 0.092, 0.068, 0.114], [0.08, -s * 0.28, -s * 1.38], [1.02, 1.0, 0.56], { fascicleCount: 11, fascicleDepth: 0.09, bendZ: 0.022 });
      this._addMuscle('Pectoralis Major', ribcage, 0.168, 0.038, [s * 0.098, 0.024, 0.108], [0.02, -s * 0.32, -s * 1.56], [0.96, 1.0, 0.50], { fascicleCount: 8, fascicleDepth: 0.08, bendZ: 0.016 });

      // Latissimus Dorsi: 3 layered sweeping back wings
      this._addMuscle('Latissimus Dorsi', ribcage, 0.285, 0.056, [s * 0.122, -0.012, -0.076], [0.14, s * 0.12, s * 0.34], [0.98, 1.0, 0.48], { bellyOffset: 0.62, fascicleCount: 10, fascicleDepth: 0.085, bendX: s * 0.014 });
      this._addMuscle('Latissimus Dorsi', ribcage, 0.235, 0.044, [s * 0.142, 0.038, -0.062], [0.18, s * 0.26, s * 0.48], [0.90, 1.0, 0.46], { bellyOffset: 0.60, fascicleCount: 8, fascicleDepth: 0.08 });
      this._addMuscle('Latissimus Dorsi', ribcage, 0.135, 0.034, [s * 0.126, 0.088, -0.096], [0.10, -s * 0.15, s * 0.92], [0.92, 1.0, 0.54], { fascicleCount: 7, fascicleDepth: 0.075 }); // Teres Major / Infraspinatus

      // Trapezius: Upper collar + Mid + Lower diamond
      this._addMuscle('Trapezius', ribcage, 0.195, 0.044, [s * 0.088, 0.172, -0.052], [0.08, 0, -s * 0.94], [1.0, 1.0, 0.62], { fascicleCount: 9, fascicleDepth: 0.08, bendZ: -0.012 });
      this._addMuscle('Trapezius', ribcage, 0.165, 0.042, [s * 0.054, 0.098, -0.108], [0.04, 0, -s * 0.28], [1.02, 1.0, 0.46], { fascicleCount: 8, fascicleDepth: 0.075 });
      this._addMuscle('Trapezius', ribcage, 0.145, 0.030, [s * 0.038, 0.012, -0.104], [0, 0, s * 0.32], [0.92, 1.0, 0.42], { fascicleCount: 7, fascicleDepth: 0.07 });

      // Serratus Anterior finger slips wrapping lateral ribs
      for (let k = 0; k < 4; k++) {
        this._addMuscle('Serratus Anterior', ribcage, 0.088, 0.017, [s * 0.158, -0.02 + k * 0.032, 0.046 - k * 0.004], [0.26, s * 0.42, -s * 1.12], [0.85, 1.0, 0.48], { fascicleCount: 5, fascicleDepth: 0.07 });
      }
    });

    // Neck & Anatomically Sculpted Écorché Head
    const headPivot = new THREE.Group();
    headPivot.position.set(0, 0.185, 0);
    ribcage.add(headPivot);
    this.joints.head = headPivot;

    // Cervical vertebrae
    for (let i = 0; i < 4; i++) {
      this._addBone(headPivot, new THREE.CylinderGeometry(0.019, 0.022, 0.024, 12), [0, 0.012 + i * 0.026, -0.012]);
    }
    // Contoured cranium + occipital back
    this._addBone(headPivot, new THREE.SphereGeometry(0.097, 32, 26), [0, 0.175, 0.004], [-0.06, 0, 0], [0.86, 1.05, 0.99]);
    this._addBone(headPivot, new THREE.SphereGeometry(0.072, 20, 16), [0, 0.145, -0.042], [0, 0, 0], [0.95, 0.92, 0.88]);
    // Supraorbital brow ridge
    this._addBone(headPivot, new THREE.CapsuleGeometry(0.012, 0.088, 6, 12), [0, 0.168, 0.078], [0, 0, Math.PI / 2], [0.9, 1.0, 0.85]);
    // Nasal bridge bone
    this._addBone(headPivot, new THREE.ConeGeometry(0.016, 0.046, 10), [0, 0.136, 0.096], [-0.28, 0, 0], [0.75, 1.0, 0.95]);
    // Maxilla & sculpted jawbone (mandible)
    this._addBone(headPivot, new THREE.SphereGeometry(0.056, 20, 16), [0, 0.108, 0.048], [0.12, 0, 0], [1.05, 0.82, 0.92]);
    this._addBone(headPivot, new THREE.CapsuleGeometry(0.032, 0.042, 8, 16), [0, 0.078, 0.054], [0.35, 0, 0], [1.18, 1.0, 0.98]);

    // Deep orbital sockets + museum-grade polished sclera globes & muscular head cap
    const socketMat = new THREE.MeshStandardMaterial({ color: 0x090e17, roughness: 0.92, metalness: 0.05 });
    const scleraMat = new THREE.MeshPhysicalMaterial({ color: 0xdfd8cc, roughness: 0.12, metalness: 0.04, clearcoat: 0.95, clearcoatRoughness: 0.08 });
    [-1, 1].forEach((s) => {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.020, 16, 14), socketMat);
      eye.position.set(s * 0.031, 0.150, 0.082);
      eye.scale.set(1.12, 0.82, 0.52);
      headPivot.add(eye);
      const globe = new THREE.Mesh(new THREE.SphereGeometry(0.0115, 14, 12), scleraMat);
      globe.position.set(s * 0.030, 0.149, 0.088);
      headPivot.add(globe);
      // Zygomatic cheekbone arch
      this._addBone(headPivot, new THREE.CapsuleGeometry(0.010, 0.048, 6, 10), [s * 0.056, 0.126, 0.062], [0.1, s * 0.45, Math.PI / 2 - s * 0.12]);
      // Masseter jaw muscle
      this._addMuscle('Sternocleidomastoid', headPivot, 0.052, 0.021, [s * 0.052, 0.098, 0.032], [0.18, 0, s * 0.08], [0.65, 1.0, 1.08], { fascicleCount: 6, fascicleDepth: 0.08 });
      // Temporalis fan on side of skull
      this._addMuscle('Sternocleidomastoid', headPivot, 0.076, 0.028, [s * 0.072, 0.168, 0.012], [0.22, -s * 0.15, -s * 0.18], [0.42, 1.0, 1.15], { fascicleCount: 7, fascicleDepth: 0.07 });
      // Neck Sternocleidomastoid strap
      this._addMuscle('Sternocleidomastoid', headPivot, 0.118, 0.016, [s * 0.042, 0.046, 0.028], [0.26, 0, s * 0.36], [1.0, 1.0, 0.9], { fascicleCount: 6, fascicleDepth: 0.075 });
    });

    // Build Bilateral Hyper-3D Arms
    const buildArm = (side) => {
      const s = side === 'R' ? 1 : -1;
      const shoulder = new THREE.Group();
      shoulder.position.set(s * 0.215, 0.118, 0);
      ribcage.add(shoulder);
      this.joints[`shoulder${side}`] = shoulder;

      // Hyaline articular glenohumeral capsule
      shoulder.add(new THREE.Mesh(new THREE.SphereGeometry(0.044, 18, 16), this.jointMat));

      // Multipennate Deltoids: 5 distinct sculpted lobe strips wrapping shoulder cap!
      this._addMuscle('Deltoids', shoulder, 0.145, 0.034, [s * 0.010, -0.028, 0.038], [-0.26, 0, s * 0.14], [0.88, 1.0, 0.78], { fascicleCount: 8, fascicleDepth: 0.085, bendZ: 0.012 });
      this._addMuscle('Deltoids', shoulder, 0.152, 0.032, [s * 0.032, -0.026, 0.022], [-0.14, s * 0.25, s * 0.20], [0.86, 1.0, 0.85], { fascicleCount: 7, fascicleDepth: 0.085, bendX: s * 0.012 });
      this._addMuscle('Deltoids', shoulder, 0.156, 0.036, [s * 0.040, -0.026, 0.0], [0, 0, s * 0.22], [0.86, 1.0, 0.88], { fascicleCount: 8, fascicleDepth: 0.09, bendX: s * 0.015 });
      this._addMuscle('Deltoids', shoulder, 0.148, 0.032, [s * 0.032, -0.026, -0.022], [0.14, -s * 0.25, s * 0.20], [0.86, 1.0, 0.85], { fascicleCount: 7, fascicleDepth: 0.085, bendX: s * 0.012 });
      this._addMuscle('Deltoids', shoulder, 0.142, 0.034, [s * 0.010, -0.028, -0.038], [0.26, 0, s * 0.14], [0.88, 1.0, 0.78], { fascicleCount: 8, fascicleDepth: 0.085, bendZ: -0.012 });

      // Humerus + rounded condyles
      this._addBone(shoulder, new THREE.CylinderGeometry(0.018, 0.015, 0.30, 16), [0, -0.15, 0]);
      this._addBone(shoulder, new THREE.SphereGeometry(0.024, 14, 12), [0, 0, 0]);
      this._addBone(shoulder, new THREE.CapsuleGeometry(0.014, 0.038, 6, 10), [0, -0.298, 0], [0, 0, Math.PI / 2]);

      // Biceps Brachii: Long Head (lateral peak) + Short Head (medial) + deep Brachialis
      this._addMuscle('Biceps Brachii', shoulder, 0.212, 0.029, [s * 0.016, -0.155, 0.035], [0, 0, -s * 0.03], [0.92, 1.0, 1.06], { bellyOffset: 0.44, fascicleCount: 9, fascicleDepth: 0.09, bendZ: 0.012 });
      this._addMuscle('Biceps Brachii', shoulder, 0.198, 0.027, [-s * 0.014, -0.158, 0.032], [0, 0, s * 0.04], [0.90, 1.0, 0.98], { bellyOffset: 0.43, fascicleCount: 8, fascicleDepth: 0.085, bendZ: 0.010 });
      this._addMuscle('Biceps Brachii', shoulder, 0.135, 0.026, [s * 0.026, -0.228, 0.014], [0.06, 0, -s * 0.08], [0.85, 1.0, 0.90], { bellyOffset: 0.48, fascicleCount: 7, fascicleDepth: 0.08 }); // Brachialis
      // Distal Biceps Tendon + Bicipital Aponeurosis
      this._addTendon(shoulder, new THREE.CapsuleGeometry(0.0075, 0.056, 6, 10), [0, -0.268, 0.024]);
      // Superficial Cephalic Vein tracing along lateral deltopectoral groove & biceps
      const cephCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(s * 0.022, -0.04, 0.042),
        new THREE.Vector3(s * 0.034, -0.13, 0.054),
        new THREE.Vector3(s * 0.028, -0.21, 0.048),
        new THREE.Vector3(s * 0.016, -0.28, 0.034)
      ]);
      const cephVein = new THREE.Mesh(new THREE.TubeGeometry(cephCurve, 18, 0.0024, 6, false), this.veinMat);
      shoulder.add(cephVein);
      this.tendons.push(cephVein);
      cephVein.userData = { baseScale: cephVein.scale.clone(), isFascia: true, isVein: true };

      // Triceps Brachii: Horseshoe (Long, Lateral, Medial heads) + broad flat distal tendon
      this._addMuscle('Triceps Brachii', shoulder, 0.228, 0.030, [-s * 0.014, -0.145, -0.036], [0, 0, s * 0.04], [0.92, 1.0, 0.95], { bellyOffset: 0.56, fascicleCount: 9, fascicleDepth: 0.088, bendZ: -0.012 });
      this._addMuscle('Triceps Brachii', shoulder, 0.198, 0.028, [s * 0.018, -0.142, -0.032], [0, 0, -s * 0.09], [0.90, 1.0, 0.92], { bellyOffset: 0.58, fascicleCount: 8, fascicleDepth: 0.088, bendX: s * 0.008 });
      this._addMuscle('Triceps Brachii', shoulder, 0.138, 0.024, [0, -0.205, -0.028], [0, 0, 0], [0.95, 1.0, 0.85], { bellyOffset: 0.46, fascicleCount: 7, fascicleDepth: 0.075 });
      this._addTendon(shoulder, new THREE.CapsuleGeometry(0.012, 0.058, 6, 10), [0, -0.258, -0.024], [0, 0, 0], [1.25, 1.0, 0.45]);

      // Elbow pivot
      const elbow = new THREE.Group();
      elbow.position.set(0, -0.30, 0);
      shoulder.add(elbow);
      this.joints[`elbow${side}`] = elbow;

      elbow.add(new THREE.Mesh(new THREE.SphereGeometry(0.028, 16, 14), this.jointMat));
      // Dual Radius & Ulna bones
      this._addBone(elbow, new THREE.CylinderGeometry(0.010, 0.0075, 0.255, 12), [s * 0.011, -0.128, 0.004]);
      this._addBone(elbow, new THREE.CylinderGeometry(0.011, 0.007, 0.26, 12), [-s * 0.010, -0.130, -0.004]);

      // Hyper-3D Forearm: Brachioradialis, Flexor mass, Extensor ridge + wrist tendons
      this._addMuscle('Forearm Flexors', elbow, 0.215, 0.025, [s * 0.020, -0.088, 0.012], [0.06, 0, -s * 0.08], [0.92, 1.0, 0.96], { bellyOffset: 0.66, fascicleCount: 8, fascicleDepth: 0.085, bendX: s * 0.008 });
      this._addMuscle('Forearm Flexors', elbow, 0.195, 0.026, [-s * 0.010, -0.102, 0.018], [0, 0, s * 0.04], [0.92, 1.0, 0.86], { bellyOffset: 0.68, fascicleCount: 8, fascicleDepth: 0.082 });
      this._addMuscle('Forearm Flexors', elbow, 0.188, 0.022, [s * 0.012, -0.105, -0.016], [0, 0, -s * 0.04], [0.90, 1.0, 0.84], { bellyOffset: 0.65, fascicleCount: 7, fascicleDepth: 0.08 });
      // Delicate visible wrist flexor tendons
      [-0.010, 0, 0.010].forEach((tx) => {
        this._addTendon(elbow, new THREE.CylinderGeometry(0.0032, 0.0028, 0.075, 6), [tx, -0.228, 0.013]);
      });

      // Sculpted anatomical Hand (metacarpal palm + opposable thumb + 4 fingers!)
      const hand = new THREE.Group();
      hand.position.set(0, -0.272, 0.006);
      elbow.add(hand);
      this.joints[`hand${side}`] = hand;
      this._addBone(hand, new THREE.SphereGeometry(0.028, 14, 12), [0, -0.022, 0], [0, 0, 0], [1.05, 1.35, 0.42]);
      // Opposable thumb
      this._addBone(hand, new THREE.CapsuleGeometry(0.008, 0.036, 4, 8), [s * 0.028, -0.024, 0.014], [-0.4, 0, -s * 0.55]);
      // 4 articulated fingers
      [-0.018, -0.006, 0.006, 0.018].forEach((fx, fi) => {
        const flen = fi === 1 || fi === 2 ? 0.042 : (fi === 0 ? 0.036 : 0.032);
        this._addBone(hand, new THREE.CapsuleGeometry(0.0055, flen, 4, 8), [fx, -0.064 - (fi === 1 ? 0.004 : 0), 0.012], [-0.38, 0, 0]);
      });
    };
    buildArm('R');
    buildArm('L');

    // Build Bilateral Hyper-3D Legs
    const buildLeg = (side) => {
      const s = side === 'R' ? 1 : -1;
      const hip = new THREE.Group();
      hip.position.set(s * 0.105, -0.04, 0);
      pelvis.add(hip);
      this.joints[`hip${side}`] = hip;

      hip.add(new THREE.Mesh(new THREE.SphereGeometry(0.050, 18, 16), this.jointMat));
      // Femur + condyles
      this._addBone(hip, new THREE.CylinderGeometry(0.026, 0.022, 0.425, 16), [0, -0.212, 0]);
      this._addBone(hip, new THREE.CapsuleGeometry(0.018, 0.052, 6, 12), [0, -0.428, 0], [0, 0, Math.PI / 2]);

      // Hyper-3D Quadriceps: Rectus Femoris + sweeping Vastus Lateralis + teardrop VMO!
      this._addMuscle('Quadriceps', hip, 0.362, 0.042, [0, -0.206, 0.050], [0.02, 0, 0], [0.94, 1.0, 0.88], { bellyOffset: 0.56, fascicleCount: 10, fascicleDepth: 0.095, bendZ: 0.016 });
      this._addMuscle('Quadriceps', hip, 0.352, 0.049, [s * 0.042, -0.202, 0.026], [0, 0, s * 0.06], [0.88, 1.0, 0.96], { bellyOffset: 0.58, fascicleCount: 11, fascicleDepth: 0.095, bendX: s * 0.018 }); // Vastus Lateralis sweep
      this._addMuscle('Quadriceps', hip, 0.275, 0.042, [-s * 0.036, -0.268, 0.034], [0, 0, -s * 0.09], [0.92, 1.0, 0.95], { bellyOffset: 0.36, fascicleCount: 9, fascicleDepth: 0.09, bendX: -s * 0.012 }); // Teardrop VMO!
      // Sartorius diagonal strap + Inner Adductor Magnus mass
      this._addMuscle('Quadriceps', hip, 0.385, 0.020, [-s * 0.018, -0.212, 0.046], [0.04, 0, -s * 0.24], [0.86, 1.0, 0.72], { fascicleCount: 6, fascicleDepth: 0.075 });
      this._addMuscle('Hamstrings', hip, 0.305, 0.042, [-s * 0.048, -0.195, -0.004], [0, 0, -s * 0.06], [0.85, 1.0, 0.95], { bellyOffset: 0.62, fascicleCount: 8, fascicleDepth: 0.08 }); // Adductor Magnus

      // Glistening silver Iliotibial (IT) Band collagen sheet down lateral thigh
      this._addTendon(hip, new THREE.CapsuleGeometry(0.015, 0.34, 6, 10), [s * 0.076, -0.228, 0.006], [0, 0, -s * 0.03], [0.42, 1.0, 1.35], this.fasciaMat);
      // Quadriceps distal tendon over knee
      this._addTendon(hip, new THREE.CapsuleGeometry(0.018, 0.056, 6, 10), [0, -0.398, 0.040], [0, 0, 0], [1.18, 1.0, 0.56]);
      // Superficial Great Saphenous Vein tracing down anteromedial thigh toward knee
      const saphThighCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-s * 0.032, -0.05, 0.044),
        new THREE.Vector3(-s * 0.052, -0.17, 0.048),
        new THREE.Vector3(-s * 0.056, -0.29, 0.036),
        new THREE.Vector3(-s * 0.042, -0.40, 0.022)
      ]);
      const saphThighVein = new THREE.Mesh(new THREE.TubeGeometry(saphThighCurve, 18, 0.0028, 6, false), this.veinMat);
      hip.add(saphThighVein);
      this.tendons.push(saphThighVein);
      saphThighVein.userData = { baseScale: saphThighVein.scale.clone(), isFascia: true, isVein: true };

      // Hamstrings: Biceps Femoris + Semitendinosus + Semimembranosus
      this._addMuscle('Hamstrings', hip, 0.35, 0.039, [s * 0.030, -0.205, -0.044], [0, 0, s * 0.04], [0.94, 1.0, 0.92], { bellyOffset: 0.52, fascicleCount: 9, fascicleDepth: 0.09, bendZ: -0.014 });
      this._addMuscle('Hamstrings', hip, 0.345, 0.037, [-s * 0.024, -0.208, -0.046], [0, 0, -s * 0.03], [0.90, 1.0, 0.90], { bellyOffset: 0.56, fascicleCount: 9, fascicleDepth: 0.09, bendZ: -0.012 });

      // Knee pivot
      const knee = new THREE.Group();
      knee.position.set(0, -0.435, 0);
      hip.add(knee);
      this.joints[`knee${side}`] = knee;

      // Hyaline Knee Capsule + Sculpted Patella + Patellar Tendon
      knee.add(new THREE.Mesh(new THREE.SphereGeometry(0.039, 18, 16), this.jointMat));
      this._addBone(knee, new THREE.SphereGeometry(0.025, 16, 14), [0, 0.008, 0.045], [0.1, 0, 0], [1.02, 1.12, 0.62]);
      this._addTendon(knee, new THREE.CapsuleGeometry(0.012, 0.056, 6, 10), [0, -0.034, 0.039], [0, 0, 0], [1.1, 1.0, 0.62]);

      // Tibia + Fibula
      this._addBone(knee, new THREE.CylinderGeometry(0.022, 0.016, 0.415, 16), [0, -0.21, 0]);
      this._addBone(knee, new THREE.CylinderGeometry(0.0085, 0.007, 0.39, 10), [s * 0.029, -0.21, -0.010]);

      // Hyper-3D Calves: Sharp diamond Gastrocnemius heads + Soleus + Peroneus + Tibialis Anterior
      this._addMuscle('Gastrocnemius', knee, 0.222, 0.035, [s * 0.022, -0.132, -0.042], [0.06, 0, -s * 0.08], [0.96, 1.0, 0.96], { bellyOffset: 0.64, fascicleCount: 9, fascicleDepth: 0.09, bendZ: -0.012 });
      this._addMuscle('Gastrocnemius', knee, 0.232, 0.038, [-s * 0.020, -0.142, -0.044], [0.06, 0, s * 0.06], [1.0, 1.0, 0.98], { bellyOffset: 0.62, fascicleCount: 9, fascicleDepth: 0.092, bendZ: -0.014 });
      this._addMuscle('Gastrocnemius', knee, 0.245, 0.034, [0, -0.225, -0.032], [0, 0, 0], [1.08, 1.0, 0.85], { bellyOffset: 0.56, fascicleCount: 8, fascicleDepth: 0.075 }); // Deep Soleus flare
      // Thick tapered Calcaneal (Achilles) Tendon!
      this._addTendon(knee, new THREE.CylinderGeometry(0.018, 0.011, 0.175, 12), [0, -0.328, -0.036], [0, 0, 0], [0.95, 1.0, 0.82]);
      // Lower-leg Great Saphenous Vein tracing along medial calf border
      const saphCalfCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-s * 0.038, -0.03, 0.014),
        new THREE.Vector3(-s * 0.044, -0.14, 0.006),
        new THREE.Vector3(-s * 0.032, -0.26, 0.004),
        new THREE.Vector3(-s * 0.020, -0.37, 0.010)
      ]);
      const saphCalfVein = new THREE.Mesh(new THREE.TubeGeometry(saphCalfCurve, 16, 0.0023, 6, false), this.veinMat);
      knee.add(saphCalfVein);
      this.tendons.push(saphCalfVein);
      saphCalfVein.userData = { baseScale: saphCalfVein.scale.clone(), isFascia: true, isVein: true };

      // Tibialis Anterior + Peroneus Longus lateral shin ridge
      this._addMuscle('Tibialis Anterior', knee, 0.265, 0.026, [s * 0.015, -0.178, 0.028], [0, 0, -s * 0.04], [0.88, 1.0, 0.84], { bellyOffset: 0.66, fascicleCount: 8, fascicleDepth: 0.085 });
      this._addMuscle('Tibialis Anterior', knee, 0.255, 0.021, [s * 0.034, -0.178, -0.002], [0, 0, 0], [0.76, 1.0, 0.88], { bellyOffset: 0.64, fascicleCount: 6, fascicleDepth: 0.08 });

      // Anatomically Arched Foot (calcaneus heel + arch + forefoot pad + toes)
      const foot = new THREE.Group();
      foot.position.set(0, -0.43, 0);
      knee.add(foot);
      this.joints[`foot${side}`] = foot;
      this._addBone(foot, new THREE.SphereGeometry(0.034, 16, 12), [0, -0.016, -0.028], [0.22, 0, 0], [1.05, 0.88, 1.25]); // Heel calcaneus
      this._addBone(foot, new THREE.CapsuleGeometry(0.026, 0.115, 8, 14), [0, -0.014, 0.056], [Math.PI / 2 - 0.14, 0, 0], [1.38, 1.0, 0.68]); // Arch/instep
      this._addBone(foot, new THREE.SphereGeometry(0.038, 16, 12), [0, -0.026, 0.128], [0, 0, 0], [1.18, 0.44, 1.02]); // Forefoot pad
      // Sculpted toes row
      for (let t = 0; t < 5; t++) {
        const tx = s * (-0.028 + t * 0.014);
        const tr = t === 0 ? 0.010 : 0.0072 - t * 0.0005;
        this._addBone(foot, new THREE.CapsuleGeometry(tr, 0.024 - t * 0.002, 4, 8), [tx, -0.029, 0.168 - t * 0.005], [Math.PI / 2, 0, 0]);
      }
    };
    buildLeg('R');
    buildLeg('L');
  }

  _buildSkinEnvelope() {
    const addSkin = (parent, geo, pos, rot = [0, 0, 0], scale = [1, 1, 1]) => {
      const m = new THREE.Mesh(geo, this.skinMat);
      m.position.set(pos[0], pos[1], pos[2]);
      m.rotation.set(rot[0], rot[1], rot[2]);
      m.scale.set(scale[0], scale[1], scale[2]);
      m.visible = false;
      m.renderOrder = 10;
      parent.add(m);
      this.skinMeshes.push(m);
      return m;
    };

    const { pelvis, spine, ribcage, head } = this.joints;
    addSkin(pelvis, new THREE.CapsuleGeometry(0.145, 0.08, 10, 20), [0, 0.0, -0.015], [0, 0, Math.PI / 2], [0.85, 1.0, 0.88]);
    addSkin(spine, new THREE.CapsuleGeometry(0.155, 0.25, 10, 20), [0, 0.16, 0.004], [0, 0, 0], [1.05, 1.0, 0.78]);
    addSkin(ribcage, new THREE.CapsuleGeometry(0.188, 0.16, 10, 24), [0, 0.06, 0.005], [0, 0, 0], [1.14, 1.0, 0.76]);
    addSkin(head, new THREE.SphereGeometry(0.118, 24, 20), [0, 0.15, 0.008], [0, 0, 0], [0.88, 1.12, 0.98]);
    addSkin(head, new THREE.CylinderGeometry(0.056, 0.068, 0.105, 14), [0, 0.04, 0.005]);

    ['R', 'L'].forEach((side) => {
      const s = side === 'R' ? 1 : -1;
      addSkin(this.joints[`shoulder${side}`], new THREE.CapsuleGeometry(0.060, 0.24, 8, 16), [s * 0.008, -0.14, 0]);
      addSkin(this.joints[`elbow${side}`], new THREE.CapsuleGeometry(0.044, 0.21, 8, 14), [0, -0.13, 0]);
      addSkin(this.joints[`hip${side}`], new THREE.CapsuleGeometry(0.092, 0.34, 8, 18), [0, -0.21, 0]);
      addSkin(this.joints[`knee${side}`], new THREE.CapsuleGeometry(0.064, 0.33, 8, 16), [0, -0.20, -0.008]);
    });
  }

  _buildDumbbell() {
    const group = new THREE.Group();
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.175, 16), this.metalChromeMat);
    handle.rotation.z = Math.PI / 2;
    group.add(handle);

    [-0.084, 0.084].forEach((x) => {
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.034, 8), this.rubberMat);
      plate.rotation.z = Math.PI / 2;
      plate.position.x = x;
      plate.castShadow = true;
      group.add(plate);

      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.040, 14), this.metalDarkMat);
      cap.rotation.z = Math.PI / 2;
      cap.position.x = x;
      group.add(cap);
    });
    return group;
  }

  _buildBarbell(width = 1.48, plateRadius = 0.18) {
    const group = new THREE.Group();
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, width, 18), this.metalChromeMat);
    bar.rotation.z = Math.PI / 2;
    bar.castShadow = true;
    group.add(bar);

    [-width * 0.41, width * 0.41].forEach((x) => {
      const outer = new THREE.Mesh(new THREE.CylinderGeometry(plateRadius, plateRadius, 0.044, 28), this.rubberMat);
      outer.rotation.z = Math.PI / 2;
      outer.position.x = x;
      outer.castShadow = true;
      group.add(outer);

      const rim = new THREE.Mesh(new THREE.CylinderGeometry(plateRadius * 0.48, plateRadius * 0.48, 0.050, 18), this.metalDarkMat);
      rim.rotation.z = Math.PI / 2;
      rim.position.x = x;
      group.add(rim);

      const accent = new THREE.Mesh(new THREE.TorusGeometry(plateRadius * 0.85, 0.008, 8, 32), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
      accent.rotation.y = Math.PI / 2;
      accent.position.x = x + (x > 0 ? 0.023 : -0.023);
      group.add(accent);
    });
    return group;
  }

  _buildProps() {
    const dbR = this._buildDumbbell();
    dbR.position.set(0, -0.046, 0.012);
    this.joints.handR.add(dbR);
    this.props.dumbbellR = dbR;

    const dbL = this._buildDumbbell();
    dbL.position.set(0, -0.046, 0.012);
    this.joints.handL.add(dbL);
    this.props.dumbbellL = dbL;

    const squatBar = this._buildBarbell(1.52, 0.19);
    squatBar.position.set(0, 0.155, -0.068);
    this.joints.ribcage.add(squatBar);
    this.props.squatBar = squatBar;

    const handBar = this._buildBarbell(1.38, 0.16);
    handBar.visible = false;
    this.root.add(handBar);
    this.props.handBar = handBar;

    this.setEquipmentMode('dumbbell');
  }

  _buildForceVectors() {
    this.vectorGroup = new THREE.Group();
    this.root.add(this.vectorGroup);

    const arrowDir = new THREE.Vector3(0, 1, 0);
    this.grfArrowR = new THREE.ArrowHelper(arrowDir, new THREE.Vector3(0.105, 0.01, 0.03), 0.45, 0x38bdf8, 0.08, 0.045);
    this.grfArrowL = new THREE.ArrowHelper(arrowDir, new THREE.Vector3(-0.105, 0.01, 0.03), 0.45, 0x38bdf8, 0.08, 0.045);
    // Sculpted 3-axis gyroscopic Center-of-Mass (CoM) gimbal marker
    this.comMarker = new THREE.Group();
    const comCore = new THREE.Mesh(
      new THREE.SphereGeometry(0.017, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xfb923c, transparent: true, opacity: 0.95 })
    );
    this.comRingOuter = new THREE.Mesh(
      new THREE.TorusGeometry(0.036, 0.0032, 8, 32),
      new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.85 })
    );
    this.comRingInner = new THREE.Mesh(
      new THREE.TorusGeometry(0.026, 0.0026, 8, 28),
      new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.78 })
    );
    this.comRingInner.rotation.x = Math.PI * 0.35;
    this.comMarker.add(comCore, this.comRingOuter, this.comRingInner);

    this.comPlumbGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0.98, 0),
      new THREE.Vector3(0, 0.006, 0)
    ]);
    this.comPlumb = new THREE.Line(
      this.comPlumbGeo,
      new THREE.LineBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.65 })
    );
    this.comDot = new THREE.Mesh(
      new THREE.RingGeometry(0.022, 0.042, 24),
      new THREE.MeshBasicMaterial({ color: 0xf97316, side: THREE.DoubleSide })
    );
    this.comDot.rotation.x = -Math.PI / 2;
    this.comDot.position.y = 0.005;

    // Bilateral GRF ground contact pressure ripple rings
    const grfRingGeo = new THREE.RingGeometry(0.055, 0.072, 32);
    this.grfPulseR = new THREE.Mesh(
      grfRingGeo,
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false })
    );
    this.grfPulseR.rotation.x = -Math.PI / 2;
    this.grfPulseR.position.set(0.105, 0.008, 0.03);
    this.grfPulseL = this.grfPulseR.clone();
    this.grfPulseL.position.set(-0.105, 0.008, 0.03);
    this.grfPulseL.material = this.grfPulseR.material.clone();

    this.vectorGroup.add(this.grfArrowR, this.grfArrowL, this.grfPulseR, this.grfPulseL, this.comMarker, this.comPlumb, this.comDot);
  }

  _buildLineOfAction() {
    this.loaGroup = new THREE.Group();
    this.loaGroup.visible = false;

    const lineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(0, 1.2, 0)
    ]);
    this.loaLine = new THREE.Line(
      lineGeo,
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.95, depthTest: false })
    );
    this.loaLine.renderOrder = 20;

    // Origin (amber) & Insertion (cyan) anatomical anchor dots
    const dotGeo = new THREE.SphereGeometry(0.015, 14, 12);
    this.loaOrigin = new THREE.Mesh(dotGeo, new THREE.MeshBasicMaterial({ color: 0xfbbf24, depthTest: false, transparent: true, opacity: 0.95 }));
    this.loaInsertion = new THREE.Mesh(dotGeo, new THREE.MeshBasicMaterial({ color: 0x22d3ee, depthTest: false, transparent: true, opacity: 0.95 }));
    this.loaOrigin.renderOrder = 21;
    this.loaInsertion.renderOrder = 21;

    // Moment-arm perpendicular lever line from joint pivot to line-of-action
    const maGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3()
    ]);
    this.maLine = new THREE.Line(
      maGeo,
      new THREE.LineBasicMaterial({ color: 0xf43f5e, transparent: true, opacity: 0.92, depthTest: false })
    );
    this.maLine.renderOrder = 20;

    // Moment-arm sweep arc around primary joint pivot
    this.maArc = new THREE.Mesh(
      new THREE.TorusGeometry(0.088, 0.0042, 8, 28, Math.PI * 0.6),
      new THREE.MeshBasicMaterial({ color: 0xfb7185, transparent: true, opacity: 0.72, depthTest: false })
    );
    this.maArc.rotation.y = Math.PI / 2;
    this.maArc.renderOrder = 19;

    this.loaGroup.add(this.loaLine, this.loaOrigin, this.loaInsertion, this.maLine, this.maArc);
    this.root.add(this.loaGroup);
  }

  setShowLineOfAction(enabled) {
    this.showLineOfAction = Boolean(enabled);
    if (this.loaGroup) this.loaGroup.visible = this.showLineOfAction;
  }

  setAsymmetry(asym = null) {
    if (!asym) {
      this.asymmetry = { active: false, injuredSide: 'L', deficitPct: 0, leftGrfRatio: this.lastForceRatio, rightGrfRatio: this.lastForceRatio };
      return;
    }
    this.asymmetry = {
      active: Boolean(asym.active),
      injuredSide: asym.injuredSide === 'R' ? 'R' : 'L',
      deficitPct: Number(asym.deficitPct || 0),
      leftGrfRatio: Number(asym.leftGrfRatio ?? this.lastForceRatio),
      rightGrfRatio: Number(asym.rightGrfRatio ?? this.lastForceRatio)
    };
  }

  setClippingPlane(plane = null) {
    const planes = plane ? [plane] : [];
    const side = plane ? THREE.DoubleSide : THREE.FrontSide;
    const applyMat = (mat) => {
      if (!mat) return;
      mat.clippingPlanes = planes;
      mat.clipShadows = Boolean(plane);
      if (mat !== this.skinMat) mat.side = side;
      mat.needsUpdate = true;
    };
    this.muscles.forEach((meshes) => meshes.forEach((m) => applyMat(m.material)));
    this.tendons.forEach((t) => applyMat(t.material));
    applyMat(this.boneMat);
    applyMat(this.jointMat);
    applyMat(this.skinMat);
    applyMat(this.tendonMat);
    applyMat(this.fasciaMat);
    applyMat(this.veinMat);
  }

  setEquipmentMode(mode = 'none') {
    this.equipmentMode = mode;
    this._refreshEquipmentVisibility();
  }

  _refreshEquipmentVisibility() {
    const show = this.showEquipment;
    const m = this.equipmentMode;
    this.props.dumbbellR.visible = show && m === 'dumbbell';
    this.props.dumbbellL.visible = show && m === 'dumbbell';
    this.props.squatBar.visible = show && m === 'barbell_back';
    this.props.handBar.visible = show && m === 'barbell_hands';
  }

  setShowEquipment(enabled) {
    this.showEquipment = enabled;
    this._refreshEquipmentVisibility();
  }

  setShowVectors(enabled) {
    this.showVectors = enabled;
    this.vectorGroup.visible = enabled;
  }

  setVisualMode(mode) {
    this.visualMode = mode;
    this.applyActivationMap(this.currentActivations, this.selectedMuscleName);
  }

  setXRay(enabled) {
    this.xRayMode = enabled;
    if (enabled) {
      this._applyLayerVisibility();
    } else {
      this._applyLayerVisibility();
    }
  }

  /**
   * Smooth anatomical layer dissection control:
   * 0.0 = Skeletal Bone only
   * 1.0 = Deep Muscles + Bone
   * 2.0 = Superficial Muscles + Deep + Bone
   * 3.0 = Fascia & Tendons + Full Écorché (default)
   * 4.0 = Translucent Skin Dermis Envelope
   */
  setDissectionLevel(level = 3.0) {
    this.dissectionLevel = Math.max(0, Math.min(4, level));
    this._applyLayerVisibility();
  }

  _applyLayerVisibility() {
    const lv = this.dissectionLevel;
    const deepOpacity = Math.max(0, Math.min(1, lv));
    const supOpacity = Math.max(0, Math.min(1, lv - 1));
    const tendonOpacity = Math.max(0, Math.min(1, (lv - 2) * 1.15));
    const fasciaOpacity = Math.max(0, Math.min(0.88, (lv - 2.1) * 0.95));
    const skinOpacity = Math.max(0, Math.min(0.58, (lv - 3.0) * 0.58));

    this.muscles.forEach((meshes) => {
      meshes.forEach((m) => {
        const layerOp = m.userData.layer === 'deep' ? deepOpacity : supOpacity;
        const targetOp = this.xRayMode ? Math.min(0.19, layerOp * 0.22) : layerOp;
        m.visible = targetOp > 0.02;
        m.material.transparent = targetOp < 0.98;
        m.material.opacity = targetOp;
        m.material.depthWrite = targetOp >= 0.92;
      });
    });

    this.tendons.forEach((t) => {
      const targetOp = t.userData.isFascia ? fasciaOpacity : Math.max(0.15 * deepOpacity, tendonOpacity);
      t.visible = targetOp > 0.03;
      t.material.transparent = targetOp < 0.98;
      t.material.opacity = targetOp;
      t.material.depthWrite = targetOp >= 0.9;
    });

    this.skinMat.opacity = this.xRayMode ? skinOpacity * 0.45 : skinOpacity;
    this.skinMeshes.forEach((sm) => {
      sm.visible = skinOpacity > 0.02;
    });
  }

  setDynamicFatigue(fatigue = 0, elapsedS = 0) {
    this.dynamicFatigue = Math.max(0, Math.min(1, fatigue));
    this.elapsedS = elapsedS;
  }

  setHoveredMuscle(name) {
    this.hoveredMuscleName = name;
  }

  setPathologyOverlay(active = false, severity = 0, pulsePhase = 0) {
    this.pathologyOverlay = { active, severity, pulsePhase };
  }

  applyActivationMap(activationInput, selectedName = this.selectedMuscleName) {
    this.selectedMuscleName = selectedName;
    const map = activationInput instanceof Map
      ? activationInput
      : new Map(Object.entries(activationInput || {}));
    this.currentActivations = map;

    const selLower = (selectedName || '').toLowerCase();
    const hovLower = (this.hoveredMuscleName || '').toLowerCase();
    const pOver = this.pathologyOverlay;

    let maxAct = 0;
    this.muscles.forEach((meshes, mName) => {
      const mLower = mName.toLowerCase();
      let act = 0;
      map.forEach((v, k) => {
        if (k.toLowerCase() === mLower) act = Math.max(act, v);
      });
      if (act > maxAct) maxAct = act;
      const isSelected = mLower === selLower;
      const isHovered = mLower === hovLower;
      const isInjured = isSelected && pOver?.active && pOver.severity > 0.01;
      const injPulse = isInjured ? (0.55 + 0.45 * Math.sin(pOver.pulsePhase * Math.PI * 4)) * pOver.severity : 0;

      // Subtle neuromuscular tremor jitter when fatigued under load
      const tremor = (this.dynamicFatigue > 0.5 && act > 0.35)
        ? Math.sin(this.elapsedS * 44 + mName.length * 3.1) * 0.008 * (this.dynamicFatigue - 0.5) * 2 * act
        : 0;

      meshes.forEach((m) => {
        const base = m.userData.baseScale;
        if (isInjured) {
          m.material.color.setRGB(1.0, 0.55 + (1 - pOver.severity) * 0.35, 0.65 + (1 - pOver.severity) * 0.25);
          m.material.emissive.setRGB(0.95 * (0.45 + injPulse * 0.55), 0.08, 0.36 * (0.4 + injPulse * 0.6));
          m.material.emissiveIntensity = 0.72 + injPulse * 1.15;
        } else if (this.visualMode === 'anatomical') {
          m.material.color.setRGB(1, 1, 1);
          const [er, eg, eb] = sampleHeatmapColor(act, 'anatomical');
          m.material.emissive.setRGB(
            er + (isHovered ? 0.14 : 0),
            eg + (isHovered ? 0.12 : 0),
            eb + (isSelected ? 0.14 : 0)
          );
          m.material.emissiveIntensity = act > 0.02
            ? (0.28 + act * 0.92 + (isSelected ? 0.22 : 0))
            : (isHovered ? 0.42 : (isSelected ? 0.36 : 0));
        } else if (this.visualMode === 'rom') {
          const romVal = this.romData?.muscleScores?.[mName] ?? 0;
          const [r, g, b] = sampleHeatmapColor(romVal, 'rom');
          const impPulse = romVal >= 0.66 ? (0.72 + 0.28 * Math.sin(this.elapsedS * 8.0)) : 1.0;
          m.material.color.setRGB(0.28 + r * 0.72, 0.28 + g * 0.72, 0.28 + b * 0.72);
          m.material.emissive.setRGB(r * (0.24 + romVal * 0.76), g * (0.24 + romVal * 0.76), b * (0.24 + romVal * 0.76));
          m.material.emissiveIntensity = (0.35 + romVal * 1.15 + (isSelected ? 0.22 : 0) + (isHovered ? 0.18 : 0)) * impPulse;
        } else {
          const [r, g, b] = sampleHeatmapColor(act, this.visualMode);
          m.material.color.setRGB(0.28 + r * 0.72, 0.28 + g * 0.72, 0.28 + b * 0.72);
          m.material.emissive.setRGB(r * (0.28 + act * 0.72), g * (0.28 + act * 0.72), b * (0.28 + act * 0.72));
          m.material.emissiveIntensity = 0.52 + act * 0.85 + (isSelected ? 0.32 : 0) + (isHovered ? 0.2 : 0);
        }

        // Incompressible Poisson dynamic muscle bulge (volume preservation)
        const lossFactor = isInjured ? Math.max(0.45, 1.0 - pOver.severity * 0.45) : 1.0;
        const shorten = 1.0 - act * 0.068 * lossFactor + tremor * 0.4;
        const bulge = (1.0 / Math.sqrt(Math.max(0.82, shorten))) * (1.0 + act * 0.14 * lossFactor) + tremor;
        m.scale.set(base.x * bulge, base.y * shorten, base.z * bulge);
      });
    });

    // Dynamic tendon tension elongation & amber stress sheen
    const tensionNorm = Math.min(1, maxAct * 0.72 + Math.max(0, this.lastForceRatio - 1.0) * 0.45);
    this.tendons.forEach((t) => {
      if (!t.visible) return;
      const b = t.userData.baseScale;
      if (b) {
        const stretchY = 1.0 + tensionNorm * 0.036;
        const tautXZ = 1.0 - tensionNorm * 0.03;
        t.scale.set(b.x * tautXZ, b.y * stretchY, b.z * tautXZ);
      }
      if (t.userData.isVein) return;
      if (tensionNorm > 0.22 && !t.userData.isFascia) {
        t.material.emissive.setRGB(0.95 * tensionNorm * 0.28, 0.45 * tensionNorm * 0.22, 0.08);
        t.material.emissiveIntensity = 0.25 + tensionNorm * 0.48;
      } else {
        t.material.emissive.setRGB(0, 0, 0);
        t.material.emissiveIntensity = 0;
      }
    });
  }

  highlightMuscle(name, activation = 0.7) {
    this.applyActivationMap({ [name]: activation }, name);
  }

  applyJoints(angles, forceRatio = 1.0, dt = 0.016) {
    this.lastForceRatio = forceRatio;
    const deg = Math.PI / 180;
    const safeDt = Math.min(dt, 0.05);
    const lam = 15.0; // Snappy yet fluid organic transition damping between exercises

    const dampRot = (obj, axis, target) => {
      if (!obj) return;
      obj.rotation[axis] = THREE.MathUtils.damp(obj.rotation[axis], target, lam, safeDt);
    };

    if (angles.shoulderR !== undefined) dampRot(this.joints.shoulderR, 'x', -angles.shoulderR * deg);
    if (angles.shoulderL !== undefined) dampRot(this.joints.shoulderL, 'x', -angles.shoulderL * deg);
    dampRot(this.joints.shoulderR, 'z', (angles.shoulderAbdR || 0) * deg);
    dampRot(this.joints.shoulderL, 'z', -(angles.shoulderAbdL || 0) * deg);

    if (angles.elbowR !== undefined) dampRot(this.joints.elbowR, 'x', -angles.elbowR * deg);
    if (angles.elbowL !== undefined) dampRot(this.joints.elbowL, 'x', -angles.elbowL * deg);
    if (angles.hipR !== undefined) dampRot(this.joints.hipR, 'x', -angles.hipR * deg);
    if (angles.hipL !== undefined) dampRot(this.joints.hipL, 'x', -angles.hipL * deg);
    if (angles.kneeR !== undefined) dampRot(this.joints.kneeR, 'x', angles.kneeR * deg);
    if (angles.kneeL !== undefined) dampRot(this.joints.kneeL, 'x', angles.kneeL * deg);
    if (angles.spine !== undefined) dampRot(this.joints.spine, 'x', angles.spine * deg);
    if (angles.ankleLift !== undefined) {
      dampRot(this.joints.footR, 'x', angles.ankleLift * 5.2);
      dampRot(this.joints.footL, 'x', angles.ankleLift * 5.2);
    } else {
      dampRot(this.joints.footR, 'x', 0);
      dampRot(this.joints.footL, 'x', 0);
    }

    // Living secondary motion: subtle thoracic breathing expansion (faster under fatigue)
    const t = this.elapsedS || 0;
    const breathRate = 1.65 + (this.dynamicFatigue || 0) * 1.9;
    const breathAmp = 0.014 + (this.dynamicFatigue || 0) * 0.012;
    const breath = Math.sin(t * breathRate) * breathAmp;
    if (this.joints.ribcage) {
      this.joints.ribcage.scale.set(1 + breath * 0.9, 1 + breath * 0.35, 1 + breath * 1.35);
    }

    // Counter-balanced cervical head gaze stabilization + gentle organic micro-sway
    if (this.joints.head) {
      const spinePitch = (angles.spine || 0) * deg;
      dampRot(this.joints.head, 'x', -spinePitch * 0.55 + Math.sin(t * 1.1) * 0.018);
      dampRot(this.joints.head, 'y', Math.sin(t * 0.55) * 0.045);
      dampRot(this.joints.head, 'z', Math.cos(t * 0.72) * 0.014);
    }

    this.root.updateMatrixWorld(true);
    const hipRRad = -this.joints.hipR.rotation.x;
    const kneeRRad = this.joints.kneeR.rotation.x;
    const hipLRad = -this.joints.hipL.rotation.x;
    const kneeLRad = this.joints.kneeL.rotation.x;
    const thigh = 0.435;
    const shin = 0.43;
    const footRDrop = thigh * Math.cos(hipRRad) + shin * Math.cos(kneeRRad - hipRRad);
    const footLDrop = thigh * Math.cos(hipLRad) + shin * Math.cos(kneeLRad - hipLRad);
    const maxReach = Math.max(footRDrop, footLDrop);
    const pelvisY = 0.062 + maxReach + (angles.ankleLift || 0);
    this.joints.pelvis.position.y = Math.max(0.45, pelvisY);

    if (this.props.handBar && this.props.handBar.visible) {
      this.joints.handR.getWorldPosition(_tmpV1);
      this.joints.handL.getWorldPosition(_tmpV2);
      this.root.worldToLocal(_tmpV1);
      this.root.worldToLocal(_tmpV2);
      this.props.handBar.position.copy(_tmpV1).lerp(_tmpV2, 0.5);
      this.props.handBar.position.y -= 0.04;
    }

    if (this.showVectors) {
      const spineRad = this.joints.spine.rotation.x;
      const comZ = Math.sin(spineRad) * 0.12 - (angles.hipR || 0) * 0.0012;
      const comY = this.joints.pelvis.position.y + 0.04;
      this.comMarker.position.set(0, comY, comZ);
      if (this.comRingOuter && this.comRingInner) {
        this.comRingOuter.rotation.y = t * 1.15;
        this.comRingOuter.rotation.x = Math.sin(t * 0.7) * 0.45;
        this.comRingInner.rotation.y = -t * 1.85;
        this.comRingInner.rotation.z = t * 0.9;
      }
      this.comDot.position.set(0, 0.005, comZ);
      const posAttr = this.comPlumbGeo.attributes.position;
      posAttr.setXYZ(0, 0, comY, comZ);
      posAttr.setXYZ(1, 0, 0.005, comZ);
      posAttr.needsUpdate = true;

      const leftRatio = this.asymmetry.active ? this.asymmetry.leftGrfRatio : forceRatio;
      const rightRatio = this.asymmetry.active ? this.asymmetry.rightGrfRatio : forceRatio;
      const lenR = Math.max(0.18, Math.min(1.12, 0.36 * rightRatio));
      const lenL = Math.max(0.18, Math.min(1.12, 0.36 * leftRatio));
      this.grfArrowR.setLength(lenR, 0.08, 0.042);
      this.grfArrowL.setLength(lenL, 0.08, 0.042);
      const colFor = (r, isInj) => (isInj ? 0xf43f5e : (r > 1.35 ? 0xef4444 : (r > 1.1 ? 0xf59e0b : 0x38bdf8)));
      const grfColorR = colFor(rightRatio, this.asymmetry.active && this.asymmetry.injuredSide === 'R');
      const grfColorL = colFor(leftRatio, this.asymmetry.active && this.asymmetry.injuredSide === 'L');
      this.grfArrowR.setColor(grfColorR);
      this.grfArrowL.setColor(grfColorL);

      if (this.grfPulseR && this.grfPulseL) {
        const pCycle = (t * (0.9 + Math.max(0, forceRatio - 1) * 0.9)) % 1;
        const pScale = 0.8 + pCycle * (1.2 + Math.min(0.9, rightRatio * 0.55));
        const pOp = (1 - pCycle) * Math.min(0.65, 0.25 + rightRatio * 0.2);
        this.grfPulseR.scale.set(pScale, pScale, 1);
        this.grfPulseR.material.color.setHex(grfColorR);
        this.grfPulseR.material.opacity = pOp;
        const pCycleL = (pCycle + 0.5) % 1;
        const pScaleL = 0.8 + pCycleL * (1.2 + Math.min(0.9, leftRatio * 0.55));
        this.grfPulseL.scale.set(pScaleL, pScaleL, 1);
        this.grfPulseL.material.color.setHex(grfColorL);
        this.grfPulseL.material.opacity = (1 - pCycleL) * Math.min(0.65, 0.25 + leftRatio * 0.2);
      }
    }

    // Update 3D muscle origin-to-insertion Line-of-Action & Moment-Arm lever arc
    if (this.showLineOfAction && this.loaGroup) {
      const selMeshes = this.muscles.get(this.selectedMuscleName);
      if (selMeshes && selMeshes.length > 0) {
        this.loaGroup.visible = true;
        const m = selMeshes[0];
        const mName = (this.selectedMuscleName || '').toLowerCase();
        const halfLen = 0.14;
        this._loaTmpA.set(0, halfLen, 0).applyMatrix4(m.matrixWorld);
        this._loaTmpB.set(0, -halfLen, 0).applyMatrix4(m.matrixWorld);
        this.root.worldToLocal(this._loaTmpA);
        this.root.worldToLocal(this._loaTmpB);

        const jointKey = mName.includes('bicep') || mName.includes('tricep') || mName.includes('forearm')
          ? 'elbowR'
          : (mName.includes('quad') || mName.includes('ham') || mName.includes('gastro') || mName.includes('tib')
            ? 'kneeR'
            : (mName.includes('glut') ? 'hipR' : (mName.includes('delt') || mName.includes('pec') || mName.includes('lat') ? 'shoulderR' : 'spine')));
        const pivot = this.joints[jointKey] || this.joints.spine;
        pivot.getWorldPosition(this._loaTmpJ);
        this.root.worldToLocal(this._loaTmpJ);

        this.loaOrigin.position.copy(this._loaTmpA);
        this.loaInsertion.position.copy(this._loaTmpB);
        const lp = this.loaLine.geometry.attributes.position;
        lp.setXYZ(0, this._loaTmpA.x, this._loaTmpA.y, this._loaTmpA.z);
        lp.setXYZ(1, this._loaTmpB.x, this._loaTmpB.y, this._loaTmpB.z);
        lp.needsUpdate = true;

        // Perpendicular closest point on line-of-action from joint pivot (true 3D moment arm!)
        this._loaDir.subVectors(this._loaTmpB, this._loaTmpA).normalize();
        const proj = _tmpV1.subVectors(this._loaTmpJ, this._loaTmpA).dot(this._loaDir);
        _tmpV2.copy(this._loaTmpA).addScaledVector(this._loaDir, proj);
        const mp = this.maLine.geometry.attributes.position;
        mp.setXYZ(0, this._loaTmpJ.x, this._loaTmpJ.y, this._loaTmpJ.z);
        mp.setXYZ(1, _tmpV2.x, _tmpV2.y, _tmpV2.z);
        mp.needsUpdate = true;

        this.maArc.position.copy(this._loaTmpJ);
        this.maArc.rotation.x = pivot.rotation.x;
      } else {
        this.loaGroup.visible = false;
      }
    }
  }

  getSelectableMeshes() {
    const all = [];
    this.muscles.forEach((arr) => all.push(...arr));
    return all;
  }

  getMuscleNames() {
    return Array.from(this.muscles.keys()).sort();
  }
}
