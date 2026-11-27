import React, { useRef, useState } from 'react';
import { HudSnapshot } from '../types/game';

interface TouchControlsProps {
  hud: HudSnapshot;
  onMove: (x: number, y: number) => void;
  onLook: (dx: number, dy: number) => void;
  onFire: (active: boolean) => void;
  onBoost: (active: boolean) => void;
  onInteract: () => void;
  onToggleBoard: () => void;
  onCycleCamera: () => void;
  onSwitchWeapon: () => void;
}

export const TouchControls: React.FC<TouchControlsProps> = ({
  hud,
  onMove,
  onLook,
  onFire,
  onBoost,
  onInteract,
  onToggleBoard,
  onCycleCamera,
  onSwitchWeapon,
}) => {
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const stickOrigin = useRef<{ x: number; y: number } | null>(null);
  const lookPrev = useRef<{ x: number; y: number } | null>(null);

  const handleStickStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    stickOrigin.current = { x: t.clientX, y: t.clientY };
  };

  const handleStickMove = (e: React.TouchEvent) => {
    if (!stickOrigin.current) return;
    const t = e.touches[0];
    const maxR = 40;
    const dx = Math.max(-maxR, Math.min(maxR, t.clientX - stickOrigin.current.x));
    const dy = Math.max(-maxR, Math.min(maxR, t.clientY - stickOrigin.current.y));
    setKnob({ x: dx, y: dy });
    onMove(dx / maxR, -dy / maxR);
  };

  const handleStickEnd = () => {
    stickOrigin.current = null;
    setKnob({ x: 0, y: 0 });
    onMove(0, 0);
  };

  const handleLookStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    lookPrev.current = { x: t.clientX, y: t.clientY };
  };

  const handleLookMove = (e: React.TouchEvent) => {
    if (!lookPrev.current) return;
    const t = e.touches[0];
    const dx = t.clientX - lookPrev.current.x;
    const dy = t.clientY - lookPrev.current.y;
    lookPrev.current = { x: t.clientX, y: t.clientY };
    onLook(dx, dy);
  };

  const handleLookEnd = () => {
    lookPrev.current = null;
  };

  return (
    <div className="fixed inset-0 z-20 pointer-events-none">
      {/* Right-half touch aim zone */}
      <div
        className="absolute right-0 top-16 bottom-36 left-1/2 pointer-events-auto"
        onTouchStart={handleLookStart}
        onTouchMove={handleLookMove}
        onTouchEnd={handleLookEnd}
      />

      {/* Virtual Left Joystick */}
      <div
        className="absolute left-5 bottom-28 w-24 h-24 rounded-full border border-[#EAE6DF]/25 bg-[#0E0F12]/60 flex items-center justify-center pointer-events-auto"
        onTouchStart={handleStickStart}
        onTouchMove={handleStickMove}
        onTouchEnd={handleStickEnd}
      >
        <div
          className="w-10 h-10 rounded-full bg-[#D4A56A]/70 border border-[#EAE6DF]/40"
          style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }}
        />
      </div>

      {/* Right Action Buttons */}
      <div className="absolute right-5 bottom-28 flex flex-col items-end gap-2.5 pointer-events-auto">
        <div className="flex gap-2">
          <button
            onClick={onSwitchWeapon}
            className="px-3 py-2 text-[11px] bg-[#0E0F12]/80 border border-[#EAE6DF]/20 text-[#EAE6DF]"
          >
            Weapon
          </button>
          {hud.playerMode !== 'on_foot' && (
            <button
              onClick={onCycleCamera}
              className="px-3 py-2 text-[11px] bg-[#0E0F12]/80 border border-[#EAE6DF]/20 text-[#EAE6DF]"
            >
              Cam
            </button>
          )}
          {(hud.interactPrompt || hud.canLand || hud.canBoard || hud.canDisembark) && (
            <button
              onClick={() => {
                if (hud.canLand || hud.canBoard || hud.canDisembark) onToggleBoard();
                else onInteract();
              }}
              className="px-3 py-2 text-[11px] bg-[#D4A56A]/30 border border-[#D4A56A] text-[#EAE6DF]"
            >
              Use
            </button>
          )}
        </div>

        <div className="flex gap-3">
          <button
            onTouchStart={() => onBoost(true)}
            onTouchEnd={() => onBoost(false)}
            className="w-14 h-14 rounded-full bg-[#1E2024]/80 border border-[#B8BDC2]/35 text-[11px] uppercase text-[#EAE6DF]"
          >
            Boost
          </button>
          <button
            onTouchStart={() => onFire(true)}
            onTouchEnd={() => onFire(false)}
            className="w-16 h-16 rounded-full bg-[#8C7355]/75 border border-[#D4A56A] text-xs font-semibold uppercase text-[#EAE6DF]"
          >
            Fire
          </button>
        </div>
      </div>
    </div>
  );
};
