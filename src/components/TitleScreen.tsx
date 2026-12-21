import { Maximize2, Minimize2, Play, Settings2 } from 'lucide-react';

interface TitleScreenProps {
  onStart: () => void;
  onOpenSettings: () => void;
  isFullscreen: boolean;
  fullscreenSupported: boolean;
  fullscreenKeyLabel: string;
  onToggleFullscreen: () => void;
}

export function TitleScreen({
  onStart,
  onOpenSettings,
  isFullscreen,
  fullscreenSupported,
  fullscreenKeyLabel,
  onToggleFullscreen,
}: TitleScreenProps) {
  return (
    <div
      className="fixed inset-0 z-40 flex flex-col justify-between p-6 sm:p-10 md:p-14"
      style={{
        background:
          'linear-gradient(105deg, rgba(8,11,18,0.78) 0%, rgba(8,11,18,0.42) 42%, rgba(8,11,18,0.06) 72%, rgba(8,11,18,0.22) 100%)',
      }}
    >
      {/* Top quiet brand marker + Fullscreen toggle */}
      <div className="flex items-center justify-between gap-4">
        <span className="font-mono-tech text-xs tracking-wider text-slate-200/80 drop-shadow-[0_1px_8px_rgba(0,0,0,0.85)]">
          Inselkarte · Tag &amp; Nacht
        </span>
        {fullscreenSupported && (
          <button
            type="button"
            onClick={onToggleFullscreen}
            aria-pressed={isFullscreen}
            aria-label={isFullscreen ? 'Vollbild beenden' : 'Vollbildmodus aktivieren'}
            title={
              isFullscreen
                ? `Vollbild beenden (${fullscreenKeyLabel})`
                : `Vollbildmodus (${fullscreenKeyLabel})`
            }
            className={`touch-control-btn hud-surface-subtle flex min-h-[40px] items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-amber-300 ${
              isFullscreen
                ? 'border-amber-400/50 bg-amber-500/20 text-amber-100 hover:bg-amber-500/30'
                : 'text-slate-100 hover:bg-white/15'
            }`}
          >
            {isFullscreen ? (
              <Minimize2 className="h-4 w-4 text-amber-300" />
            ) : (
              <Maximize2 className="h-4 w-4 text-slate-200" />
            )}
            <span>{isFullscreen ? 'Vollbild aus' : 'Vollbild'}</span>
          </button>
        )}
      </div>

      {/* Main editorial focal anchor */}
      <div className="my-auto flex max-w-xl flex-col items-start gap-5">
        <div>
          <h1
            className="font-display text-5xl font-bold tracking-tight text-white drop-shadow-[0_8px_28px_rgba(0,0,0,0.72)] sm:text-7xl"
            style={{ textWrap: 'balance' }}
          >
            Lichtstadt
          </h1>
          <p className="mt-3 max-w-md text-base leading-relaxed text-slate-200/90 drop-shadow-[0_2px_12px_rgba(0,0,0,0.8)] sm:text-lg">
            Freie Fahrt zwischen Küstenstadt, Bergtunnel, Hafen, Dorf und Flugplatz.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            type="button"
            onClick={onStart}
            className="touch-control-btn flex min-h-[48px] items-center gap-2.5 rounded-xl bg-amber-400 px-8 py-3 text-base font-bold text-[#14110b] shadow-[0_12px_32px_rgba(245,158,11,0.35)] transition-transform duration-150 hover:bg-amber-300 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200"
          >
            <Play className="h-5 w-5 fill-current" />
            <span>Spielen</span>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            className="touch-control-btn hud-surface-subtle flex min-h-[48px] items-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold text-slate-100 transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-amber-300"
          >
            <Settings2 className="h-4 w-4 text-slate-200" />
            <span>Einstellungen</span>
          </button>
        </div>
      </div>

      {/* Clean unboxed footer line */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-200/80 drop-shadow-[0_1px_8px_rgba(0,0,0,0.85)] sm:text-sm">
        <span>Fahren</span>
        <span aria-hidden="true">·</span>
        <span>Fliegen</span>
        <span aria-hidden="true">·</span>
        <span>Entdecken</span>
      </div>
    </div>
  );
}
