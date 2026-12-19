import { CarUpgrades } from './types';

const STORAGE_KEY = 'lichtstadt_car_upgrades_v1';

export const DEFAULT_UPGRADES: CarUpgrades = {
  engine: 0,
  grip: 0,
  suspension: 0,
  boost: 0,
};

export const UPGRADE_ITEMS: ReadonlyArray<{
  key: keyof CarUpgrades;
  label: string;
  desc: string;
  levels: readonly string[];
}> = [
  {
    key: 'engine',
    label: 'Motor',
    desc: 'Stärkerer Antritt & höhere Endgeschwindigkeit',
    levels: ['Serie', 'Sport', 'Turbo', 'GT-R'],
  },
  {
    key: 'grip',
    label: 'Reifen',
    desc: 'Mehr Kurvenhaftung & kontrollierbare Drifts',
    levels: ['Serie', 'Strasse+', 'Semi-Slick', 'Rennreifen'],
  },
  {
    key: 'suspension',
    label: 'Fahrwerk',
    desc: 'Bessere Kontrolle auf Schotter & Waldwegen',
    levels: ['Serie', 'Komfort', 'Rallye', 'Pro-Offroad'],
  },
  {
    key: 'boost',
    label: 'Boost & Tank',
    desc: 'Kräftigerer Boost & sparsamerer Verbrauch',
    levels: ['Serie', 'Twin-Jet', 'Nitro+', 'Langstrecke'],
  },
];

export function clampUpgradeLevel(v: unknown): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : 0;
  return Math.max(0, Math.min(3, n));
}

export function loadCarUpgrades(): CarUpgrades {
  if (typeof window === 'undefined') return { ...DEFAULT_UPGRADES };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_UPGRADES };
    const parsed = JSON.parse(raw) as Partial<CarUpgrades>;
    return {
      engine: clampUpgradeLevel(parsed.engine),
      grip: clampUpgradeLevel(parsed.grip),
      suspension: clampUpgradeLevel(parsed.suspension),
      boost: clampUpgradeLevel(parsed.boost),
    };
  } catch {
    return { ...DEFAULT_UPGRADES };
  }
}

export function saveCarUpgrades(u: CarUpgrades): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(u));
  } catch {
    // Ignore storage quota / privacy errors
  }
}
