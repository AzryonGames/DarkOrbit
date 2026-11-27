import * as THREE from 'three';
import { EnemyArchetype } from '../types/game';
import { AssetLoader } from './AssetLoader';
import { TextureBundle } from './textures';

export interface SpaceshipRig {
  root: THREE.Group;
  hullGroup: THREE.Group;
  landingGear: THREE.Group;
  thrusterPlumes: THREE.Mesh[];
  thrusterLights: THREE.PointLight[];
  navStrobes: THREE.Mesh[];
  shieldBubble: THREE.Mesh;
  shieldUniforms: { uTime: { value: number }; uHit: { value: number } };
  cockpitCameraAnchor: THREE.Object3D;
  muzzleLeft: THREE.Object3D;
  muzzleRight: THREE.Object3D;
  mixer: THREE.AnimationMixer | null;
  setGearDeployed: (amount: number) => void;
  setThrust: (amount: number, time: number) => void;
  triggerShieldHit: () => void;
  updateVisuals: (dt: number, shieldFlashDecay: number) => void;
}

export interface ExplorerRig {
  root: THREE.Group;
  headPivot: THREE.Group;
  weaponPivot: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  muzzle: THREE.Object3D;
  updateWalk: (speed: number, time: number) => void;
}

export function buildSpaceship(
  textures: TextureBundle,
  isSoftwareGl: boolean,
  assetLoader: AssetLoader
): SpaceshipRig {
  const root = new THREE.Group();
  const hullGroup = new THREE.Group();
  root.add(hullGroup);

  let mixer: THREE.AnimationMixer | null = null;
  const loadedGlb = assetLoader.cloneModel('vanguard_ix');

  if (loadedGlb) {
    // Preserve authentic GLB materials, textures, hierarchy, and animations
    loadedGlb.scene.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (mat && mat.name === 'CanopyOpticalGlass') {
          mesh.material = new THREE.MeshPhysicalMaterial({
            color: 0x9aa3ad,
            roughness: 0.08,
            metalness: 0.1,
            transmission: isSoftwareGl ? 0 : 0.86,
            transparent: true,
            opacity: isSoftwareGl ? 0.32 : 1.0,
            ior: 1.52,
            thickness: 0.4,
            clearcoat: 1.0,
            depthWrite: false,
          });
          mesh.renderOrder = 5;
        }
      }
    });
    hullGroup.add(loadedGlb.scene);

    if (loadedGlb.animations.length > 0) {
      mixer = new THREE.AnimationMixer(loadedGlb.scene);
      const idleClip = THREE.AnimationClip.findByName(loadedGlb.animations, 'Idle') ?? loadedGlb.animations[0];
      if (idleClip) {
        mixer.clipAction(idleClip).play();
      }
    }
  } else {
    // Minimal wireframe indicator only if GLB failed (error is surfaced in LoadingScreen)
    const fallbackMat = new THREE.MeshStandardMaterial({ color: 0x3b3f47, roughness: 0.5, metalness: 0.6, wireframe: true });
    const fb = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.1, 8.2), fallbackMat);
    fb.position.y = 1.35;
    hullGroup.add(fb);
  }

  // First-person cockpit camera anchor (inside canopy above instrument dash)
  const cockpitCameraAnchor = new THREE.Object3D();
  cockpitCameraAnchor.position.set(0, 2.38, -2.02);
  hullGroup.add(cockpitCameraAnchor);

  // Weapon Muzzles
  const muzzleLeft = new THREE.Object3D();
  muzzleLeft.position.set(-2.2, 1.25, -1.2);
  hullGroup.add(muzzleLeft);
  const muzzleRight = new THREE.Object3D();
  muzzleRight.position.set(2.2, 1.25, -1.2);
  hullGroup.add(muzzleRight);

  // Volumetric Rear Thruster Plumes & Point Lights
  const thrusterPlumes: THREE.Mesh[] = [];
  const thrusterLights: THREE.PointLight[] = [];
  const plumeGeo = new THREE.ConeGeometry(0.56, 4.2, 18, 1, true);
  plumeGeo.rotateX(Math.PI / 2);
  plumeGeo.translate(0, 0, 2.1);

  for (const side of [-1, 1]) {
    const plumeMat = new THREE.MeshBasicMaterial({
      color: 0xd4a56a,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const plume = new THREE.Mesh(plumeGeo, plumeMat);
    plume.position.set(side * 0.9, 1.41, 5.3);
    hullGroup.add(plume);
    thrusterPlumes.push(plume);

    if (side === 1) {
      const tLight = new THREE.PointLight(0xd9a86c, 0, 20, 2);
      tLight.position.set(0, 1.4, 6.2);
      hullGroup.add(tLight);
      thrusterLights.push(tLight);
    }
  }

  // Navigation Strobe Lights
  const navStrobes: THREE.Mesh[] = [];
  const strobePositions: [number, number, number, number][] = [
    [-6.2, 1.38, 2.1, 0xd4a56a],
    [6.2, 1.38, 2.1, 0xeae6df],
    [0, 2.45, 2.2, 0xd4a56a],
  ];
  for (const [x, y, z, col] of strobePositions) {
    const strobe = new THREE.Mesh(
      new THREE.SphereGeometry(0.08, 8, 8),
      new THREE.MeshBasicMaterial({ color: col })
    );
    strobe.position.set(x, y, z);
    hullGroup.add(strobe);
    navStrobes.push(strobe);
  }

  // Extendable Landing Gear
  const landingGear = new THREE.Group();
  hullGroup.add(landingGear);
  const silverMat = new THREE.MeshStandardMaterial({ color: 0x9ea4ab, roughness: 0.25, metalness: 0.9 });
  const titaniumMat = new THREE.MeshStandardMaterial({ color: 0x3b3f47, roughness: 0.38, metalness: 0.82 });

  const gearOffsets: [number, number, number][] = [
    [0, 0.77, -2.9],
    [-1.45, 0.77, 1.85],
    [1.45, 0.77, 1.85],
  ];
  for (const [gx, gy, gz] of gearOffsets) {
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.85, 10), silverMat);
    strut.position.set(gx, gy - 0.35, gz);
    strut.castShadow = true;
    landingGear.add(strut);

    const skid = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.1, 0.95), titaniumMat);
    skid.position.set(gx, gy - 0.72, gz);
    skid.castShadow = true;
    landingGear.add(skid);
  }

  // Energy Shield Fresnel Ripple Bubble (visible only on hit impact)
  const shieldUniforms = {
    uTime: { value: 0 },
    uHit: { value: 0 },
  };
  const shieldMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: shieldUniforms,
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewPos;
      varying vec3 vPos;
      void main() {
        vPos = position;
        vNormal = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uHit;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      varying vec3 vPos;
      void main() {
        vec3 viewDir = normalize(vViewPos);
        float fresnel = pow(1.0 - max(0.0, dot(viewDir, vNormal)), 2.6);
        float ripple = 0.65 + 0.35 * sin(vPos.z * 3.5 - uTime * 14.0);
        float alpha = fresnel * uHit * ripple * 0.75;
        gl_FragColor = vec4(0.84, 0.65, 0.42, alpha);
      }
    `,
  });
  const shieldGeo = new THREE.SphereGeometry(6.8, 28, 20);
  shieldGeo.scale(1.05, 0.42, 1.15);
  const shieldBubble = new THREE.Mesh(shieldGeo, shieldMat);
  shieldBubble.position.set(0, 1.4, 0);
  shieldBubble.visible = false;
  hullGroup.add(shieldBubble);

  // Subtle metallic polish on hull albedo if loaded without roughness variation
  void textures;

  const setGearDeployed = (amount: number) => {
    const clamped = THREE.MathUtils.clamp(amount, 0, 1);
    landingGear.position.y = (1 - clamped) * 0.78;
    landingGear.scale.y = Math.max(0.01, clamped);
    landingGear.visible = clamped > 0.05;
  };

  const setThrust = (amount: number, time: number) => {
    const t = THREE.MathUtils.clamp(amount, 0, 1.5);
    const flicker = 0.92 + Math.sin(time * 42) * 0.08;
    for (const plume of thrusterPlumes) {
      const mat = plume.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.min(0.75, t * 0.55 * flicker);
      plume.scale.set(0.65 + t * 0.35, 0.65 + t * 0.35, 0.35 + t * 1.1 * flicker);
      plume.visible = t > 0.03;
    }
    for (const light of thrusterLights) {
      light.intensity = t * 5.0 * flicker;
    }
    if (mixer) {
      mixer.timeScale = 0.6 + t * 2.2;
    }
  };

  const triggerShieldHit = () => {
    shieldUniforms.uHit.value = 1.0;
    shieldBubble.visible = true;
  };

  const updateVisuals = (dt: number, elapsed: number) => {
    if (mixer) mixer.update(dt);
    shieldUniforms.uTime.value = elapsed;
    if (shieldUniforms.uHit.value > 0.01) {
      shieldUniforms.uHit.value = Math.max(0, shieldUniforms.uHit.value - dt * 2.1);
      shieldBubble.visible = shieldUniforms.uHit.value > 0.02;
    } else {
      shieldBubble.visible = false;
    }
  };

  return {
    root,
    hullGroup,
    landingGear,
    thrusterPlumes,
    thrusterLights,
    navStrobes,
    shieldBubble,
    shieldUniforms,
    cockpitCameraAnchor,
    muzzleLeft,
    muzzleRight,
    mixer,
    setGearDeployed,
    setThrust,
    triggerShieldHit,
    updateVisuals,
  };
}

export function buildExplorer(textures: TextureBundle): ExplorerRig {
  const root = new THREE.Group();

  const suitMat = new THREE.MeshStandardMaterial({
    color: 0x383a3e,
    map: textures.hullAlbedo,
    roughness: 0.78,
    metalness: 0.15,
  });
  const armorMat = new THREE.MeshStandardMaterial({
    color: 0x8f949b,
    roughness: 0.36,
    metalness: 0.75,
  });
  const visorMat = new THREE.MeshPhysicalMaterial({
    color: 0xb88b52,
    roughness: 0.12,
    metalness: 0.88,
    clearcoat: 1.0,
  });

  const leftLeg = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.55, 6, 10), suitMat);
  leftLeg.position.set(-0.18, 0.42, 0);
  leftLeg.castShadow = true;
  root.add(leftLeg);

  const rightLeg = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.55, 6, 10), suitMat);
  rightLeg.position.set(0.18, 0.42, 0);
  rightLeg.castShadow = true;
  root.add(rightLeg);

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.68, 0.34), suitMat);
  torso.position.set(0, 1.12, 0);
  torso.castShadow = true;
  root.add(torso);

  const chestPlate = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.38, 0.38), armorMat);
  chestPlate.position.set(0, 1.22, -0.02);
  root.add(chestPlate);

  const lifeSupportPack = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.56, 0.24), armorMat);
  lifeSupportPack.position.set(0, 1.18, 0.25);
  lifeSupportPack.castShadow = true;
  root.add(lifeSupportPack);

  const headPivot = new THREE.Group();
  headPivot.position.set(0, 1.62, 0);
  root.add(headPivot);

  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 14), armorMat);
  helmet.castShadow = true;
  headPivot.add(helmet);

  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.19, 14, 12, 0, Math.PI, 0, Math.PI), visorMat);
  visor.rotation.y = Math.PI;
  visor.position.z = -0.05;
  headPivot.add(visor);

  const weaponPivot = new THREE.Group();
  weaponPivot.position.set(0.34, 1.18, -0.18);
  root.add(weaponPivot);

  const rifleBody = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.16, 0.78), armorMat);
  rifleBody.position.z = -0.25;
  weaponPivot.add(rifleBody);

  const rifleCore = new THREE.Mesh(
    new THREE.BoxGeometry(0.06, 0.06, 0.42),
    new THREE.MeshStandardMaterial({ color: 0xd4a56a, emissive: 0xc28a48, emissiveIntensity: 0.7 })
  );
  rifleCore.position.set(0, 0.04, -0.3);
  weaponPivot.add(rifleCore);

  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.02, -0.7);
  weaponPivot.add(muzzle);

  const updateWalk = (speed: number, time: number) => {
    const amp = Math.min(0.55, speed * 0.07);
    leftLeg.rotation.x = Math.sin(time * 9) * amp;
    rightLeg.rotation.x = -Math.sin(time * 9) * amp;
    torso.position.y = 1.12 + Math.abs(Math.cos(time * 9)) * amp * 0.08;
  };

  return { root, headPivot, weaponPivot, leftLeg, rightLeg, muzzle, updateWalk };
}

export interface AlienInstance {
  group: THREE.Group;
  archetype: EnemyArchetype;
  mixer: THREE.AnimationMixer | null;
  triggerAttackAnim: () => void;
  animate: (dt: number, hitFlash: number, telegraph: number) => void;
  hitMeshes: THREE.Mesh[];
}

export function buildAlienModel(
  archetype: EnemyArchetype,
  _textures: TextureBundle,
  assetLoader: AssetLoader
): AlienInstance {
  const group = new THREE.Group();
  const hitMeshes: THREE.Mesh[] = [];
  const loaded = assetLoader.cloneModel(archetype);

  let mixer: THREE.AnimationMixer | null = null;
  let idleAction: THREE.AnimationAction | null = null;
  let attackAction: THREE.AnimationAction | null = null;

  const clonedMaterials: THREE.MeshStandardMaterial[] = [];

  if (loaded) {
    loaded.scene.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        // Clone material per instance so hitFlash doesn't tint sibling enemies
        if (mesh.material) {
          const mat = (mesh.material as THREE.MeshStandardMaterial).clone();
          mesh.material = mat;
          clonedMaterials.push(mat);
        }
        hitMeshes.push(mesh);
      }
    });
    group.add(loaded.scene);

    if (loaded.animations.length > 0) {
      mixer = new THREE.AnimationMixer(loaded.scene);
      const idleClip = THREE.AnimationClip.findByName(loaded.animations, 'Idle') ?? loaded.animations[0];
      const atkClip = THREE.AnimationClip.findByName(loaded.animations, 'Attack');
      if (idleClip) {
        idleAction = mixer.clipAction(idleClip);
        idleAction.play();
      }
      if (atkClip) {
        attackAction = mixer.clipAction(atkClip);
        attackAction.loop = THREE.LoopOnce;
        attackAction.clampWhenFinished = false;
      }
    }
  } else {
    const fb = new THREE.Mesh(
      new THREE.OctahedronGeometry(1.0, 1),
      new THREE.MeshStandardMaterial({ color: 0x45493a, wireframe: true })
    );
    group.add(fb);
    hitMeshes.push(fb);
  }

  const triggerAttackAnim = () => {
    if (attackAction && idleAction) {
      attackAction.reset().setEffectiveWeight(1).play();
    }
  };

  const animate = (dt: number, hitFlash: number, telegraph: number) => {
    if (mixer) mixer.update(dt);
    for (const mat of clonedMaterials) {
      if (mat.name === 'AmberSensoryCore') {
        mat.emissiveIntensity = 1.0 + telegraph * 2.5;
      } else {
        mat.emissive.setHex(hitFlash > 0 ? 0x8a5e32 : 0x000000);
      }
    }
  };

  return { group, archetype, mixer, triggerAttackAnim, animate, hitMeshes };
}
