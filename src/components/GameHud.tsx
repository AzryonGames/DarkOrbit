import React from 'react';
import { Camera, Crosshair, Pause, Volume2, VolumeX } from 'lucide-react';
import { FOOT_WEAPONS, SHIP_WEAPONS } from '../data/missions';
import { HudSnapshot } from '../types/game';

interface GameHudProps {
  hud: HudSnapshot;
  muted: boolean;
  onToggleMute: () => void;
  onPause: () => void;
  onCycleCamera: () => void;
  onSelectWeapon: (slot: number) => void;
  onInteract: () => void;
  onToggleBoard: () => void;
  onLaunch: () => void;
}

export const GameHud: React.FC<GameHudProps> = ({
  hud,
  muted,
  onToggleMute,
  onPause,
  onCycleCamera,
  onSelectWeapon,
  onInteract,
  onToggleBoard,
  onLaunch,
}) => {
  const isOnFoot = hud.playerMode === 'on_foot';
  const weaponSpec = isOnFoot
    ? FOOT_WEAPONS[hud.activeFootWeapon]
    : SHIP_WEAPONS[hud.activeShipWeapon];

  const hullPct = Math.max(0, Math.min(100, (hud.hull / hud.maxHull) * 100));
  const shieldPct = Math.max(0, Math.min(100, (hud.shield / hud.maxShield) * 100));

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-4 sm:p-6">
      {/* World-Projected Waypoint & Target Indicators */}
      {hud.objectiveScreenPos?.visible && (
        <div
          className="fixed -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-1"
          style={{ left: `${hud.objectiveScreenPos.x}%`, top: `${hud.objectiveScreenPos.y}%` }}
        >
          <div className="w-4 h-4 border border-[#D4A56A]/80 rotate-45" />
          <span className="font-mono-tabular text-[11px] tracking-wider text-[#D4A56A] bg-[#09090B]/70 px-1.5 py-0.5">
            {hud.objectiveDistance}m
          </span>
        </div>
      )}

      {hud.lockedTarget?.visible && (
        <div
          className="fixed -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-1"
          style={{ left: `${hud.lockedTarget.screenX}%`, top: `${hud.lockedTarget.screenY}%` }}
        >
          <div className="w-8 h-8 border border-[#C77954]/85" />
          <span className="font-mono-tabular text-[10px] text-[#EAE6DF] bg-[#09090B]/75 px-1.5 py-0.5 whitespace-nowrap">
            {hud.lockedTarget.name} · {hud.lockedTarget.distance}m
          </span>
          <div className="w-16 h-1 bg-[#1E2024]">
            <div
              className="h-full bg-[#C77954]"
              style={{ width: `${Math.max(0, (hud.lockedTarget.health / hud.lockedTarget.maxHealth) * 100)}%` }}
            />
          </div>
        </div>
      )}

      {/* Center Reticle */}
      {hud.playerMode !== 'grounded_ship' && hud.playerMode !== 'launching' && (
        <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center">
          <svg width="36" height="36" viewBox="0 0 36 36" className="opacity-75">
            <circle cx="18" cy="18" r="11" fill="none" stroke="#EAE6DF" strokeWidth="1" strokeOpacity="0.45" />
            <line x1="18" y1="2" x2="18" y2="8" stroke="#D4A56A" strokeWidth="1.2" />
            <line x1="18" y1="28" x2="18" y2="34" stroke="#D4A56A" strokeWidth="1.2" />
            <line x1="2" y1="18" x2="8" y2="18" stroke="#D4A56A" strokeWidth="1.2" />
            <line x1="28" y1="18" x2="34" y2="18" stroke="#D4A56A" strokeWidth="1.2" />
            {hud.hitMarkerTimer > 0 && (
              <>
                <line x1="11" y1="11" x2="15" y2="15" stroke="#E5D4B3" strokeWidth="1.8" />
                <line x1="25" y1="11" x2="21" y2="15" stroke="#E5D4B3" strokeWidth="1.8" />
                <line x1="11" y1="25" x2="15" y2="21" stroke="#E5D4B3" strokeWidth="1.8" />
                <line x1="25" y1="25" x2="21" y2="21" stroke="#E5D4B3" strokeWidth="1.8" />
              </>
            )}
          </svg>
        </div>
      )}

      {/* Top Row: Objective (Top-Left) & Compact Radar + Controls (Top-Right) */}
      <div className="flex items-start justify-between gap-4">
        <div className="bg-[#0E0F12]/80 border border-[#D4A56A]/20 px-4 py-3 max-w-sm">
          <div className="flex items-center gap-2 text-xs text-[#9EA3AA]">
            <span>Mission {hud.missionId}</span>
            <span aria-hidden="true">·</span>
            <span>{hud.sectorName}</span>
          </div>
          <h2 className="font-display text-lg font-semibold tracking-wide text-[#EAE6DF] mt-0.5">
            {hud.missionTitle}
          </h2>
          <div className="flex items-center justify-between gap-3 mt-1.5 text-xs text-[#D4A56A]">
            <span>{hud.objectiveLabel}</span>
            <span className="font-mono-tabular shrink-0">
              {hud.objectiveProgress}/{hud.objectiveTarget}
            </span>
          </div>
        </div>

        {/* Boss Health Bar (Top-Center when active) */}
        {hud.bossTarget && (
          <div className="hidden md:flex flex-col items-center bg-[#0E0F12]/85 border border-[#C77954]/35 px-6 py-2.5 min-w-[320px]">
            <span className="font-display text-sm tracking-widest uppercase text-[#E5D4B3]">
              {hud.bossTarget.name}
            </span>
            <div className="w-full h-2 bg-[#1E2024] mt-1.5">
              <div
                className="h-full bg-[#C77954] transition-all duration-150"
                style={{ width: `${Math.max(0, (hud.bossTarget.health / hud.bossTarget.maxHealth) * 100)}%` }}
              />
            </div>
          </div>
        )}

        {/* Top-Right: Compact Radar & Audio/Pause Buttons */}
        <div className="flex items-start gap-3">
          <div className="bg-[#0E0F12]/80 border border-[#EAE6DF]/15 p-1.5 hidden sm:block">
            <svg width="76" height="76" viewBox="-40 -40 80 80">
              <circle cx="0" cy="0" r="36" fill="#09090B" fillOpacity="0.65" stroke="#52565E" strokeWidth="1" />
              <circle cx="0" cy="0" r="18" fill="none" stroke="#363940" strokeWidth="0.75" />
              <line x1="-36" y1="0" x2="36" y2="0" stroke="#2D3036" strokeWidth="0.75" />
              <line x1="0" y1="-36" x2="0" y2="36" stroke="#2D3036" strokeWidth="0.75" />
              <polygon points="0,-5 4,4 -4,4" fill="#EAE6DF" />
              {hud.radarBlips.map((b) => {
                const cx = b.dx * 32;
                const cy = b.dz * 32;
                const col =
                  b.kind === 'objective'
                    ? '#D4A56A'
                    : b.kind === 'boss'
                    ? '#C77954'
                    : '#B5644A';
                return <circle key={b.id} cx={cx} cy={cy} r={b.kind === 'boss' ? 3.5 : 2.3} fill={col} />;
              })}
            </svg>
          </div>

          <div className="flex items-center gap-2 pointer-events-auto">
            <button
              onClick={onToggleMute}
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              className="w-10 h-10 flex items-center justify-center bg-[#0E0F12]/80 border border-[#EAE6DF]/15 text-[#B8BDC2] hover:text-[#EAE6DF] hover:border-[#D4A56A]/40 transition-colors cursor-pointer"
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <button
              onClick={onPause}
              aria-label="Pause game"
              className="w-10 h-10 flex items-center justify-center bg-[#0E0F12]/80 border border-[#EAE6DF]/15 text-[#B8BDC2] hover:text-[#EAE6DF] hover:border-[#D4A56A]/40 transition-colors cursor-pointer"
            >
              <Pause className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Middle Cutscene / Contextual Action Banner */}
      <div className="flex flex-col items-center gap-3 my-auto">
        {hud.cutsceneLabel && (
          <div className="font-display text-sm tracking-[0.28em] uppercase text-[#E5D4B3] bg-[#09090B]/70 px-4 py-1.5 border border-[#D4A56A]/30">
            {hud.cutsceneLabel}
          </div>
        )}

        {hud.interactPrompt && (
          <button
            onClick={() => {
              if (hud.canLaunch) onLaunch();
              else if (hud.canLand || hud.canDisembark || hud.canBoard) onToggleBoard();
              else onInteract();
            }}
            className="pointer-events-auto bg-[#141518]/90 border border-[#D4A56A]/60 text-[#EAE6DF] px-4 py-2 text-xs tracking-wider uppercase hover:bg-[#D4A56A]/20 transition-colors cursor-pointer"
          >
            {hud.interactPrompt}
          </button>
        )}
      </div>

      {/* Bottom Row: Hull/Temp/Fuel (Left), Radio Subtitles (Center), Weapons/Camera (Right) */}
      <div className="flex items-end justify-between gap-4">
        {/* Bottom-Left Telemetry */}
        <div className="bg-[#0E0F12]/80 border border-[#EAE6DF]/15 px-4 py-3 w-64 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#9EA3AA]">Hull Integrity</span>
            <span className="font-mono-tabular text-[#EAE6DF]">{hud.hull}/{hud.maxHull}</span>
          </div>
          <div className="w-full h-1.5 bg-[#1E2024]">
            <div className="h-full bg-[#B8BDC2] transition-all duration-100" style={{ width: `${hullPct}%` }} />
          </div>

          <div className="flex items-center justify-between text-xs">
            <span className="text-[#9EA3AA]">Deflector Shield</span>
            <span className="font-mono-tabular text-[#D4A56A]">{hud.shield}/{hud.maxShield}</span>
          </div>
          <div className="w-full h-1.5 bg-[#1E2024]">
            <div className="h-full bg-[#D4A56A] transition-all duration-100" style={{ width: `${shieldPct}%` }} />
          </div>

          {!isOnFoot && (
            <div className="grid grid-cols-3 gap-2 pt-1 text-[11px] font-mono-tabular text-[#9EA3AA]">
              <div>
                <div className="text-[10px] text-[#72767D]">SPD</div>
                <div className="text-[#EAE6DF]">{hud.speed} m/s</div>
              </div>
              <div>
                <div className="text-[10px] text-[#72767D]">ALT</div>
                <div className="text-[#EAE6DF]">{hud.altitude}m</div>
              </div>
              <div>
                <div className="text-[10px] text-[#72767D]">TEMP / FUEL</div>
                <div className="text-[#D4A56A]">{hud.engineTemp}° / {hud.fuel}%</div>
              </div>
            </div>
          )}
        </div>

        {/* Lower-Center Radio Communication Subtitle */}
        {hud.radioMessage && (
          <div className="hidden lg:block max-w-xl bg-[#09090B]/85 border border-[#D4A56A]/25 px-5 py-2.5 text-center text-xs leading-relaxed text-[#EAE6DF]">
            {hud.radioMessage}
          </div>
        )}

        {/* Bottom-Right Weapon & Camera Controls */}
        <div className="bg-[#0E0F12]/80 border border-[#EAE6DF]/15 px-4 py-3 min-w-[230px] pointer-events-auto">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs text-[#D4A56A]">
              <Crosshair className="w-3.5 h-3.5" />
              <span className="font-medium truncate max-w-[155px]">{weaponSpec?.name}</span>
            </div>
            {!isOnFoot && (
              <button
                onClick={onCycleCamera}
                title="Cycle Camera [C]"
                className="flex items-center gap-1 text-[11px] text-[#B8BDC2] hover:text-[#EAE6DF] border border-[#EAE6DF]/15 px-2 py-1 cursor-pointer"
              >
                <Camera className="w-3 h-3" />
                <span className="uppercase">{hud.cameraMode === 'cockpit' ? 'Cockpit' : hud.cameraMode === 'cinematic' ? 'Cine' : '3rd'}</span>
              </button>
            )}
          </div>

          <div className="mt-2 flex items-center justify-between text-xs font-mono-tabular text-[#9EA3AA]">
            {isOnFoot ? (
              <span>{hud.reloading ? 'Reloading...' : `Ammo ${hud.rifleAmmo}/${hud.maxRifleAmmo}`}</span>
            ) : (
              <span>
                {hud.activeShipWeapon === 'seeker_missile'
                  ? `Missiles ${hud.missiles}/${hud.maxMissiles}`
                  : `Thermal ${hud.weaponHeat}%`}
              </span>
            )}
            <div className="flex gap-1">
              {[0, 1, 2].map((slot) => {
                const active = isOnFoot
                  ? ['energy_rifle', 'precision_laser', 'plasma_blaster'][slot] === hud.activeFootWeapon
                  : ['autocannon', 'plasma_lance', 'seeker_missile'][slot] === hud.activeShipWeapon;
                return (
                  <button
                    key={slot}
                    onClick={() => onSelectWeapon(slot)}
                    className={`w-6 h-5 text-[10px] border cursor-pointer ${
                      active
                        ? 'border-[#D4A56A] text-[#EAE6DF] bg-[#D4A56A]/20'
                        : 'border-[#EAE6DF]/15 text-[#72767D] hover:text-[#B8BDC2]'
                    }`}
                  >
                    {slot + 1}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
