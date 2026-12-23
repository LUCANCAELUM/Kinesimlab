import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { createStudioFloorTexture, createProtractorDecalTexture } from './pbrTextures.js';
import { HumanMuscleRig } from './MuscleRig.js';

const CAMERA_PRESETS = {
  iso: { pos: [1.75, 1.38, 3.25], target: [0, 0.94, 0] },
  front: { pos: [0, 1.14, 3.45], target: [0, 0.94, 0] },
  side: { pos: [3.25, 1.08, 0], target: [0, 0.94, 0] },
  back: { pos: [0, 1.14, -3.45], target: [0, 0.94, 0] },
  upper: { pos: [0.72, 1.44, 1.52], target: [0, 1.24, 0] },
  lower: { pos: [1.05, 0.65, 1.85], target: [0, 0.50, 0] }
};

export class SceneManager {
  constructor(container, onSelectMuscle, onHoverMuscle) {
    this.container = container;
    this.onSelectMuscle = onSelectMuscle;
    this.onHoverMuscle = onHoverMuscle;

    // WebGL2 PBR Renderer with ACES Filmic tone mapping
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.22;
    container.appendChild(this.renderer.domElement);

    // Scene with subtle studio depth
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#060b14');
    this.scene.fog = new THREE.FogExp2('#060b14', 0.072);

    // HDR studio lighting environment
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.68;

    // Camera
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.05, 50);
    this.camera.position.set(...CAMERA_PRESETS.iso.pos);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.065;
    this.controls.target.set(...CAMERA_PRESETS.iso.target);
    this.controls.minDistance = 0.65;
    this.controls.maxDistance = 8.5;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.update();

    // Smooth camera lerp transition state
    this.camLerp = null;
    this.controls.addEventListener('start', () => {
      this.camLerp = null;
    });

    this._setupLighting();
    this._setupStudioStage();

    // Articulated Multi-Head Human Muscle Rig
    this.rig = new HumanMuscleRig();
    this.scene.add(this.rig.root);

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
    const hemi = new THREE.HemisphereLight('#d6e8ff', '#162030', 0.62);
    this.scene.add(hemi);

    // Warm Key Light (sculpts muscle striations & ribs)
    const key = new THREE.DirectionalLight('#fff2df', 2.65);
    key.position.set(2.9, 4.4, 3.4);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 14;
    const d = 2.0;
    key.shadow.camera.left = -d;
    key.shadow.camera.right = d;
    key.shadow.camera.top = d + 1.0;
    key.shadow.camera.bottom = -0.5;
    key.shadow.bias = -0.00035;
    this.scene.add(key);

    // Cool Rim Light (clinical silhouette separation)
    const rim = new THREE.DirectionalLight('#38bdf8', 1.85);
    rim.position.set(-2.8, 2.9, -2.6);
    this.scene.add(rim);

    // Subtle Warm-Neutral Back Kicker
    const kicker = new THREE.DirectionalLight('#fb923c', 0.55);
    kicker.position.set(2.5, 1.8, -2.4);
    this.scene.add(kicker);

    // Soft Front Fill
    const fill = new THREE.DirectionalLight('#93c5fd', 0.68);
    fill.position.set(-2.3, 1.2, 2.4);
    this.scene.add(fill);
  }

  _setupStudioStage() {
    const floorTex = createStudioFloorTexture();
    const floorGeo = new THREE.PlaneGeometry(22, 22);
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.44,
      metalness: 0.36
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // Precision Protractor Calibration Disc beneath subject
    const dialTex = createProtractorDecalTexture();
    const dial = new THREE.Mesh(
      new THREE.PlaneGeometry(1.65, 1.65),
      new THREE.MeshBasicMaterial({ map: dialTex, transparent: true, opacity: 0.85, depthWrite: false })
    );
    dial.rotation.x = -Math.PI / 2;
    dial.position.y = 0.002;
    this.scene.add(dial);

    // Outer metallic plinth ring
    const plinthRing = new THREE.Mesh(
      new THREE.RingGeometry(0.76, 0.785, 72),
      new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.32, side: THREE.DoubleSide })
    );
    plinthRing.rotation.x = -Math.PI / 2;
    plinthRing.position.y = 0.003;
    this.scene.add(plinthRing);
  }

  _raycast(e) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    return this.raycaster.intersectObjects(this.rig.getSelectableMeshes(), false);
  }

  _handleClick(e) {
    const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
    if (dist > 6) return; // Ignore orbit drags
    const hits = this._raycast(e);
    if (hits.length > 0) {
      const mName = hits[0].object.userData.muscleName;
      if (mName && this.onSelectMuscle) {
        this.onSelectMuscle(mName);
      }
    }
  }

  _handleHover(e) {
    const hits = this._raycast(e);
    if (hits.length > 0) {
      const mName = hits[0].object.userData.muscleName;
      this.renderer.domElement.style.cursor = 'pointer';
      this.rig.setHoveredMuscle(mName);
      if (this.onHoverMuscle) {
        const rect = this.container.getBoundingClientRect();
        this.onHoverMuscle(mName, e.clientX - rect.left, e.clientY - rect.top);
      }
    } else {
      this.renderer.domElement.style.cursor = 'grab';
      this.rig.setHoveredMuscle(null);
      if (this.onHoverMuscle) {
        this.onHoverMuscle(null, 0, 0);
      }
    }
  }

  setCameraPreset(preset) {
    const p = CAMERA_PRESETS[preset] || CAMERA_PRESETS.iso;
    this.camLerp = {
      startPos: this.camera.position.clone(),
      endPos: new THREE.Vector3(...p.pos),
      startTarget: this.controls.target.clone(),
      endTarget: new THREE.Vector3(...p.target),
      progress: 0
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
    if (this.camLerp) {
      this.camLerp.progress = Math.min(1, this.camLerp.progress + dt * 3.4);
      const t = 1 - Math.pow(1 - this.camLerp.progress, 3); // cubic ease-out
      this.camera.position.lerpVectors(this.camLerp.startPos, this.camLerp.endPos, t);
      this.controls.target.lerpVectors(this.camLerp.startTarget, this.camLerp.endTarget, t);
      if (this.camLerp.progress >= 1) this.camLerp = null;
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}
