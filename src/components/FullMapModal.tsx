import { Minus, Plus, RotateCcw, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { MapTrafficDot, MiniMapData, PlayerMode, Point2D } from '../city/types';

interface FullMapModalProps {
  open: boolean;
  onClose: () => void;
  data: MiniMapData | null;
  carX: number;
  carZ: number;
  headingRad: number;
  playerMode?: PlayerMode;
  elevation: number;
  offroad: boolean;
  surfaceKind?: 'road' | 'gravel' | 'forest' | 'offroad' | 'tunnel';
  trafficDots?: MapTrafficDot[];
  mapKeyLabel: string;
}

function toPath(
  pts: Point2D[],
  sx: (v: number) => number,
  sz: (v: number) => number,
  closed: boolean
): string {
  if (pts.length === 0) return '';
  let d = `M ${sx(pts[0].x).toFixed(1)} ${sz(pts[0].z).toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) {
    d += ` L ${sx(pts[i].x).toFixed(1)} ${sz(pts[i].z).toFixed(1)}`;
  }
  return closed ? d + ' Z' : d;
}

function surfaceLabel(kind: FullMapModalProps['surfaceKind'], offroad: boolean): string {
  if (kind === 'tunnel') return 'Tunnel';
  if (kind === 'gravel') return 'Schotterstraße';
  if (kind === 'forest') return 'Waldweg';
  if (kind === 'offroad' || offroad) return 'Gelände (Offroad)';
  return 'Straße';
}

export function FullMapModal({
  open,
  onClose,
  data,
  carX,
  carZ,
  headingRad,
  playerMode = 'car',
  elevation,
  offroad,
  surfaceKind,
  trafficDots,
  mapKeyLabel,
}: FullMapModalProps) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ active: boolean; x: number; y: number }>({ active: false, x: 0, y: 0 });

  if (!open) return null;

  const width = 960;
  const height = 520;
  const halfX = data?.halfX ?? 2450;
  const halfZ = data?.halfZ ?? 1320;
  const centerX = data?.centerX ?? -120;
  const centerZ = data?.centerZ ?? -120;
  const pad = 26;

  const sx = (x: number) => pad + ((x - centerX + halfX) / (halfX * 2)) * (width - pad * 2);
  const sz = (z: number) => pad + ((z - centerZ + halfZ) / (halfZ * 2)) * (height - pad * 2);

  const px = Math.max(pad, Math.min(width - pad, sx(carX)));
  const py = Math.max(pad, Math.min(height - pad, sz(carZ)));
  const deg = (-headingRad * 180) / Math.PI;

  const clampZoom = (z: number) => Math.max(1, Math.min(4.2, z));
  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const viewW = width / zoom;
  const viewH = height / zoom;
  const maxPanX = (width - viewW) * 0.5;
  const maxPanY = (height - viewH) * 0.5;
  const clampedPanX = Math.max(-maxPanX, Math.min(maxPanX, pan.x));
  const clampedPanY = Math.max(-maxPanY, Math.min(maxPanY, pan.y));
  const vbX = (width - viewW) * 0.5 + clampedPanX;
  const vbY = (height - viewH) * 0.5 + clampedPanY;

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.2 : 0.84;
    setZoom((z) => {
      const next = clampZoom(z * factor);
      if (next === 1) setPan({ x: 0, y: 0 });
      return next;
    });
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (zoom <= 1) return;
    dragRef.current = { active: true, x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragRef.current.active) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const scaleX = viewW / Math.max(1, rect.width);
    const scaleY = viewH / Math.max(1, rect.height);
    const dx = e.clientX - dragRef.current.x;
    const dy = e.clientY - dragRef.current.y;
    dragRef.current.x = e.clientX;
    dragRef.current.y = e.clientY;
    setPan((prev) => ({
      x: Math.max(-maxPanX, Math.min(maxPanX, prev.x - dx * scaleX)),
      y: Math.max(-maxPanY, Math.min(maxPanY, prev.y - dy * scaleY)),
    }));
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  return (
    <div
      data-modal-surface="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 sm:p-6"
      onClick={onClose}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div
        className="hud-surface flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl p-4 sm:p-5"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Inselkarte Lichtstadt"
      >
        {/* Header */}
        <div className="mb-3 flex items-center justify-between gap-4 border-b border-white/10 pb-2.5">
          <div>
            <h2 className="font-display text-lg font-bold tracking-tight text-white sm:text-xl">
              Inselkarte
            </h2>
            <p className="font-mono-tech text-[11px] text-slate-300">
              <span>Höhe {elevation} m</span>
              <span className="mx-1.5 opacity-50" aria-hidden="true">·</span>
              <span>{playerMode === 'plane' ? 'Im Flug' : surfaceLabel(surfaceKind, offroad)}</span>
              <span className="mx-1.5 opacity-50" aria-hidden="true">·</span>
              <span>Schließen mit {mapKeyLabel} oder Esc</span>
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setZoom((z) => clampZoom(z * 1.35))}
              aria-label="Hineinzoomen"
              title="Hineinzoomen"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-slate-200 hover:bg-white/15 hover:text-white"
            >
              <Plus className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() =>
                setZoom((z) => {
                  const next = clampZoom(z / 1.35);
                  if (next === 1) setPan({ x: 0, y: 0 });
                  return next;
                })
              }
              aria-label="Herauszoomen"
              title="Herauszoomen"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-slate-200 hover:bg-white/15 hover:text-white"
            >
              <Minus className="h-4 w-4" />
            </button>
            {zoom > 1.02 && (
              <button
                type="button"
                onClick={resetView}
                aria-label="Ansicht zurücksetzen"
                title="Ansicht zurücksetzen"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-slate-200 hover:bg-white/15 hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Karte schließen"
              className="ml-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-slate-200 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-2 focus-visible:outline-amber-400"
            >
              <X className="h-4.5 w-4.5" />
            </button>
          </div>
        </div>

        {/* Interactive Zoom/Pan SVG Map */}
        <div className="relative overflow-hidden rounded-xl border border-white/10 bg-[#091522]">
          <svg
            viewBox={`${vbX.toFixed(1)} ${vbY.toFixed(1)} ${viewW.toFixed(1)} ${viewH.toFixed(1)}`}
            onWheel={handleWheel}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className={`block h-auto max-h-[64vh] w-full select-none ${zoom > 1 ? 'cursor-grab active:cursor-grabbing' : ''}`}
            role="img"
            aria-label="Übersichtskarte der Insel Lichtstadt"
          >
            <defs>
              <radialGradient id="oceanGrad" cx="50%" cy="50%" r="70%">
                <stop offset="0%" stopColor="#0f2942" />
                <stop offset="100%" stopColor="#081421" />
              </radialGradient>
            </defs>

            <rect x={0} y={0} width={width} height={height} fill="url(#oceanGrad)" />

            {/* Subtle marine grid */}
            {[160, 320, 480, 640, 800].map((gx) => (
              <line key={`gx-${gx}`} x1={gx} y1={0} x2={gx} y2={height} stroke="rgba(148,163,184,0.06)" strokeWidth="1" />
            ))}
            {[130, 260, 390].map((gy) => (
              <line key={`gy-${gy}`} x1={0} y1={gy} x2={width} y2={gy} stroke="rgba(148,163,184,0.06)" strokeWidth="1" />
            ))}

            {/* Island Coastlines */}
            {data?.islands.map((poly, i) => (
              <g key={`isl-g-${i}`}>
                <path
                  d={toPath(poly, sx, sz, true)}
                  fill="none"
                  stroke="rgba(56,189,248,0.16)"
                  strokeWidth="8"
                  strokeLinejoin="round"
                />
                <path
                  d={toPath(poly, sx, sz, true)}
                  fill="#243f34"
                  stroke="#6d8d7d"
                  strokeWidth="1.8"
                  strokeLinejoin="round"
                />
              </g>
            ))}

            {/* City District Zone */}
            {data?.cityZones.map((poly, i) => (
              <path
                key={`cz-${i}`}
                d={toPath(poly, sx, sz, true)}
                fill="#394654"
                stroke="#64748b"
                strokeWidth="1.0"
                opacity="0.82"
              />
            ))}

            {/* Sandy Beach Zone */}
            {data?.beachPoly && data.beachPoly.length > 2 && (
              <path
                d={toPath(data.beachPoly, sx, sz, true)}
                fill="#e5c88e"
                stroke="#f8e8c2"
                strokeWidth="1.1"
                opacity="0.92"
              />
            )}

            {/* Roads */}
            {data?.roads.map((r, i) => {
              const isBridge = r.kind === 'bridge' || r.kind === 'viaduct';
              const isMountain = r.kind === 'mountain';
              const isGravel = r.kind === 'gravel';
              const isForest = r.kind === 'forest';
              const isTunnel = r.kind === 'tunnel';
              const strokeColor = isBridge
                ? '#e2e8f0'
                : isTunnel
                  ? '#7dd3fc'
                  : isGravel
                    ? '#d6c3a1'
                    : isForest
                      ? '#8da677'
                      : isMountain
                        ? '#d4aa78'
                        : r.kind === 'highway'
                          ? '#94a3b8'
                          : '#5f6f82';
              const strokeW = isBridge
                ? 4.4
                : r.kind === 'highway'
                  ? 3.6
                  : isMountain || isTunnel
                    ? 2.9
                    : isGravel || isForest
                      ? 2.3
                      : 1.9;
              return (
                <path
                  key={`rd-${i}`}
                  d={toPath(r.points, sx, sz, r.closed ?? r.kind === 'highway')}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={strokeW}
                  strokeDasharray={isTunnel ? '6 4' : undefined}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              );
            })}

            {/* Landmark Labels */}
            <text x={sx(-10)} y={sz(-210)} textAnchor="middle" fill="#e2e8f0" fontSize="11.5" fontFamily="Plus Jakarta Sans, sans-serif" fontWeight="600">
              Innenstadt
            </text>
            <text x={sx(34)} y={sz(335)} textAnchor="middle" fill="#cbd5e1" fontSize="10.5" fontFamily="Plus Jakarta Sans, sans-serif" fontWeight="600">
              Hafen
            </text>
            <text x={sx(712)} y={sz(-205)} textAnchor="middle" fill="#e2e8f0" fontSize="10.5" fontFamily="Plus Jakarta Sans, sans-serif" fontWeight="600">
              Ostdorf
            </text>
            {data?.forestLabel && (
              <text x={sx(data.forestLabel.x)} y={sz(data.forestLabel.z - 60)} textAnchor="middle" fill="#b7d39c" fontSize="11.5" fontFamily="Plus Jakarta Sans, sans-serif" fontWeight="600">
                {data.forestLabel.label}
              </text>
            )}
            {data?.tunnel && (
              <text
                x={sx((data.tunnel.x0 + data.tunnel.x1) * 0.5)}
                y={sz((data.tunnel.z0 + data.tunnel.z1) * 0.5 - 42)}
                textAnchor="middle"
                fill="#bae6fd"
                fontSize="10"
                fontFamily="Plus Jakarta Sans, sans-serif"
                fontWeight="600"
              >
                {data.tunnel.label}
              </text>
            )}

            {/* Quarry Marker */}
            {data?.quarry && (
              <g>
                <polygon
                  points={`${sx(data.quarry.x)},${sz(data.quarry.z) - 7} ${sx(data.quarry.x) + 7},${sz(data.quarry.z)} ${sx(data.quarry.x)},${sz(data.quarry.z) + 7} ${sx(data.quarry.x) - 7},${sz(data.quarry.z)}`}
                  fill="#d6c3a1"
                  stroke="#1f2937"
                  strokeWidth="1.2"
                />
                <text x={sx(data.quarry.x)} y={sz(data.quarry.z) + 21} textAnchor="middle" fill="#efe3c8" fontSize="10.5" fontFamily="Plus Jakarta Sans, sans-serif" fontWeight="600">
                  {data.quarry.label}
                </text>
              </g>
            )}

            {/* Mountain Peak Marker */}
            {data && (
              <g>
                <polygon
                  points={`${sx(data.mountainPeak.x)},${sz(data.mountainPeak.z) - 7} ${sx(data.mountainPeak.x) + 6.5},${sz(data.mountainPeak.z) + 5} ${sx(data.mountainPeak.x) - 6.5},${sz(data.mountainPeak.z) + 5}`}
                  fill="#e5d4b7"
                  stroke="#1f2937"
                  strokeWidth="1.2"
                />
                <text x={sx(data.mountainPeak.x)} y={sz(data.mountainPeak.z) + 18} textAnchor="middle" fill="#f3e5c8" fontSize="10" fontFamily="Plus Jakarta Sans, sans-serif" fontWeight="600">
                  {data.mountainPeak.label}
                </text>
              </g>
            )}

            {/* Lighthouse Marker */}
            {data && (
              <g>
                <circle cx={sx(data.lighthouse.x)} cy={sz(data.lighthouse.z)} r={5} fill="#fde68a" stroke="#0f172a" strokeWidth="1.4" />
                <text x={sx(data.lighthouse.x)} y={sz(data.lighthouse.z) + 17} textAnchor="middle" fill="#fef08a" fontSize="10" fontFamily="Plus Jakarta Sans, sans-serif" fontWeight="600">
                  Leuchtturm
                </text>
              </g>
            )}

            {/* West Harbor Marker */}
            {data?.westHarbor && (
              <g>
                <rect
                  x={sx(data.westHarbor.x) - 5.5}
                  y={sz(data.westHarbor.z) - 5.5}
                  width={11}
                  height={11}
                  rx={2}
                  fill="#94a3b8"
                  stroke="#0f172a"
                  strokeWidth="1.2"
                />
                <text
                  x={sx(data.westHarbor.x)}
                  y={sz(data.westHarbor.z) + 19}
                  textAnchor="middle"
                  fill="#cbd5e1"
                  fontSize="10"
                  fontFamily="Plus Jakarta Sans, sans-serif"
                  fontWeight="600"
                >
                  {data.westHarbor.label}
                </text>
              </g>
            )}

            {/* Airport Runway & Marker */}
            {data?.airport && (
              <g>
                <line
                  x1={sx(data.airport.runwayX)}
                  y1={sz(data.airport.runwayZ0)}
                  x2={sx(data.airport.runwayX)}
                  y2={sz(data.airport.runwayZ1)}
                  stroke="#1e293b"
                  strokeWidth="7.5"
                  strokeLinecap="butt"
                />
                <line
                  x1={sx(data.airport.runwayX)}
                  y1={sz(data.airport.runwayZ0) + 2}
                  x2={sx(data.airport.runwayX)}
                  y2={sz(data.airport.runwayZ1) - 2}
                  stroke="#facc15"
                  strokeWidth="1.3"
                  strokeDasharray="4 3"
                />
                <text
                  x={sx(data.airport.runwayX) + 8}
                  y={sz(data.airport.z) + 4}
                  textAnchor="start"
                  fill="#bae6fd"
                  fontSize="10.5"
                  fontFamily="Plus Jakarta Sans, sans-serif"
                  fontWeight="600"
                >
                  {data.airport.label}
                </text>
              </g>
            )}

            {/* Service Stations (Werkstatt & Tankstellen) */}
            {data?.serviceStations?.map((st) => (
              <g key={st.id}>
                <rect
                  x={sx(st.x) - 3.6}
                  y={sz(st.z) - 3.6}
                  width={7.2}
                  height={7.2}
                  rx={1.5}
                  fill={st.kind === 'garage' ? '#f59e0b' : '#38bdf8'}
                  stroke="#091522"
                  strokeWidth="1.1"
                />
              </g>
            ))}

            {/* Live NPC traffic dots */}
            {trafficDots?.map((d, i) => (
              <circle key={`trf-${i}`} cx={sx(d.x)} cy={sz(d.z)} r={2.3} fill="#cbd5e1" stroke="#0f172a" strokeWidth="0.7" opacity="0.82" />
            ))}

            {/* Compass Rose (anchored top-right of current viewBox) */}
            <g transform={`translate(${vbX + viewW - 34 / zoom}, ${vbY + 34 / zoom}) scale(${1 / zoom})`}>
              <circle r="17" fill="rgba(11,14,22,0.72)" stroke="rgba(255,255,255,0.18)" strokeWidth="1" />
              <polygon points="0,-11 3.2,-2 -3.2,-2" fill="#f59e0b" />
              <text y="8.5" textAnchor="middle" fill="#e2e8f0" fontSize="8.5" fontFamily="JetBrains Mono, monospace" fontWeight="600">
                N
              </text>
            </g>

            {/* Player Vehicle / Plane Marker */}
            <g transform={`translate(${px}, ${py}) rotate(${deg})`}>
              {playerMode === 'plane' ? (
                <>
                  <polygon points="0,-8 10,-28 -10,-28" fill="rgba(56,189,248,0.22)" />
                  <path
                    d="M0,-10.5 L2,-3.8 L10.2,1 L10.2,3.4 L2,1 L1.5,7 L4.6,9.2 L4.6,10.8 L0,9.4 L-4.6,10.8 L-4.6,9.2 L-1.5,7 L-2,1 L-10.2,3.4 L-10.2,1 L-2,-3.8 Z"
                    fill="#38bdf8"
                    stroke="#091522"
                    strokeWidth="1.3"
                  />
                </>
              ) : (
                <>
                  <polygon points="0,-8 10,-28 -10,-28" fill="rgba(245,158,11,0.2)" />
                  <polygon points="0,-9.5 7,7 0,3.2 -7,7" fill="#f59e0b" stroke="#091522" strokeWidth="1.6" />
                </>
              )}
            </g>
          </svg>
        </div>

        {/* Legend */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-300">
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm bg-amber-500" />
              Auto / Werkstatt
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm bg-sky-400" />
              Tankstelle
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-1.5 w-4 rounded-full bg-[#94a3b8]" />
              Küstenstraße
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-1.5 w-4 rounded-full bg-[#d6c3a1]" />
              Schotterstraße
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-1.5 w-4 rounded-full bg-[#8da677]" />
              Waldweg
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-1.5 w-4 border-t-2 border-dashed border-sky-300" />
              Tunnel
            </span>
          </div>
          <span className="text-slate-400">
            Mausrad zum Zoomen · Ziehen zum Verschieben
          </span>
        </div>
      </div>
    </div>
  );
}
