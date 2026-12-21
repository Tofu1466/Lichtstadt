import { X } from 'lucide-react';
import type { PerfStats } from '../city/types';

interface PerfOverlayProps {
  stats: PerfStats | null;
  onClose: () => void;
  onToggleBloom: (enabled: boolean) => void;
  onToggleShadows: (enabled: boolean) => void;
  onToggleLowDpr: (enabled: boolean) => void;
}

function TimingRow({ label, ms, color }: { label: string; ms: number; color: string }) {
  const pct = Math.min(100, (ms / 16.6) * 100);
  return (
    <div className="flex items-center gap-2 text-[11px]">
      <span className="w-[74px] shrink-0 text-slate-300">{label}</span>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%` }} />
      </div>
      <span className="w-[46px] shrink-0 text-right font-mono-tech text-slate-100">
        {ms.toFixed(2)} ms
      </span>
    </div>
  );
}

export function PerfOverlay({
  stats,
  onClose,
  onToggleBloom,
  onToggleShadows,
  onToggleLowDpr,
}: PerfOverlayProps) {
  if (!stats) {
    return (
      <div className="hud-surface fixed left-3 top-24 z-40 w-[264px] rounded-2xl border border-white/15 p-3 text-xs text-slate-200 shadow-xl sm:left-4">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-white">Performance-Test</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Performance-Test schließen"
            className="rounded-md p-1 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
        <p className="mt-2 text-slate-400">Messwerte werden erfasst…</p>
      </div>
    );
  }

  const fpsColor =
    stats.fps >= 50 ? 'text-emerald-300' : stats.fps >= 28 ? 'text-amber-300' : 'text-rose-400';

  return (
    <div className="hud-surface fixed left-3 top-24 z-40 flex w-[278px] flex-col gap-2.5 rounded-2xl border border-white/15 p-3 text-xs text-slate-200 shadow-xl sm:left-4">
      <div className="flex items-center justify-between">
        <div className="flex items-baseline gap-2">
          <span className={`font-mono-tech text-xl font-bold ${fpsColor}`}>{stats.fps}</span>
          <span className="text-[10px] uppercase tracking-wider text-slate-400">FPS</span>
          <span className="font-mono-tech text-[11px] text-slate-300">
            {stats.frameMs.toFixed(1)} ms (Peak {stats.peakFrameMs.toFixed(0)})
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Performance-Test schließen"
          className="rounded-md p-1 text-slate-400 hover:bg-white/10 hover:text-white"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex flex-col gap-1.5 border-y border-white/10 py-2">
        <TimingRow label="Render CPU" ms={stats.renderMs} color="bg-sky-400" />
        <TimingRow label="KI-Verkehr" ms={stats.trafficMs} color="bg-amber-400" />
        <TimingRow label="Welt/Chunks" ms={stats.worldMs} color="bg-emerald-400" />
        <TimingRow label="Physik" ms={stats.physicsMs} color="bg-violet-400" />
        <TimingRow label="Licht-Zyklus" ms={stats.moodMs} color="bg-rose-400" />
      </div>

      <div className="grid grid-cols-2 gap-x-3 gap-y-1 font-mono-tech text-[11px] text-slate-300">
        <div>
          Calls: <span className="text-white">{stats.drawCalls}</span>
        </div>
        <div>
          Tris: <span className="text-white">{Math.round(stats.triangles / 1000)}k</span>
        </div>
        <div>
          Geoms: <span className="text-white">{stats.geometries}</span>
        </div>
        <div>
          Tex: <span className="text-white">{stats.textures}</span>
        </div>
        <div className="col-span-2 text-slate-400">
          {stats.renderW}×{stats.renderH} · DPR {stats.pixelRatio.toFixed(2)}
          {stats.isSoftwareGl ? ' · Software-GL' : ''}
        </div>
      </div>

      <div className="flex items-center gap-1.5 pt-0.5">
        <button
          type="button"
          onClick={() => onToggleBloom(!stats.bloomEnabled)}
          className={`flex-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors ${
            stats.bloomEnabled
              ? 'border-sky-400/50 bg-sky-500/20 text-sky-100'
              : 'border-white/10 bg-white/5 text-slate-400 hover:text-white'
          }`}
        >
          Bloom
        </button>
        <button
          type="button"
          onClick={() => onToggleShadows(!stats.shadowsEnabled)}
          className={`flex-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors ${
            stats.shadowsEnabled
              ? 'border-amber-400/50 bg-amber-500/20 text-amber-100'
              : 'border-white/10 bg-white/5 text-slate-400 hover:text-white'
          }`}
        >
          Schatten
        </button>
        <button
          type="button"
          onClick={() => onToggleLowDpr(!stats.lowDpr)}
          className={`flex-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors ${
            stats.lowDpr
              ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-100'
              : 'border-white/10 bg-white/5 text-slate-400 hover:text-white'
          }`}
        >
          DPR 1×
        </button>
      </div>
      <p className="text-[10px] leading-tight text-slate-400">
        F3 zum Umschalten. Bloom, Schatten oder DPR 1× testen, um den GPU-Engpass zu sehen.
      </p>
    </div>
  );
}
