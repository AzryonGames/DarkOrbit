# Dark Orbit: Beyond the Unknown — Asset Credits & Pipeline Documentation

All 3D models (`.glb`), PBR textures (`.png`), and atmospheric backdrop artwork used in **Dark Orbit: Beyond the Unknown** are original assets created specifically for this project.

## Directory Structure

- `public/assets/spaceships/` — Spacecraft binary glTF 2.0 (`.glb`) models
- `public/assets/aliens/` — Animated alien creature `.glb` models (`Idle` and `Attack` clips)
- `public/assets/planets/` — Equirectangular planetary albedo & normal maps (`.png`)
- `public/assets/environments/` — Space station, asteroid boulder, and alien monolith `.glb` models
- `public/assets/textures/` — Hull brushed titanium albedo & tangent-space normal maps
- `public/assets/effects/` — Explosion shockwave and particle effect textures
- `public/assets/manifest.json` — Master asset registry consumed by `AssetLoader.ts`

## Asset Inventory & Licenses

| Asset Path | Type | Author / Source | License |
| --- | --- | --- | --- |
| `/assets/spaceships/vanguard_ix.glb` | GLB 2.0 (14 nodes, animated turbine rotors, embedded albedo/normal maps) | Studio Procedural GLB Pipeline (`scripts/build-glb-assets.ts`) | Apache-2.0 / Project Original |
| `/assets/spaceships/vesperid_interceptor.glb` | GLB 2.0 (animated crescent wing & core) | Studio Procedural GLB Pipeline | Apache-2.0 / Project Original |
| `/assets/aliens/skitterer.glb` | GLB 2.0 (9 nodes, `Idle` & `Attack` animation clips) | Studio Procedural GLB Pipeline | Apache-2.0 / Project Original |
| `/assets/aliens/manta_wraith.glb` | GLB 2.0 (5 nodes, `Idle` & `Attack` animation clips) | Studio Procedural GLB Pipeline | Apache-2.0 / Project Original |
| `/assets/aliens/obsidian_sentinel.glb` | GLB 2.0 (5 nodes, `Idle` & `Attack` animation clips) | Studio Procedural GLB Pipeline | Apache-2.0 / Project Original |
| `/assets/aliens/goliath_stalker.glb` | GLB 2.0 (7 nodes, `Idle` & `Attack` animation clips) | Studio Procedural GLB Pipeline | Apache-2.0 / Project Original |
| `/assets/aliens/abyssal_leviathan.glb` | GLB 2.0 (9 nodes, `Idle` & `Attack` animation clips) | Studio Procedural GLB Pipeline | Apache-2.0 / Project Original |
| `/assets/environments/station_ix.glb` | GLB 2.0 (5 nodes, `Rotate` animation clip) | Studio Procedural GLB Pipeline | Apache-2.0 / Project Original |
| `/assets/environments/asteroid_boulder.glb` | GLB 2.0 (displaced icosahedron with tangent normal map) | Studio Procedural GLB Pipeline | Apache-2.0 / Project Original |
| `/assets/environments/ancient_monolith.glb` | GLB 2.0 (3 nodes, `Resonate` animation clip) | Studio Procedural GLB Pipeline | Apache-2.0 / Project Original |
| `/assets/planets/*.png` | 1024x512 Albedo & Normal PNGs | Studio FBM Planetary Texture Generator | Apache-2.0 / Project Original |
| `/assets/textures/*.png` | 512x512 Brushed Titanium Albedo & Normal PNGs | Studio PBR Texture Generator | Apache-2.0 / Project Original |
| `/assets/effects/shockwave_ring.png` | 256x256 RGBA Shockwave Sprite | Studio VFX Texture Generator | Apache-2.0 / Project Original |
| `/src/assets/images/loading_deep_space_nebula_*.jpg` | 16:9 Loading / Deep Space Backdrop | Generated Original Concept Art | Project Original |
| `/src/assets/images/skybox_vespera_horizon_*.jpg` | 16:9 Planetary Horizon Backdrop | Generated Original Concept Art | Project Original |

## Drop-In Replacement Guide

To replace any model with a custom Blender / DCC `.glb` export (including Draco-compressed or KTX2-textured `.glb` files):
1. Export your mesh in glTF 2.0 Binary (`.glb`) format with +Y up and forward facing `-Z`.
2. Overwrite the corresponding file path listed in `public/assets/manifest.json`.
3. `AssetLoader.ts` automatically configures `GLTFLoader`, `DRACOLoader`, and `KTX2Loader` and preserves original embedded textures, materials, mesh hierarchy, and `AnimationClip` tracks (`Idle`, `Attack`, `Hit`, `Death`).
