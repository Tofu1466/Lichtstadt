import { GraphicsSettings, MaxFpsOption, TrafficDensity } from './types';

const STORAGE_KEY = 'lichtstadt.graphics.v1';

export const RESOLUTION_SCALE_OPTIONS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 0.5, label: '50%' },
  { value: 0.65, label: '65%' },
  { value: 0.75, label: '75%' },
  { value: 0.85, label: '85%' },
  { value: 1.0, label: '100%' },
];

export const MAX_FPS_OPTIONS: ReadonlyArray<{ value: MaxFpsOption; label: string }> = [
  { value: 30, label: '30' },
  { value: 45, label: '45' },
  { value: 60, label: '60' },
  { value: 90, label: '90' },
  { value: 120, label: '120' },
  { value: 0, label: 'Max' },
];

export const TRAFFIC_DENSITY_OPTIONS: ReadonlyArray<{
  value: TrafficDensity;
  label: string;
  hint: string;
}> = [
  { value: 'none', label: 'Kein', hint: '0 Fahrzeuge' },
  { value: 'low', label: 'Wenig', hint: 'ca. 14 Fahrzeuge' },
  { value: 'standard', label: 'Standard', hint: 'ca. 44 Fahrzeuge' },
  { value: 'high', label: 'Viel', hint: 'ca. 76 Fahrzeuge' },
  { value: 'very_high', label: 'Sehr viel', hint: 'ca. 115 Fahrzeuge' },
];

export const DEFAULT_GRAPHICS_SETTINGS: GraphicsSettings = {
  resolutionScale: 1.0,
  maxFps: 0,
  trafficDensity: 'standard',
  bloomEnabled: true,
  shadowsEnabled: true,
  fogEnabled: true,
};

function sanitizeMaxFps(val: unknown): MaxFpsOption {
  const n = Number(val);
  if (n === 30 || n === 45 || n === 60 || n === 90 || n === 120) return n;
  return 0;
}

function sanitizeTrafficDensity(val: unknown): TrafficDensity {
  if (val === 'none' || val === 'low' || val === 'standard' || val === 'high' || val === 'very_high') {
    return val;
  }
  return 'standard';
}

function sanitizeScale(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return 1.0;
  return Math.max(0.5, Math.min(1.0, Math.round(n * 100) / 100));
}

export function loadGraphicsSettings(): GraphicsSettings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_GRAPHICS_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<GraphicsSettings>;
    return {
      resolutionScale: sanitizeScale(parsed.resolutionScale ?? DEFAULT_GRAPHICS_SETTINGS.resolutionScale),
      maxFps: sanitizeMaxFps(parsed.maxFps ?? DEFAULT_GRAPHICS_SETTINGS.maxFps),
      trafficDensity: sanitizeTrafficDensity(parsed.trafficDensity ?? DEFAULT_GRAPHICS_SETTINGS.trafficDensity),
      bloomEnabled:
        typeof parsed.bloomEnabled === 'boolean'
          ? parsed.bloomEnabled
          : DEFAULT_GRAPHICS_SETTINGS.bloomEnabled,
      shadowsEnabled:
        typeof parsed.shadowsEnabled === 'boolean'
          ? parsed.shadowsEnabled
          : DEFAULT_GRAPHICS_SETTINGS.shadowsEnabled,
      fogEnabled:
        typeof parsed.fogEnabled === 'boolean'
          ? parsed.fogEnabled
          : DEFAULT_GRAPHICS_SETTINGS.fogEnabled,
    };
  } catch {
    return { ...DEFAULT_GRAPHICS_SETTINGS };
  }
}

export function saveGraphicsSettings(settings: GraphicsSettings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota or private mode failures
  }
}

// Hinweis für zukünftige Grafik-Erweiterungen:
// Rechenintensive Features (z. B. dynamischer Regen, dichterer/volumetrischer Nebel,
// höhere Sichtweite/Chunk-Radius, Spiegelungen, SSAO) sollten hier als
// optionale Booleans/Regler ergänzt, in localStorage gesichert und in
// PauseSettingsModal.tsx unter "Grafik & Leistung" umschaltbar gemacht werden.
