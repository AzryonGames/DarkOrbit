import * as THREE from 'three';
import { AssetLoader } from './AssetLoader';
import { TextureBundle } from './textures';

export function groundHeightAtVespera(x: number, z: number): number {
  const dist = Math.hypot(x, z);
  if (dist < 28) return 0;
  const blend = THREE.MathUtils.smoothstep(dist, 28, 70);
  const hills =
    Math.sin(x * 0.028) * Math.cos(z * 0.025) * 14 +
    Math.sin(x * 0.07 + 1.2) * Math.sin(z * 0.065) * 5 +
    Math.max(0, (dist - 140) * 0.16);
  return hills * blend;
}

export function groundHeightAtAurelia(x: number, z: number): number {
  const dist = Math.hypot(x, z);
  if (dist < 24) return 0;
  const blend = THREE.MathUtils.smoothstep(dist, 24, 52);
  const canyon =
    Math.sin(x * 0.032 + 0.5) * Math.cos(z * 0.034) * 10.5 +
    Math.cos(x * 0.085) * Math.sin(z * 0.075) * 3.2 +
    Math.max(0, (dist - 165) * 0.22);
  return canyon * blend;
}

function createAtmosphereShader(colorHex: number, power = 3.2, intensity = 0.72): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uPower: { value: power },
      uIntensity: { value: intensity },
      uSunDir: { value: new THREE.Vector3(0.55, 0.24, -0.78).normalize() },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = viewMatrix * worldPos;
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uPower;
      uniform float uIntensity;
      uniform vec3 uSunDir;
      varying vec3 vNormal;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;
      void main() {
        float rim = pow(clamp(0.75 + dot(vNormal, vViewDir), 0.0, 1.0), uPower);
        float sunLight = smoothstep(-0.35, 0.65, dot(vWorldNormal, normalize(uSunDir)));
        float alpha = rim * uIntensity * (0.25 + 0.75 * sunLight);
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
}

export interface WorldHandles {
  vesperaGroup: THREE.Group;
  spaceGroup: THREE.Group;
  aureliaGroup: THREE.Group;
  starfield: THREE.Points;
  skyDome: THREE.Mesh;
  skyUniforms: {
    uAtmo: { value: number };
    uSunDir: { value: THREE.Vector3 };
  };
  windDustPoints: THREE.Points;
  nebulaSprites: THREE.Sprite[];
  cloudLayer: THREE.Group;
  stationGroup: THREE.Group;
  kaelenPlanet: THREE.Group;
  blackHoleGroup: THREE.Group;
  accretionDisk: THREE.Mesh;
  singularityGate: THREE.Group;
  monoliths: { id: string; group: THREE.Group; pos: THREE.Vector3; scanned: boolean; ring: THREE.Object3D }[];
  asteroids: { pos: THREE.Vector3; radius: number }[];
  scanTargets: { id: string; pos: THREE.Vector3; radius: number; label: string }[];
  landingBeaconPos: THREE.Vector3;
  attachLazyAssets: (loader: AssetLoader) => void;
  update: (dt: number, elapsed: number, altitude: number, env: string) => void;
  dispose: () => void;
}

export function createUniverseWorld(
  scene: THREE.Scene,
  textures: TextureBundle,
  assetLoader: AssetLoader
): WorldHandles {
  const disposables: { dispose: () => void }[] = [];
  const mixers: THREE.AnimationMixer[] = [];

  // ---------------------------------------------------------------------------
  // 1. ATMOSPHERIC SKY DOME + DEEP SPACE STARFIELD
  // ---------------------------------------------------------------------------
  const skyUniforms = {
    uAtmo: { value: 1.0 },
    uSunDir: { value: new THREE.Vector3(0.55, 0.24, -0.78).normalize() },
  };

  const skyGeo = new THREE.SphereGeometry(2800, 36, 24);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: skyUniforms,
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform float uAtmo;
      uniform vec3 uSunDir;
      varying vec3 vWorldDir;
      void main() {
        vec3 dir = normalize(vWorldDir);
        float horizon = clamp(1.0 - abs(dir.y), 0.0, 1.0);
        float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);

        vec3 spaceCol = vec3(0.022, 0.024, 0.030);
        float band = exp(-pow(dir.y * 3.2 + dir.x * 1.1, 2.0));
        spaceCol += vec3(0.052, 0.042, 0.035) * band;

        vec3 zenithCol = vec3(0.050, 0.054, 0.065);
        vec3 horizonCol = vec3(0.24, 0.19, 0.14);
        vec3 atmoCol = mix(zenithCol, horizonCol, pow(horizon, 2.5));
        atmoCol += vec3(0.55, 0.42, 0.28) * pow(sunDot, 14.0) * 0.65;
        atmoCol += vec3(0.80, 0.65, 0.45) * pow(sunDot, 110.0) * 0.85;

        vec3 finalCol = mix(spaceCol, atmoCol, clamp(uAtmo, 0.0, 1.0));
        gl_FragColor = vec4(finalCol, 1.0);
      }
    `,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  scene.add(skyDome);
  disposables.push(skyGeo, skyMat);

  // 4,400 Parallax Stars
  const starCount = 4400;
  const starPos = new Float32Array(starCount * 3);
  const starCols = new Float32Array(starCount * 3);
  const tmpCol = new THREE.Color();
  for (let i = 0; i < starCount; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    const r = 1800 + Math.random() * 820;
    starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = r * Math.cos(phi);
    starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

    const warmth = Math.random();
    if (warmth > 0.7) tmpCol.setHex(0xe5d4b3);
    else if (warmth > 0.3) tmpCol.setHex(0xd8dce0);
    else tmpCol.setHex(0x9ea5ad);
    const dim = 0.45 + Math.random() * 0.55;
    starCols[i * 3] = tmpCol.r * dim;
    starCols[i * 3 + 1] = tmpCol.g * dim;
    starCols[i * 3 + 2] = tmpCol.b * dim;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(starCols, 3));
  const starMat = new THREE.PointsMaterial({
    size: 3.4,
    vertexColors: true,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });
  const starfield = new THREE.Points(starGeo, starMat);
  scene.add(starfield);
  disposables.push(starGeo, starMat);

  // ---------------------------------------------------------------------------
  // 2. HOME PLANET VESPERA-IV (PBR TERRAIN, LAUNCH PAD, ATMOSPHERE PLANET)
  // ---------------------------------------------------------------------------
  const vesperaGroup = new THREE.Group();
  scene.add(vesperaGroup);

  const vAlbedo = assetLoader.getTexture('vespera_albedo') ?? textures.terrainAlbedo;
  const vNormal = assetLoader.getTexture('vespera_normal');
  vAlbedo.repeat.set(12, 12);
  if (vNormal) vNormal.repeat.set(12, 12);

  const vTerrainGeo = new THREE.PlaneGeometry(540, 540, 96, 96);
  vTerrainGeo.rotateX(-Math.PI / 2);
  const vPos = vTerrainGeo.attributes.position;
  for (let i = 0; i < vPos.count; i++) {
    vPos.setY(i, groundHeightAtVespera(vPos.getX(i), vPos.getZ(i)));
  }
  vTerrainGeo.computeVertexNormals();
  const vTerrainMat = new THREE.MeshStandardMaterial({
    color: 0x6b6054,
    map: vAlbedo,
    normalMap: vNormal ?? undefined,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughness: 0.92,
    metalness: 0.04,
  });
  const vTerrain = new THREE.Mesh(vTerrainGeo, vTerrainMat);
  vTerrain.receiveShadow = true;
  vesperaGroup.add(vTerrain);
  disposables.push(vTerrainGeo, vTerrainMat);

  const hullAlbedo = assetLoader.getTexture('hull_albedo') ?? textures.hullAlbedo;
  const hullNormal = assetLoader.getTexture('hull_normal');
  const padMat = new THREE.MeshStandardMaterial({
    color: 0x454952,
    map: hullAlbedo,
    normalMap: hullNormal ?? undefined,
    roughness: 0.65,
    metalness: 0.55,
  });
  const padRimMat = new THREE.MeshStandardMaterial({
    color: 0x8c7355,
    roughness: 0.45,
    metalness: 0.7,
  });
  const padBase = new THREE.Mesh(new THREE.CylinderGeometry(14, 16.5, 0.9, 28), padMat);
  padBase.position.y = -0.35;
  padBase.receiveShadow = true;
  vesperaGroup.add(padBase);

  const padRing = new THREE.Mesh(new THREE.RingGeometry(9.5, 10.2, 36), padRimMat);
  padRing.rotation.x = -Math.PI / 2;
  padRing.position.y = 0.12;
  padRing.material.polygonOffset = true;
  padRing.material.polygonOffsetFactor = -1;
  vesperaGroup.add(padRing);

  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 2 + Math.PI / 4;
    const tx = Math.cos(ang) * 14.2;
    const tz = Math.sin(ang) * 14.2;
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.75, 5.2, 0.75), padMat);
    pylon.position.set(tx, 2.6, tz);
    pylon.castShadow = true;
    vesperaGroup.add(pylon);

    const lamp = new THREE.Mesh(
      new THREE.BoxGeometry(0.85, 0.45, 0.45),
      new THREE.MeshBasicMaterial({ color: 0xe5d4b3 })
    );
    lamp.position.set(tx, 5.1, tz);
    lamp.lookAt(0, 0, 0);
    vesperaGroup.add(lamp);
  }

  // Horizon Ringed Planet with Multi-Layer Sphere + Atmosphere Fresnel Shader
  const horizonPlanet = new THREE.Group();
  horizonPlanet.position.set(-420, 290, -1100);
  vesperaGroup.add(horizonPlanet);

  const hpMat = new THREE.MeshStandardMaterial({
    map: assetLoader.getTexture('kaelen_albedo') ?? textures.planetBand,
    normalMap: assetLoader.getTexture('kaelen_normal') ?? undefined,
    roughness: 0.85,
    metalness: 0.05,
  });
  const hpSphere = new THREE.Mesh(new THREE.SphereGeometry(240, 48, 36), hpMat);
  horizonPlanet.add(hpSphere);

  const hpAtmo = new THREE.Mesh(
    new THREE.SphereGeometry(254, 40, 28),
    createAtmosphereShader(0xd4a56a, 3.0, 0.72)
  );
  horizonPlanet.add(hpAtmo);

  const hpRing = new THREE.Mesh(
    new THREE.RingGeometry(290, 445, 72),
    new THREE.MeshBasicMaterial({
      map: textures.ringTexture,
      transparent: true,
      opacity: 0.58,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  hpRing.rotation.x = Math.PI * 0.42;
  hpRing.rotation.y = 0.25;
  horizonPlanet.add(hpRing);

  // Atmospheric Cloud Deck
  const cloudLayer = new THREE.Group();
  vesperaGroup.add(cloudLayer);
  const cloudMat = new THREE.SpriteMaterial({
    map: textures.dustSprite,
    color: 0x9b8b78,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
  });
  for (let i = 0; i < 65; i++) {
    const spr = new THREE.Sprite(cloudMat);
    const ang = Math.random() * Math.PI * 2;
    const rad = 25 + Math.random() * 260;
    spr.position.set(Math.cos(ang) * rad, 145 + Math.random() * 85, Math.sin(ang) * rad);
    const sc = 70 + Math.random() * 90;
    spr.scale.set(sc * 1.6, sc * 0.55, 1);
    cloudLayer.add(spr);
  }

  // Wind-blown Surface Cosmic Dust
  const dustCount = 420;
  const dustArr = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    dustArr[i * 3] = (Math.random() - 0.5) * 160;
    dustArr[i * 3 + 1] = 0.4 + Math.random() * 18;
    dustArr[i * 3 + 2] = (Math.random() - 0.5) * 160;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustArr, 3));
  const dustMat = new THREE.PointsMaterial({
    size: 1.6,
    map: textures.dustSprite,
    color: 0xd4c2a8,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const windDustPoints = new THREE.Points(dustGeo, dustMat);
  scene.add(windDustPoints);
  disposables.push(dustGeo, dustMat);

  // ---------------------------------------------------------------------------
  // 3. DEEP SPACE UNIVERSE (GLB ASTEROIDS, KAELEN-B, STATION IX, NEBULA, BLACK HOLE)
  // ---------------------------------------------------------------------------
  const spaceGroup = new THREE.Group();
  scene.add(spaceGroup);

  // Extract geometry from loaded asteroid_boulder.glb for high-detail InstancedMesh
  const astGlb = assetLoader.cloneModel('asteroid_boulder');
  let astGeo: THREE.BufferGeometry = new THREE.DodecahedronGeometry(1, 2);
  let astMat: THREE.Material = new THREE.MeshStandardMaterial({
    color: 0x524c45,
    roughness: 0.88,
    metalness: 0.14,
  });
  if (astGlb) {
    astGlb.scene.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) {
        const m = c as THREE.Mesh;
        astGeo = m.geometry;
        astMat = m.material as THREE.Material;
      }
    });
  }

  const astCount = 170;
  const astMesh = new THREE.InstancedMesh(astGeo, astMat, astCount);
  const dummy = new THREE.Object3D();
  const asteroids: { pos: THREE.Vector3; radius: number }[] = [];
  for (let i = 0; i < astCount; i++) {
    const t = i / astCount;
    const angle = t * Math.PI * 2 * 3 + Math.random() * 0.4;
    const dist = 110 + Math.random() * 680;
    const px = Math.cos(angle) * dist + (Math.random() - 0.5) * 90;
    const py = (Math.random() - 0.5) * 140;
    const pz = -280 - Math.sin(angle) * dist * 0.75 + (Math.random() - 0.5) * 110;
    const scale = 2.8 + Math.random() * 9.5;
    dummy.position.set(px, py, pz);
    dummy.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    dummy.scale.set(scale, scale * (0.7 + Math.random() * 0.5), scale * (0.8 + Math.random() * 0.4));
    dummy.updateMatrix();
    astMesh.setMatrixAt(i, dummy.matrix);
    const shade = 0.65 + Math.random() * 0.45;
    astMesh.setColorAt(i, new THREE.Color(0.5 * shade, 0.46 * shade, 0.42 * shade));
    asteroids.push({ pos: new THREE.Vector3(px, py, pz), radius: scale });
  }
  astMesh.instanceMatrix.needsUpdate = true;
  if (astMesh.instanceColor) astMesh.instanceColor.needsUpdate = true;
  astMesh.computeBoundingSphere();
  spaceGroup.add(astMesh);

  // Kaelen-B Ringed Gas Giant (Multi-layer 3D Sphere + Cloud Shell + Fresnel Atmosphere)
  const kaelenPlanet = new THREE.Group();
  kaelenPlanet.position.set(220, 35, -720);
  spaceGroup.add(kaelenPlanet);

  const kaelenBodyMat = new THREE.MeshStandardMaterial({
    map: textures.planetBand,
    roughness: 0.78,
    metalness: 0.08,
  });
  const kaelenBody = new THREE.Mesh(new THREE.SphereGeometry(115, 48, 36), kaelenBodyMat);
  kaelenPlanet.add(kaelenBody);

  const kaelenCloudShell = new THREE.Mesh(
    new THREE.SphereGeometry(117.5, 40, 32),
    new THREE.MeshStandardMaterial({
      map: textures.dustSprite,
      color: 0xb8a388,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
    })
  );
  kaelenPlanet.add(kaelenCloudShell);

  const kaelenAtmo = new THREE.Mesh(
    new THREE.SphereGeometry(124, 40, 28),
    createAtmosphereShader(0xd4a56a, 3.4, 0.78)
  );
  kaelenPlanet.add(kaelenAtmo);

  const kaelenRing = new THREE.Mesh(
    new THREE.RingGeometry(142, 238, 72),
    new THREE.MeshStandardMaterial({
      map: textures.ringTexture,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      roughness: 0.9,
    })
  );
  kaelenRing.rotation.x = Math.PI * 0.42;
  kaelenRing.rotation.y = -0.18;
  kaelenPlanet.add(kaelenRing);

  // Volumetric-looking Deep Space Nebula Clouds around Station IX / Umbral Drift
  const nebulaSprites: THREE.Sprite[] = [];
  const nebulaMat = new THREE.SpriteMaterial({
    map: textures.dustSprite,
    color: 0x5c4c3d,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
  });
  for (let i = 0; i < 28; i++) {
    const spr = new THREE.Sprite(nebulaMat);
    spr.position.set(
      (Math.random() - 0.5) * 420,
      (Math.random() - 0.5) * 180 + 25,
      -880 - Math.random() * 340
    );
    const sc = 90 + Math.random() * 140;
    spr.scale.set(sc * 1.4, sc, 1);
    spaceGroup.add(spr);
    nebulaSprites.push(spr);
  }

  // Station IX Group (lazy-attached when station_ix.glb finishes loading)
  const stationGroup = new THREE.Group();
  stationGroup.position.set(-280, 20, -980);
  spaceGroup.add(stationGroup);
  let stationAttached = false;

  // Supermassive Black Hole & Singularity Gateway
  const blackHoleGroup = new THREE.Group();
  blackHoleGroup.position.set(0, 60, -1620);
  spaceGroup.add(blackHoleGroup);

  const eventHorizon = new THREE.Mesh(
    new THREE.SphereGeometry(72, 40, 32),
    new THREE.MeshBasicMaterial({ color: 0x020203 })
  );
  blackHoleGroup.add(eventHorizon);

  const lensingHalo = new THREE.Mesh(
    new THREE.RingGeometry(73, 88, 72),
    new THREE.MeshBasicMaterial({
      color: 0xd4a56a,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  blackHoleGroup.add(lensingHalo);

  const accretionDisk = new THREE.Mesh(
    new THREE.RingGeometry(82, 230, 80),
    new THREE.MeshBasicMaterial({
      map: textures.accretionTexture,
      transparent: true,
      opacity: 0.94,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  accretionDisk.rotation.x = Math.PI * 0.42;
  blackHoleGroup.add(accretionDisk);

  const singularityGate = new THREE.Group();
  singularityGate.position.set(0, -18, 280);
  blackHoleGroup.add(singularityGate);

  const gateOuter = new THREE.Mesh(
    new THREE.TorusGeometry(24, 1.8, 12, 36),
    new THREE.MeshStandardMaterial({ color: 0x2a2723, roughness: 0.42, metalness: 0.8 })
  );
  singularityGate.add(gateOuter);
  const gatePortal = new THREE.Mesh(
    new THREE.CircleGeometry(21, 32),
    new THREE.MeshBasicMaterial({ color: 0xd4a56a, transparent: true, opacity: 0.3, side: THREE.DoubleSide })
  );
  singularityGate.add(gatePortal);

  // ---------------------------------------------------------------------------
  // 4. ALIEN PLANET AURELIA-B (TERRAIN, MONOLITH GLBs, CAVERN, ALIEN FLORA)
  // ---------------------------------------------------------------------------
  const aureliaGroup = new THREE.Group();
  aureliaGroup.visible = false;
  scene.add(aureliaGroup);

  const aTerrainGeo = new THREE.PlaneGeometry(540, 540, 96, 96);
  aTerrainGeo.rotateX(-Math.PI / 2);
  const aPos = aTerrainGeo.attributes.position;
  for (let i = 0; i < aPos.count; i++) {
    aPos.setY(i, groundHeightAtAurelia(aPos.getX(i), aPos.getZ(i)));
  }
  aTerrainGeo.computeVertexNormals();
  const aTerrainMat = new THREE.MeshStandardMaterial({
    color: 0x524940,
    map: textures.terrainAlbedo,
    bumpMap: textures.terrainBump,
    bumpScale: 0.45,
    roughness: 0.94,
    metalness: 0.05,
  });
  const aTerrain = new THREE.Mesh(aTerrainGeo, aTerrainMat);
  aTerrain.receiveShadow = true;
  aureliaGroup.add(aTerrain);
  disposables.push(aTerrainGeo, aTerrainMat);

  const landingBeaconPos = new THREE.Vector3(0, 0.2, 0);
  const lzRing = new THREE.Mesh(
    new THREE.RingGeometry(11, 12.2, 36),
    new THREE.MeshBasicMaterial({ color: 0xd4a56a, side: THREE.DoubleSide, transparent: true, opacity: 0.65 })
  );
  lzRing.rotation.x = -Math.PI / 2;
  lzRing.position.y = 0.14;
  aureliaGroup.add(lzRing);

  const monoPositions: [string, number, number][] = [
    ['mono_1', -46, -58],
    ['mono_2', 52, -74],
    ['mono_3', -8, -124],
  ];
  const monoliths: WorldHandles['monoliths'] = [];
  for (const [id, mx, mz] of monoPositions) {
    const gy = groundHeightAtAurelia(mx, mz);
    const mGroup = new THREE.Group();
    mGroup.position.set(mx, gy, mz);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(2.8, 0.14, 8, 24),
      new THREE.MeshStandardMaterial({ color: 0xd4a56a, emissive: 0xc28a48, emissiveIntensity: 1.0 })
    );
    ring.position.y = 14.2;
    mGroup.add(ring);
    aureliaGroup.add(mGroup);
    monoliths.push({ id, group: mGroup, pos: new THREE.Vector3(mx, gy, mz), scanned: false, ring });
  }
  let monolithsAttached = false;

  const vaultGroup = new THREE.Group();
  const vy = groundHeightAtAurelia(0, -146);
  vaultGroup.position.set(0, vy, -146);
  aureliaGroup.add(vaultGroup);

  const archMat = new THREE.MeshStandardMaterial({ color: 0x242220, roughness: 0.85, metalness: 0.18 });
  const arch = new THREE.Mesh(new THREE.TorusGeometry(14, 3.8, 10, 24, Math.PI), archMat);
  arch.position.y = 1.5;
  arch.castShadow = true;
  vaultGroup.add(arch);

  const cavernAbyss = new THREE.Mesh(
    new THREE.CircleGeometry(12.5, 24),
    new THREE.MeshBasicMaterial({ color: 0x050507 })
  );
  cavernAbyss.position.set(0, 4.5, -1.5);
  vaultGroup.add(cavernAbyss);

  const floraGeo = new THREE.CylinderGeometry(0.08, 0.32, 4.4, 8);
  floraGeo.translate(0, 2.2, 0);
  const floraMat = new THREE.MeshStandardMaterial({ color: 0x4b4f3d, roughness: 0.72, metalness: 0.12 });
  const floraCount = 95;
  const floraMesh = new THREE.InstancedMesh(floraGeo, floraMat, floraCount);
  for (let i = 0; i < floraCount; i++) {
    const ang = Math.random() * Math.PI * 2;
    const rad = 28 + Math.random() * 145;
    const fx = Math.cos(ang) * rad;
    const fz = Math.sin(ang) * rad;
    const fy = groundHeightAtAurelia(fx, fz);
    dummy.position.set(fx, fy - 0.1, fz);
    dummy.rotation.set((Math.random() - 0.5) * 0.35, Math.random() * Math.PI, (Math.random() - 0.5) * 0.35);
    const sc = 0.65 + Math.random() * 1.1;
    dummy.scale.set(sc, sc * (0.8 + Math.random() * 0.7), sc);
    dummy.updateMatrix();
    floraMesh.setMatrixAt(i, dummy.matrix);
  }
  floraMesh.instanceMatrix.needsUpdate = true;
  floraMesh.computeBoundingSphere();
  aureliaGroup.add(floraMesh);

  const scanTargets = [
    { id: 'kaelen_scan', pos: new THREE.Vector3(165, 35, -565), radius: 58, label: 'Kaelen-B Signal Buoy' },
    { id: 'station_scan', pos: new THREE.Vector3(-280, 20, -980), radius: 52, label: 'Station IX Black-Box' },
  ];

  // Attach lazy-loaded mission GLBs and planetary maps without blocking initial launch
  const attachLazyAssets = (loader: AssetLoader) => {
    const kAlb = loader.getTexture('kaelen_albedo');
    const kNorm = loader.getTexture('kaelen_normal');
    if (kAlb) {
      kaelenBodyMat.map = kAlb;
      if (kNorm) {
        kaelenBodyMat.normalMap = kNorm;
        kaelenBodyMat.normalScale.set(1.0, 1.0);
      }
      kaelenBodyMat.needsUpdate = true;
    }

    const aAlb = loader.getTexture('aurelia_albedo');
    const aNorm = loader.getTexture('aurelia_normal');
    if (aAlb) {
      aAlb.repeat.set(12, 12);
      aTerrainMat.map = aAlb;
      if (aNorm) {
        aNorm.repeat.set(12, 12);
        aTerrainMat.normalMap = aNorm;
      }
      aTerrainMat.needsUpdate = true;
    }

    if (!stationAttached) {
      const st = loader.cloneModel('station_ix');
      if (st) {
        stationAttached = true;
        stationGroup.add(st.scene);
        if (st.animations.length > 0) {
          const mx = new THREE.AnimationMixer(st.scene);
          mx.clipAction(st.animations[0]).play();
          mixers.push(mx);
        }
      }
    }

    if (!monolithsAttached && loader.hasModel('ancient_monolith')) {
      monolithsAttached = true;
      for (const m of monoliths) {
        const mono = loader.cloneModel('ancient_monolith');
        if (mono) {
          m.group.add(mono.scene);
          if (mono.animations.length > 0) {
            const mx = new THREE.AnimationMixer(mono.scene);
            mx.clipAction(mono.animations[0]).play();
            mixers.push(mx);
          }
        }
      }
    }
  };

  const update = (dt: number, elapsed: number, altitude: number, env: string) => {
    for (const mx of mixers) mx.update(dt);

    if (env === 'vespera_pad') {
      const atmo = 1 - THREE.MathUtils.smoothstep(altitude, 110, 430);
      skyUniforms.uAtmo.value = atmo;
      vesperaGroup.visible = altitude < 800;
      spaceGroup.visible = true;
      aureliaGroup.visible = false;
      windDustPoints.visible = altitude < 160;
    } else if (env === 'aurelia_surface') {
      skyUniforms.uAtmo.value = 0.85 * (1 - THREE.MathUtils.smoothstep(altitude, 120, 420));
      vesperaGroup.visible = false;
      spaceGroup.visible = altitude > 260;
      aureliaGroup.visible = true;
      windDustPoints.visible = altitude < 140;
    } else {
      skyUniforms.uAtmo.value = 0.0;
      vesperaGroup.visible = false;
      spaceGroup.visible = true;
      aureliaGroup.visible = false;
      windDustPoints.visible = false;
    }

    if (windDustPoints.visible) {
      const posAttr = windDustPoints.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < posAttr.count; i++) {
        let x = posAttr.getX(i) + dt * 14;
        if (x > 80) x = -80;
        posAttr.setX(i, x);
      }
      posAttr.needsUpdate = true;
    }

    accretionDisk.rotation.z += dt * 0.35;
    lensingHalo.lookAt(0, 0, 0);
    kaelenBody.rotation.y += dt * 0.015;
    kaelenCloudShell.rotation.y += dt * 0.024;

    for (let i = 0; i < nebulaSprites.length; i++) {
      nebulaSprites[i].material.rotation += dt * (i % 2 === 0 ? 0.04 : -0.03);
    }

    for (const m of monoliths) {
      m.ring.rotation.y = elapsed * 0.8;
    }
  };

  const dispose = () => {
    for (const d of disposables) d.dispose();
  };

  return {
    vesperaGroup,
    spaceGroup,
    aureliaGroup,
    starfield,
    skyDome,
    skyUniforms,
    windDustPoints,
    nebulaSprites,
    cloudLayer,
    stationGroup,
    kaelenPlanet,
    blackHoleGroup,
    accretionDisk,
    singularityGate,
    monoliths,
    asteroids,
    scanTargets,
    landingBeaconPos,
    attachLazyAssets,
    update,
    dispose,
  };
}
