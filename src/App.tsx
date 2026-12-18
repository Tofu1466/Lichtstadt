import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Lightbulb,
  LightbulbOff,
  RotateCcw,
  Shuffle,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { CityDriveEngine, ControlState } from './city/engine';
import { generateRandomSeed } from './city/random';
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

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<CityDriveEngine | null>(null);

  const [seed, setSeed] = useState<number>(() => generateRandomSeed());
  const [moodId, setMoodId] = useState<LightingMoodId>('abendrot');
  const [cameraMode, setCameraMode] = useState<CameraMode>('chase');
  const [carColorId, setCarColorId] = useState<string>(CAR_COLORS[0].id);
  const [headlightsOn, setHeadlightsOn] = useState<boolean>(true);
  const [audioMuted, setAudioMuted] = useState<boolean>(true);
  const [hudHidden, setHudHidden] = useState<boolean>(false);
  const [contextLost, setContextLost] = useState<boolean>(false);
  const [miniMapData, setMiniMapData] = useState<MiniMapData | null>(null);
  const [hud, setHud] = useState<HudSnapshot>({
    speedKmh: 0,
    gear: 'N',
    headingRad: 0,
    carX: 0,
    carZ: 0,
    boosting: false,
    drifting: false,
    headlightsOn: true,
  });

  const initialSeedRef = useRef(seed);
  const initialMoodRef = useRef(moodId);
  const initialColorRef = useRef(CAR_COLORS[0].hex);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = new CityDriveEngine(
      container,
      initialSeedRef.current,
      initialMoodRef.current,
      initialColorRef.current,
      {
        onHudUpdate: (snapshot) => setHud(snapshot),
        onMiniMapReady: (data, activeSeed) => {
          setMiniMapData(data);
          setSeed(activeSeed);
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

  const handleRegenerateCity = useCallback(() => {
    const nextSeed = generateRandomSeed();
    engineRef.current?.regenerateCity(nextSeed);
  }, []);

  const handleResetPosition = useCallback(() => {
    engineRef.current?.resetPosition();
  }, []);

  const setTouch = useCallback((key: keyof ControlState, active: boolean) => {
    engineRef.current?.setTouchControl(key, active);
  }, []);

  // App-level convenience shortcuts (L, C, R, H, N)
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
      } else if (e.code === 'KeyN') {
        engineRef.current?.regenerateCity(generateRandomSeed());
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const activeMood = LIGHTING_MOODS.find((m) => m.id === moodId) ?? LIGHTING_MOODS[0];

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#090b10]">
      {/* Isolated WebGL canvas mount container */}
      <div ref={mountRef} className="absolute inset-0 h-full w-full" />

      {/* Minimal top-left title & metadata */}
      <header className="pointer-events-none fixed left-5 top-5 z-20 flex flex-col gap-0.5">
        <h1 className="font-display text-2xl font-bold tracking-tight text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.65)]">
          Lichtstadt
        </h1>
        <p className="font-mono-tech text-xs text-slate-200/85 drop-shadow-[0_1px_6px_rgba(0,0,0,0.75)]">
          <span>Seed {seed}</span>
          <span className="mx-1.5 opacity-60" aria-hidden="true">·</span>
          <span>{activeMood.label}</span>
        </p>
      </header>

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

      {/* Touch driving controls (only visible on small/touch screens when HUD is open) */}
      {!hudHidden && (
        <div className="pointer-events-none fixed inset-x-4 bottom-40 z-20 flex items-end justify-between md:hidden">
          <div className="pointer-events-auto flex gap-2">
            <button
              type="button"
              onPointerDown={() => setTouch('left', true)}
              onPointerUp={() => setTouch('left', false)}
              onPointerLeave={() => setTouch('left', false)}
              onPointerCancel={() => setTouch('left', false)}
              className="hud-surface flex h-12 w-12 items-center justify-center rounded-xl text-base font-bold text-white active:bg-white/20"
              aria-label="Links lenken"
            >
              ‹
            </button>
            <button
              type="button"
              onPointerDown={() => setTouch('right', true)}
              onPointerUp={() => setTouch('right', false)}
              onPointerLeave={() => setTouch('right', false)}
              onPointerCancel={() => setTouch('right', false)}
              className="hud-surface flex h-12 w-12 items-center justify-center rounded-xl text-base font-bold text-white active:bg-white/20"
              aria-label="Rechts lenken"
            >
              ›
            </button>
          </div>
          <div className="pointer-events-auto flex gap-2">
            <button
              type="button"
              onPointerDown={() => setTouch('backward', true)}
              onPointerUp={() => setTouch('backward', false)}
              onPointerLeave={() => setTouch('backward', false)}
              onPointerCancel={() => setTouch('backward', false)}
              className="hud-surface flex h-12 w-14 items-center justify-center rounded-xl text-xs font-semibold text-white active:bg-white/20"
            >
              Bremse
            </button>
            <button
              type="button"
              onPointerDown={() => setTouch('forward', true)}
              onPointerUp={() => setTouch('forward', false)}
              onPointerLeave={() => setTouch('forward', false)}
              onPointerCancel={() => setTouch('forward', false)}
              className="hud-surface flex h-12 w-14 items-center justify-center rounded-xl text-xs font-semibold text-amber-300 active:bg-amber-400/25"
            >
              Gas
            </button>
          </div>
        </div>
      )}

      {/* Unified Collapsible Bottom Control Dock (Zero Viewport Flank Occlusion) */}
      <div
        className="transition-dock fixed bottom-5 left-1/2 z-30 flex w-fit max-w-[95vw] -translate-x-1/2 flex-col items-center transition-transform duration-300 ease-out"
        style={{
          transform: hudHidden ? 'translate(-50%, calc(100% - 34px))' : 'translate(-50%, 0)',
        }}
      >
        {/* Collapse / Expand tab */}
        <button
          type="button"
          onClick={() => setHudHidden((prev) => !prev)}
          className="hud-surface-subtle -mb-px flex items-center gap-1.5 rounded-t-xl border-b-0 px-3.5 py-1 text-[11px] font-medium text-slate-200 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-amber-400"
          aria-expanded={!hudHidden}
          title="HUD ein-/ausblenden (H)"
        >
          {hudHidden ? (
            <>
              <ChevronUp className="h-3.5 w-3.5" />
              <span className="whitespace-nowrap">Steuerung zeigen</span>
            </>
          ) : (
            <>
              <ChevronDown className="h-3.5 w-3.5" />
              <span className="whitespace-nowrap">Ausblenden</span>
            </>
          )}
        </button>

        {/* Main Dock Panel */}
        <div className="hud-surface flex flex-col gap-2.5 rounded-2xl px-4 py-3">
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2.5 md:flex-nowrap">
            {/* Radar Minimap + Speedometer */}
            <div className="flex items-center gap-3 pr-2 md:border-r md:border-white/10 md:pr-4">
              <MiniMap
                data={miniMapData}
                carX={hud.carX}
                carZ={hud.carZ}
                headingRad={hud.headingRad}
              />
              <div className="flex min-w-[74px] flex-col">
                <div className="flex items-baseline gap-1">
                  <span
                    className={`font-display text-3xl leading-none font-bold tabular-nums transition-colors ${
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
            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-slate-400">Lichtstimmung</span>
              <div className="flex items-center gap-1 rounded-lg bg-white/5 p-0.5">
                {LIGHTING_MOODS.map((m) => {
                  const active = m.id === moodId;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => handleMoodChange(m.id)}
                      title={m.shortDesc}
                      className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-amber-400 ${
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
            <div className="flex items-center gap-1.5 pl-1 md:border-l md:border-white/10 md:pl-3.5">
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
                title={audioMuted ? 'Motorensound einschalten' : 'Ton ausschalten'}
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
                onClick={handleResetPosition}
                title="Auf Straße zurücksetzen (R)"
                aria-label="Position zurücksetzen"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-300 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-amber-400"
              >
                <RotateCcw className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={handleRegenerateCity}
                title="Neue zufällige Stadt generieren (N)"
                className="flex h-9 items-center gap-1.5 rounded-lg bg-amber-500 px-3 text-xs font-semibold text-[#111318] whitespace-nowrap transition-colors hover:bg-amber-400 focus-visible:outline-2 focus-visible:outline-amber-300"
              >
                <Shuffle className="h-3.5 w-3.5" />
                <span>Neue Stadt</span>
              </button>
            </div>
          </div>

          {/* Subtle one-line German key hint */}
          <div className="hidden items-center justify-center gap-2 border-t border-white/10 pt-2 text-[11px] text-slate-400 md:flex">
            <span>WASD / Pfeile: Fahren</span>
            <span aria-hidden="true">·</span>
            <span>Leertaste: Drift</span>
            <span aria-hidden="true">·</span>
            <span>Shift: Boost</span>
            <span aria-hidden="true">·</span>
            <span>C: Kamera</span>
            <span aria-hidden="true">·</span>
            <span>L: Licht</span>
            <span aria-hidden="true">·</span>
            <span>R: Zurücksetzen</span>
            <span aria-hidden="true">·</span>
            <span>H: Ausblenden</span>
          </div>
        </div>
      </div>
    </div>
  );
}
