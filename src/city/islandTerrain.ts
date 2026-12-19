import * as THREE from 'three';
import { Point2D, RoadKind } from './types';

export const ISLAND_HALF_X = 1080;
export const ISLAND_HALF_Z = 520;
export const WATER_LEVEL = 0;

// Broad, natural coastal mountain with gentle slopes & panoramic eastern summit overlook
export const MOUNTAIN_PEAK = { x: -515, z: -58, y: 44.0, label: 'Gipfel' };
export const SUMMIT_TURNAROUND_R = 19.2;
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
  coastlines: Point2D[][];
  cityZones: Point2D[][];
  spawnPoint: { x: number; y: number; z: number; heading: number };
  terrainHeightAt: (x: number, z: number) => number;
  rawLandHeightAt: (x: number, z: number) => number;
  getDriveSurface: (x: number, z: number, prevY?: number) => DriveSurface;
  getTerrainNormal: (x: number, z: number) => THREE.Vector3;
  isInsidePlayableLand: (x: number, z: number) => boolean;
  bindTerrainGrid: (w: number, d: number, segX: number, segZ: number, heights: Float32Array) => void;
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
];

function plateauInfluence(x: number, z: number, p: PlateauRect): number {
  const dx = x < p.minX ? p.minX - x : x > p.maxX ? x - p.maxX : 0;
  const dz = z < p.minZ ? p.minZ - z : z > p.maxZ ? z - p.maxZ : 0;
  const dist = Math.hypot(dx, dz);
  return 1 - smoothstep(0, p.feather, dist);
}

function computeRawLandHeight(x: number, z: number): number {
  const wx = x + Math.sin(z * 0.0068 + 0.5) * 34 + Math.cos(z * 0.015 - 0.3) * 14;
  const wz = z + Math.cos(x * 0.0062 - 0.4) * 28 + Math.sin(x * 0.014 + 0.9) * 12;

  const westHead = lobe(wx, wz, -605, -24, 385, 315, -0.14);
  const westSouth = lobe(wx, wz, -495, 130, 345, 225, 0.18);
  const westTip = lobe(wx, wz, -855, -35, 175, 185, 0.3);
  const midBasin = lobe(wx, wz, -38, 16, 365, 295, 0.06);
  const cityNorth = lobe(wx, wz, 28, -148, 285, 168, -0.08);
  const harborShoulder = lobe(wx, wz, 118, 118, 235, 175, -0.08);
  const mainMask = Math.max(westHead, westSouth, westTip, midBasin, cityNorth, harborShoulder);

  const eastCore = lobe(wx, wz, 750, 0, 275, 260, 0.12);
  const eastNorth = lobe(wx, wz, 642, -148, 188, 152, -0.15);
  const eastSouth = lobe(wx, wz, 645, 132, 188, 148, 0.15);
  const eastTip = lobe(wx, wz, 894, -4, 158, 168, 0);
  const eastMask = Math.max(eastCore, eastNorth, eastSouth, eastTip);

  const bayCenter = 418 + Math.sin(z * 0.01 + 0.5) * 24;
  const bayWidth = 126 + Math.cos(z * 0.0085) * 16;
  const bayCut = 1 - smoothstep(bayWidth * 0.44, bayWidth, Math.abs(x - bayCenter));

  const coveSouth = lobe(x, z, -295, 315, 110, 82, -0.18) * 0.58;
  const eastCove = lobe(x, z, 730, -280, 102, 72, 0.18) * 0.5;

  const landMask = clamp(
    Math.max(mainMask, eastMask) - bayCut * 1.2 - coveSouth - eastCove,
    0,
    1
  );

  const nCoast = (fbm(x * 0.0042 + 11.4, z * 0.0042 + 6.7, 4) - 0.5) * 0.18;
  const shaped = landMask + nCoast * smoothstep(0.06, 0.45, landMask);

  if (shaped < 0.08) {
    return -10.5 + shaped * 48;
  }

  let h = -8.0 + smoothstep(0.08, 0.42, shaped) * 12.6;

  const hillNoise = fbm(x * 0.0045 + 3.1, z * 0.0045 + 9.4, 3);
  h += (hillNoise - 0.38) * 4.2 * smoothstep(0.28, 0.72, shaped);

  const dxPeak = x - MOUNTAIN_PEAK.x;
  // Drop the East face tighter so the city skyline, harbor & bay bridges open up panoramically from the summit!
  const peakScaleX = dxPeak > 0 ? 0.88 : 1.32;
  const peakDist = Math.hypot(dxPeak / peakScaleX, (z - MOUNTAIN_PEAK.z) / 1.05);
  const peakBump = Math.exp(-(peakDist * peakDist) / (230 * 230)) * 40.5;
  const ridgeWestDist = Math.hypot((x - -720) / 1.25, (z - 40) / 1.1);
  const ridgeWest = Math.exp(-(ridgeWestDist * ridgeWestDist) / (215 * 215)) * 16.5;

  const summitFlat = 1 - smoothstep(26, 60, peakDist);
  h += (peakBump + ridgeWest) * smoothstep(0.22, 0.58, shaped);
  h = h * (1 - summitFlat * 0.94) + MOUNTAIN_PEAK.y * (summitFlat * 0.94);

  // Subtle rolling meadow behind the village/lighthouse headland (kept off the flat plateau!)
  for (const p of FLAT_PLATEAUS) {
    const w = plateauInfluence(x, z, p);
    if (w > 0) {
      h = h * (1 - w * 0.98) + p.y * (w * 0.98);
    }
  }

  if (bayCut > 0.45) {
    h = Math.min(h, -4.0 - bayCut * 6.0);
  }

  if (bayCut < 0.25 && shaped > 0.42) {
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
  bridgeCheck?: (x: number, z: number) => 'bridge' | 'viaduct' | null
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
    const isBridge = bKind !== null;
    const effKind: RoadKind = bKind ?? kind;
    const y = isBridge ? p.y : Math.max(3.6, p.y);
    const needsCliffRail = !isBridge && kind === 'mountain' && y > 13.5;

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
  private cellSize = 36;
  private buckets = new Map<number, SpatialBucket[]>();

  constructor(roads: RoadDefinition[]) {
    for (let r = 0; r < roads.length; r++) {
      const road = roads[r];
      const pad = road.kind === 'mountain' ? 48 : 34;
      for (let i = 0; i < road.samples.length; i++) {
        const s = road.samples[i];
        const minCx = Math.floor((s.x - road.width - pad) / this.cellSize);
        const maxCx = Math.floor((s.x + road.width + pad) / this.cellSize);
        const minCz = Math.floor((s.z - road.width - pad) / this.cellSize);
        const maxCz = Math.floor((s.z + road.width + pad) / this.cellSize);
        for (let cx = minCx; cx <= maxCx; cx++) {
          for (let cz = minCz; cz <= maxCz; cz++) {
            const key = (cx + 500) * 1000 + (cz + 500);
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
    return this.buckets.get((cx + 500) * 1000 + (cz + 500));
  }
}

function extractCoastlines(rawHeight: (x: number, z: number) => number): Point2D[][] {
  const sampleOutline = (cx: number, cz: number, maxR: number, steps: number): Point2D[] => {
    const pts: Point2D[] = [];
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const dx = Math.cos(a);
      const dz = Math.sin(a);
      let r = 0;
      for (let d = maxR; d >= 10; d -= 8) {
        const px = cx + dx * d;
        const pz = cz + dz * d;
        if (cx < 250 && px > 348) continue;
        if (cx > 500 && px < 488) continue;
        if (rawHeight(px, pz) > 0.1) {
          r = d;
          break;
        }
      }
      pts.push({ x: cx + dx * r, z: cz + dz * r });
    }
    return pts;
  };

  return [
    sampleOutline(-265, 8, 720, 96),
    sampleOutline(725, -14, 300, 52),
  ];
}

export function createIslandModel(): IslandModel {
  // --- 1. Coastal Highway Loop ---
  const mainHighwayWaypoints: RawWaypoint[] = [
    { x: -332, z: 162, y: CITY_Y },
    { x: -275, z: 162, y: CITY_Y }, // Mountain road inland T-junction
    { x: -195, z: 162, y: CITY_Y },
    { x: -110, z: 162, y: CITY_Y },
    { x: -20, z: 162, y: CITY_Y },
    { x: 64, z: 162, y: CITY_Y },
    { x: 144, z: 162, y: CITY_Y },
    { x: 195, z: 152, y: CITY_Y + 0.15 },
    { x: 238, z: 118, y: 5.3 },
    { x: 278, z: 82, y: 7.4 },
    { x: 348, z: 76, y: 15.6 },
    { x: 418, z: 76, y: 19.6 },
    { x: 488, z: 76, y: 15.4 },
    { x: 556, z: 76, y: 7.5 },
    { x: 606, z: 116, y: VILLAGE_Y },
    { x: 656, z: 146, y: VILLAGE_Y },
    { x: VILLAGE_CENTER_X, z: 146, y: VILLAGE_Y }, // East village south T-junction
    { x: 774, z: 146, y: VILLAGE_Y },
    { x: 868, z: 108, y: VILLAGE_Y },
    { x: 924, z: 0, y: VILLAGE_Y },
    { x: 868, z: -110, y: VILLAGE_Y },
    { x: 774, z: -152, y: VILLAGE_Y },
    { x: VILLAGE_CENTER_X, z: -152, y: VILLAGE_Y }, // East village north T-junction
    { x: 656, z: -152, y: VILLAGE_Y },
    { x: 608, z: -134, y: 6.2 },
    { x: 556, z: -124, y: 7.0 },
    { x: 486, z: -122, y: 10.6 },
    { x: 418, z: -122, y: 11.4 },
    { x: 350, z: -122, y: 10.4 },
    { x: 280, z: -122, y: 6.8 },
    { x: 195, z: -156, y: CITY_Y + 0.15 },
    { x: 144, z: -164, y: CITY_Y },
    { x: 64, z: -164, y: CITY_Y },
    { x: -20, z: -164, y: CITY_Y },
    { x: -92, z: -164, y: CITY_Y },
    { x: -162, z: -164, y: CITY_Y },
    { x: -225, z: -166, y: CITY_Y + 0.15 },
    { x: -325, z: -188, y: 5.2 },
    { x: -535, z: -232, y: 5.8 },
    { x: -745, z: -192, y: 6.2 },
    { x: -876, z: -68, y: 6.0 },
    { x: -845, z: 82, y: 5.4 },
    { x: -702, z: 192, y: 5.0 },
    { x: -512, z: 204, y: 4.8 },
    { x: -392, z: 174, y: CITY_Y },
  ];

  const mainHighway = sampleRoadSpline(
    'coastal_highway',
    'highway',
    15.5,
    true,
    mainHighwayWaypoints,
    6.0,
    (x, z) => {
      if (z > 0 && x > 268 && x < 562) return 'bridge';
      if (z < 0 && x > 274 && x < 562) return 'viaduct';
      return null;
    }
  );

  // Enforce razor-straight flat stretches across all T-junction zones so roads always meet at exact 90°!
  for (const s of mainHighway.samples) {
    if (s.z > 140 && s.x >= -312 && s.x <= 156) {
      s.z = 162;
      s.y = CITY_Y;
      s.tx = 1;
      s.ty = 0;
      s.tz = 0;
      s.rx = 0;
      s.rz = 1;
    } else if (s.z < -140 && s.x >= -176 && s.x <= 156) {
      s.z = -164;
      s.y = CITY_Y;
      s.tx = -1;
      s.ty = 0;
      s.tz = 0;
      s.rx = 0;
      s.rz = -1;
    } else if (s.z > 125 && s.x >= 668 && s.x <= 758) {
      s.z = 146;
      s.y = VILLAGE_Y;
      s.tx = 1;
      s.ty = 0;
      s.tz = 0;
      s.rx = 0;
      s.rz = 1;
    } else if (s.z < -125 && s.x >= 668 && s.x <= 758) {
      s.z = -152;
      s.y = VILLAGE_Y;
      s.tx = -1;
      s.ty = 0;
      s.tz = 0;
      s.rx = 0;
      s.rz = -1;
    }
  }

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

  // --- 4. Scenic Inland Mountain Road (branches straight NORTH off SW Coastal Highway — ZERO overlap, >= 80m clearance everywhere!) ---
  const mountainRoad = sampleRoadSpline(
    'mountain_pass',
    'mountain',
    11.0,
    false,
    [
      { x: -275, z: 154.5, y: CITY_Y },
      { x: -275, z: 138, y: CITY_Y }, // Straight flat entry apron aligned strictly with mtn_entry!
      { x: -275, z: 118, y: 5.4 },
      { x: -282, z: 58, y: 8.6 },
      { x: -318, z: -22, y: 12.8 },
      { x: -382, z: -98, y: 17.6 },
      { x: -476, z: -138, y: 22.8 },
      { x: -578, z: -126, y: 27.6 },
      { x: -648, z: -62, y: 32.4 },
      { x: -644, z: 24, y: 36.6 },
      { x: -586, z: 54, y: 40.4 },
      { x: -532, z: 8, y: 42.6 },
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

  addHighwayTee('mtn_entry', -275, 162, CITY_Y, 1, 0, 15.5, 0, -1, mountainRoad.width, 7.5, 'stop');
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
    return { y, nx: -dhdx / len, ny: 1 / len, nz: -dhdz / len };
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

    const cands = spatial.queryCandidates(x, z);
    if (cands && cands.length > 0) {
      for (let i = 0; i < cands.length; i++) {
        const c = cands[i];
        const s = roads[c.roadIdx].samples[c.sampleIdx];
        if (s.isBridge) continue;
        const dist = Math.hypot(x - s.x, z - s.z);
        const innerR = s.width * 0.5 + 3.6;
        const outerR = s.kind === 'mountain' ? s.width * 0.5 + 34.0 : s.width * 0.5 + 20.0;
        if (dist < outerR) {
          const w = 1 - smoothstep(innerR, outerR, dist);
          // Let flat plateaus dominate inside their flat core (avoiding tiny bumps next to village/city curbs)
          const effectiveW = s.kind === 'mountain' ? w : Math.max(w, plateauW);
          if (effectiveW > bestWeight && (s.kind === 'mountain' || plateauW < 0.92)) {
            bestWeight = w;
            bestTargetY = s.y - 0.34;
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

  const getTerrainNormal = (x: number, z: number): THREE.Vector3 => {
    const gridSample = sampleGridHeightAndNormal(x, z);
    if (gridSample) {
      return new THREE.Vector3(gridSample.nx, gridSample.ny, gridSample.nz);
    }
    const eps = 2.0;
    const hL = analyticalTerrainHeightAt(x - eps, z);
    const hR = analyticalTerrainHeightAt(x + eps, z);
    const hD = analyticalTerrainHeightAt(x, z - eps);
    const hU = analyticalTerrainHeightAt(x, z + eps);
    return new THREE.Vector3(hL - hR, 2 * eps, hD - hU).normalize();
  };

  const getDriveSurface = (x: number, z: number, prevY = CITY_Y): DriveSurface => {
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
          // Height guard prevents snapping vertically onto a bridge OR higher mountain switchback from below!
          if ((s.isBridge || s.kind === 'mountain') && prevY < s.y - 5.5 && prevY > -2.0) continue;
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

  const spawnX = -20;
  const spawnZ = 128;
  const spawnSurface = getDriveSurface(spawnX, spawnZ, CITY_Y);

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
        heading: 0,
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
    coastlines,
    cityZones,
    spawnPoint: {
      x: spawnX,
      y: spawnSurface.y,
      z: spawnZ,
      heading: 0,
    },
    terrainHeightAt,
    rawLandHeightAt: computeRawLandHeight,
    getDriveSurface,
    getTerrainNormal,
    isInsidePlayableLand,
    bindTerrainGrid,
    findNearestRoadPoint,
  };
}
