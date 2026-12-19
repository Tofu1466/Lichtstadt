import { X } from 'lucide-react';
import { MapTrafficDot, MiniMapData, Point2D } from '../city/types';

interface FullMapModalProps {
  open: boolean;
  onClose: () => void;
  data: MiniMapData | null;
  carX: number;
  carZ: number;
  headingRad: number;
  elevation: number;
  offroad: boolean;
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

export function FullMapModal({
  open,
  onClose,
  data,
  carX,
  carZ,
  headingRad,
  elevation,
  offroad,
  trafficDots,
  mapKeyLabel,
}: FullMapModalProps) {
  if (!open) return null;

  const width = 960;
  const height = 470;
  const halfX = data?.halfX ?? 1080;
  const halfZ = data?.halfZ ?? 520;
  const pad = 26;

  const sx = (x: number) => pad + ((x + halfX) / (halfX * 2)) * (width - pad * 2);
  const sz = (z: number) => pad + ((z + halfZ) / (halfZ * 2)) * (height - pad * 2);

  const px = Math.max(pad, Math.min(width - pad, sx(carX)));
  const py = Math.max(pad, Math.min(height - pad, sz(carZ)));
  const deg = (-headingRad * 180) / Math.PI;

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
              <span>{offroad ? 'Gelände (Offroad)' : 'Straße'}</span>
              <span className="mx-1.5 opacity-50" aria-hidden="true">·</span>
              <span>Schließen mit {mapKeyLabel} oder Esc</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Karte schließen"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-slate-200 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* Interactive-scale SVG Map */}
        <div className="relative overflow-hidden rounded-xl border border-white/10 bg-[#091522]">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="block h-auto max-h-[65vh] w-full"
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
              <line
                key={`gx-${gx}`}
                x1={gx}
                y1={0}
                x2={gx}
                y2={height}
                stroke="rgba(148,163,184,0.06)"
                strokeWidth="1"
              />
            ))}
            {[118, 235, 352].map((gy) => (
              <line
                key={`gy-${gy}`}
                x1={0}
                y1={gy}
                x2={width}
                y2={gy}
                stroke="rgba(148,163,184,0.06)"
                strokeWidth="1"
              />
            ))}

            {/* Island Coastlines */}
            {data?.islands.map((poly, i) => (
              <g key={`isl-g-${i}`}>
                <path
                  d={toPath(poly, sx, sz, true)}
                  fill="none"
                  stroke="rgba(56,189,248,0.18)"
                  strokeWidth="10"
                  strokeLinejoin="round"
                />
                <path
                  d={toPath(poly, sx, sz, true)}
                  fill="#243f34"
                  stroke="#6d8d7d"
                  strokeWidth="2.2"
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
                strokeWidth="1.2"
                opacity="0.82"
              />
            ))}

            {/* Sandy Beach Zone */}
            {data?.beachPoly && data.beachPoly.length > 2 && (
              <g>
                <path
                  d={toPath(data.beachPoly, sx, sz, true)}
                  fill="#e5c88e"
                  stroke="#f8e8c2"
                  strokeWidth="1.4"
                  opacity="0.92"
                />
                <text
                  x={sx(-485)}
                  y={sz(252)}
                  fill="#fef3c7"
                  fontSize="12"
                  fontWeight="600"
                  textAnchor="middle"
                  style={{ textShadow: '0 1px 4px rgba(0,0,0,0.85)' }}
                >
                  Strand
                </text>
              </g>
            )}

            {/* Roads */}
            {data?.roads.map((r, i) => {
              const isBridge = r.kind === 'bridge' || r.kind === 'viaduct';
              const isMountain = r.kind === 'mountain';
              const strokeColor = isBridge
                ? '#e2e8f0'
                : isMountain
                  ? '#d4aa78'
                  : r.kind === 'highway'
                    ? '#94a3b8'
                    : '#5f6f82';
              const strokeW = isBridge
                ? 7.2
                : r.kind === 'highway'
                  ? 6.4
                  : isMountain
                    ? 4.6
                    : 3.6;
              return (
                <path
                  key={`rd-${i}`}
                  d={toPath(r.points, sx, sz, r.closed ?? r.kind === 'highway')}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={strokeW}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              );
            })}

            {/* Landmark labels */}
            <text
              x={sx(-10)}
              y={sz(-192)}
              textAnchor="middle"
              fill="#e2e8f0"
              fontSize="13"
              fontFamily="Plus Jakarta Sans, sans-serif"
              fontWeight="600"
            >
              Innenstadt
            </text>
            <text
              x={sx(34)}
              y={sz(296)}
              textAnchor="middle"
              fill="#cbd5e1"
              fontSize="11.5"
              fontFamily="Plus Jakarta Sans, sans-serif"
              fontWeight="600"
            >
              Hafen
            </text>
            <text
              x={sx(418)}
              y={sz(116)}
              textAnchor="middle"
              fill="#e2e8f0"
              fontSize="11"
              fontFamily="Plus Jakarta Sans, sans-serif"
              fontWeight="500"
            >
              Südbrücke
            </text>
            <text
              x={sx(418)}
              y={sz(-156)}
              textAnchor="middle"
              fill="#e2e8f0"
              fontSize="11"
              fontFamily="Plus Jakarta Sans, sans-serif"
              fontWeight="500"
            >
              Nordviadukt
            </text>
            <text
              x={sx(712)}
              y={sz(-186)}
              textAnchor="middle"
              fill="#e2e8f0"
              fontSize="12"
              fontFamily="Plus Jakarta Sans, sans-serif"
              fontWeight="600"
            >
              Ostdorf
            </text>

            {/* Mountain Peak Marker */}
            {data && (
              <g>
                <polygon
                  points={`${sx(data.mountainPeak.x)},${sz(data.mountainPeak.z) - 9} ${sx(data.mountainPeak.x) + 8},${sz(data.mountainPeak.z) + 6} ${sx(data.mountainPeak.x) - 8},${sz(data.mountainPeak.z) + 6}`}
                  fill="#e5d4b7"
                  stroke="#1f2937"
                  strokeWidth="1.5"
                />
                <text
                  x={sx(data.mountainPeak.x)}
                  y={sz(data.mountainPeak.z) + 21}
                  textAnchor="middle"
                  fill="#f3e5c8"
                  fontSize="12"
                  fontFamily="Plus Jakarta Sans, sans-serif"
                  fontWeight="600"
                >
                  {data.mountainPeak.label}
                </text>
              </g>
            )}

            {/* Lighthouse Marker */}
            {data && (
              <g>
                <circle
                  cx={sx(data.lighthouse.x)}
                  cy={sz(data.lighthouse.z)}
                  r={6.5}
                  fill="#fde68a"
                  stroke="#0f172a"
                  strokeWidth="1.8"
                />
                <text
                  x={sx(data.lighthouse.x)}
                  y={sz(data.lighthouse.z) + 20}
                  textAnchor="middle"
                  fill="#fef08a"
                  fontSize="11.5"
                  fontFamily="Plus Jakarta Sans, sans-serif"
                  fontWeight="600"
                >
                  Leuchtturm
                </text>
              </g>
            )}

            {/* Live NPC traffic dots */}
            {trafficDots?.map((d, i) => (
              <circle
                key={`trf-${i}`}
                cx={sx(d.x)}
                cy={sz(d.z)}
                r={3.2}
                fill="#cbd5e1"
                stroke="#0f172a"
                strokeWidth="0.9"
                opacity="0.82"
              />
            ))}

            {/* Compass Rose (top-right) */}
            <g transform={`translate(${width - 42}, 42)`}>
              <circle r="18" fill="rgba(11,14,22,0.7)" stroke="rgba(255,255,255,0.18)" strokeWidth="1" />
              <polygon points="0,-12 3.5,-2 -3.5,-2" fill="#f59e0b" />
              <text
                y="9"
                textAnchor="middle"
                fill="#e2e8f0"
                fontSize="9"
                fontFamily="JetBrains Mono, monospace"
                fontWeight="600"
              >
                N
              </text>
            </g>

            {/* Player Vehicle Arrow + Heading Cone */}
            <g transform={`translate(${px}, ${py}) rotate(${deg})`}>
              <polygon
                points="0,-10 14,-38 -14,-38"
                fill="rgba(245,158,11,0.18)"
              />
              <polygon
                points="0,-12 8.5,8.5 0,4 -8.5,8.5"
                fill="#f59e0b"
                stroke="#091522"
                strokeWidth="2"
              />
            </g>
          </svg>
        </div>

        {/* Simple Legend */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-300">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm bg-amber-500" />
              Dein Auto
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rounded-full bg-slate-300" />
              Verkehr
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-1.5 w-4 rounded-full bg-[#94a3b8]" />
              Küstenstraße
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-1.5 w-4 rounded-full bg-[#d4aa78]" />
              Bergpass
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-1.5 w-4 rounded-full bg-[#e2e8f0]" />
              Brücken
            </span>
          </div>
          <span className="text-slate-400">
            Ziehe auf leerer Fläche oder mit Rechtsklick zum Kamera-Drehen
          </span>
        </div>
      </div>
    </div>
  );
}
