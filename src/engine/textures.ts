import * as THREE from 'three';

function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

// Deterministic pseudo-random helper
function hash2(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

export interface TextureBundle {
  hullAlbedo: THREE.CanvasTexture;
  hullRoughness: THREE.CanvasTexture;
  terrainAlbedo: THREE.CanvasTexture;
  terrainBump: THREE.CanvasTexture;
  planetBand: THREE.CanvasTexture;
  ringTexture: THREE.CanvasTexture;
  accretionTexture: THREE.CanvasTexture;
  monolithGlyphs: THREE.CanvasTexture;
  dustSprite: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  dispose: () => void;
}

export function createProceduralTextures(maxAnisotropy: number): TextureBundle {
  // 1. Brushed Dark Titanium / Graphite Hull Plating
  const [hullC, hullCtx] = createCanvas(512, 512);
  hullCtx.fillStyle = '#24262b';
  hullCtx.fillRect(0, 0, 512, 512);

  // Brushed horizontal streaks
  for (let i = 0; i < 1600; i++) {
    const x = hash2(i, 1) * 512;
    const y = hash2(i, 2) * 512;
    const len = 18 + hash2(i, 3) * 65;
    const v = 28 + Math.floor(hash2(i, 4) * 26);
    hullCtx.strokeStyle = `rgba(${v}, ${v + 2}, ${v + 5}, 0.25)`;
    hullCtx.lineWidth = 1;
    hullCtx.beginPath();
    hullCtx.moveTo(x, y);
    hullCtx.lineTo(x + len, y);
    hullCtx.stroke();
  }

  // Panel seams & industrial rivets
  hullCtx.strokeStyle = '#121316';
  hullCtx.lineWidth = 2;
  const panels = [0, 128, 256, 384, 512];
  for (const p of panels) {
    hullCtx.beginPath();
    hullCtx.moveTo(p, 0);
    hullCtx.lineTo(p, 512);
    hullCtx.stroke();
    hullCtx.beginPath();
    hullCtx.moveTo(0, p);
    hullCtx.lineTo(512, p);
    hullCtx.stroke();
  }
  // Subtle bronze/silver trim line
  hullCtx.fillStyle = 'rgba(140, 115, 85, 0.38)';
  hullCtx.fillRect(0, 252, 512, 8);

  // Rivets
  hullCtx.fillStyle = '#3b3e46';
  for (let gx = 16; gx < 512; gx += 64) {
    for (let gy = 16; gy < 512; gy += 64) {
      hullCtx.beginPath();
      hullCtx.arc(gx, gy, 2, 0, Math.PI * 2);
      hullCtx.fill();
    }
  }

  const hullAlbedo = new THREE.CanvasTexture(hullC);
  hullAlbedo.colorSpace = THREE.SRGBColorSpace;
  hullAlbedo.wrapS = hullAlbedo.wrapT = THREE.RepeatWrapping;
  hullAlbedo.anisotropy = maxAnisotropy;

  // Hull Roughness Map (linear)
  const [hullRC, hullRCtx] = createCanvas(512, 512);
  hullRCtx.fillStyle = '#707070';
  hullRCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 900; i++) {
    const x = hash2(i, 9) * 512;
    const y = hash2(i, 10) * 512;
    const w = 15 + hash2(i, 11) * 50;
    const g = 75 + Math.floor(hash2(i, 12) * 85);
    hullRCtx.fillStyle = `rgb(${g},${g},${g})`;
    hullRCtx.fillRect(x, y, w, 2);
  }
  const hullRoughness = new THREE.CanvasTexture(hullRC);
  hullRoughness.wrapS = hullRoughness.wrapT = THREE.RepeatWrapping;
  hullRoughness.anisotropy = maxAnisotropy;

  // 2. Rocky Desert / Basalt Planetary Terrain
  const [terrC, terrCtx] = createCanvas(512, 512);
  terrCtx.fillStyle = '#2d2823';
  terrCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 5000; i++) {
    const x = hash2(i, 21) * 512;
    const y = hash2(i, 22) * 512;
    const r = 1 + hash2(i, 23) * 8;
    const tone = hash2(i, 24);
    if (tone > 0.65) terrCtx.fillStyle = 'rgba(89, 74, 60, 0.25)';
    else if (tone > 0.3) terrCtx.fillStyle = 'rgba(42, 39, 36, 0.35)';
    else terrCtx.fillStyle = 'rgba(20, 18, 17, 0.32)';
    terrCtx.beginPath();
    terrCtx.arc(x, y, r, 0, Math.PI * 2);
    terrCtx.fill();
  }
  // Wind-swept strata
  for (let y = 0; y < 512; y += 6) {
    terrCtx.fillStyle = `rgba(110, 92, 74, ${0.03 + hash2(y, 33) * 0.05})`;
    terrCtx.fillRect(0, y, 512, 2);
  }
  const terrainAlbedo = new THREE.CanvasTexture(terrC);
  terrainAlbedo.colorSpace = THREE.SRGBColorSpace;
  terrainAlbedo.wrapS = terrainAlbedo.wrapT = THREE.RepeatWrapping;
  terrainAlbedo.repeat.set(16, 16);
  terrainAlbedo.anisotropy = maxAnisotropy;

  // Terrain Bump (linear)
  const [terrBC, terrBCtx] = createCanvas(512, 512);
  terrBCtx.fillStyle = '#808080';
  terrBCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 4200; i++) {
    const x = hash2(i, 41) * 512;
    const y = hash2(i, 42) * 512;
    const r = 1 + hash2(i, 43) * 7;
    const v = 50 + Math.floor(hash2(i, 44) * 150);
    terrBCtx.fillStyle = `rgba(${v},${v},${v},0.28)`;
    terrBCtx.beginPath();
    terrBCtx.arc(x, y, r, 0, Math.PI * 2);
    terrBCtx.fill();
  }
  const terrainBump = new THREE.CanvasTexture(terrBC);
  terrainBump.wrapS = terrainBump.wrapT = THREE.RepeatWrapping;
  terrainBump.repeat.set(16, 16);

  // 3. Banded Gas Giant / Planetary Atmosphere
  const [planC, planCtx] = createCanvas(512, 256);
  const grad = planCtx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, '#18181a');
  grad.addColorStop(0.18, '#38332e');
  grad.addColorStop(0.32, '#5c4e3e');
  grad.addColorStop(0.45, '#2b2927');
  grad.addColorStop(0.58, '#7a654f');
  grad.addColorStop(0.72, '#3d3832');
  grad.addColorStop(0.86, '#232120');
  grad.addColorStop(1.0, '#111113');
  planCtx.fillStyle = grad;
  planCtx.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 700; i++) {
    const x = hash2(i, 51) * 512;
    const y = hash2(i, 52) * 256;
    const w = 30 + hash2(i, 53) * 120;
    const alpha = 0.04 + hash2(i, 54) * 0.09;
    planCtx.fillStyle = hash2(i, 55) > 0.5 ? `rgba(212,185,148,${alpha})` : `rgba(18,17,16,${alpha})`;
    planCtx.fillRect(x, y, w, 2 + hash2(i, 56) * 4);
  }
  const planetBand = new THREE.CanvasTexture(planC);
  planetBand.colorSpace = THREE.SRGBColorSpace;
  planetBand.wrapS = THREE.RepeatWrapping;
  planetBand.anisotropy = maxAnisotropy;

  // 4. Dusty Planetary Ring Texture (radial)
  const [ringC, ringCtx] = createCanvas(512, 32);
  for (let x = 0; x < 512; x++) {
    const t = x / 512;
    const density =
      Math.sin(t * Math.PI) *
      (0.55 + 0.35 * Math.sin(t * 48) + 0.15 * Math.cos(t * 130));
    const gap = (t > 0.42 && t < 0.47) || (t > 0.72 && t < 0.75) ? 0.12 : 1.0;
    const a = THREE.MathUtils.clamp(density * gap * 0.78, 0, 0.85);
    const r = 135 + Math.floor(Math.sin(t * 25) * 28);
    const g = 118 + Math.floor(Math.sin(t * 25) * 22);
    const b = 96 + Math.floor(Math.sin(t * 25) * 15);
    ringCtx.fillStyle = `rgba(${r},${g},${b},${a})`;
    ringCtx.fillRect(x, 0, 1, 32);
  }
  const ringTexture = new THREE.CanvasTexture(ringC);
  ringTexture.colorSpace = THREE.SRGBColorSpace;

  // 5. Black Hole Accretion Disk Texture
  const [accC, accCtx] = createCanvas(512, 512);
  accCtx.clearRect(0, 0, 512, 512);
  const cx = 256;
  const cy = 256;
  for (let r = 82; r < 248; r += 1.5) {
    const t = (r - 82) / (248 - 82);
    const heat = Math.pow(1 - t, 1.8);
    const alpha = Math.sin(t * Math.PI) * (0.35 + 0.55 * heat);
    const red = Math.floor(170 + 75 * heat);
    const green = Math.floor(115 + 95 * heat);
    const blue = Math.floor(70 + 75 * heat * heat);
    accCtx.strokeStyle = `rgba(${red},${green},${blue},${alpha * 0.65})`;
    accCtx.lineWidth = 2.2;
    accCtx.beginPath();
    accCtx.arc(cx, cy, r, 0, Math.PI * 2);
    accCtx.stroke();
  }
  const accretionTexture = new THREE.CanvasTexture(accC);
  accretionTexture.colorSpace = THREE.SRGBColorSpace;

  // 6. Ancient Alien Monolith Carved Glyphs
  const [monoC, monoCtx] = createCanvas(256, 512);
  monoCtx.fillStyle = '#18191c';
  monoCtx.fillRect(0, 0, 256, 512);
  monoCtx.strokeStyle = '#c89b62';
  monoCtx.lineWidth = 2;
  for (let row = 40; row < 470; row += 48) {
    monoCtx.beginPath();
    monoCtx.moveTo(64, row);
    monoCtx.lineTo(192, row);
    monoCtx.stroke();
    const mid = 90 + Math.floor(hash2(row, 8) * 76);
    monoCtx.beginPath();
    monoCtx.arc(mid, row + 18, 10, 0, Math.PI * 2);
    monoCtx.stroke();
    monoCtx.beginPath();
    monoCtx.moveTo(mid, row);
    monoCtx.lineTo(mid, row + 36);
    monoCtx.stroke();
  }
  const monolithGlyphs = new THREE.CanvasTexture(monoC);
  monolithGlyphs.colorSpace = THREE.SRGBColorSpace;
  monolithGlyphs.anisotropy = maxAnisotropy;

  // 7. Soft Dust / Particle Sprite
  const [dustC, dustCtx] = createCanvas(64, 64);
  const dGrad = dustCtx.createRadialGradient(32, 32, 2, 32, 32, 30);
  dGrad.addColorStop(0, 'rgba(229, 212, 179, 0.9)');
  dGrad.addColorStop(0.4, 'rgba(180, 158, 130, 0.35)');
  dGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  dustCtx.fillStyle = dGrad;
  dustCtx.fillRect(0, 0, 64, 64);
  const dustSprite = new THREE.CanvasTexture(dustC);
  dustSprite.colorSpace = THREE.SRGBColorSpace;

  // 8. Soft Radial Contact Shadow
  const [shadC, shadCtx] = createCanvas(128, 128);
  const sGrad = shadCtx.createRadialGradient(64, 64, 8, 64, 64, 62);
  sGrad.addColorStop(0, 'rgba(0, 0, 0, 0.75)');
  sGrad.addColorStop(0.55, 'rgba(0, 0, 0, 0.32)');
  sGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  shadCtx.fillStyle = sGrad;
  shadCtx.fillRect(0, 0, 128, 128);
  const contactShadow = new THREE.CanvasTexture(shadC);

  return {
    hullAlbedo,
    hullRoughness,
    terrainAlbedo,
    terrainBump,
    planetBand,
    ringTexture,
    accretionTexture,
    monolithGlyphs,
    dustSprite,
    contactShadow,
    dispose: () => {
      hullAlbedo.dispose();
      hullRoughness.dispose();
      terrainAlbedo.dispose();
      terrainBump.dispose();
      planetBand.dispose();
      ringTexture.dispose();
      accretionTexture.dispose();
      monolithGlyphs.dispose();
      dustSprite.dispose();
      contactShadow.dispose();
    },
  };
}
