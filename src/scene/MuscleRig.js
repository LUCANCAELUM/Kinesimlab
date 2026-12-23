import * as THREE from 'three';
import { createMuscleFiberTextures, createBoneTextures, createTendonTextures } from './pbrTextures.js';

/**
 * Generates an organic sculpted fusiform muscle belly LatheGeometry.
 * Allows asymmetry via bellyOffset (0.45..0.6) and subtle flattening.
 */
function createFusiformGeometry(length, radiusMax, { radialSegs = 22, heightSegs = 20, bellyOffset = 0.54, endRatio = 0.14 } = {}) {
  const pts = [];
  for (let i = 0; i <= heightSegs; i++) {
    const t = i / heightSegs; // 0 = bottom, 1 = top
    const y = (t - 0.5) * length;
    // Smooth asymmetric curve peaked near bellyOffset
    const warped = t < bellyOffset
      ? (t / bellyOffset) * 0.5
      : 0.5 + ((t - bellyOffset) / (1 - bellyOffset)) * 0.5;
    const taper = Math.pow(Math.sin(warped * Math.PI), 0.76);
    const r = Math.max(radiusMax * endRatio, radiusMax * taper);
    pts.push(new THREE.Vector2(r, y));
  }
  return new THREE.LatheGeometry(pts, radialSegs);
}

/**
 * Creates a curved tubular rib arch geometry.
 */
function createRibArchGeometry(rx, rz, drop, radius = 0.0085, side = 1) {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(side * 0.018, 0.006, -0.095),
    new THREE.Vector3(side * rx * 0.75, -drop * 0.25, -rz * 0.72),
    new THREE.Vector3(side * rx, -drop * 0.55, 0.0),
    new THREE.Vector3(side * rx * 0.78, -drop * 0.85, rz * 0.78),
    new THREE.Vector3(side * 0.022, -drop, rz * 0.96)
  ]);
  return new THREE.TubeGeometry(curve, 18, radius, 8, false);
}

/**
 * Maps a normalized activation value [0..1] to an RGB color based on visualization mode.
 */
function sampleHeatmapColor(t, mode) {
  const v = Math.max(0, Math.min(1, t));
  if (mode === 'thermal') {
    // Deep indigo -> cyan -> amber -> blazing crimson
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
    // Cool slate -> emerald -> yellow -> magenta/red FE strain scale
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
  // Anatomical mode: natural red sheen boosted by warm arterial crimson emissive
  return [0.78 * v, 0.16 * v, 0.05 * v];
}

export class HumanMuscleRig {
  constructor() {
    this.root = new THREE.Group();
    this.muscles = new Map();
    this.bones = [];
    this.tendons = [];
    this.joints = {};
    this.props = {};
    this.xRayMode = false;
    this.visualMode = 'anatomical'; // 'anatomical' | 'thermal' | 'strain'
    this.selectedMuscleName = 'Biceps Brachii';
    this.hoveredMuscleName = null;
    this.showVectors = true;
    this.showEquipment = true;
    this.currentActivations = new Map();

    const muscleTex = createMuscleFiberTextures();
    const boneTex = createBoneTextures();
    const tendonTex = createTendonTextures();

    this.baseMuscleMat = new THREE.MeshPhysicalMaterial({
      map: muscleTex.map,
      normalMap: muscleTex.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: muscleTex.roughnessMap,
      roughness: 0.38,
      metalness: 0.04,
      clearcoat: 0.45,
      clearcoatRoughness: 0.26,
      sheen: 0.38,
      sheenColor: new THREE.Color('#ff8e8e')
    });

    this.tendonMat = new THREE.MeshPhysicalMaterial({
      map: tendonTex.map,
      color: 0xeee5d2,
      roughness: 0.36,
      metalness: 0.04,
      clearcoat: 0.28,
      clearcoatRoughness: 0.32
    });

    this.boneMat = new THREE.MeshStandardMaterial({
      map: boneTex.map,
      normalMap: boneTex.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughness: 0.48,
      metalness: 0.06
    });

    this.jointMat = new THREE.MeshPhysicalMaterial({
      color: 0x8ec5f8,
      roughness: 0.22,
      metalness: 0.12,
      clearcoat: 0.6,
      transparent: true,
      opacity: 0.52
    });

    this.metalDarkMat = new THREE.MeshStandardMaterial({
      color: 0x263142,
      roughness: 0.34,
      metalness: 0.88
    });

    this.metalChromeMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.18,
      metalness: 0.94
    });

    this.rubberMat = new THREE.MeshStandardMaterial({
      color: 0x111827,
      roughness: 0.82,
      metalness: 0.08
    });

    this._buildSkeletonAndMuscles();
    this._buildProps();
    this._buildForceVectors();
  }

  _addMuscle(name, parent, length, radius, pos, rot = [0, 0, 0], scale = [1, 1, 1], opts = {}) {
    const mat = this.baseMuscleMat.clone();
    const geom = createFusiformGeometry(length, radius, opts);
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    mesh.scale.set(scale[0], scale[1], scale[2]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = {
      type: 'muscle',
      muscleName: name,
      baseScale: mesh.scale.clone(),
      basePos: mesh.position.clone()
    };
    parent.add(mesh);

    if (!this.muscles.has(name)) this.muscles.set(name, []);
    this.muscles.get(name).push(mesh);
    return mesh;
  }

  _addTendon(parent, geom, pos, rot = [0, 0, 0]) {
    const mesh = new THREE.Mesh(geom, this.tendonMat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    this.tendons.push(mesh);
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

    // Detailed Pelvis (sacrum + iliac wings + pubic bridge)
    this._addBone(pelvis, new THREE.CylinderGeometry(0.115, 0.088, 0.11, 16), [0, -0.01, -0.01], [0, 0, 0], [1.2, 1.0, 0.72]);
    this._addBone(pelvis, new THREE.SphereGeometry(0.095, 18, 14), [-0.115, 0.032, -0.005], [0.1, 0.18, 0.42], [0.68, 0.92, 1.05]);
    this._addBone(pelvis, new THREE.SphereGeometry(0.095, 18, 14), [0.115, 0.032, -0.005], [0.1, -0.18, -0.42], [0.68, 0.92, 1.05]);
    this._addBone(pelvis, new THREE.BoxGeometry(0.12, 0.032, 0.04), [0, -0.055, 0.055]); // Pubic symphysis

    // Gluteus Maximus & Gluteus Medius (bilateral)
    [-1, 1].forEach((s) => {
      this._addMuscle('Gluteus Maximus', pelvis, 0.175, 0.082, [s * 0.086, -0.025, -0.072], [0.14, 0, -s * 0.16], [1.05, 1.0, 0.84], { bellyOffset: 0.46 });
      this._addMuscle('Gluteus Medius', pelvis, 0.115, 0.046, [s * 0.132, 0.035, -0.025], [0.05, 0, -s * 0.34], [0.85, 1.0, 0.92]);
    });

    // Spine pivot (L5/S1)
    const spine = new THREE.Group();
    spine.position.set(0, 0.068, 0);
    pelvis.add(spine);
    this.joints.spine = spine;

    // Articulated lumbar/thoracic vertebrae + spinous processes
    for (let i = 0; i < 8; i++) {
      const y = 0.025 + i * 0.058;
      this._addBone(spine, new THREE.CylinderGeometry(0.026 - i * 0.0008, 0.028 - i * 0.0008, 0.042, 12), [0, y, -0.032]);
      // Spinous process fin
      this._addBone(spine, new THREE.BoxGeometry(0.012, 0.022, 0.042), [0, y - 0.008, -0.064], [0.35, 0, 0]);
    }

    // Erector Spinae & Rectus Abdominis & Obliques
    [-1, 1].forEach((s) => {
      this._addMuscle('Erector Spinae', spine, 0.38, 0.034, [s * 0.042, 0.21, -0.068], [0, 0, -s * 0.05]);
      this._addMuscle('External Obliques', spine, 0.22, 0.042, [s * 0.125, 0.135, 0.032], [0.12, -s * 0.22, s * 0.12], [0.68, 1.0, 1.08]);
      for (let row = 0; row < 4; row++) {
        const y = 0.048 + row * 0.062;
        const sizeScale = row === 0 ? 1.15 : 1.0;
        this._addMuscle('Rectus Abdominis', spine, 0.056 * sizeScale, 0.032, [s * 0.035, y, 0.098 - row * 0.003], [0, 0, 0], [1.08, 1.0, 0.50]);
      }
    });

    // Linea alba connective tissue line
    this._addTendon(spine, new THREE.BoxGeometry(0.008, 0.27, 0.012), [0, 0.145, 0.104]);

    // Ribcage / Thoracic Group
    const ribcage = new THREE.Group();
    ribcage.position.set(0, 0.36, 0);
    spine.add(ribcage);
    this.joints.ribcage = ribcage;

    // Individual curved rib arches (left + right, 7 pairs visible)
    const ribSpecs = [
      { y: 0.145, rx: 0.125, rz: 0.095, drop: 0.035 },
      { y: 0.120, rx: 0.148, rz: 0.112, drop: 0.042 },
      { y: 0.092, rx: 0.162, rz: 0.124, drop: 0.048 },
      { y: 0.062, rx: 0.168, rz: 0.128, drop: 0.052 },
      { y: 0.030, rx: 0.164, rz: 0.124, drop: 0.052 },
      { y: -0.002, rx: 0.154, rz: 0.116, drop: 0.048 },
      { y: -0.032, rx: 0.138, rz: 0.102, drop: 0.040 }
    ];
    ribSpecs.forEach((r) => {
      [-1, 1].forEach((s) => {
        const ribGeo = createRibArchGeometry(r.rx, r.rz, r.drop, 0.008, s);
        this._addBone(ribcage, ribGeo, [0, r.y, 0.004]);
      });
    });

    // Sternum & Manubrium
    this._addBone(ribcage, new THREE.BoxGeometry(0.044, 0.055, 0.018), [0, 0.118, 0.118], [-0.15, 0, 0]);
    this._addBone(ribcage, new THREE.BoxGeometry(0.030, 0.145, 0.016), [0, 0.025, 0.128]);

    // Clavicles & Scapulae (wing plates)
    [-1, 1].forEach((s) => {
      this._addBone(ribcage, new THREE.CylinderGeometry(0.011, 0.013, 0.195, 10), [s * 0.105, 0.148, 0.072], [0.15, s * 0.25, Math.PI / 2 + s * 0.12]);
      // Scapula triangular plate
      this._addBone(ribcage, new THREE.BoxGeometry(0.11, 0.145, 0.016), [s * 0.105, 0.078, -0.102], [0.12, -s * 0.18, s * 0.14]);

      // Pectoralis Major (Clavicular + Sternal dual heads!)
      this._addMuscle('Pectoralis Major', ribcage, 0.155, 0.046, [s * 0.088, 0.102, 0.106], [0.14, -s * 0.30, -s * 1.18], [0.95, 1.0, 0.48], { bellyOffset: 0.48 });
      this._addMuscle('Pectoralis Major', ribcage, 0.165, 0.054, [s * 0.082, 0.048, 0.112], [0.06, -s * 0.24, -s * 1.42], [1.0, 1.0, 0.48], { bellyOffset: 0.44 });

      // Latissimus Dorsi (broad sweeping wing)
      this._addMuscle('Latissimus Dorsi', ribcage, 0.275, 0.066, [s * 0.118, -0.025, -0.078], [0.14, 0, s * 0.32], [0.98, 1.0, 0.44], { bellyOffset: 0.62 });

      // Trapezius (Upper + Mid)
      this._addMuscle('Trapezius', ribcage, 0.185, 0.046, [s * 0.088, 0.168, -0.056], [0.05, 0, -s * 0.88], [1.0, 1.0, 0.56]);
      this._addMuscle('Trapezius', ribcage, 0.155, 0.042, [s * 0.052, 0.088, -0.108], [0, 0, -s * 0.22], [1.0, 1.0, 0.42]);

      // Serratus Anterior finger slips
      for (let k = 0; k < 3; k++) {
        this._addMuscle('Serratus Anterior', ribcage, 0.082, 0.018, [s * 0.158, -0.01 + k * 0.036, 0.045], [0.22, s * 0.4, -s * 1.1], [0.85, 1.0, 0.45]);
      }
    });

    // Neck & Anatomically Sculpted Cranium
    const headPivot = new THREE.Group();
    headPivot.position.set(0, 0.185, 0);
    ribcage.add(headPivot);
    this.joints.head = headPivot;

    // Cervical vertebrae
    for (let i = 0; i < 3; i++) {
      this._addBone(headPivot, new THREE.CylinderGeometry(0.020, 0.023, 0.026, 12), [0, 0.015 + i * 0.028, -0.012]);
    }
    // Cranium dome
    this._addBone(headPivot, new THREE.SphereGeometry(0.098, 28, 22), [0, 0.172, 0.008], [0, 0, 0], [0.88, 1.06, 0.98]);
    // Brow ridge & Zygomatic contour
    this._addBone(headPivot, new THREE.BoxGeometry(0.115, 0.022, 0.035), [0, 0.168, 0.078]);
    // Cheekbones / Maxilla
    this._addBone(headPivot, new THREE.CylinderGeometry(0.068, 0.052, 0.065, 16), [0, 0.118, 0.042], [0.1, 0, 0], [0.95, 1.0, 0.88]);
    // Mandible / Chin
    this._addBone(headPivot, new THREE.CylinderGeometry(0.054, 0.034, 0.048, 14), [0, 0.082, 0.052], [0.22, 0, 0], [0.92, 1.0, 0.95]);
    // Subtle dark orbital sockets (scientific skull look)
    const socketMat = new THREE.MeshStandardMaterial({ color: 0x0b1019, roughness: 0.9, metalness: 0.1 });
    [-1, 1].forEach((s) => {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.019, 12, 10), socketMat);
      eye.position.set(s * 0.031, 0.152, 0.084);
      eye.scale.set(1.1, 0.85, 0.5);
      headPivot.add(eye);
      // Sternocleidomastoid
      this._addMuscle('Sternocleidomastoid', headPivot, 0.115, 0.015, [s * 0.042, 0.048, 0.028], [0.24, 0, s * 0.36]);
    });

    // Build Bilateral Arms (multi-head deltoids, biceps, triceps, forearm)
    const buildArm = (side) => {
      const s = side === 'R' ? 1 : -1;
      const shoulder = new THREE.Group();
      shoulder.position.set(s * 0.215, 0.118, 0);
      ribcage.add(shoulder);
      this.joints[`shoulder${side}`] = shoulder;

      // Glenohumeral capsule
      shoulder.add(new THREE.Mesh(new THREE.SphereGeometry(0.044, 16, 14), this.jointMat));

      // Multi-head Deltoids (Anterior, Lateral, Posterior)
      this._addMuscle('Deltoids', shoulder, 0.138, 0.040, [s * 0.014, -0.026, 0.032], [-0.22, 0, s * 0.16], [0.9, 1.0, 0.78]);
      this._addMuscle('Deltoids', shoulder, 0.148, 0.046, [s * 0.036, -0.024, 0.0], [0, 0, s * 0.20], [0.85, 1.0, 0.92]);
      this._addMuscle('Deltoids', shoulder, 0.135, 0.040, [s * 0.014, -0.026, -0.032], [0.22, 0, s * 0.16], [0.9, 1.0, 0.78]);

      // Humerus shaft + distal condyle
      this._addBone(shoulder, new THREE.CylinderGeometry(0.018, 0.015, 0.30, 14), [0, -0.15, 0]);
      this._addBone(shoulder, new THREE.SphereGeometry(0.022, 12, 10), [0, 0, 0]); // Humeral head
      this._addBone(shoulder, new THREE.CylinderGeometry(0.016, 0.016, 0.052, 12), [0, -0.298, 0], [0, 0, Math.PI / 2]);

      // Biceps Brachii (Long + Short heads!)
      this._addMuscle('Biceps Brachii', shoulder, 0.205, 0.027, [s * 0.014, -0.155, 0.033], [0, 0, 0], [0.92, 1.0, 1.02], { bellyOffset: 0.45 });
      this._addMuscle('Biceps Brachii', shoulder, 0.195, 0.025, [-s * 0.012, -0.158, 0.030], [0, 0, 0], [0.9, 1.0, 0.96], { bellyOffset: 0.44 });
      // Distal Biceps Tendon
      this._addTendon(shoulder, new THREE.CylinderGeometry(0.008, 0.006, 0.068, 8), [0, -0.268, 0.022]);

      // Triceps Brachii (Long + Lateral heads)
      this._addMuscle('Triceps Brachii', shoulder, 0.22, 0.029, [-s * 0.011, -0.145, -0.034], [0, 0, 0], [0.92, 1.0, 0.92], { bellyOffset: 0.56 });
      this._addMuscle('Triceps Brachii', shoulder, 0.19, 0.026, [s * 0.016, -0.148, -0.030], [0, 0, -s * 0.08], [0.88, 1.0, 0.88], { bellyOffset: 0.58 });
      // Triceps tendon to olecranon
      this._addTendon(shoulder, new THREE.CylinderGeometry(0.011, 0.009, 0.07, 8), [0, -0.262, -0.022]);

      // Elbow pivot
      const elbow = new THREE.Group();
      elbow.position.set(0, -0.30, 0);
      shoulder.add(elbow);
      this.joints[`elbow${side}`] = elbow;

      elbow.add(new THREE.Mesh(new THREE.SphereGeometry(0.028, 14, 12), this.jointMat));
      // Radius & Ulna (dual bones!)
      this._addBone(elbow, new THREE.CylinderGeometry(0.010, 0.008, 0.255, 10), [s * 0.011, -0.128, 0.004]);
      this._addBone(elbow, new THREE.CylinderGeometry(0.011, 0.007, 0.26, 10), [-s * 0.010, -0.130, -0.004]);

      // Forearm Flexors & Extensors / Brachioradialis
      this._addMuscle('Forearm Flexors', elbow, 0.195, 0.026, [-s * 0.008, -0.105, 0.016], [0, 0, 0], [0.92, 1.0, 0.85], { bellyOffset: 0.68 });
      this._addMuscle('Forearm Flexors', elbow, 0.185, 0.023, [s * 0.016, -0.095, 0.004], [0, 0, -s * 0.06], [0.88, 1.0, 0.90], { bellyOffset: 0.68 });

      // Hand / Grip anchor group
      const hand = new THREE.Group();
      hand.position.set(0, -0.275, 0.006);
      elbow.add(hand);
      this.joints[`hand${side}`] = hand;
      this._addBone(hand, new THREE.BoxGeometry(0.056, 0.072, 0.022), [0, -0.018, 0]);
      // Finger curl block
      this._addBone(hand, new THREE.BoxGeometry(0.052, 0.048, 0.026), [0, -0.052, 0.014], [-0.45, 0, 0]);
    };
    buildArm('R');
    buildArm('L');

    // Build Bilateral Legs (4-head quadriceps, 2-head hamstrings, gastrocnemius, Achilles tendon)
    const buildLeg = (side) => {
      const s = side === 'R' ? 1 : -1;
      const hip = new THREE.Group();
      hip.position.set(s * 0.105, -0.04, 0);
      pelvis.add(hip);
      this.joints[`hip${side}`] = hip;

      hip.add(new THREE.Mesh(new THREE.SphereGeometry(0.050, 16, 14), this.jointMat));
      // Femoral neck + head + shaft
      this._addBone(hip, new THREE.CylinderGeometry(0.025, 0.021, 0.425, 14), [0, -0.212, 0]);
      this._addBone(hip, new THREE.CylinderGeometry(0.020, 0.020, 0.076, 12), [0, -0.428, 0], [0, 0, Math.PI / 2]);

      // Quadriceps (Rectus Femoris + Vastus Lateralis + Vastus Medialis!)
      this._addMuscle('Quadriceps', hip, 0.355, 0.042, [0, -0.21, 0.048], [0, 0, 0], [0.95, 1.0, 0.88], { bellyOffset: 0.56 });
      this._addMuscle('Quadriceps', hip, 0.335, 0.045, [s * 0.038, -0.205, 0.028], [0, 0, s * 0.05], [0.85, 1.0, 0.96], { bellyOffset: 0.58 });
      this._addMuscle('Quadriceps', hip, 0.295, 0.040, [-s * 0.032, -0.245, 0.032], [0, 0, -s * 0.06], [0.88, 1.0, 0.92], { bellyOffset: 0.38 });
      // Quadriceps tendon over knee
      this._addTendon(hip, new THREE.CylinderGeometry(0.018, 0.014, 0.065, 10), [0, -0.398, 0.036]);

      // Hamstrings (Biceps Femoris + Semitendinosus)
      this._addMuscle('Hamstrings', hip, 0.34, 0.038, [s * 0.026, -0.205, -0.042], [0, 0, 0], [0.92, 1.0, 0.88], { bellyOffset: 0.52 });
      this._addMuscle('Hamstrings', hip, 0.335, 0.036, [-s * 0.024, -0.21, -0.044], [0, 0, 0], [0.90, 1.0, 0.88], { bellyOffset: 0.55 });

      // Knee pivot
      const knee = new THREE.Group();
      knee.position.set(0, -0.435, 0);
      hip.add(knee);
      this.joints[`knee${side}`] = knee;

      // Patella + Capsule + Patellar tendon
      knee.add(new THREE.Mesh(new THREE.SphereGeometry(0.038, 14, 14), this.jointMat));
      this._addBone(knee, new THREE.SphereGeometry(0.024, 14, 12), [0, 0.008, 0.042], [0, 0, 0], [1.0, 1.1, 0.65]);
      this._addTendon(knee, new THREE.CylinderGeometry(0.012, 0.011, 0.062, 10), [0, -0.032, 0.038]);

      // Tibia + Fibula
      this._addBone(knee, new THREE.CylinderGeometry(0.022, 0.016, 0.415, 14), [0, -0.21, 0]);
      this._addBone(knee, new THREE.CylinderGeometry(0.0085, 0.007, 0.39, 8), [s * 0.028, -0.21, -0.010]);

      // Gastrocnemius (Medial + Lateral diamond heads!)
      this._addMuscle('Gastrocnemius', knee, 0.215, 0.032, [s * 0.020, -0.135, -0.038], [0, 0, -s * 0.06], [0.95, 1.0, 0.94], { bellyOffset: 0.62 });
      this._addMuscle('Gastrocnemius', knee, 0.225, 0.035, [-s * 0.018, -0.145, -0.040], [0, 0, s * 0.05], [0.98, 1.0, 0.96], { bellyOffset: 0.60 });
      // Achilles Tendon (visible calcaneal tendon!)
      this._addTendon(knee, new THREE.CylinderGeometry(0.014, 0.010, 0.165, 10), [0, -0.325, -0.036]);

      // Tibialis Anterior
      this._addMuscle('Tibialis Anterior', knee, 0.245, 0.024, [s * 0.015, -0.18, 0.028], [0, 0, 0], [0.85, 1.0, 0.80]);

      // Ankle / Foot group
      const foot = new THREE.Group();
      foot.position.set(0, -0.43, 0);
      knee.add(foot);
      this.joints[`foot${side}`] = foot;
      this._addBone(foot, new THREE.BoxGeometry(0.088, 0.038, 0.21), [0, -0.022, 0.064]);
      this._addBone(foot, new THREE.CylinderGeometry(0.022, 0.024, 0.062, 10), [0, -0.022, -0.026], [0.35, 0, 0]);
    };
    buildLeg('R');
    buildLeg('L');
  }

  _buildDumbbell() {
    const group = new THREE.Group();
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.17, 14), this.metalChromeMat);
    handle.rotation.z = Math.PI / 2;
    group.add(handle);

    [-0.082, 0.082].forEach((x) => {
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.032, 8), this.rubberMat);
      plate.rotation.z = Math.PI / 2;
      plate.position.x = x;
      plate.castShadow = true;
      group.add(plate);

      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.038, 12), this.metalDarkMat);
      cap.rotation.z = Math.PI / 2;
      cap.position.x = x;
      group.add(cap);
    });
    return group;
  }

  _buildBarbell(width = 1.48, plateRadius = 0.18) {
    const group = new THREE.Group();
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, width, 16), this.metalChromeMat);
    bar.rotation.z = Math.PI / 2;
    bar.castShadow = true;
    group.add(bar);

    [-width * 0.41, width * 0.41].forEach((x) => {
      const outer = new THREE.Mesh(new THREE.CylinderGeometry(plateRadius, plateRadius, 0.042, 24), this.rubberMat);
      outer.rotation.z = Math.PI / 2;
      outer.position.x = x;
      outer.castShadow = true;
      group.add(outer);

      const rim = new THREE.Mesh(new THREE.CylinderGeometry(plateRadius * 0.48, plateRadius * 0.48, 0.048, 16), this.metalDarkMat);
      rim.rotation.z = Math.PI / 2;
      rim.position.x = x;
      group.add(rim);

      const accent = new THREE.Mesh(new THREE.TorusGeometry(plateRadius * 0.85, 0.008, 8, 28), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
      accent.rotation.y = Math.PI / 2;
      accent.position.x = x + (x > 0 ? 0.022 : -0.022);
      group.add(accent);
    });
    return group;
  }

  _buildProps() {
    // Dumbbells attached to hands
    const dbR = this._buildDumbbell();
    dbR.position.set(0, -0.046, 0.012);
    this.joints.handR.add(dbR);
    this.props.dumbbellR = dbR;

    const dbL = this._buildDumbbell();
    dbL.position.set(0, -0.046, 0.012);
    this.joints.handL.add(dbL);
    this.props.dumbbellL = dbL;

    // Back-squat barbell anchored to upper ribcage / traps
    const squatBar = this._buildBarbell(1.52, 0.19);
    squatBar.position.set(0, 0.155, -0.068);
    this.joints.ribcage.add(squatBar);
    this.props.squatBar = squatBar;

    // Held barbell (for RDL, Chest Press, Row) tracked dynamically in world space of hands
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
    this.comMarker = new THREE.Mesh(
      new THREE.SphereGeometry(0.028, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.9 })
    );
    // Floor shadow drop line from CoM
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

    this.vectorGroup.add(this.grfArrowR, this.grfArrowL, this.comMarker, this.comPlumb, this.comDot);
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
    this.muscles.forEach((meshes) => {
      meshes.forEach((m) => {
        m.material.transparent = enabled;
        m.material.opacity = enabled ? 0.19 : 1.0;
        m.material.depthWrite = !enabled;
      });
    });
  }

  setHoveredMuscle(name) {
    this.hoveredMuscleName = name;
  }

  /**
   * Drives multi-muscle synergist/antagonist activation heatmap & isometric bulging.
   * activationMap: Map<string, number> or plain object { [muscleName]: 0..1 }
   */
  applyActivationMap(activationInput, selectedName = this.selectedMuscleName) {
    this.selectedMuscleName = selectedName;
    const map = activationInput instanceof Map
      ? activationInput
      : new Map(Object.entries(activationInput || {}));
    this.currentActivations = map;

    const selLower = (selectedName || '').toLowerCase();
    const hovLower = (this.hoveredMuscleName || '').toLowerCase();

    this.muscles.forEach((meshes, mName) => {
      const mLower = mName.toLowerCase();
      let act = 0;
      map.forEach((v, k) => {
        if (k.toLowerCase() === mLower) act = Math.max(act, v);
      });
      const isSelected = mLower === selLower;
      const isHovered = mLower === hovLower;

      meshes.forEach((m) => {
        const base = m.userData.baseScale;
        if (this.visualMode === 'anatomical') {
          m.material.color.setRGB(1, 1, 1);
          const [er, eg, eb] = sampleHeatmapColor(act, 'anatomical');
          m.material.emissive.setRGB(
            er + (isHovered ? 0.14 : 0),
            eg + (isHovered ? 0.12 : 0),
            eb + (isSelected ? 0.14 : 0)
          );
          m.material.emissiveIntensity = act > 0.02
            ? (0.35 + act * 1.15 + (isSelected ? 0.25 : 0))
            : (isHovered ? 0.5 : (isSelected ? 0.45 : 0));
        } else {
          // Scientific Thermal / Strain-FE heatmap tint across all muscles
          const [r, g, b] = sampleHeatmapColor(act, this.visualMode);
          m.material.color.setRGB(0.28 + r * 0.72, 0.28 + g * 0.72, 0.28 + b * 0.72);
          m.material.emissive.setRGB(r * (0.28 + act * 0.72), g * (0.28 + act * 0.72), b * (0.28 + act * 0.72));
          m.material.emissiveIntensity = 0.55 + act * 0.85 + (isSelected ? 0.35 : 0) + (isHovered ? 0.2 : 0);
        }

        // Incompressible physiological bulge: radius expands as fibers shorten under activation
        const bulge = 1.0 + act * 0.145;
        const shorten = 1.0 - act * 0.035;
        m.scale.set(base.x * bulge, base.y * shorten, base.z * bulge);
      });
    });
  }

  /**
   * Backwards-compatible single muscle highlight helper
   */
  highlightMuscle(name, activation = 0.7) {
    this.applyActivationMap({ [name]: activation }, name);
  }

  applyJoints(angles, forceRatio = 1.0) {
    const deg = Math.PI / 180;
    if (angles.shoulderR !== undefined) this.joints.shoulderR.rotation.x = -angles.shoulderR * deg;
    if (angles.shoulderL !== undefined) this.joints.shoulderL.rotation.x = -angles.shoulderL * deg;
    if (angles.shoulderAbdR !== undefined) this.joints.shoulderR.rotation.z = angles.shoulderAbdR * deg;
    else this.joints.shoulderR.rotation.z = 0;
    if (angles.shoulderAbdL !== undefined) this.joints.shoulderL.rotation.z = -angles.shoulderAbdL * deg;
    else this.joints.shoulderL.rotation.z = 0;

    if (angles.elbowR !== undefined) this.joints.elbowR.rotation.x = -angles.elbowR * deg;
    if (angles.elbowL !== undefined) this.joints.elbowL.rotation.x = -angles.elbowL * deg;
    if (angles.hipR !== undefined) this.joints.hipR.rotation.x = -angles.hipR * deg;
    if (angles.hipL !== undefined) this.joints.hipL.rotation.x = -angles.hipL * deg;
    if (angles.kneeR !== undefined) this.joints.kneeR.rotation.x = angles.kneeR * deg;
    if (angles.kneeL !== undefined) this.joints.kneeL.rotation.x = angles.kneeL * deg;
    if (angles.spine !== undefined) this.joints.spine.rotation.x = angles.spine * deg;
    if (angles.ankleLift !== undefined) {
      this.joints.footR.rotation.x = angles.ankleLift * 5.2;
      this.joints.footL.rotation.x = angles.ankleLift * 5.2;
    } else {
      this.joints.footR.rotation.x = 0;
      this.joints.footL.rotation.x = 0;
    }

    // Dynamic pelvis drop so feet stay grounded during squats/lunges/RDLs
    this.root.updateMatrixWorld(true);
    const hipRRad = (angles.hipR || 0) * deg;
    const kneeRRad = (angles.kneeR || 0) * deg;
    const hipLRad = (angles.hipL || 0) * deg;
    const kneeLRad = (angles.kneeL || 0) * deg;
    const thigh = 0.435;
    const shin = 0.43;
    const footRDrop = thigh * Math.cos(hipRRad) + shin * Math.cos(kneeRRad - hipRRad);
    const footLDrop = thigh * Math.cos(hipLRad) + shin * Math.cos(kneeLRad - hipLRad);
    const maxReach = Math.max(footRDrop, footLDrop);
    const pelvisY = 0.062 + maxReach + (angles.ankleLift || 0);
    this.joints.pelvis.position.y = Math.max(0.45, pelvisY);

    // Sync held barbell position between both hands
    if (this.props.handBar && this.props.handBar.visible) {
      const pR = new THREE.Vector3();
      const pL = new THREE.Vector3();
      this.joints.handR.getWorldPosition(pR);
      this.joints.handL.getWorldPosition(pL);
      this.root.worldToLocal(pR);
      this.root.worldToLocal(pL);
      this.props.handBar.position.copy(pR).lerp(pL, 0.5);
      this.props.handBar.position.y -= 0.04;
    }

    // Update CoM marker & Ground Reaction Force vectors
    if (this.showVectors) {
      const spineRad = (angles.spine || 0) * deg;
      const comZ = Math.sin(spineRad) * 0.12 - (angles.hipR || 0) * 0.0012;
      const comY = this.joints.pelvis.position.y + 0.04;
      this.comMarker.position.set(0, comY, comZ);
      this.comDot.position.set(0, 0.005, comZ);
      const posAttr = this.comPlumbGeo.attributes.position;
      posAttr.setXYZ(0, 0, comY, comZ);
      posAttr.setXYZ(1, 0, 0.005, comZ);
      posAttr.needsUpdate = true;

      const clampedLen = Math.max(0.22, Math.min(1.05, 0.36 * forceRatio));
      this.grfArrowR.setLength(clampedLen, 0.08, 0.042);
      this.grfArrowL.setLength(clampedLen, 0.08, 0.042);
      const grfColor = forceRatio > 1.35 ? 0xef4444 : (forceRatio > 1.1 ? 0xf59e0b : 0x38bdf8);
      this.grfArrowR.setColor(grfColor);
      this.grfArrowL.setColor(grfColor);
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
