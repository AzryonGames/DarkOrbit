import React, { useState } from 'react';
import { MISSIONS } from '../data/missions';
import { GameScreen, GameSettings, SaveProgress } from '../types/game';

interface MenusProps {
  screen: GameScreen;
  save: SaveProgress;
  settings: GameSettings;
  completedMissionInfo: { id: number; reward: string } | null;
  gameOverReason: string;
  hangarCockpit: boolean;
  onContinue: () => void;
  onNewGame: () => void;
  onSelectMission: (id: number) => void;
  onOpenHangar: () => void;
  onToggleHangarView: (cockpit: boolean) => void;
  onBackToTitle: () => void;
  onResume: () => void;
  onRestartMission: () => void;
  onNextMission: () => void;
  onUpdateSettings: (next: GameSettings) => void;
  onUpgradeShip: (part: 'hull' | 'weapon' | 'thruster') => void;
}

export const Menus: React.FC<MenusProps> = ({
  screen,
  save,
  settings,
  completedMissionInfo,
  gameOverReason,
  hangarCockpit,
  onContinue,
  onNewGame,
  onSelectMission,
  onOpenHangar,
  onToggleHangarView,
  onBackToTitle,
  onResume,
  onRestartMission,
  onNextMission,
  onUpdateSettings,
  onUpgradeShip,
}) => {
  const [subPanel, setSubPanel] = useState<'none' | 'missions' | 'settings'>('none');

  if (screen === 'playing') return null;

  // Hangar Inspection Overlay
  if (screen === 'hangar') {
    return (
      <div className="fixed inset-0 z-30 pointer-events-none flex flex-col justify-between p-6 sm:p-10">
        <div className="flex items-start justify-between">
          <div className="bg-[#0E0F12]/85 border border-[#EAE6DF]/15 px-5 py-4 pointer-events-auto max-w-md">
            <div className="text-xs tracking-widest uppercase text-[#D4A56A]">Deep-Space Vessel</div>
            <h2 className="font-display text-3xl font-semibold text-[#EAE6DF] mt-1">Vanguard-IX</h2>
            <p className="text-xs text-[#9EA3AA] mt-2 leading-relaxed">
              Matte graphite &amp; dark titanium composite hull with articulated wing thrusters, twin kinetic autocannons, plasma lance, and pressurized cockpit. Drag to orbit.
            </p>
            <div className="flex gap-2 mt-4">
              <button
                onClick={() => onToggleHangarView(false)}
                className={`px-3 py-1.5 text-xs border cursor-pointer ${
                  !hangarCockpit ? 'border-[#D4A56A] bg-[#D4A56A]/15 text-[#EAE6DF]' : 'border-[#EAE6DF]/15 text-[#9EA3AA]'
                }`}
              >
                Exterior View
              </button>
              <button
                onClick={() => onToggleHangarView(true)}
                className={`px-3 py-1.5 text-xs border cursor-pointer ${
                  hangarCockpit ? 'border-[#D4A56A] bg-[#D4A56A]/15 text-[#EAE6DF]' : 'border-[#EAE6DF]/15 text-[#9EA3AA]'
                }`}
              >
                Cockpit Interior
              </button>
            </div>
          </div>

          <button
            onClick={onBackToTitle}
            className="pointer-events-auto px-5 py-2.5 text-xs uppercase tracking-wider bg-[#0E0F12]/85 border border-[#EAE6DF]/20 text-[#EAE6DF] hover:border-[#D4A56A] cursor-pointer"
          >
            Back to Menu
          </button>
        </div>

        {/* Bottom Dock for Ship Upgrades */}
        <div className="mx-auto bg-[#0E0F12]/90 border border-[#EAE6DF]/15 px-6 py-4 pointer-events-auto flex flex-wrap items-center gap-6">
          <div className="flex items-center gap-4">
            <div>
              <div className="text-[11px] text-[#9EA3AA]">Hull Plating</div>
              <div className="font-mono-tabular text-sm text-[#EAE6DF]">Level {save.shipHullLevel}/4</div>
            </div>
            <button
              onClick={() => onUpgradeShip('hull')}
              disabled={save.shipHullLevel >= 4}
              className="px-3 py-1.5 text-xs border border-[#D4A56A]/45 text-[#D4A56A] hover:bg-[#D4A56A]/15 disabled:opacity-40 cursor-pointer"
            >
              {save.shipHullLevel >= 4 ? 'Maxed' : 'Reinforce'}
            </button>
          </div>

          <div className="h-8 w-px bg-[#EAE6DF]/10 hidden sm:block" />

          <div className="flex items-center gap-4">
            <div>
              <div className="text-[11px] text-[#9EA3AA]">Weapon Coils</div>
              <div className="font-mono-tabular text-sm text-[#EAE6DF]">Level {save.weaponLevel}/4</div>
            </div>
            <button
              onClick={() => onUpgradeShip('weapon')}
              disabled={save.weaponLevel >= 4}
              className="px-3 py-1.5 text-xs border border-[#D4A56A]/45 text-[#D4A56A] hover:bg-[#D4A56A]/15 disabled:opacity-40 cursor-pointer"
            >
              {save.weaponLevel >= 4 ? 'Maxed' : 'Calibrate'}
            </button>
          </div>

          <div className="h-8 w-px bg-[#EAE6DF]/10 hidden sm:block" />

          <div className="flex items-center gap-4">
            <div>
              <div className="text-[11px] text-[#9EA3AA]">Rear Thrusters</div>
              <div className="font-mono-tabular text-sm text-[#EAE6DF]">Level {save.thrusterLevel}/4</div>
            </div>
            <button
              onClick={() => onUpgradeShip('thruster')}
              disabled={save.thrusterLevel >= 4}
              className="px-3 py-1.5 text-xs border border-[#D4A56A]/45 text-[#D4A56A] hover:bg-[#D4A56A]/15 disabled:opacity-40 cursor-pointer"
            >
              {save.thrusterLevel >= 4 ? 'Maxed' : 'Tune'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Mission Complete Modal
  if (completedMissionInfo && screen === 'paused') {
    const hasNext = completedMissionInfo.id < MISSIONS.length;
    return (
      <div className="fixed inset-0 z-30 bg-[#09090B]/70 flex items-center justify-center p-6">
        <div className="bg-[#141518] border border-[#D4A56A]/35 max-w-md w-full p-8">
          <div className="text-xs tracking-widest uppercase text-[#D4A56A]">
            Mission {completedMissionInfo.id} Complete
          </div>
          <h2 className="font-display text-3xl font-semibold text-[#EAE6DF] mt-1">
            {MISSIONS[completedMissionInfo.id - 1]?.title}
          </h2>
          <p className="text-sm text-[#9EA3AA] mt-3">
            System Upgrade Acquired: <span className="text-[#E5D4B3]">{completedMissionInfo.reward}</span>
          </p>
          <div className="flex flex-col gap-2.5 mt-6">
            {hasNext && (
              <button
                onClick={onNextMission}
                className="w-full py-2.5 px-4 bg-[#D4A56A] text-[#09090B] text-xs font-semibold uppercase tracking-wider hover:bg-[#E5D4B3] transition-colors cursor-pointer"
              >
                Proceed to Mission {completedMissionInfo.id + 1}
              </button>
            )}
            <button
              onClick={onRestartMission}
              className="w-full py-2.5 px-4 border border-[#EAE6DF]/20 text-[#EAE6DF] text-xs uppercase tracking-wider hover:border-[#D4A56A]/50 cursor-pointer"
            >
              Replay Mission
            </button>
            <button
              onClick={onBackToTitle}
              className="w-full py-2.5 px-4 border border-[#EAE6DF]/15 text-[#9EA3AA] text-xs uppercase tracking-wider hover:text-[#EAE6DF] cursor-pointer"
            >
              Main Menu
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Pause Modal
  if (screen === 'paused') {
    return (
      <div className="fixed inset-0 z-30 bg-[#09090B]/75 flex items-center justify-center p-6">
        <div className="bg-[#141518] border border-[#EAE6DF]/20 max-w-sm w-full p-8">
          <h2 className="font-display text-3xl font-semibold tracking-wide text-[#EAE6DF]">
            Simulation Paused
          </h2>
          <div className="flex flex-col gap-2.5 mt-6">
            <button
              onClick={onResume}
              className="w-full py-2.5 px-4 bg-[#D4A56A] text-[#09090B] text-xs font-semibold uppercase tracking-wider hover:bg-[#E5D4B3] cursor-pointer"
            >
              Resume
            </button>
            <button
              onClick={onRestartMission}
              className="w-full py-2.5 px-4 border border-[#EAE6DF]/20 text-[#EAE6DF] text-xs uppercase tracking-wider hover:border-[#D4A56A]/50 cursor-pointer"
            >
              Restart Mission
            </button>
            <button
              onClick={onBackToTitle}
              className="w-full py-2.5 px-4 border border-[#EAE6DF]/15 text-[#9EA3AA] text-xs uppercase tracking-wider hover:text-[#EAE6DF] cursor-pointer"
            >
              Exit to Main Menu
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Game Over / Victory Modals
  if (screen === 'gameover' || screen === 'victory') {
    const isWin = screen === 'victory';
    return (
      <div className="fixed inset-0 z-30 bg-[#09090B]/80 flex items-center justify-center p-6">
        <div className="bg-[#141518] border border-[#D4A56A]/35 max-w-lg w-full p-8">
          <div className="text-xs tracking-widest uppercase text-[#D4A56A]">
            {isWin ? 'Expedition Complete' : 'Signal Lost'}
          </div>
          <h2 className="font-display text-4xl font-semibold text-[#EAE6DF] mt-1">
            {isWin ? 'Beyond the Unknown' : 'Vanguard-IX Destroyed'}
          </h2>
          <p className="text-sm text-[#9EA3AA] mt-3 leading-relaxed">
            {isWin
              ? 'You navigated the uncharted Kaelen system, survived the ruins of Aurelia-B, defeated the Abyssal Leviathan, and crossed the Gargantua-IX singularity into the deep unknown.'
              : `${gameOverReason}. Emergency telemetry recorded your final coordinates.`}
          </p>
          <div className="flex gap-3 mt-6">
            <button
              onClick={onRestartMission}
              className="flex-1 py-2.5 px-4 bg-[#D4A56A] text-[#09090B] text-xs font-semibold uppercase tracking-wider hover:bg-[#E5D4B3] cursor-pointer"
            >
              {isWin ? 'Replay Finale' : 'Retry Mission'}
            </button>
            <button
              onClick={onBackToTitle}
              className="flex-1 py-2.5 px-4 border border-[#EAE6DF]/20 text-[#EAE6DF] text-xs uppercase tracking-wider hover:border-[#D4A56A] cursor-pointer"
            >
              Main Menu
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Title Screen
  return (
    <div className="fixed inset-0 z-30 flex flex-col justify-between p-6 sm:p-12 bg-gradient-to-r from-[#09090B]/85 via-[#09090B]/40 to-transparent">
      <div className="flex-1 flex items-center justify-between gap-8 max-w-6xl w-full">
        {/* Left Title Lockup & Main Menu */}
        <div className="max-w-md w-full space-y-8">
          <div>
            {/* Bespoke inline SVG Title Lockup */}
            <svg viewBox="0 0 380 86" className="w-full max-w-[360px] h-auto" aria-label="DARK ORBIT: BEYOND THE UNKNOWN">
              <line x1="0" y1="6" x2="72" y2="6" stroke="#D4A56A" strokeWidth="1.5" />
              <text
                x="0"
                y="54"
                fill="#EAE6DF"
                fontFamily="Barlow Condensed, sans-serif"
                fontWeight="600"
                fontSize="54"
                letterSpacing="7"
              >
                DARK ORBIT
              </text>
              <text
                x="2"
                y="78"
                fill="#B8BDC2"
                fontFamily="Plus Jakarta Sans, sans-serif"
                fontWeight="500"
                fontSize="12.5"
                letterSpacing="5.5"
              >
                BEYOND THE UNKNOWN
              </text>
            </svg>
          </div>

          <nav className="flex flex-col items-start gap-2.5">
            {save.currentMission > 1 && (
              <button
                onClick={onContinue}
                className="w-64 py-3 px-5 bg-[#D4A56A] text-[#09090B] text-left text-xs font-semibold uppercase tracking-[0.18em] hover:bg-[#E5D4B3] transition-colors cursor-pointer"
              >
                Continue · Mission {save.currentMission}
              </button>
            )}
            <button
              onClick={onNewGame}
              className={`w-64 py-3 px-5 text-left text-xs font-semibold uppercase tracking-[0.18em] transition-colors cursor-pointer ${
                save.currentMission === 1
                  ? 'bg-[#D4A56A] text-[#09090B] hover:bg-[#E5D4B3]'
                  : 'bg-[#141518]/90 border border-[#EAE6DF]/20 text-[#EAE6DF] hover:border-[#D4A56A]'
              }`}
            >
              New Game
            </button>
            <button
              onClick={() => setSubPanel(subPanel === 'missions' ? 'none' : 'missions')}
              className="w-64 py-2.5 px-5 bg-[#141518]/85 border border-[#EAE6DF]/15 text-left text-xs uppercase tracking-[0.16em] text-[#B8BDC2] hover:text-[#EAE6DF] hover:border-[#D4A56A]/45 transition-colors cursor-pointer"
            >
              Mission Select
            </button>
            <button
              onClick={onOpenHangar}
              className="w-64 py-2.5 px-5 bg-[#141518]/85 border border-[#EAE6DF]/15 text-left text-xs uppercase tracking-[0.16em] text-[#B8BDC2] hover:text-[#EAE6DF] hover:border-[#D4A56A]/45 transition-colors cursor-pointer"
            >
              Spaceship
            </button>
            <button
              onClick={() => setSubPanel(subPanel === 'settings' ? 'none' : 'settings')}
              className="w-64 py-2.5 px-5 bg-[#141518]/85 border border-[#EAE6DF]/15 text-left text-xs uppercase tracking-[0.16em] text-[#B8BDC2] hover:text-[#EAE6DF] hover:border-[#D4A56A]/45 transition-colors cursor-pointer"
            >
              Settings
            </button>
          </nav>
        </div>

        {/* Right Contextual Sub-Panel (Missions or Settings) */}
        {subPanel === 'missions' && (
          <div className="bg-[#141518]/95 border border-[#EAE6DF]/15 p-6 max-w-lg w-full max-h-[72vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-2xl font-semibold text-[#EAE6DF]">Mission Select</h3>
              <button
                onClick={() => setSubPanel('none')}
                className="text-xs text-[#9EA3AA] hover:text-[#EAE6DF] cursor-pointer"
              >
                Close
              </button>
            </div>
            <div className="divide-y divide-[#EAE6DF]/10">
              {MISSIONS.map((m) => {
                const unlocked = m.id <= save.highestMissionUnlocked;
                return (
                  <button
                    key={m.id}
                    onClick={() => onSelectMission(m.id)}
                    className="w-full py-3 text-left flex items-center justify-between gap-4 hover:bg-[#1E2024]/60 px-2 transition-colors cursor-pointer"
                  >
                    <div>
                      <div className="text-xs text-[#D4A56A] font-mono-tabular">
                        Mission {String(m.id).padStart(2, '0')} · {m.sectorName}
                      </div>
                      <div className="text-sm font-medium text-[#EAE6DF] mt-0.5">{m.title}</div>
                      <div className="text-xs text-[#9EA3AA] mt-0.5 line-clamp-1">{m.briefing}</div>
                    </div>
                    <span className="text-[11px] uppercase tracking-wider text-[#B8BDC2] shrink-0">
                      {unlocked ? 'Launch' : 'Preview'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {subPanel === 'settings' && (
          <div className="bg-[#141518]/95 border border-[#EAE6DF]/15 p-6 max-w-md w-full space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-2xl font-semibold text-[#EAE6DF]">Settings</h3>
              <button
                onClick={() => setSubPanel('none')}
                className="text-xs text-[#9EA3AA] hover:text-[#EAE6DF] cursor-pointer"
              >
                Close
              </button>
            </div>

            <label className="block text-xs text-[#B8BDC2]">
              <div className="flex justify-between mb-1">
                <span>Master Volume</span>
                <span className="font-mono-tabular">{Math.round(settings.masterVolume * 100)}%</span>
              </div>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={settings.masterVolume}
                onChange={(e) => onUpdateSettings({ ...settings, masterVolume: parseFloat(e.target.value) })}
                className="w-full accent-[#D4A56A]"
              />
            </label>

            <label className="block text-xs text-[#B8BDC2]">
              <div className="flex justify-between mb-1">
                <span>Music Volume</span>
                <span className="font-mono-tabular">{Math.round(settings.musicVolume * 100)}%</span>
              </div>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={settings.musicVolume}
                onChange={(e) => onUpdateSettings({ ...settings, musicVolume: parseFloat(e.target.value) })}
                className="w-full accent-[#D4A56A]"
              />
            </label>

            <label className="block text-xs text-[#B8BDC2]">
              <div className="flex justify-between mb-1">
                <span>Aim Sensitivity</span>
                <span className="font-mono-tabular">{settings.mouseSensitivity.toFixed(1)}</span>
              </div>
              <input
                type="range"
                min="0.4"
                max="2.2"
                step="0.1"
                value={settings.mouseSensitivity}
                onChange={(e) => onUpdateSettings({ ...settings, mouseSensitivity: parseFloat(e.target.value) })}
                className="w-full accent-[#D4A56A]"
              />
            </label>

            <div className="flex items-center justify-between pt-2 text-xs text-[#B8BDC2]">
              <span>Invert Pitch Axis</span>
              <button
                onClick={() => onUpdateSettings({ ...settings, invertY: !settings.invertY })}
                className="px-3 py-1 border border-[#EAE6DF]/20 text-[#EAE6DF] cursor-pointer"
              >
                {settings.invertY ? 'On' : 'Off'}
              </button>
            </div>

            <div className="flex items-center justify-between text-xs text-[#B8BDC2]">
              <span>Touch Controls</span>
              <button
                onClick={() => {
                  const next = settings.touchControls === 'auto' ? 'on' : settings.touchControls === 'on' ? 'off' : 'auto';
                  onUpdateSettings({ ...settings, touchControls: next });
                }}
                className="px-3 py-1 border border-[#EAE6DF]/20 text-[#EAE6DF] uppercase cursor-pointer"
              >
                {settings.touchControls}
              </button>
            </div>

            <div className="flex items-center justify-between text-xs text-[#B8BDC2]">
              <span>Graphics Quality</span>
              <button
                onClick={() => {
                  const next = settings.quality === 'high' ? 'medium' : settings.quality === 'medium' ? 'low' : 'high';
                  onUpdateSettings({ ...settings, quality: next });
                }}
                className="px-3 py-1 border border-[#EAE6DF]/20 text-[#EAE6DF] uppercase cursor-pointer"
              >
                {settings.quality}
              </button>
            </div>

            <div className="flex items-center justify-between text-xs text-[#B8BDC2]">
              <span>Film Grain</span>
              <button
                onClick={() => onUpdateSettings({ ...settings, filmGrain: !settings.filmGrain })}
                className="px-3 py-1 border border-[#EAE6DF]/20 text-[#EAE6DF] cursor-pointer"
              >
                {settings.filmGrain ? 'On' : 'Off'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Single Flat Control-Hint Line */}
      <div className="text-xs text-[#9EA3AA] tracking-wide">
        WASD Move · Drag / Mouse Aim · Space Fire · Shift Boost · C Camera · E Interact · F Land / Disembark · Esc Pause
      </div>
    </div>
  );
};
