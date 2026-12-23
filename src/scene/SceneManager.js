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

    this.camTarget = null;
    this.controls.addEventListener('start', () => {
      this.camTarget = null;
    });

    this._setupLighting();
    this._setupStudioStage();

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
  }

  setSceneView(view = 'rig') {
    this.sceneView = view;
    const isFe = view === 'fe3d';
    this.rig.root.visible = !isFe;
    this.feMesh.setVisible(isFe);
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

  setCameraPreset(preset) {
    const p = CAMERA_PRESETS[preset] || CAMERA_PRESETS.iso;
    this.camTarget = {
      pos: new THREE.Vector3(...p.pos),
      target: new THREE.Vector3(...p.target)
    };
  }

  resize() {
    const w = Math.max(this.container.clientWidth, 1);
    const h = Math.max(this.container.clientHeight, 1);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  render(dt = 0.016) {
    if (this.camTarget) {
      const lambda = 7.5;
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, this.camTarget.pos.x, lambda, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, this.camTarget.pos.y, lambda, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, this.camTarget.pos.z, lambda, dt);
      this.controls.target.x = THREE.MathUtils.damp(this.controls.target.x, this.camTarget.target.x, lambda, dt);
      this.controls.target.y = THREE.MathUtils.damp(this.controls.target.y, this.camTarget.target.y, lambda, dt);
      this.controls.target.z = THREE.MathUtils.damp(this.controls.target.z, this.camTarget.target.z, lambda, dt);

      if (this.camera.position.distanceTo(this.camTarget.pos) < 0.006 &&
          this.controls.target.distanceTo(this.camTarget.target) < 0.006) {
        this.camTarget = null;
      }
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}
