import { ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Lightbulb,
  LightbulbOff,
  Music,
  RotateCcw,
  SlidersHorizontal,
  Smartphone,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { CityDriveEngine, ControlState } from './city/engine';
import {
  CAR_COLORS,
  CameraMode,
  HudSnapshot,
  LIGHTING_MOODS,
  LightingMoodId,
  MiniMapData,
} from './city/types';
import { MiniMap } from './components/MiniMap';

const CAMERA_OPTIONS: Array<{ id: CameraMode; label: string }> = [
  { id: 'chase', label: 'Verfolgung' },
  { id: 'hood', label: 'Dach' },
  { id: 'cinema', label: 'Kino' },
];

function detectInitialTouch(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(pointer: coarse)').matches ||
    window.matchMedia('(any-pointer: coarse)').matches ||
    navigator.maxTouchPoints > 0
  );
}

interface TouchButtonProps {
  label: string;
  control: keyof ControlState;
  onChange: (key: keyof ControlState, active: boolean) => void;
  className?: string;
  activeClassName?: string;
  children: ReactNode;
}

function TouchButton({
  label,
  control,
  onChange,
  className = '',
  activeClassName = 'bg-white/25 text-white scale-95 border-white/40',
  children,
}: TouchButtonProps) {
  const [pressed, setPressed] = useState(false);

  const press = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unavailable on legacy browsers
    }
    setPressed(true);
    onChange(control, true);
  };

  const release = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
    setPressed(false);
    onChange(control, false);
  };

  return (
    <button
      type="button"
      aria-label={label}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onDragStart={(e) => e.preventDefault()}
      onPointerDown={press}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={() => {
        setPressed(false);
        onChange(control, false);
      }}
      className={`touch-control-btn hud-surface flex items-center justify-center rounded-2xl border transition-transform duration-75 ${
        pressed ? activeClassName : 'text-white/90'
      } ${className}`}
    >
      {children}
    </button>
  );
}

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<CityDriveEngine | null>(null);

  const [moodId, setMoodId] = useState<LightingMoodId>('abendrot');
  const [cameraMode, setCameraMode] = useState<CameraMode>('chase');
  const [carColorId, setCarColorId] = useState<string>(CAR_COLORS[0].id);
  const [headlightsOn, setHeadlightsOn] = useState<boolean>(true);
  const [audioMuted, setAudioMuted] = useState<boolean>(false);
  const [musicEnabled, setMusicEnabled] = useState<boolean>(true);
  const [showTouch, setShowTouch] = useState<boolean>(() => detectInitialTouch());
  const [hudHidden, setHudHidden] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return detectInitialTouch() || window.innerWidth < 1024;
  });
  const [contextLost, setContextLost] = useState<boolean>(false);
  const [miniMapData, setMiniMapData] = useState<MiniMapData | null>(null);
  const [hud, setHud] = useState<HudSnapshot>({
    speedKmh: 0,
    gear: 'N',
    headingRad: 0,
    carX: -20,
    carZ: 128,
    elevation: 4,
    boosting: false,
    drifting: false,
    headlightsOn: true,
  });

  const initialMoodRef = useRef(moodId);
  const initialColorRef = useRef(CAR_COLORS[0].hex);

  // Fallback: detect touch on first actual touch event (hybrid devices)
  useEffect(() => {
    if (showTouch) return;
    const onFirstTouch = () => {
      setShowTouch(true);
    };
    window.addEventListener('touchstart', onFirstTouch, { once: true, passive: true });
    return () => window.removeEventListener('touchstart', onFirstTouch);
  }, [showTouch]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = new CityDriveEngine(
      container,
      initialMoodRef.current,
      initialColorRef.current,
      {
        onHudUpdate: (snapshot) => setHud(snapshot),
        onMiniMapReady: (data) => {
          setMiniMapData(data);
        },
        onHeadlightsChange: (on) => setHeadlightsOn(on),
        onContextLost: () => setContextLost(true),
        onContextRestored: () => setContextLost(false),
      }
    );
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleMoodChange = useCallback((nextId: LightingMoodId) => {
    setMoodId(nextId);
    engineRef.current?.setLightingMood(nextId);
  }, []);

  const handleCameraChange = useCallback((nextMode: CameraMode) => {
    setCameraMode(nextMode);
    engineRef.current?.setCameraMode(nextMode);
  }, []);

  const handleColorChange = useCallback((colorId: string, hex: number) => {
    setCarColorId(colorId);
    engineRef.current?.setCarColor(hex);
  }, []);

  const handleToggleHeadlights = useCallback(() => {
    engineRef.current?.toggleHeadlights();
  }, []);

  const handleToggleAudio = useCallback(() => {
    setAudioMuted((prev) => {
      const next = !prev;
      engineRef.current?.setAudioMuted(next);
      return next;
    });
  }, []);

  const handleToggleMusic = useCallback(() => {
    setMusicEnabled((prev) => {
      const next = !prev;
      engineRef.current?.setMusicEnabled(next);
      return next;
    });
  }, []);

  const handleResetPosition = useCallback(() => {
    engineRef.current?.resetPosition();
  }, []);

  const setTouch = useCallback((key: keyof ControlState, active: boolean) => {
    engineRef.current?.setTouchControl(key, active);
  }, []);

  // App-level convenience shortcuts (L, C, R, H, M)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.repeat) return;
      if (e.code === 'KeyL') {
        engineRef.current?.toggleHeadlights();
      } else if (e.code === 'KeyC') {
        setCameraMode((prev) => {
          const idx = CAMERA_OPTIONS.findIndex((o) => o.id === prev);
          const next = CAMERA_OPTIONS[(idx + 1) % CAMERA_OPTIONS.length].id;
          engineRef.current?.setCameraMode(next);
          return next;
        });
      } else if (e.code === 'KeyR') {
        engineRef.current?.resetPosition();
      } else if (e.code === 'KeyH') {
        setHudHidden((prev) => !prev);
      } else if (e.code === 'KeyM') {
        setMusicEnabled((prev) => {
          const next = !prev;
          engineRef.current?.setMusicEnabled(next);
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const activeMood = LIGHTING_MOODS.find((m) => m.id === moodId) ?? LIGHTING_MOODS[0];

  return (
    <div
      className="relative h-screen w-screen overflow-hidden bg-[#090b10]"
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Isolated WebGL canvas mount container */}
      <div
        ref={mountRef}
        className="touch-control-btn absolute inset-0 h-full w-full"
      />

      {/* Minimal top-left title & active lighting mood (zero seed clutter!) */}
      <header className="pointer-events-none fixed left-4 top-4 z-20 flex flex-col gap-0.5 sm:left-5 sm:top-5">
        <h1 className="font-display text-xl font-bold tracking-tight text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.65)] sm:text-2xl">
          Lichtstadt
        </h1>
        <p className="font-mono-tech text-[11px] text-slate-200/85 drop-shadow-[0_1px_6px_rgba(0,0,0,0.75)] sm:text-xs">
          <span>Insel</span>
          <span className="mx-1.5 opacity-60" aria-hidden="true">·</span>
          <span>{activeMood.label}</span>
        </p>
      </header>

      {/* Compact live speed & minimap readout when dock is collapsed */}
      {hudHidden && (
        <div className="pointer-events-none fixed right-4 top-4 z-20 flex items-center gap-2.5 sm:right-5 sm:top-5">
          <div className="hud-surface-subtle flex items-center gap-2.5 rounded-xl px-3 py-1.5">
            <div className="flex flex-col items-end">
              <div className="flex items-baseline gap-1">
                <span
                  className={`font-display text-xl leading-none font-bold tabular-nums ${
                    hud.boosting ? 'text-sky-300' : 'text-white'
                  }`}
                >
                  {hud.speedKmh}
                </span>
                <span className="text-[10px] font-medium text-slate-400">km/h</span>
              </div>
              <span className="font-mono-tech text-[10px] text-slate-300">
                Gang {hud.gear}
                {hud.drifting ? ' · Drift' : ''}
              </span>
            </div>
            <div className="hidden sm:block">
              <MiniMap
                data={miniMapData}
                carX={hud.carX}
                carZ={hud.carZ}
                headingRad={hud.headingRad}
              />
            </div>
          </div>
        </div>
      )}

      {/* WebGL Context Lost fallback */}
      {contextLost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#090b10]/95 p-6 text-center">
          <div className="hud-surface max-w-sm rounded-2xl p-6">
            <h2 className="font-display text-lg font-semibold text-white">
              3D-Grafik unterbrochen
            </h2>
            <p className="mt-2 text-sm text-slate-300">
              Der WebGL-Kontext wurde verloren. Die Ansicht wird automatisch wiederhergestellt oder lade die Seite neu.
            </p>
          </div>
        </div>
      )}

      {/* Dedicated Multi-Touch Driving Controls */}
      {showTouch && (
        <>
          <div
            className="fixed bottom-5 left-4 z-30 flex items-end gap-2.5 sm:bottom-6 sm:left-6 sm:gap-3"
            onContextMenu={(e) => e.preventDefault()}
          >
            <TouchButton
              label="Links lenken"
              control="left"
              onChange={setTouch}
              className="h-16 w-16 sm:h-[72px] sm:w-[72px]"
            >
              <ChevronLeft className="h-8 w-8" />
            </TouchButton>
            <TouchButton
              label="Rechts lenken"
              control="right"
              onChange={setTouch}
              className="h-16 w-16 sm:h-[72px] sm:w-[72px]"
            >
              <ChevronRight className="h-8 w-8" />
            </TouchButton>
          </div>

          <div
            className="fixed bottom-5 right-4 z-30 flex flex-col items-end gap-2 sm:bottom-6 sm:right-6 sm:gap-2.5"
            onContextMenu={(e) => e.preventDefault()}
          >
            <div className="flex gap-2">
              <TouchButton
                label="Drift"
                control="brake"
                onChange={setTouch}
                activeClassName="bg-amber-400/35 text-amber-100 scale-95 border-amber-300/60"
                className="h-10 px-3 text-[11px] font-semibold"
              >
                Drift
              </TouchButton>
              <TouchButton
                label="Boost"
                control="boost"
                onChange={setTouch}
                activeClassName="bg-sky-400/35 text-sky-100 scale-95 border-sky-300/60"
                className="h-10 gap-1 px-3 text-[11px] font-semibold text-sky-200"
              >
                <Zap className="h-3.5 w-3.5" />
                Boost
              </TouchButton>
            </div>
            <div className="flex items-end gap-2.5 sm:gap-3">
              <TouchButton
                label="Bremse / Rückwärts"
                control="backward"
                onChange={setTouch}
                activeClassName="bg-rose-500/35 text-rose-100 scale-95 border-rose-300/60"
                className="h-16 w-14 flex-col gap-0.5 text-[10px] font-semibold sm:h-[72px] sm:w-16"
              >
                <ArrowDown className="h-5 w-5" />
                <span>Bremse</span>
              </TouchButton>
              <TouchButton
                label="Gas geben"
                control="forward"
                onChange={setTouch}
                activeClassName="bg-amber-400/45 text-white scale-95 border-amber-300/80"
                className="h-16 w-16 flex-col gap-0.5 border-amber-400/40 text-[10px] font-semibold text-amber-200 sm:h-[72px] sm:w-[76px]"
              >
                <ArrowUp className="h-5 w-5" />
                <span>Gas</span>
              </TouchButton>
            </div>
          </div>
        </>
      )}

      {/* Unified Collapsible Control Dock */}
      <div
        className={`fixed left-1/2 z-40 flex w-[calc(100vw-24px)] max-w-[1000px] -translate-x-1/2 flex-col items-center transition-transform duration-250 ease-out ${
          showTouch && !hudHidden ? 'bottom-40 sm:bottom-44' : 'bottom-4 sm:bottom-5'
        }`}
      >
        <button
          type="button"
          onClick={() => setHudHidden((prev) => !prev)}
          onContextMenu={(e) => e.preventDefault()}
          className="touch-control-btn hud-surface-subtle -mb-px flex items-center gap-1.5 rounded-t-xl border-b-0 px-3.5 py-1.5 text-[11px] font-medium text-slate-200 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-2 focus-visible:outline-amber-400"
          aria-expanded={!hudHidden}
          title="Einstellungen ein-/ausblenden (H)"
        >
          {hudHidden ? (
            <>
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span className="whitespace-nowrap">Einstellungen</span>
              <ChevronUp className="h-3.5 w-3.5" />
            </>
          ) : (
            <>
              <ChevronDown className="h-3.5 w-3.5" />
              <span className="whitespace-nowrap">Ausblenden</span>
            </>
          )}
        </button>

        {!hudHidden && (
          <div className="hud-surface flex max-h-[52vh] w-full flex-col gap-2.5 overflow-y-auto rounded-2xl px-3.5 py-3 sm:w-fit sm:max-w-full sm:px-4">
            <div className="flex flex-wrap items-center justify-center gap-x-3.5 gap-y-2.5">
              {/* Island Radar Minimap + Speedometer */}
              <div className="flex items-center gap-2.5 pr-1 lg:border-r lg:border-white/10 lg:pr-3.5">
                <MiniMap
                  data={miniMapData}
                  carX={hud.carX}
                  carZ={hud.carZ}
                  headingRad={hud.headingRad}
                />
                <div className="flex min-w-[68px] flex-col">
                  <div className="flex items-baseline gap-1">
                    <span
                      className={`font-display text-2xl leading-none font-bold tabular-nums transition-colors sm:text-3xl ${
                        hud.boosting ? 'text-sky-300' : 'text-white'
                      }`}
                    >
                      {hud.speedKmh}
                    </span>
                    <span className="text-[11px] font-medium text-slate-400">km/h</span>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 font-mono-tech text-[11px] text-slate-300">
                    <span>Gang {hud.gear}</span>
                    {hud.drifting && (
                      <>
                        <span className="opacity-50" aria-hidden="true">·</span>
                        <span className="text-amber-300">Drift</span>
                      </>
                    )}
                    {hud.boosting && (
                      <>
                        <span className="opacity-50" aria-hidden="true">·</span>
                        <span className="text-sky-300">Boost</span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Lighting Mood Selector */}
              <div className="flex max-w-full flex-col gap-1">
                <span className="text-[11px] font-medium text-slate-400">Lichtstimmung</span>
                <div className="flex flex-wrap items-center justify-center gap-1 rounded-lg bg-white/5 p-0.5">
                  {LIGHTING_MOODS.map((m) => {
                    const active = m.id === moodId;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => handleMoodChange(m.id)}
                        title={m.shortDesc}
                        className={`flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-amber-400 ${
                          active
                            ? 'bg-white/15 text-white'
                            : 'text-slate-300 hover:bg-white/8 hover:text-white'
                        }`}
                      >
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full border border-white/25"
                          style={{ background: m.swatch }}
                          aria-hidden="true"
                        />
                        <span>{m.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Camera View Selector */}
              <div className="flex flex-col gap-1">
                <span className="flex items-center gap-1 text-[11px] font-medium text-slate-400">
                  <Camera className="h-3 w-3" aria-hidden="true" />
                  Kamera
                </span>
                <div className="flex items-center gap-0.5 rounded-lg bg-white/5 p-0.5">
                  {CAMERA_OPTIONS.map((cam) => {
                    const active = cam.id === cameraMode;
                    return (
                      <button
                        key={cam.id}
                        type="button"
                        onClick={() => handleCameraChange(cam.id)}
                        className={`rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-amber-400 ${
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

              {/* Car Paint Swatches */}
              <div className="flex flex-col gap-1">
                <span className="text-[11px] font-medium text-slate-400">Lack</span>
                <div className="flex h-[32px] items-center gap-1.5">
                  {CAR_COLORS.map((c) => {
                    const active = c.id === carColorId;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => handleColorChange(c.id, c.hex)}
                        title={c.label}
                        aria-label={`Autofarbe ${c.label}`}
                        className={`h-5 w-5 rounded-full transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-amber-400 ${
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

              {/* Action Icon Buttons */}
              <div className="flex flex-wrap items-center justify-center gap-1.5 lg:border-l lg:border-white/10 lg:pl-3">
                <button
                  type="button"
                  onClick={() => setShowTouch((prev) => !prev)}
                  title="Touch-Tasten ein-/ausblenden"
                  aria-label="Touch-Tasten umschalten"
                  className={`flex h-9 w-9 items-center justify-center rounded-lg border transition-colors focus-visible:outline-2 focus-visible:outline-amber-400 ${
                    showTouch
                      ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Smartphone className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  onClick={handleToggleHeadlights}
                  title="Scheinwerfer umschalten (L)"
                  aria-label="Scheinwerfer umschalten"
                  className={`flex h-9 w-9 items-center justify-center rounded-lg border transition-colors focus-visible:outline-2 focus-visible:outline-amber-400 ${
                    headlightsOn
                      ? 'border-amber-400/50 bg-amber-500/20 text-amber-200'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {headlightsOn ? (
                    <Lightbulb className="h-4 w-4" />
                  ) : (
                    <LightbulbOff className="h-4 w-4" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleToggleAudio}
                  title={audioMuted ? 'Ton einschalten' : 'Ton ausschalten'}
                  aria-label={audioMuted ? 'Ton einschalten' : 'Ton ausschalten'}
                  className={`flex h-9 w-9 items-center justify-center rounded-lg border transition-colors focus-visible:outline-2 focus-visible:outline-amber-400 ${
                    !audioMuted
                      ? 'border-white/25 bg-white/15 text-white'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {audioMuted ? (
                    <VolumeX className="h-4 w-4" />
                  ) : (
                    <Volume2 className="h-4 w-4" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleToggleMusic}
                  title={musicEnabled ? 'Musik ausschalten (M)' : 'Musik einschalten (M)'}
                  aria-label={musicEnabled ? 'Musik ausschalten' : 'Musik einschalten'}
                  className={`flex h-9 w-9 items-center justify-center rounded-lg border transition-colors focus-visible:outline-2 focus-visible:outline-amber-400 ${
                    musicEnabled && !audioMuted
                      ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Music className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  onClick={handleResetPosition}
                  title="Zurück zur Küstenstraße (R)"
                  aria-label="Position zurücksetzen"
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-300 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-amber-400"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Subtle one-line German key hint on desktop non-touch viewports */}
            {!showTouch && (
              <div className="hidden flex-wrap items-center justify-center gap-2 border-t border-white/10 pt-2 text-[11px] text-slate-400 lg:flex">
                <span>WASD / Pfeile: Fahren</span>
                <span aria-hidden="true">·</span>
                <span>Leertaste: Drift</span>
                <span aria-hidden="true">·</span>
                <span>Shift: Boost</span>
                <span aria-hidden="true">·</span>
                <span>E: Hupe</span>
                <span aria-hidden="true">·</span>
                <span>M: Musik</span>
                <span aria-hidden="true">·</span>
                <span>C: Kamera</span>
                <span aria-hidden="true">·</span>
                <span>L: Licht</span>
                <span aria-hidden="true">·</span>
                <span>R: Zurücksetzen</span>
                <span aria-hidden="true">·</span>
                <span>H: Ausblenden</span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
