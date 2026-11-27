import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { AssetErrorInfo, LoadingProgress } from '../types/game';

// Prefix root-relative asset paths with the deploy base (e.g. /DarkOrbit/ on GitHub Pages).
export const withBase = (p: string): string => import.meta.env.BASE_URL + p.replace(/^\//, '');

export interface ManifestEntry {
  id: string;
  path: string;
  format: 'glb' | 'gltf' | 'png' | 'jpg' | 'ktx2';
  category: string;
  priority: 'core' | 'mission';
  animations?: string[];
  description: string;
}

export interface AssetManifest {
  version: string;
  project: string;
  assets: ManifestEntry[];
}

export class AssetLoader {
  private gltfLoader: GLTFLoader;
  private dracoLoader: DRACOLoader;
  private ktx2Loader: KTX2Loader;
  private textureLoader: THREE.TextureLoader;

  private models = new Map<string, GLTF>();
  private textures = new Map<string, THREE.Texture>();
  private manifest: ManifestEntry[] = [];
  public errors: AssetErrorInfo[] = [];
  private maxAnisotropy = 4;

  constructor(renderer?: THREE.WebGLRenderer) {
    THREE.Cache.enabled = true;
    const manager = new THREE.LoadingManager();

    this.dracoLoader = new DRACOLoader(manager);
    this.dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');

    this.ktx2Loader = new KTX2Loader(manager);
    this.ktx2Loader.setTranscoderPath('https://cdn.jsdelivr.net/npm/three@0.187.0/examples/jsm/libs/basis/');
    if (renderer) {
      this.ktx2Loader.detectSupport(renderer);
      this.maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
    }

    this.gltfLoader = new GLTFLoader(manager);
    this.gltfLoader.setDRACOLoader(this.dracoLoader);
    this.gltfLoader.setKTX2Loader(this.ktx2Loader);

    this.textureLoader = new THREE.TextureLoader(manager);
  }

  public async preloadCore(onProgress: (p: LoadingProgress) => void): Promise<void> {
    this.errors = [];
    let entries: ManifestEntry[] = [];
    try {
      const res = await fetch(withBase('/assets/manifest.json'));
      if (!res.ok) throw new Error(`HTTP ${res.status} loading /assets/manifest.json`);
      const data = (await res.json()) as AssetManifest;
      entries = data.assets || [];
      this.manifest = entries;
    } catch (err) {
      this.errors.push({
        id: 'manifest',
        path: '/assets/manifest.json',
        expectedFormat: 'json',
        message: err instanceof Error ? err.message : 'Failed to load asset manifest',
      });
      onProgress({
        loaded: 0,
        total: 1,
        percent: 100,
        currentAsset: 'Manifest error',
        ready: true,
        errors: [...this.errors],
      });
      return;
    }

    const coreList = entries.filter((e) => e.priority === 'core');
    const total = Math.max(1, coreList.length);
    let loaded = 0;

    onProgress({
      loaded: 0,
      total,
      percent: 0,
      currentAsset: coreList[0]?.path ?? 'Initializing systems',
      ready: false,
      errors: [],
    });

    for (const item of coreList) {
      onProgress({
        loaded,
        total,
        percent: Math.round((loaded / total) * 100),
        currentAsset: item.path,
        ready: false,
        errors: [...this.errors],
      });
      await this.loadEntry(item);
      loaded++;
    }

    onProgress({
      loaded: total,
      total,
      percent: 100,
      currentAsset: 'Systems Ready',
      ready: true,
      errors: [...this.errors],
    });
  }

  public async loadMissionAssets(ids: string[]): Promise<void> {
    const tasks = ids
      .map((id) => this.manifest.find((m) => m.id === id))
      .filter((m): m is ManifestEntry => Boolean(m))
      .map((entry) => this.loadEntry(entry));
    await Promise.all(tasks);
  }

  private async loadEntry(entry: ManifestEntry): Promise<void> {
    if (entry.format === 'glb' || entry.format === 'gltf') {
      if (this.models.has(entry.id)) return;
      try {
        const gltf = await new Promise<GLTF>((resolve, reject) => {
          this.gltfLoader.load(withBase(entry.path), resolve, undefined, reject);
        });
        gltf.scene.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const mesh = child as THREE.Mesh;
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            const mat = mesh.material as THREE.MeshStandardMaterial;
            if (mat && mat.map) {
              mat.map.colorSpace = THREE.SRGBColorSpace;
              mat.map.anisotropy = this.maxAnisotropy;
            }
            if (mat && mat.normalMap) {
              mat.normalMap.anisotropy = this.maxAnisotropy;
            }
          }
        });
        this.models.set(entry.id, gltf);
      } catch (err) {
        this.errors.push({
          id: entry.id,
          path: entry.path,
          expectedFormat: entry.format.toUpperCase(),
          message: err instanceof Error ? err.message : `Failed to load ${entry.path}`,
        });
      }
    } else {
      if (this.textures.has(entry.id)) return;
      try {
        const tex = await new Promise<THREE.Texture>((resolve, reject) => {
          this.textureLoader.load(withBase(entry.path), resolve, undefined, reject);
        });
        const isDataMap = entry.id.includes('normal') || entry.id.includes('roughness');
        tex.colorSpace = isDataMap ? THREE.NoColorSpace : THREE.SRGBColorSpace;
        tex.anisotropy = this.maxAnisotropy;
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        this.textures.set(entry.id, tex);
      } catch (err) {
        this.errors.push({
          id: entry.id,
          path: entry.path,
          expectedFormat: entry.format.toUpperCase(),
          message: err instanceof Error ? err.message : `Failed to load ${entry.path}`,
        });
      }
    }
  }

  public cloneModel(id: string): { scene: THREE.Object3D; animations: THREE.AnimationClip[] } | null {
    const gltf = this.models.get(id);
    if (!gltf) return null;
    const clonedScene = cloneSkeleton(gltf.scene);
    return { scene: clonedScene, animations: gltf.animations };
  }

  public getTexture(id: string): THREE.Texture | null {
    return this.textures.get(id) ?? null;
  }

  public hasModel(id: string): boolean {
    return this.models.has(id);
  }

  public dispose(): void {
    this.textures.forEach((t) => t.dispose());
    this.textures.clear();
    this.models.clear();
    this.dracoLoader.dispose();
    this.ktx2Loader.dispose();
  }
}
