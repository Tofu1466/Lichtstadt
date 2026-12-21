export type KeybindAction =
  | 'forward'
  | 'backward'
  | 'left'
  | 'right'
  | 'drift'
  | 'boost'
  | 'map'
  | 'camera'
  | 'cameraReset'
  | 'headlights'
  | 'horn'
  | 'interact'
  | 'music'
  | 'reset'
  | 'toggleHud'
  | 'fullscreen';

export type KeybindMap = Record<KeybindAction, string>;

export interface KeybindMeta {
  action: KeybindAction;
  label: string;
  group: 'Fahren' | 'Ansicht & Karte' | 'Fahrzeug & HUD';
}

export const KEYBIND_LIST: KeybindMeta[] = [
  { action: 'forward', label: 'Gas geben', group: 'Fahren' },
  { action: 'backward', label: 'Bremse / Rückwärts', group: 'Fahren' },
  { action: 'left', label: 'Links lenken', group: 'Fahren' },
  { action: 'right', label: 'Rechts lenken', group: 'Fahren' },
  { action: 'drift', label: 'Drift / Sliden', group: 'Fahren' },
  { action: 'boost', label: 'Boost', group: 'Fahren' },
  { action: 'map', label: 'Karte öffnen / schließen', group: 'Ansicht & Karte' },
  { action: 'camera', label: 'Kamera wechseln', group: 'Ansicht & Karte' },
  { action: 'cameraReset', label: 'Kamera zentrieren', group: 'Ansicht & Karte' },
  { action: 'toggleHud', label: 'HUD ein-/ausblenden', group: 'Ansicht & Karte' },
  { action: 'fullscreen', label: 'Vollbild umschalten', group: 'Ansicht & Karte' },
  { action: 'headlights', label: 'Scheinwerfer', group: 'Fahrzeug & HUD' },
  { action: 'horn', label: 'Hupe', group: 'Fahrzeug & HUD' },
  { action: 'interact', label: 'Aus-/Einsteigen / Sitzen', group: 'Fahrzeug & HUD' },
  { action: 'music', label: 'Musik ein / aus', group: 'Fahrzeug & HUD' },
  { action: 'reset', label: 'Zurücksetzen', group: 'Fahrzeug & HUD' },
];

export const DEFAULT_KEYBINDS: KeybindMap = {
  forward: 'KeyW',
  backward: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  drift: 'Space',
  boost: 'ShiftLeft',
  map: 'KeyK',
  camera: 'KeyC',
  cameraReset: 'KeyV',
  headlights: 'KeyL',
  horn: 'KeyE',
  interact: 'KeyF',
  music: 'KeyM',
  reset: 'KeyR',
  toggleHud: 'KeyH',
  fullscreen: 'KeyB',
};

/** Fallback secondary codes when not bound to another action */
export const SECONDARY_KEYBINDS: Partial<Record<KeybindAction, string[]>> = {
  forward: ['ArrowUp'],
  backward: ['ArrowDown'],
  left: ['ArrowLeft'],
  right: ['ArrowRight'],
  boost: ['ShiftRight'],
};

const STORAGE_KEY = 'lichtstadt_keybinds_v1';

export function loadKeybinds(): KeybindMap {
  if (typeof window === 'undefined') return { ...DEFAULT_KEYBINDS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_KEYBINDS };
    const parsed = JSON.parse(raw) as Partial<Record<string, unknown>>;
    const merged: KeybindMap = { ...DEFAULT_KEYBINDS };
    for (const item of KEYBIND_LIST) {
      const val = parsed[item.action];
      if (typeof val === 'string' && val.length > 0 && val.length < 32) {
        merged[item.action] = val;
      }
    }
    return merged;
  } catch {
    return { ...DEFAULT_KEYBINDS };
  }
}

export function saveKeybinds(binds: KeybindMap): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(binds));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function matchesKeybind(
  code: string,
  action: KeybindAction,
  binds: KeybindMap
): boolean {
  if (binds[action] === code) return true;
  const secondaries = SECONDARY_KEYBINDS[action];
  if (!secondaries || !secondaries.includes(code)) return false;
  // Do not let a secondary fallback collide with a user-chosen primary bind
  for (const key of Object.keys(binds) as KeybindAction[]) {
    if (binds[key] === code) return false;
  }
  return true;
}

export function formatKeyCode(code: string): string {
  if (code.startsWith('Key')) return code.slice(3).toUpperCase();
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `Num ${code.slice(6)}`;
  switch (code) {
    case 'Space':
      return 'Leertaste';
    case 'ShiftLeft':
      return 'Shift L';
    case 'ShiftRight':
      return 'Shift R';
    case 'ControlLeft':
      return 'Strg L';
    case 'ControlRight':
      return 'Strg R';
    case 'AltLeft':
      return 'Alt';
    case 'AltRight':
      return 'AltGr';
    case 'Tab':
      return 'Tab';
    case 'Enter':
      return 'Enter';
    case 'Backspace':
      return 'Rücktaste';
    case 'ArrowUp':
      return '↑';
    case 'ArrowDown':
      return '↓';
    case 'ArrowLeft':
      return '←';
    case 'ArrowRight':
      return '→';
    case 'Escape':
      return 'Esc';
    case 'BracketLeft':
      return 'Ü';
    case 'BracketRight':
      return '+';
    case 'Semicolon':
      return 'Ö';
    case 'Quote':
      return 'Ä';
    case 'Comma':
      return ',';
    case 'Period':
      return '.';
    case 'Slash':
      return '-';
    case 'Backquote':
      return '^';
    default:
      return code;
  }
}
