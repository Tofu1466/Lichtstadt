import { MiniMapData } from '../city/types';

interface MiniMapProps {
  data: MiniMapData | null;
  carX: number;
  carZ: number;
  headingRad: number;
}

export function MiniMap({ data, carX, carZ, headingRad }: MiniMapProps) {
  const size = 56;
  const half = data?.halfSize ?? 180;
  const toSvg = (v: number) => ((v + half) / (half * 2)) * size;
  const toDim = (v: number) => (v / (half * 2)) * size;

  const px = Math.max(3, Math.min(size - 3, toSvg(carX)));
  const py = Math.max(3, Math.min(size - 3, toSvg(carZ)));
  //headingRad=0 points toward -Z (up in SVG, angle 0)
  const deg = (-headingRad * 180) / Math.PI;

  return (
    <div
      className="relative shrink-0 overflow-hidden rounded-lg border border-white/15 bg-[#090d14]"
      style={{ width: size, height: size }}
      aria-label="Stadtkarte"
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="block">
        <rect x={0} y={0} width={size} height={size} fill="#101622" />
        {data?.roads.map((r, i) => (
          <rect
            key={`r-${i}`}
            x={toSvg(r.x - r.w * 0.5)}
            y={toSvg(r.z - r.d * 0.5)}
            width={Math.max(1.2, toDim(r.w))}
            height={Math.max(1.2, toDim(r.d))}
            fill="#2b3446"
          />
        ))}
        {data?.blocks.map((b, i) => (
          <rect
            key={`b-${i}`}
            x={toSvg(b.x - b.w * 0.5)}
            y={toSvg(b.z - b.d * 0.5)}
            width={toDim(b.w)}
            height={toDim(b.d)}
            rx={0.8}
            fill={
              b.kind === 'park'
                ? '#2d5a43'
                : b.kind === 'downtown'
                  ? '#475569'
                  : '#334155'
            }
          />
        ))}
        <g transform={`translate(${px}, ${py}) rotate(${deg})`}>
          <polygon points="0,-4.2 3.2,3.4 0,1.8 -3.2,3.4" fill="#f59e0b" />
        </g>
      </svg>
    </div>
  );
}
