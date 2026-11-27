import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { FOOT_WEAPONS, MISSIONS, SHIP_WEAPONS } from '../data/missions';
import {
  CameraMode,
  EnemyArchetype,
  FootWeaponId,
  GameScreen,
  GameSettings,
  HudSnapshot,
  LoadingProgress,
  PlayerMode,
  RadarBlip,
  SaveProgress,
  ShipWeaponId,
} from '../types/game';
import { AssetLoader } from './AssetLoader';
import { CinematicAudioEngine } from './audio';
import { AlienInstance, buildAlienModel, buildExplorer, buildSpaceship, ExplorerRig, SpaceshipRig } from './models';
import { PostProcessingPipeline } from './PostProcessing';
import { createProceduralTextures, TextureBundle } from './textures';
import { createUniverseWorld, groundHeightAtAurelia, groundHeightAtVespera, WorldHandles } from './world';

// Module-scope reusable math helpers (Zero GC in render loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _e1 = new THREE.Euler(0, 0, 0, 'YXZ');

interface Projectile {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  damage: number;
  fromPlayer: boolean;
  homingTarget: EnemyEntity | null;
  life: number;
  active: boolean;
}

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  scale0: number;
  active: boolean;
}

interface EnemyEntity {
  id: string;
  name: string;
  archetype: EnemyArchetype;
  instance: AlienInstance;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  health: number;
  maxHealth: number;
  radius: number;
  speed: number;
  attackCooldown: number;
  windup: number;
  hitFlash: number;
  isBoss: boolean;
  isGround: boolean;
  alive: boolean;
}

interface ShockwaveEffect {
  sprite: THREE.Sprite;
  life: number;
  maxLife: number;
  maxScale: number;
  active: boolean;
}

export interface EngineCallbacks {
  onHudUpdate: (hud: HudSnapshot) => void;
  onMissionComplete: (missionId: number, reward: string) => void;
  onGameOver: (reason: string) => void;
  onVictory: () => void;
  onPauseToggle: () => void;
  onContextLost: (lost: boolean) => void;
  onLoadingProgress?: (progress: LoadingProgress) => void;
}

export class GameEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private isSoftwareGl = false;
  private frameId = 0;
  private disposed = false;
  private assetsReady = false;
  private pendingMissionId: number | null = null;

  private textures!: TextureBundle;
  private assetLoader!: AssetLoader;
  private postProcessing!: PostProcessingPipeline;
  private world!: WorldHandles;
  private ship!: SpaceshipRig;
  private explorer!: ExplorerRig;
  public audio: CinematicAudioEngine;

  // Lighting
  private keyLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private rimLight!: THREE.DirectionalLight;
  private shipContactShadow!: THREE.Mesh;

  // Game Loop & State
  private screen: GameScreen = 'title';
  private settings: GameSettings;
  private save: SaveProgress;
  private currentMissionIndex = 0;
  private elapsed = 0;
  private lastTime = performance.now();
  private hudEmitTimer = 0;
  private hitstopTimer = 0;
  private slowMoTimer = 0;
  private shakeIntensity = 0;
  private hitMarkerTimer = 0;

  // Player Physics & Modes
  private playerMode: PlayerMode = 'grounded_ship';
  private cameraMode: CameraMode = 'third_person';
  private shipPos = new THREE.Vector3(0, 0, 0);
  private shipVel = new THREE.Vector3(0, 0, 0);
  private shipYaw = 0;
  private shipPitch = 0;
  private shipRoll = 0;
  private gearDeployed = 1;
  private launchSequenceTimer = 0;

  private footPos = new THREE.Vector3(4, 0, 4);
  private footVel = new THREE.Vector3(0, 0, 0);
  private footYaw = 0;
  private footPitch = 0;
  private footGrounded = true;
  private coyoteTimer = 0;
  private footStepTimer = 0;

  // Stats & Weapons
  private hull = 100;
  private maxHull = 100;
  private shield = 100;
  private maxShield = 100;
  private shieldRegenDelay = 0;
  private engineTemp = 12;
  private fuel = 100;
  private activeShipWeapon: ShipWeaponId = 'autocannon';
  private activeFootWeapon: FootWeaponId = 'energy_rifle';
  private weaponCooldown = 0;
  private weaponHeat = 0;
  private missiles = 12;
  private maxMissiles = 12;
  private rifleAmmo = 36;
  private maxRifleAmmo = 36;
  private reloadTimer = 0;

  // Mission Progress
  private objectiveProgress = 0;
  private objectiveTarget = 1;
  private missionObjectivePos = new THREE.Vector3(0, 480, 0);
  private radioMessage: string | null = null;
  private radioTimer = 0;
  private cutsceneLabel: string | null = null;
  private missionDoneFlag = false;

  // Pools & Entities
  private projectiles: Projectile[] = [];
  private particles: Particle[] = [];
  private shockwaves: ShockwaveEffect[] = [];
  private enemies: EnemyEntity[] = [];
  private engineTrailTimer = 0;
  private currentCameraPos = new THREE.Vector3(0, 6, 18);
  private currentCameraLook = new THREE.Vector3(0, 1, 0);
  private hangarPreviewCockpit = false;
  private hangarOrbitYaw = 0.65;

  // Input State
  private heldKeys = new Set<string>();
  private mouseNormX = 0;
  private mouseNormY = 0;
  private pointerDown = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private touchMoveX = 0;
  private touchMoveY = 0;
  private touchFire = false;
  private touchBoost = false;

  // Shared Geometries & Materials for Projectiles / Particles
  private projPlayerGeo = new THREE.SphereGeometry(0.24, 8, 8);
  private projLaserGeo = new THREE.CylinderGeometry(0.08, 0.08, 2.4, 6);
  private projEnemyGeo = new THREE.SphereGeometry(0.32, 8, 8);
  private projPlayerMat = new THREE.MeshBasicMaterial({ color: 0xe5c48e });
  private projPlasmaMat = new THREE.MeshBasicMaterial({ color: 0xd4a56a });
  private projEnemyMat = new THREE.MeshBasicMaterial({ color: 0xb5644a });
  private particleGeo = new THREE.DodecahedronGeometry(0.38, 0);

  constructor(
    container: HTMLElement,
    settings: GameSettings,
    save: SaveProgress,
    callbacks: EngineCallbacks
  ) {
    this.container = container;
    this.settings = settings;
    this.save = save;
    this.callbacks = callbacks;
    this.audio = new CinematicAudioEngine(settings);
    this.projLaserGeo.rotateX(Math.PI / 2);

    this.initRendererAndScene();
    this.bindInputListeners();
    void this.bootstrapAssets();
  }

  private initRendererAndScene(): void {
    // Software WebGL guard per Three.js skill
    this.isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.container.appendChild(this.renderer.domElement);

    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.callbacks.onContextLost(true);
    });
    this.renderer.domElement.addEventListener('webglcontextrestored', () => {
      this.callbacks.onContextLost(false);
    });

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x09090b);
    this.scene.fog = new THREE.FogExp2(0x161412, 0.00055);

    this.camera = new THREE.PerspectiveCamera(62, w / h, 0.15, 4200);

    // Mandatory studio environment map for realistic titanium/silver reflections
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // 3-Point Warm/Cool Cinematic Lighting Rig
    this.keyLight = new THREE.DirectionalLight(0xffe6c2, 2.35);
    this.keyLight.position.set(140, 120, -180);
    this.keyLight.castShadow = !this.isSoftwareGl;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    const d = 38;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.camera.near = 10;
    this.keyLight.shadow.camera.far = 420;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.02;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    this.hemiLight = new THREE.HemisphereLight(0x88919e, 0x3b3026, 0.82);
    this.scene.add(this.hemiLight);

    this.rimLight = new THREE.DirectionalLight(0x9ea8b8, 0.9);
    this.rimLight.position.set(-120, 60, 140);
    this.scene.add(this.rimLight);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(maxAniso);
    this.assetLoader = new AssetLoader(this.renderer);
    this.postProcessing = new PostProcessingPipeline(this.renderer, this.scene, this.camera, this.isSoftwareGl);
    this.applyQualitySetting(this.settings.quality);

    // Pre-allocate pools
    for (let i = 0; i < 90; i++) {
      const m = new THREE.Mesh(this.projPlayerGeo, this.projPlayerMat);
      m.visible = false;
      this.scene.add(m);
      this.projectiles.push({
        mesh: m,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        damage: 0,
        fromPlayer: true,
        homingTarget: null,
        life: 0,
        active: false,
      });
    }

    for (let i = 0; i < 110; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xd4a56a, transparent: true, opacity: 0.9 });
      const m = new THREE.Mesh(this.particleGeo, mat);
      m.visible = false;
      this.scene.add(m);
      this.particles.push({
        mesh: m,
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 1,
        scale0: 1,
        active: false,
      });
    }

    for (let i = 0; i < 12; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.textures.dustSprite,
        color: 0xe5c48e,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.scene.add(sprite);
      this.shockwaves.push({
        sprite,
        life: 0,
        maxLife: 0.65,
        maxScale: 24,
        active: false,
      });
    }
  }

  private applyQualitySetting(quality: GameSettings['quality']): void {
    this.postProcessing?.setQuality(quality);
    if (this.keyLight) {
      this.keyLight.castShadow = !this.isSoftwareGl && quality !== 'low';
    }
  }

  public async retryLoadAssets(): Promise<void> {
    if (this.disposed) return;
    await this.bootstrapAssets();
  }

  private async bootstrapAssets(): Promise<void> {
    await this.assetLoader.preloadCore((progress) => {
      if (!this.disposed) {
        this.callbacks.onLoadingProgress?.(progress);
      }
    });
    if (this.disposed) return;

    const shockTex = this.assetLoader.getTexture('shockwave_ring');
    if (shockTex) {
      for (const sw of this.shockwaves) {
        sw.sprite.material.map = shockTex;
        sw.sprite.material.needsUpdate = true;
      }
    }

    if (!this.assetsReady) {
      this.world = createUniverseWorld(this.scene, this.textures, this.assetLoader);
      this.ship = buildSpaceship(this.textures, this.isSoftwareGl, this.assetLoader);
      this.scene.add(this.ship.root);

      // Contact shadow plane directly under ship when landed
      this.shipContactShadow = new THREE.Mesh(
        new THREE.PlaneGeometry(14, 14),
        new THREE.MeshBasicMaterial({
          map: this.textures.contactShadow,
          transparent: true,
          opacity: 0.55,
          depthWrite: false,
        })
      );
      this.shipContactShadow.rotation.x = -Math.PI / 2;
      this.shipContactShadow.position.y = 0.14;
      this.ship.root.add(this.shipContactShadow);

      this.explorer = buildExplorer(this.textures);
      this.explorer.root.visible = false;
      this.scene.add(this.explorer.root);

      this.assetsReady = true;

      if (!this.isSoftwareGl) {
        this.renderer.compile(this.scene, this.camera);
      }

      if (this.pendingMissionId !== null) {
        const mId = this.pendingMissionId;
        this.pendingMissionId = null;
        this.startMission(mId);
      } else if (this.screen === 'hangar') {
        this.setupHangarShowcase();
      } else {
        this.setupTitleShowcase();
      }

      this.startLoop();

      // Background preload mission-specific GLBs & planetary textures
      void this.assetLoader
        .loadMissionAssets([
          'kaelen_albedo',
          'kaelen_normal',
          'station_ix',
          'obsidian_sentinel',
          'goliath_stalker',
          'abyssal_leviathan',
          'aurelia_albedo',
          'aurelia_normal',
          'ancient_monolith',
        ])
        .then(() => {
          if (!this.disposed) {
            this.world.attachLazyAssets(this.assetLoader);
          }
        });
    }
  }

  private bindInputListeners(): void {
    const onResize = () => {
      if (this.disposed) return;
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
      this.postProcessing.resize(w, h);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      this.heldKeys.add(e.code);

      if (e.code === 'Escape') {
        if (this.screen === 'playing' || this.screen === 'paused') {
          this.callbacks.onPauseToggle();
        }
        return;
      }

      if (this.screen !== 'playing') return;

      if (e.code === 'KeyC') {
        this.cycleCamera();
      } else if (e.code === 'KeyF') {
        this.handleToggleBoardOrLand();
      } else if (e.code === 'KeyE') {
        this.handleInteract();
      } else if (e.code === 'KeyR') {
        this.triggerReload();
      } else if (e.code === 'Digit1') {
        this.selectWeaponSlot(0);
      } else if (e.code === 'Digit2') {
        this.selectWeaponSlot(1);
      } else if (e.code === 'Digit3') {
        this.selectWeaponSlot(2);
      } else if (e.code === 'Space' && this.playerMode === 'grounded_ship') {
        this.triggerLaunchSequence();
      } else if (e.code === 'Space' && this.playerMode === 'on_foot') {
        if (this.footGrounded || this.coyoteTimer > 0) {
          this.footVel.y = 10.5;
          this.footGrounded = false;
          this.coyoteTimer = 0;
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      this.heldKeys.delete(e.code);
    };

    const onBlur = () => {
      this.heldKeys.clear();
      this.pointerDown = false;
      this.touchFire = false;
      this.touchBoost = false;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.target !== this.renderer.domElement) return;
      this.audio.init();
      this.pointerDown = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    };

    const onPointerMove = (e: PointerEvent) => {
      const rect = this.renderer.domElement.getBoundingClientRect();
      this.mouseNormX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.mouseNormY = -(((e.clientY - rect.top) / rect.height) * 2 - 1);

      if (this.screen === 'hangar' && this.pointerDown) {
        const dx = e.clientX - this.lastPointerX;
        this.hangarOrbitYaw -= dx * 0.008;
      } else if (this.screen === 'playing' && (this.pointerDown || document.pointerLockElement === this.renderer.domElement)) {
        const dx = document.pointerLockElement ? e.movementX : e.clientX - this.lastPointerX;
        const dy = document.pointerLockElement ? e.movementY : e.clientY - this.lastPointerY;
        const sens = 0.0028 * this.settings.mouseSensitivity;
        const ySign = this.settings.invertY ? -1 : 1;
        if (this.playerMode === 'on_foot') {
          this.footYaw -= dx * sens;
          this.footPitch = THREE.MathUtils.clamp(this.footPitch - dy * sens * ySign, -1.1, 1.1);
        } else if (this.playerMode !== 'grounded_ship' && this.playerMode !== 'launching') {
          this.shipYaw -= dx * sens * 0.85;
          this.shipPitch = THREE.MathUtils.clamp(this.shipPitch - dy * sens * ySign * 0.85, -1.25, 1.25);
        }
      }
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    };

    const onPointerUp = () => {
      this.pointerDown = false;
    };

    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    this.cleanupListeners = () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }

  private cleanupListeners: () => void = () => {};

  public updateSettings(settings: GameSettings): void {
    this.settings = settings;
    this.audio.applySettings(settings);
    this.applyQualitySetting(settings.quality);
  }

  public updateSave(save: SaveProgress): void {
    this.save = save;
  }

  public setScreen(screen: GameScreen): void {
    this.screen = screen;
    if (!this.assetsReady) return;
    if (screen === 'title') {
      this.setupTitleShowcase();
    } else if (screen === 'hangar') {
      this.setupHangarShowcase();
    }
  }

  public setHangarView(cockpit: boolean): void {
    this.hangarPreviewCockpit = cockpit;
    this.audio.playCockpitBeep(true);
  }

  private setupTitleShowcase(): void {
    if (!this.assetsReady) return;
    this.clearEnemies();
    this.playerMode = 'grounded_ship';
    this.cameraMode = 'cinematic';
    this.shipPos.set(0, 0, 0);
    this.shipVel.set(0, 0, 0);
    this.shipYaw = 0.25;
    this.shipPitch = 0;
    this.shipRoll = 0;
    this.gearDeployed = 1;
    this.ship.setGearDeployed(1);
    this.ship.setThrust(0.12, 0);
    this.ship.root.position.copy(this.shipPos);
    this.ship.root.rotation.set(0, this.shipYaw, 0);
    this.ship.root.visible = true;
    this.explorer.root.visible = false;
    this.scene.fog = new THREE.FogExp2(0x1f1b16, 0.0014);
  }

  private setupHangarShowcase(): void {
    this.clearEnemies();
    this.playerMode = 'space_flight';
    this.shipPos.set(0, 620, 0);
    this.shipYaw = 0.4;
    this.shipPitch = 0.05;
    this.shipRoll = 0;
    this.ship.setGearDeployed(1);
    this.ship.setThrust(0.35, this.elapsed);
    this.ship.root.position.copy(this.shipPos);
    this.ship.root.rotation.set(0, this.shipYaw, 0);
    this.ship.root.visible = true;
    this.explorer.root.visible = false;
    this.scene.fog = new THREE.FogExp2(0x09090b, 0.0003);
  }

  public startMission(missionId: number): void {
    this.audio.init();
    if (!this.assetsReady) {
      this.pendingMissionId = missionId;
      return;
    }
    this.world.attachLazyAssets(this.assetLoader);
    const idx = Math.max(0, Math.min(MISSIONS.length - 1, missionId - 1));
    this.currentMissionIndex = idx;
    const mission = MISSIONS[idx];

    this.clearEnemies();
    for (const p of this.projectiles) {
      p.active = false;
      p.mesh.visible = false;
    }

    // Apply player ship upgrades from save
    this.maxHull = 100 + (this.save.shipHullLevel - 1) * 25;
    this.maxShield = 100 + (this.save.shipHullLevel - 1) * 20;
    this.hull = this.maxHull;
    this.shield = this.maxShield;
    this.fuel = 100;
    this.engineTemp = 14;
    this.weaponHeat = 0;
    this.missiles = 12;
    this.rifleAmmo = 36;
    this.objectiveProgress = 0;
    this.objectiveTarget = mission.objective.targetCount;
    this.missionDoneFlag = false;
    this.cutsceneLabel = null;
    this.showRadio(mission.radioIntro, 8.5);

    this.shipVel.set(0, 0, 0);
    this.shipPitch = 0;
    this.shipRoll = 0;
    this.shipYaw = 0;
    this.explorer.root.visible = false;
    this.ship.root.visible = true;

    // Configure environment & spawns per mission
    if (mission.id === 1) {
      this.playerMode = 'grounded_ship';
      this.cameraMode = 'third_person';
      this.shipPos.set(0, 0, 0);
      this.gearDeployed = 1;
      this.missionObjectivePos.set(0, 460, -120);
      this.scene.fog = new THREE.FogExp2(0x1f1b16, 0.0014);
    } else if (mission.id === 2) {
      this.playerMode = 'space_flight';
      this.cameraMode = 'third_person';
      this.shipPos.set(0, 10, -140);
      this.gearDeployed = 0;
      this.missionObjectivePos.set(0, 15, -390);
      this.scene.fog = new THREE.FogExp2(0x09090b, 0.00035);
      for (let i = 0; i < 4; i++) {
        this.spawnEnemy('vesperid_interceptor', new THREE.Vector3((i - 1.5) * 42, (i % 2) * 24 - 10, -340 - i * 35), 'Rogue Corridor Drone');
      }
    } else if (mission.id === 3) {
      this.playerMode = 'space_flight';
      this.cameraMode = 'third_person';
      this.shipPos.set(45, 25, -360);
      this.gearDeployed = 0;
      this.missionObjectivePos.copy(this.world.scanTargets[0].pos);
      this.scene.fog = new THREE.FogExp2(0x09090b, 0.00035);
      this.spawnEnemy('manta_wraith', new THREE.Vector3(145, 42, -520), 'Ring Drifter');
      this.spawnEnemy('manta_wraith', new THREE.Vector3(185, 26, -595), 'Ring Drifter');
    } else if (mission.id === 4) {
      this.playerMode = 'space_flight';
      this.cameraMode = 'third_person';
      this.shipPos.set(-140, 20, -720);
      this.gearDeployed = 0;
      this.missionObjectivePos.copy(this.world.scanTargets[1].pos);
      this.scene.fog = new THREE.FogExp2(0x09090b, 0.00035);
      this.spawnEnemy('skitterer', new THREE.Vector3(-255, 22, -940), 'Hull Parasite');
      this.spawnEnemy('vesperid_interceptor', new THREE.Vector3(-315, 34, -1010), 'Derelict Watcher');
    } else if (mission.id === 5) {
      this.playerMode = 'space_flight';
      this.cameraMode = 'third_person';
      this.shipPos.set(0, 30, -820);
      this.gearDeployed = 0;
      this.missionObjectivePos.set(40, 35, -1060);
      this.scene.fog = new THREE.FogExp2(0x141210, 0.0007);
      for (let i = 0; i < 5; i++) {
        const ang = (i / 5) * Math.PI * 2;
        this.spawnEnemy('manta_wraith', new THREE.Vector3(Math.cos(ang) * 95, 25 + (i % 3) * 18, -1040 + Math.sin(ang) * 85), 'Manta Wraith');
      }
    } else if (mission.id === 6) {
      this.playerMode = 'space_flight';
      this.cameraMode = 'third_person';
      this.shipPos.set(-40, 15, -1080);
      this.gearDeployed = 0;
      this.missionObjectivePos.set(0, 25, -1280);
      this.scene.fog = new THREE.FogExp2(0x09090b, 0.00035);
      for (let i = 0; i < 6; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        this.spawnEnemy('vesperid_interceptor', new THREE.Vector3(side * (65 + i * 16), (i - 2.5) * 14, -1240 - i * 28), 'Vesperid Interceptor');
      }
    } else if (mission.id === 7) {
      this.playerMode = 'planetary_flight';
      this.cameraMode = 'third_person';
      this.shipPos.set(0, 110, 145);
      this.shipPitch = -0.15;
      this.gearDeployed = 1;
      this.missionObjectivePos.copy(this.world.landingBeaconPos);
      this.scene.fog = new THREE.FogExp2(0x1b1713, 0.0022);
    } else if (mission.id === 8) {
      this.playerMode = 'on_foot';
      this.cameraMode = 'on_foot';
      this.shipPos.set(0, 0, 0);
      this.gearDeployed = 1;
      this.footPos.set(0, groundHeightAtAurelia(0, 10), 10);
      this.footYaw = 0;
      this.footPitch = 0;
      for (const m of this.world.monoliths) m.scanned = false;
      this.missionObjectivePos.copy(this.world.monoliths[0].pos);
      this.scene.fog = new THREE.FogExp2(0x1b1713, 0.0032);
      // Spawn lurking ground aliens near ruins
      this.spawnEnemy('skitterer', new THREE.Vector3(-28, groundHeightAtAurelia(-28, -42), -42), 'Basalt Skitterer');
      this.spawnEnemy('skitterer', new THREE.Vector3(34, groundHeightAtAurelia(34, -56), -56), 'Basalt Skitterer');
      this.spawnEnemy('obsidian_sentinel', new THREE.Vector3(44, groundHeightAtAurelia(44, -72), -72), 'Obsidian Sentinel');
      this.spawnEnemy('goliath_stalker', new THREE.Vector3(-12, groundHeightAtAurelia(-12, -106), -106), 'Goliath Stalker');
    } else if (mission.id === 9) {
      this.playerMode = 'on_foot';
      this.cameraMode = 'on_foot';
      this.shipPos.set(0, 0, 0);
      this.gearDeployed = 1;
      this.footPos.set(0, groundHeightAtAurelia(0, -18), -18);
      this.footYaw = 0;
      this.scene.fog = new THREE.FogExp2(0x1b1713, 0.0026);
      const bossPos = new THREE.Vector3(0, groundHeightAtAurelia(0, -108), -108);
      this.missionObjectivePos.copy(bossPos);
      this.spawnEnemy('abyssal_leviathan', bossPos, 'Abyssal Leviathan');
      this.spawnEnemy('skitterer', new THREE.Vector3(-24, groundHeightAtAurelia(-24, -84), -84), 'Leviathan Brood');
      this.spawnEnemy('skitterer', new THREE.Vector3(24, groundHeightAtAurelia(24, -84), -84), 'Leviathan Brood');
      this.audio.playAlienCry(true);
    } else {
      // Mission 10: Beyond the Event Horizon
      this.playerMode = 'space_flight';
      this.cameraMode = 'third_person';
      this.shipPos.set(0, 45, -1040);
      this.gearDeployed = 0;
      const gateWorldPos = new THREE.Vector3(0, 42, -1340);
      this.missionObjectivePos.copy(gateWorldPos);
      this.scene.fog = new THREE.FogExp2(0x09090b, 0.0003);
      this.spawnEnemy('vesperid_interceptor', new THREE.Vector3(-55, 50, -1260), 'Horizon Sentinel');
      this.spawnEnemy('vesperid_interceptor', new THREE.Vector3(55, 35, -1260), 'Horizon Sentinel');
      this.spawnEnemy('obsidian_sentinel', new THREE.Vector3(0, 42, -1305), 'Singularity Warden');
      this.spawnEnemy('manta_wraith', new THREE.Vector3(-35, 65, -1320), 'Void Wraith');
    }

    this.ship.root.position.copy(this.shipPos);
    this.ship.setGearDeployed(this.gearDeployed);
    this.screen = 'playing';
    this.emitHud();
  }

  private spawnEnemy(archetype: EnemyArchetype, pos: THREE.Vector3, name: string): void {
    const inst = buildAlienModel(archetype, this.textures, this.assetLoader);
    inst.group.position.copy(pos);
    this.scene.add(inst.group);

    const isBoss = archetype === 'abyssal_leviathan';
    const isGround = archetype === 'skitterer' || archetype === 'obsidian_sentinel' || archetype === 'goliath_stalker' || isBoss;

    const stats: Record<EnemyArchetype, { hp: number; r: number; spd: number }> = {
      skitterer: { hp: 58, r: 1.4, spd: 9.5 },
      manta_wraith: { hp: 95, r: 3.4, spd: 26 },
      obsidian_sentinel: { hp: 140, r: 2.2, spd: 7.5 },
      goliath_stalker: { hp: 220, r: 3.6, spd: 11 },
      vesperid_interceptor: { hp: 130, r: 4.5, spd: 34 },
      abyssal_leviathan: { hp: 1150, r: 11.5, spd: 12 },
    };

    const st = stats[archetype];
    this.enemies.push({
      id: `${archetype}_${Math.random().toString(36).slice(2, 7)}`,
      name,
      archetype,
      instance: inst,
      pos: pos.clone(),
      vel: new THREE.Vector3(),
      health: st.hp,
      maxHealth: st.hp,
      radius: st.r,
      speed: st.spd,
      attackCooldown: 1.2 + Math.random() * 1.4,
      windup: 0,
      hitFlash: 0,
      isBoss,
      isGround,
      alive: true,
    });
  }

  private clearEnemies(): void {
    for (const e of this.enemies) {
      this.scene.remove(e.instance.group);
    }
    this.enemies = [];
  }

  public showRadio(msg: string, duration = 6.5): void {
    this.radioMessage = msg;
    this.radioTimer = duration;
  }

  public triggerLaunchSequence(): void {
    if (this.playerMode !== 'grounded_ship') return;
    this.playerMode = 'launching';
    this.launchSequenceTimer = 0;
    this.cutsceneLabel = 'MAIN TURBINE IGNITION';
    this.audio.playIgnition();
    this.shakeIntensity = 0.25;
  }

  public cycleCamera(): void {
    if (this.playerMode === 'on_foot') return;
    const order: CameraMode[] = ['third_person', 'cockpit', 'cinematic'];
    const next = order[(order.indexOf(this.cameraMode) + 1) % order.length];
    this.cameraMode = next;
    this.audio.playCockpitBeep(false);
  }

  public selectWeaponSlot(slot: number): void {
    if (this.playerMode === 'on_foot') {
      const list: FootWeaponId[] = ['energy_rifle', 'precision_laser', 'plasma_blaster'];
      this.activeFootWeapon = list[slot % list.length];
    } else {
      const list: ShipWeaponId[] = ['autocannon', 'plasma_lance', 'seeker_missile'];
      this.activeShipWeapon = list[slot % list.length];
    }
    this.audio.playCockpitBeep(false);
  }

  public triggerReload(): void {
    if (this.playerMode === 'on_foot' && this.reloadTimer <= 0 && this.rifleAmmo < this.maxRifleAmmo) {
      this.reloadTimer = 1.15;
      this.audio.playCockpitBeep(true);
    }
  }

  public handleToggleBoardOrLand(): void {
    const mission = MISSIONS[this.currentMissionIndex];
    if (this.playerMode === 'grounded_ship') {
      if (mission.environment === 'aurelia_surface') {
        this.disembarkShip();
      } else {
        this.triggerLaunchSequence();
      }
      return;
    }

    if (this.playerMode === 'planetary_flight') {
      const groundY = groundHeightAtAurelia(this.shipPos.x, this.shipPos.z);
      if (this.shipPos.y - groundY < 28 && Math.hypot(this.shipPos.x, this.shipPos.z) < 42) {
        // Touch down at landing zone
        this.shipPos.set(0, groundHeightAtAurelia(0, 0), 0);
        this.shipVel.set(0, 0, 0);
        this.shipPitch = 0;
        this.shipRoll = 0;
        this.gearDeployed = 1;
        this.playerMode = 'grounded_ship';
        this.audio.playCockpitBeep(true);
        this.showRadio('ONBOARD AI: "Touchdown confirmed. Press [F] to disembark onto the Aurelia-B surface."', 5);
      }
      return;
    }

    if (this.playerMode === 'on_foot') {
      if (this.footPos.distanceTo(this.shipPos) < 16) {
        this.playerMode = 'grounded_ship';
        this.cameraMode = 'third_person';
        this.explorer.root.visible = false;
        this.audio.playCockpitBeep(true);
        if (mission.id === 9) {
          this.playerMode = 'planetary_flight';
          this.shipPos.y = Math.max(this.shipPos.y + 6, 12);
          this.showRadio('ONBOARD AI: "Airborne! Engaging Leviathan from aerial combat posture."', 4.5);
        }
      }
    }
  }

  private disembarkShip(): void {
    this.playerMode = 'on_foot';
    this.cameraMode = 'on_foot';
    this.footPos.set(this.shipPos.x + 4.5, groundHeightAtAurelia(this.shipPos.x + 4.5, this.shipPos.z + 3), this.shipPos.z + 3);
    this.footVel.set(0, 0, 0);
    this.explorer.root.visible = true;
    this.audio.playCockpitBeep(true);

    const mission = MISSIONS[this.currentMissionIndex];
    if (mission.id === 7 && !this.missionDoneFlag) {
      this.objectiveProgress = 1;
      this.completeCurrentMission();
    }
  }

  public handleInteract(): void {
    const mission = MISSIONS[this.currentMissionIndex];
    if (mission.id === 3) {
      const target = this.world.scanTargets[0];
      if (this.shipPos.distanceTo(target.pos) < target.radius && !this.missionDoneFlag) {
        this.objectiveProgress = 1;
        this.audio.playCockpitBeep(true);
        this.completeCurrentMission();
      }
    } else if (mission.id === 4) {
      const target = this.world.scanTargets[1];
      if (this.shipPos.distanceTo(target.pos) < target.radius && !this.missionDoneFlag) {
        this.objectiveProgress = 1;
        this.audio.playCockpitBeep(true);
        this.completeCurrentMission();
      }
    } else if (mission.id === 8 && this.playerMode === 'on_foot') {
      for (const m of this.world.monoliths) {
        if (!m.scanned && this.footPos.distanceTo(m.pos) < 11) {
          m.scanned = true;
          if ((m.ring as THREE.Mesh).isMesh) {
            ((m.ring as THREE.Mesh).material as THREE.MeshStandardMaterial).emissiveIntensity = 3.2;
          }
          m.group.traverse((child) => {
            if ((child as THREE.Mesh).isMesh) {
              const mat = (child as THREE.Mesh).material as THREE.MeshStandardMaterial;
              if (mat && mat.emissive && mat.emissiveIntensity > 0) {
                mat.emissiveIntensity = 3.2;
              }
            }
          });
          this.objectiveProgress += 1;
          this.audio.playCockpitBeep(true);
          this.spawnParticleBurst(m.pos.clone().add(new THREE.Vector3(0, 6, 0)), 18, 0xd4a56a);
          const next = this.world.monoliths.find((x) => !x.scanned);
          if (next) this.missionObjectivePos.copy(next.pos);
          if (this.objectiveProgress >= this.objectiveTarget) {
            this.completeCurrentMission();
          }
          break;
        }
      }
    }
  }

  // Mobile Touch Controls API
  public setTouchMove(x: number, y: number): void {
    this.touchMoveX = x;
    this.touchMoveY = y;
  }
  public setTouchLook(dx: number, dy: number): void {
    const sens = 0.004 * this.settings.mouseSensitivity;
    if (this.playerMode === 'on_foot') {
      this.footYaw -= dx * sens;
      this.footPitch = THREE.MathUtils.clamp(this.footPitch - dy * sens, -1.1, 1.1);
    } else if (this.playerMode !== 'grounded_ship' && this.playerMode !== 'launching') {
      this.shipYaw -= dx * sens;
      this.shipPitch = THREE.MathUtils.clamp(this.shipPitch - dy * sens, -1.2, 1.2);
    }
  }
  public setTouchFire(active: boolean): void {
    this.audio.init();
    this.touchFire = active;
  }
  public setTouchBoost(active: boolean): void {
    this.touchBoost = active;
  }

  private startLoop(): void {
    const tick = () => {
      if (this.disposed) return;
      const now = performance.now();
      const rawDt = (now - this.lastTime) / 1000;
      this.lastTime = now;
      const dt = Math.min(rawDt, 0.05);

      if (this.screen !== 'hangar') {
        this.stepSimulation(dt);
        this.postProcessing.render(this.scene, this.camera);
      }

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    if (this.isSoftwareGl) {
      this.afterDraw(tick);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || !gl.fenceSync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private stepSimulation(rawDt: number): void {
    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= rawDt;
      return;
    }

    let timeScale = 1.0;
    if (this.slowMoTimer > 0) {
      this.slowMoTimer -= rawDt;
      timeScale = 0.35;
    }
    const dt = rawDt * timeScale;
    this.elapsed += dt;

    if (this.hitMarkerTimer > 0) this.hitMarkerTimer = Math.max(0, this.hitMarkerTimer - rawDt);
    if (this.radioTimer > 0) {
      this.radioTimer -= rawDt;
      if (this.radioTimer <= 0) this.radioMessage = null;
    }

    const mission = MISSIONS[this.currentMissionIndex];

    // Title Screen & Hangar Showcase Camera
    if (this.screen === 'title') {
      this.world.update(dt, this.elapsed, 0, 'vespera_pad');
      const angle = this.elapsed * 0.08 + 0.4;
      _v1.set(Math.cos(angle) * 20, 4.8 + Math.sin(this.elapsed * 0.2) * 1.1, Math.sin(angle) * 20);
      this.camera.position.lerp(_v1, 1 - Math.exp(-3 * dt));
      this.camera.lookAt(0, 1.6, -2);
      this.ship.setThrust(0.14, this.elapsed);
      this.ship.updateVisuals(dt, this.elapsed);
      return;
    }

    if (this.screen === 'hangar') {
      this.ship.updateVisuals(dt, this.elapsed);
      return;
    }

    if (this.screen !== 'playing') {
      return;
    }

    // Active Gameplay Simulation
    if (this.playerMode === 'grounded_ship') {
      this.updateGroundedShip(dt);
    } else if (this.playerMode === 'launching') {
      this.updateLaunchSequence(dt);
    } else if (this.playerMode === 'space_flight' || this.playerMode === 'planetary_flight') {
      this.updateShipFlight(dt);
    } else if (this.playerMode === 'on_foot') {
      this.updateOnFoot(dt);
    }

    this.ship.updateVisuals(dt, this.elapsed);
    this.updateWeaponsAndCombat(dt);
    this.updateEnemies(dt);
    this.updateParticles(dt);

    const activePos = this.playerMode === 'on_foot' ? this.footPos : this.shipPos;
    this.world.update(dt, this.elapsed, activePos.y, mission.environment);

    // Keep shadow frustum centered near player
    this.keyLight.target.position.copy(activePos);
    this.keyLight.position.set(activePos.x + 120, activePos.y + 110, activePos.z - 150);

    // Shield regen & temp cooling
    if (this.shieldRegenDelay > 0) this.shieldRegenDelay -= dt;
    else if (this.shield < this.maxShield) this.shield = Math.min(this.maxShield, this.shield + dt * 9);

    this.weaponHeat = Math.max(0, this.weaponHeat - dt * 22);
    this.engineTemp = Math.max(12, this.engineTemp - dt * 14);
    this.fuel = Math.min(100, this.fuel + dt * 5.5);

    // Navigation strobes blink subtly
    const strobeOn = Math.sin(this.elapsed * 4.5) > 0.72;
    for (const st of this.ship.navStrobes) {
      st.visible = strobeOn;
    }

    // Update continuous audio
    const speed = this.playerMode === 'on_foot' ? this.footVel.length() : this.shipVel.length();
    const throttle = THREE.MathUtils.clamp(speed / 95, 0, 1);
    this.audio.updateContinuous(
      dt,
      this.playerMode === 'launching' ? 1.0 : throttle,
      activePos.y,
      mission.environment === 'deep_space' || mission.environment === 'event_horizon' || activePos.y > 420,
      this.playerMode === 'on_foot'
    );

    this.updateCamera(dt);

    // Mission 10 Gateway Breach Check
    if (mission.id === 10 && !this.missionDoneFlag) {
      const aliveEnemies = this.enemies.filter((e) => e.alive).length;
      this.objectiveProgress = aliveEnemies === 0 ? 1 : 0;
      if (aliveEnemies === 0 && this.shipPos.distanceTo(this.missionObjectivePos) < 42) {
        this.missionDoneFlag = true;
        this.slowMoTimer = 1.4;
        this.audio.playCockpitBeep(true);
        this.callbacks.onVictory();
      }
    }

    this.hudEmitTimer += rawDt;
    if (this.hudEmitTimer >= 0.06) {
      this.hudEmitTimer = 0;
      this.emitHud();
    }
  }

  private updateGroundedShip(dt: number): void {
    this.ship.setGearDeployed(1);
    this.ship.setThrust(0.08, this.elapsed);
    this.shipContactShadow.visible = true;
    this.ship.root.position.copy(this.shipPos);
    this.ship.root.rotation.set(0, this.shipYaw, 0);

    if (this.heldKeys.has('KeyW') || this.touchMoveY > 0.35) {
      if (MISSIONS[this.currentMissionIndex].environment === 'vespera_pad') {
        this.triggerLaunchSequence();
      } else {
        // Lift off from Aurelia-B surface
        this.playerMode = 'planetary_flight';
        this.shipVel.set(0, 14, -10);
        this.audio.playIgnition();
      }
    }
    void dt;
  }

  private updateLaunchSequence(dt: number): void {
    this.launchSequenceTimer += dt;
    const t = this.launchSequenceTimer;

    if (t < 1.8) {
      // Engine ignition vibration on landing pad
      this.ship.setThrust(t / 1.8, this.elapsed);
      this.engineTemp = 20 + t * 32;
      this.shakeIntensity = 0.08 + t * 0.08;
      this.ship.root.position.set(
        this.shipPos.x + (Math.random() - 0.5) * 0.06,
        this.shipPos.y,
        this.shipPos.z + (Math.random() - 0.5) * 0.06
      );
    } else if (t < 4.2) {
      // Slow vertical cinematic liftoff
      this.cutsceneLabel = 'ATMOSPHERIC ASCENT';
      const lift = (t - 1.8) * 18;
      this.shipPos.y += lift * dt;
      this.shipPitch = THREE.MathUtils.damp(this.shipPitch, 0.42, 2.2, dt);
      this.gearDeployed = THREE.MathUtils.damp(this.gearDeployed, 0, 2.5, dt);
      this.ship.setGearDeployed(this.gearDeployed);
      this.ship.setThrust(1.15, this.elapsed);
      this.shipContactShadow.visible = this.shipPos.y < 14;
      this.ship.root.position.copy(this.shipPos);
      this.ship.root.rotation.set(this.shipPitch, this.shipYaw, 0);
      this.spawnEngineTrail(dt, true);
    } else {
      // Hand full flight control to the player to fly through the clouds into space!
      this.cutsceneLabel = null;
      this.playerMode = 'planetary_flight';
      this.shipVel.set(0, 48, -68);
      this.showRadio('FLIGHT CONTROL: "Tower cleared! Climb through the cloud deck past 440m to breach orbit."', 6);
    }
  }

  private updateShipFlight(dt: number): void {
    const mission = MISSIONS[this.currentMissionIndex];
    const yawRate = 1.65;
    const pitchRate = 1.35;

    // Keyboard & touch steering
    if (this.heldKeys.has('KeyA') || this.heldKeys.has('ArrowLeft')) this.shipYaw += yawRate * dt;
    if (this.heldKeys.has('KeyD') || this.heldKeys.has('ArrowRight')) this.shipYaw -= yawRate * dt;
    if (this.heldKeys.has('ArrowUp')) this.shipPitch = THREE.MathUtils.clamp(this.shipPitch + pitchRate * dt, -1.25, 1.25);
    if (this.heldKeys.has('ArrowDown')) this.shipPitch = THREE.MathUtils.clamp(this.shipPitch - pitchRate * dt, -1.25, 1.25);

    if (Math.abs(this.touchMoveX) > 0.12) this.shipYaw -= this.touchMoveX * yawRate * 0.9 * dt;

    // Gentle cursor-position steering when mouse is not dragged
    if (!this.pointerDown && Math.abs(this.mouseNormX) > 0.22 && this.screen === 'playing') {
      this.shipYaw -= (this.mouseNormX - Math.sign(this.mouseNormX) * 0.22) * 0.85 * dt;
    }

    const forwardInput =
      (this.heldKeys.has('KeyW') ? 1 : 0) -
      (this.heldKeys.has('KeyS') ? 0.55 : 0) +
      (Math.abs(this.touchMoveY) > 0.12 ? this.touchMoveY : 0);

    const boosting = (this.heldKeys.has('ShiftLeft') || this.heldKeys.has('ShiftRight') || this.touchBoost) && this.fuel > 4;
    if (boosting) {
      this.fuel = Math.max(0, this.fuel - dt * 19);
      this.engineTemp = Math.min(100, this.engineTemp + dt * 26);
    }

    const thrustBase = 95 + (this.save.thrusterLevel - 1) * 18;
    const thrustMult = boosting ? 2.1 : 1.0;

    _e1.set(this.shipPitch, this.shipYaw, 0, 'YXZ');
    _q1.setFromEuler(_e1);
    _v1.set(0, 0, -1).applyQuaternion(_q1); // Forward dir

    const accel = Math.max(-0.4, forwardInput + 0.28) * thrustBase * thrustMult;
    this.shipVel.addScaledVector(_v1, accel * dt);

    // Vertical trim keys (Q/E or Space if in planetary flight)
    if (this.heldKeys.has('KeyQ')) this.shipVel.y -= 42 * dt;

    // Inertia damping
    this.shipVel.multiplyScalar(Math.exp(-1.15 * dt));
    this.shipPos.addScaledVector(this.shipVel, dt);

    // Visual banking roll into turns
    const turnInput =
      (this.heldKeys.has('KeyA') ? 1 : 0) - (this.heldKeys.has('KeyD') ? 1 : 0) - this.touchMoveX;
    this.shipRoll = THREE.MathUtils.damp(this.shipRoll, turnInput * 0.45, 5.5, dt);

    this.gearDeployed = THREE.MathUtils.damp(this.gearDeployed, this.playerMode === 'planetary_flight' && this.shipPos.y < 32 ? 1 : 0, 3, dt);
    this.ship.setGearDeployed(this.gearDeployed);
    this.shipContactShadow.visible = false;
    this.ship.setThrust(boosting ? 1.45 : THREE.MathUtils.clamp(0.35 + forwardInput * 0.7, 0.15, 1.05), this.elapsed);

    // Terrain collision on planets
    if (mission.environment === 'vespera_pad') {
      const gy = groundHeightAtVespera(this.shipPos.x, this.shipPos.z);
      if (this.shipPos.y < gy + 2) {
        this.shipPos.y = gy + 2;
        this.shipVel.y = Math.max(0, this.shipVel.y);
      }
      // Mission 1 orbit breach check!
      if (mission.id === 1 && !this.missionDoneFlag && this.shipPos.y >= 440) {
        this.objectiveProgress = 1;
        this.slowMoTimer = 1.0;
        this.audio.playCockpitBeep(true);
        this.completeCurrentMission();
      }
    } else if (mission.environment === 'aurelia_surface') {
      const gy = groundHeightAtAurelia(this.shipPos.x, this.shipPos.z);
      if (this.shipPos.y < gy + 2.2) {
        this.shipPos.y = gy + 2.2;
        this.shipVel.y = Math.max(0, this.shipVel.y);
      }
    }

    // Asteroid collision check in deep space
    if (mission.environment === 'deep_space') {
      for (const ast of this.world.asteroids) {
        const d = this.shipPos.distanceTo(ast.pos);
        if (d < ast.radius + 3.2) {
          _v2.subVectors(this.shipPos, ast.pos).normalize();
          this.shipPos.copy(ast.pos).addScaledVector(_v2, ast.radius + 3.6);
          this.shipVel.reflect(_v2).multiplyScalar(0.5);
          this.applyPlayerDamage(8);
          break;
        }
      }
    }

    this.ship.root.position.copy(this.shipPos);
    this.ship.root.rotation.set(this.shipPitch, this.shipYaw, this.shipRoll, 'YXZ');
    this.spawnEngineTrail(dt, boosting);
  }

  private updateOnFoot(dt: number): void {
    const moveF = (this.heldKeys.has('KeyW') ? 1 : 0) - (this.heldKeys.has('KeyS') ? 1 : 0) + this.touchMoveY;
    const moveR = (this.heldKeys.has('KeyD') ? 1 : 0) - (this.heldKeys.has('KeyA') ? 1 : 0) + this.touchMoveX;
    const sprint = this.heldKeys.has('ShiftLeft') || this.touchBoost ? 1.6 : 1.0;

    _v1.set(-Math.sin(this.footYaw), 0, -Math.cos(this.footYaw));
    _v2.set(Math.cos(this.footYaw), 0, -Math.sin(this.footYaw));

    _v3.set(0, 0, 0).addScaledVector(_v1, moveF).addScaledVector(_v2, moveR);
    if (_v3.lengthSq() > 0.01) _v3.normalize();

    const speed = 11.5 * sprint;
    this.footVel.x = THREE.MathUtils.damp(this.footVel.x, _v3.x * speed, 10, dt);
    this.footVel.z = THREE.MathUtils.damp(this.footVel.z, _v3.z * speed, 10, dt);

    // Gravity + Coyote Time
    if (this.footGrounded) {
      this.coyoteTimer = 0.14;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
      this.footVel.y -= 26 * dt;
    }

    this.footPos.addScaledVector(this.footVel, dt);
    this.footPos.x = THREE.MathUtils.clamp(this.footPos.x, -185, 185);
    this.footPos.z = THREE.MathUtils.clamp(this.footPos.z, -185, 185);

    const groundY = groundHeightAtAurelia(this.footPos.x, this.footPos.z);
    if (this.footPos.y <= groundY) {
      this.footPos.y = groundY;
      this.footVel.y = 0;
      this.footGrounded = true;
    } else {
      this.footGrounded = false;
    }

    const horizSpd = Math.hypot(this.footVel.x, this.footVel.z);
    if (this.footGrounded && horizSpd > 1.8) {
      this.footStepTimer += dt * (sprint > 1 ? 1.45 : 1.0);
      if (this.footStepTimer > 0.42) {
        this.footStepTimer = 0;
        this.audio.playFootstep();
      }
    }

    this.explorer.root.position.copy(this.footPos);
    this.explorer.root.rotation.y = this.footYaw;
    this.explorer.headPivot.rotation.x = this.footPitch * 0.6;
    this.explorer.weaponPivot.rotation.x = this.footPitch * 0.75;
    this.explorer.updateWalk(horizSpd, this.elapsed);
  }

  private updateWeaponsAndCombat(dt: number): void {
    if (this.reloadTimer > 0) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.rifleAmmo = this.maxRifleAmmo;
      }
    }

    if (this.weaponCooldown > 0) this.weaponCooldown -= dt;

    const firing =
      (this.heldKeys.has('Space') && this.playerMode !== 'on_foot' && this.playerMode !== 'grounded_ship') ||
      this.touchFire ||
      (this.pointerDown && this.screen === 'playing' && this.playerMode !== 'grounded_ship');

    if (firing && this.weaponCooldown <= 0 && this.playerMode !== 'grounded_ship' && this.playerMode !== 'launching') {
      if (this.playerMode === 'on_foot') {
        if (this.reloadTimer <= 0 && this.rifleAmmo > 0) {
          const spec = FOOT_WEAPONS[this.activeFootWeapon];
          this.weaponCooldown = spec.cooldown;
          this.rifleAmmo -= 1;
          if (this.rifleAmmo === 0) this.triggerReload();

          this.explorer.muzzle.getWorldPosition(_v1);
          _e1.set(this.footPitch, this.footYaw, 0, 'YXZ');
          _q1.setFromEuler(_e1);
          _v2.set(0, 0, -1).applyQuaternion(_q1).normalize();
          this.spawnProjectile(_v1, _v2.multiplyScalar(spec.speed), spec.damage * (1 + (this.save.weaponLevel - 1) * 0.15), true, null, this.activeFootWeapon === 'precision_laser');
          this.audio.playShoot(this.activeFootWeapon === 'precision_laser' ? 'laser' : this.activeFootWeapon === 'plasma_blaster' ? 'plasma' : 'rifle');
        }
      } else if (this.weaponHeat < 95) {
        const spec = SHIP_WEAPONS[this.activeShipWeapon];
        if (this.activeShipWeapon === 'seeker_missile' && this.missiles <= 0) {
          this.activeShipWeapon = 'autocannon';
        } else {
          this.weaponCooldown = spec.cooldown;
          this.weaponHeat = Math.min(100, this.weaponHeat + spec.heatPerShot);
          if (this.activeShipWeapon === 'seeker_missile') this.missiles -= 1;

          _e1.set(this.shipPitch, this.shipYaw, this.shipRoll, 'YXZ');
          _q1.setFromEuler(_e1);
          _v3.set(0, 0, -1).applyQuaternion(_q1).normalize();

          const lockTarget = this.activeShipWeapon === 'seeker_missile' ? this.findBestTarget() : null;
          this.ship.muzzleLeft.getWorldPosition(_v1);
          this.ship.muzzleRight.getWorldPosition(_v2);
          const dmg = spec.damage * (1 + (this.save.weaponLevel - 1) * 0.15);

          if (this.activeShipWeapon === 'seeker_missile') {
            this.spawnProjectile(_v1, _v3.clone().multiplyScalar(spec.speed), dmg, true, lockTarget, false);
            this.audio.playShoot('missile');
          } else {
            this.spawnProjectile(_v1, _v3.clone().multiplyScalar(spec.speed), dmg, true, null, this.activeShipWeapon === 'plasma_lance');
            this.spawnProjectile(_v2, _v3.clone().multiplyScalar(spec.speed), dmg, true, null, this.activeShipWeapon === 'plasma_lance');
            this.audio.playShoot(this.activeShipWeapon === 'plasma_lance' ? 'plasma' : 'autocannon');
          }
        }
      }
    }

    // Update projectiles & collisions
    const playerPos = this.playerMode === 'on_foot' ? this.footPos : this.shipPos;
    for (const p of this.projectiles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }

      if (p.homingTarget && p.homingTarget.alive) {
        _v1.subVectors(p.homingTarget.pos, p.pos).normalize();
        const spd = p.vel.length();
        p.vel.lerp(_v1.multiplyScalar(spd), Math.min(1, dt * 6));
      }

      p.pos.addScaledVector(p.vel, dt);
      p.mesh.position.copy(p.pos);
      if (p.vel.lengthSq() > 0.1) {
        _v1.copy(p.pos).add(p.vel);
        p.mesh.lookAt(_v1);
      }

      if (p.fromPlayer) {
        for (const e of this.enemies) {
          if (!e.alive) continue;
          const hitCenterY = e.isGround ? e.pos.y + e.radius * 0.9 : e.pos.y;
          _v2.set(e.pos.x, hitCenterY, e.pos.z);
          if (p.pos.distanceTo(_v2) <= e.radius + 1.4) {
            p.active = false;
            p.mesh.visible = false;
            this.damageEnemy(e, p.damage, p.pos);
            break;
          }
        }
      } else {
        const pHitRadius = this.playerMode === 'on_foot' ? 1.5 : 4.2;
        _v2.copy(playerPos);
        if (this.playerMode === 'on_foot') _v2.y += 1.0;
        if (p.pos.distanceTo(_v2) <= pHitRadius) {
          p.active = false;
          p.mesh.visible = false;
          this.applyPlayerDamage(p.damage);
        }
      }
    }
  }

  private spawnProjectile(
    origin: THREE.Vector3,
    vel: THREE.Vector3,
    damage: number,
    fromPlayer: boolean,
    homingTarget: EnemyEntity | null,
    isBeamBolt: boolean
  ): void {
    const slot = this.projectiles.find((p) => !p.active);
    if (!slot) return;
    slot.active = true;
    slot.life = fromPlayer ? 2.4 : 3.2;
    slot.pos.copy(origin);
    slot.vel.copy(vel);
    slot.damage = damage;
    slot.fromPlayer = fromPlayer;
    slot.homingTarget = homingTarget;
    slot.mesh.geometry = isBeamBolt ? this.projLaserGeo : fromPlayer ? this.projPlayerGeo : this.projEnemyGeo;
    slot.mesh.material = fromPlayer ? (isBeamBolt ? this.projPlasmaMat : this.projPlayerMat) : this.projEnemyMat;
    slot.mesh.position.copy(origin);
    slot.mesh.visible = true;
  }

  private damageEnemy(enemy: EnemyEntity, dmg: number, hitPos: THREE.Vector3): void {
    enemy.health -= dmg;
    enemy.hitFlash = 0.12;
    this.hitMarkerTimer = 0.16;
    this.audio.playHit();
    this.spawnParticleBurst(hitPos, 7, 0xd4a56a);

    if (enemy.health <= 0 && enemy.alive) {
      enemy.alive = false;
      this.scene.remove(enemy.instance.group);
      this.audio.playExplosion(enemy.isBoss);
      this.spawnParticleBurst(enemy.pos, enemy.isBoss ? 48 : 22, 0xc78942);
      this.spawnShockwave(enemy.pos, enemy.isBoss ? 48 : 18);
      this.hitstopTimer = enemy.isBoss ? 0.075 : 0.04;
      this.shakeIntensity = Math.max(this.shakeIntensity, enemy.isBoss ? 1.2 : 0.45);

      const mission = MISSIONS[this.currentMissionIndex];
      if (mission.objective.type === 'destroy' || mission.objective.type === 'boss') {
        if (enemy.isBoss) {
          this.objectiveProgress = this.objectiveTarget;
          this.slowMoTimer = 1.3;
          this.completeCurrentMission();
        } else if (mission.id !== 10) {
          this.objectiveProgress += 1;
          if (this.objectiveProgress >= this.objectiveTarget) {
            this.completeCurrentMission();
          }
        }
      }
    }
  }

  private applyPlayerDamage(dmg: number): void {
    this.shieldRegenDelay = 3.5;
    this.shakeIntensity = Math.max(this.shakeIntensity, 0.35);
    this.audio.playHit();

    if (this.shield > 0) {
      this.ship.triggerShieldHit();
      const absorb = Math.min(this.shield, dmg);
      this.shield -= absorb;
      dmg -= absorb;
    }
    if (dmg > 0) {
      this.hull = Math.max(0, this.hull - dmg);
      if (this.hull <= 0) {
        this.audio.playExplosion(true);
        this.callbacks.onGameOver('CRITICAL HULL FAILURE');
      }
    }
  }

  private updateEnemies(dt: number): void {
    const playerPos = this.playerMode === 'on_foot' ? this.footPos : this.shipPos;

    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt);

      const dist = e.pos.distanceTo(playerPos);
      const engageRange = e.isGround ? 140 : 480;

      if (dist < engageRange) {
        _v1.subVectors(playerPos, e.pos);
        if (e.isGround) _v1.y = 0;
        const horizDist = _v1.length();
        if (horizDist > 0.01) _v1.divideScalar(horizDist);

        // Orbit or close distance
        const idealDist = e.isBoss ? 28 : e.isGround ? 14 : 65;
        if (horizDist > idealDist) {
          e.vel.lerp(_v1.clone().multiplyScalar(e.speed), dt * 2.5);
        } else {
          // Strafe tangentially
          _v2.set(-_v1.z, 0, _v1.x).multiplyScalar(e.speed * 0.75);
          e.vel.lerp(_v2, dt * 2.5);
        }

        e.pos.addScaledVector(e.vel, dt);
        if (e.isGround) {
          e.pos.y = groundHeightAtAurelia(e.pos.x, e.pos.z);
        }

        e.instance.group.position.copy(e.pos);
        _v3.copy(playerPos);
        if (e.isGround) _v3.y = e.pos.y;
        e.instance.group.lookAt(_v3);

        // Telegraph & Attack
        e.attackCooldown -= dt;
        if (e.attackCooldown < 0.55 && e.attackCooldown > 0) {
          e.windup = 1 - e.attackCooldown / 0.55;
        } else if (e.attackCooldown <= 0) {
          e.windup = 0;
          e.attackCooldown = e.isBoss ? 1.35 : 2.1 + Math.random() * 1.1;
          const fireOrigin = e.pos.clone();
          if (e.isGround) fireOrigin.y += e.radius * 0.9;
          const aimTarget = playerPos.clone();
          if (this.playerMode === 'on_foot') aimTarget.y += 1.0;
          _v4.subVectors(aimTarget, fireOrigin).normalize();
          const projSpd = e.isGround ? 58 : 145;
          const dmg = e.isBoss ? 24 : e.isGround ? 11 : 14;
          e.instance.triggerAttackAnim();
          this.spawnProjectile(fireOrigin, _v4.multiplyScalar(projSpd), dmg, false, null, false);
          if (e.isBoss || Math.random() < 0.25) {
            this.audio.playAlienCry(e.isBoss);
          }
        }
      }

      e.instance.animate(dt, e.hitFlash, e.windup);
    }
  }

  private spawnEngineTrail(dt: number, boosting: boolean): void {
    if (this.settings.quality === 'low') return;
    this.engineTrailTimer += dt;
    const interval = boosting ? 0.025 : 0.06;
    if (this.engineTrailTimer < interval) return;
    this.engineTrailTimer = 0;

    for (const plume of this.ship.thrusterPlumes) {
      const slot = this.particles.find((p) => !p.active);
      if (!slot) break;
      plume.getWorldPosition(_v1);
      slot.active = true;
      slot.maxLife = boosting ? 0.32 : 0.22;
      slot.life = slot.maxLife;
      slot.scale0 = boosting ? 0.55 : 0.35;
      slot.mesh.position.copy(_v1);
      (slot.mesh.material as THREE.MeshBasicMaterial).color.setHex(boosting ? 0xe5c48e : 0xb88b52);
      slot.vel.set((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3);
      slot.mesh.visible = true;
    }
  }

  private spawnShockwave(pos: THREE.Vector3, maxScale: number): void {
    const slot = this.shockwaves.find((s) => !s.active);
    if (!slot) return;
    slot.active = true;
    slot.maxLife = maxScale > 30 ? 0.85 : 0.55;
    slot.life = slot.maxLife;
    slot.maxScale = maxScale;
    slot.sprite.position.copy(pos);
    slot.sprite.scale.set(2, 2, 1);
    slot.sprite.material.opacity = 0.9;
    slot.sprite.visible = true;
  }

  private spawnParticleBurst(pos: THREE.Vector3, count: number, colorHex: number): void {
    let spawned = 0;
    for (const p of this.particles) {
      if (p.active) continue;
      p.active = true;
      p.maxLife = 0.45 + Math.random() * 0.55;
      p.life = p.maxLife;
      p.scale0 = 0.6 + Math.random() * 1.4;
      p.mesh.position.copy(pos);
      (p.mesh.material as THREE.MeshBasicMaterial).color.setHex(colorHex);
      p.vel.set((Math.random() - 0.5) * 32, (Math.random() - 0.5) * 32, (Math.random() - 0.5) * 32);
      p.mesh.visible = true;
      spawned++;
      if (spawned >= count) break;
    }
  }

  private updateParticles(dt: number): void {
    for (const p of this.particles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      p.mesh.position.addScaledVector(p.vel, dt);
      const t = p.life / p.maxLife;
      p.mesh.scale.setScalar(p.scale0 * t);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = t;
    }

    for (const sw of this.shockwaves) {
      if (!sw.active) continue;
      sw.life -= dt;
      if (sw.life <= 0) {
        sw.active = false;
        sw.sprite.visible = false;
        continue;
      }
      const prog = 1 - sw.life / sw.maxLife;
      const sc = 2 + sw.maxScale * Math.pow(prog, 0.7);
      sw.sprite.scale.set(sc, sc, 1);
      sw.sprite.material.opacity = (1 - prog) * 0.85;
    }
  }

  private updateCamera(dt: number): void {
    if (this.shakeIntensity > 0) {
      this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 2.2);
    }
    const shakeX = (Math.random() - 0.5) * this.shakeIntensity;
    const shakeY = (Math.random() - 0.5) * this.shakeIntensity;

    if (this.playerMode === 'on_foot') {
      _e1.set(this.footPitch, this.footYaw, 0, 'YXZ');
      _q1.setFromEuler(_e1);
      // Over-the-shoulder tactical explorer camera
      _v1.set(0.75, 2.05, 3.6).applyQuaternion(_q1).add(this.footPos);
      _v2.set(0, 1.55, -14).applyQuaternion(_q1).add(this.footPos);
      this.currentCameraPos.lerp(_v1, 1 - Math.exp(-14 * dt));
      this.currentCameraLook.lerp(_v2, 1 - Math.exp(-16 * dt));
      this.camera.position.set(this.currentCameraPos.x + shakeX, this.currentCameraPos.y + shakeY, this.currentCameraPos.z);
      this.camera.lookAt(this.currentCameraLook);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 60, 6, dt);
      this.camera.updateProjectionMatrix();
      return;
    }

    _e1.set(this.shipPitch, this.shipYaw, this.shipRoll * 0.45, 'YXZ');
    _q1.setFromEuler(_e1);

    if (this.cameraMode === 'cockpit' && this.playerMode !== 'launching') {
      this.ship.cockpitCameraAnchor.getWorldPosition(_v1);
      this.camera.position.set(_v1.x + shakeX * 0.25, _v1.y + shakeY * 0.25, _v1.z);
      _v2.set(0, 0, -40).applyQuaternion(_q1).add(_v1);
      this.camera.lookAt(_v2);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 68, 6, dt);
      this.camera.updateProjectionMatrix();
      return;
    }

    if (this.cameraMode === 'cinematic' || this.playerMode === 'launching') {
      // Dramatic low-angle tracking shot
      const offset = this.playerMode === 'launching' ? _v3.set(7.5, 2.2, 15.5) : _v3.set(11, 4.5, 18);
      offset.applyQuaternion(_q1).add(this.shipPos);
      this.currentCameraPos.lerp(offset, 1 - Math.exp(-4.5 * dt));
      _v2.set(0, 1.5, -6).applyQuaternion(_q1).add(this.shipPos);
      this.currentCameraLook.lerp(_v2, 1 - Math.exp(-6 * dt));
    } else {
      // Responsive Third-Person Flight Camera
      const boostFov = this.heldKeys.has('ShiftLeft') || this.touchBoost ? 72 : 62;
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, boostFov, 5, dt);
      this.camera.updateProjectionMatrix();

      _v1.set(0, 4.6, 15.5).applyQuaternion(_q1).add(this.shipPos);
      _v2.set(0, 1.2, -32).applyQuaternion(_q1).add(this.shipPos);
      this.currentCameraPos.lerp(_v1, 1 - Math.exp(-9.5 * dt));
      this.currentCameraLook.lerp(_v2, 1 - Math.exp(-12 * dt));
    }

    this.camera.position.set(this.currentCameraPos.x + shakeX, this.currentCameraPos.y + shakeY, this.currentCameraPos.z);
    this.camera.lookAt(this.currentCameraLook);
  }

  private findBestTarget(): EnemyEntity | null {
    const origin = this.playerMode === 'on_foot' ? this.footPos : this.shipPos;
    let best: EnemyEntity | null = null;
    let bestDist = Infinity;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = e.pos.distanceTo(origin);
      if (d < bestDist) {
        bestDist = d;
        best = e;
      }
    }
    return best;
  }

  private completeCurrentMission(): void {
    if (this.missionDoneFlag) return;
    this.missionDoneFlag = true;
    const mission = MISSIONS[this.currentMissionIndex];
    this.showRadio(mission.radioComplete, 7.5);
    this.audio.playCockpitBeep(true);
    this.callbacks.onMissionComplete(mission.id, mission.rewardUpgrade);
  }

  private projectToScreen(worldPos: THREE.Vector3): { x: number; y: number; visible: boolean } {
    _v1.copy(worldPos).project(this.camera);
    const visible = _v1.z > -1 && _v1.z < 1 && Math.abs(_v1.x) <= 1.05 && Math.abs(_v1.y) <= 1.05;
    return {
      x: ((_v1.x + 1) / 2) * 100,
      y: ((-_v1.y + 1) / 2) * 100,
      visible,
    };
  }

  private emitHud(): void {
    const mission = MISSIONS[this.currentMissionIndex];
    const activePos = this.playerMode === 'on_foot' ? this.footPos : this.shipPos;
    const activeYaw = this.playerMode === 'on_foot' ? this.footYaw : this.shipYaw;

    // Contextual interact prompt
    let interactPrompt: string | null = null;
    const canLaunch = this.playerMode === 'grounded_ship' && mission.environment === 'vespera_pad';
    const canLand =
      this.playerMode === 'planetary_flight' &&
      mission.environment === 'aurelia_surface' &&
      this.shipPos.y - groundHeightAtAurelia(this.shipPos.x, this.shipPos.z) < 28 &&
      Math.hypot(this.shipPos.x, this.shipPos.z) < 42;
    const canDisembark = this.playerMode === 'grounded_ship' && mission.environment === 'aurelia_surface';
    const canBoard = this.playerMode === 'on_foot' && this.footPos.distanceTo(this.shipPos) < 16;

    if (canLaunch) interactPrompt = 'Press [W] or [Space] to Launch';
    else if (canLand) interactPrompt = 'Press [F] to Land at Beacon';
    else if (canDisembark) interactPrompt = 'Press [F] to Disembark';
    else if (canBoard) interactPrompt = 'Press [F] to Board Vanguard-IX';
    else if (mission.id === 3 && this.shipPos.distanceTo(this.world.scanTargets[0].pos) < this.world.scanTargets[0].radius) {
      interactPrompt = 'Press [E] to Scan Kaelen-B Signal';
    } else if (mission.id === 4 && this.shipPos.distanceTo(this.world.scanTargets[1].pos) < this.world.scanTargets[1].radius) {
      interactPrompt = 'Press [E] to Recover Station IX Black-Box';
    } else if (mission.id === 8 && this.playerMode === 'on_foot') {
      const nearMono = this.world.monoliths.find((m) => !m.scanned && this.footPos.distanceTo(m.pos) < 11);
      if (nearMono) interactPrompt = 'Press [E] to Scan Ancient Monolith';
    }

    // Radar Blips (relative to player yaw)
    const radarRange = this.playerMode === 'on_foot' ? 140 : 480;
    const cosY = Math.cos(activeYaw);
    const sinY = Math.sin(activeYaw);
    const toRadar = (target: THREE.Vector3, id: string, kind: RadarBlip['kind']): RadarBlip => {
      const rx = target.x - activePos.x;
      const rz = target.z - activePos.z;
      const lx = rx * cosY - rz * sinY;
      const lz = rx * sinY + rz * cosY;
      const nx = THREE.MathUtils.clamp(lx / radarRange, -1, 1);
      const nz = THREE.MathUtils.clamp(lz / radarRange, -1, 1);
      return { id, dx: nx, dz: nz, kind };
    };

    const radarBlips: RadarBlip[] = [toRadar(this.missionObjectivePos, 'obj', 'objective')];
    for (const e of this.enemies) {
      if (!e.alive) continue;
      radarBlips.push(toRadar(e.pos, e.id, e.isBoss ? 'boss' : 'enemy'));
    }

    const best = this.findBestTarget();
    let lockedTarget: HudSnapshot['lockedTarget'] = null;
    if (best) {
      _v4.copy(best.pos);
      if (best.isGround) _v4.y += best.radius;
      const proj = this.projectToScreen(_v4);
      lockedTarget = {
        name: best.name,
        archetype: best.archetype,
        health: Math.ceil(best.health),
        maxHealth: best.maxHealth,
        distance: Math.round(best.pos.distanceTo(activePos)),
        screenX: proj.x,
        screenY: proj.y,
        visible: proj.visible,
      };
    }

    const boss = this.enemies.find((e) => e.alive && e.isBoss);
    const objDist = Math.round(activePos.distanceTo(this.missionObjectivePos));

    this.callbacks.onHudUpdate({
      missionId: mission.id,
      missionTitle: mission.title,
      sectorName: mission.sectorName,
      objectiveLabel: mission.objective.label,
      objectiveProgress: this.objectiveProgress,
      objectiveTarget: this.objectiveTarget,
      playerMode: this.playerMode,
      cameraMode: this.cameraMode,
      hull: Math.ceil(this.hull),
      maxHull: this.maxHull,
      shield: Math.ceil(this.shield),
      maxShield: this.maxShield,
      engineTemp: Math.round(this.engineTemp),
      fuel: Math.round(this.fuel),
      speed: Math.round(this.playerMode === 'on_foot' ? this.footVel.length() : this.shipVel.length()),
      altitude: Math.max(0, Math.round(activePos.y)),
      activeShipWeapon: this.activeShipWeapon,
      activeFootWeapon: this.activeFootWeapon,
      weaponHeat: Math.round(this.weaponHeat),
      missiles: this.missiles,
      maxMissiles: this.maxMissiles,
      rifleAmmo: this.rifleAmmo,
      maxRifleAmmo: this.maxRifleAmmo,
      reloading: this.reloadTimer > 0,
      canLaunch,
      canLand,
      canDisembark,
      canBoard,
      interactPrompt,
      radioMessage: this.radioMessage,
      cutsceneLabel: this.cutsceneLabel,
      radarBlips,
      lockedTarget,
      bossTarget: boss ? { name: boss.name, health: Math.ceil(boss.health), maxHealth: boss.maxHealth } : null,
      objectiveDistance: objDist,
      objectiveScreenPos: this.projectToScreen(this.missionObjectivePos),
      unlockedUpgrades: this.save.unlockedUpgrades,
      hitMarkerTimer: this.hitMarkerTimer,
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.cleanupListeners();
    this.audio.dispose();
    this.world?.dispose();
    this.assetLoader?.dispose();
    this.postProcessing?.dispose();
    this.textures.dispose();
    this.projPlayerGeo.dispose();
    this.projLaserGeo.dispose();
    this.projEnemyGeo.dispose();
    this.projPlayerMat.dispose();
    this.projPlasmaMat.dispose();
    this.projEnemyMat.dispose();
    this.particleGeo.dispose();
    for (const sw of this.shockwaves) sw.sprite.material.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
