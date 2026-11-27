export type GameScreen =
  | 'title'
  | 'playing'
  | 'paused'
  | 'hangar'
  | 'gameover'
  | 'victory';

export type PlayerMode =
  | 'grounded_ship'
  | 'launching'
  | 'space_flight'
  | 'planetary_flight'
  | 'on_foot';

export type CameraMode =
  | 'third_person'
  | 'cockpit'
  | 'cinematic'
  | 'on_foot';

export type ShipWeaponId = 'autocannon' | 'plasma_lance' | 'seeker_missile';
export type FootWeaponId = 'energy_rifle' | 'precision_laser' | 'plasma_blaster';

export type EnemyArchetype =
  | 'skitterer'
  | 'manta_wraith'
  | 'obsidian_sentinel'
  | 'goliath_stalker'
  | 'vesperid_interceptor'
  | 'abyssal_leviathan';

export interface WeaponSpec {
  id: string;
  name: string;
  damage: number;
  cooldown: number;
  speed: number;
  heatPerShot: number;
  ammoMax: number;
  description: string;
}

export interface MissionObjective {
  id: string;
  label: string;
  type: 'launch' | 'reach' | 'scan' | 'destroy' | 'land' | 'disembark' | 'boss';
  targetCount: number;
}

export interface MissionDef {
  id: number;
  title: string;
  sectorName: string;
  briefing: string;
  radioIntro: string;
  radioComplete: string;
  environment: 'vespera_pad' | 'deep_space' | 'aurelia_surface' | 'event_horizon';
  objective: MissionObjective;
  rewardUpgrade: string;
}

export interface RadarBlip {
  id: string;
  dx: number; // normalized -1..1 in local horizontal plane
  dz: number; // normalized -1..1
  kind: 'objective' | 'enemy' | 'boss' | 'station' | 'planet';
}

export interface EnemyHudTarget {
  name: string;
  archetype: EnemyArchetype;
  health: number;
  maxHealth: number;
  distance: number;
  screenX: number;
  screenY: number;
  visible: boolean;
}

export interface HudSnapshot {
  missionId: number;
  missionTitle: string;
  sectorName: string;
  objectiveLabel: string;
  objectiveProgress: number;
  objectiveTarget: number;
  playerMode: PlayerMode;
  cameraMode: CameraMode;
  hull: number;
  maxHull: number;
  shield: number;
  maxShield: number;
  engineTemp: number; // 0..100
  fuel: number; // 0..100
  speed: number; // m/s or km/s scaled
  altitude: number;
  activeShipWeapon: ShipWeaponId;
  activeFootWeapon: FootWeaponId;
  weaponHeat: number; // 0..100
  missiles: number;
  maxMissiles: number;
  rifleAmmo: number;
  maxRifleAmmo: number;
  reloading: boolean;
  canLaunch: boolean;
  canLand: boolean;
  canDisembark: boolean;
  canBoard: boolean;
  interactPrompt: string | null;
  radioMessage: string | null;
  cutsceneLabel: string | null;
  radarBlips: RadarBlip[];
  lockedTarget: EnemyHudTarget | null;
  bossTarget: { name: string; health: number; maxHealth: number } | null;
  objectiveDistance: number;
  objectiveScreenPos: { x: number; y: number; visible: boolean } | null;
  unlockedUpgrades: string[];
  hitMarkerTimer: number;
}

export type QualityLevel = 'high' | 'medium' | 'low';

export interface AssetErrorInfo {
  id: string;
  path: string;
  expectedFormat: string;
  message: string;
}

export interface LoadingProgress {
  loaded: number;
  total: number;
  percent: number;
  currentAsset: string;
  ready: boolean;
  errors: AssetErrorInfo[];
}

export interface GameSettings {
  masterVolume: number;
  musicVolume: number;
  sfxVolume: number;
  muted: boolean;
  mouseSensitivity: number;
  invertY: boolean;
  touchControls: 'auto' | 'on' | 'off';
  filmGrain: boolean;
  quality: QualityLevel;
}

export interface SaveProgress {
  highestMissionUnlocked: number;
  currentMission: number;
  unlockedUpgrades: string[];
  shipHullLevel: number;
  weaponLevel: number;
  thrusterLevel: number;
}
