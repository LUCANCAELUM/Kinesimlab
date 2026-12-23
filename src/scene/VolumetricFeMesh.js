import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { computeVoxelDamageField } from '../simulation/flexodeal.js';

/**
 * Interactive 3D volumetric hexahedral FE muscle-tendon specimen mesh.
 * Lives inside the main Three.js scene (zero extra WebGL contexts) and supports:
 * - Real-time axial stretch/shortening + Poisson radial bulge
 * - True 3D internal tear void cavities with retracted fiber stubs
 * - Crack-tip stress concentration halos (Kt) & cyclic micro-trauma voxels
 * - Raycast click-to-relocate tear epicenter
 */
export class VolumetricFeMesh {
  constructor() {
    this.group = new THREE.Group();
    this.group.visible = false;
    this.voxels = [];
    this.stubs = [];
    this.lastKey = '';

    // Dimensions of the 3D FE specimen box (meters, scaled generously for studio inspection)
    this.length = 1.55;
    this.width = 0.62;
    this.thickness = 0.56;
    this.baseY = 1.04;

    this.specimen = new THREE.Group();
    this.specimen.position.set(0, this.baseY, 0);
    this.group.add(this.specimen);

    // Aponeurosis collagen top/bottom end-plates (tendon grips)
    this.tendonPlateMat = new THREE.MeshPhysicalMaterial({
      color: 0xeae1d0,
      roughness: 0.28,
      metalness: 0.05,
      clearcoat: 0.48,
      clearcoatRoughness: 0.25,
      sheen: 0.5,
      sheenColor: new THREE.Color('#fff7eb')
    });

    this.gripMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.34,
      metalness: 0.85
    });

    // Chamfered hexahedral tissue voxel catches crisp clearcoat studio bevel highlights
    this.voxGeo = new RoundedBoxGeometry(1, 1, 1, 2, 0.14);
    this.stubGeo = new THREE.CylinderGeometry(0.013, 0.003, 0.15, 10);
    this.stubGeo.rotateZ(Math.PI / 2);

    this.voxelContainer = new THREE.Group();
    this.specimen.add(this.voxelContainer);

    this.stubContainer = new THREE.Group();
    this.specimen.add(this.stubContainer);

    // Sculpted chamfered end clamp fixtures (proximal & distal MTJ collars)
    const plateGeo = new RoundedBoxGeometry(0.068, this.thickness + 0.07, this.width + 0.07, 2, 0.02);
    const gripGeo = new RoundedBoxGeometry(0.095, this.thickness + 0.13, this.width + 0.13, 3, 0.03);
    this.proxPlate = new THREE.Mesh(plateGeo, this.tendonPlateMat);
    this.distPlate = new THREE.Mesh(plateGeo, this.tendonPlateMat);
    this.proxGrip = new THREE.Mesh(gripGeo, this.gripMat);
    this.distGrip = new THREE.Mesh(gripGeo, this.gripMat);
    this.proxPlate.position.x = -this.length * 0.5 - 0.034;
    this.distPlate.position.x = this.length * 0.5 + 0.034;
    this.proxGrip.position.x = -this.length * 0.5 - 0.108;
    this.distGrip.position.x = this.length * 0.5 + 0.108;
    this.specimen.add(this.proxPlate, this.distPlate, this.proxGrip, this.distGrip);

    // Machined cyan titanium caliper rings & anchor bolts flanking both MTJ fixtures
    const caliperGeo = new THREE.TorusGeometry(Math.max(this.thickness, this.width) * 0.58, 0.007, 10, 48);
    caliperGeo.rotateY(Math.PI / 2);
    const caliperMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.48,
      roughness: 0.22,
      metalness: 0.88
    });
    const calL = new THREE.Mesh(caliperGeo, caliperMat);
    const calR = new THREE.Mesh(caliperGeo, caliperMat);
    calL.position.x = -this.length * 0.5 - 0.01;
    calR.position.x = this.length * 0.5 + 0.01;
    this.specimen.add(calL, calR);

    // Subtle aponeurosis guide rails (chamfered collagen plates)
    const railGeo = new RoundedBoxGeometry(this.length + 0.10, 0.022, this.width + 0.05, 2, 0.008);
    this.topApo = new THREE.Mesh(railGeo, this.tendonPlateMat);
    this.botApo = new THREE.Mesh(railGeo, this.tendonPlateMat);
    this.topApo.position.y = this.thickness * 0.5 + 0.014;
    this.botApo.position.y = -this.thickness * 0.5 - 0.014;
    this.specimen.add(this.topApo, this.botApo);

    // Dual-ring glowing epicenter laser beacon showing clickable tear origin
    this.beacon = new THREE.Group();
    const outerBeacon = new THREE.Mesh(
      new THREE.TorusGeometry(0.115, 0.0085, 10, 36),
      new THREE.MeshBasicMaterial({ color: 0xfb7185, transparent: true, opacity: 0.92 })
    );
    const innerBeacon = new THREE.Mesh(
      new THREE.TorusGeometry(0.068, 0.005, 8, 28),
      new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.85 })
    );
    this.beacon.add(outerBeacon, innerBeacon);
    this.beacon.position.set(0, 0, this.width * 0.5 + 0.05);
    this.specimen.add(this.beacon);

    // Sweeping translucent 3D stress-flow scanner ring traversing proximal -> distal MTJ
    const flowGeo = new THREE.TorusGeometry(Math.max(this.thickness, this.width) * 0.54, 0.0055, 8, 48);
    flowGeo.rotateY(Math.PI / 2);
    this.stressFlowRing = new THREE.Mesh(
      flowGeo,
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.32, depthWrite: false })
    );
    this.specimen.add(this.stressFlowRing);

    // Wireframe outer bounding box for clinical FE reference
    const cage = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(this.length + 0.02, this.thickness + 0.02, this.width + 0.02)),
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.25 })
    );
    this.specimen.add(cage);

    this.assemblyT = 1.0;
    this.activeLoc = 0.5;
    this.activePath = false;
    this.nx = 12;
    this.ny = 6;
    this.nz = 5;
  }

  triggerAssembly() {
    this.assemblyT = 0;
  }

  _clearVoxels() {
    this.voxels.forEach((m) => {
      if (m.material) m.material.dispose();
      this.voxelContainer.remove(m);
    });
    this.stubs.forEach((m) => {
      if (m.material) m.material.dispose();
      this.stubContainer.remove(m);
    });
    this.voxels = [];
    this.stubs = [];
  }

  rebuild(flexParams, pathology) {
    const key = [
      flexParams.refinements,
      flexParams.pennationDeg.toFixed(1),
      pathology?.enabled ? 1 : 0,
      pathology?.type || 'none',
      (pathology?.severity || 0).toFixed(2),
      (pathology?.location || 0.5).toFixed(2),
      (pathology?.microTrauma || 0).toFixed(2)
    ].join('|');

    if (key === this.lastKey) return;
    this.lastKey = key;

    this._clearVoxels();

    const nx = Math.min(18, Math.max(8, 8 + (flexParams.refinements || 3) * 2));
    const ny = 5;
    const nz = 4;
    this.nx = nx;
    this.ny = ny;
    this.nz = nz;

    const dx = this.length / nx;
    const dy = this.thickness / ny;
    const dz = this.width / nz;
    const gap = 0.90;

    // 2D base damage slice extended volumetrically through Z depth with Gaussian core bias
    const field2d = computeVoxelDamageField(nx, ny, pathology);
    const activePath = pathology?.enabled && pathology.type !== 'none';
    const sev = pathology?.severity || 0;
    const loc = pathology?.location || 0.5;
    this.beacon.visible = activePath;
    this.beacon.position.x = (loc - 0.5) * this.length;
    this.activeLoc = loc;
    this.activePath = activePath;
    this.assemblyT = 0;

    const shear = Math.tan((flexParams.pennationDeg || 12) * Math.PI / 180) * 0.14;

    for (let ix = 0; ix < nx; ix++) {
      const u = (ix + 0.5) / nx;
      for (let iy = 0; iy < ny; iy++) {
        const v = (iy + 0.5) / ny;
        const baseCell = field2d[ny - 1 - iy]?.[ix] || { damage: 0, isVoid: false, crackTip: 0 };

        for (let iz = 0; iz < nz; iz++) {
          const w = (iz + 0.5) / nz;
          // Depth profile: tears open from front/superficial or core outward
          const depthFactor = activePath && pathology.type === 'mtj_tear'
            ? 0.92 + 0.16 * Math.sin(w * Math.PI)
            : 0.72 + 0.42 * (1 - Math.abs(w - 0.35));

          const dmg = Math.min(1, baseCell.damage * depthFactor);
          const isVoid = activePath && baseCell.isVoid && (iz >= 1 && iz <= nz - 1 ? dmg > 0.55 : dmg > 0.62);
          const crack = activePath ? Math.min(1, baseCell.crackTip * depthFactor) : 0;

          const x = (u - 0.5) * this.length;
          const y = (v - 0.5) * this.thickness;
          const z = (w - 0.5) * this.width;

          if (isVoid) {
            // Render retracted ruptured fiber stubs jutting into the tear cavity!
            if ((ix + iy + iz) % 2 === 0 && sev > 0.25) {
              const stubMat = new THREE.MeshStandardMaterial({
                color: 0xfb7185,
                emissive: 0x9f1239,
                emissiveIntensity: 0.55,
                roughness: 0.45
              });
              const stub = new THREE.Mesh(this.stubGeo, stubMat);
              const side = u < loc ? -1 : 1;
              stub.position.set(x - side * dx * 0.22, y, z);
              stub.rotation.y = (Math.sin(ix * 7 + iz * 11) * 0.25);
              stub.rotation.z = (Math.cos(iy * 5 + ix * 3) * 0.22);
              this.stubContainer.add(stub);
              this.stubs.push(stub);
            }
            continue;
          }

          // Color grading: Intact striated crimson-cyan -> Micro-trauma amber -> Crack-tip yellow/rose
          const color = new THREE.Color();
          const emissive = new THREE.Color(0x000000);
          let emissiveInt = 0.08;
          let roughness = 0.36;

          if (!activePath || dmg < 0.14) {
            // Healthy contractile hexahedron with slight pennation depth shading
            color.setHSL(0.015 + u * 0.01, 0.56, 0.30 + v * 0.08);
            emissive.setHex(0x1f0a0e);
            emissiveInt = 0.18;
          } else if (crack > 0.45) {
            // High-stress crack-tip border halo
            color.setRGB(1.0, 0.85 - crack * 0.45, 0.18);
            emissive.setRGB(0.95, 0.32, 0.15);
            emissiveInt = 0.55 + crack * 0.65;
            roughness = 0.24;
          } else if (dmg >= 0.42) {
            color.setRGB(0.94, 0.18 + (1 - dmg) * 0.38, 0.28);
            emissive.setRGB(0.65, 0.06, 0.18);
            emissiveInt = 0.38 + dmg * 0.45;
          } else {
            // Diffuse fatigue micro-trauma
            color.setRGB(0.92, 0.58 - dmg * 0.22, 0.20);
            emissive.setRGB(0.35, 0.14, 0.04);
            emissiveInt = 0.25;
          }

          const mat = new THREE.MeshPhysicalMaterial({
            color,
            emissive,
            emissiveIntensity: emissiveInt,
            roughness,
            metalness: 0.06,
            clearcoat: 0.42,
            clearcoatRoughness: 0.25
          });

          const mesh = new THREE.Mesh(this.voxGeo, mat);
          const baseScale = new THREE.Vector3(dx * gap, dy * gap, dz * gap);
          const basePos = new THREE.Vector3(x + (v - 0.5) * shear * 0.35, y, z);
          mesh.scale.copy(baseScale);
          mesh.position.copy(basePos);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          mesh.userData = { type: 'fe-voxel', uNorm: Number(u.toFixed(2)), dmg, crack, baseScale, basePos };
          this.voxelContainer.add(mesh);
          this.voxels.push(mesh);
        }
      }
    }
    if (this.clipPlane) {
      this.setClippingPlane(this.clipPlane);
    }
  }

  updateAnimation(phase = 0, activation = 0.5, elapsedS = 0, forceRatio = 1.0) {
    if (!this.group.visible) return;
    // Live axial shortening + incompressible Poisson radial bulge + subtle helical pennation twist
    const s = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);
    const strain = s * 0.16 * (0.4 + activation * 0.8);
    const stretchX = 1.0 - strain;
    const bulgeYZ = 1.0 / Math.sqrt(Math.max(0.75, stretchX));

    this.specimen.scale.set(stretchX, bulgeYZ, bulgeYZ);
    this.specimen.rotation.y = Math.sin(elapsedS * 0.34) * 0.11;
    this.specimen.rotation.x = Math.sin(phase * Math.PI * 2) * 0.045 * (0.4 + activation * 0.6);
    this.specimen.position.y = this.baseY + Math.sin(elapsedS * 1.3) * 0.018;

    // Staggered proximal -> distal wave voxel assembly animation
    if (this.assemblyT < 1.0) {
      this.assemblyT = Math.min(1.0, this.assemblyT + 0.032);
      const tGlobal = this.assemblyT;
      for (let i = 0; i < this.voxels.length; i++) {
        const v = this.voxels[i];
        const ud = v.userData;
        const delay = ud.uNorm * 0.45;
        const localT = Math.max(0, Math.min(1, (tGlobal - delay) / 0.55));
        // Springy ease-out overshoot
        const ease = 1 - Math.pow(1 - localT, 3) + Math.sin(localT * Math.PI) * 0.08 * (1 - localT);
        v.scale.set(ud.baseScale.x * ease, ud.baseScale.y * ease, ud.baseScale.z * ease);
        v.position.set(ud.basePos.x, ud.basePos.y + (1 - Math.min(1, localT)) * 0.08, ud.basePos.z);
      }
    }

    // Sweeping translucent 3D stress-flow ring highlights tear epicenter proximity
    if (this.stressFlowRing) {
      const scanU = (elapsedS * (0.38 + activation * 0.25)) % 1;
      this.stressFlowRing.position.x = (scanU - 0.5) * this.length;
      const distTear = Math.abs(scanU - this.activeLoc);
      const nearTear = this.activePath && distTear < 0.14;
      const rPulse = nearTear ? 1.08 + 0.06 * Math.sin(elapsedS * 16) : 1.0;
      this.stressFlowRing.scale.set(1, rPulse, rPulse);
      this.stressFlowRing.material.color.setHex(nearTear ? 0xfb7185 : 0x38bdf8);
      this.stressFlowRing.material.opacity = nearTear ? 0.68 : 0.24;
    }

    // Dual-ring counter-rotating beacon indicating active tear epicenter
    if (this.beacon.visible) {
      const pulse = 1.0 + 0.14 * Math.sin(elapsedS * 5.0);
      this.beacon.scale.set(pulse, pulse, 1);
      this.beacon.children[0].rotation.z = elapsedS * 0.8;
      this.beacon.children[1].rotation.z = -elapsedS * 1.4;
      this.beacon.children[0].material.opacity = 0.55 + 0.35 * Math.sin(elapsedS * 5.0);
    }

    // Subtle tension tint on aponeurosis end-plates
    const t = Math.min(1, Math.max(0, (forceRatio - 0.8) * 0.8 + activation * 0.35));
    this.tendonPlateMat.color.setRGB(0.92 + t * 0.06, 0.88 - t * 0.12, 0.81 - t * 0.26);
  }

  setClippingPlane(plane = null) {
    this.clipPlane = plane;
    const planes = plane ? [plane] : [];
    const side = plane ? THREE.DoubleSide : THREE.FrontSide;
    const apply = (mat) => {
      if (!mat) return;
      mat.clippingPlanes = planes;
      mat.side = side;
      mat.needsUpdate = true;
    };
    this.voxels.forEach((m) => apply(m.material));
    this.stubs.forEach((m) => apply(m.material));
    apply(this.tendonPlateMat);
    apply(this.gripMat);
  }

  setVisible(visible) {
    this.group.visible = visible;
  }

  getSelectableMeshes() {
    return this.group.visible ? this.voxels : [];
  }
}
