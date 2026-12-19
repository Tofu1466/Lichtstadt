import { MiniMapData, Point2D } from '../city/types';

interface MiniMapProps {
  data: MiniMapData | null;
  carX: number;
  carZ: number;
  headingRad: number;
}

function toPath(pts: Point2D[], sx: (v: number) => number, sz: (v: number) => number, closed: boolean): string {
  if (pts.length === 0) return '';
  let d = `M ${sx(pts[0].x).toFixed(1)} ${sz(pts[0].z).toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) {
    d += ` L ${sx(pts[i].x).toFixed(1)} ${sz(pts[i].z).toFixed(1)}`;
  }
  return closed ? d + ' Z' : d;
}

export function MiniMap({ data, carX, carZ, headingRad }: MiniMapProps) {
  const width = 104;
  const height = 54;
  const halfX = data?.halfX ?? 1080;
  const halfZ = data?.halfZ ?? 480;
  const pad = 4;

  const sx = (x: number) => pad + ((x + halfX) / (halfX * 2)) * (width - pad * 2);
  const sz = (z: number) => pad + ((z + halfZ) / (halfZ * 2)) * (height - pad * 2);

  const px = Math.max(4, Math.min(width - 4, sx(carX)));
  const py = Math.max(4, Math.min(height - 4, sz(carZ)));
  // headingRad=0 faces -Z (up in SVG, angle 0)
  const deg = (-headingRad * 180) / Math.PI;

  return (
    <div
      className="relative shrink-0 overflow-hidden rounded-lg border border-white/15 bg-[#091522]"
      style={{ width, height }}
      aria-label="Inselkarte"
    >
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="block">
        <rect x={0} y={0} width={width} height={height} fill="#0b1d30" />

        {/* Organic Island Coastlines */}
        {data?.islands.map((poly, i) => (
          <path
            key={`isl-${i}`}
            d={toPath(poly, sx, sz, true)}
            fill="#284237"
            stroke="#607a6d"
            strokeWidth="0.9"
          />
        ))}

        {/* City District Footprint */}
        {data?.cityZones.map((poly, i) => (
          <path
            key={`cz-${i}`}
            d={toPath(poly, sx, sz, true)}
            fill="#3e4b59"
            opacity="0.7"
          />
        ))}

        {/* Roads (highway, city, mountain, bridges highlighted) */}
        {data?.roads.map((r, i) => {
          const isBridge = r.kind === 'bridge' || r.kind === 'viaduct';
          const isMountain = r.kind === 'mountain';
          const strokeColor = isBridge
            ? '#cbd5e1'
            : isMountain
              ? '#c29c70'
              : r.kind === 'highway'
                ? '#64748b'
                : '#475569';
          const strokeW = r.kind === 'highway' || isBridge ? 1.85 : isMountain ? 1.15 : 1.05;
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

        {/* Mountain Peak Marker */}
        {data && (
          <polygon
            points={`${sx(data.mountainPeak.x)},${sz(data.mountainPeak.z) - 2.6} ${sx(data.mountainPeak.x) + 2.3},${sz(data.mountainPeak.z) + 1.8} ${sx(data.mountainPeak.x) - 2.3},${sz(data.mountainPeak.z) + 1.8}`}
            fill="#d6c5a9"
          />
        )}

        {/* Lighthouse Marker */}
        {data && (
          <circle
            cx={sx(data.lighthouse.x)}
            cy={sz(data.lighthouse.z)}
            r={1.7}
            fill="#fde68a"
          />
        )}

        {/* Player Car Arrow */}
        <g transform={`translate(${px}, ${py}) rotate(${deg})`}>
          <polygon points="0,-4.4 3.1,3.2 0,1.7 -3.1,3.2" fill="#f59e0b" stroke="#091522" strokeWidth="0.6" />
        </g>
      </svg>
    </div>
  );
}
