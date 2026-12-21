import { ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import {
  Armchair,
  ArrowDown,
  ArrowUp,
  CarFront,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Compass,
  Footprints,
  Fuel,
  Lightbulb,
  LightbulbOff,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  Music,
  Pause,
  Plane,
  Settings2,
  Smartphone,
  Volume2,
  VolumeX,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import {
  isFullscreenActive,
  isFullscreenSupported,
  toggleFullscreen,
} from './city/fullscreen';
import { formatDayTime, hourToMoodId } from './city/dayNight';
import { CityDriveEngine, ControlState } from './city/engine';
import {
  loadGraphicsSettings,
  saveGraphicsSettings,
} from './city/graphicsSettings';
import {
  formatKeyCode,
  KeybindMap,
  loadKeybinds,
  matchesKeybind,
  saveKeybinds,
} from './city/keybinds';
import {
  CAR_COLORS,
  CameraMode,
  CarUpgrades,
  DayCycleMode,
  GraphicsSettings,
  HudSnapshot,
  LIGHTING_MOODS,
  LightingMoodId,
  MiniMapData,
  PerfStats,
} from './city/types';
import { UPGRADE_ITEMS } from './city/upgrades';
import { FullMapModal } from './components/FullMapModal';
import { KeybindsModal } from './components/KeybindsModal';
import { MiniMap } from './components/MiniMap';
import { PauseMenuTab, PauseSettingsModal } from './components/PauseSettingsModal';
import { PerfOverlay } from './components/PerfOverlay';
import { SpeedometerGauge } from './components/SpeedometerGauge';
import { TitleScreen } from './components/TitleScreen';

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
    setPressed((prev) => (prev ? false : prev));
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
        setPressed((prev) => {
          if (prev) onChange(control, false);
          return false;
        });
      }}
      className={`touch-control-btn hud-surface flex items-center justify-center rounded-2xl border transition-transform duration-75 ${
        pressed ? activeClassName : 'text-white/90'
      } ${className}`}
    >
      {children}
    </button>
  );
}

interface TouchJoystickProps {
  onMove: (x: number, y: number) => void;
  ariaLabel?: string;
  accentClass?: string;
  hintLabel?: string;
}

function TouchJoystick({
  onMove,
  ariaLabel = 'Lauf-Joystick',
  accentClass = 'border-amber-300/60 bg-amber-400/30',
  hintLabel,
}: TouchJoystickProps) {
  const padRef = useRef<HTMLDivElement | null>(null);
  const activeIdRef = useRef<number | null>(null);
  const [thumb, setThumb] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const maxRadius = 40;

  const updateFromClient = (clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxRadius) {
      dx = (dx / dist) * maxRadius;
      dy = (dy / dist) * maxRadius;
    }
    setThumb({ x: dx, y: dy });
    onMove(dx / maxRadius, dy / maxRadius);
  };

  const reset = () => {
    if (activeIdRef.current === null) return;
    activeIdRef.current = null;
    setThumb((prev) => (prev.x === 0 && prev.y === 0 ? prev : { x: 0, y: 0 }));
    onMove(0, 0);
  };

  return (
    <div
      ref={padRef}
      role="application"
      aria-label={ariaLabel}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (activeIdRef.current !== null) return;
        activeIdRef.current = e.pointerId;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
        updateFromClient(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        if (activeIdRef.current !== e.pointerId) return;
        e.preventDefault();
        updateFromClient(e.clientX, e.clientY);
      }}
      onPointerUp={(e) => {
        if (activeIdRef.current !== e.pointerId) return;
        e.preventDefault();
        try {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        } catch {
          // Ignore
        }
        reset();
      }}
      onPointerCancel={(e) => {
        if (activeIdRef.current === e.pointerId) reset();
      }}
      onLostPointerCapture={reset}
      className="touch-control-btn hud-surface relative flex h-[116px] w-[116px] touch-none items-center justify-center rounded-full border border-white/20 sm:h-[126px] sm:w-[126px]"
    >
      <div className="pointer-events-none h-20 w-20 rounded-full border border-white/10 bg-white/5" />
      {hintLabel && (
        <span className="pointer-events-none absolute -top-5 left-1/2 -translate-x-1/2 whitespace-nowrap text-[9px] font-semibold uppercase tracking-wider text-sky-200/80">
          {hintLabel}
        </span>
      )}
      <div
        className={`pointer-events-none absolute h-12 w-12 rounded-full border shadow-[0_2px_12px_rgba(0,0,0,0.45)] transition-transform duration-75 ${accentClass}`}
        style={{
          transform: `translate(${thumb.x}px, ${thumb.y}px)`,
        }}
      />
    </div>
  );
}

interface PlaneThrottleSliderProps {
  valuePct: number;
  onChange: (pct: number) => void;
}

function PlaneThrottleSlider({ valuePct, onChange }: PlaneThrottleSliderProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const activeIdRef = useRef<number | null>(null);

  const updateFromClient = (clientY: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, 1 - (clientY - rect.top) / rect.height));
    onChange(frac);
  };

  return (
    <div className="flex flex-col items-center gap-1.5">
      <span className="font-mono-tech text-[10px] font-semibold uppercase tracking-wider text-amber-200">
        {valuePct}%
      </span>
      <div
        ref={trackRef}
        role="slider"
        aria-label="Flugzeug-Schubregler"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={valuePct}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onPointerDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          activeIdRef.current = e.pointerId;
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // Ignore
          }
          updateFromClient(e.clientY);
        }}
        onPointerMove={(e) => {
          if (activeIdRef.current !== e.pointerId) return;
          e.preventDefault();
          updateFromClient(e.clientY);
        }}
        onPointerUp={(e) => {
          if (activeIdRef.current !== e.pointerId) return;
          e.preventDefault();
          activeIdRef.current = null;
          try {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId);
            }
          } catch {
            // Ignore
          }
        }}
        onPointerCancel={() => {
          activeIdRef.current = null;
        }}
        className="touch-control-btn hud-surface relative flex h-36 w-14 touch-none flex-col justify-end overflow-hidden rounded-2xl border border-amber-300/35 p-1.5 sm:h-40 sm:w-16"
      >
        <div
          className="pointer-events-none w-full rounded-xl bg-amber-400/35 transition-[height] duration-75"
          style={{ height: `${Math.max(0, Math.min(100, valuePct))}%` }}
        />
        <div
          className="pointer-events-none absolute left-1.5 right-1.5 h-3.5 -translate-y-1/2 rounded-md border border-amber-200/80 bg-amber-300/80 shadow"
          style={{ bottom: `calc(${Math.max(0, Math.min(100, valuePct))}% * 0.88 + 6%)` }}
        />
      </div>
      <span className="text-[9px] font-semibold uppercase tracking-wider text-slate-300/85">
        Schub
      </span>
    </div>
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
  const [mapOpen, setMapOpen] = useState<boolean>(false);
  const [keybindsOpen, setKeybindsOpen] = useState<boolean>(false);
  const [keybinds, setKeybinds] = useState<KeybindMap>(() => loadKeybinds());
  const [waterToastVisible, setWaterToastVisible] = useState<boolean>(false);
  const [garageOpen, setGarageOpen] = useState<boolean>(false);
  const [gameState, setGameState] = useState<'title' | 'playing'>('title');
  const [pauseOpen, setPauseOpen] = useState<boolean>(false);
  const [pauseTab, setPauseTab] = useState<PauseMenuTab>('pause');
  const [graphics, setGraphics] = useState<GraphicsSettings>(() => loadGraphicsSettings());
  const [dayCycleMode, setDayCycleMode] = useState<DayCycleMode>('auto1x');
  const [perfOpen, setPerfOpen] = useState<boolean>(false);
  const [perfStats, setPerfStats] = useState<PerfStats | null>(null);
  const [fullscreenSupported] = useState<boolean>(() => isFullscreenSupported());
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => isFullscreenActive());
  const [fullscreenToastVisible, setFullscreenToastVisible] = useState<boolean>(false);
  const lastWaterSeqRef = useRef<number>(0);
  const waterToastTimerRef = useRef<number | null>(null);
  const fullscreenToastTimerRef = useRef<number | null>(null);

  const [hud, setHud] = useState<HudSnapshot>({
    speedKmh: 0,
    gear: 'N',
    rpm: 850,
    rpmNorm: 0.105,
    headingRad: 0,
    carX: -20,
    carZ: 128,
    elevation: 4,
    boosting: false,
    drifting: false,
    offroad: false,
    inTunnel: false,
    surfaceKind: 'road',
    fuel: 100,
    dayTimeHours: 19.2,
    dayCycleMode: 'auto1x',
    nearService: null,
    airborne: false,
    headlightsOn: true,
    camOffsetActive: false,
    waterResetSeq: 0,
    playerMode: 'car',
    canExitCar: true,
    nearCar: false,
    nearBench: false,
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
        onPerfUpdate: (stats) => setPerfStats(stats),
        onContextLost: () => setContextLost(true),
        onContextRestored: () => setContextLost(false),
      }
    );
    engineRef.current = engine;
    engine.setKeybinds(keybinds);
    engine.setTitleScreenMode(true);
    engine.applyGraphicsSettings(graphics);

    return () => {
      if (waterToastTimerRef.current !== null) {
        window.clearTimeout(waterToastTimerRef.current);
      }
      if (fullscreenToastTimerRef.current !== null) {
        window.clearTimeout(fullscreenToastTimerRef.current);
      }
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Keep fullscreen state & WebGL canvas dimensions synced across Esc / browser gestures
  useEffect(() => {
    let settleTimer: number | null = null;
    const syncFullscreen = () => {
      setIsFullscreen(isFullscreenActive());
      window.dispatchEvent(new Event('resize'));
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => {
        window.dispatchEvent(new Event('resize'));
      }, 120);
    };
    document.addEventListener('fullscreenchange', syncFullscreen);
    document.addEventListener('webkitfullscreenchange', syncFullscreen);
    return () => {
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      document.removeEventListener('fullscreenchange', syncFullscreen);
      document.removeEventListener('webkitfullscreenchange', syncFullscreen);
    };
  }, []);

  // Sync keybinds to engine & localStorage
  useEffect(() => {
    saveKeybinds(keybinds);
    engineRef.current?.setKeybinds(keybinds);
  }, [keybinds]);

  // Sync graphics settings to engine & localStorage
  useEffect(() => {
    saveGraphicsSettings(graphics);
    engineRef.current?.applyGraphicsSettings(graphics);
  }, [graphics]);

  // Sync title screen & pause state to engine
  useEffect(() => {
    engineRef.current?.setTitleScreenMode(gameState === 'title');
  }, [gameState]);

  useEffect(() => {
    engineRef.current?.setPaused(gameState === 'playing' && pauseOpen);
  }, [gameState, pauseOpen]);

  // Sync performance profiler state to engine (zero overhead when closed)
  useEffect(() => {
    engineRef.current?.setPerfEnabled(perfOpen);
    if (!perfOpen) setPerfStats(null);
  }, [perfOpen]);

  // Suspend driving inputs while title screen, pause menu, modals or garage drawer are open
  useEffect(() => {
    engineRef.current?.setControlsSuspended(
      gameState === 'title' || pauseOpen || keybindsOpen || garageOpen || mapOpen
    );
  }, [gameState, pauseOpen, keybindsOpen, garageOpen, mapOpen]);

  // Auto-close garage drawer if player drives away
  useEffect(() => {
    if (garageOpen && hud.nearService?.kind !== 'garage') {
      setGarageOpen(false);
    }
  }, [garageOpen, hud.nearService]);

  // Trigger brief German toast whenever the car gets recovered from water
  useEffect(() => {
    if (hud.waterResetSeq > lastWaterSeqRef.current) {
      lastWaterSeqRef.current = hud.waterResetSeq;
      setWaterToastVisible(true);
      if (waterToastTimerRef.current !== null) {
        window.clearTimeout(waterToastTimerRef.current);
      }
      waterToastTimerRef.current = window.setTimeout(() => {
        setWaterToastVisible(false);
      }, 2800);
    }
  }, [hud.waterResetSeq]);

  const handleMoodChange = useCallback((nextId: LightingMoodId) => {
    setMoodId(nextId);
    engineRef.current?.setLightingMood(nextId);
  }, []);

  const handleDayCycleChange = useCallback((next: DayCycleMode) => {
    setDayCycleMode(next);
    engineRef.current?.setDayCycleMode(next);
  }, []);

  const handleRefuel = useCallback(() => {
    engineRef.current?.refuelCar();
  }, []);

  const handleSetUpgrade = useCallback((key: keyof CarUpgrades, level: number) => {
    engineRef.current?.setUpgrade(key, level);
  }, []);

  const handleResetUpgrades = useCallback(() => {
    engineRef.current?.resetUpgrades();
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

  const handleResetCamera = useCallback(() => {
    engineRef.current?.resetCameraOffset();
  }, []);

  const handleJoystickMove = useCallback((x: number, y: number) => {
    engineRef.current?.setTouchJoystick(x, y);
  }, []);

  const handleExitCar = useCallback(() => {
    engineRef.current?.exitCar();
  }, []);

  const handleEnterCar = useCallback(() => {
    engineRef.current?.enterCar();
  }, []);

  const handleEnterPlane = useCallback(() => {
    engineRef.current?.enterPlane();
  }, []);

  const handleExitPlane = useCallback(() => {
    engineRef.current?.exitPlane();
  }, []);

  const handlePlaneJoystick = useCallback((x: number, y: number) => {
    engineRef.current?.setPlaneJoystick(x, y);
  }, []);

  const handlePlaneThrottle = useCallback((pct: number) => {
    engineRef.current?.setPlaneThrottle(pct);
  }, []);

  const handlePlaneBrake = useCallback((active: boolean) => {
    engineRef.current?.setPlaneBrake(active);
  }, []);

  const handleSitOnBench = useCallback(() => {
    engineRef.current?.sitOnBench();
  }, []);

  const handleStandUp = useCallback(() => {
    engineRef.current?.standUp();
  }, []);

  const handleToggleFullscreen = useCallback(async () => {
    const result = await toggleFullscreen();
    setIsFullscreen(result.active);
    if (result.blocked) {
      setFullscreenToastVisible(true);
      if (fullscreenToastTimerRef.current !== null) {
        window.clearTimeout(fullscreenToastTimerRef.current);
      }
      fullscreenToastTimerRef.current = window.setTimeout(() => {
        setFullscreenToastVisible(false);
      }, 2800);
    }
  }, []);

  const handleClosePause = useCallback(() => setPauseOpen(false), []);
  const handleReturnToTitle = useCallback(() => {
    setPauseOpen(false);
    setGameState('title');
  }, []);
  const handleOpenKeybinds = useCallback(() => setKeybindsOpen(true), []);
  const handleCloseKeybinds = useCallback(() => setKeybindsOpen(false), []);
  const handleCloseMap = useCallback(() => setMapOpen(false), []);
  const handleClosePerf = useCallback(() => setPerfOpen(false), []);
  const handleTogglePerf = useCallback(() => setPerfOpen((prev) => !prev), []);
  const handleToggleTouch = useCallback(() => setShowTouch((prev) => !prev), []);
  const handleToggleBloom = useCallback(
    (on: boolean) => setGraphics((g) => ({ ...g, bloomEnabled: on })),
    []
  );
  const handleToggleShadows = useCallback(
    (on: boolean) => setGraphics((g) => ({ ...g, shadowsEnabled: on })),
    []
  );
  const handleToggleLowDpr = useCallback((on: boolean) => {
    engineRef.current?.setLowDpr(on);
  }, []);
  const handleFullscreenClick = useCallback(() => {
    void handleToggleFullscreen();
  }, [handleToggleFullscreen]);

  // App-level customizable shortcuts (map, camera, lights, reset, hud, music)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (keybindsOpen) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.repeat) return;

      if (e.code === 'F3') {
        e.preventDefault();
        setPerfOpen((prev) => !prev);
        return;
      }

      if (e.code === 'Escape') {
        if (mapOpen) {
          e.preventDefault();
          setMapOpen(false);
          return;
        }
        if (garageOpen) {
          e.preventDefault();
          setGarageOpen(false);
          return;
        }
        if (pauseOpen) {
          e.preventDefault();
          setPauseOpen(false);
          return;
        }
        if (gameState === 'playing') {
          e.preventDefault();
          setPauseTab('pause');
          setPauseOpen(true);
          return;
        }
      }

      if (e.code === 'KeyP' && gameState === 'playing' && !mapOpen && !garageOpen) {
        e.preventDefault();
        if (pauseOpen) {
          setPauseOpen(false);
        } else {
          setPauseTab('pause');
          setPauseOpen(true);
        }
        return;
      }

      if (matchesKeybind(e.code, 'fullscreen', keybinds) && !mapOpen && !garageOpen) {
        e.preventDefault();
        void handleToggleFullscreen();
        return;
      }

      if (gameState !== 'playing' || pauseOpen) return;

      if (matchesKeybind(e.code, 'map', keybinds)) {
        e.preventDefault();
        setMapOpen((prev) => !prev);
      } else if (matchesKeybind(e.code, 'headlights', keybinds)) {
        engineRef.current?.toggleHeadlights();
      } else if (matchesKeybind(e.code, 'camera', keybinds)) {
        setCameraMode((prev) => {
          const idx = CAMERA_OPTIONS.findIndex((o) => o.id === prev);
          const next = CAMERA_OPTIONS[(idx + 1) % CAMERA_OPTIONS.length].id;
          engineRef.current?.setCameraMode(next);
          return next;
        });
      } else if (matchesKeybind(e.code, 'reset', keybinds)) {
        engineRef.current?.resetPosition();
      } else if (matchesKeybind(e.code, 'toggleHud', keybinds)) {
        setHudHidden((prev) => !prev);
      } else if (matchesKeybind(e.code, 'music', keybinds)) {
        setMusicEnabled((prev) => {
          const next = !prev;
          engineRef.current?.setMusicEnabled(next);
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [keybinds, keybindsOpen, mapOpen, garageOpen, pauseOpen, gameState, handleToggleFullscreen]);

  const effectiveMoodId =
    dayCycleMode === 'paused' ? moodId : hourToMoodId(hud.dayTimeHours ?? 19.2);
  const activeMood =
    LIGHTING_MOODS.find((m) => m.id === effectiveMoodId) ?? LIGHTING_MOODS[0];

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

      {/* Live-background Title Screen */}
      {gameState === 'title' && !pauseOpen && (
        <TitleScreen
          onStart={() => {
            setGameState('playing');
            setPauseOpen(false);
          }}
          onOpenSettings={() => {
            setPauseTab('settings');
            setPauseOpen(true);
          }}
          isFullscreen={isFullscreen}
          fullscreenSupported={fullscreenSupported}
          fullscreenKeyLabel={formatKeyCode(keybinds.fullscreen)}
          onToggleFullscreen={() => void handleToggleFullscreen()}
        />
      )}

      {/* Active Gameplay HUD (hidden on Title Screen so the city view stays unobstructed) */}
      {gameState === 'playing' && (
        <>
          {/* Minimal top-left title, clock, surface, fuel & Pause button */}
          <header className="fixed left-4 top-4 z-20 flex items-start gap-2.5 sm:left-5 sm:top-5">
            <button
              type="button"
              onClick={() => {
                setPauseTab('pause');
                setPauseOpen(true);
              }}
              aria-label="Pause-Menü öffnen (Esc / P)"
              title="Pause & Einstellungen (Esc / P)"
              className="touch-control-btn hud-surface-subtle mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-200 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-2 focus-visible:outline-amber-400"
            >
              <Pause className="h-4 w-4" />
            </button>
            <div className="pointer-events-none flex flex-col gap-0.5">
              <h1 className="font-display text-xl font-bold tracking-tight text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.65)] sm:text-2xl">
                Lichtstadt
              </h1>
              <p className="font-mono-tech text-[11px] text-slate-200/85 drop-shadow-[0_1px_6px_rgba(0,0,0,0.75)] sm:text-xs">
                <span>{formatDayTime(hud.dayTimeHours ?? 19.2)}</span>
                <span className="mx-1.5 opacity-60" aria-hidden="true">·</span>
                <span>
                  {hud.playerMode === 'plane'
                    ? hud.airborne
                      ? 'Im Flug'
                      : 'Rollbahn'
                    : hud.inTunnel
                      ? 'Tunnel'
                      : hud.surfaceKind === 'gravel'
                        ? 'Schotter'
                        : hud.surfaceKind === 'forest'
                          ? 'Waldweg'
                          : activeMood.label}
                </span>
                {hud.playerMode === 'car' && (
                  <>
                    <span className="mx-1.5 opacity-60" aria-hidden="true">·</span>
                    <span className={(hud.fuel ?? 100) < 20 ? 'text-amber-300' : ''}>
                      Tank {hud.fuel ?? 100}%
                    </span>
                  </>
                )}
                {hud.playerMode === 'plane' && (
                  <>
                    <span className="mx-1.5 opacity-60" aria-hidden="true">·</span>
                    <span className="text-sky-200">
                      Schub {hud.throttlePct ?? 0}% · {hud.elevation} m
                    </span>
                  </>
                )}
              </p>
            </div>
          </header>

      {/* Always-accessible top-right instrument cluster: Tacho + RPM (when driving) + Tappable MiniMap */}
      <div className="fixed right-3 top-3 z-20 flex flex-col items-end gap-2 sm:right-5 sm:top-5">
        <div className="hud-surface-subtle flex items-center gap-2 rounded-2xl px-2.5 py-1.5 sm:gap-3 sm:px-3 sm:py-2">
          {hud.playerMode === 'car' && (
            <>
              <div className="hidden sm:block">
                <SpeedometerGauge
                  speedKmh={hud.speedKmh}
                  gear={hud.gear}
                  rpm={hud.rpm}
                  rpmNorm={hud.rpmNorm}
                  boosting={hud.boosting}
                  drifting={hud.drifting}
                  offroad={hud.offroad}
                  airborne={hud.airborne}
                />
              </div>
              <div className="sm:hidden">
                <SpeedometerGauge
                  speedKmh={hud.speedKmh}
                  gear={hud.gear}
                  rpm={hud.rpm}
                  rpmNorm={hud.rpmNorm}
                  boosting={hud.boosting}
                  drifting={hud.drifting}
                  offroad={hud.offroad}
                  airborne={hud.airborne}
                  compact
                />
              </div>
            </>
          )}
          {hud.playerMode === 'plane' && (
            <div className="flex items-center gap-3 px-1.5 py-0.5 font-mono-tech">
              <div className="flex flex-col items-center">
                <span className="text-[10px] uppercase tracking-wider text-slate-400">
                  {hud.stalling ? 'STALL' : 'Tempo'}
                </span>
                <span
                  className={`text-lg font-bold sm:text-xl ${hud.stalling ? 'text-rose-400' : 'text-white'}`}
                >
                  {hud.speedKmh}
                </span>
                <span className={`text-[9px] ${hud.stalling ? 'text-rose-300' : 'text-slate-400'}`}>
                  {hud.stalling ? 'ABSTRÖM' : 'km/h'}
                </span>
              </div>
              <div className="h-8 w-px bg-white/10" />
              <div className="flex flex-col items-center">
                <span className="text-[10px] uppercase tracking-wider text-slate-400">Höhe</span>
                <span className="text-lg font-bold text-sky-300 sm:text-xl">{hud.elevation}</span>
                <span className="text-[9px] text-slate-400">m</span>
              </div>
              <div className="h-8 w-px bg-white/10" />
              <div className="flex flex-col items-center">
                <span className="text-[10px] uppercase tracking-wider text-slate-400">Schub</span>
                <span className="text-lg font-bold text-amber-300 sm:text-xl">{hud.throttlePct ?? 0}%</span>
                <span className="text-[9px] text-slate-400">{hud.airborne ? 'FLUG' : 'BODEN'}</span>
              </div>
            </div>
          )}
          <div className="hidden sm:block">
            <MiniMap
              data={miniMapData}
              carX={hud.carX}
              carZ={hud.carZ}
              headingRad={hud.headingRad}
              playerMode={hud.playerMode}
              trafficDots={hud.trafficDots}
              onOpen={() => setMapOpen(true)}
              mapKeyLabel={formatKeyCode(keybinds.map)}
            />
          </div>
        </div>

        {/* Mobile compact map open button + camera center pill */}
        <div className="flex items-center gap-1.5">
          {hud.camOffsetActive && (
            <button
              type="button"
              onClick={handleResetCamera}
              title={`Kamera zentrieren (${formatKeyCode(keybinds.cameraReset)})`}
              className="touch-control-btn hud-surface-subtle flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium text-amber-200 transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-amber-400"
            >
              <Compass className="h-3.5 w-3.5" />
              <span>Kamera zentrieren</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setMapOpen(true)}
            aria-label={`Karte öffnen (${formatKeyCode(keybinds.map)})`}
            className="touch-control-btn hud-surface-subtle flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium text-slate-200 transition-colors hover:bg-white/15 sm:hidden"
          >
            <MapIcon className="h-3.5 w-3.5" />
            <span>Karte</span>
          </button>
        </div>
      </div>

      {/* Water recovery toast */}
      {waterToastVisible && (
        <div className="pointer-events-none fixed left-1/2 top-5 z-40 -translate-x-1/2">
          <div className="hud-surface rounded-xl border-sky-400/35 px-4 py-2 text-xs font-medium text-sky-100 sm:text-sm">
            Im Wasser — zurück auf die nächste Straße gesetzt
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

      {/* Contextual Action Button (Desktop & Touch friendly: Aussteigen / Einsteigen / Hinsetzen / Aufstehen) */}
      {hud.playerMode === 'sitting' && (
        <div className="fixed bottom-20 left-1/2 z-30 flex -translate-x-1/2 flex-col items-center gap-2 sm:bottom-24">
          {hud.benchLabel && (
            <span className="hud-surface-subtle rounded-lg px-3 py-1 text-xs font-medium text-amber-100">
              {hud.benchLabel}
            </span>
          )}
          <button
            type="button"
            onClick={handleStandUp}
            className="touch-control-btn hud-surface flex items-center gap-2 rounded-2xl border border-amber-300/50 bg-amber-500/25 px-5 py-2.5 text-sm font-semibold text-white transition-transform hover:bg-amber-500/35 active:scale-95"
          >
            <Footprints className="h-4.5 w-4.5 text-amber-200" />
            <span>Aufstehen</span>
            {!showTouch && (
              <span className="ml-1 rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-medium text-slate-200">
                {formatKeyCode(keybinds.interact)}
              </span>
            )}
          </button>
        </div>
      )}

      {!showTouch && hud.playerMode === 'foot' && (hud.nearBench || hud.nearCar || hud.nearPlane) && (
        <div className="fixed bottom-24 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2.5">
          {hud.nearBench && (
            <button
              type="button"
              onClick={handleSitOnBench}
              className="hud-surface flex items-center gap-2 rounded-xl border border-amber-300/50 px-4 py-2 text-xs font-semibold text-amber-100 hover:bg-white/15"
            >
              <Armchair className="h-4 w-4 text-amber-300" />
              <span>{hud.benchLabel ? `Hinsetzen · ${hud.benchLabel}` : 'Hinsetzen'}</span>
              <span className="rounded bg-white/15 px-1.5 py-0.5 text-[10px] text-slate-200">
                {formatKeyCode(keybinds.interact)}
              </span>
            </button>
          )}
          {hud.nearPlane && (
            <button
              type="button"
              onClick={handleEnterPlane}
              className="hud-surface flex items-center gap-2 rounded-xl border border-sky-300/55 bg-sky-500/20 px-4 py-2 text-xs font-semibold text-sky-100 hover:bg-sky-500/30"
            >
              <Plane className="h-4 w-4 text-sky-300" />
              <span>Flugzeug einsteigen</span>
              <span className="rounded bg-white/15 px-1.5 py-0.5 text-[10px] text-slate-200">
                {formatKeyCode(keybinds.interact)}
              </span>
            </button>
          )}
          {hud.nearCar && (
            <button
              type="button"
              onClick={handleEnterCar}
              className="hud-surface flex items-center gap-2 rounded-xl border border-sky-300/50 px-4 py-2 text-xs font-semibold text-sky-100 hover:bg-white/15"
            >
              <CarFront className="h-4 w-4 text-sky-300" />
              <span>Einsteigen</span>
              <span className="rounded bg-white/15 px-1.5 py-0.5 text-[10px] text-slate-200">
                {formatKeyCode(keybinds.interact)}
              </span>
            </button>
          )}
        </div>
      )}

      {!showTouch && hud.playerMode === 'car' && hud.canExitCar && (
        <div className="fixed bottom-24 right-5 z-20 hidden lg:block">
          <button
            type="button"
            onClick={handleExitCar}
            className="hud-surface-subtle flex items-center gap-2 rounded-xl border border-white/15 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-white/15 hover:text-white"
          >
            <Footprints className="h-3.5 w-3.5 text-amber-300" />
            <span>Aussteigen</span>
            <span className="rounded bg-white/15 px-1.5 py-0.5 text-[10px] text-slate-300">
              {formatKeyCode(keybinds.interact)}
            </span>
          </button>
        </div>
      )}

      {!showTouch && hud.playerMode === 'plane' && hud.canExitPlane && (
        <div className="fixed bottom-24 right-5 z-20 hidden lg:block">
          <button
            type="button"
            onClick={handleExitPlane}
            className="hud-surface-subtle flex items-center gap-2 rounded-xl border border-sky-300/35 px-3 py-1.5 text-xs font-medium text-sky-100 transition-colors hover:bg-white/15 hover:text-white"
          >
            <Footprints className="h-3.5 w-3.5 text-sky-300" />
            <span>Aussteigen</span>
            <span className="rounded bg-white/15 px-1.5 py-0.5 text-[10px] text-slate-300">
              {formatKeyCode(keybinds.interact)}
            </span>
          </button>
        </div>
      )}

      {/* Dedicated Multi-Touch Driving Controls */}
      {showTouch && hud.playerMode === 'car' && (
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
            <div className="h-10 flex items-center justify-end">
              {hud.canExitCar && (
                <button
                  type="button"
                  onClick={handleExitCar}
                  aria-label="Aussteigen"
                  className="touch-control-btn hud-surface flex h-10 items-center gap-1.5 rounded-xl border border-amber-300/45 px-3 text-[11px] font-semibold text-amber-100 active:scale-95"
                >
                  <Footprints className="h-3.5 w-3.5" />
                  <span>Aussteigen</span>
                </button>
              )}
            </div>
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

      {/* Dedicated Mobile Touch Flight Controls: Left 2-axis joystick + Right vertical throttle & brake */}
      {showTouch && hud.playerMode === 'plane' && (
        <>
          <div className="fixed bottom-5 left-5 z-30 sm:bottom-6 sm:left-6">
            <TouchJoystick
              onMove={handlePlaneJoystick}
              ariaLabel="Steuerknüppel (Höhe und Lenken)"
              accentClass="border-sky-300/70 bg-sky-400/35"
              hintLabel="Höhe / Lenken"
            />
          </div>

          <div
            className="fixed bottom-5 right-4 z-30 flex items-end gap-3 sm:bottom-6 sm:right-6"
            onContextMenu={(e) => e.preventDefault()}
          >
            <div className="flex flex-col items-end gap-2">
              {hud.canExitPlane && (
                <button
                  type="button"
                  onClick={handleExitPlane}
                  aria-label="Aussteigen"
                  className="touch-control-btn hud-surface flex h-10 items-center gap-1.5 rounded-xl border border-sky-300/45 px-3 text-[11px] font-semibold text-sky-100 active:scale-95"
                >
                  <Footprints className="h-3.5 w-3.5" />
                  <span>Aussteigen</span>
                </button>
              )}
              <button
                type="button"
                aria-label="Radbremse"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  handlePlaneThrottle(0);
                  handlePlaneBrake(true);
                }}
                onPointerUp={(e) => {
                  e.preventDefault();
                  handlePlaneBrake(false);
                }}
                onPointerCancel={() => handlePlaneBrake(false)}
                onPointerLeave={() => handlePlaneBrake(false)}
                className={`touch-control-btn hud-surface flex h-14 w-16 flex-col items-center justify-center gap-0.5 rounded-2xl border text-[10px] font-semibold active:scale-95 ${
                  hud.brakeActive
                    ? 'border-rose-300/80 bg-rose-500/45 text-white'
                    : 'border-rose-400/40 text-rose-200'
                }`}
              >
                <ArrowDown className="h-4 w-4" />
                <span>Bremse 0</span>
              </button>
            </div>
            <PlaneThrottleSlider
              valuePct={hud.throttlePct ?? 0}
              onChange={handlePlaneThrottle}
            />
          </div>
        </>
      )}

      {/* Dedicated Mobile Touch Controls when Walking (Virtual Joystick + Contextual Actions!) */}
      {showTouch && hud.playerMode === 'foot' && (
        <>
          <div className="fixed bottom-5 left-5 z-30 sm:bottom-6 sm:left-6">
            <TouchJoystick onMove={handleJoystickMove} />
          </div>

          <div
            className="fixed bottom-5 right-4 z-30 flex flex-col items-end gap-2.5 sm:bottom-6 sm:right-6"
            onContextMenu={(e) => e.preventDefault()}
          >
            {hud.nearBench && (
              <button
                type="button"
                onClick={handleSitOnBench}
                aria-label="Hinsetzen"
                className="touch-control-btn hud-surface flex h-12 items-center gap-2 rounded-2xl border border-amber-300/55 bg-amber-500/25 px-4 text-xs font-semibold text-amber-100 active:scale-95"
              >
                <Armchair className="h-4.5 w-4.5" />
                <span>Hinsetzen</span>
              </button>
            )}
            {hud.nearPlane && (
              <button
                type="button"
                onClick={handleEnterPlane}
                aria-label="Flugzeug einsteigen"
                className="touch-control-btn hud-surface flex h-12 items-center gap-2 rounded-2xl border border-sky-300/55 bg-sky-500/25 px-4 text-xs font-semibold text-sky-100 active:scale-95"
              >
                <Plane className="h-4.5 w-4.5" />
                <span>Fliegen</span>
              </button>
            )}
            {hud.nearCar && (
              <button
                type="button"
                onClick={handleEnterCar}
                aria-label="Einsteigen"
                className="touch-control-btn hud-surface flex h-12 items-center gap-2 rounded-2xl border border-sky-300/55 bg-sky-500/25 px-4 text-xs font-semibold text-sky-100 active:scale-95"
              >
                <CarFront className="h-4.5 w-4.5" />
                <span>Einsteigen</span>
              </button>
            )}
            <TouchButton
              label="Rennen"
              control="boost"
              onChange={setTouch}
              activeClassName="bg-sky-400/35 text-sky-100 scale-95 border-sky-300/60"
              className="h-12 gap-1.5 px-4 text-xs font-semibold text-sky-200"
            >
              <Zap className="h-4 w-4" />
              <span>Rennen</span>
            </TouchButton>
          </div>
        </>
      )}

      {/* Streamlined Collapsible Quick-Access Bottom Dock (Karte, Licht, Ton, Musik, Touch, Einstellungen) */}
      <div
        className={`fixed left-1/2 z-40 flex w-fit max-w-[calc(100vw-24px)] -translate-x-1/2 flex-col items-center transition-transform duration-250 ease-out ${
          showTouch && !hudHidden && hud.playerMode !== 'sitting'
            ? 'bottom-40 sm:bottom-44'
            : hud.playerMode === 'sitting'
              ? 'bottom-3 sm:bottom-4'
              : 'bottom-4 sm:bottom-5'
        }`}
      >
        <button
          type="button"
          onClick={() => setHudHidden((prev) => !prev)}
          onContextMenu={(e) => e.preventDefault()}
          className="touch-control-btn hud-surface-subtle -mb-px flex items-center gap-1.5 rounded-t-xl border-b-0 px-3.5 py-1.5 text-[11px] font-medium text-slate-200 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-2 focus-visible:outline-amber-400"
          aria-expanded={!hudHidden}
          title="Schnellzugriff ein-/ausblenden (H)"
        >
          {hudHidden ? (
            <>
              <ChevronUp className="h-3.5 w-3.5" />
              <span className="whitespace-nowrap">Schnellzugriff</span>
            </>
          ) : (
            <>
              <ChevronDown className="h-3.5 w-3.5" />
              <span className="whitespace-nowrap">Ausblenden</span>
            </>
          )}
        </button>

        {!hudHidden && (
          <div className="hud-surface flex max-h-[52vh] flex-col gap-2 overflow-y-auto rounded-2xl px-3.5 py-2.5">
            <div className="flex flex-wrap items-center justify-center gap-2">
              {/* Clickable MiniMap quick access inside dock on small screens */}
              <div className="flex items-center gap-2 sm:hidden">
                <MiniMap
                  data={miniMapData}
                  carX={hud.carX}
                  carZ={hud.carZ}
                  headingRad={hud.headingRad}
                  playerMode={hud.playerMode}
                  trafficDots={hud.trafficDots}
                  onOpen={() => setMapOpen(true)}
                  mapKeyLabel={formatKeyCode(keybinds.map)}
                />
              </div>

              <button
                type="button"
                onClick={() => setMapOpen(true)}
                title={`Karte öffnen (${formatKeyCode(keybinds.map)})`}
                aria-label="Karte öffnen"
                className="flex h-10 items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-amber-400"
              >
                <MapIcon className="h-4 w-4 text-sky-300" />
                <span>Karte</span>
              </button>

              <button
                type="button"
                onClick={handleToggleHeadlights}
                title={`Scheinwerfer umschalten (${formatKeyCode(keybinds.headlights)})`}
                aria-label="Scheinwerfer umschalten"
                className={`flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-amber-400 ${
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
                <span>Licht</span>
              </button>

              <button
                type="button"
                onClick={handleToggleAudio}
                title={audioMuted ? 'Ton einschalten' : 'Ton ausschalten'}
                aria-label={audioMuted ? 'Ton einschalten' : 'Ton ausschalten'}
                className={`flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-amber-400 ${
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
                <span>Ton</span>
              </button>

              <button
                type="button"
                onClick={handleToggleMusic}
                title={musicEnabled ? 'Musik ausschalten (M)' : 'Musik einschalten (M)'}
                aria-label={musicEnabled ? 'Musik ausschalten' : 'Musik einschalten'}
                className={`flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-amber-400 ${
                  musicEnabled && !audioMuted
                    ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                    : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Music className="h-4 w-4" />
                <span>Musik</span>
              </button>

              <button
                type="button"
                onClick={() => setShowTouch((prev) => !prev)}
                title="Touch-Steuerung ein-/ausblenden"
                aria-label="Touch-Steuerung umschalten"
                className={`flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-amber-400 ${
                  showTouch
                    ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                    : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Smartphone className="h-4 w-4" />
                <span className="hidden sm:inline">Touch</span>
              </button>

              {fullscreenSupported && (
                <button
                  type="button"
                  onClick={() => void handleToggleFullscreen()}
                  aria-pressed={isFullscreen}
                  title={
                    isFullscreen
                      ? `Vollbild beenden (${formatKeyCode(keybinds.fullscreen)})`
                      : `Vollbildmodus (${formatKeyCode(keybinds.fullscreen)})`
                  }
                  aria-label={isFullscreen ? 'Vollbild beenden' : 'Vollbildmodus aktivieren'}
                  className={`flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-amber-400 ${
                    isFullscreen
                      ? 'border-amber-400/50 bg-amber-500/20 text-amber-200'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {isFullscreen ? (
                    <Minimize2 className="h-4 w-4" />
                  ) : (
                    <Maximize2 className="h-4 w-4" />
                  )}
                  <span className="hidden sm:inline">Vollbild</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setPauseTab('settings');
                  setPauseOpen(true);
                }}
                title="Pause & Einstellungen öffnen (Esc / P)"
                aria-label="Einstellungen öffnen"
                className="flex h-10 items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-amber-400"
              >
                <Settings2 className="h-4 w-4 text-amber-300" />
                <span>Menü</span>
              </button>
            </div>

            {/* Subtle dynamic key hint reflecting user's custom keybinds */}
            {!showTouch && (
              <div className="hidden flex-wrap items-center justify-center gap-2 border-t border-white/10 pt-2 text-[11px] text-slate-400 lg:flex">
                {hud.playerMode === 'plane' ? (
                  <>
                    <span>
                      {formatKeyCode(keybinds.forward)}/{formatKeyCode(keybinds.backward)}: Schub
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {formatKeyCode(keybinds.left)}/{formatKeyCode(keybinds.right)}: Lenken
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{formatKeyCode(keybinds.boost)}: Steigen</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatKeyCode(keybinds.drift)}: Sinken</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatKeyCode(keybinds.interact)}: Aussteigen</span>
                    <span aria-hidden="true">·</span>
                    <span>Esc/P: Pause</span>
                  </>
                ) : (
                  <>
                    <span>
                      {formatKeyCode(keybinds.forward)}/{formatKeyCode(keybinds.left)}/{formatKeyCode(keybinds.backward)}/{formatKeyCode(keybinds.right)}: Fahren
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{formatKeyCode(keybinds.drift)}: Drift</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatKeyCode(keybinds.boost)}: Boost</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatKeyCode(keybinds.interact)}: Ein-/Aussteigen</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatKeyCode(keybinds.camera)}: Kamera</span>
                    <span aria-hidden="true">·</span>
                    <span>Esc/P: Pause</span>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Contextual Service Station Prompt (Werkstatt / Tankstelle) */}
      {hud.playerMode === 'car' && hud.nearService && !garageOpen && (
        <div className="fixed left-1/2 top-5 z-30 -translate-x-1/2">
          {hud.nearService.kind === 'garage' ? (
            <button
              type="button"
              onClick={() => setGarageOpen(true)}
              className="touch-control-btn hud-surface flex items-center gap-2 rounded-xl border border-amber-400/50 px-4 py-2 text-xs font-semibold text-amber-100 transition-colors hover:bg-amber-500/20 sm:text-sm"
            >
              <Wrench className="h-4 w-4 text-amber-300" />
              <span>{hud.nearService.label} öffnen</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleRefuel}
              className="touch-control-btn hud-surface flex items-center gap-2 rounded-xl border border-sky-400/50 px-4 py-2 text-xs font-semibold text-sky-100 transition-colors hover:bg-sky-500/20 sm:text-sm"
            >
              <Fuel className="h-4 w-4 text-sky-300" />
              <span>
                {(hud.fuel ?? 100) >= 99 ? 'Tank ist voll' : `Volltanken (${hud.fuel ?? 100}%)`}
              </span>
            </button>
          )}
        </div>
      )}

      {/* Compact Werkstatt / Upgrade Drawer */}
      {garageOpen && (
        <div
          data-modal-surface="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 sm:p-6"
          onClick={() => setGarageOpen(false)}
        >
          <div
            className="hud-surface flex w-full max-w-md flex-col gap-3 rounded-2xl p-4 sm:p-5"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Werkstatt Upgrades"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
              <div className="flex items-center gap-2">
                <Wrench className="h-4 w-4 text-amber-300" />
                <h2 className="font-display text-base font-bold text-white sm:text-lg">
                  Werkstatt
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setGarageOpen(false)}
                aria-label="Werkstatt schließen"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-slate-200 hover:bg-white/15 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-col gap-2.5">
              {UPGRADE_ITEMS.map((item) => {
                const level = hud.upgrades?.[item.key] ?? 0;
                return (
                  <div key={item.key} className="rounded-xl border border-white/10 bg-white/5 p-2.5">
                    <div className="mb-1.5 flex items-baseline justify-between gap-2">
                      <span className="text-xs font-semibold text-white">{item.label}</span>
                      <span className="font-mono-tech text-[11px] text-amber-300">
                        {item.levels[level]}
                      </span>
                    </div>
                    <p className="mb-2 text-[11px] text-slate-400">{item.desc}</p>
                    <div className="grid grid-cols-4 gap-1">
                      {item.levels.map((lvlName, idx) => (
                        <button
                          key={lvlName}
                          type="button"
                          onClick={() => handleSetUpgrade(item.key, idx)}
                          className={`rounded-md py-1 text-[10px] font-medium transition-colors ${
                            level === idx
                              ? 'bg-amber-500/30 text-amber-100 border border-amber-400/50'
                              : 'bg-white/5 text-slate-300 border border-white/10 hover:bg-white/12'
                          }`}
                        >
                          {idx === 0 ? 'Serie' : `St. ${idx}`}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between border-t border-white/10 pt-2.5">
              <div className="flex items-center gap-1.5">
                {CAR_COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => handleColorChange(c.id, c.hex)}
                    title={c.label}
                    aria-label={`Lack ${c.label}`}
                    className={`h-5 w-5 rounded-full transition-transform hover:scale-110 ${
                      c.id === carColorId
                        ? 'ring-2 ring-amber-300 ring-offset-2 ring-offset-[#0b0e16]'
                        : 'ring-1 ring-white/25'
                    }`}
                    style={{ backgroundColor: c.swatch }}
                  />
                ))}
              </div>
              <button
                type="button"
                onClick={handleResetUpgrades}
                className="text-[11px] font-medium text-slate-400 hover:text-white"
              >
                Zurücksetzen
              </button>
            </div>
          </div>
        </div>
      )}

        </>
      )}

      {/* Unified Pause & Settings Modal */}
      <PauseSettingsModal
        open={pauseOpen}
        isTitleMode={gameState === 'title'}
        tab={pauseTab}
        onTabChange={setPauseTab}
        onClose={handleClosePause}
        onReturnToTitle={handleReturnToTitle}
        onResetPosition={handleResetPosition}
        onOpenKeybinds={handleOpenKeybinds}
        perfOpen={perfOpen}
        onTogglePerf={handleTogglePerf}
        moodId={moodId}
        onMoodChange={handleMoodChange}
        dayCycleMode={dayCycleMode}
        onDayCycleChange={handleDayCycleChange}
        cameraMode={cameraMode}
        onCameraChange={handleCameraChange}
        carColorId={carColorId}
        onColorChange={handleColorChange}
        showTouch={showTouch}
        onToggleTouch={handleToggleTouch}
        isFullscreen={isFullscreen}
        fullscreenSupported={fullscreenSupported}
        onToggleFullscreen={handleFullscreenClick}
        graphics={graphics}
        onGraphicsChange={setGraphics}
      />

      {/* Fullscreen blocked fallback toast */}
      {fullscreenToastVisible && (
        <div className="pointer-events-none fixed left-1/2 top-5 z-50 -translate-x-1/2">
          <div className="hud-surface rounded-xl border-amber-400/35 px-4 py-2 text-xs font-medium text-amber-100 sm:text-sm">
            Vollbildmodus wird in diesem Fenster vom Browser blockiert
          </div>
        </div>
      )}

      {/* Expandable Island Map Modal */}
      <FullMapModal
        open={mapOpen}
        onClose={handleCloseMap}
        data={miniMapData}
        carX={hud.carX}
        carZ={hud.carZ}
        headingRad={hud.headingRad}
        playerMode={hud.playerMode}
        elevation={hud.elevation}
        offroad={hud.offroad}
        surfaceKind={hud.surfaceKind}
        trafficDots={hud.trafficDots}
        mapKeyLabel={formatKeyCode(keybinds.map)}
      />

      {/* Custom Keyboard Keybinds Modal */}
      <KeybindsModal
        open={keybindsOpen}
        onClose={handleCloseKeybinds}
        keybinds={keybinds}
        onChange={setKeybinds}
      />

      {/* Toggleable In-Game Performance Profiler Overlay (F3) */}
      {perfOpen && (
        <PerfOverlay
          stats={perfStats}
          onClose={handleClosePerf}
          onToggleBloom={handleToggleBloom}
          onToggleShadows={handleToggleShadows}
          onToggleLowDpr={handleToggleLowDpr}
        />
      )}
    </div>
  );
}
