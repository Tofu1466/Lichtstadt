interface SpeedometerGaugeProps {
  speedKmh: number;
  gear: string;
  rpm: number;
  rpmNorm: number;
  boosting: boolean;
  drifting: boolean;
  offroad: boolean;
  airborne: boolean;
  compact?: boolean;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(cx: number, cy: number, r: number, startAngle: number, endAngle: number) {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = endAngle - startAngle <= 180 ? '0' : '1';
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 0 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

// Shared gauge geometry: sweeps 250° from -125° to +125° (top-centered automotive cluster)
const START_DEG = -125;
const END_DEG = 125;
const SWEEP_DEG = END_DEG - START_DEG;

export function SpeedometerGauge({
  speedKmh,
  gear,
  rpm,
  rpmNorm,
  boosting,
  drifting,
  offroad,
  airborne,
  compact = false,
}: SpeedometerGaugeProps) {
  // Speed dial: 0..180 km/h (boost peaks around ~158 km/h)
  const maxSpeedDial = 180;
  const clampedSpeed = Math.max(0, Math.min(maxSpeedDial, speedKmh));
  const speedFrac = clampedSpeed / maxSpeedDial;
  const speedAngle = START_DEG + speedFrac * SWEEP_DEG;

  // RPM dial: 0..8000 U/min (redline 6500..8000)
  const clampedRpmNorm = Math.max(0, Math.min(1, rpmNorm));
  const rpmAngle = START_DEG + clampedRpmNorm * SWEEP_DEG;
  const redlineStartDeg = START_DEG + (6.5 / 8) * SWEEP_DEG;
  const inRedline = clampedRpmNorm >= 0.81;

  const speedColor = boosting ? '#38bdf8' : drifting ? '#f59e0b' : '#f8fafc';
  const speedArcColor = boosting ? '#38bdf8' : drifting ? '#f59e0b' : '#fbbf24';
  const rpmArcColor = inRedline ? '#ef4444' : clampedRpmNorm > 0.65 ? '#f59e0b' : '#34d399';

  const dialSize = compact ? 74 : 96;
  const speedTicks = [0, 30, 60, 90, 120, 150, 180];
  const rpmTicks = [0, 1, 2, 3, 4, 5, 6, 7, 8];

  const cx = 50;
  const cy = 54;
  const rTrack = 40;
  const speedNeedleTip = polarToCartesian(cx, cy, 34, speedAngle);
  const speedNeedleTail = polarToCartesian(cx, cy, 7, speedAngle + 180);
  const rpmNeedleTip = polarToCartesian(cx, cy, 34, rpmAngle);
  const rpmNeedleTail = polarToCartesian(cx, cy, 7, rpmAngle + 180);

  return (
    <div
      className="flex items-center gap-2 sm:gap-2.5"
      aria-label={`Tacho ${speedKmh} km/h, ${Math.round(rpm)} Umdrehungen pro Minute, Gang ${gear}`}
    >
      {/* Left Dial: Drehzahlmesser (RPM) */}
      <div className="relative flex flex-col items-center">
        <svg
          width={dialSize}
          height={compact ? 68 : 88}
          viewBox="0 0 100 94"
          className="overflow-visible"
        >
          {/* Background dial arc */}
          <path
            d={describeArc(cx, cy, rTrack, START_DEG, END_DEG)}
            fill="none"
            stroke="rgba(148,163,184,0.22)"
            strokeWidth="5.5"
            strokeLinecap="round"
          />
          {/* Redline zone arc (6.5k..8k) */}
          <path
            d={describeArc(cx, cy, rTrack, redlineStartDeg, END_DEG)}
            fill="none"
            stroke="rgba(239,68,68,0.58)"
            strokeWidth="5.5"
            strokeLinecap="round"
          />
          {/* Active RPM arc */}
          {clampedRpmNorm > 0.01 && (
            <path
              d={describeArc(cx, cy, rTrack, START_DEG, Math.max(START_DEG + 1, rpmAngle))}
              fill="none"
              stroke={rpmArcColor}
              strokeWidth="5.5"
              strokeLinecap="round"
            />
          )}

          {/* Tick marks & numerals */}
          {rpmTicks.map((t) => {
            const ang = START_DEG + (t / 8) * SWEEP_DEG;
            const pOuter = polarToCartesian(cx, cy, 36.5, ang);
            const pInner = polarToCartesian(cx, cy, 31.5, ang);
            const pLabel = polarToCartesian(cx, cy, 24.5, ang);
            const isRed = t >= 7;
            return (
              <g key={`rpm-${t}`}>
                <line
                  x1={pInner.x}
                  y1={pInner.y}
                  x2={pOuter.x}
                  y2={pOuter.y}
                  stroke={isRed ? '#f87171' : 'rgba(226,232,240,0.7)'}
                  strokeWidth={t % 2 === 0 ? '1.8' : '1.1'}
                />
                {!compact && (
                  <text
                    x={pLabel.x}
                    y={pLabel.y + 2.8}
                    textAnchor="middle"
                    fill={isRed ? '#fca5a5' : 'rgba(203,213,225,0.85)'}
                    fontSize="7.4"
                    fontFamily="JetBrains Mono, monospace"
                    fontWeight="600"
                  >
                    {t}
                  </text>
                )}
              </g>
            );
          })}

          {/* RPM Needle */}
          <line
            x1={rpmNeedleTail.x}
            y1={rpmNeedleTail.y}
            x2={rpmNeedleTip.x}
            y2={rpmNeedleTip.y}
            stroke={inRedline ? '#ef4444' : '#f59e0b'}
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <circle cx={cx} cy={cy} r="4.2" fill="#0f172a" stroke="#e2e8f0" strokeWidth="1.5" />

          {/* Digital Gear & RPM readout */}
          <text
            x={cx}
            y={cy + 20}
            textAnchor="middle"
            fill={inRedline ? '#fca5a5' : '#ffffff'}
            fontSize="16"
            fontFamily="Oxanium, sans-serif"
            fontWeight="700"
          >
            {gear}
          </text>
          <text
            x={cx}
            y={cy + 30.5}
            textAnchor="middle"
            fill="rgba(148,163,184,0.92)"
            fontSize="6.6"
            fontFamily="JetBrains Mono, monospace"
          >
            {`${(Math.round(rpm / 100) / 10).toFixed(1)}k U/m`}
          </text>
        </svg>
      </div>

      {/* Right Dial: Tacho (km/h) */}
      <div className="relative flex flex-col items-center">
        <svg
          width={dialSize}
          height={compact ? 68 : 88}
          viewBox="0 0 100 94"
          className="overflow-visible"
        >
          {/* Background dial arc */}
          <path
            d={describeArc(cx, cy, rTrack, START_DEG, END_DEG)}
            fill="none"
            stroke="rgba(148,163,184,0.22)"
            strokeWidth="5.5"
            strokeLinecap="round"
          />
          {/* Active Speed arc */}
          {speedFrac > 0.008 && (
            <path
              d={describeArc(cx, cy, rTrack, START_DEG, Math.max(START_DEG + 1, speedAngle))}
              fill="none"
              stroke={speedArcColor}
              strokeWidth="5.5"
              strokeLinecap="round"
            />
          )}

          {/* Tick marks & numerals */}
          {speedTicks.map((val) => {
            const ang = START_DEG + (val / maxSpeedDial) * SWEEP_DEG;
            const pOuter = polarToCartesian(cx, cy, 36.5, ang);
            const pInner = polarToCartesian(cx, cy, 31.2, ang);
            const pLabel = polarToCartesian(cx, cy, 23.5, ang);
            return (
              <g key={`spd-${val}`}>
                <line
                  x1={pInner.x}
                  y1={pInner.y}
                  x2={pOuter.x}
                  y2={pOuter.y}
                  stroke="rgba(226,232,240,0.75)"
                  strokeWidth="1.6"
                />
                {!compact && val % 60 === 0 && (
                  <text
                    x={pLabel.x}
                    y={pLabel.y + 2.6}
                    textAnchor="middle"
                    fill="rgba(203,213,225,0.85)"
                    fontSize="7"
                    fontFamily="JetBrains Mono, monospace"
                    fontWeight="600"
                  >
                    {val}
                  </text>
                )}
              </g>
            );
          })}

          {/* Speed Needle */}
          <line
            x1={speedNeedleTail.x}
            y1={speedNeedleTail.y}
            x2={speedNeedleTip.x}
            y2={speedNeedleTip.y}
            stroke={boosting ? '#38bdf8' : '#f8fafc'}
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <circle cx={cx} cy={cy} r="4.2" fill="#0f172a" stroke="#e2e8f0" strokeWidth="1.5" />

          {/* Digital km/h readout */}
          <text
            x={cx}
            y={cy + 20.5}
            textAnchor="middle"
            fill={speedColor}
            fontSize="18"
            fontFamily="Oxanium, sans-serif"
            fontWeight="700"
          >
            {speedKmh}
          </text>
          <text
            x={cx}
            y={cy + 30.5}
            textAnchor="middle"
            fill="rgba(148,163,184,0.92)"
            fontSize="7"
            fontFamily="JetBrains Mono, monospace"
          >
            km/h
          </text>
        </svg>

        {/* Quiet inline surface/state readout under right dial */}
        {(drifting || boosting || offroad || airborne) && (
          <div className="pointer-events-none absolute -bottom-1.5 flex items-center gap-1 whitespace-nowrap font-mono-tech text-[9.5px] font-semibold tracking-tight">
            {airborne ? (
              <span className="text-sky-300">Luft</span>
            ) : drifting ? (
              <span className="text-amber-300">Drift</span>
            ) : boosting ? (
              <span className="text-sky-300">Boost</span>
            ) : (
              <span className="text-amber-200/90">Gelände</span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
