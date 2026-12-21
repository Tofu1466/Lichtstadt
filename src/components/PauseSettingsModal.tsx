import {
  Activity,
  Camera,
  Home,
  Keyboard,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Settings2,
  Smartphone,
  X,
} from 'lucide-react';
import {
  MAX_FPS_OPTIONS,
  RESOLUTION_SCALE_OPTIONS,
  TRAFFIC_DENSITY_OPTIONS,
} from '../city/graphicsSettings';
import {
  CAR_COLORS,
  CameraMode,
  DayCycleMode,
  GraphicsSettings,
  LIGHTING_MOODS,
  LightingMoodId,
  MaxFpsOption,
  TrafficDensity,
} from '../city/types';

export type PauseMenuTab = 'pause' | 'settings';

const CAMERA_OPTIONS: Array<{ id: CameraMode; label: string }> = [
  { id: 'chase', label: 'Verfolgung' },
  { id: 'hood', label: 'Dach' },
  { id: 'cinema', label: 'Kino' },
];

interface PauseSettingsModalProps {
  open: boolean;
  isTitleMode: boolean;
  tab: PauseMenuTab;
  onTabChange: (tab: PauseMenuTab) => void;
  onClose: () => void;
  onReturnToTitle: () => void;
  onResetPosition: () => void;
  onOpenKeybinds: () => void;
  perfOpen: boolean;
  onTogglePerf: () => void;
  moodId: LightingMoodId;
  onMoodChange: (id: LightingMoodId) => void;
  dayCycleMode: DayCycleMode;
  onDayCycleChange: (mode: DayCycleMode) => void;
  cameraMode: CameraMode;
  onCameraChange: (mode: CameraMode) => void;
  carColorId: string;
  onColorChange: (id: string, hex: number) => void;
  showTouch: boolean;
  onToggleTouch: () => void;
  isFullscreen: boolean;
  fullscreenSupported: boolean;
  onToggleFullscreen: () => void;
  graphics: GraphicsSettings;
  onGraphicsChange: (next: GraphicsSettings) => void;
}

function ToggleRow({
  label,
  hint,
  enabled,
  onToggle,
}: {
  label: string;
  hint: string;
  enabled: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={enabled}
      className="flex min-h-[44px] w-full items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2 text-left transition-colors hover:bg-white/[0.08] focus-visible:outline-2 focus-visible:outline-amber-400"
    >
      <div className="min-w-0">
        <div className="text-xs font-semibold text-white">{label}</div>
        <div className="text-[11px] text-slate-400">{hint}</div>
      </div>
      <span
        className={`shrink-0 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
          enabled
            ? 'border-amber-400/50 bg-amber-500/20 text-amber-200'
            : 'border-white/10 bg-white/5 text-slate-400'
        }`}
      >
        {enabled ? 'An' : 'Aus'}
      </span>
    </button>
  );
}

export function PauseSettingsModal({
  open,
  isTitleMode,
  tab,
  onTabChange,
  onClose,
  onReturnToTitle,
  onResetPosition,
  onOpenKeybinds,
  perfOpen,
  onTogglePerf,
  moodId,
  onMoodChange,
  dayCycleMode,
  onDayCycleChange,
  cameraMode,
  onCameraChange,
  carColorId,
  onColorChange,
  showTouch,
  onToggleTouch,
  isFullscreen,
  fullscreenSupported,
  onToggleFullscreen,
  graphics,
  onGraphicsChange,
}: PauseSettingsModalProps) {
  if (!open) return null;

  const effectiveTab: PauseMenuTab = isTitleMode ? 'settings' : tab;

  const updateGfx = <K extends keyof GraphicsSettings>(key: K, value: GraphicsSettings[K]) => {
    onGraphicsChange({ ...graphics, [key]: value });
  };

  return (
    <div
      data-modal-surface="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-6"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={effectiveTab === 'pause' ? 'Pause-Menü' : 'Einstellungen'}
        onClick={(e) => e.stopPropagation()}
        className="hud-surface flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl"
      >
        {/* Header + Tabs */}
        <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3 sm:px-5">
          <div className="flex items-center gap-1 rounded-lg bg-white/5 p-0.5">
            {!isTitleMode && (
              <button
                type="button"
                onClick={() => onTabChange('pause')}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  effectiveTab === 'pause'
                    ? 'bg-white/15 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Pause className="h-3.5 w-3.5" />
                <span>Pause</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onTabChange('settings')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                effectiveTab === 'settings'
                  ? 'bg-white/15 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Settings2 className="h-3.5 w-3.5" />
              <span>Einstellungen</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Menü schließen"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-slate-200 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          {effectiveTab === 'pause' ? (
            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-amber-400 px-5 py-3 text-sm font-bold text-[#14110b] transition-colors hover:bg-amber-300 focus-visible:outline-2 focus-visible:outline-amber-200"
              >
                <Play className="h-4 w-4 fill-current" />
                <span>Weiterfahren</span>
              </button>

              <button
                type="button"
                onClick={() => onTabChange('settings')}
                className="flex min-h-[44px] w-full items-center justify-between rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-white/[0.09]"
              >
                <span className="flex items-center gap-2.5">
                  <Settings2 className="h-4 w-4 text-amber-300" />
                  Einstellungen &amp; Grafik
                </span>
                <span className="text-xs text-slate-400">Öffnen</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onResetPosition();
                }}
                className="flex min-h-[44px] w-full items-center justify-between rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-white/[0.09]"
              >
                <span className="flex items-center gap-2.5">
                  <RotateCcw className="h-4 w-4 text-sky-300" />
                  Zurück zum Leuchtturm
                </span>
                <span className="text-xs text-slate-400">Reset</span>
              </button>

              <button
                type="button"
                onClick={onOpenKeybinds}
                className="flex min-h-[44px] w-full items-center justify-between rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-white/[0.09]"
              >
                <span className="flex items-center gap-2.5">
                  <Keyboard className="h-4 w-4 text-slate-300" />
                  Tastenbelegung
                </span>
                <span className="text-xs text-slate-400">Anpassen</span>
              </button>

              <button
                type="button"
                onClick={onTogglePerf}
                className="flex min-h-[44px] w-full items-center justify-between rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-white/[0.09]"
              >
                <span className="flex items-center gap-2.5">
                  <Activity className="h-4 w-4 text-emerald-300" />
                  Performance-Monitor (F3)
                </span>
                <span className={`text-xs font-semibold ${perfOpen ? 'text-emerald-300' : 'text-slate-400'}`}>
                  {perfOpen ? 'An' : 'Aus'}
                </span>
              </button>

              <div className="mt-2 border-t border-white/10 pt-3">
                <button
                  type="button"
                  onClick={onReturnToTitle}
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-2.5 text-sm font-medium text-slate-300 transition-colors hover:bg-white/[0.09] hover:text-white"
                >
                  <Home className="h-4 w-4" />
                  <span>Zum Startmenü</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-5">
              {/* 1. Welt & Tageszeit */}
              <section className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-white">Welt &amp; Tageszeit</h3>
                  <div className="flex items-center gap-0.5 rounded-lg bg-white/5 p-0.5 font-mono-tech text-[11px]">
                    {(
                      [
                        { id: 'paused', label: 'Stop' },
                        { id: 'auto1x', label: '1×' },
                        { id: 'auto4x', label: '4×' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onDayCycleChange(opt.id)}
                        className={`rounded-md px-2 py-1 transition-colors ${
                          dayCycleMode === opt.id
                            ? 'bg-amber-500/25 text-amber-200'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  {LIGHTING_MOODS.map((m) => {
                    const active = m.id === moodId;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => onMoodChange(m.id)}
                        title={m.shortDesc}
                        className={`flex min-h-[40px] items-center justify-center gap-2 rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors ${
                          active
                            ? 'border-amber-400/50 bg-white/15 text-white'
                            : 'border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/[0.09] hover:text-white'
                        }`}
                      >
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full border border-white/25"
                          style={{ background: m.swatch }}
                          aria-hidden="true"
                        />
                        <span className="truncate">{m.label}</span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* 2. Ansicht & Fahrzeug */}
              <section className="flex flex-col gap-3 border-t border-white/10 pt-4">
                <h3 className="text-xs font-semibold text-white">Ansicht &amp; Fahrzeug</h3>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="flex items-center gap-1.5 text-xs text-slate-300">
                    <Camera className="h-3.5 w-3.5 text-slate-400" />
                    Kamera
                  </span>
                  <div className="flex items-center gap-0.5 rounded-lg bg-white/5 p-0.5">
                    {CAMERA_OPTIONS.map((cam) => {
                      const active = cam.id === cameraMode;
                      return (
                        <button
                          key={cam.id}
                          type="button"
                          onClick={() => onCameraChange(cam.id)}
                          className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                            active
                              ? 'bg-amber-500/25 text-amber-200'
                              : 'text-slate-300 hover:bg-white/8 hover:text-white'
                          }`}
                        >
                          {cam.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs text-slate-300">Lackfarbe</span>
                  <div className="flex items-center gap-2">
                    {CAR_COLORS.map((c) => {
                      const active = c.id === carColorId;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => onColorChange(c.id, c.hex)}
                          title={c.label}
                          aria-label={`Autofarbe ${c.label}`}
                          className={`h-6 w-6 rounded-full transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-amber-400 ${
                            active
                              ? 'ring-2 ring-amber-300 ring-offset-2 ring-offset-[#0b0e16]'
                              : 'ring-1 ring-white/25'
                          }`}
                          style={{ backgroundColor: c.swatch }}
                        />
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="flex items-center gap-1.5 text-xs text-slate-300">
                    <Smartphone className="h-3.5 w-3.5 text-slate-400" />
                    Touch-Steuerung
                  </span>
                  <button
                    type="button"
                    onClick={onToggleTouch}
                    aria-pressed={showTouch}
                    className={`min-h-[34px] rounded-lg border px-3 py-1 text-xs font-semibold transition-colors ${
                      showTouch
                        ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                        : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {showTouch ? 'Eingeblendet' : 'Ausgeblendet'}
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="flex items-center gap-1.5 text-xs text-slate-300">
                    {isFullscreen ? (
                      <Minimize2 className="h-3.5 w-3.5 text-amber-300" />
                    ) : (
                      <Maximize2 className="h-3.5 w-3.5 text-slate-400" />
                    )}
                    Vollbildmodus
                  </span>
                  <button
                    type="button"
                    onClick={onToggleFullscreen}
                    disabled={!fullscreenSupported}
                    aria-pressed={isFullscreen}
                    className={`min-h-[34px] rounded-lg border px-3 py-1 text-xs font-semibold transition-colors ${
                      !fullscreenSupported
                        ? 'cursor-not-allowed border-white/10 bg-white/5 text-slate-500'
                        : isFullscreen
                          ? 'border-amber-400/50 bg-amber-500/20 text-amber-200'
                          : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {!fullscreenSupported
                      ? 'Nicht unterstützt'
                      : isFullscreen
                        ? 'Aktiv'
                        : 'Aus'}
                  </button>
                </div>
              </section>

              {/* 3. Grafik & Leistung */}
              <section className="flex flex-col gap-3 border-t border-white/10 pt-4">
                <h3 className="text-xs font-semibold text-white">Grafik &amp; Leistung</h3>

                {/* Auflösungsskala */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs text-slate-200">Auflösung</span>
                    <span className="font-mono-tech text-[11px] text-amber-300">
                      {Math.round(graphics.resolutionScale * 100)}%
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-1 rounded-lg bg-white/5 p-0.5 font-mono-tech text-xs">
                    {RESOLUTION_SCALE_OPTIONS.map((opt) => {
                      const active = Math.abs(graphics.resolutionScale - opt.value) < 0.01;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => updateGfx('resolutionScale', opt.value)}
                          className={`min-h-[36px] rounded-md py-1 font-medium transition-colors ${
                            active
                              ? 'bg-amber-500/25 text-amber-200'
                              : 'text-slate-300 hover:bg-white/10 hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Niedrigere Prozentwerte entlasten Tablets und hohe Bildschirme spürbar.
                  </p>
                </div>

                {/* Maximale FPS */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs text-slate-200">Maximale FPS</span>
                    <span className="font-mono-tech text-[11px] text-amber-300">
                      {graphics.maxFps === 0 ? 'Unbegrenzt' : `${graphics.maxFps} FPS`}
                    </span>
                  </div>
                  <div className="grid grid-cols-6 gap-1 rounded-lg bg-white/5 p-0.5 font-mono-tech text-xs">
                    {MAX_FPS_OPTIONS.map((opt) => {
                      const active = graphics.maxFps === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => updateGfx('maxFps', opt.value as MaxFpsOption)}
                          className={`min-h-[36px] rounded-md py-1 font-medium transition-colors ${
                            active
                              ? 'bg-amber-500/25 text-amber-200'
                              : 'text-slate-300 hover:bg-white/10 hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  <ToggleRow
                    label="Bloom (Lichtglanz)"
                    hint="Weiches Leuchten um Laternen, Fenster und Sonne."
                    enabled={graphics.bloomEnabled}
                    onToggle={() => updateGfx('bloomEnabled', !graphics.bloomEnabled)}
                  />
                  <ToggleRow
                    label="Schatten"
                    hint="Sonnen- und Gebäudeschatten. Aus spart deutlich GPU-Zeit."
                    enabled={graphics.shadowsEnabled}
                    onToggle={() => updateGfx('shadowsEnabled', !graphics.shadowsEnabled)}
                  />
                  <ToggleRow
                    label="Atmosphärischer Nebel"
                    hint="Tiefennebel am Horizont für Stimmung und weiche Übergänge."
                    enabled={graphics.fogEnabled}
                    onToggle={() => updateGfx('fogEnabled', !graphics.fogEnabled)}
                  />
                </div>

                {/* Verkehrsdichte (Autos, LKW & Traktor) */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs text-slate-200">Verkehr (Autos &amp; LKW)</span>
                    <span className="font-mono-tech text-[11px] text-amber-300">
                      {TRAFFIC_DENSITY_OPTIONS.find((o) => o.value === graphics.trafficDensity)?.hint ?? ''}
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-1 rounded-lg bg-white/5 p-0.5 text-[11px] sm:text-xs">
                    {TRAFFIC_DENSITY_OPTIONS.map((opt) => {
                      const active = graphics.trafficDensity === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => updateGfx('trafficDensity', opt.value as TrafficDensity)}
                          className={`min-h-[36px] rounded-md px-1 py-1 font-medium leading-tight transition-colors ${
                            active
                              ? 'bg-amber-500/25 text-amber-200'
                              : 'text-slate-300 hover:bg-white/10 hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Steuert alle KI-Autos, LKW, geparkten Wagen und den Traktor.
                  </p>
                </div>

                {/*
                  Zukünftige rechenintensivere Grafik-Optionen hier ergänzen:
                  - Dynamisches Wetter / Regen-Partikel (weatherEnabled)
                  - Dichter / volumetrischer Nebel-Shader (volumetricFogEnabled)
                  - Sichtweite / Chunk-Radius für Gelände & Natur (viewDistanceScale)
                  - Echtzeit-Spiegelungen / Wasser-Reflektionen (reflectionsEnabled)
                  - Umgebungsverdeckung / SSAO (ssaoEnabled)
                */}
              </section>

              {/* 4. Werkzeuge */}
              <section className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-4">
                <button
                  type="button"
                  onClick={onOpenKeybinds}
                  className="flex min-h-[38px] items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 hover:text-white"
                >
                  <Keyboard className="h-3.5 w-3.5" />
                  <span>Tastenbelegung</span>
                </button>
                <button
                  type="button"
                  onClick={onTogglePerf}
                  className={`flex min-h-[38px] items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                    perfOpen
                      ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                      : 'border-white/10 bg-white/5 text-slate-200 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Activity className="h-3.5 w-3.5" />
                  <span>Performance-Test (F3)</span>
                </button>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
