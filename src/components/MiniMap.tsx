import { memo, useMemo } from 'react';
import { Maximize2 } from 'lucide-react';
import { MapTrafficDot, MiniMapData, PlayerMode, Point2D } from '../city/types';

interface MiniMapProps {
  data: MiniMapData | null;
  carX: number;
  carZ: number;
  headingRad: number;
  playerMode?: PlayerMode;
  trafficDots?: MapTrafficDot[];
  onOpen?: () => void;
  mapKeyLabel?: string;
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

export const MiniMap = memo(function MiniMap({
  data,
  carX,
  carZ,
  headingRad,
  playerMode = 'car',
  trafficDots,
  onOpen,
  mapKeyLabel = 'K',
}: MiniMapProps) {
  const width = 122;
  const height = 66;
  const halfX = data?.halfX ?? 2450;
  const halfZ = data?.halfZ ?? 1320;
  const centerX = data?.centerX ?? -120;
  const centerZ = data?.centerZ ?? -120;
  const pad = 4;

  const sx = (x: number) => pad + ((x - centerX + halfX) / (halfX * 2)) * (width - pad * 2);
  const sz = (z: number) => pad + ((z - centerZ + halfZ) / (halfZ * 2)) * (height - pad * 2);

  const staticBaseSvg = useMemo(() => {
    const lsx = (x: number) => pad + ((x - centerX + halfX) / (halfX * 2)) * (width - pad * 2);
    const lsz = (z: number) => pad + ((z - centerZ + halfZ) / (halfZ * 2)) * (height - pad * 2);
    return (
      <>
        <rect x={0} y={0} width={width} height={height} fill="#0b1d30" />

        {/* Organic Island Coastlines */}
        {data?.islands.map((poly, i) => (
          <path
            key={`isl-${i}`}
            d={toPath(poly, lsx, lsz, true)}
            fill="#284237"
            stroke="#607a6d"
            strokeWidth="0.9"
          />
        ))}

        {/* City District Footprint */}
        {data?.cityZones.map((poly, i) => (
          <path
            key={`cz-${i}`}
            d={toPath(poly, lsx, lsz, true)}
            fill="#3e4b59"
            opacity="0.72"
          />
        ))}

        {/* Sandy Beach */}
        {data?.beachPoly && data.beachPoly.length > 2 && (
          <path
            d={toPath(data.beachPoly, lsx, lsz, true)}
            fill="#e5c88e"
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
            ? '#cbd5e1'
            : isTunnel
              ? '#7dd3fc'
              : isGravel
                ? '#d6c3a1'
                : isForest
                  ? '#8da677'
                  : isMountain
                    ? '#c29c70'
                    : r.kind === 'highway'
                      ? '#7b8ba1'
                      : '#475569';
          const strokeW = r.kind === 'highway' || isBridge ? 1.65 : isMountain || isTunnel ? 1.25 : 0.95;
          return (
            <path
              key={`rd-${i}`}
              d={toPath(r.points, lsx, lsz, r.closed ?? r.kind === 'highway')}
              fill="none"
              stroke={strokeColor}
              strokeWidth={strokeW}
              strokeDasharray={isTunnel ? '2 1.6' : undefined}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          );
        })}

        {/* Quarry Marker */}
        {data?.quarry && (
          <polygon
            points={`${lsx(data.quarry.x)},${lsz(data.quarry.z) - 2.3} ${lsx(data.quarry.x) + 2.3},${lsz(data.quarry.z)} ${lsx(data.quarry.x)},${lsz(data.quarry.z) + 2.3} ${lsx(data.quarry.x) - 2.3},${lsz(data.quarry.z)}`}
            fill="#d6c3a1"
          />
        )}

        {/* Mountain Peak Marker */}
        {data && (
          <polygon
            points={`${lsx(data.mountainPeak.x)},${lsz(data.mountainPeak.z) - 2.4} ${lsx(data.mountainPeak.x) + 2.1},${lsz(data.mountainPeak.z) + 1.6} ${lsx(data.mountainPeak.x) - 2.1},${lsz(data.mountainPeak.z) + 1.6}`}
            fill="#d6c5a9"
          />
        )}

        {/* Lighthouse Marker */}
        {data && (
          <circle
            cx={lsx(data.lighthouse.x)}
            cy={lsz(data.lighthouse.z)}
            r={1.6}
            fill="#fde68a"
          />
        )}

        {/* West Harbor Marker */}
        {data?.westHarbor && (
          <rect
            x={lsx(data.westHarbor.x) - 1.6}
            y={lsz(data.westHarbor.z) - 1.6}
            width={3.2}
            height={3.2}
            rx={0.5}
            fill="#94a3b8"
            stroke="#091522"
            strokeWidth="0.4"
          />
        )}

        {/* Airport Runway Strip */}
        {data?.airport && (
          <g>
            <line
              x1={lsx(data.airport.runwayX)}
              y1={lsz(data.airport.runwayZ0)}
              x2={lsx(data.airport.runwayX)}
              y2={lsz(data.airport.runwayZ1)}
              stroke="#1e293b"
              strokeWidth="2.8"
              strokeLinecap="butt"
            />
            <line
              x1={lsx(data.airport.runwayX)}
              y1={lsz(data.airport.runwayZ0) + 1}
              x2={lsx(data.airport.runwayX)}
              y2={lsz(data.airport.runwayZ1) - 1}
              stroke="#facc15"
              strokeWidth="0.55"
              strokeDasharray="1.3 1.1"
            />
          </g>
        )}

        {/* Service Station Markers (Werkstatt & Tankstellen) */}
        {data?.serviceStations?.map((st) => (
          <rect
            key={st.id}
            x={lsx(st.x) - 1.3}
            y={lsz(st.z) - 1.3}
            width={2.6}
            height={2.6}
            rx={0.5}
            fill={st.kind === 'garage' ? '#f59e0b' : '#38bdf8'}
          />
        ))}
      </>
    );
  }, [data, halfX, halfZ, centerX, centerZ]);

  const px = Math.max(4, Math.min(width - 4, sx(carX)));
  const py = Math.max(4, Math.min(height - 4, sz(carZ)));
  const deg = (-headingRad * 180) / Math.PI;

  const content = (
    <>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="block">
        {staticBaseSvg}

        {/* Subtle traffic dots */}
        {trafficDots?.map((d, i) => (
          <circle
            key={`tr-${i}`}
            cx={sx(d.x)}
            cy={sz(d.z)}
            r={0.8}
            fill="rgba(226,232,240,0.55)"
          />
        ))}

        {/* Player Vehicle / Plane Marker */}
        <g transform={`translate(${px}, ${py}) rotate(${deg})`}>
          {playerMode === 'plane' ? (
            <path
              d="M0,-4.8 L0.9,-1.7 L4.6,0.4 L4.6,1.5 L0.9,0.4 L0.7,3.1 L2.1,4.1 L2.1,4.8 L0,4.2 L-2.1,4.8 L-2.1,4.1 L-0.7,3.1 L-0.9,0.4 L-4.6,1.5 L-4.6,0.4 L-0.9,-1.7 Z"
              fill="#38bdf8"
              stroke="#091522"
              strokeWidth="0.55"
            />
          ) : (
            <polygon
              points="0,-4.4 3.0,3.2 0,1.7 -3.0,3.2"
              fill="#f59e0b"
              stroke="#091522"
              strokeWidth="0.6"
            />
          )}
        </g>
      </svg>
      {onOpen && (
        <span
          className="pointer-events-none absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded bg-black/55 text-slate-200 opacity-80 transition-opacity group-hover:opacity-100"
          aria-hidden="true"
        >
          <Maximize2 className="h-2.5 w-2.5" />
        </span>
      )}
    </>
  );

  if (onOpen) {
    return (
      <button
        type="button"
        onClick={onOpen}
        onContextMenu={(e) => e.preventDefault()}
        title={`Karte öffnen (${mapKeyLabel})`}
        aria-label={`Inselkarte öffnen (${mapKeyLabel})`}
        className="group relative shrink-0 overflow-hidden rounded-lg border border-white/15 bg-[#091522] transition-transform hover:border-amber-300/60 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-amber-400"
        style={{ width, height }}
      >
        {content}
      </button>
    );
  }

  return (
    <div
      className="relative shrink-0 overflow-hidden rounded-lg border border-white/15 bg-[#091522]"
      style={{ width, height }}
      aria-label="Inselkarte"
    >
      {content}
    </div>
  );
});
