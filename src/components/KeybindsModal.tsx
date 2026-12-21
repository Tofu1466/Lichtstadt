import { useEffect, useRef, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import {
  DEFAULT_KEYBINDS,
  formatKeyCode,
  KEYBIND_LIST,
  KeybindAction,
  KeybindMap,
} from '../city/keybinds';

interface KeybindsModalProps {
  open: boolean;
  onClose: () => void;
  keybinds: KeybindMap;
  onChange: (next: KeybindMap) => void;
}

const GROUPS: Array<'Fahren' | 'Ansicht & Karte' | 'Fahrzeug & HUD'> = [
  'Fahren',
  'Ansicht & Karte',
  'Fahrzeug & HUD',
];

export function KeybindsModal({ open, onClose, keybinds, onChange }: KeybindsModalProps) {
  const [listeningAction, setListeningAction] = useState<KeybindAction | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (!open) {
      setListeningAction((prev) => (prev === null ? prev : null));
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (listeningAction) {
        e.preventDefault();
        e.stopPropagation();
        if (e.code === 'Escape') {
          setListeningAction(null);
          return;
        }
        const nextCode = e.code;
        const next: KeybindMap = { ...keybinds };
        // Swap cleanly if another action already uses this key
        const prevAction = (Object.keys(next) as KeybindAction[]).find(
          (k) => k !== listeningAction && next[k] === nextCode
        );
        if (prevAction) {
          next[prevAction] = next[listeningAction];
        }
        next[listeningAction] = nextCode;
        onChangeRef.current(next);
        setListeningAction(null);
        return;
      }

      if (e.code === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, listeningAction, keybinds]);

  if (!open) return null;

  return (
    <div
      data-modal-surface="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 sm:p-6"
      onClick={() => {
        setListeningAction(null);
        onClose();
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div
        className="hud-surface flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl p-4 sm:p-5"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Tastenbelegung anpassen"
      >
        <div className="mb-3 flex items-center justify-between gap-4 border-b border-white/10 pb-2.5">
          <div>
            <h2 className="font-display text-lg font-bold tracking-tight text-white sm:text-xl">
              Tastenbelegung
            </h2>
            <p className="text-xs text-slate-300">
              Klicke eine Taste an und drücke deine Wunsch-Taste. Esc bricht ab.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tastenbelegung schließen"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-slate-200 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto pr-1">
          {GROUPS.map((groupName) => {
            const items = KEYBIND_LIST.filter((item) => item.group === groupName);
            return (
              <div key={groupName}>
                <h3 className="mb-2 text-xs font-semibold text-slate-400">{groupName}</h3>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {items.map((item) => {
                    const isListening = listeningAction === item.action;
                    return (
                      <div
                        key={item.action}
                        className="flex items-center justify-between gap-3 rounded-lg bg-white/[0.04] px-3 py-2"
                      >
                        <span className="truncate text-xs font-medium text-slate-200">
                          {item.label}
                        </span>
                        <button
                          type="button"
                          onClick={() => setListeningAction(isListening ? null : item.action)}
                          className={`min-w-[86px] rounded-md border px-2.5 py-1 text-center font-mono-tech text-[11px] font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-amber-400 ${
                            isListening
                              ? 'border-amber-400 bg-amber-500/25 text-amber-100'
                              : 'border-white/15 bg-white/8 text-white hover:border-white/30 hover:bg-white/15'
                          }`}
                        >
                          {isListening ? 'Taste …' : formatKeyCode(keybinds[item.action])}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-3">
          <button
            type="button"
            onClick={() => {
              setListeningAction(null);
              onChange({ ...DEFAULT_KEYBINDS });
            }}
            className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-white/12 hover:text-white focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Standard wiederherstellen
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-400 focus-visible:outline-2 focus-visible:outline-amber-200"
          >
            Fertig
          </button>
        </div>
      </div>
    </div>
  );
}
