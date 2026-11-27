import React from 'react';
import nebulaBackdrop from '../assets/images/loading_deep_space_nebula_1795801232508.jpg';
import { LoadingProgress } from '../types/game';

interface LoadingScreenProps {
  progress: LoadingProgress;
  visible: boolean;
  onRetry: () => void;
  onContinueWithErrors: () => void;
}

export const LoadingScreen: React.FC<LoadingScreenProps> = ({
  progress,
  visible,
  onRetry,
  onContinueWithErrors,
}) => {
  if (!visible) return null;

  const hasErrors = progress.ready && progress.errors.length > 0;

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-between bg-[#09090B] text-[#EAE6DF]">
      {/* Atmospheric Deep Space Artwork Backdrop */}
      <img
        src={nebulaBackdrop}
        alt=""
        aria-hidden="true"
        className="absolute inset-0 w-full h-full object-cover opacity-40 select-none pointer-events-none"
      />
      <div className="absolute inset-0 bg-gradient-to-t from-[#09090B] via-[#09090B]/65 to-[#09090B]/80 pointer-events-none" />

      {/* Top Spacer */}
      <div className="relative z-10 p-6 sm:p-10 flex items-center justify-between">
        <div className="text-[11px] uppercase tracking-[0.22em] text-[#9EA3AA]">
          Vanguard-IX Expedition Systems
        </div>
        <div className="text-[11px] font-mono-tabular text-[#9EA3AA]">
          {progress.loaded}/{progress.total} ASSETS
        </div>
      </div>

      {/* Center Lockup & Progress */}
      <div className="relative z-10 max-w-xl w-full mx-auto px-6 flex flex-col items-start gap-6">
        <div className="flex items-center gap-4">
          <div className="w-8 h-8 rounded-full border border-[#EAE6DF]/15 border-t-[#D4A56A] animate-spin shrink-0" />
          <div>
            <div className="font-display text-4xl sm:text-5xl font-semibold tracking-[0.14em] text-[#EAE6DF]">
              DARK ORBIT
            </div>
            <div className="text-[11px] uppercase tracking-[0.35em] text-[#B8BDC2]">
              Beyond the Unknown
            </div>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="w-full space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#9EA3AA] truncate pr-4 font-mono-tabular">
              {progress.currentAsset}
            </span>
            <span className="font-mono-tabular text-[#D4A56A] shrink-0">
              {progress.percent}%
            </span>
          </div>
          <div className="w-full h-1 bg-[#1C1E23] overflow-hidden">
            <div
              className="h-full bg-[#D4A56A] transition-all duration-200 ease-out"
              style={{ width: `${progress.percent}%` }}
            />
          </div>
        </div>

        {/* Explicit Asset Error Reporting (never silently hides missing GLBs/maps) */}
        {hasErrors && (
          <div className="w-full bg-[#141518]/95 border border-[#B5644A]/50 p-5 space-y-3">
            <div className="text-xs uppercase tracking-widest text-[#B5644A] font-semibold">
              Missing or Failed 3D Assets ({progress.errors.length})
            </div>
            <div className="max-h-40 overflow-y-auto space-y-2 pr-1">
              {progress.errors.map((err) => (
                <div
                  key={`${err.id}_${err.path}`}
                  className="text-xs border-l-2 border-[#B5644A]/60 pl-3 py-0.5"
                >
                  <div className="font-mono-tabular text-[#EAE6DF]">
                    {err.path}{' '}
                    <span className="text-[#9EA3AA]">({err.expectedFormat})</span>
                  </div>
                  <div className="text-[#9EA3AA] text-[11px]">{err.message}</div>
                </div>
              ))}
            </div>
            <div className="flex gap-3 pt-1">
              <button
                onClick={onRetry}
                className="px-4 py-2 bg-[#D4A56A] text-[#09090B] text-xs font-semibold uppercase tracking-wider hover:bg-[#E5D4B3] cursor-pointer"
              >
                Retry Asset Load
              </button>
              <button
                onClick={onContinueWithErrors}
                className="px-4 py-2 border border-[#EAE6DF]/20 text-[#EAE6DF] text-xs uppercase tracking-wider hover:border-[#D4A56A] cursor-pointer"
              >
                Continue Anyway
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Footer Note */}
      <div className="relative z-10 p-6 sm:p-10 text-xs text-[#9EA3AA]">
        Initializing physically based rendering pipeline, GLB meshes, and planetary atmospheres
      </div>
    </div>
  );
};
