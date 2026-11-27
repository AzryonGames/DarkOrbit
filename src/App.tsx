import { useCallback, useEffect, useRef, useState } from 'react';
import { GameHud } from './components/GameHud';
import { HangarCanvas } from './components/HangarCanvas';
import { LoadingScreen } from './components/LoadingScreen';
import { Menus } from './components/Menus';
import { TouchControls } from './components/TouchControls';
import { GameEngine } from './engine/GameEngine';
import { GameScreen, GameSettings, HudSnapshot, LoadingProgress, SaveProgress } from './types/game';

const SAVE_KEY = 'dark_orbit_save_v1';
const SETTINGS_KEY = 'dark_orbit_settings_v1';

const DEFAULT_SETTINGS: GameSettings = {
  masterVolume: 0.75,
  musicVolume: 0.7,
  sfxVolume: 0.85,
  muted: false,
  mouseSensitivity: 1.0,
  invertY: false,
  touchControls: 'auto',
  filmGrain: true,
  quality: 'high',
};

const DEFAULT_SAVE: SaveProgress = {
  highestMissionUnlocked: 1,
  currentMission: 1,
  unlockedUpgrades: [],
  shipHullLevel: 1,
  weaponLevel: 1,
  thrusterLevel: 1,
};

function loadSave(): SaveProgress {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) return { ...DEFAULT_SAVE, ...JSON.parse(raw) };
  } catch {
    // ignore storage errors
  }
  return DEFAULT_SAVE;
}

function loadSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    // ignore storage errors
  }
  return DEFAULT_SETTINGS;
}

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);

  const [screen, setScreen] = useState<GameScreen>('title');
  const screenRef = useRef<GameScreen>('title');
  const [settings, setSettings] = useState<GameSettings>(loadSettings);
  const [save, setSave] = useState<SaveProgress>(loadSave);
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [completedMissionInfo, setCompletedMissionInfo] = useState<{ id: number; reward: string } | null>(null);
  const [gameOverReason, setGameOverReason] = useState('');
  const [hangarCockpit, setHangarCockpit] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [isTouchDevice, setIsTouchDevice] = useState(false);
  const [loadingProgress, setLoadingProgress] = useState<LoadingProgress>({
    loaded: 0,
    total: 1,
    percent: 0,
    currentAsset: 'Initializing engine...',
    ready: false,
    errors: [],
  });
  const [dismissedLoadingErrors, setDismissedLoadingErrors] = useState(false);

  const updateScreen = useCallback((next: GameScreen) => {
    screenRef.current = next;
    setScreen(next);
    engineRef.current?.setScreen(next);
  }, []);

  useEffect(() => {
    setIsTouchDevice('ontouchstart' in window || navigator.maxTouchPoints > 0);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(save));
    } catch {
      // ignore
    }
    engineRef.current?.updateSave(save);
  }, [save]);

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // ignore
    }
    engineRef.current?.updateSettings(settings);
  }, [settings]);

  // Mount isolated WebGL Engine once
  useEffect(() => {
    const el = canvasMountRef.current;
    if (!el) return;

    const engine = new GameEngine(el, settings, save, {
      onHudUpdate: (snapshot) => setHud(snapshot),
      onMissionComplete: (missionId, reward) => {
        setCompletedMissionInfo({ id: missionId, reward });
        setSave((prev) => ({
          ...prev,
          highestMissionUnlocked: Math.max(prev.highestMissionUnlocked, Math.min(10, missionId + 1)),
          currentMission: Math.min(10, missionId + 1),
          unlockedUpgrades: prev.unlockedUpgrades.includes(reward)
            ? prev.unlockedUpgrades
            : [...prev.unlockedUpgrades, reward],
        }));
        updateScreen('paused');
      },
      onGameOver: (reason) => {
        setGameOverReason(reason);
        updateScreen('gameover');
      },
      onVictory: () => {
        setSave((prev) => ({
          ...prev,
          highestMissionUnlocked: 10,
          unlockedUpgrades: prev.unlockedUpgrades.includes('Vanguard Explorer Distinction')
            ? prev.unlockedUpgrades
            : [...prev.unlockedUpgrades, 'Vanguard Explorer Distinction'],
        }));
        updateScreen('victory');
      },
      onPauseToggle: () => {
        if (screenRef.current === 'playing') {
          setCompletedMissionInfo(null);
          updateScreen('paused');
        } else if (screenRef.current === 'paused') {
          setCompletedMissionInfo(null);
          updateScreen('playing');
        }
      },
      onContextLost: (lost) => setContextLost(lost),
      onLoadingProgress: (progress) => setLoadingProgress(progress),
    });

    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleStartMission = (missionId: number) => {
    setCompletedMissionInfo(null);
    setGameOverReason('');
    setSave((prev) => ({ ...prev, currentMission: missionId }));
    screenRef.current = 'playing';
    setScreen('playing');
    engineRef.current?.startMission(missionId);
  };

  const handleUpgradeShip = (part: 'hull' | 'weapon' | 'thruster') => {
    engineRef.current?.audio.playCockpitBeep(true);
    setSave((prev) => ({
      ...prev,
      shipHullLevel: part === 'hull' ? Math.min(4, prev.shipHullLevel + 1) : prev.shipHullLevel,
      weaponLevel: part === 'weapon' ? Math.min(4, prev.weaponLevel + 1) : prev.weaponLevel,
      thrusterLevel: part === 'thruster' ? Math.min(4, prev.thrusterLevel + 1) : prev.thrusterLevel,
    }));
  };

  const showTouch =
    screen === 'playing' &&
    (settings.touchControls === 'on' || (settings.touchControls === 'auto' && isTouchDevice));

  const showLoading =
    !loadingProgress.ready || (loadingProgress.errors.length > 0 && !dismissedLoadingErrors);

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#09090B]">
      {/* Isolated WebGL Mount Container */}
      <div
        ref={canvasMountRef}
        className={screen === 'hangar' ? 'fixed inset-0 w-full h-full hidden' : 'fixed inset-0 w-full h-full'}
      />

      {/* Dedicated React Three Fiber Hangar Inspection View */}
      {screen === 'hangar' && !showLoading && (
        <HangarCanvas
          cockpitView={hangarCockpit}
          quality={settings.quality}
          thrusterLevel={save.thrusterLevel}
        />
      )}

      {/* Asset Preloader & Diagnostic Error Screen */}
      <LoadingScreen
        progress={loadingProgress}
        visible={showLoading}
        onRetry={() => {
          setDismissedLoadingErrors(false);
          void engineRef.current?.retryLoadAssets();
        }}
        onContinueWithErrors={() => setDismissedLoadingErrors(true)}
      />

      {/* Subtle Film Grain Overlay */}
      {settings.filmGrain && <div className="fixed inset-0 z-10 film-grain-overlay" />}

      {/* WebGL Context Lost Fallback */}
      {contextLost && (
        <div className="fixed inset-0 z-50 bg-[#09090B]/95 flex flex-col items-center justify-center p-6 text-center">
          <h2 className="font-display text-2xl text-[#EAE6DF]">Graphics Context Interrupted</h2>
          <p className="text-xs text-[#9EA3AA] mt-2">
            WebGL rendering paused by browser resource manager. Reload to restore flight systems.
          </p>
          <button
            onClick={() => window.location.reload()}
            className="mt-4 px-5 py-2 bg-[#D4A56A] text-[#09090B] text-xs font-semibold uppercase tracking-wider"
          >
            Reload Simulation
          </button>
        </div>
      )}

      {/* Active Gameplay HUD */}
      {screen === 'playing' && hud && (
        <GameHud
          hud={hud}
          muted={settings.muted}
          onToggleMute={() => setSettings((s) => ({ ...s, muted: !s.muted }))}
          onPause={() => {
            setCompletedMissionInfo(null);
            updateScreen('paused');
          }}
          onCycleCamera={() => engineRef.current?.cycleCamera()}
          onSelectWeapon={(slot) => engineRef.current?.selectWeaponSlot(slot)}
          onInteract={() => engineRef.current?.handleInteract()}
          onToggleBoard={() => engineRef.current?.handleToggleBoardOrLand()}
          onLaunch={() => engineRef.current?.triggerLaunchSequence()}
        />
      )}

      {/* Responsive Mobile Touch Controls */}
      {showTouch && hud && (
        <TouchControls
          hud={hud}
          onMove={(x, y) => engineRef.current?.setTouchMove(x, y)}
          onLook={(dx, dy) => engineRef.current?.setTouchLook(dx, dy)}
          onFire={(active) => engineRef.current?.setTouchFire(active)}
          onBoost={(active) => engineRef.current?.setTouchBoost(active)}
          onInteract={() => engineRef.current?.handleInteract()}
          onToggleBoard={() => engineRef.current?.handleToggleBoardOrLand()}
          onCycleCamera={() => engineRef.current?.cycleCamera()}
          onSwitchWeapon={() => {
            const nextSlot = hud.playerMode === 'on_foot'
              ? (['energy_rifle', 'precision_laser', 'plasma_blaster'].indexOf(hud.activeFootWeapon) + 1) % 3
              : (['autocannon', 'plasma_lance', 'seeker_missile'].indexOf(hud.activeShipWeapon) + 1) % 3;
            engineRef.current?.selectWeaponSlot(nextSlot);
          }}
        />
      )}

      {/* Title, Mission Select, Hangar, Pause, Victory & Game Over Menus */}
      <Menus
        screen={screen}
        save={save}
        settings={settings}
        completedMissionInfo={completedMissionInfo}
        gameOverReason={gameOverReason}
        hangarCockpit={hangarCockpit}
        onContinue={() => handleStartMission(save.currentMission)}
        onNewGame={() => {
          setSave(DEFAULT_SAVE);
          handleStartMission(1);
        }}
        onSelectMission={(id) => handleStartMission(id)}
        onOpenHangar={() => {
          setHangarCockpit(false);
          engineRef.current?.setHangarView(false);
          updateScreen('hangar');
        }}
        onToggleHangarView={(cockpit) => {
          setHangarCockpit(cockpit);
          engineRef.current?.setHangarView(cockpit);
        }}
        onBackToTitle={() => {
          setCompletedMissionInfo(null);
          updateScreen('title');
        }}
        onResume={() => {
          setCompletedMissionInfo(null);
          updateScreen('playing');
        }}
        onRestartMission={() => handleStartMission(hud?.missionId ?? save.currentMission)}
        onNextMission={() => handleStartMission(Math.min(10, (completedMissionInfo?.id ?? save.currentMission) + 1))}
        onUpdateSettings={(next) => setSettings(next)}
        onUpgradeShip={handleUpgradeShip}
      />
    </div>
  );
}
