import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Minimal Pure-JS PNG Encoder (for procedural PBR texture PNG files)
// ---------------------------------------------------------------------------
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const tBuf = Buffer.from(type, 'ascii');
  const crcInput = Buffer.concat([tBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([len, tBuf, data, crcBuf]);
}

function encodePngRGBA(width: number, height: number, rgba: Uint8Array): Buffer {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0; // filter None
    raw.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), rowStart + 1);
  }
  const compressed = zlib.deflateSync(raw, { level: 6 });
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function hash2(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function fbm(x: number, y: number, octaves = 4): number {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    const ix = Math.floor(x * freq);
    const iy = Math.floor(y * freq);
    const fx = x * freq - ix;
    const fy = y * freq - iy;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = hash2(ix, iy);
    const b = hash2(ix + 1, iy);
    const c = hash2(ix, iy + 1);
    const d = hash2(ix + 1, iy + 1);
    const n = a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
    val += n * amp;
    amp *= 0.5;
    freq *= 2.02;
  }
  return val;
}

// ---------------------------------------------------------------------------
// Spec-Compliant GLB 2.0 Binary Builder (Meshes, PBR Materials, Hierarchy, Animations)
// ---------------------------------------------------------------------------
interface GlbMaterialSpec {
  name: string;
  baseColor: [number, number, number, number];
  metallic: number;
  roughness: number;
  emissive?: [number, number, number];
  alphaMode?: 'OPAQUE' | 'BLEND';
  doubleSided?: boolean;
  baseColorPng?: Buffer;
  normalPng?: Buffer;
}

interface GlbPartSpec {
  name: string;
  geometry: THREE.BufferGeometry;
  materialIndex: number;
  translation?: [number, number, number];
  rotation?: [number, number, number, number]; // quaternion xyzw
  scale?: [number, number, number];
  parentIndex?: number;
}

interface GlbAnimTrack {
  nodeIndex: number;
  path: 'translation' | 'rotation' | 'scale';
  times: number[];
  values: number[];
}

interface GlbAnimSpec {
  name: string;
  tracks: GlbAnimTrack[];
}

function buildGlbBuffer(
  materials: GlbMaterialSpec[],
  parts: GlbPartSpec[],
  animations: GlbAnimSpec[]
): Buffer {
  const binChunks: Buffer[] = [];
  let binByteOffset = 0;

  const bufferViews: Record<string, unknown>[] = [];
  const accessors: Record<string, unknown>[] = [];
  const images: Record<string, unknown>[] = [];
  const textures: Record<string, unknown>[] = [];
  const samplers = [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }];

  const appendBin = (raw: Buffer, target?: number): { bufferView: number; byteLength: number } => {
    const pad = (4 - (raw.length % 4)) % 4;
    const aligned = pad > 0 ? Buffer.concat([raw, Buffer.alloc(pad)]) : raw;
    const viewIdx = bufferViews.length;
    const bv: Record<string, unknown> = {
      buffer: 0,
      byteOffset: binByteOffset,
      byteLength: raw.length,
    };
    if (target) bv.target = target;
    bufferViews.push(bv);
    binChunks.push(aligned);
    binByteOffset += aligned.length;
    return { bufferView: viewIdx, byteLength: raw.length };
  };

  const addFloatAccessor = (
    arr: Float32Array,
    type: 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4',
    target?: number,
    includeMinMax = false
  ): number => {
    const raw = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
    const { bufferView } = appendBin(raw, target);
    const compCount = type === 'SCALAR' ? 1 : type === 'VEC2' ? 2 : type === 'VEC3' ? 3 : 4;
    const count = arr.length / compCount;
    const acc: Record<string, unknown> = {
      bufferView,
      componentType: 5126, // FLOAT
      count,
      type,
    };
    if (includeMinMax && count > 0) {
      const min = new Array(compCount).fill(Infinity);
      const max = new Array(compCount).fill(-Infinity);
      for (let i = 0; i < count; i++) {
        for (let c = 0; c < compCount; c++) {
          const v = arr[i * compCount + c];
          if (v < min[c]) min[c] = v;
          if (v > max[c]) max[c] = v;
        }
      }
      acc.min = min;
      acc.max = max;
    }
    const idx = accessors.length;
    accessors.push(acc);
    return idx;
  };

  const addIndexAccessor = (indexAttr: THREE.BufferAttribute): number => {
    const arr = indexAttr.array;
    const u32 = arr instanceof Uint32Array ? arr : new Uint32Array(arr);
    const raw = Buffer.from(u32.buffer, u32.byteOffset, u32.byteLength);
    const { bufferView } = appendBin(raw, 34963); // ELEMENT_ARRAY_BUFFER
    const idx = accessors.length;
    accessors.push({
      bufferView,
      componentType: 5125, // UNSIGNED_INT
      count: u32.length,
      type: 'SCALAR',
    });
    return idx;
  };

  // Materials & Embedded PNG Textures
  const gltfMaterials = materials.map((m) => {
    const pbr: Record<string, unknown> = {
      baseColorFactor: m.baseColor,
      metallicFactor: m.metallic,
      roughnessFactor: m.roughness,
    };
    if (m.baseColorPng) {
      const { bufferView } = appendBin(m.baseColorPng);
      const imgIdx = images.length;
      images.push({ bufferView, mimeType: 'image/png' });
      const texIdx = textures.length;
      textures.push({ sampler: 0, source: imgIdx });
      pbr.baseColorTexture = { index: texIdx };
    }
    const matObj: Record<string, unknown> = {
      name: m.name,
      pbrMetallicRoughness: pbr,
    };
    if (m.normalPng) {
      const { bufferView } = appendBin(m.normalPng);
      const imgIdx = images.length;
      images.push({ bufferView, mimeType: 'image/png' });
      const texIdx = textures.length;
      textures.push({ sampler: 0, source: imgIdx });
      matObj.normalTexture = { index: texIdx };
    }
    if (m.emissive) matObj.emissiveFactor = m.emissive;
    if (m.alphaMode) matObj.alphaMode = m.alphaMode;
    if (m.doubleSided) matObj.doubleSided = true;
    return matObj;
  });

  // Meshes & Nodes
  const meshes: Record<string, unknown>[] = [];
  const nodes: Record<string, unknown>[] = parts.map(() => ({}));
  const rootChildren: number[] = [];

  parts.forEach((p, idx) => {
    const geo = p.geometry.index ? p.geometry : p.geometry;
    if (!geo.attributes.normal) geo.computeVertexNormals();
    const posArr = new Float32Array(geo.attributes.position.array);
    const normArr = new Float32Array(geo.attributes.normal.array);
    const uvArr = geo.attributes.uv
      ? new Float32Array(geo.attributes.uv.array)
      : new Float32Array((posArr.length / 3) * 2);

    const posAcc = addFloatAccessor(posArr, 'VEC3', 34962, true);
    const normAcc = addFloatAccessor(normArr, 'VEC3', 34962, false);
    const uvAcc = addFloatAccessor(uvArr, 'VEC2', 34962, false);

    const prim: Record<string, unknown> = {
      attributes: { POSITION: posAcc, NORMAL: normAcc, TEXCOORD_0: uvAcc },
      material: p.materialIndex,
    };
    if (geo.index) {
      prim.indices = addIndexAccessor(geo.index);
    }

    const meshIdx = meshes.length;
    meshes.push({ name: p.name, primitives: [prim] });

    const node: Record<string, unknown> = { name: p.name, mesh: meshIdx };
    if (p.translation) node.translation = p.translation;
    if (p.rotation) node.rotation = p.rotation;
    if (p.scale) node.scale = p.scale;
    nodes[idx] = node;

    if (p.parentIndex !== undefined && p.parentIndex >= 0) {
      const parent = nodes[p.parentIndex];
      const ch = (parent.children as number[]) || [];
      ch.push(idx);
      parent.children = ch;
    } else {
      rootChildren.push(idx);
    }
  });

  // Animations
  const gltfAnims = animations.map((anim) => {
    const animSamplers: Record<string, unknown>[] = [];
    const channels: Record<string, unknown>[] = [];

    for (const tr of anim.tracks) {
      const timeAcc = addFloatAccessor(new Float32Array(tr.times), 'SCALAR', undefined, true);
      const valType = tr.path === 'rotation' ? 'VEC4' : 'VEC3';
      const valAcc = addFloatAccessor(new Float32Array(tr.values), valType);
      const samplerIdx = animSamplers.length;
      animSamplers.push({ input: timeAcc, interpolation: 'LINEAR', output: valAcc });
      channels.push({
        sampler: samplerIdx,
        target: { node: tr.nodeIndex, path: tr.path },
      });
    }
    return { name: anim.name, samplers: animSamplers, channels };
  });

  const gltfJson: Record<string, unknown> = {
    asset: { version: '2.0', generator: 'DarkOrbit Asset Pipeline 2.0' },
    scene: 0,
    scenes: [{ name: 'Scene', nodes: rootChildren }],
    nodes,
    meshes,
    materials: gltfMaterials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: binByteOffset }],
  };
  if (images.length > 0) gltfJson.images = images;
  if (textures.length > 0) gltfJson.textures = textures;
  if (textures.length > 0) gltfJson.samplers = samplers;
  if (gltfAnims.length > 0) gltfJson.animations = gltfAnims;

  const jsonRaw = Buffer.from(JSON.stringify(gltfJson), 'utf8');
  const jsonPad = (4 - (jsonRaw.length % 4)) % 4;
  const jsonAligned = jsonPad > 0 ? Buffer.concat([jsonRaw, Buffer.alloc(jsonPad, 0x20)]) : jsonRaw;
  const binBuffer = Buffer.concat(binChunks);

  const totalLength = 12 + 8 + jsonAligned.length + 8 + binBuffer.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // 'glTF'
  header.writeUInt32LE(2, 4);          // version 2
  header.writeUInt32LE(totalLength, 8);

  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonAligned.length, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4); // 'JSON'

  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(binBuffer.length, 0);
  binHeader.writeUInt32LE(0x004e4942, 4); // 'BIN\0'

  return Buffer.concat([header, jsonHeader, jsonAligned, binHeader, binBuffer]);
}

function qEuler(rx: number, ry: number, rz: number): [number, number, number, number] {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'XYZ'));
  return [q.x, q.y, q.z, q.w];
}

// ---------------------------------------------------------------------------
// Generate High-Resolution PBR Texture PNGs
// ---------------------------------------------------------------------------
function generateHullPngs(): { albedo: Buffer; normal: Buffer } {
  const w = 512;
  const h = 512;
  const albedo = new Uint8Array(w * h * 4);
  const normal = new Uint8Array(w * h * 4);
  const heights = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const seamX = x % 128 < 2 ? -0.35 : 0;
      const seamY = y % 128 < 2 ? -0.35 : 0;
      const streak = fbm(x * 0.08, y * 0.35, 3) * 0.14;
      const hVal = 0.5 + seamX + seamY + streak;
      heights[idx] = hVal;

      const base = 36 + Math.floor(hVal * 36);
      const isTrim = y > 246 && y < 264;
      const r = isTrim ? 132 : base;
      const g = isTrim ? 108 : base + 2;
      const b = isTrim ? 80 : base + 6;
      albedo[idx * 4] = Math.max(0, Math.min(255, r));
      albedo[idx * 4 + 1] = Math.max(0, Math.min(255, g));
      albedo[idx * 4 + 2] = Math.max(0, Math.min(255, b));
      albedo[idx * 4 + 3] = 255;
    }
  }

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const hL = heights[y * w + ((x - 1 + w) % w)];
      const hR = heights[y * w + ((x + 1) % w)];
      const hD = heights[((y - 1 + h) % h) * w + x];
      const hU = heights[((y + 1) % h) * w + x];
      const dx = (hL - hR) * 2.5;
      const dy = (hD - hU) * 2.5;
      const dz = 1.0;
      const len = Math.hypot(dx, dy, dz);
      normal[idx * 4] = Math.floor(((dx / len) * 0.5 + 0.5) * 255);
      normal[idx * 4 + 1] = Math.floor(((dy / len) * 0.5 + 0.5) * 255);
      normal[idx * 4 + 2] = Math.floor(((dz / len) * 0.5 + 0.5) * 255);
      normal[idx * 4 + 3] = 255;
    }
  }

  return {
    albedo: encodePngRGBA(w, h, albedo),
    normal: encodePngRGBA(w, h, normal),
  };
}

function generatePlanetTexturePng(
  width: number,
  height: number,
  palette: 'vespera' | 'kaelen' | 'aurelia'
): { albedo: Buffer; normal: Buffer } {
  const albedo = new Uint8Array(width * height * 4);
  const normal = new Uint8Array(width * height * 4);
  const heights = new Float32Array(width * height);

  for (let y = 0; y < height; y++) {
    const v = y / height;
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const idx = y * width + x;
      // Seamless horizontal wrap using cylindrical projection
      const ang = u * Math.PI * 2;
      const nx = Math.cos(ang) * 2.4 + 4.0;
      const nz = Math.sin(ang) * 2.4 + 4.0;
      const n1 = fbm(nx + v * 1.4, nz + v * 3.8, 5);
      const n2 = fbm(nx * 3.1, nz * 3.1 + v * 9.0, 4);
      heights[idx] = n1 * 0.7 + n2 * 0.3;

      let r = 50, g = 45, b = 40;
      if (palette === 'kaelen') {
        const band = Math.sin(v * Math.PI * 14 + n1 * 4.5) * 0.5 + 0.5;
        r = Math.floor(38 + band * 88 + n2 * 24);
        g = Math.floor(33 + band * 72 + n2 * 18);
        b = Math.floor(29 + band * 54 + n2 * 12);
      } else if (palette === 'aurelia') {
        r = Math.floor(42 + n1 * 74 + n2 * 18);
        g = Math.floor(36 + n1 * 56 + n2 * 15);
        b = Math.floor(31 + n1 * 42 + n2 * 10);
      } else {
        r = Math.floor(54 + n1 * 64 + n2 * 22);
        g = Math.floor(48 + n1 * 56 + n2 * 18);
        b = Math.floor(42 + n1 * 46 + n2 * 14);
      }
      albedo[idx * 4] = Math.min(255, r);
      albedo[idx * 4 + 1] = Math.min(255, g);
      albedo[idx * 4 + 2] = Math.min(255, b);
      albedo[idx * 4 + 3] = 255;
    }
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const hL = heights[y * width + ((x - 1 + width) % width)];
      const hR = heights[y * width + ((x + 1) % width)];
      const hD = heights[Math.max(0, y - 1) * width + x];
      const hU = heights[Math.min(height - 1, y + 1) * width + x];
      const dx = (hL - hR) * 3.0;
      const dy = (hD - hU) * 3.0;
      const dz = 1.0;
      const len = Math.hypot(dx, dy, dz);
      normal[idx * 4] = Math.floor(((dx / len) * 0.5 + 0.5) * 255);
      normal[idx * 4 + 1] = Math.floor(((dy / len) * 0.5 + 0.5) * 255);
      normal[idx * 4 + 2] = Math.floor(((dz / len) * 0.5 + 0.5) * 255);
      normal[idx * 4 + 3] = 255;
    }
  }

  return {
    albedo: encodePngRGBA(width, height, albedo),
    normal: encodePngRGBA(width, height, normal),
  };
}

function generateChitinPng(): { albedo: Buffer; normal: Buffer } {
  const w = 256;
  const h = 256;
  const albedo = new Uint8Array(w * h * 4);
  const normal = new Uint8Array(w * h * 4);
  const heights = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const ridge = Math.sin(y * 0.25 + fbm(x * 0.05, y * 0.05, 3) * 5) * 0.5 + 0.5;
      const grain = fbm(x * 0.12, y * 0.12, 4);
      heights[idx] = ridge * 0.6 + grain * 0.4;
      albedo[idx * 4] = Math.floor(28 + heights[idx] * 48);
      albedo[idx * 4 + 1] = Math.floor(25 + heights[idx] * 42);
      albedo[idx * 4 + 2] = Math.floor(23 + heights[idx] * 34);
      albedo[idx * 4 + 3] = 255;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const hL = heights[y * w + ((x - 1 + w) % w)];
      const hR = heights[y * w + ((x + 1) % w)];
      const hD = heights[((y - 1 + h) % h) * w + x];
      const hU = heights[((y + 1) % h) * w + x];
      const dx = (hL - hR) * 3.5;
      const dy = (hD - hU) * 3.5;
      const len = Math.hypot(dx, dy, 1.0);
      normal[idx * 4] = Math.floor(((dx / len) * 0.5 + 0.5) * 255);
      normal[idx * 4 + 1] = Math.floor(((dy / len) * 0.5 + 0.5) * 255);
      normal[idx * 4 + 2] = Math.floor(((1.0 / len) * 0.5 + 0.5) * 255);
      normal[idx * 4 + 3] = 255;
    }
  }
  return { albedo: encodePngRGBA(w, h, albedo), normal: encodePngRGBA(w, h, normal) };
}

function generateShockwavePng(): Buffer {
  const s = 256;
  const rgba = new Uint8Array(s * s * 4);
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const dx = (x / s - 0.5) * 2;
      const dy = (y / s - 0.5) * 2;
      const r = Math.hypot(dx, dy);
      const ring = Math.exp(-Math.pow((r - 0.65) * 6.5, 2));
      const idx = (y * s + x) * 4;
      rgba[idx] = 229;
      rgba[idx + 1] = 192;
      rgba[idx + 2] = 136;
      rgba[idx + 3] = Math.floor(Math.min(1, ring) * 220);
    }
  }
  return encodePngRGBA(s, s, rgba);
}

// ---------------------------------------------------------------------------
// 3D Model Sculptors -> Real GLB Files
// ---------------------------------------------------------------------------
function ensureDir(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
}

function buildVanguardGlb(hullPngs: { albedo: Buffer; normal: Buffer }): Buffer {
  const materials: GlbMaterialSpec[] = [
    {
      name: 'DarkGraphiteHull',
      baseColor: [0.85, 0.85, 0.88, 1],
      metallic: 0.65,
      roughness: 0.52,
      baseColorPng: hullPngs.albedo,
      normalPng: hullPngs.normal,
    },
    {
      name: 'BrushedTitanium',
      baseColor: [0.34, 0.37, 0.42, 1],
      metallic: 0.9,
      roughness: 0.28,
      normalPng: hullPngs.normal,
    },
    {
      name: 'NaturalSilverTrim',
      baseColor: [0.76, 0.78, 0.82, 1],
      metallic: 0.95,
      roughness: 0.18,
    },
    {
      name: 'DustyBronzeAlloy',
      baseColor: [0.55, 0.45, 0.34, 1],
      metallic: 0.78,
      roughness: 0.36,
    },
    {
      name: 'CanopyOpticalGlass',
      baseColor: [0.55, 0.62, 0.68, 0.34],
      metallic: 0.1,
      roughness: 0.08,
      alphaMode: 'BLEND',
      doubleSided: true,
    },
    {
      name: 'AmberInstrumentCore',
      baseColor: [0.9, 0.72, 0.48, 1],
      metallic: 0.1,
      roughness: 0.3,
      emissive: [0.85, 0.62, 0.34],
    },
  ];

  // 0: Root Fuselage
  const fuseShape = new THREE.Shape();
  fuseShape.moveTo(0, 5.4);
  fuseShape.lineTo(1.22, 2.3);
  fuseShape.lineTo(1.62, -1.7);
  fuseShape.lineTo(1.3, -4.5);
  fuseShape.lineTo(-1.3, -4.5);
  fuseShape.lineTo(-1.62, -1.7);
  fuseShape.lineTo(-1.22, 2.3);
  fuseShape.closePath();
  const fuseGeo = new THREE.ExtrudeGeometry(fuseShape, {
    depth: 1.18,
    bevelEnabled: true,
    bevelThickness: 0.28,
    bevelSize: 0.24,
    bevelSegments: 3,
  });
  fuseGeo.rotateX(-Math.PI / 2);
  fuseGeo.translate(0, -0.58, 0);

  // Dorsal spine
  const spineGeo = new THREE.BoxGeometry(0.96, 0.56, 6.4);
  // Nose Sensor Lathe
  const nosePts = [
    new THREE.Vector2(0.01, 2.1),
    new THREE.Vector2(0.32, 1.3),
    new THREE.Vector2(0.62, 0.45),
    new THREE.Vector2(0.78, 0),
  ];
  const noseGeo = new THREE.LatheGeometry(nosePts, 24);
  noseGeo.rotateX(-Math.PI / 2);

  // Swept Wings
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 1.45);
  wingShape.lineTo(5.1, -1.15);
  wingShape.lineTo(5.1, -2.65);
  wingShape.lineTo(1.25, -1.95);
  wingShape.lineTo(0, -1.85);
  wingShape.closePath();
  const wingGeoR = new THREE.ExtrudeGeometry(wingShape, {
    depth: 0.22,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.06,
    bevelSegments: 2,
  });
  wingGeoR.rotateX(-Math.PI / 2);

  const wingGeoL = wingGeoR.clone();
  wingGeoL.scale(-1, 1, 1);

  // Intake Cowlings & Engine Nozzles
  const intakeGeo = new THREE.CylinderGeometry(0.44, 0.5, 2.3, 18);
  intakeGeo.rotateX(Math.PI / 2);

  const nozzlePts = [
    new THREE.Vector2(0.56, 0),
    new THREE.Vector2(0.68, 0.35),
    new THREE.Vector2(0.52, 0.95),
    new THREE.Vector2(0.74, 1.4),
  ];
  const nozzleGeo = new THREE.LatheGeometry(nozzlePts, 24);
  nozzleGeo.rotateX(Math.PI / 2);

  // Spinning Turbine Rings inside Nozzles (animated!)
  const rotorGeo = new THREE.TorusGeometry(0.44, 0.07, 8, 16);

  // Canopy Dome + Ribs + Cockpit Dash
  const canopyGeo = new THREE.SphereGeometry(0.78, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.52);
  canopyGeo.scale(0.9, 0.84, 2.1);
  const ribGeo = new THREE.TorusGeometry(0.7, 0.045, 8, 22, Math.PI);
  const dashGeo = new THREE.BoxGeometry(0.76, 0.12, 0.14);

  const parts: GlbPartSpec[] = [
    { name: 'Fuselage', geometry: fuseGeo, materialIndex: 0, translation: [0, 1.35, 0] }, // 0
    { name: 'DorsalSpine', geometry: spineGeo, materialIndex: 1, translation: [0, 0.72, -1.1], parentIndex: 0 }, // 1
    { name: 'NoseCone', geometry: noseGeo, materialIndex: 1, translation: [0, 0.02, -4.95], parentIndex: 0 }, // 2
    { name: 'WingRight', geometry: wingGeoR, materialIndex: 0, translation: [1.28, -0.04, 0.65], parentIndex: 0 }, // 3
    { name: 'WingLeft', geometry: wingGeoL, materialIndex: 0, translation: [-1.28, -0.04, 0.65], parentIndex: 0 }, // 4
    { name: 'IntakeLeft', geometry: intakeGeo, materialIndex: 2, translation: [-2.2, 0.08, 0.2], parentIndex: 0 }, // 5
    { name: 'IntakeRight', geometry: intakeGeo, materialIndex: 2, translation: [2.2, 0.08, 0.2], parentIndex: 0 }, // 6
    { name: 'EngineNozzleLeft', geometry: nozzleGeo, materialIndex: 2, translation: [-0.9, 0.06, 4.15], parentIndex: 0 }, // 7
    { name: 'EngineNozzleRight', geometry: nozzleGeo, materialIndex: 2, translation: [0.9, 0.06, 4.15], parentIndex: 0 }, // 8
    { name: 'TurbineRotorLeft', geometry: rotorGeo, materialIndex: 5, translation: [0, 0, 1.15], parentIndex: 7 }, // 9
    { name: 'TurbineRotorRight', geometry: rotorGeo, materialIndex: 5, translation: [0, 0, 1.15], parentIndex: 8 }, // 10
    { name: 'CanopyGlass', geometry: canopyGeo, materialIndex: 4, translation: [0, 0.78, -2.05], parentIndex: 0 }, // 11
    { name: 'CanopyRib', geometry: ribGeo, materialIndex: 3, translation: [0, 0.8, -2.35], parentIndex: 0 }, // 12
    { name: 'CockpitConsole', geometry: dashGeo, materialIndex: 5, translation: [0, 0.86, -2.65], parentIndex: 0 }, // 13
  ];

  const spinTimes = [0, 0.5, 1.0];
  const spinVals = [
    ...qEuler(0, 0, 0),
    ...qEuler(0, 0, Math.PI),
    ...qEuler(0, 0, Math.PI * 2),
  ];

  const animations: GlbAnimSpec[] = [
    {
      name: 'Idle',
      tracks: [
        { nodeIndex: 9, path: 'rotation', times: spinTimes, values: spinVals },
        { nodeIndex: 10, path: 'rotation', times: spinTimes, values: spinVals },
      ],
    },
  ];

  return buildGlbBuffer(materials, parts, animations);
}

function buildAlienGlb(
  kind: 'skitterer' | 'manta_wraith' | 'obsidian_sentinel' | 'goliath_stalker' | 'vesperid_interceptor' | 'abyssal_leviathan',
  chitin: { albedo: Buffer; normal: Buffer }
): Buffer {
  const materials: GlbMaterialSpec[] = [
    {
      name: 'ChitinArmor',
      baseColor: [0.85, 0.82, 0.78, 1],
      metallic: 0.35,
      roughness: 0.48,
      baseColorPng: chitin.albedo,
      normalPng: chitin.normal,
    },
    {
      name: 'BronzeCarapace',
      baseColor: [0.46, 0.38, 0.3, 1],
      metallic: 0.75,
      roughness: 0.34,
      normalPng: chitin.normal,
    },
    {
      name: 'OliveMembrane',
      baseColor: [0.27, 0.29, 0.22, 1],
      metallic: 0.12,
      roughness: 0.68,
      doubleSided: true,
    },
    {
      name: 'AmberSensoryCore',
      baseColor: [0.9, 0.68, 0.42, 1],
      metallic: 0.1,
      roughness: 0.25,
      emissive: [0.88, 0.58, 0.25],
    },
  ];

  const parts: GlbPartSpec[] = [];
  const idleTracks: GlbAnimTrack[] = [];
  const attackTracks: GlbAnimTrack[] = [];

  if (kind === 'skitterer') {
    const bodyGeo = new THREE.DodecahedronGeometry(0.55, 2);
    bodyGeo.scale(1.15, 0.68, 1.45);
    const headGeo = new THREE.ConeGeometry(0.32, 0.6, 8);
    headGeo.rotateX(-Math.PI / 2);
    const eyeGeo = new THREE.SphereGeometry(0.13, 12, 10);
    const legGeo = new THREE.CylinderGeometry(0.055, 0.025, 0.9, 8);

    parts.push({ name: 'Thorax', geometry: bodyGeo, materialIndex: 0, translation: [0, 0.58, 0] }); // 0
    parts.push({ name: 'MandibleHead', geometry: headGeo, materialIndex: 1, translation: [0, 0.02, -0.78], parentIndex: 0 }); // 1
    parts.push({ name: 'SensoryCluster', geometry: eyeGeo, materialIndex: 3, translation: [0, 0.14, -0.72], parentIndex: 0 }); // 2

    for (let i = 0; i < 6; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const row = Math.floor(i / 2) - 1;
      const nIdx = parts.length;
      parts.push({
        name: `Leg_${i}`,
        geometry: legGeo,
        materialIndex: 0,
        translation: [side * 0.58, -0.2, row * 0.42],
        rotation: qEuler(0, 0, side * 0.65),
        parentIndex: 0,
      });
      idleTracks.push({
        nodeIndex: nIdx,
        path: 'rotation',
        times: [0, 0.3, 0.6],
        values: [
          ...qEuler(-0.3, 0, side * 0.65),
          ...qEuler(0.3, 0, side * 0.65),
          ...qEuler(-0.3, 0, side * 0.65),
        ],
      });
    }
    idleTracks.push({
      nodeIndex: 0,
      path: 'translation',
      times: [0, 0.3, 0.6],
      values: [0, 0.55, 0, 0, 0.66, 0, 0, 0.55, 0],
    });
    attackTracks.push({
      nodeIndex: 1,
      path: 'translation',
      times: [0, 0.18, 0.4],
      values: [0, 0.02, -0.78, 0, 0.08, -1.18, 0, 0.02, -0.78],
    });
  } else if (kind === 'manta_wraith') {
    const coreGeo = new THREE.CapsuleGeometry(0.68, 2.2, 8, 16);
    coreGeo.rotateX(Math.PI / 2);
    const wingGeo = new THREE.ConeGeometry(2.6, 3.8, 6);
    wingGeo.scale(1.65, 0.1, 0.78);
    const tailGeo = new THREE.ConeGeometry(0.32, 3.0, 8);
    tailGeo.rotateX(Math.PI / 2);
    const coreEyeGeo = new THREE.SphereGeometry(0.34, 14, 12);

    parts.push({ name: 'WraithSpine', geometry: coreGeo, materialIndex: 0 }); // 0
    parts.push({ name: 'WingLeft', geometry: wingGeo, materialIndex: 2, translation: [-1.85, 0.08, 0.2], parentIndex: 0 }); // 1
    parts.push({ name: 'WingRight', geometry: wingGeo, materialIndex: 2, translation: [1.85, 0.08, 0.2], parentIndex: 0 }); // 2
    parts.push({ name: 'TailStinger', geometry: tailGeo, materialIndex: 1, translation: [0, 0, 2.45], parentIndex: 0 }); // 3
    parts.push({ name: 'HeadNode', geometry: coreEyeGeo, materialIndex: 3, translation: [0, 0.22, -1.4], parentIndex: 0 }); // 4

    idleTracks.push(
      {
        nodeIndex: 1,
        path: 'rotation',
        times: [0, 0.6, 1.2],
        values: [...qEuler(0, 0, -0.25), ...qEuler(0, 0, 0.42), ...qEuler(0, 0, -0.25)],
      },
      {
        nodeIndex: 2,
        path: 'rotation',
        times: [0, 0.6, 1.2],
        values: [...qEuler(0, 0, 0.25), ...qEuler(0, 0, -0.42), ...qEuler(0, 0, 0.25)],
      }
    );
    attackTracks.push({
      nodeIndex: 0,
      path: 'rotation',
      times: [0, 0.25, 0.5],
      values: [...qEuler(0, 0, 0), ...qEuler(0.35, 0, 0), ...qEuler(0, 0, 0)],
    });
  } else if (kind === 'obsidian_sentinel') {
    const legGeo = new THREE.CylinderGeometry(0.3, 0.22, 1.38, 12);
    const torsoGeo = new THREE.CylinderGeometry(0.58, 0.36, 1.25, 10);
    const headGeo = new THREE.OctahedronGeometry(0.42, 1);
    headGeo.scale(0.85, 1.48, 1.1);
    const visorGeo = new THREE.BoxGeometry(0.36, 0.1, 0.24);
    const lanceGeo = new THREE.CylinderGeometry(0.06, 0.11, 2.3, 10);
    lanceGeo.rotateX(Math.PI / 2);

    parts.push({ name: 'LowerFrame', geometry: legGeo, materialIndex: 0, translation: [0, 0.69, 0] }); // 0
    parts.push({ name: 'ArmorTorso', geometry: torsoGeo, materialIndex: 1, translation: [0, 1.2, 0], parentIndex: 0 }); // 1
    parts.push({ name: 'SentinelHelm', geometry: headGeo, materialIndex: 0, translation: [0, 0.92, 0], parentIndex: 1 }); // 2
    parts.push({ name: 'VisorCore', geometry: visorGeo, materialIndex: 3, translation: [0, 0, -0.28], parentIndex: 2 }); // 3
    parts.push({ name: 'PlasmaLance', geometry: lanceGeo, materialIndex: 1, translation: [0.68, 0.1, -0.68], parentIndex: 1 }); // 4

    idleTracks.push({
      nodeIndex: 1,
      path: 'translation',
      times: [0, 0.8, 1.6],
      values: [0, 1.18, 0, 0, 1.26, 0, 0, 1.18, 0],
    });
    attackTracks.push({
      nodeIndex: 4,
      path: 'translation',
      times: [0, 0.2, 0.45],
      values: [0.68, 0.1, -0.68, 0.68, 0.18, -1.25, 0.68, 0.1, -0.68],
    });
  } else if (kind === 'goliath_stalker') {
    const bodyGeo = new THREE.DodecahedronGeometry(1.5, 2);
    bodyGeo.scale(1.18, 0.95, 1.55);
    const jawGeo = new THREE.ConeGeometry(0.78, 1.4, 8);
    jawGeo.rotateX(-Math.PI / 2);
    const coreGeo = new THREE.SphereGeometry(0.48, 16, 14);
    const limbGeo = new THREE.CylinderGeometry(0.3, 0.18, 1.9, 10);

    parts.push({ name: 'StalkerBody', geometry: bodyGeo, materialIndex: 0, translation: [0, 1.75, 0] }); // 0
    parts.push({ name: 'JawCrest', geometry: jawGeo, materialIndex: 1, translation: [0, 0.05, -2.05], parentIndex: 0 }); // 1
    parts.push({ name: 'ThoraxCore', geometry: coreGeo, materialIndex: 3, translation: [0, 0.18, -1.35], parentIndex: 0 }); // 2

    const offsets: [number, number][] = [[-1.32, -0.92], [1.32, -0.92], [-1.22, 1.02], [1.22, 1.02]];
    offsets.forEach(([lx, lz], i) => {
      const nIdx = parts.length;
      parts.push({
        name: `Limb_${i}`,
        geometry: limbGeo,
        materialIndex: 0,
        translation: [lx, -0.82, lz],
        rotation: qEuler(0, 0, lx < 0 ? 0.22 : -0.22),
        parentIndex: 0,
      });
      idleTracks.push({
        nodeIndex: nIdx,
        path: 'rotation',
        times: [0, 0.45, 0.9],
        values: [
          ...qEuler(i % 2 === 0 ? 0.25 : -0.25, 0, lx < 0 ? 0.22 : -0.22),
          ...qEuler(i % 2 === 0 ? -0.25 : 0.25, 0, lx < 0 ? 0.22 : -0.22),
          ...qEuler(i % 2 === 0 ? 0.25 : -0.25, 0, lx < 0 ? 0.22 : -0.22),
        ],
      });
    });
    attackTracks.push({
      nodeIndex: 0,
      path: 'rotation',
      times: [0, 0.25, 0.5],
      values: [...qEuler(0, 0, 0), ...qEuler(-0.22, 0, 0), ...qEuler(0, 0, 0)],
    });
  } else if (kind === 'vesperid_interceptor') {
    const hullGeo = new THREE.OctahedronGeometry(1.85, 2);
    hullGeo.scale(1.25, 0.52, 2.25);
    const crescentGeo = new THREE.TorusGeometry(3.55, 0.44, 12, 32, Math.PI * 1.28);
    crescentGeo.rotateX(Math.PI / 2);
    crescentGeo.rotateZ(-Math.PI * 0.14);
    const coreGeo = new THREE.SphereGeometry(0.75, 18, 16);

    parts.push({ name: 'InterceptorHull', geometry: hullGeo, materialIndex: 1 }); // 0
    parts.push({ name: 'CrescentBlade', geometry: crescentGeo, materialIndex: 0, translation: [0, 0, 0.6], parentIndex: 0 }); // 1
    parts.push({ name: 'ReactorOrb', geometry: coreGeo, materialIndex: 3, translation: [0, 0.12, -0.52], parentIndex: 0 }); // 2

    idleTracks.push({
      nodeIndex: 1,
      path: 'rotation',
      times: [0, 1.0, 2.0],
      values: [...qEuler(0, -0.1, 0), ...qEuler(0, 0.1, 0), ...qEuler(0, -0.1, 0)],
    });
    attackTracks.push({
      nodeIndex: 0,
      path: 'rotation',
      times: [0, 0.3, 0.6],
      values: [...qEuler(0, 0, 0), ...qEuler(0, 0, 0.55), ...qEuler(0, 0, 0)],
    });
  } else {
    // abyssal_leviathan
    const thoraxGeo = new THREE.DodecahedronGeometry(4.4, 2);
    thoraxGeo.scale(1.25, 0.96, 1.88);
    const crownGeo = new THREE.ConeGeometry(3.3, 5.4, 9);
    crownGeo.rotateX(-Math.PI / 2);
    const coreGeo = new THREE.SphereGeometry(1.65, 20, 18);
    const mandibleGeo = new THREE.ConeGeometry(0.78, 4.6, 8);
    mandibleGeo.rotateX(-Math.PI * 0.45);
    const tailGeo = new THREE.SphereGeometry(2.5, 14, 12);

    parts.push({ name: 'LeviathanThorax', geometry: thoraxGeo, materialIndex: 0, translation: [0, 4.6, 0] }); // 0
    parts.push({ name: 'ArmoredCrown', geometry: crownGeo, materialIndex: 1, translation: [0, 0.5, -6.8], parentIndex: 0 }); // 1
    parts.push({ name: 'ThoracicCore', geometry: coreGeo, materialIndex: 3, translation: [0, -0.2, -3.6], parentIndex: 0 }); // 2
    parts.push({ name: 'MandibleLeft', geometry: mandibleGeo, materialIndex: 0, translation: [-2.2, -0.8, -6.6], rotation: qEuler(0, 0, -0.35), parentIndex: 0 }); // 3
    parts.push({ name: 'MandibleRight', geometry: mandibleGeo, materialIndex: 0, translation: [2.2, -0.8, -6.6], rotation: qEuler(0, 0, 0.35), parentIndex: 0 }); // 4

    for (let s = 0; s < 4; s++) {
      const nIdx = parts.length;
      parts.push({
        name: `TailSegment_${s}`,
        geometry: tailGeo,
        materialIndex: 0,
        translation: [0, -0.4 - s * 0.25, 5.5 + s * 3.4],
        scale: [1 - s * 0.16, 1 - s * 0.16, 1 - s * 0.16],
        parentIndex: 0,
      });
      idleTracks.push({
        nodeIndex: nIdx,
        path: 'translation',
        times: [0, 0.8, 1.6],
        values: [
          -1.2 - s * 0.4, -0.4 - s * 0.25, 5.5 + s * 3.4,
          1.2 + s * 0.4, -0.4 - s * 0.25, 5.5 + s * 3.4,
          -1.2 - s * 0.4, -0.4 - s * 0.25, 5.5 + s * 3.4,
        ],
      });
    }

    idleTracks.push(
      {
        nodeIndex: 0,
        path: 'translation',
        times: [0, 1.0, 2.0],
        values: [0, 4.3, 0, 0, 5.1, 0, 0, 4.3, 0],
      },
      {
        nodeIndex: 3,
        path: 'rotation',
        times: [0, 0.8, 1.6],
        values: [...qEuler(0, 0, -0.25), ...qEuler(0, 0, -0.52), ...qEuler(0, 0, -0.25)],
      },
      {
        nodeIndex: 4,
        path: 'rotation',
        times: [0, 0.8, 1.6],
        values: [...qEuler(0, 0, 0.25), ...qEuler(0, 0, 0.52), ...qEuler(0, 0, 0.25)],
      }
    );
    attackTracks.push({
      nodeIndex: 1,
      path: 'translation',
      times: [0, 0.35, 0.7],
      values: [0, 0.5, -6.8, 0, 1.2, -8.4, 0, 0.5, -6.8],
    });
  }

  return buildGlbBuffer(materials, parts, [
    { name: 'Idle', tracks: idleTracks },
    { name: 'Attack', tracks: attackTracks },
  ]);
}

function buildStationGlb(hullPngs: { albedo: Buffer; normal: Buffer }): Buffer {
  const materials: GlbMaterialSpec[] = [
    {
      name: 'StationHull',
      baseColor: [0.65, 0.67, 0.7, 1],
      metallic: 0.78,
      roughness: 0.42,
      baseColorPng: hullPngs.albedo,
      normalPng: hullPngs.normal,
    },
    {
      name: 'StationBeacon',
      baseColor: [0.9, 0.72, 0.46, 1],
      metallic: 0.1,
      roughness: 0.2,
      emissive: [0.85, 0.62, 0.32],
    },
  ];

  const spineGeo = new THREE.CylinderGeometry(3.2, 3.6, 58, 18);
  spineGeo.rotateZ(Math.PI / 2);
  const ringGeo = new THREE.TorusGeometry(22.5, 2.5, 16, 48);
  ringGeo.rotateY(Math.PI / 2);
  const trussGeo = new THREE.BoxGeometry(4.2, 26, 1.2);
  const beaconGeo = new THREE.SphereGeometry(2.3, 16, 14);

  const parts: GlbPartSpec[] = [
    { name: 'CentralSpine', geometry: spineGeo, materialIndex: 0 }, // 0
    { name: 'HabitationRing', geometry: ringGeo, materialIndex: 0, parentIndex: 0 }, // 1
    { name: 'SolarTrussA', geometry: trussGeo, materialIndex: 0, translation: [-18, 12, 0], rotation: qEuler(0, 0, -0.14), parentIndex: 0 }, // 2
    { name: 'SolarTrussB', geometry: trussGeo, materialIndex: 0, translation: [18, 12, 0], rotation: qEuler(0, 0, 0.14), parentIndex: 0 }, // 3
    { name: 'DistressBeacon', geometry: beaconGeo, materialIndex: 1, parentIndex: 0 }, // 4
  ];

  const anim: GlbAnimSpec = {
    name: 'Rotate',
    tracks: [
      {
        nodeIndex: 1,
        path: 'rotation',
        times: [0, 4, 8],
        values: [...qEuler(0, 0, 0), ...qEuler(Math.PI, 0, 0), ...qEuler(Math.PI * 2, 0, 0)],
      },
    ],
  };

  return buildGlbBuffer(materials, parts, [anim]);
}

function buildAsteroidGlb(planetTex: { albedo: Buffer; normal: Buffer }): Buffer {
  const materials: GlbMaterialSpec[] = [
    {
      name: 'BasaltRock',
      baseColor: [0.7, 0.65, 0.58, 1],
      metallic: 0.14,
      roughness: 0.88,
      baseColorPng: planetTex.albedo,
      normalPng: planetTex.normal,
    },
  ];
  const geo = new THREE.IcosahedronGeometry(1.0, 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n = 0.72 + 0.38 * fbm(x * 2.2 + 5, y * 2.2 + z * 1.9, 3);
    pos.setXYZ(i, x * n, y * n * 0.85, z * n);
  }
  geo.computeVertexNormals();
  return buildGlbBuffer(materials, [{ name: 'AsteroidRock', geometry: geo, materialIndex: 0 }], []);
}

function buildMonolithGlb(hullPngs: { albedo: Buffer; normal: Buffer }): Buffer {
  const materials: GlbMaterialSpec[] = [
    {
      name: 'ObsidianStone',
      baseColor: [0.35, 0.35, 0.38, 1],
      metallic: 0.55,
      roughness: 0.34,
      baseColorPng: hullPngs.albedo,
      normalPng: hullPngs.normal,
    },
    {
      name: 'GlyphRing',
      baseColor: [0.85, 0.66, 0.42, 1],
      metallic: 0.2,
      roughness: 0.3,
      emissive: [0.8, 0.56, 0.28],
    },
  ];

  const plinthGeo = new THREE.BoxGeometry(5.6, 1.2, 5.6);
  const obeliskGeo = new THREE.BoxGeometry(2.6, 12.6, 1.4);
  const ringGeo = new THREE.TorusGeometry(2.9, 0.15, 10, 32);

  const parts: GlbPartSpec[] = [
    { name: 'Plinth', geometry: plinthGeo, materialIndex: 0, translation: [0, 0.6, 0] }, // 0
    { name: 'Obelisk', geometry: obeliskGeo, materialIndex: 0, translation: [0, 6.5, 0], parentIndex: 0 }, // 1
    { name: 'ResonanceRing', geometry: ringGeo, materialIndex: 1, translation: [0, 13.6, 0], parentIndex: 0 }, // 2
  ];

  const anim: GlbAnimSpec = {
    name: 'Resonate',
    tracks: [
      {
        nodeIndex: 2,
        path: 'rotation',
        times: [0, 2.5, 5],
        values: [...qEuler(0, 0, 0), ...qEuler(0, Math.PI, 0), ...qEuler(0, Math.PI * 2, 0)],
      },
    ],
  };
  return buildGlbBuffer(materials, parts, [anim]);
}

// ---------------------------------------------------------------------------
// Execute Asset Build
// ---------------------------------------------------------------------------
async function main() {
  const dirs = [
    'public/assets/spaceships',
    'public/assets/aliens',
    'public/assets/planets',
    'public/assets/environments',
    'public/assets/textures',
    'public/assets/effects',
  ];
  for (const d of dirs) ensureDir(path.resolve(process.cwd(), d));

  console.log('Generating procedural PBR textures...');
  const hullPngs = generateHullPngs();
  const chitinPngs = generateChitinPng();
  const vesperaTex = generatePlanetTexturePng(1024, 512, 'vespera');
  const kaelenTex = generatePlanetTexturePng(1024, 512, 'kaelen');
  const aureliaTex = generatePlanetTexturePng(1024, 512, 'aurelia');
  const shockwavePng = generateShockwavePng();

  fs.writeFileSync('public/assets/textures/hull_albedo.png', hullPngs.albedo);
  fs.writeFileSync('public/assets/textures/hull_normal.png', hullPngs.normal);
  fs.writeFileSync('public/assets/planets/vespera_albedo.png', vesperaTex.albedo);
  fs.writeFileSync('public/assets/planets/vespera_normal.png', vesperaTex.normal);
  fs.writeFileSync('public/assets/planets/kaelen_albedo.png', kaelenTex.albedo);
  fs.writeFileSync('public/assets/planets/kaelen_normal.png', kaelenTex.normal);
  fs.writeFileSync('public/assets/planets/aurelia_albedo.png', aureliaTex.albedo);
  fs.writeFileSync('public/assets/planets/aurelia_normal.png', aureliaTex.normal);
  fs.writeFileSync('public/assets/effects/shockwave_ring.png', shockwavePng);

  console.log('Authoring binary GLB 2.0 models...');
  fs.writeFileSync('public/assets/spaceships/vanguard_ix.glb', buildVanguardGlb(hullPngs));
  fs.writeFileSync('public/assets/spaceships/vesperid_interceptor.glb', buildAlienGlb('vesperid_interceptor', chitinPngs));

  fs.writeFileSync('public/assets/aliens/skitterer.glb', buildAlienGlb('skitterer', chitinPngs));
  fs.writeFileSync('public/assets/aliens/manta_wraith.glb', buildAlienGlb('manta_wraith', chitinPngs));
  fs.writeFileSync('public/assets/aliens/obsidian_sentinel.glb', buildAlienGlb('obsidian_sentinel', chitinPngs));
  fs.writeFileSync('public/assets/aliens/goliath_stalker.glb', buildAlienGlb('goliath_stalker', chitinPngs));
  fs.writeFileSync('public/assets/aliens/abyssal_leviathan.glb', buildAlienGlb('abyssal_leviathan', chitinPngs));

  fs.writeFileSync('public/assets/environments/station_ix.glb', buildStationGlb(hullPngs));
  fs.writeFileSync('public/assets/environments/asteroid_boulder.glb', buildAsteroidGlb(aureliaTex));
  fs.writeFileSync('public/assets/environments/ancient_monolith.glb', buildMonolithGlb(hullPngs));

  console.log('All GLB & PBR PNG assets generated in public/assets/.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
