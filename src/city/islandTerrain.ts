import * as THREE from 'three';
import { Point2D, RoadKind, ServiceStationSpec, TunnelBranchSpec, TunnelSpec } from './types';

export const ISLAND_HALF_X = 2400;
export const ISLAND_HALF_Z = 1360;
export const TERRAIN_WORLD_W = 5120; // 16 chunks × 320 m
export const TERRAIN_WORLD_D = 2880; //  9 chunks × 320 m
export const TERRAIN_CHUNK_SIZE = 320;
export const WATER_LEVEL = 0;

// Merged massive alpine mountain massif (~4x taller than old 44m hill)
// Scenic lookout terrace overlooks downtown & bay while the craggy main alpine peak rises behind it
export const ALPINE_PEAK = { x: -680, z: -135, y: 176.0 };
export const MOUNTAIN_PEAK = { x: -465, z: -35, y: 118.0, label: 'Gipfel' };
export const SUMMIT_TURNAROUND_R = 19.2;

/** Single source of truth for where mountain pass guardrails exist (both visual mesh & collision). */
export function hasMountainGuardrail(x: number, y: number, z: number): boolean {
  return (
    y > 16.0 &&
    Math.hypot(x - MOUNTAIN_PEAK.x, z - MOUNTAIN_PEAK.z) >= SUMMIT_TURNAROUND_R + 1.8
  );
}

// West-Southwest Quarry Massif (Steinbruch) with terraced walls & flat pit floor
export const QUARRY_CENTER = { x: -1460, z: 140, pitY: 7.5, rimY: 46.0, radius: 165, label: 'Steinbruch' };
export const FOREST_CLEARING = { x: -140, z: -780, label: 'Nordwald' };

// Unified curved Y-shaped Alpine Tunnel system piercing the merged mountain:
// 1. Main highway bore: Portal A (city/inlet side) sweeps gracefully SW -> Portal B (quarry junction / beach side)
// 2. Side exit branch: curves right (NW) out of the mountain -> Portal C (direct onto Schotterweg / quarry_gravel)
export const TUNNEL_MAIN: TunnelBranchSpec = {
  id: 'tunnel_main',
  x0: -442,
  z0: -188,
  x1: -788,
  z1: 128,
  y0: 6.0,
  y1: 5.6,
  waypoints: [
    { x: -442, y: 6.0, z: -188 },
    { x: -492, y: 5.95, z: -176 },
    { x: -552, y: 5.89, z: -155 },
    { x: -614, y: 5.82, z: -120 },
    { x: -672, y: 5.75, z: -72 },
    { x: -724, y: 5.69, z: -12 },
    { x: -762, y: 5.64, z: 52 },
    { x: -788, y: 5.6, z: 128 },
  ],
  halfW: 8.6,
  clearH: 8.4,
  openStart: true,
  openEnd: true,
  junctionGap: {
    side: 1, // right (+rx, +rz) points NW into curved tunnel_exit
    startAlong: 178.0,
    endAlong: 196.0,
  },
};

export const TUNNEL_EXIT: TunnelBranchSpec = {
  id: 'tunnel_exit',
  x0: -614,
  z0: -120,
  x1: -848,
  z1: -432,
  y0: 5.82,
  y1: 8.6,
  waypoints: [
    { x: -614, y: 5.82, z: -120 },
    { x: -670, y: 6.25, z: -190 },
    { x: -732, y: 7.0, z: -280 },
    { x: -796, y: 7.9, z: -372 },
    { x: -848, y: 8.6, z: -432 },
  ],
  halfW: 5.8,
  clearH: 8.4,
  openStart: false,
  openEnd: true,
};

export const TUNNEL_BRANCHES: TunnelBranchSpec[] = [TUNNEL_MAIN, TUNNEL_EXIT];

// Compatibility summary for minimap labels
export const NORTH_TUNNEL: TunnelSpec = {
  id: TUNNEL_MAIN.id,
  minX: Math.min(TUNNEL_MAIN.x0, TUNNEL_MAIN.x1),
  maxX: Math.max(TUNNEL_MAIN.x0, TUNNEL_MAIN.x1),
  z: (TUNNEL_MAIN.z0 + TUNNEL_MAIN.z1) * 0.5,
  halfW: TUNNEL_MAIN.halfW,
  floorY: (TUNNEL_MAIN.y0 + TUNNEL_MAIN.y1) * 0.5,
  roofY: (TUNNEL_MAIN.y0 + TUNNEL_MAIN.y1) * 0.5 + TUNNEL_MAIN.clearH,
};

export interface TunnelFrame {
  length: number;
  fx: number;
  fz: number;
  rx: number;
  rz: number;
  fy: number;
  yaw: number;
}

export interface TunnelCurveSample {
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
  rx: number;
  rz: number;
  s: number;
  yaw: number;
}

export interface TunnelCurveData {
  length: number;
  samples: TunnelCurveSample[];
  startTanX: number;
  startTanZ: number;
  endTanX: number;
  endTanZ: number;
}

const tunnelCurveCache = new Map<string, TunnelCurveData>();

/** Cached smooth centerline curve for any tunnel branch (supports curved splines or straight fallbacks) */
export function getTunnelCurve(t: TunnelBranchSpec): TunnelCurveData {
  const cached = tunnelCurveCache.get(t.id);
  if (cached) return cached;

  const pts =
    t.waypoints && t.waypoints.length >= 2
      ? t.waypoints.map((p) => new THREE.Vector3(p.x, p.y, p.z))
      : [new THREE.Vector3(t.x0, t.y0, t.z0), new THREE.Vector3(t.x1, t.y1, t.z1)];
  const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.5);
  const length = curve.getLength();
  const segCount = Math.max(12, Math.round(length / 4.0));
  const samples: TunnelCurveSample[] = [];
  for (let i = 0; i <= segCount; i++) {
    const f = i / segCount;
    const p = curve.getPointAt(f);
    const tan = curve.getTangentAt(f);
    const hLen = Math.hypot(tan.x, tan.z) || 1;
    const tx = tan.x / hLen;
    const tz = tan.z / hLen;
    const ty = tan.y / hLen;
    const rx = -tz;
    const rz = tx;
    samples.push({
      x: p.x,
      y: p.y,
      z: p.z,
      tx,
      ty,
      tz,
      rx,
      rz,
      s: f * length,
      yaw: Math.atan2(tx, tz),
    });
  }
  const first = samples[0];
  const last = samples[samples.length - 1];
  const data: TunnelCurveData = {
    length,
    samples,
    startTanX: first.tx,
    startTanZ: first.tz,
    endTanX: last.tx,
    endTanZ: last.tz,
  };
  tunnelCurveCache.set(t.id, data);
  return data;
}

export function getTunnelFrame(t: TunnelBranchSpec): TunnelFrame {
  const dx = t.x1 - t.x0;
  const dz = t.z1 - t.z0;
  const chordLen = Math.hypot(dx, dz) || 1;
  const fx = dx / chordLen;
  const fz = dz / chordLen;
  const rx = -fz;
  const rz = fx;
  const fy = (t.y1 - t.y0) / chordLen;
  const yaw = Math.atan2(fx, fz);
  return { length: getTunnelCurve(t).length, fx, fz, rx, rz, fy, yaw };
}

/** Projects world (x,z) onto the exact curved tunnel centerline: along [0..length], signed side (-left/+right), floorY & local frame */
export function projectOntoTunnel(
  t: TunnelBranchSpec,
  x: number,
  z: number
): {
  along: number;
  side: number;
  floorY: number;
  roofY: number;
  tx: number;
  ty: number;
  tz: number;
  rx: number;
  rz: number;
  frame: TunnelFrame;
} {
  const curve = getTunnelCurve(t);
  const samples = curve.samples;
  let bestDistSq = Infinity;
  let along = 0;
  let side = 0;
  let floorY = t.y0;
  let tx = samples[0].tx;
  let ty = samples[0].ty;
  let tz = samples[0].tz;
  let rx = samples[0].rx;
  let rz = samples[0].rz;

  for (let i = 0; i < samples.length - 1; i++) {
    const a = samples[i];
    const b = samples[i + 1];
    const segDx = b.x - a.x;
    const segDz = b.z - a.z;
    const segL2 = segDx * segDx + segDz * segDz || 1e-6;
    let frac = ((x - a.x) * segDx + (z - a.z) * segDz) / segL2;
    if (i === 0 && frac < 0) {
      // Allow smooth linear extension right before start portal
      frac = Math.max(-16, frac);
    } else if (i === samples.length - 2 && frac > 1) {
      // Allow smooth linear extension right past end portal
      frac = Math.min(17, frac);
    } else {
      frac = clamp(frac, 0, 1);
    }
    const px = a.x + segDx * frac;
    const pz = a.z + segDz * frac;
    const ddx = x - px;
    const ddz = z - pz;
    const d2 = ddx * ddx + ddz * ddz;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      const cf = clamp(frac, 0, 1);
      tx = a.tx + (b.tx - a.tx) * cf;
      tz = a.tz + (b.tz - a.tz) * cf;
      const hl = Math.hypot(tx, tz) || 1;
      tx /= hl;
      tz /= hl;
      ty = a.ty + (b.ty - a.ty) * cf;
      rx = -tz;
      rz = tx;
      along = a.s + (b.s - a.s) * frac;
      side = ddx * rx + ddz * rz;
      floorY = a.y + (b.y - a.y) * cf;
    }
  }

  return {
    along,
    side,
    floorY,
    roofY: floorY + t.clearH,
    tx,
    ty,
    tz,
    rx,
    rz,
    frame: {
      length: curve.length,
      fx: tx,
      fz: tz,
      rx,
      rz,
      fy: ty,
      yaw: Math.atan2(tx, tz),
    },
  };
}

/** Returns true if (x,z) lies over any underground curved tunnel bore (excluding portal ends where terrain opens) */
export function isOverAnyTunnelBore(x: number, z: number, sidePad = 24, endInset = 4): boolean {
  for (const t of TUNNEL_BRANCHES) {
    const p = projectOntoTunnel(t, x, z);
    const sMin = t.openStart ? endInset : -8;
    const sMax = t.openEnd ? p.frame.length - endInset : p.frame.length + 8;
    if (p.along >= sMin && p.along <= sMax && Math.abs(p.side) <= t.halfW + sidePad) {
      return true;
    }
  }
  return false;
}

/** Returns true if (x,z) is near any open tunnel portal mouth or approach ramp */
export function isNearAnyOpenPortal(x: number, z: number, outsideDist = 52, sidePad = 16): boolean {
  for (const t of TUNNEL_BRANCHES) {
    const c = getTunnelCurve(t);
    const checkEnd = (px: number, pz: number, outFx: number, outFz: number) => {
      const dx = x - px;
      const dz = z - pz;
      const outProj = dx * outFx + dz * outFz;
      const sideProj = Math.abs(-dx * outFz + dz * outFx);
      return outProj > -10 && outProj < outsideDist && sideProj < t.halfW + sidePad;
    };
    if (t.openStart && checkEnd(t.x0, t.z0, -c.startTanX, -c.startTanZ)) return true;
    if (t.openEnd && checkEnd(t.x1, t.z1, c.endTanX, c.endTanZ)) return true;
  }
  return false;
}

export const VILLAGE_Y = 6.0;
export const VILLAGE_CENTER_X = 712;
export const VILLAGE_ROAD_W = 10.0;
export const LIGHTHOUSE_STREET_Z = 0;
export const LIGHTHOUSE_Y = VILLAGE_Y;
export const LIGHTHOUSE_POS = { x: 862, z: 0 };
export const LIGHTHOUSE_PARKING = { x: 824, z: 0 };
export const ROUNDABOUT_CENTER = { x: -20, z: 18 };
export const ROUNDABOUT_INNER_R = 11.2;
export const ROUNDABOUT_OUTER_R = 24.0;
export const CITY_Y = 4.6;

// Service stations built cleanly on dedicated flat downtown city blocks
export const SERVICE_STATIONS: ServiceStationSpec[] = [
  { id: 'garage_city', kind: 'garage', label: 'Werkstatt', x: -56, y: CITY_Y + 0.14, z: 126, radius: 15.5 },
  { id: 'gas_city_sw', kind: 'gas', label: 'Tankstelle Süd', x: -127, y: CITY_Y + 0.14, z: 126, radius: 14.5 },
  { id: 'gas_city_ne', kind: 'gas', label: 'Tankstelle Nord', x: 104, y: CITY_Y + 0.14, z: -123, radius: 14.5 },
];

/** Exact right-hand offset helper for any road/driving direction (Three.js right-handed XZ: cross(fwd, up) = (-fz, fx)) */
export function getRightVector2D(fwdX: number, fwdZ: number): { rx: number; rz: number } {
  const len = Math.hypot(fwdX, fwdZ) || 1;
  return { rx: -fwdZ / len, rz: fwdX / len };
}

/** Places a point on a given side (+1 right, -1 left) of a forward driving direction */
export function getRoadSidePoint(
  x: number,
  z: number,
  fwdX: number,
  fwdZ: number,
  side: 1 | -1,
  sideOffset: number,
  alongOffset = 0
): { x: number; z: number; faceX: number; faceZ: number } {
  const len = Math.hypot(fwdX, fwdZ) || 1;
  const fx = fwdX / len;
  const fz = fwdZ / len;
  const rx = -fz;
  const rz = fx;
  return {
    x: x + fx * alongOffset + rx * side * sideOffset,
    z: z + fz * alongOffset + rz * side * sideOffset,
    faceX: -fx,
    faceZ: -fz,
  };
}

// Generous expanded Harbor Container Terminal & Marina Quay
export const HARBOR_PIER_CENTER = { x: 34, z: 232 };
export const HARBOR_DECK_W = 118;
export const HARBOR_DECK_D = 114;
export const HARBOR_DECK_Y = 4.0;

// Secondary West Harbor between North Tunnel and Quarry on the western coastal bay
export const WEST_HARBOR_CENTER = {
  x: -1336,
  z: -412,
  w: 68,
  d: 62,
  y: HARBOR_DECK_Y,
  label: 'Westhafen',
};

// Northeast Forest Regional Airport (Flughafen) & flyable light aircraft start
export const AIRPORT_CENTER = { x: 355, z: -745, y: 8.0, label: 'Flughafen' };
export const AIRPORT_RUNWAY = {
  x: 386,
  zMin: -905,
  zMax: -585,
  width: 24,
  y: AIRPORT_CENTER.y,
};
export const AIRPORT_APRON = {
  minX: 288,
  maxX: 374,
  minZ: -815,
  maxZ: -665,
  y: AIRPORT_CENTER.y,
};
export const AIRPORT_PLANE_SPAWN = {
  x: AIRPORT_RUNWAY.x,
  y: AIRPORT_CENTER.y + 0.06,
  z: -622,
  heading: 0, // Facing North (-Z) straight down the runway
};

export const CITY_NS_ROADS = [
  { id: 'west_avenue', x: -162, width: 11.5 },
  { id: 'west_inner_st', x: -92, width: 11.0 },
  { id: 'harbor', x: -20, width: 12.5 },
  { id: 'east_inner_st', x: 64, width: 11.0 },
  { id: 'east_avenue', x: 144, width: 11.5 },
] as const;

export const CITY_EW_ROADS = [
  { id: 'north_boulevard', z: -164, width: 15.5 },
  { id: 'north_cross_st', z: -84, width: 11.0 },
  { id: 'plaza', z: 18, width: 11.5 },
  { id: 'south_cross_st', z: 92, width: 11.0 },
  { id: 'south_boulevard', z: 162, width: 15.5 },
] as const;

export interface CityBlockRect {
  col: number;
  row: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  roundaboutCorner?: 'nw' | 'ne' | 'sw' | 'se';
}

export const CITY_BLOCKS: CityBlockRect[] = (() => {
  const xPairs: [number, number][] = [
    [-162 + 5.75, -92 - 5.5],
    [-92 + 5.5, -20 - 6.25],
    [-20 + 6.25, 64 - 5.5],
    [64 + 5.5, 144 - 5.75],
  ];
  const zPairs: [number, number][] = [
    [-164 + 7.75, -84 - 5.5],
    [-84 + 5.5, 18 - 5.75],
    [18 + 5.75, 92 - 5.5],
    [92 + 5.5, 162 - 7.75],
  ];
  const blocks: CityBlockRect[] = [];
  for (let row = 0; row < zPairs.length; row++) {
    for (let col = 0; col < xPairs.length; col++) {
      let roundaboutCorner: CityBlockRect['roundaboutCorner'];
      if (col === 1 && row === 1) roundaboutCorner = 'se';
      else if (col === 2 && row === 1) roundaboutCorner = 'sw';
      else if (col === 1 && row === 2) roundaboutCorner = 'ne';
      else if (col === 2 && row === 2) roundaboutCorner = 'nw';
      blocks.push({
        col,
        row,
        minX: xPairs[col][0],
        maxX: xPairs[col][1],
        minZ: zPairs[row][0],
        maxZ: zPairs[row][1],
        roundaboutCorner,
      });
    }
  }
  return blocks;
})();

export interface RoadSample {
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
  rx: number;
  rz: number;
  s: number;
  width: number;
  kind: RoadKind;
  isBridge: boolean;
  guardrailLeft: boolean;
  guardrailRight: boolean;
}

export interface RoadDefinition {
  id: string;
  kind: RoadKind;
  width: number;
  closed: boolean;
  samples: RoadSample[];
  totalLength: number;
}

export interface CrosswalkSpec {
  x: number;
  y: number;
  z: number;
  dx: number;
  dz: number;
  roadWidth: number;
}

export interface StopLineSpec {
  x: number;
  y: number;
  z: number;
  /** Direction pointing AWAY from junction along the side road */
  outX: number;
  outZ: number;
  roadWidth: number;
  /** Optional explicit sign kind placed beside this stop line */
  signKind?: 'stop' | 'yield';
  /** Distance from road centerline to place the roadside sign (clears shoulder/flare) */
  signSideOffset?: number;
}

export interface JunctionSpec {
  id: string;
  kind: 'cross' | 'tee';
  x: number;
  y: number;
  z: number;
  mainTx: number;
  mainTz: number;
  mainWidth: number;
  sideTx: number;
  sideTz: number;
  sideWidth: number;
  flare: number;
  isCityGrid?: boolean;
}

export interface DriveSurface {
  y: number;
  nx: number;
  ny: number;
  nz: number;
  onRoad: boolean;
  roadKind: RoadKind | null;
  isBridge: boolean;
  inTunnel?: boolean;
  tunnelRoofY?: number;
  distFromCenter: number;
  roadHalfW: number;
  roadSample: RoadSample | null;
}

export interface IslandModel {
  roads: RoadDefinition[];
  junctions: JunctionSpec[];
  crosswalks: CrosswalkSpec[];
  stopLines: StopLineSpec[];
  mainHighway: RoadDefinition;
  roundaboutRoad: RoadDefinition;
  southBridgeSamples: RoadSample[];
  northViaductSamples: RoadSample[];
  tunnel: TunnelSpec;
  serviceStations: ServiceStationSpec[];
  coastlines: Point2D[][];
  cityZones: Point2D[][];
  spawnPoint: { x: number; y: number; z: number; heading: number };
  terrainHeightAt: (x: number, z: number) => number;
  rawLandHeightAt: (x: number, z: number) => number;
  getDriveSurface: (x: number, z: number, prevY?: number) => DriveSurface;
  getTerrainNormal: (x: number, z: number) => THREE.Vector3;
  isInsidePlayableLand: (x: number, z: number) => boolean;
  bindTerrainGrid: (w: number, d: number, segX: number, segZ: number, heights: Float32Array) => void;
  hasTerrainGrid: () => boolean;
  findNearestRoadPoint: (x: number, z: number) => { x: number; y: number; z: number; heading: number };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function hash2(ix: number, iz: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function noise2(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm(x: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    sum += noise2(x * freq, z * freq) * amp;
    freq *= 2.02;
    amp *= 0.48;
  }
  return sum;
}

function lobe(
  x: number,
  z: number,
  cx: number,
  cz: number,
  rx: number,
  rz: number,
  angle = 0
): number {
  const dx = x - cx;
  const dz = z - cz;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const lx = (dx * c - dz * s) / rx;
  const lz = (dx * s + dz * c) / rz;
  const d = Math.sqrt(lx * lx + lz * lz);
  return 1 - smoothstep(0.45, 1.0, d);
}

/** Single-source-of-truth flat rectangular plateaus with smooth coastal falloff */
interface PlateauRect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  feather: number;
  y: number;
}

const FLAT_PLATEAUS: PlateauRect[] = [
  // Downtown city grid
  { minX: -168, maxX: 152, minZ: -170, maxZ: 168, feather: 46, y: CITY_Y - 0.16 },
  // East Village + Lighthouse Street + Parking + Lighthouse Terrace (one unified flat coastal headland!)
  { minX: 676, maxX: 890, minZ: -134, maxZ: 132, feather: 42, y: VILLAGE_Y - 0.16 },
  // Northeast Forest Airport runway, apron & terminal compound
  { minX: 268, maxX: 432, minZ: -938, maxZ: -556, feather: 54, y: AIRPORT_CENTER.y - 0.16 },
];

function plateauInfluence(x: number, z: number, p: PlateauRect): number {
  const dx = x < p.minX ? p.minX - x : x > p.maxX ? x - p.maxX : 0;
  const dz = z < p.minZ ? p.minZ - z : z > p.maxZ ? z - p.maxZ : 0;
  const dist = Math.hypot(dx, dz);
  return 1 - smoothstep(0, p.feather, dist);
}

function computeRawLandHeight(x: number, z: number): number {
  const wx = x + Math.sin(z * 0.0052 + 0.5) * 42 + Math.cos(z * 0.012 - 0.3) * 18;
  const wz = z + Math.cos(x * 0.0048 - 0.4) * 34 + Math.sin(x * 0.011 + 0.9) * 14;

  // Merged massive landmass supporting the single colossal alpine mountain (fills old gap between both hills!)
  const westHead = lobe(wx, wz, -650, -135, 420, 355, -0.22);
  const westSouth = lobe(wx, wz, -505, 130, 360, 235, 0.18);
  const westTip = lobe(wx, wz, -870, -45, 210, 215, 0.25);
  const midBasin = lobe(wx, wz, -38, 16, 365, 295, 0.06);
  const cityNorth = lobe(wx, wz, 28, -148, 285, 168, -0.08);
  const harborShoulder = lobe(wx, wz, 118, 118, 235, 175, -0.08);

  // EXPANDED: Vast West Quarry Highlands + North Forest Plateau + SW headland
  const quarryMassif = lobe(wx, wz, -1450, 120, 620, 520, 0.12);
  const farWestCoast = lobe(wx, wz, -1820, -180, 420, 440, -0.18);
  const nwMergedBridge = lobe(wx, wz, -820, -340, 420, 340, -0.18);
  const northForestWest = lobe(wx, wz, -420, -680, 620, 420, -0.05);
  const northForestEast = lobe(wx, wz, 215, -690, 540, 420, 0.05);
  const airportHeadland = lobe(wx, wz, 365, -750, 260, 310, 0.02);
  const northCoastCap = lobe(wx, wz, -110, -930, 720, 320, 0.04);
  const swForestSpur = lobe(wx, wz, -1380, 470, 360, 260, -0.10);

  // Fill the small hollow between city north highway & alpine base so no isolated puddle forms
  const inletHollowFill = lobe(wx, wz, -295, -110, 115, 92, 0.08);
  // Natural green land bridge beneath the shifted inland airport road across the bay neck
  const airportCauseway = lobe(x, z, 198, -360, 74, 138, 0.24) * 0.62;

  const mainMask = Math.max(
    westHead,
    westSouth,
    westTip,
    midBasin,
    cityNorth,
    harborShoulder,
    quarryMassif,
    farWestCoast,
    nwMergedBridge,
    northForestWest,
    northForestEast,
    airportHeadland,
    northCoastCap,
    swForestSpur,
    inletHollowFill,
    airportCauseway
  );

  // East Peninsula (Village & Lighthouse stay dramatically on the eastern bay cape!)
  const eastCore = lobe(wx, wz, 750, 0, 275, 260, 0.12);
  const eastNorth = lobe(wx, wz, 642, -148, 188, 152, -0.15);
  const eastSouth = lobe(wx, wz, 645, 132, 188, 148, 0.15);
  const eastTip = lobe(wx, wz, 894, -4, 158, 168, 0);
  const eastMask = Math.max(eastCore, eastNorth, eastSouth, eastTip);

  // Scenic outer rocky islet further east across open sea (visual horizon landmark)
  const outerIslet = lobe(wx, wz, 1680, -280, 320, 240, 0.25) * 0.94;
  const northIslet = lobe(wx, wz, 1480, -820, 220, 170, -0.3) * 0.9;

  // Keep the iconic bay channel separating downtown & east village cleanly open to the sea!
  const bayCenter = 418 + Math.sin(z * 0.01 + 0.5) * 24;
  const bayWidth = 126 + Math.cos(z * 0.0085) * 16;
  const bayFadeNorth = 1 - smoothstep(-390, -250, -z);
  const bayCut = (1 - smoothstep(bayWidth * 0.44, bayWidth, Math.abs(x - bayCenter))) * bayFadeNorth;

  const coveSouth = lobe(x, z, -295, 315, 110, 82, -0.18) * 0.58;
  const eastCove = lobe(x, z, 730, -280, 102, 72, 0.18) * 0.5;
  // Keep the iconic SW sandy beach, boardwalk & pier cleanly open to the sea!
  const beachOpen =
    smoothstep(-710, -630, x) *
    (1 - smoothstep(-355, -280, x)) *
    smoothstep(184, 224, z) *
    (1 - smoothstep(380, 560, z));

  const landMask = clamp(
    Math.max(mainMask, eastMask, outerIslet, northIslet) -
      bayCut * 1.2 -
      coveSouth -
      eastCove -
      beachOpen * 1.1,
    0,
    1
  );

  const nCoast = (fbm(x * 0.0038 + 11.4, z * 0.0038 + 6.7, 4) - 0.5) * 0.18;
  const shaped = landMask + nCoast * smoothstep(0.06, 0.45, landMask);

  if (shaped < 0.08) {
    return -10.5 + shaped * 48;
  }

  let h = -8.0 + smoothstep(0.08, 0.42, shaped) * 12.6;

  // Richer rolling hills across expanded outer forest & islets
  const hillNoise = fbm(x * 0.0036 + 3.1, z * 0.0036 + 9.4, 4);
  const outerBoost = smoothstep(320, 900, Math.hypot(x + 250, z + 260)) * 6.5;
  h += (hillNoise - 0.36) * (4.8 + outerBoost) * smoothstep(0.28, 0.72, shaped);

  // Forest rolling ridges across the full North & North-East Woods
  const forestZone = lobe(x, z, -180, -710, 860, 430, 0);
  if (forestZone > 0) {
    const fRidges = 2.2 + (fbm(x * 0.0042 - 4.2, z * 0.0042 + 2.8, 3) - 0.36) * 14.0;
    h += fRidges * forestZone;
  }

  // MERGED COLOSSAL ALPINE MOUNTAIN MASSIF (~4x taller than old 44m hill -> ~176m main crest!)
  const landBlend = smoothstep(0.18, 0.54, shaped);

  // Primary towering craggy alpine peak over the heart of the Y-tunnel massif
  const aDx = x - ALPINE_PEAK.x;
  const aDz = z - ALPINE_PEAK.z;
  const aDist = Math.hypot(aDx / 1.18, aDz / 1.08);
  const alpineBase = Math.exp(-(aDist * aDist) / (235 * 235)) * 126.0;
  const alpineSpire = Math.exp(-(aDist * aDist) / (98 * 98)) * 42.0;
  const alpineRidgeNoise = (fbm(x * 0.011 + 2.3, z * 0.011 - 5.1, 4) - 0.42) * 28.0 * Math.exp(-(aDist * aDist) / (210 * 210));

  // North-west alpine shoulder (over tunnel_exit bore, connecting the old second hill into one massif)
  const nwDx = x - -760;
  const nwDz = z - -255;
  const nwDist = Math.hypot(nwDx / 1.06, nwDz / 1.14);
  const nwPeak = Math.exp(-(nwDist * nwDist) / (145 * 145)) * 112.0;

  // South-west alpine shoulder (over tunnel_main toward Portal B)
  const swDx = x - -735;
  const swDz = z - -10;
  const swDist = Math.hypot(swDx / 1.12, swDz / 0.96);
  const swShoulder = Math.exp(-(swDist * swDist) / (135 * 135)) * 96.0;

  // Broad forested north shoulder that the new green Feldweg curves around/over (~30-45m high)
  const nShoulderDist = Math.hypot((x - -765) / 1.45, (z - -565) / 1.0);
  const nShoulder = Math.exp(-(nShoulderDist * nShoulderDist) / (170 * 170)) * 32.0;

  // Scenic East Lookout shoulder (MOUNTAIN_PEAK terrace at ~118m overlooking Downtown)
  const peakDx = x - MOUNTAIN_PEAK.x;
  const peakDz = z - MOUNTAIN_PEAK.z;
  const peakDist = Math.hypot(peakDx / (peakDx > 0 ? 0.95 : 1.35), peakDz / 1.05);
  const lookoutBump = Math.exp(-(peakDist * peakDist) / (165 * 165)) * 88.0;

  // Soft supportive southern ridge shoulder so the exterior mountain_pass hugs the flank smoothly
  const southPassDist = Math.hypot((x - -625) / 1.55, (z - 98) / 0.85);
  const southPassShoulder = Math.exp(-(southPassDist * southPassDist) / (155 * 155)) * 42.0;

  // Combine massif ridges smoothly (max avoids double-stacking too wildly while keeping one huge alpine body)
  const combinedMassif =
    Math.max(alpineBase + alpineSpire, nwPeak, swShoulder, lookoutBump) +
    alpineBase * 0.16 +
    nShoulder +
    southPassShoulder +
    alpineRidgeNoise;

  h += combinedMassif * landBlend;

  // Smoothly integrated lookout terrace right at MOUNTAIN_PEAK (avoids steep cylinder cliff edge!)
  const summitFlat = 1 - smoothstep(26, 98, peakDist);
  h = h * (1 - summitFlat * 0.88) + MOUNTAIN_PEAK.y * (summitFlat * 0.88);

  // NEW: Stepped Quarry Massif & Excavated Terraced Bowl (Steinbruch)
  const qdx = x - QUARRY_CENTER.x;
  const qdz = z - QUARRY_CENTER.z;
  const qDist = Math.hypot(qdx * 0.92, qdz * 1.08);
  if (qDist < 540) {
    // High surrounding limestone ridge behind the pit
    const massif = Math.exp(-(qDist * qDist) / (340 * 340)) * 46.0;
    h += massif * smoothstep(0.18, 0.52, shaped);
    // Excavate open stepped terraces facing east-southeast toward the haul road
    const dirAngle = Math.atan2(qdz, qdx);
    const mouthOpen = Math.max(0, Math.cos(dirAngle - 0.15));
    const effR = qDist + (1 - mouthOpen) * 18;
    if (effR < QUARRY_CENTER.radius + 95) {
      const tNorm = clamp((effR - 58) / (QUARRY_CENTER.radius + 37), 0, 1);
      // 4 crisp quarry excavation benches (terraces)
      const stepped = Math.floor(tNorm * 4) / 4 + smoothstep(0.76, 1.0, (tNorm * 4) % 1) * 0.25;
      const quarryTarget = QUARRY_CENTER.pitY + stepped * (QUARRY_CENTER.rimY - QUARRY_CENTER.pitY);
      const blend = (1 - smoothstep(QUARRY_CENTER.radius + 40, QUARRY_CENTER.radius + 95, effR)) *
        (effR < 155 ? 0.94 : 0.85 * (1 - mouthOpen * 0.25));
      h = h * (1 - blend) + quarryTarget * blend;
    }
    // Flatten lower haul entrance & northern exit ramp cleanly toward the pit floor
    if (qdx > 35 && qdx < 360 && Math.abs(qdz - 10) < 52) {
      const fw =
        (1 - smoothstep(22, 52, Math.abs(qdz - 10))) *
        smoothstep(35, 115, qdx) *
        (1 - smoothstep(260, 360, qdx));
      h = h * (1 - fw * 0.85) + (QUARRY_CENTER.pitY + 0.4) * fw * 0.85;
    }
    if (qdz < -30 && qdz > -280 && Math.abs(qdx - 8) < 58) {
      const nw =
        (1 - smoothstep(24, 58, Math.abs(qdx - 8))) *
        smoothstep(-30, -90, qdz) *
        (1 - smoothstep(-210, -280, qdz));
      h = h * (1 - nw * 0.72) + 9.2 * nw * 0.72;
    }
  }

  // Outer East Islet scenic rocky hill
  const eIsletDist = Math.hypot((x - 1680) / 1.25, z + 280);
  h += Math.exp(-(eIsletDist * eIsletDist) / (190 * 190)) * 28.0 * smoothstep(0.25, 0.6, outerIslet);

  // Subtle flat plateaus for Downtown City and East Village
  for (const p of FLAT_PLATEAUS) {
    const w = plateauInfluence(x, z, p);
    if (w > 0) {
      h = h * (1 - w * 0.98) + p.y * (w * 0.98);
    }
  }

  // Carve compact, natural approach valleys directly up to all 3 curved open tunnel portals
  const carveOrientedPortal = (
    px: number,
    pz: number,
    outFx: number,
    outFz: number,
    halfW: number,
    floorY: number
  ) => {
    const ddx = x - px;
    const ddz = z - pz;
    const outProj = ddx * outFx + ddz * outFz;
    const sideProj = Math.abs(-ddx * outFz + ddz * outFx);
    const roadFlare = smoothstep(2.0, 16.0, outProj);
    const innerSide = halfW + 2.6 + roadFlare * 4.4;
    const maxSide = halfW + 17.5 + roadFlare * 9.5;
    if (outProj > -16.0 && outProj < 118 && sideProj < maxSide) {
      const aw =
        (1 - smoothstep(innerSide, maxSide, sideProj)) *
        (1 - smoothstep(42, 118, Math.max(0, outProj)));
      // Smoothly slope mountain face over [-16 .. +2.8] down to flat roadbed while wrapping sides tightly against piers
      const inner = smoothstep(-16.0, 2.8, outProj);
      h = h * (1 - aw * inner * 0.97) + (floorY - 0.22) * (aw * inner * 0.97);
    }
  };
  for (const t of TUNNEL_BRANCHES) {
    const c = getTunnelCurve(t);
    if (t.openStart) carveOrientedPortal(t.x0, t.z0, -c.startTanX, -c.startTanZ, t.halfW, t.y0);
    if (t.openEnd) carveOrientedPortal(t.x1, t.z1, c.endTanX, c.endTanZ, t.halfW, t.y1);
  }

  if (bayCut > 0.45 || beachOpen > 0.48) {
    h = Math.min(h, -4.0 - Math.max(bayCut, beachOpen) * 5.0);
  }

  const neWoodFloor =
    smoothstep(290, 440, -z) *
    smoothstep(-1050, -720, x) *
    (1 - smoothstep(420, 560, x)) *
    smoothstep(0.32, 0.56, shaped);
  if (neWoodFloor > 0 && bayCut < 0.2) {
    h = Math.max(h, 6.2 + neWoodFloor * 1.4);
  }

  if (bayCut < 0.25 && beachOpen < 0.2 && shaped > 0.42 && qDist > 120) {
    h = Math.max(h, 3.6);
  }

  return h;
}

interface RawWaypoint {
  x: number;
  z: number;
  y?: number;
}

function sampleStraightRoad(
  id: string,
  kind: RoadKind,
  width: number,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  y: number,
  stepMeters = 4.5
): RoadDefinition {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const totalLength = Math.hypot(dx, dz);
  const tx = dx / totalLength;
  const tz = dz / totalLength;
  const rx = -tz;
  const rz = tx;
  const count = Math.max(2, Math.round(totalLength / stepMeters) + 1);
  const samples: RoadSample[] = [];
  for (let i = 0; i < count; i++) {
    const f = i / (count - 1);
    samples.push({
      x: x0 + dx * f,
      y,
      z: z0 + dz * f,
      tx,
      ty: 0,
      tz,
      rx,
      rz,
      s: f * totalLength,
      width,
      kind,
      isBridge: false,
      guardrailLeft: false,
      guardrailRight: false,
    });
  }
  return { id, kind, width, closed: false, samples, totalLength };
}

function sampleRoadSpline(
  id: string,
  kind: RoadKind,
  width: number,
  closed: boolean,
  waypoints: RawWaypoint[],
  stepMeters: number,
  bridgeCheck?: (x: number, z: number) => 'bridge' | 'viaduct' | 'tunnel' | null
): RoadDefinition {
  const vectors = waypoints.map((wp) => {
    const y = wp.y !== undefined ? wp.y : Math.max(CITY_Y, computeRawLandHeight(wp.x, wp.z) + 0.15);
    return new THREE.Vector3(wp.x, y, wp.z);
  });

  const curve = new THREE.CatmullRomCurve3(vectors, closed, 'catmullrom', 0.42);
  const totalLength = curve.getLength();
  const count = Math.max(16, Math.round(totalLength / stepMeters));
  const samples: RoadSample[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const tmpRight = new THREE.Vector3();

  for (let i = 0; i < count; i++) {
    const t = closed ? i / count : i / (count - 1);
    const p = curve.getPointAt(t);
    const tan = curve.getTangentAt(t).normalize();
    tmpRight.crossVectors(tan, up).normalize();
    const bKind = bridgeCheck ? bridgeCheck(p.x, p.z) : null;
    const isBridge = bKind === 'bridge' || bKind === 'viaduct';
    const effKind: RoadKind = bKind ?? kind;
    const y = isBridge || bKind === 'tunnel' ? p.y : Math.max(3.6, p.y);
    const needsCliffRail = !isBridge && bKind !== 'tunnel' && kind === 'mountain' && y > 16.0;

    samples.push({
      x: p.x,
      y,
      z: p.z,
      tx: tan.x,
      ty: tan.y,
      tz: tan.z,
      rx: tmpRight.x,
      rz: tmpRight.z,
      s: t * totalLength,
      width,
      kind: effKind,
      isBridge,
      guardrailLeft: isBridge || needsCliffRail,
      guardrailRight: isBridge || needsCliffRail,
    });
  }

  return { id, kind, width, closed, samples, totalLength };
}

interface SpatialBucket {
  roadIdx: number;
  sampleIdx: number;
}

class RoadSpatialIndex {
  private cellSize = 40;
  private buckets = new Map<number, SpatialBucket[]>();

  private packKey(cx: number, cz: number): number {
    return (cx + 2048) * 4096 + (cz + 2048);
  }

  constructor(roads: RoadDefinition[]) {
    for (let r = 0; r < roads.length; r++) {
      const road = roads[r];
      const pad = road.kind === 'mountain' || road.kind === 'gravel' ? 48 : 34;
      for (let i = 0; i < road.samples.length; i++) {
        const s = road.samples[i];
        const minCx = Math.floor((s.x - road.width - pad) / this.cellSize);
        const maxCx = Math.floor((s.x + road.width + pad) / this.cellSize);
        const minCz = Math.floor((s.z - road.width - pad) / this.cellSize);
        const maxCz = Math.floor((s.z + road.width + pad) / this.cellSize);
        for (let cx = minCx; cx <= maxCx; cx++) {
          for (let cz = minCz; cz <= maxCz; cz++) {
            const key = this.packKey(cx, cz);
            let arr = this.buckets.get(key);
            if (!arr) {
              arr = [];
              this.buckets.set(key, arr);
            }
            arr.push({ roadIdx: r, sampleIdx: i });
          }
        }
      }
    }
  }

  queryCandidates(x: number, z: number): SpatialBucket[] | undefined {
    const cx = Math.floor(x / this.cellSize);
    const cz = Math.floor(z / this.cellSize);
    return this.buckets.get(this.packKey(cx, cz));
  }
}

function extractCoastlines(rawHeight: (x: number, z: number) => number): Point2D[][] {
  const minX = -2450;
  const maxX = 2120;
  const minZ = -1360;
  const maxZ = 820;
  const step = 28;
  const cols = Math.ceil((maxX - minX) / step);
  const rows = Math.ceil((maxZ - minZ) / step);
  const iso = 0.1;

  const field = new Float32Array((cols + 1) * (rows + 1));
  for (let r = 0; r <= rows; r++) {
    const z = minZ + r * step;
    for (let c = 0; c <= cols; c++) {
      const x = minX + c * step;
      field[r * (cols + 1) + c] = rawHeight(x, z);
    }
  }

  interface Seg {
    ax: number;
    az: number;
    bx: number;
    bz: number;
    aKey: string;
    bKey: string;
  }

  const segs: Seg[] = [];
  const adj = new Map<string, number[]>();

  const interpEdge = (
    x0: number,
    z0: number,
    v0: number,
    x1: number,
    z1: number,
    v1: number
  ): { x: number; z: number; key: string } => {
    const denom = v1 - v0;
    const t = Math.abs(denom) < 1e-5 ? 0.5 : clamp((iso - v0) / denom, 0.02, 0.98);
    const x = x0 + (x1 - x0) * t;
    const z = z0 + (z1 - z0) * t;
    return { x, z, key: `${Math.round(x * 4)},${Math.round(z * 4)}` };
  };

  const addSeg = (p: { x: number; z: number; key: string }, q: { x: number; z: number; key: string }) => {
    if (p.key === q.key) return;
    const idx = segs.length;
    segs.push({ ax: p.x, az: p.z, bx: q.x, bz: q.z, aKey: p.key, bKey: q.key });
    let la = adj.get(p.key);
    if (!la) {
      la = [];
      adj.set(p.key, la);
    }
    la.push(idx);
    let lb = adj.get(q.key);
    if (!lb) {
      lb = [];
      adj.set(q.key, lb);
    }
    lb.push(idx);
  };

  // Marching squares over grid cells: top-left(tl), top-right(tr), bottom-right(br), bottom-left(bl)
  for (let r = 0; r < rows; r++) {
    const z0 = minZ + r * step;
    const z1 = z0 + step;
    for (let c = 0; c < cols; c++) {
      const x0 = minX + c * step;
      const x1 = x0 + step;
      const tl = field[r * (cols + 1) + c];
      const tr = field[r * (cols + 1) + (c + 1)];
      const br = field[(r + 1) * (cols + 1) + (c + 1)];
      const bl = field[(r + 1) * (cols + 1) + c];

      const mask =
        (tl > iso ? 8 : 0) |
        (tr > iso ? 4 : 0) |
        (br > iso ? 2 : 0) |
        (bl > iso ? 1 : 0);
      if (mask === 0 || mask === 15) continue;

      const top = () => interpEdge(x0, z0, tl, x1, z0, tr);
      const right = () => interpEdge(x1, z0, tr, x1, z1, br);
      const bottom = () => interpEdge(x0, z1, bl, x1, z1, br);
      const left = () => interpEdge(x0, z0, tl, x0, z1, bl);

      switch (mask) {
        case 1:
        case 14:
          addSeg(left(), bottom());
          break;
        case 2:
        case 13:
          addSeg(bottom(), right());
          break;
        case 3:
        case 12:
          addSeg(left(), right());
          break;
        case 4:
        case 11:
          addSeg(top(), right());
          break;
        case 5: {
          const center = (tl + tr + br + bl) * 0.25;
          if (center > iso) {
            addSeg(left(), top());
            addSeg(bottom(), right());
          } else {
            addSeg(left(), bottom());
            addSeg(top(), right());
          }
          break;
        }
        case 6:
        case 9:
          addSeg(top(), bottom());
          break;
        case 7:
        case 8:
          addSeg(left(), top());
          break;
        case 10: {
          const center = (tl + tr + br + bl) * 0.25;
          if (center > iso) {
            addSeg(top(), right());
            addSeg(left(), bottom());
          } else {
            addSeg(left(), top());
            addSeg(bottom(), right());
          }
          break;
        }
      }
    }
  }

  const used = new Uint8Array(segs.length);
  const loops: Point2D[][] = [];

  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const first = segs[i];
    const poly: Point2D[] = [
      { x: first.ax, z: first.az },
      { x: first.bx, z: first.bz },
    ];
    let currKey = first.bKey;
    const startKey = first.aKey;

    for (let guard = 0; guard < segs.length; guard++) {
      if (currKey === startKey) break;
      const list = adj.get(currKey);
      if (!list) break;
      let nextIdx = -1;
      for (const candidate of list) {
        if (!used[candidate]) {
          nextIdx = candidate;
          break;
        }
      }
      if (nextIdx === -1) break;
      used[nextIdx] = 1;
      const seg = segs[nextIdx];
      if (seg.aKey === currKey) {
        poly.push({ x: seg.bx, z: seg.bz });
        currKey = seg.bKey;
      } else {
        poly.push({ x: seg.ax, z: seg.az });
        currKey = seg.aKey;
      }
    }

    if (poly.length >= 6) {
      // Decimate near-collinear points lightly for fast canvas rendering while preserving organic coves
      const simplified: Point2D[] = [];
      for (let p = 0; p < poly.length; p++) {
        if (p % 2 === 0 || poly.length < 36) {
          simplified.push(poly[p]);
        }
      }
      if (simplified.length >= 5) loops.push(simplified);
    }
  }

  return loops;
}

export function createIslandModel(): IslandModel {
  // --- 1. Coastal Highway Loop ---
  const mainHighwayWaypoints: RawWaypoint[] = [
    { x: -332, z: 162, y: CITY_Y },
    { x: -306, z: 162, y: CITY_Y },
    { x: -275, z: 162, y: CITY_Y }, // Mountain road inland T-junction
    { x: -195, z: 162, y: CITY_Y },
    { x: -110, z: 162, y: CITY_Y },
    { x: -20, z: 162, y: CITY_Y },
    { x: 64, z: 162, y: CITY_Y },
    { x: 144, z: 162, y: CITY_Y },
    { x: 158, z: 162, y: CITY_Y },
    { x: 174, z: 162, y: CITY_Y },
    { x: 204, z: 146, y: CITY_Y + 0.15 },
    { x: 238, z: 118, y: 5.3 },
    { x: 278, z: 82, y: 7.4 },
    { x: 348, z: 76, y: 15.6 },
    { x: 418, z: 76, y: 19.6 },
    { x: 488, z: 76, y: 15.4 },
    { x: 556, z: 76, y: 7.5 },
    { x: 604, z: 112, y: 4.5 },
    { x: 644, z: 140, y: VILLAGE_Y },
    { x: 672, z: 146, y: VILLAGE_Y },
    { x: 692, z: 146, y: VILLAGE_Y },
    { x: VILLAGE_CENTER_X, z: 146, y: VILLAGE_Y }, // East village south T-junction
    { x: 732, z: 146, y: VILLAGE_Y },
    { x: 752, z: 146, y: VILLAGE_Y },
    { x: 786, z: 140, y: VILLAGE_Y },
    { x: 842, z: 120, y: VILLAGE_Y },
    { x: 888, z: 82, y: VILLAGE_Y },
    { x: 924, z: 0, y: VILLAGE_Y },
    { x: 888, z: -84, y: VILLAGE_Y },
    { x: 842, z: -124, y: VILLAGE_Y },
    { x: 786, z: -146, y: VILLAGE_Y },
    { x: 752, z: -152, y: VILLAGE_Y },
    { x: 732, z: -152, y: VILLAGE_Y },
    { x: VILLAGE_CENTER_X, z: -152, y: VILLAGE_Y }, // East village north T-junction
    { x: 692, z: -152, y: VILLAGE_Y },
    { x: 672, z: -152, y: VILLAGE_Y },
    { x: 644, z: -146, y: VILLAGE_Y },
    { x: 604, z: -132, y: 5.8 },
    { x: 556, z: -124, y: 7.0 },
    { x: 486, z: -122, y: 10.6 },
    { x: 418, z: -122, y: 11.4 },
    { x: 350, z: -122, y: 10.4 },
    { x: 280, z: -122, y: 6.8 },
    { x: 204, z: -154, y: CITY_Y + 0.15 },
    { x: 174, z: -164, y: CITY_Y },
    { x: 158, z: -164, y: CITY_Y },
    { x: 144, z: -164, y: CITY_Y },
    { x: 64, z: -164, y: CITY_Y },
    { x: -20, z: -164, y: CITY_Y },
    { x: -92, z: -164, y: CITY_Y },
    { x: -162, z: -164, y: CITY_Y },
    { x: -178, z: -164, y: CITY_Y },
    { x: -194, z: -164, y: CITY_Y },
    { x: -232, z: -168, y: CITY_Y + 0.15 },
    { x: -320, z: -184, y: 5.4 }, // mountain_pass branches RIGHT (north) well before Portal A!
    // Dead-straight gentle approach right into Portal A (zero S-bend!)
    { x: -382, z: -190, y: 5.75 },
    ...(TUNNEL_MAIN.waypoints ?? []),
    // Smooth straight run out of Portal B before curving east onto the SW beach road
    { x: -792, z: 162, y: 5.38 },
    { x: -768, z: 194, y: 5.18 },
    { x: -708, z: 210, y: 5.0 },
    { x: -512, z: 204, y: 4.8 },
    { x: -392, z: 174, y: CITY_Y },
    { x: -356, z: 164, y: CITY_Y },
  ];

  const mainHighway = sampleRoadSpline(
    'coastal_highway',
    'highway',
    15.5,
    true,
    mainHighwayWaypoints,
    4.5,
    (x, z) => {
      if (z > 0 && x > 268 && x < 562) return 'bridge';
      if (z < 0 && x > 274 && x < 562) return 'viaduct';
      const tp = projectOntoTunnel(TUNNEL_MAIN, x, z);
      if (tp.along > -2 && tp.along < tp.frame.length + 2 && Math.abs(tp.side) < TUNNEL_MAIN.halfW + 4) {
        return 'tunnel';
      }
      return null;
    }
  );

  // --- 2. Central Roundabout ---
  const rcX = ROUNDABOUT_CENTER.x;
  const rcZ = ROUNDABOUT_CENTER.z;
  const ringR = (ROUNDABOUT_INNER_R + ROUNDABOUT_OUTER_R) * 0.5;
  const roundaboutWaypoints: RawWaypoint[] = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    roundaboutWaypoints.push({
      x: rcX + Math.cos(a) * ringR,
      z: rcZ + Math.sin(a) * ringR,
      y: CITY_Y,
    });
  }
  const roundaboutRoad = sampleRoadSpline(
    'central_roundabout',
    'city',
    ROUNDABOUT_OUTER_R - ROUNDABOUT_INNER_R,
    true,
    roundaboutWaypoints,
    3.2
  );

  // --- 3. Crisp Orthogonal City Streets ---
  const westAvenue = sampleStraightRoad('west_avenue', 'city', 11.5, -162, 162, -162, -164, CITY_Y);
  const westInnerSt = sampleStraightRoad('west_inner_st', 'city', 11.0, -92, 162, -92, -164, CITY_Y);
  const harborSouth = sampleStraightRoad('harbor_south', 'city', 12.5, -20, 162, -20, rcZ + ROUNDABOUT_OUTER_R - 5.0, CITY_Y);
  const harborNorth = sampleStraightRoad('harbor_north', 'city', 12.5, -20, rcZ - ROUNDABOUT_OUTER_R + 5.0, -20, -164, CITY_Y);
  const eastInnerSt = sampleStraightRoad('east_inner_st', 'city', 11.0, 64, 162, 64, -164, CITY_Y);
  const eastAvenue = sampleStraightRoad('east_avenue', 'city', 11.5, 144, 162, 144, -164, CITY_Y);

  const southCrossSt = sampleStraightRoad('south_cross_st', 'city', 11.0, -162, 92, 144, 92, CITY_Y);
  const plazaWest = sampleStraightRoad('plaza_west', 'city', 11.5, -162, 18, rcX - ROUNDABOUT_OUTER_R + 5.0, 18, CITY_Y);
  const plazaEast = sampleStraightRoad('plaza_east', 'city', 11.5, rcX + ROUNDABOUT_OUTER_R - 5.0, 18, 144, 18, CITY_Y);
  const northCrossSt = sampleStraightRoad('north_cross_st', 'city', 11.0, -162, -84, 144, -84, CITY_Y);

  // Harbor Pier Spur connecting cleanly straight off south boulevard onto expanded harbor deck
  const harborPierRoad = sampleStraightRoad(
    'harbor_pier',
    'city',
    12.0,
    HARBOR_PIER_CENTER.x,
    162 + 7.2,
    HARBOR_PIER_CENTER.x,
    218,
    CITY_Y
  );
  for (const s of harborPierRoad.samples) {
    const f = clamp((s.z - 169) / 28, 0, 1);
    s.y = CITY_Y * (1 - f) + HARBOR_DECK_Y * f;
  }

  // --- 4. Scenic Alpine Mountain Pass (branches RIGHT before Portal A and climbs OUTSIDE around the entire massif!) ---
  const mtnEntryPt = (() => {
    let best = mainHighway.samples[0];
    let bestD2 = Infinity;
    for (const s of mainHighway.samples) {
      const d2 = (s.x + 325) * (s.x + 325) + (s.z + 188) * (s.z + 188);
      if (d2 < bestD2) {
        bestD2 = d2;
        best = s;
      }
    }
    // Turn RIGHT (northward) off the westbound coastal_highway before Portal A
    const outX = best.rx;
    const outZ = best.rz;
    return {
      x: best.x,
      y: best.y,
      z: best.z,
      tx: best.tx,
      tz: best.tz,
      outX,
      outZ,
      edgeX: best.x + outX * (best.width * 0.5 + 0.15),
      edgeZ: best.z + outZ * (best.width * 0.5 + 0.15),
    };
  })();

  const mountainRoad = sampleRoadSpline(
    'mountain_pass',
    'mountain',
    11.0,
    false,
    [
      { x: mtnEntryPt.edgeX, z: mtnEntryPt.edgeZ, y: mtnEntryPt.y },
      { x: mtnEntryPt.edgeX + mtnEntryPt.outX * 22, z: mtnEntryPt.edgeZ + mtnEntryPt.outZ * 22, y: mtnEntryPt.y + 0.6 },
      { x: -315, z: -242, y: 7.4 },
      { x: -348, z: -302, y: 13.5 },
      { x: -422, z: -368, y: 22.0 },
      { x: -520, z: -426, y: 30.0 },
      { x: -640, z: -446, y: 36.0 },
      { x: -770, z: -412, y: 42.0 }, // High above tunnel_exit (>26m rock cover!)
      { x: -880, z: -342, y: 50.0 },
      { x: -925, z: -225, y: 60.0 },
      { x: -918, z: -95, y: 70.0 },
      { x: -865, z: 25, y: 80.0 },
      { x: -775, z: 92, y: 90.0 },
      { x: -660, z: 112, y: 98.0 },
      { x: -548, z: 86, y: 106.0 },
      { x: -476, z: 35, y: 113.5 },
      { x: MOUNTAIN_PEAK.x, z: MOUNTAIN_PEAK.z, y: MOUNTAIN_PEAK.y },
    ],
    5.5
  );

  // --- 5. Razor-Straight East Peninsula Village Street & Lighthouse Spur (exact 90° T-junctions on flat VILLAGE_Y!) ---

  const eastVillageNS = sampleStraightRoad(
    'east_village_ns',
    'city',
    VILLAGE_ROAD_W,
    VILLAGE_CENTER_X,
    138.5,
    VILLAGE_CENTER_X,
    -144.5,
    VILLAGE_Y,
    4.5
  );

  const eastLighthouseRoad = sampleStraightRoad(
    'east_lighthouse_road',
    'city',
    VILLAGE_ROAD_W,
    VILLAGE_CENTER_X + VILLAGE_ROAD_W * 0.5 - 0.5,
    LIGHTHOUSE_STREET_Z,
    LIGHTHOUSE_PARKING.x - 15.5,
    LIGHTHOUSE_STREET_Z,
    LIGHTHOUSE_Y,
    4.5
  );

  // Helper: find exact outer edge point of coastal_highway closest to (tx, tz) facing outward toward (outHintX, outHintZ)
  const getHighwayOuterStart = (
    targetX: number,
    targetZ: number,
    outHintX: number,
    outHintZ: number
  ) => {
    let best = mainHighway.samples[0];
    let bestD2 = Infinity;
    for (const s of mainHighway.samples) {
      const d2 = (s.x - targetX) * (s.x - targetX) + (s.z - targetZ) * (s.z - targetZ);
      if (d2 < bestD2) {
        bestD2 = d2;
        best = s;
      }
    }
    const dot = best.rx * outHintX + best.rz * outHintZ;
    const sign = dot >= 0 ? 1 : -1;
    const outX = best.rx * sign;
    const outZ = best.rz * sign;
    const edgeDist = best.width * 0.5 + 0.15; // flush right against outer curb (zero overlap across asphalt!)
    return {
      hx: best.x,
      hy: best.y,
      hz: best.z,
      tx: best.tx,
      tz: best.tz,
      outX,
      outZ,
      edgeX: best.x + outX * edgeDist,
      edgeZ: best.z + outZ * edgeDist,
    };
  };

  // --- 5b. Quarry Gravel Haul Road (Schotterweg), Curved Y-Tunnel Exit Branch, New Forest Loop (Feldweg) & Inland Airport Road ---
  const quarryJoin = getHighwayOuterStart(-792, 162, -1, 0.25);
  const quarryGravelRoad = sampleRoadSpline(
    'quarry_gravel',
    'gravel',
    10.4,
    false,
    [
      { x: quarryJoin.edgeX, z: quarryJoin.edgeZ, y: quarryJoin.hy },
      { x: quarryJoin.edgeX + quarryJoin.outX * 28, z: quarryJoin.edgeZ + quarryJoin.outZ * 28, y: quarryJoin.hy + 0.3 },
      { x: -945, z: 165, y: 6.4 },
      { x: -1095, z: 158, y: 7.2 },
      { x: -1235, z: 152, y: 7.5 },
      { x: -1350, z: 148, y: QUARRY_CENTER.pitY + 0.08 },
      // Wide unobstructed sweep right through the open East-Central quarry pit floor
      { x: -1435, z: 142, y: QUARRY_CENTER.pitY + 0.08 },
      { x: -1462, z: 96, y: QUARRY_CENTER.pitY + 0.08 },
      { x: -1456, z: 28, y: QUARRY_CENTER.pitY + 0.25 },
      { x: -1418, z: -72, y: 9.2 },
      { x: -1345, z: -205, y: 10.6 },
      { x: -1245, z: -348, y: 10.2 },
      // Continues along the NW coast as Schotterweg and connects cleanly straight into Portal C of tunnel_exit!
      { x: -1125, z: -448, y: 9.8 },
      { x: -1005, z: -492, y: 9.2 }, // Clean junction where the green Feldweg branches off later!
      { x: -925, z: -486, y: 8.85 },
      { x: -874, z: -462, y: TUNNEL_EXIT.y1 },
      { x: TUNNEL_EXIT.x1, z: TUNNEL_EXIT.z1, y: TUNNEL_EXIT.y1 },
    ],
    6.0
  );

  // Curved tunnel exit branch splitting smoothly right from inside tunnel_main out to Portal C (straight onto Schotterweg!)
  const makeTunnelRoad = (t: TunnelBranchSpec): RoadDefinition => {
    const c = getTunnelCurve(t);
    const width = t.halfW * 2;
    const samples: RoadSample[] = c.samples.map((sp) => ({
      x: sp.x,
      y: sp.y,
      z: sp.z,
      tx: sp.tx,
      ty: sp.ty,
      tz: sp.tz,
      rx: sp.rx,
      rz: sp.rz,
      s: sp.s,
      width,
      kind: 'tunnel',
      isBridge: false,
      guardrailLeft: false,
      guardrailRight: false,
    }));
    return { id: t.id, kind: 'tunnel', width, closed: false, samples, totalLength: c.length };
  };

  const tunnelExitRoad = makeTunnelRoad(TUNNEL_EXIT);

  // New green Feldweg (forest_loop): branches off Schotterweg (quarry_gravel) well west of Portal C,
  // runs cleanly along the forested north edge past Nordwald, and joins the shifted inland Airport Road!
  const forestLoopRoad = sampleRoadSpline(
    'forest_loop',
    'forest',
    5.4,
    false,
    [
      { x: -1005, z: -492, y: 9.2 },
      { x: -925, z: -565, y: 11.2 },
      { x: -795, z: -650, y: 12.2 },
      { x: -630, z: -735, y: 11.8 },
      { x: -435, z: -805, y: 10.6 },
      { x: -225, z: -850, y: 9.4 },
      { x: -35, z: -855, y: 9.2 },
      { x: 115, z: -790, y: 8.8 },
      { x: 190, z: -695, y: 8.4 },
      { x: 222, z: -622, y: 8.0 }, // Clean junction with shifted inland airport_road
    ],
    6.5
  );

  // Shifted inland Airport Avenue: sits further west/left with generous breathing room from the East Bay & airport,
  // curving smoothly into the terminal apron with zero sharp kink!
  const airportRoad = sampleRoadSpline(
    'airport_road',
    'city',
    10.4,
    false,
    [
      { x: 144, z: -171.7, y: CITY_Y },
      { x: 148, z: -222, y: CITY_Y + 0.2 },
      { x: 176, z: -310, y: 6.2 },
      { x: 202, z: -415, y: 7.0 },
      { x: 218, z: -525, y: 7.6 },
      { x: 222, z: -622, y: 8.0 }, // Clean Y/T junction where forest_loop branches into the north woods
      { x: 224, z: -678, y: AIRPORT_CENTER.y },
      { x: 238, z: -720, y: AIRPORT_CENTER.y },
      { x: 264, z: -744, y: AIRPORT_CENTER.y },
      { x: 292, z: -746, y: AIRPORT_CENTER.y },
    ],
    6.0
  );

  // Paved/gravel access spur branching cleanly off quarry_gravel down to the West Harbor quay (Westhafen)
  const whJoin = (() => {
    let best = quarryGravelRoad.samples[0];
    let bestD2 = Infinity;
    for (const s of quarryGravelRoad.samples) {
      const d2 = (s.x + 1220) * (s.x + 1220) + (s.z + 377) * (s.z + 377);
      if (d2 < bestD2) {
        bestD2 = d2;
        best = s;
      }
    }
    return best;
  })();
  const westHarborRoad = sampleRoadSpline(
    'west_harbor_road',
    'gravel',
    9.4,
    false,
    [
      { x: whJoin.x, z: whJoin.z, y: whJoin.y },
      { x: -1242, z: -392, y: 8.4 },
      { x: -1272, z: -404, y: 5.8 },
      { x: -1302, z: -410, y: WEST_HARBOR_CENTER.y },
      { x: WEST_HARBOR_CENTER.x + WEST_HARBOR_CENTER.w * 0.5 - 6, z: WEST_HARBOR_CENTER.z, y: WEST_HARBOR_CENTER.y },
    ],
    5.5
  );

  const roads: RoadDefinition[] = [
    mainHighway,
    roundaboutRoad,
    westAvenue,
    westInnerSt,
    harborSouth,
    harborNorth,
    eastInnerSt,
    eastAvenue,
    southCrossSt,
    plazaWest,
    plazaEast,
    northCrossSt,
    harborPierRoad,
    mountainRoad,
    eastVillageNS,
    eastLighthouseRoad,
    quarryGravelRoad,
    tunnelExitRoad,
    forestLoopRoad,
    airportRoad,
    westHarborRoad,
  ];

  // --- 6. Flared Intersections, Smart Crosswalks & Right-Lane Stop Lines ---
  const junctions: JunctionSpec[] = [];
  const crosswalks: CrosswalkSpec[] = [];
  const stopLines: StopLineSpec[] = [];

  // 8 internal 4-way X-intersections (sidewalks exist on ALL 4 corners -> full crosswalks!)
  const xJunctions: Array<[number, number, number, number]> = [
    [-92, 92, 11.0, 11.0],
    [-20, 92, 11.0, 12.5],
    [64, 92, 11.0, 11.0],
    [-92, 18, 11.5, 11.0],
    [64, 18, 11.5, 11.0],
    [-92, -84, 11.0, 11.0],
    [-20, -84, 11.0, 12.5],
    [64, -84, 11.0, 11.0],
  ];
  for (const [jx, jz, ewW, nsW] of xJunctions) {
    junctions.push({
      id: `city_x_${jx}_${jz}`,
      kind: 'cross',
      x: jx,
      y: CITY_Y,
      z: jz,
      mainTx: 1,
      mainTz: 0,
      mainWidth: ewW,
      sideTx: 0,
      sideTz: 1,
      sideWidth: nsW,
      flare: 4.5,
      isCityGrid: true,
    });
    const ewOff = nsW * 0.5 + 2.8;
    const nsOff = ewW * 0.5 + 2.8;
    crosswalks.push(
      { x: jx - ewOff, y: CITY_Y, z: jz, dx: 1, dz: 0, roadWidth: ewW },
      { x: jx + ewOff, y: CITY_Y, z: jz, dx: 1, dz: 0, roadWidth: ewW },
      { x: jx, y: CITY_Y, z: jz - nsOff, dx: 0, dz: 1, roadWidth: nsW },
      { x: jx, y: CITY_Y, z: jz + nsOff, dx: 0, dz: 1, roadWidth: nsW }
    );
  }

  // City perimeter T-junctions: crosswalk ONLY across the side road joining real sidewalks!
  const addCityTee = (
    id: string,
    x: number,
    z: number,
    mainTx: number,
    mainTz: number,
    mainWidth: number,
    sideTx: number,
    sideTz: number,
    sideWidth: number,
    withCrosswalk = true,
    signKind: 'stop' | 'yield' | null = null,
    flare = 5.5
  ) => {
    junctions.push({
      id,
      kind: 'tee',
      x,
      y: CITY_Y,
      z,
      mainTx,
      mainTz,
      mainWidth,
      sideTx,
      sideTz,
      sideWidth,
      flare,
      isCityGrid: withCrosswalk,
    });
    if (withCrosswalk) {
      const sideOff = mainWidth * 0.5 + 2.8;
      crosswalks.push({
        x: x + sideTx * sideOff,
        y: CITY_Y,
        z: z + sideTz * sideOff,
        dx: sideTx,
        dz: sideTz,
        roadWidth: sideWidth,
      });
    }
    if (signKind) {
      // Place stop line cleanly behind any crosswalk (crosswalk spans [mhw + 1.45, mhw + 4.15], stop bar depth 0.62)
      const stopDist = withCrosswalk
        ? mainWidth * 0.5 + 5.6
        : mainWidth * 0.5 + flare * 0.68;
      stopLines.push({
        x: x + sideTx * stopDist,
        y: CITY_Y,
        z: z + sideTz * stopDist,
        outX: sideTx,
        outZ: sideTz,
        roadWidth: sideWidth,
        signKind,
        signSideOffset: sideWidth * 0.5 + (withCrosswalk ? 1.15 : 1.5),
      });
    }
  };

  // South Boulevard T-junctions (city streets entering from North -> side road exits North = (0, -1))
  addCityTee('s_west_ave', -162, 162, 1, 0, 15.5, 0, -1, 11.5, false, 'stop');
  addCityTee('s_west_in', -92, 162, 1, 0, 15.5, 0, -1, 11.0, true, 'yield');
  addCityTee('s_harbor', -20, 162, 1, 0, 15.5, 0, -1, 12.5, true, 'yield');
  addCityTee('s_east_in', 64, 162, 1, 0, 15.5, 0, -1, 11.0, true, 'yield');
  addCityTee('s_east_ave', 144, 162, 1, 0, 15.5, 0, -1, 11.5, false, 'stop');
  addCityTee('s_harbor_pier', HARBOR_PIER_CENTER.x, 162, 1, 0, 15.5, 0, 1, 12.0, false, 'stop', 6.4);

  // North Boulevard T-junctions (city streets entering from South -> side road exits South = (0, 1))
  addCityTee('n_west_ave', -162, -164, 1, 0, 15.5, 0, 1, 11.5, false, 'stop');
  addCityTee('n_west_in', -92, -164, 1, 0, 15.5, 0, 1, 11.0, true, 'yield');
  addCityTee('n_harbor', -20, -164, 1, 0, 15.5, 0, 1, 12.5, true, 'yield');
  addCityTee('n_east_in', 64, -164, 1, 0, 15.5, 0, 1, 11.0, true, 'yield');
  addCityTee('n_east_ave', 144, -164, 1, 0, 15.5, 0, 1, 11.5, false, 'stop');
  addCityTee('n_airport_entry', 144, -164, 1, 0, 15.5, 0, -1, 10.4, false, 'yield', 6.0);

  // West & East Avenue inner T-junctions
  addCityTee('w_north_x', -162, -84, 0, 1, 11.5, 1, 0, 11.0, true, null);
  addCityTee('w_plaza', -162, 18, 0, 1, 11.5, 1, 0, 11.5, true, null);
  addCityTee('w_south_x', -162, 92, 0, 1, 11.5, 1, 0, 11.0, true, null);
  addCityTee('e_north_x', 144, -84, 0, 1, 11.5, -1, 0, 11.0, true, null);
  addCityTee('e_plaza', 144, 18, 0, 1, 11.5, -1, 0, 11.5, true, null);
  addCityTee('e_south_x', 144, 92, 0, 1, 11.5, -1, 0, 11.0, true, null);

  // Roundabout approach crosswalks
  const cwR = ROUNDABOUT_OUTER_R + 4.0;
  crosswalks.push(
    { x: rcX, y: CITY_Y, z: rcZ + cwR, dx: 0, dz: 1, roadWidth: 12.5 },
    { x: rcX, y: CITY_Y, z: rcZ - cwR, dx: 0, dz: 1, roadWidth: 12.5 },
    { x: rcX - cwR, y: CITY_Y, z: rcZ, dx: 1, dz: 0, roadWidth: 11.5 },
    { x: rcX + cwR, y: CITY_Y, z: rcZ, dx: 1, dz: 0, roadWidth: 11.5 }
  );

  // Exact 90° Outer Rural T-Junctions with RIGHT-LANE stop lines & matching STOP signs
  const addHighwayTee = (
    id: string,
    x: number,
    z: number,
    y: number,
    mainTx: number,
    mainTz: number,
    mainWidth: number,
    outX: number,
    outZ: number,
    sideWidth: number,
    flare = 8.0,
    signKind: 'stop' | 'yield' = 'stop'
  ) => {
    junctions.push({
      id,
      kind: 'tee',
      x,
      y,
      z,
      mainTx,
      mainTz,
      mainWidth,
      sideTx: outX,
      sideTz: outZ,
      sideWidth,
      flare,
      isCityGrid: false,
    });
    // Place stop line near the outer end of the flared apron so both the bar and roadside sign sit on the straight road!
    const dist = mainWidth * 0.5 + flare * 0.78;
    stopLines.push({
      x: x + outX * dist,
      y,
      z: z + outZ * dist,
      outX,
      outZ,
      roadWidth: sideWidth,
      signKind,
      signSideOffset: sideWidth * 0.5 + (id === 'mtn_entry' ? 1.65 : 1.35),
    });
  };

  addHighwayTee(
    'mtn_entry',
    mtnEntryPt.x,
    mtnEntryPt.z,
    mtnEntryPt.y,
    mtnEntryPt.tx,
    mtnEntryPt.tz,
    15.5,
    mtnEntryPt.outX,
    mtnEntryPt.outZ,
    mountainRoad.width,
    7.5,
    'stop'
  );
  addHighwayTee('ev_south_entry', VILLAGE_CENTER_X, 146, VILLAGE_Y, 1, 0, 15.5, 0, -1, VILLAGE_ROAD_W, 7.0, 'stop');
  addHighwayTee('ev_north_entry', VILLAGE_CENTER_X, -152, VILLAGE_Y, -1, 0, 15.5, 0, 1, VILLAGE_ROAD_W, 7.0, 'stop');
  addHighwayTee('ev_lighthouse_tee', VILLAGE_CENTER_X, LIGHTHOUSE_STREET_Z, VILLAGE_Y, 0, 1, VILLAGE_ROAD_W, 1, 0, VILLAGE_ROAD_W, 5.5, 'yield');

  const southBridgeSamples = mainHighway.samples.filter((s) => s.kind === 'bridge');
  const northViaductSamples = mainHighway.samples.filter((s) => s.kind === 'viaduct');

  const spatial = new RoadSpatialIndex(roads);

  // Optional bound PlaneGeometry height grid for exact GPU-triangle collision parity offroad
  let gridW = 0;
  let gridD = 0;
  let gridSegX = 0;
  let gridSegZ = 0;
  let gridHeights: Float32Array | null = null;
  const gridSampleScratch = { y: 0, nx: 0, ny: 1, nz: 0 };

  const sampleGridHeightAndNormal = (
    x: number,
    z: number
  ): { y: number; nx: number; ny: number; nz: number } | null => {
    if (!gridHeights) return null;
    const cellW = gridW / gridSegX;
    const cellD = gridD / gridSegZ;
    const gx = clamp((x + gridW * 0.5) / cellW, 0, gridSegX - 0.0001);
    const gz = clamp((z + gridD * 0.5) / cellD, 0, gridSegZ - 0.0001);
    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    const u = gx - ix;
    const v = gz - iz;
    const stride = gridSegX + 1;
    // Matches THREE.PlaneGeometry rotated by rotateX(-Math.PI/2):
    // a = (0,0), b = (0,1), c = (1,1), d = (1,0); triangles (a,b,d) & (b,c,d)
    const hA = gridHeights[iz * stride + ix];
    const hB = gridHeights[(iz + 1) * stride + ix];
    const hC = gridHeights[(iz + 1) * stride + (ix + 1)];
    const hD = gridHeights[iz * stride + (ix + 1)];

    let y: number;
    let dhdx: number;
    let dhdz: number;
    if (u + v <= 1) {
      y = hA + u * (hD - hA) + v * (hB - hA);
      dhdx = (hD - hA) / cellW;
      dhdz = (hB - hA) / cellD;
    } else {
      y = hC + (1 - u) * (hB - hC) + (1 - v) * (hD - hC);
      dhdx = (hC - hB) / cellW;
      dhdz = (hC - hD) / cellD;
    }
    const len = Math.hypot(dhdx, 1, dhdz) || 1;
    gridSampleScratch.y = y;
    gridSampleScratch.nx = -dhdx / len;
    gridSampleScratch.ny = 1 / len;
    gridSampleScratch.nz = -dhdz / len;
    return gridSampleScratch;
  };

  const terrainHeightAt = (x: number, z: number): number => {
    const gridSample = sampleGridHeightAndNormal(x, z);
    if (gridSample) return gridSample.y;
    return analyticalTerrainHeightAt(x, z);
  };

  const analyticalTerrainHeightAt = (x: number, z: number): number => {
    const raw = computeRawLandHeight(x, z);

    // Check flat rectangular plateaus FIRST so city, village & lighthouse plazas stay 100% smooth and flat!
    let plateauW = 0;
    let plateauY = raw;
    for (const p of FLAT_PLATEAUS) {
      const w = plateauInfluence(x, z, p);
      if (w > plateauW) {
        plateauW = w;
        plateauY = p.y;
      }
    }

    let bestWeight = plateauW;
    let bestTargetY = plateauY;
    let bestRoadDist = Infinity;

    const cands = spatial.queryCandidates(x, z);
    if (cands && cands.length > 0) {
      for (let i = 0; i < cands.length; i++) {
        const c = cands[i];
        const s = roads[c.roadIdx].samples[c.sampleIdx];
        // Never carve/flatten the mountain ridge above any tunnel bore or beneath bridges!
        if (s.isBridge || s.kind === 'tunnel') continue;
        // Do not let approach roads flatten the alpine mountain directly over either tunnel bore!
        let tunnelApproachFade = 1;
        if (s.kind === 'gravel' || s.kind === 'forest' || s.kind === 'highway') {
          if (isOverAnyTunnelBore(x, z, 32, -2)) {
            tunnelApproachFade = 0;
            continue;
          }
          if (isOverAnyTunnelBore(x, z, 44, -10)) {
            tunnelApproachFade = 0.22;
          }
        }
        const dist = Math.hypot(x - s.x, z - s.z);
        // Keep >= 1 full 10m terrain grid cell cleared outside road edges on hilly roads so slope triangles never poke onto asphalt
        const innerR =
          s.kind === 'gravel'
            ? s.width * 0.5 + 12.0
            : s.kind === 'forest'
              ? s.width * 0.5 + 10.5
              : s.kind === 'mountain' || s.kind === 'highway'
                ? s.width * 0.5 + 12.5
                : s.width * 0.5 + 3.8;
        const outerR =
          s.kind === 'mountain'
            ? s.width * 0.5 + 26.0
            : s.kind === 'gravel'
              ? s.width * 0.5 + 42.0
              : s.kind === 'highway'
                ? s.width * 0.5 + 36.0
                : s.kind === 'forest'
                  ? s.width * 0.5 + 26.0
                  : s.width * 0.5 + 20.0;
        if (dist < outerR) {
          const w = (1 - smoothstep(innerR, outerR, dist)) * tunnelApproachFade;
          const effectiveW = s.kind === 'mountain' || s.kind === 'gravel' || s.kind === 'forest' ? w : Math.max(w, plateauW);
          const allowed = s.kind === 'mountain' || s.kind === 'gravel' || s.kind === 'forest' || plateauW < 0.92;
          if (
            allowed &&
            (effectiveW > bestWeight + 1e-6 ||
              (Math.abs(effectiveW - bestWeight) <= 1e-6 && dist < bestRoadDist))
          ) {
            bestWeight = w;
            bestRoadDist = dist;
            bestTargetY = s.kind === 'gravel' || s.kind === 'forest' ? s.y - 0.16 : s.y - 0.34;
          }
        }
      }
    }

    // Smooth summit plateau directly under the turnaround, East viewing balcony & North pavilion
    const sumDist = Math.hypot(x - (MOUNTAIN_PEAK.x + 4), z - (MOUNTAIN_PEAK.z - 3));
    if (sumDist < 66) {
      const sw = 1 - smoothstep(28, 66, sumDist);
      if (sw > bestWeight) {
        bestWeight = sw;
        bestTargetY = MOUNTAIN_PEAK.y - 0.36;
      }
    }

    // Force terrain cleanly slightly beneath the Lighthouse parking lot & circular stone plaza so grass never pokes through!
    const pkDx = Math.max(0, Math.abs(x - LIGHTHOUSE_PARKING.x) - 18.0);
    const pkDz = Math.max(0, Math.abs(z - LIGHTHOUSE_PARKING.z) - 15.0);
    const pkDist = Math.hypot(pkDx, pkDz);
    const lhDist = Math.hypot(x - LIGHTHOUSE_POS.x, z - LIGHTHOUSE_POS.z);
    const lhPadDist = Math.min(pkDist, Math.max(0, lhDist - 17.5));
    if (lhPadDist < 22) {
      const lw = 1 - smoothstep(0, 22, lhPadDist);
      if (lw >= bestWeight) {
        bestWeight = lw;
        bestTargetY = LIGHTHOUSE_Y - 0.32;
      }
    }

    if (bestWeight <= 0) return raw;
    return raw * (1 - bestWeight) + bestTargetY * bestWeight;
  };

  const bindTerrainGrid = (
    w: number,
    d: number,
    segX: number,
    segZ: number,
    heights: Float32Array
  ) => {
    gridW = w;
    gridD = d;
    gridSegX = segX;
    gridSegZ = segZ;
    gridHeights = heights;
  };

  const hasTerrainGrid = (): boolean => gridHeights !== null;

  const getTerrainNormal = (x: number, z: number): THREE.Vector3 => {
    if (gridHeights) {
      const cellW = gridW / gridSegX;
      const cellD = gridD / gridSegZ;
      const stride = gridSegX + 1;
      const fx = clamp((x + gridW * 0.5) / cellW, 0, gridSegX);
      const fz = clamp((z + gridD * 0.5) / cellD, 0, gridSegZ);
      const ix = Math.min(gridSegX, Math.max(0, Math.round(fx)));
      const iz = Math.min(gridSegZ, Math.max(0, Math.round(fz)));
      if (Math.abs(fx - ix) < 0.01 && Math.abs(fz - iz) < 0.01) {
        const ixL = ix > 0 ? ix - 1 : 0;
        const ixR = ix < gridSegX ? ix + 1 : gridSegX;
        const izD = iz > 0 ? iz - 1 : 0;
        const izU = iz < gridSegZ ? iz + 1 : gridSegZ;
        const hL = gridHeights[iz * stride + ixL];
        const hR = gridHeights[iz * stride + ixR];
        const hD = gridHeights[izD * stride + ix];
        const hU = gridHeights[izU * stride + ix];
        const dxSpan = (ixR - ixL) * cellW || cellW;
        const dzSpan = (izU - izD) * cellD || cellD;
        return new THREE.Vector3((hL - hR) / dxSpan, 1, (hD - hU) / dzSpan).normalize();
      }
      const gridSample = sampleGridHeightAndNormal(x, z);
      if (gridSample) {
        return new THREE.Vector3(gridSample.nx, gridSample.ny, gridSample.nz);
      }
    }
    const eps = 2.0;
    const hL = analyticalTerrainHeightAt(x - eps, z);
    const hR = analyticalTerrainHeightAt(x + eps, z);
    const hD = analyticalTerrainHeightAt(x, z - eps);
    const hU = analyticalTerrainHeightAt(x, z + eps);
    return new THREE.Vector3(hL - hR, 2 * eps, hD - hU).normalize();
  };

  const getDriveSurface = (x: number, z: number, prevY = CITY_Y): DriveSurface => {
    // 0. Illuminated Y-Tunnel interior (both main highway bore & north exit ramp!)
    for (const t of TUNNEL_BRANCHES) {
      const tp = projectOntoTunnel(t, x, z);
      if (
        tp.along >= -2.5 &&
        tp.along <= tp.frame.length + 2.5 &&
        Math.abs(tp.side) <= t.halfW + 0.8 &&
        prevY < tp.roofY + 2.8
      ) {
        const slopeLen = Math.hypot(1, tp.frame.fy) || 1;
        return {
          y: tp.floorY + 0.06,
          nx: (-tp.frame.fx * tp.frame.fy) / slopeLen,
          ny: 1 / slopeLen,
          nz: (-tp.frame.fz * tp.frame.fy) / slopeLen,
          onRoad: true,
          roadKind: 'tunnel',
          isBridge: false,
          inTunnel: true,
          tunnelRoofY: tp.roofY,
          distFromCenter: Math.abs(tp.side),
          roadHalfW: t.halfW,
          roadSample: null,
        };
      }
    }

    // 1. Solid drivable Harbor Wharf concrete deck
    if (
      Math.abs(x - HARBOR_PIER_CENTER.x) <= HARBOR_DECK_W * 0.5 + 0.5 &&
      z >= HARBOR_PIER_CENTER.z - HARBOR_DECK_D * 0.5 - 2 &&
      z <= HARBOR_PIER_CENTER.z + HARBOR_DECK_D * 0.5 + 0.5
    ) {
      return {
        y: HARBOR_DECK_Y + 0.05,
        nx: 0,
        ny: 1,
        nz: 0,
        onRoad: true,
        roadKind: 'city',
        isBridge: false,
        distFromCenter: 0,
        roadHalfW: HARBOR_DECK_W * 0.5,
        roadSample: null,
      };
    }

    // 1b. Solid drivable West Harbor concrete deck (Westhafen)
    if (
      Math.abs(x - WEST_HARBOR_CENTER.x) <= WEST_HARBOR_CENTER.w * 0.5 + 0.5 &&
      Math.abs(z - WEST_HARBOR_CENTER.z) <= WEST_HARBOR_CENTER.d * 0.5 + 0.5
    ) {
      return {
        y: WEST_HARBOR_CENTER.y + 0.05,
        nx: 0,
        ny: 1,
        nz: 0,
        onRoad: true,
        roadKind: 'city',
        isBridge: false,
        distFromCenter: 0,
        roadHalfW: WEST_HARBOR_CENTER.w * 0.5,
        roadSample: null,
      };
    }

    // 1c. Solid flat Northeast Forest Airport runway, taxiways & apron
    const onRunway =
      Math.abs(x - AIRPORT_RUNWAY.x) <= AIRPORT_RUNWAY.width * 0.5 + 1.5 &&
      z >= AIRPORT_RUNWAY.zMin - 8 &&
      z <= AIRPORT_RUNWAY.zMax + 8;
    const onApron =
      x >= AIRPORT_APRON.minX - 18 &&
      x <= AIRPORT_APRON.maxX + 18 &&
      z >= AIRPORT_APRON.minZ - 32 &&
      z <= AIRPORT_APRON.maxZ + 22;
    if (onRunway || onApron) {
      return {
        y: AIRPORT_CENTER.y + 0.06,
        nx: 0,
        ny: 1,
        nz: 0,
        onRoad: true,
        roadKind: 'city',
        isBridge: false,
        distFromCenter: onRunway ? Math.abs(x - AIRPORT_RUNWAY.x) : 0,
        roadHalfW: onRunway ? AIRPORT_RUNWAY.width * 0.5 : 42,
        roadSample: null,
      };
    }

    // 2. Lighthouse Parking Lot flat paved apron (EXACT flush match with east_lighthouse_road!)
    if (
      Math.abs(x - LIGHTHOUSE_PARKING.x) <= 16.5 &&
      Math.abs(z - LIGHTHOUSE_PARKING.z) <= 13.5
    ) {
      return {
        y: LIGHTHOUSE_Y + 0.06,
        nx: 0,
        ny: 1,
        nz: 0,
        onRoad: true,
        roadKind: 'city',
        isBridge: false,
        distFromCenter: 0,
        roadHalfW: 16,
        roadSample: null,
      };
    }

    // 3. Roundabout ring surface
    const rDist = Math.hypot(x - rcX, z - rcZ);
    if (rDist >= ROUNDABOUT_INNER_R - 0.2 && rDist <= ROUNDABOUT_OUTER_R + 1.2) {
      return {
        y: CITY_Y + 0.06,
        nx: 0,
        ny: 1,
        nz: 0,
        onRoad: true,
        roadKind: 'city',
        isBridge: false,
        distFromCenter: Math.abs(rDist - ringR),
        roadHalfW: (ROUNDABOUT_OUTER_R - ROUNDABOUT_INNER_R) * 0.5,
        roadSample: null,
      };
    }

    const cands = spatial.queryCandidates(x, z);
    let bestDist = Infinity;
    let bestSample: RoadSample | null = null;

    if (cands) {
      for (let i = 0; i < cands.length; i++) {
        const c = cands[i];
        const s = roads[c.roadIdx].samples[c.sampleIdx];
        const d = Math.hypot(x - s.x, z - s.z);
        const halfW = s.width * 0.5 + 1.4;
        if (d <= halfW) {
          // Height guard prevents snapping vertically onto a bridge/mountain from below OR an underground tunnel from above!
          if ((s.isBridge || s.kind === 'mountain') && prevY < s.y - 5.5 && prevY > -2.0) continue;
          if (s.kind === 'tunnel' && prevY > s.y + 11.2) continue;
          if (d < bestDist) {
            bestDist = d;
            bestSample = s;
          }
        }
      }
    }

    if (bestSample) {
      const tx = bestSample.tx;
      const ty = bestSample.ty;
      const tz = bestSample.tz;
      const rx = bestSample.rx;
      const rz = bestSample.rz;
      const nx = -rz * ty;
      const ny = rz * tx - rx * tz;
      const nz = rx * ty;
      const len = Math.hypot(nx, ny, nz) || 1;
      const snx = nx / len;
      const sny = ny / len;
      const snz = nz / len;
      const proj = (x - bestSample.x) * tx + (z - bestSample.z) * tz;
      const roadY = bestSample.y + proj * ty + 0.06;

      return {
        y: roadY,
        nx: sny >= 0 ? snx : -snx,
        ny: Math.abs(sny),
        nz: sny >= 0 ? snz : -snz,
        onRoad: true,
        roadKind: bestSample.kind,
        isBridge: bestSample.isBridge,
        distFromCenter: Math.abs((x - bestSample.x) * rx + (z - bestSample.z) * rz),
        roadHalfW: bestSample.width * 0.5,
        roadSample: bestSample,
      };
    }

    if (Math.hypot(x - MOUNTAIN_PEAK.x, z - MOUNTAIN_PEAK.z) < SUMMIT_TURNAROUND_R + 0.3) {
      return {
        y: MOUNTAIN_PEAK.y + 0.06,
        nx: 0,
        ny: 1,
        nz: 0,
        onRoad: true,
        roadKind: 'mountain',
        isBridge: false,
        distFromCenter: 0,
        roadHalfW: 19,
        roadSample: null,
      };
    }

    if (x > -176 && x < 160 && z > -176 && z < 172) {
      return {
        y: CITY_Y + 0.14,
        nx: 0,
        ny: 1,
        nz: 0,
        onRoad: false,
        roadKind: null,
        isBridge: false,
        distFromCenter: Infinity,
        roadHalfW: 0,
        roadSample: null,
      };
    }

    // Flat village & lighthouse headland ground / sidewalk height
    if (x > 682 && x < 886 && z > -130 && z < 128) {
      return {
        y: VILLAGE_Y + 0.02,
        nx: 0,
        ny: 1,
        nz: 0,
        onRoad: false,
        roadKind: null,
        isBridge: false,
        distFromCenter: Infinity,
        roadHalfW: 0,
        roadSample: null,
      };
    }

    const gridSample = sampleGridHeightAndNormal(x, z);
    if (gridSample) {
      return {
        y: gridSample.y,
        nx: gridSample.nx,
        ny: gridSample.ny,
        nz: gridSample.nz,
        onRoad: false,
        roadKind: null,
        isBridge: false,
        distFromCenter: Infinity,
        roadHalfW: 0,
        roadSample: null,
      };
    }

    const ty = terrainHeightAt(x, z);
    const n = getTerrainNormal(x, z);
    return {
      y: ty,
      nx: n.x,
      ny: n.y,
      nz: n.z,
      onRoad: false,
      roadKind: null,
      isBridge: false,
      distFromCenter: Infinity,
      roadHalfW: 0,
      roadSample: null,
    };
  };

  const isInsidePlayableLand = (x: number, z: number): boolean => {
    const s = getDriveSurface(x, z);
    if (s.onRoad && (s.isBridge || s.y >= HARBOR_DECK_Y - 0.1)) return true;
    return terrainHeightAt(x, z) > 0.25;
  };

  const coastlines = extractCoastlines(computeRawLandHeight);
  const cityZones: Point2D[][] = [
    [
      { x: -162, z: 162 },
      { x: 144, z: 162 },
      { x: 144, z: -164 },
      { x: -162, z: -164 },
    ],
  ];

  // Bake exact 10m terrain lattice matching chunk LOD0 so runtime queries & chunk streaming run in O(1)
  const BAKED_STEP = 10;
  const BAKED_SEG_X = TERRAIN_WORLD_W / BAKED_STEP;
  const BAKED_SEG_Z = TERRAIN_WORLD_D / BAKED_STEP;
  const bakedHeights = new Float32Array((BAKED_SEG_X + 1) * (BAKED_SEG_Z + 1));
  const bakedStartX = -TERRAIN_WORLD_W * 0.5;
  const bakedStartZ = -TERRAIN_WORLD_D * 0.5;
  for (let iz = 0; iz <= BAKED_SEG_Z; iz++) {
    const wz = bakedStartZ + iz * BAKED_STEP;
    const rowOff = iz * (BAKED_SEG_X + 1);
    for (let ix = 0; ix <= BAKED_SEG_X; ix++) {
      bakedHeights[rowOff + ix] = analyticalTerrainHeightAt(bakedStartX + ix * BAKED_STEP, wz);
    }
  }
  bindTerrainGrid(TERRAIN_WORLD_W, TERRAIN_WORLD_D, BAKED_SEG_X, BAKED_SEG_Z, bakedHeights);

  // Spawn backed into Stall 4 (east-most free stall, clear of the keeper's cottage) of the Lighthouse parking lot
  const spawnX = LIGHTHOUSE_PARKING.x - 11.5 + 2.3 + 4 * 4.6;
  const spawnZ = 8.6;
  const spawnHeading = 0;
  const spawnSurface = getDriveSurface(spawnX, spawnZ, LIGHTHOUSE_Y);

  const findNearestRoadPoint = (x: number, z: number) => {
    let bestDistSq = Infinity;
    let best: RoadSample | null = null;
    for (let r = 0; r < roads.length; r++) {
      const road = roads[r];
      // Prefer drivable main roads (never drop player on harbor pier edge)
      const samples = road.samples;
      for (let i = 0; i < samples.length; i++) {
        const s = samples[i];
        const dx = s.x - x;
        const dz = s.z - z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          best = s;
        }
      }
    }
    if (!best) {
      return {
        x: spawnX,
        y: spawnSurface.y,
        z: spawnZ,
        heading: spawnHeading,
      };
    }
    return {
      x: best.x,
      y: best.y + 0.14,
      z: best.z,
      heading: Math.atan2(-best.tx, -best.tz),
    };
  };

  return {
    roads,
    junctions,
    crosswalks,
    stopLines,
    mainHighway,
    roundaboutRoad,
    southBridgeSamples,
    northViaductSamples,
    tunnel: NORTH_TUNNEL,
    serviceStations: SERVICE_STATIONS,
    coastlines,
    cityZones,
    spawnPoint: {
      x: spawnX,
      y: spawnSurface.y,
      z: spawnZ,
      heading: spawnHeading,
    },
    terrainHeightAt,
    rawLandHeightAt: computeRawLandHeight,
    getDriveSurface,
    getTerrainNormal,
    isInsidePlayableLand,
    bindTerrainGrid,
    hasTerrainGrid,
    findNearestRoadPoint,
  };
}
