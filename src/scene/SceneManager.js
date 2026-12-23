import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import {
  createStudioFloorTexture,
  createProtractorDecalTexture,
  createContactShadowTexture,
  createFloorRoughnessTexture
} from './pbrTextures.js';
import { HumanMuscleRig } from './MuscleRig.js';
import { VolumetricFeMesh } from './VolumetricFeMesh.js';

const CAMERA_PRESETS = {
  iso: { pos: [1.68, 1.36, 3.12], target: [0, 0.94, 0] },
  front: { pos: [0, 1.14, 3.35], target: [0, 0.94, 0] },
  side: { pos: [3.15, 1.08, 0], target: [0, 0.94, 0] },
  back: { pos: [0, 1.14, -3.35], target: [0, 0.94, 0] },
  upper: { pos: [0.64, 1.44, 1.38], target: [0, 1.26, 0] },
  lower: { pos: [0.98, 0.64, 1.76], target: [0, 0.50, 0] },
  fe3d: { pos: [0.58, 1.42, 2.38], target: [0, 1.04, 0] }
};

function detectSoftwareWebGL() {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export class SceneManager {
  constructor(container, onSelectMuscle, onHoverMuscle, onSelectVoxel = null) {
    this.container = container;
    this.onSelectMuscle = onSelectMuscle;
    this.onHoverMuscle = onHoverMuscle;
    this.onSelectVoxel = onSelectVoxel;
    this.sceneView = 'rig';
    this.isSoftwareGl = detectSoftwareWebGL();

    // WebGL2 Hyper-Realistic PBR Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance'
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.32;
    this.renderer.localClippingEnabled = true;
    container.appendChild(this.renderer.domElement);

    this.maxAnisotropy = Math.min(16, this.renderer.capabilities.getMaxAnisotropy() || 4);

    // Scene with matched dark clinical horizon fog
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#060b14');
    this.scene.fog = new THREE.FogExp2('#070d18', 0.058);

    // Studio HDR environment reflections
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.78;
    pmrem.dispose();

    // Camera
    this.camera = new THREE.PerspectiveCamera(37, 1, 0.05, 50);
    this.camera.position.set(...CAMERA_PRESETS.iso.pos);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.065;
    this.controls.target.set(...CAMERA_PRESETS.iso.target);
    this.controls.minDistance = 0.55;
    this.controls.maxDistance = 8.5;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.update();

    this.camTransition = null;
    this.camTarget = null;
    this.controls.addEventListener('start', () => {
      this.camTransition = null;
      this.camTarget = null;
    });

    this.stageTime = 0;
    this.stageTransition = {
      active: false,
      toFe: false,
      progress: 1.0
    };
    this.stageAnimRefs = { rings: [], waveRing: null };
    this._arcPos = new THREE.Vector3();
    this._arcTgt = new THREE.Vector3();
    this.clipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1.0);
    this.sliceConfig = { axis: 'off', offset: 0.5 };
    this.tour = { active: false, idx: 0, timer: 0, onChapter: null };

    this._setupLighting();
    this._setupStudioStage();

    // Translucent cyan anatomical clipping slice guide frame
    const sliceGeo = new THREE.PlaneGeometry(1.75, 1.75);
    const sliceEdge = new THREE.LineSegments(
      new THREE.EdgesGeometry(sliceGeo),
      new THREE.LineBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.85 })
    );
    const sliceFill = new THREE.Mesh(
      sliceGeo,
      new THREE.MeshBasicMaterial({ color: 0x06b6d4, transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false })
    );
    this.sliceHelper = new THREE.Group();
    this.sliceHelper.add(sliceFill, sliceEdge);
    this.sliceHelper.visible = false;
    this.scene.add(this.sliceHelper);

    // Articulated Hyper-3D Écorché Human Muscle Rig + Interactive 3D Volumetric FE Specimen
    this.rig = new HumanMuscleRig(this.maxAnisotropy);
    this.scene.add(this.rig.root);

    this.feMesh = new VolumetricFeMesh();
    this.scene.add(this.feMesh.group);

    // Pre-warm shaders once on real GPUs
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Raycasting for click-to-inspect & hover tooltip
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.pointerDownPos = { x: 0, y: 0 };

    this.renderer.domElement.addEventListener('pointerdown', (e) => {
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
    });
    this.renderer.domElement.addEventListener('pointerup', (e) => this._handleClick(e));
    this.renderer.domElement.addEventListener('pointermove', (e) => this._handleHover(e));
    this.renderer.domElement.addEventListener('pointerleave', () => {
      this.rig.setHoveredMuscle(null);
      if (this.onHoverMuscle) this.onHoverMuscle(null, 0, 0);
    });

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
  }

  _setupLighting() {
    // Cool clinical sky/ground bounce
    const hemi = new THREE.HemisphereLight('#d4e9ff', '#162032', 0.65);
    this.scene.add(hemi);

    // Warm primary key light (sculpts deep 3D fascicle grooves & rib relief)
    const key = new THREE.DirectionalLight('#fff0d9', 2.85);
    key.position.set(2.8, 4.4, 3.2);
    if (!this.isSoftwareGl) {
      key.castShadow = true;
      key.shadow.mapSize.set(2048, 2048);
      key.shadow.camera.near = 0.5;
      key.shadow.camera.far = 14;
      const d = 2.0;
      key.shadow.camera.left = -d;
      key.shadow.camera.right = d;
      key.shadow.camera.top = d + 1.0;
      key.shadow.camera.bottom = -0.5;
      key.shadow.bias = -0.0004;
      key.shadow.normalBias = 0.018;
      key.shadow.radius = 3.2;
    }
    this.scene.add(key);

    // Crisp cool rim backlight separating dark écorché silhouette
    const rim = new THREE.DirectionalLight('#38bdf8', 2.35);
    rim.position.set(-2.8, 2.9, -2.5);
    this.scene.add(rim);

    // Warm rear accent kicker catching arterial SSS & posterior back fascicles
    const kicker = new THREE.DirectionalLight('#fb923c', 1.15);
    kicker.position.set(2.4, 1.9, -2.6);
    this.scene.add(kicker);

    // Subtle crimson-warm upward ground bounce into pecs, quads & glutes
    const bounce = new THREE.DirectionalLight('#7f1d1d', 0.48);
    bounce.position.set(0.4, -2.2, 1.8);
    this.scene.add(bounce);

    // Overhead sculptural spot highlighting deltoid/trap/cranium specular crest
    const crownSpot = new THREE.SpotLight('#fff4e6', 6.5, 9, Math.PI / 5.5, 0.85, 1.4);
    crownSpot.position.set(0.6, 4.1, 0.9);
    crownSpot.target.position.set(0, 1.15, 0);
    this.scene.add(crownSpot, crownSpot.target);

    // Soft front-left fill preventing crushed shadows
    const fill = new THREE.DirectionalLight('#93c5fd', 0.78);
    fill.position.set(-2.4, 1.2, 2.4);
    this.scene.add(fill);

    // Studio photographic strip softboxes (elongated wet-fascicle highlights)
    if (!this.isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      const softKey = new THREE.RectAreaLight('#fff5e6', 3.8, 0.85, 2.6);
      softKey.position.set(1.85, 1.6, 1.9);
      softKey.lookAt(0, 1.05, 0);
      this.scene.add(softKey);

      const softRim = new THREE.RectAreaLight('#67e8f9', 3.4, 0.65, 2.4);
      softRim.position.set(-1.9, 1.5, -1.7);
      softRim.lookAt(0, 1.05, 0);
      this.scene.add(softRim);
    }
  }

  _setupStudioStage() {
    // Photographic studio cyclorama gradient dome for true depth behind figure
    const domeGeo = new THREE.SphereGeometry(18, 32, 20);
    const domeMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topCol: { value: new THREE.Color('#040811') },
        midCol: { value: new THREE.Color('#0e1c30') },
        botCol: { value: new THREE.Color('#04070d') }
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topCol;
        uniform vec3 midCol;
        uniform vec3 botCol;
        varying vec3 vWorldPos;
        void main() {
          float h = normalize(vWorldPos).y;
          vec3 col = h > 0.0
            ? mix(midCol, topCol, pow(h, 0.65))
            : mix(midCol, botCol, pow(-h, 0.5));
          gl_FragColor = vec4(col, 1.0);
        }
      `
    });
    this.scene.add(new THREE.Mesh(domeGeo, domeMat));

    const floorTex = createStudioFloorTexture(this.maxAnisotropy);
    const floorRough = createFloorRoughnessTexture(this.maxAnisotropy);
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 24),
      new THREE.MeshStandardMaterial({
        map: floorTex,
        roughnessMap: floorRough,
        roughness: 0.58,
        metalness: 0.42
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // Precision protractor calibration dial (polygonOffset avoids Z-fighting)
    const dialTex = createProtractorDecalTexture(this.maxAnisotropy);
    const dial = new THREE.Mesh(
      new THREE.PlaneGeometry(1.68, 1.68),
      new THREE.MeshBasicMaterial({
        map: dialTex,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1
      })
    );
    dial.rotation.x = -Math.PI / 2;
    dial.position.y = 0.004;
    this.scene.add(dial);

    // Soft radial contact shadow directly beneath the feet
    const contactTex = createContactShadowTexture();
    const contact = new THREE.Mesh(
      new THREE.PlaneGeometry(1.05, 0.82),
      new THREE.MeshBasicMaterial({
        map: contactTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.72
      })
    );
    contact.rotation.x = -Math.PI / 2;
    contact.position.y = 0.006;
    this.scene.add(contact);

    // Outer calibrated steel-cyan plinth ring
    const plinthRing = new THREE.Mesh(
      new THREE.RingGeometry(0.77, 0.795, 72),
      new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.36, side: THREE.DoubleSide })
    );
    plinthRing.rotation.x = -Math.PI / 2;
    plinthRing.position.y = 0.005;
    this.scene.add(plinthRing);

    // Sculpted dual-tier anodized studio dais plinth (subtle bevel & light-guide collar)
    const daisOuterMat = new THREE.MeshStandardMaterial({
      color: 0x0b1322,
      roughness: 0.34,
      metalness: 0.78
    });
    const daisInner = new THREE.Mesh(new THREE.CylinderGeometry(0.84, 0.90, 0.018, 72), daisOuterMat);
    daisInner.position.y = -0.009;
    daisInner.receiveShadow = true;
    this.scene.add(daisInner);

    const daisCollar = new THREE.Mesh(
      new THREE.TorusGeometry(0.885, 0.0085, 12, 96),
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0ea5e9,
        emissiveIntensity: 0.55,
        roughness: 0.2,
        metalness: 0.85
      })
    );
    daisCollar.rotation.x = Math.PI / 2;
    daisCollar.position.y = 0.002;
    this.scene.add(daisCollar);

    // Counter-rotating precision goniometric arc rings floating just above dais
    const makeArcRing = (radius, tube, arcLen, color, y, speed, tiltX = 0) => {
      const m = new THREE.Mesh(
        new THREE.TorusGeometry(radius, tube, 8, 64, arcLen),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.34 })
      );
      m.rotation.x = Math.PI / 2 + tiltX;
      m.position.y = y;
      this.scene.add(m);
      this.stageAnimRefs.rings.push({ mesh: m, speed });
    };
    makeArcRing(0.98, 0.0038, Math.PI * 0.52, '#38bdf8', 0.014, 0.22);
    makeArcRing(0.98, 0.0038, Math.PI * 0.52, '#38bdf8', 0.014, 0.22);
    this.stageAnimRefs.rings[1].mesh.rotation.z = Math.PI;
    makeArcRing(1.12, 0.0028, Math.PI * 0.36, '#a78bfa', 0.020, -0.16);
    makeArcRing(1.12, 0.0028, Math.PI * 0.36, '#a78bfa', 0.020, -0.16);
    this.stageAnimRefs.rings[3].mesh.rotation.z = Math.PI;

    // Load-reactive radial energy pulse ring on plinth floor
    const waveRing = new THREE.Mesh(
      new THREE.RingGeometry(0.46, 0.485, 64),
      new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.24, side: THREE.DoubleSide, depthWrite: false })
    );
    waveRing.rotation.x = -Math.PI / 2;
    waveRing.position.y = 0.007;
    this.scene.add(waveRing);
    this.stageAnimRefs.waveRing = waveRing;

    // Subtle elevated architectural studio depth halo (real GPUs only)
    if (!this.isSoftwareGl) {
      const upperHalo = new THREE.Mesh(
        new THREE.TorusGeometry(2.35, 0.004, 8, 96),
        new THREE.MeshBasicMaterial({ color: '#1e3a5f', transparent: true, opacity: 0.28 })
      );
      upperHalo.rotation.x = Math.PI / 2;
      upperHalo.position.y = 2.42;
      this.scene.add(upperHalo);
      this.stageAnimRefs.rings.push({ mesh: upperHalo, speed: 0.04 });
    }
  }

  setSceneView(view = 'rig') {
    const isFe = view === 'fe3d';
    const changed = view !== this.sceneView;
    this.sceneView = view;

    if (!changed) {
      this.rig.root.visible = !isFe;
      this.feMesh.setVisible(isFe);
      return;
    }

    // Launch smooth 3D morph transition (scale + elevation + subtle spin)
    this.rig.root.visible = true;
    this.feMesh.setVisible(true);
    if (isFe && typeof this.feMesh.triggerAssembly === 'function') {
      this.feMesh.triggerAssembly();
    }
    this.stageTransition = {
      active: true,
      toFe: isFe,
      progress: 0
    };
    this.setCameraPreset(isFe ? 'fe3d' : 'iso');
  }

  _raycast(e) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const targets = this.sceneView === 'fe3d' ? this.feMesh.getSelectableMeshes() : this.rig.getSelectableMeshes();
    return this.raycaster.intersectObjects(targets, false);
  }

  _handleClick(e) {
    const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
    if (dist > 6) return;
    const hits = this._raycast(e);
    if (hits.length > 0) {
      const ud = hits[0].object.userData;
      if (ud.type === 'fe-voxel' && this.onSelectVoxel) {
        this.onSelectVoxel(ud.uNorm);
      } else if (ud.muscleName && this.onSelectMuscle) {
        this.onSelectMuscle(ud.muscleName);
      }
    }
  }

  _handleHover(e) {
    const hits = this._raycast(e);
    if (hits.length > 0) {
      const ud = hits[0].object.userData;
      this.renderer.domElement.style.cursor = ud.type === 'fe-voxel' ? 'crosshair' : 'pointer';
      if (ud.type === 'fe-voxel') {
        this.rig.setHoveredMuscle(null);
        if (this.onHoverMuscle) {
          const rect = this.container.getBoundingClientRect();
          this.onHoverMuscle(`FE Voxel · u=${Math.round(ud.uNorm * 100)}% (dmg ${Math.round(ud.dmg * 100)}%)`, e.clientX - rect.left, e.clientY - rect.top, true);
        }
      } else {
        this.rig.setHoveredMuscle(ud.muscleName);
        if (this.onHoverMuscle) {
          const rect = this.container.getBoundingClientRect();
          this.onHoverMuscle(ud.muscleName, e.clientX - rect.left, e.clientY - rect.top, false);
        }
      }
    } else {
      this.renderer.domElement.style.cursor = 'grab';
      this.rig.setHoveredMuscle(null);
      if (this.onHoverMuscle) {
        this.onHoverMuscle(null, 0, 0, false);
      }
    }
  }

  setSlicePlane(axis = 'off', offset = 0.5) {
    this.sliceConfig = { axis, offset };
    if (axis === 'off') {
      this.sliceHelper.visible = false;
      this.rig.setClippingPlane(null);
      this.feMesh.setClippingPlane(null);
      return;
    }

    const t = Math.max(0, Math.min(1, Number(offset)));
    this.sliceHelper.visible = true;
    this.sliceHelper.rotation.set(0, 0, 0);
    this.sliceHelper.position.set(0, 1.0, 0);

    if (axis === 'y') {
      const y = THREE.MathUtils.lerp(0.18, 1.88, t);
      this.clipPlane.set(new THREE.Vector3(0, -1, 0), y);
      this.sliceHelper.rotation.x = Math.PI / 2;
      this.sliceHelper.position.set(0, y, 0);
    } else if (axis === 'x') {
      const x = THREE.MathUtils.lerp(-0.55, 0.55, t);
      this.clipPlane.set(new THREE.Vector3(-1, 0, 0), x);
      this.sliceHelper.rotation.y = Math.PI / 2;
      this.sliceHelper.position.set(x, 1.02, 0);
    } else {
      const z = THREE.MathUtils.lerp(-0.35, 0.35, t);
      this.clipPlane.set(new THREE.Vector3(0, 0, -1), z);
      this.sliceHelper.position.set(0, 1.02, z);
    }

    this.rig.setClippingPlane(this.clipPlane);
    this.feMesh.setClippingPlane(this.clipPlane);
  }

  setTourMode(active, onChapter = null) {
    this.tour.active = Boolean(active);
    this.tour.onChapter = onChapter;
    this.tour.idx = 0;
    this.tour.timer = 0;
    if (this.tour.active) {
      this._triggerTourChapter(0);
    }
  }

  _triggerTourChapter(idx) {
    const chapters = [
      { view: 'rig', cam: 'iso', label: '1/6 · 3/4 Hero Écorché Rig' },
      { view: 'rig', cam: 'upper', label: '2/6 · Upper Limb & Fascicle Detail' },
      { view: 'rig', cam: 'side', label: '3/6 · Sagittal Kinetic Chain' },
      { view: 'rig', cam: 'back', label: '4/6 · Posterior Thoracolumbar & Calves' },
      { view: 'rig', cam: 'lower', label: '5/6 · Lower Limb & Patellar Tracking' },
      { view: 'fe3d', cam: 'fe3d', label: '6/6 · Volumetric 3D FE Tear Specimen' }
    ];
    const ch = chapters[idx % chapters.length];
    if (ch.view !== this.sceneView) {
      this.setSceneView(ch.view);
    } else {
      this.setCameraPreset(ch.cam);
    }
    if (this.tour.onChapter) this.tour.onChapter(ch);
  }

  setCameraPreset(preset) {
    const p = CAMERA_PRESETS[preset] || CAMERA_PRESETS.iso;
    const endPos = new THREE.Vector3(...p.pos);
    const endTgt = new THREE.Vector3(...p.target);
    this.camTransition = {
      t: 0,
      dur: this.isSoftwareGl ? 0.35 : 0.72,
      startPos: this.camera.position.clone(),
      endPos,
      startTgt: this.controls.target.clone(),
      endTgt,
      arcLift: Math.min(0.42, this.camera.position.distanceTo(endPos) * 0.14)
    };
    this.camTarget = null;
  }

  resize() {
    const w = Math.max(this.container.clientWidth, 1);
    const h = Math.max(this.container.clientHeight, 1);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  render(dt = 0.016, forceRatio = 1.0, activation = 0.3) {
    const safeDt = Math.min(dt, 0.05);
    this.stageTime += safeDt;

    // 1. Curved crane-arc camera swoop transition
    if (this.camTransition) {
      const tr = this.camTransition;
      tr.t = Math.min(1, tr.t + safeDt / tr.dur);
      // Smooth cubic ease-out
      const e = 1 - Math.pow(1 - tr.t, 3);
      // Spherical-style gentle orbital curve lift at midpoint
      const lift = Math.sin(tr.t * Math.PI) * tr.arcLift;
      this._arcPos.lerpVectors(tr.startPos, tr.endPos, e);
      // Keep distance slightly swooped outward when passing around the figure
      const horizStart = Math.hypot(tr.startPos.x - tr.startTgt.x, tr.startPos.z - tr.startTgt.z);
      const horizEnd = Math.hypot(tr.endPos.x - tr.endTgt.x, tr.endPos.z - tr.endTgt.z);
      const curHoriz = Math.hypot(this._arcPos.x - tr.endTgt.x, this._arcPos.z - tr.endTgt.z);
      const targetHoriz = THREE.MathUtils.lerp(horizStart, horizEnd, e);
      if (curHoriz > 0.05 && targetHoriz > 0.05) {
        const s = targetHoriz / curHoriz;
        this._arcPos.x = tr.endTgt.x + (this._arcPos.x - tr.endTgt.x) * s;
        this._arcPos.z = tr.endTgt.z + (this._arcPos.z - tr.endTgt.z) * s;
      }
      this._arcPos.y += lift;
      this._arcTgt.lerpVectors(tr.startTgt, tr.endTgt, e);
      this.camera.position.copy(this._arcPos);
      this.controls.target.copy(this._arcTgt);
      if (tr.t >= 1) this.camTransition = null;
    }

    // 2. Smooth 3D Rig ↔ Volumetric FE morph transition
    if (this.stageTransition.active) {
      const st = this.stageTransition;
      st.progress = Math.min(1, st.progress + safeDt * 1.9);
      const u = st.progress;
      const easeIn = u * u * u;
      const easeOut = 1 - Math.pow(1 - u, 3);
      // Subtle elastic settle for arriving 3D subject
      const arriveScale = st.toFe
        ? (0.25 + 0.75 * easeOut + Math.sin(u * Math.PI) * 0.04)
        : (0.45 + 0.55 * easeOut);
      const departScale = Math.max(0.01, 1 - easeIn * 0.78);

      if (st.toFe) {
        this.rig.root.scale.setScalar(departScale);
        this.rig.root.position.y = -easeIn * 0.16;
        this.rig.root.rotation.y = easeIn * 0.55;
        this.feMesh.group.scale.setScalar(arriveScale);
        this.feMesh.group.position.y = (1 - easeOut) * 0.18;
        this.feMesh.group.rotation.y = -(1 - easeOut) * 0.45;
      } else {
        this.feMesh.group.scale.setScalar(departScale);
        this.feMesh.group.position.y = easeIn * 0.18;
        this.feMesh.group.rotation.y = easeIn * 0.48;
        this.rig.root.scale.setScalar(arriveScale);
        this.rig.root.position.y = -(1 - easeOut) * 0.14;
        this.rig.root.rotation.y = -(1 - easeOut) * 0.45;
      }

      if (st.progress >= 1) {
        st.active = false;
        this.rig.root.scale.setScalar(1);
        this.rig.root.position.y = 0;
        this.rig.root.rotation.y = 0;
        this.rig.root.visible = !st.toFe;
        this.feMesh.group.scale.setScalar(1);
        this.feMesh.group.position.y = 0;
        this.feMesh.group.rotation.y = 0;
        this.feMesh.setVisible(st.toFe);
      }
    }

    // 3. Animated counter-rotating studio calibration rings & load-breathing wave pulse
    const spdMult = 1.0 + Math.min(1.5, Math.max(0, forceRatio - 0.9) * 0.8 + activation * 0.6);
    for (let i = 0; i < this.stageAnimRefs.rings.length; i++) {
      const r = this.stageAnimRefs.rings[i];
      r.mesh.rotation.z += r.speed * spdMult * safeDt;
    }
    if (this.stageAnimRefs.waveRing) {
      const cycle = (this.stageTime * (0.42 + activation * 0.35)) % 1;
      const wScale = 0.72 + cycle * 1.48;
      this.stageAnimRefs.waveRing.scale.set(wScale, wScale, 1);
      this.stageAnimRefs.waveRing.material.opacity = (1 - cycle) * (0.14 + Math.min(0.26, activation * 0.24));
      this.stageAnimRefs.waveRing.material.color.setHex(forceRatio > 1.32 ? 0xfb7185 : (forceRatio > 1.12 ? 0xf59e0b : 0x38bdf8));
    }

    // 4. Cinematic auto-tour presentation stepper
    if (this.tour.active) {
      this.tour.timer += safeDt;
      if (this.tour.timer >= 5.2) {
        this.tour.timer = 0;
        this.tour.idx = (this.tour.idx + 1) % 6;
        this._triggerTourChapter(this.tour.idx);
      }
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}
