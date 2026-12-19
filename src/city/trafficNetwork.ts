import {
  AIRPORT_CENTER,
  CITY_Y,
  IslandModel,
  LIGHTHOUSE_PARKING,
  LIGHTHOUSE_STREET_Z,
  LIGHTHOUSE_Y,
  ROUNDABOUT_CENTER,
  ROUNDABOUT_INNER_R,
  ROUNDABOUT_OUTER_R,
  VILLAGE_CENTER_X,
  VILLAGE_ROAD_W,
  VILLAGE_Y,
} from './islandTerrain';

export interface LaneSample {
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
  rx: number;
  rz: number;
  s: number;
}

export type TurnKind = 'straight' | 'left' | 'right' | 'park' | 'exit_rb';

export interface EdgeOutgoing {
  edgeId: string;
  turn: TurnKind;
  weight: number;
}

export interface TrafficSignalStop {
  axis: 'ns' | 'ew';
  stopS: number;
  nodeId: string;
}

export type EdgeKind =
  | 'highway'
  | 'city'
  | 'roundabout'
  | 'village'
  | 'lighthouse'
  | 'airport'
  | 'turn'
  | 'lot_turn';

export interface ControlSignStop {
  kind: 'stop' | 'yield';
  stopS: number;
  nodeId: string;
}

export interface RoadEdge {
  id: string;
  fromNode: string;
  toNode: string;
  kind: EdgeKind;
  samples: LaneSample[];
  length: number;
  speedLimit: number;
  width: number;
  /** Offset from road centerline (used to compute opposite-lane overtaking target) */
  laneOffset: number;
  /** Whether overtaking into the oncoming lane is permitted on this segment */
  canOvertake: boolean;
  /** Whether this edge is part of the outer coastal highway loop (for the tractor!) */
  isHighwayLoop: boolean;
  /** Optional ID of the opposing-direction edge on the same road */
  oppositeEdgeId: string | null;
  /** Optional next highway edge in the same driving direction (for curved lookahead) */
  nextHighwayEdgeId?: string | null;
  /** Optional traffic light stop line at the end of this edge */
  signalStop: TrafficSignalStop | null;
  /** Optional STOP or YIELD (Vorfahrt gewähren) sign matched from island.stopLines */
  controlSign?: ControlSignStop | null;
  /** Outgoing transitions from this edge's end */
  outgoing: EdgeOutgoing[];
  /** Hint for vehicles arriving at the Lighthouse parking lot */
  isLotEntry?: boolean;
  /** Hint for vehicles approaching the roundabout ring */
  isRoundaboutRing?: boolean;
  /** Optional exit blinker trigger distance before the end */
  preExitBlinker?: 'right' | 'left';
}

export interface ParkingStall {
  index: number;
  /** Center position of the parked car */
  x: number;
  y: number;
  z: number;
  /** Point in the driving aisle directly in front of the stall */
  aisleX: number;
  aisleZ: number;
  /** Heading when parked nose-in facing south toward wheel stop */
  headingRad: number;
}

export interface TrafficNetwork {
  edges: Map<string, RoadEdge>;
  edgeList: RoadEdge[];
  parkingStalls: ParkingStall[];
  lotEntryEdgeId: string;
  lotExitEdgeId: string;
  highwayCwStartId: string;
  highwayCcwStartId: string;
}

function finalizeSamples(raw: Array<{ x: number; y: number; z: number }>): {
  samples: LaneSample[];
  length: number;
} {
  const n = raw.length;
  const samples: LaneSample[] = [];
  let s = 0;

  for (let i = 0; i < n; i++) {
    const p = raw[i];
    if (i > 0) {
      const prev = raw[i - 1];
      s += Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z);
    }
    const p0 = raw[Math.max(0, i - 1)];
    const p1 = raw[Math.min(n - 1, i + 1)];
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const dz = p1.z - p0.z;
    const len = Math.hypot(dx, dy, dz) || 1;
    const tx = dx / len;
    const ty = dy / len;
    const tz = dz / len;
    const hLen = Math.hypot(tx, tz) || 1;
    const rx = -tz / hLen;
    const rz = tx / hLen;
    samples.push({ x: p.x, y: p.y, z: p.z, tx, ty, tz, rx, rz, s });
  }

  return { samples, length: Math.max(0.01, s) };
}

function sampleStraight(
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  step = 4.0
): { samples: LaneSample[]; length: number } {
  const dist = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
  const count = Math.max(2, Math.round(dist / step) + 1);
  const raw: Array<{ x: number; y: number; z: number }> = [];
  for (let i = 0; i < count; i++) {
    const f = i / (count - 1);
    raw.push({
      x: x0 + (x1 - x0) * f,
      y: y0 + (y1 - y0) * f,
      z: z0 + (z1 - z0) * f,
    });
  }
  return finalizeSamples(raw);
}

function sampleQuadBezier(
  ax: number,
  ay: number,
  az: number,
  cx: number,
  cy: number,
  cz: number,
  bx: number,
  by: number,
  bz: number,
  step = 2.0
): { samples: LaneSample[]; length: number } {
  const approxLen =
    Math.hypot(cx - ax, cz - az) + Math.hypot(bx - cx, bz - cz);
  const count = Math.max(6, Math.round(approxLen / step) + 1);
  const raw: Array<{ x: number; y: number; z: number }> = [];
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const omt = 1 - t;
    raw.push({
      x: omt * omt * ax + 2 * omt * t * cx + t * t * bx,
      y: omt * omt * ay + 2 * omt * t * cy + t * t * by,
      z: omt * omt * az + 2 * omt * t * cz + t * t * bz,
    });
  }
  return finalizeSamples(raw);
}

function sampleArc(
  cx: number,
  cz: number,
  y: number,
  radius: number,
  aStart: number,
  aEnd: number,
  step = 2.2
): { samples: LaneSample[]; length: number } {
  const arcLen = Math.abs(aEnd - aStart) * radius;
  const count = Math.max(6, Math.round(arcLen / step) + 1);
  const raw: Array<{ x: number; y: number; z: number }> = [];
  for (let i = 0; i < count; i++) {
    const f = i / (count - 1);
    const a = aStart + (aEnd - aStart) * f;
    raw.push({
      x: cx + Math.cos(a) * radius,
      y,
      z: cz + Math.sin(a) * radius,
    });
  }
  return finalizeSamples(raw);
}

/** Intersect two 2D lines P + t*dP and Q + u*dQ for smooth corner control points */
function intersectLines2D(
  px: number,
  pz: number,
  pdx: number,
  pdz: number,
  qx: number,
  qz: number,
  qdx: number,
  qdz: number
): { x: number; z: number } {
  const det = pdx * qdz - pdz * qdx;
  if (Math.abs(det) < 0.01) {
    return { x: (px + qx) * 0.5, z: (pz + qz) * 0.5 };
  }
  const dx = qx - px;
  const dz = qz - pz;
  const t = (dx * qdz - dz * qdx) / det;
  // Clamp wild tangents safely near midpoint
  if (t < -4 || t > 40) {
    return { x: (px + qx) * 0.5, z: (pz + qz) * 0.5 };
  }
  return { x: px + pdx * t, z: pz + pdz * t };
}

/** Helper to classify turn direction between incoming and outgoing XZ unit tangents */
function classifyTurn(
  inTx: number,
  inTz: number,
  outTx: number,
  outTz: number
): TurnKind {
  const dot = inTx * outTx + inTz * outTz;
  if (dot > 0.72) return 'straight';
  // In XZ where right = (-tz, tx): positive dot(right, out) => turning RIGHT
  const rx = -inTz;
  const rz = inTx;
  return rx * outTx + rz * outTz >= 0 ? 'right' : 'left';
}

const SIGNALIZED_NODES = new Set([
  'c_-92_18',
  'c_64_18',
  'c_-20_92',
  'c_-20_-84',
]);

interface NodePos {
  id: string;
  x: number;
  y: number;
  z: number;
}

export function buildTrafficNetwork(island: IslandModel): TrafficNetwork {
  const edges = new Map<string, RoadEdge>();
  const edgeList: RoadEdge[] = [];

  const registerEdge = (edge: RoadEdge) => {
    edges.set(edge.id, edge);
    edgeList.push(edge);
  };

  // --- 1. Exact Highway Loop Anchor Nodes ---
  const hwSamples = island.mainHighway.samples;
  const hwN = hwSamples.length;
  const hwW = island.mainHighway.width; // 15.5
  const hwLaneOff = 3.8;

  const findNearestHwIdx = (tx: number, tz: number): number => {
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < hwN; i++) {
      const s = hwSamples[i];
      const d = Math.hypot(s.x - tx, s.z - tz);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  };

  // Build ordered highway loop nodes (following mainHighway.samples forward direction: dir = +1)
  const hwNodeDefs: Array<{ id: string; x: number; z: number; crossW: number }> = [
    { id: 'c_-162_162', x: -162, z: 162, crossW: 11.5 },
    { id: 'c_-92_162', x: -92, z: 162, crossW: 11.0 },
    { id: 'c_-20_162', x: -20, z: 162, crossW: 12.5 },
    { id: 'c_64_162', x: 64, z: 162, crossW: 11.0 },
    { id: 'c_144_162', x: 144, z: 162, crossW: 11.5 },
    { id: 'v_712_146', x: VILLAGE_CENTER_X, z: 146, crossW: VILLAGE_ROAD_W },
    { id: 'v_712_-152', x: VILLAGE_CENTER_X, z: -152, crossW: VILLAGE_ROAD_W },
    { id: 'c_144_-164', x: 144, z: -164, crossW: 11.5 },
    { id: 'c_64_-164', x: 64, z: -164, crossW: 11.0 },
    { id: 'c_-20_-164', x: -20, z: -164, crossW: 12.5 },
    { id: 'c_-92_-164', x: -92, z: -164, crossW: 11.0 },
    { id: 'c_-162_-164', x: -162, z: -164, crossW: 11.5 },
  ];

  // Compute cumulative arc length along mainHighway.samples
  const hwS: number[] = new Array(hwN);
  hwS[0] = 0;
  for (let i = 1; i < hwN; i++) {
    hwS[i] =
      hwS[i - 1] +
      Math.hypot(
        hwSamples[i].x - hwSamples[i - 1].x,
        hwSamples[i].y - hwSamples[i - 1].y,
        hwSamples[i].z - hwSamples[i - 1].z
      );
  }
  const hwTotalLen =
    hwS[hwN - 1] +
    Math.hypot(
      hwSamples[0].x - hwSamples[hwN - 1].x,
      hwSamples[0].y - hwSamples[hwN - 1].y,
      hwSamples[0].z - hwSamples[hwN - 1].z
    );

  const sampleHwCenter = (arcS: number) => {
    const sMod = ((arcS % hwTotalLen) + hwTotalLen) % hwTotalLen;
    // Linear search over ~500 points (done only once at world init)
    let idx = hwN - 1;
    for (let i = 0; i < hwN - 1; i++) {
      if (sMod >= hwS[i] && sMod < hwS[i + 1]) {
        idx = i;
        break;
      }
    }
    const i1 = (idx + 1) % hwN;
    const s0 = hwS[idx];
    const s1 = idx === hwN - 1 ? hwTotalLen : hwS[i1];
    const f = Math.max(0, Math.min(1, (sMod - s0) / Math.max(0.001, s1 - s0)));
    const a = hwSamples[idx];
    const b = hwSamples[i1];
    const tx = a.tx + (b.tx - a.tx) * f;
    const ty = a.ty + (b.ty - a.ty) * f;
    const tz = a.tz + (b.tz - a.tz) * f;
    const hLen = Math.hypot(tx, tz) || 1;
    return {
      x: a.x + (b.x - a.x) * f,
      y: a.y + (b.y - a.y) * f,
      z: a.z + (b.z - a.z) * f,
      tx,
      ty,
      tz,
      rx: -tz / hLen,
      rz: tx / hLen,
    };
  };

  const buildHwSegment = (
    id: string,
    fromNode: string,
    toNode: string,
    sStart: number,
    sEnd: number,
    dir: 1 | -1,
    oppositeId: string,
    canOvertake: boolean
  ) => {
    const span =
      dir === 1
        ? ((sEnd - sStart) % hwTotalLen + hwTotalLen) % hwTotalLen
        : ((sStart - sEnd) % hwTotalLen + hwTotalLen) % hwTotalLen;
    const step = 6.0;
    const count = Math.max(6, Math.round(span / step) + 1);
    const raw: Array<{ x: number; y: number; z: number }> = [];
    for (let i = 0; i < count; i++) {
      const f = i / (count - 1);
      const curS = dir === 1 ? sStart + f * span : sStart - f * span;
      const p = sampleHwCenter(curS);
      // Right vector when travelling in `dir`
      const rx = dir === 1 ? p.rx : -p.rx;
      const rz = dir === 1 ? p.rz : -p.rz;
      raw.push({
        x: p.x + rx * hwLaneOff,
        y: p.y + 0.05,
        z: p.z + rz * hwLaneOff,
      });
    }
    const { samples, length } = finalizeSamples(raw);
    registerEdge({
      id,
      fromNode,
      toNode,
      kind: 'highway',
      samples,
      length,
      speedLimit: 26,
      width: hwW,
      laneOffset: hwLaneOff,
      canOvertake,
      isHighwayLoop: true,
      oppositeEdgeId: oppositeId,
      signalStop: null,
      outgoing: [],
    });
  };

  const hwAnchorS = hwNodeDefs.map((nd) => hwS[findNearestHwIdx(nd.x, nd.z)]);
  for (let i = 0; i < hwNodeDefs.length; i++) {
    const nextIdx = (i + 1) % hwNodeDefs.length;
    const a = hwNodeDefs[i];
    const b = hwNodeDefs[nextIdx];
    const trimA = a.crossW * 0.5 + 3.2;
    const trimB = b.crossW * 0.5 + 3.2;
    const sA = hwAnchorS[i] + trimA;
    const sB = hwAnchorS[nextIdx] - trimB;
    const span = ((sB - sA) % hwTotalLen + hwTotalLen) % hwTotalLen;
    const canOver = span > 55; // Overtake only on clear long highway stretches (not short city blocks)

    const fwdId = `hw_cw_${a.id}__${b.id}`;
    const revId = `hw_ccw_${b.id}__${a.id}`;
    buildHwSegment(fwdId, a.id, b.id, sA, sB, 1, revId, canOver);
    buildHwSegment(revId, b.id, a.id, sB, sA, -1, fwdId, canOver);
  }

  // --- 2. City Grid Bidirectional Straight Edges ---
  const addBiStraightEdge = (
    idPrefix: string,
    a: NodePos,
    b: NodePos,
    trimA: number,
    trimB: number,
    width: number,
    laneOffset: number,
    kind: EdgeKind,
    speedLimit: number,
    canOvertake: boolean
  ) => {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const fullDist = Math.hypot(dx, dz);
    if (fullDist <= trimA + trimB + 2) return;
    const fx = dx / fullDist;
    const fz = dz / fullDist;
    const rx = -fz;
    const rz = fx;

    const p0x = a.x + fx * trimA;
    const p0z = a.z + fz * trimA;
    const p1x = b.x - fx * trimB;
    const p1z = b.z - fz * trimB;

    const fwdId = `${idPrefix}_${a.id}__${b.id}`;
    const revId = `${idPrefix}_${b.id}__${a.id}`;
    const axis: 'ns' | 'ew' = Math.abs(fz) > Math.abs(fx) ? 'ns' : 'ew';

    const makeEdge = (
      id: string,
      fromId: string,
      toId: string,
      sx: number,
      sz: number,
      sy: number,
      ex: number,
      ez: number,
      ey: number,
      oppId: string
    ) => {
      const { samples, length } = sampleStraight(sx, sy, sz, ex, ey, ez, 4.0);
      const isSig = SIGNALIZED_NODES.has(toId);
      registerEdge({
        id,
        fromNode: fromId,
        toNode: toId,
        kind,
        samples,
        length,
        speedLimit,
        width,
        laneOffset,
        canOvertake: canOvertake && length > 52,
        isHighwayLoop: false,
        oppositeEdgeId: oppId,
        signalStop: isSig
          ? { axis, stopS: Math.max(0.5, length - 0.8), nodeId: toId }
          : null,
        outgoing: [],
      });
    };

    makeEdge(
      fwdId,
      a.id,
      b.id,
      p0x + rx * laneOffset,
      p0z + rz * laneOffset,
      a.y + 0.05,
      p1x + rx * laneOffset,
      p1z + rz * laneOffset,
      b.y + 0.05,
      revId
    );
    makeEdge(
      revId,
      b.id,
      a.id,
      p1x - rx * laneOffset,
      p1z - rz * laneOffset,
      b.y + 0.05,
      p0x - rx * laneOffset,
      p0z - rz * laneOffset,
      a.y + 0.05,
      fwdId
    );
  };

  // City nodes map
  const nodeMap = new Map<string, NodePos>();
  const addNode = (id: string, x: number, y: number, z: number) => {
    const n = { id, x, y, z };
    nodeMap.set(id, n);
    return n;
  };

  const xs = [-162, -92, -20, 64, 144] as const;
  const zs = [162, 92, 18, -84, -164] as const;
  const nsW: Record<number, number> = {
    [-162]: 11.5,
    [-92]: 11.0,
    [-20]: 12.5,
    [64]: 11.0,
    [144]: 11.5,
  };
  const ewW: Record<number, number> = {
    [162]: 15.5,
    [92]: 11.0,
    [18]: 11.5,
    [-84]: 11.0,
    [-164]: 15.5,
  };

  for (const x of xs) {
    for (const z of zs) {
      if (x === -20 && z === 18) continue; // Roundabout replaces (-20, 18)
      addNode(`c_${x}_${z}`, x, CITY_Y, z);
    }
  }

  // Roundabout virtual ring nodes (at OUTER radius + small apron for super clean approaches)
  const rcX = ROUNDABOUT_CENTER.x;
  const rcZ = ROUNDABOUT_CENTER.z;
  const rbRingR = (ROUNDABOUT_INNER_R + ROUNDABOUT_OUTER_R) * 0.5; // 17.6
  const rbApproachTrim = ROUNDABOUT_OUTER_R + 4.4; // 28.4

  const rbS = addNode('rb_s', rcX, CITY_Y, rcZ + rbApproachTrim);
  const rbE = addNode('rb_e', rcX + rbApproachTrim, CITY_Y, rcZ);
  const rbN = addNode('rb_n', rcX, CITY_Y, rcZ - rbApproachTrim);
  const rbW = addNode('rb_w', rcX - rbApproachTrim, CITY_Y, rcZ);

  const trimForCity = (nodeId: string, crossWidth: number): number => {
    if (SIGNALIZED_NODES.has(nodeId)) return crossWidth * 0.5 + 4.8; // stop cleanly behind crosswalk
    if (nodeId.startsWith('rb_')) return 0; // already placed at rbApproachTrim
    return crossWidth * 0.5 + 3.0;
  };

  // N-S City Streets
  for (const x of xs) {
    const w = nsW[x];
    const lo = w * 0.245;
    if (x === -20) {
      const a0 = nodeMap.get('c_-20_162')!;
      const a1 = nodeMap.get('c_-20_92')!;
      const a3 = nodeMap.get('c_-20_-84')!;
      const a4 = nodeMap.get('c_-20_-164')!;
      addBiStraightEdge('st', a0, a1, ewW[162] * 0.5 + 3.2, trimForCity(a1.id, ewW[92]), w, lo, 'city', 14.5, false);
      addBiStraightEdge('st', a1, rbS, trimForCity(a1.id, ewW[92]), 0, w, lo, 'city', 12.5, false);
      addBiStraightEdge('st', rbN, a3, 0, trimForCity(a3.id, ewW[-84]), w, lo, 'city', 13.5, false);
      addBiStraightEdge('st', a3, a4, trimForCity(a3.id, ewW[-84]), ewW[-164] * 0.5 + 3.2, w, lo, 'city', 14.5, false);
    } else {
      for (let zi = 0; zi < zs.length - 1; zi++) {
        const a = nodeMap.get(`c_${x}_${zs[zi]}`)!;
        const b = nodeMap.get(`c_${x}_${zs[zi + 1]}`)!;
        addBiStraightEdge(
          'st',
          a,
          b,
          trimForCity(a.id, ewW[zs[zi]]),
          trimForCity(b.id, ewW[zs[zi + 1]]),
          w,
          lo,
          'city',
          14.0,
          false
        );
      }
    }
  }

  // E-W Inner City Streets (South Blvd & North Blvd already handled by highway loop!)
  for (const z of [92, 18, -84]) {
    const w = ewW[z];
    const lo = w * 0.245;
    if (z === 18) {
      const a0 = nodeMap.get('c_-162_18')!;
      const a1 = nodeMap.get('c_-92_18')!;
      const a3 = nodeMap.get('c_64_18')!;
      const a4 = nodeMap.get('c_144_18')!;
      addBiStraightEdge('st', a0, a1, trimForCity(a0.id, nsW[-162]), trimForCity(a1.id, nsW[-92]), w, lo, 'city', 13.5, false);
      addBiStraightEdge('st', a1, rbW, trimForCity(a1.id, nsW[-92]), 0, w, lo, 'city', 12.0, false);
      addBiStraightEdge('st', rbE, a3, 0, trimForCity(a3.id, nsW[64]), w, lo, 'city', 12.5, false);
      addBiStraightEdge('st', a3, a4, trimForCity(a3.id, nsW[64]), trimForCity(a4.id, nsW[144]), w, lo, 'city', 13.5, false);
    } else {
      for (let xi = 0; xi < xs.length - 1; xi++) {
        const a = nodeMap.get(`c_${xs[xi]}_${z}`)!;
        const b = nodeMap.get(`c_${xs[xi + 1]}_${z}`)!;
        addBiStraightEdge(
          'st',
          a,
          b,
          trimForCity(a.id, nsW[xs[xi]]),
          trimForCity(b.id, nsW[xs[xi + 1]]),
          w,
          lo,
          'city',
          14.0,
          false
        );
      }
    }
  }

  // --- 3. East Coastal Village & Lighthouse Street ---
  const vSouth = addNode('v_712_146', VILLAGE_CENTER_X, VILLAGE_Y, 146);
  const vMid = addNode('v_712_0', VILLAGE_CENTER_X, VILLAGE_Y, LIGHTHOUSE_STREET_Z);
  const vNorth = addNode('v_712_-152', VILLAGE_CENTER_X, VILLAGE_Y, -152);
  const lhLotX = LIGHTHOUSE_PARKING.x - 16; // 808
  const lhEntry = addNode('lh_lot', lhLotX, LIGHTHOUSE_Y, LIGHTHOUSE_STREET_Z);

  const vLo = VILLAGE_ROAD_W * 0.245; // 2.45
  addBiStraightEdge('vl', vSouth, vMid, hwW * 0.5 + 3.2, VILLAGE_ROAD_W * 0.5 + 3.0, VILLAGE_ROAD_W, vLo, 'village', 12.0, false);
  addBiStraightEdge('vl', vMid, vNorth, VILLAGE_ROAD_W * 0.5 + 3.0, hwW * 0.5 + 3.2, VILLAGE_ROAD_W, vLo, 'village', 12.0, false);
  addBiStraightEdge('lh', vMid, lhEntry, VILLAGE_ROAD_W * 0.5 + 3.0, 0, VILLAGE_ROAD_W, vLo, 'lighthouse', 10.0, false);

  const lotEntryEdgeId = 'lh_v_712_0__lh_lot';
  const lotExitEdgeId = 'lh_lh_lot__v_712_0';
  const entryEdge = edges.get(lotEntryEdgeId);
  if (entryEdge) entryEdge.isLotEntry = true;

  // --- 3b. Northeast Forest Airport Road (c_144_-164 <-> Terminal Forecourt) ---
  const airportRoadDef = island.roads.find((r) => r.id === 'airport_road');
  const airportInEdgeId = 'ap_c_144_-164__ap_forecourt';
  const airportOutEdgeId = 'ap_ap_forecourt__c_144_-164';
  if (airportRoadDef && airportRoadDef.samples.length > 4) {
    const trimStartDist = hwW * 0.5 + 3.2; // 10.95m North of (144, -164)
    const apLo = 2.55;
    const rawCenter = airportRoadDef.samples.filter(
      (sp) => Math.hypot(sp.x - 144, sp.z - -164) >= trimStartDist
    );
    if (rawCenter.length >= 2) {
      const fwdPts = rawCenter.map((sp) => ({
        x: sp.x + sp.rx * apLo,
        y: sp.y + 0.05,
        z: sp.z + sp.rz * apLo,
      }));
      const revPts = rawCenter
        .slice()
        .reverse()
        .map((sp) => ({
          x: sp.x - sp.rx * apLo,
          y: sp.y + 0.05,
          z: sp.z - sp.rz * apLo,
        }));
      const fwdGeom = finalizeSamples(fwdPts);
      const revGeom = finalizeSamples(revPts);

      // Smooth C1 forecourt turnaround loop directly in front of Terminal West canopy
      const endIn = fwdGeom.samples[fwdGeom.samples.length - 1];
      const startOut = revGeom.samples[0];
      const midZ = (endIn.z + startOut.z) * 0.5;
      const halfSpanZ = Math.max(1.8, (endIn.z - startOut.z) * 0.5);
      const loopRx = 11.0;
      const turnPts: Array<{ x: number; y: number; z: number }> = [];
      const steps = 16;
      for (let i = 0; i <= steps; i++) {
        const f = i / steps;
        const a = Math.PI * 0.5 - f * Math.PI;
        turnPts.push({
          x: endIn.x + Math.cos(a) * loopRx,
          y: AIRPORT_CENTER.y + 0.05,
          z: midZ + Math.sin(a) * halfSpanZ,
        });
      }
      const turnGeom = finalizeSamples(turnPts);
      const apTurnId = 'ap_forecourt_loop';

      registerEdge({
        id: airportInEdgeId,
        fromNode: 'c_144_-164',
        toNode: 'ap_forecourt',
        kind: 'airport',
        samples: fwdGeom.samples,
        length: fwdGeom.length,
        speedLimit: 15.0,
        width: 10.4,
        laneOffset: apLo,
        canOvertake: false,
        isHighwayLoop: false,
        oppositeEdgeId: airportOutEdgeId,
        signalStop: null,
        outgoing: [{ edgeId: apTurnId, turn: 'left', weight: 1 }],
      });

      registerEdge({
        id: apTurnId,
        fromNode: 'ap_forecourt',
        toNode: 'ap_forecourt',
        kind: 'turn',
        samples: turnGeom.samples,
        length: turnGeom.length,
        speedLimit: 6.8,
        width: 10.4,
        laneOffset: 0,
        canOvertake: false,
        isHighwayLoop: false,
        oppositeEdgeId: null,
        signalStop: null,
        outgoing: [{ edgeId: airportOutEdgeId, turn: 'straight', weight: 1 }],
      });

      registerEdge({
        id: airportOutEdgeId,
        fromNode: 'ap_forecourt',
        toNode: 'c_144_-164',
        kind: 'airport',
        samples: revGeom.samples,
        length: revGeom.length,
        speedLimit: 15.0,
        width: 10.4,
        laneOffset: apLo,
        canOvertake: false,
        isHighwayLoop: false,
        oppositeEdgeId: airportInEdgeId,
        signalStop: null,
        outgoing: [],
      });
    }
  }

  // --- 4. Connect All Regular Intersections & T-Junctions with Smooth Quadratic Bézier Curves ---
  const regularNodes = new Set<string>();
  for (const e of edgeList) {
    if (!e.fromNode.startsWith('rb_') && e.fromNode !== 'lh_lot' && e.fromNode !== 'ap_forecourt') {
      regularNodes.add(e.fromNode);
    }
    if (!e.toNode.startsWith('rb_') && e.toNode !== 'lh_lot' && e.toNode !== 'ap_forecourt') {
      regularNodes.add(e.toNode);
    }
  }

  for (const nodeId of regularNodes) {
    const incoming = edgeList.filter((e) => e.toNode === nodeId);
    const outgoing = edgeList.filter((e) => e.fromNode === nodeId);
    for (const inE of incoming) {
      const a = inE.samples[inE.samples.length - 1];
      for (const outE of outgoing) {
        // Never allow immediate U-turn back onto exact opposite edge
        if (inE.oppositeEdgeId === outE.id) continue;
        // Safety: prevent tiny accidental reverse loop
        const b = outE.samples[0];
        const turn = classifyTurn(a.tx, a.tz, b.tx, b.tz);
        const turnId = `trn_${inE.id}__${outE.id}`;

        let geom: { samples: LaneSample[]; length: number };
        if (turn === 'straight') {
          geom = sampleStraight(a.x, a.y, a.z, b.x, b.y, b.z, 2.5);
        } else {
          const cp = intersectLines2D(a.x, a.z, a.tx, a.tz, b.x, b.z, b.tx, b.tz);
          geom = sampleQuadBezier(a.x, a.y, a.z, cp.x, (a.y + b.y) * 0.5, cp.z, b.x, b.y, b.z, 1.8);
        }

        const isHwThrough = inE.isHighwayLoop && outE.isHighwayLoop;
        const speedLim = isHwThrough
          ? 24
          : turn === 'straight'
            ? Math.min(inE.speedLimit, outE.speedLimit)
            : 8.5;

        registerEdge({
          id: turnId,
          fromNode: nodeId,
          toNode: nodeId,
          kind: 'turn',
          samples: geom.samples,
          length: geom.length,
          speedLimit: speedLim,
          width: Math.min(inE.width, outE.width),
          laneOffset: 0,
          canOvertake: false,
          isHighwayLoop: isHwThrough,
          oppositeEdgeId: null,
          signalStop: null,
          outgoing: [{ edgeId: outE.id, turn: 'straight', weight: 1 }],
        });

        // Balanced weights so traffic explores the whole island naturally!
        let weight = 1.0;
        if (isHwThrough) weight = 4.2;
        else if (outE.id === lotEntryEdgeId) weight = 2.6; // invite plenty of cars into the village parking lot!
        else if (outE.id === airportInEdgeId) weight = 1.4;
        else if (inE.kind === 'village' && outE.kind === 'village') weight = 2.2;
        else if (inE.kind === 'city' && outE.kind === 'city' && turn === 'straight') weight = 2.4;
        else if (inE.kind === 'highway' && outE.kind === 'village') weight = 1.8;
        else if (inE.kind === 'highway' && outE.kind === 'city') weight = 0.85;
        else if (outE.id === 'st_c_-20_92__rb_s' || outE.id === 'st_c_-92_18__rb_w') weight = 1.4;

        inE.outgoing.push({
          edgeId: turnId,
          turn: outE.id === lotEntryEdgeId ? 'park' : turn,
          weight,
        });
      }
    }
  }

  // --- 5. Central Roundabout CCW Ring & Smooth Entry/Exit Curves ---
  // Angles in XZ where +X=0, +Z=+PI/2 (South), -Z=-PI/2 (North), PI (West)
  // Counter-clockwise means DECREASING angle!
  const rbQuads: Array<{
    key: string;
    angle: number;
    inEdge: RoadEdge | undefined;
    outEdge: RoadEdge | undefined;
  }> = [
    {
      key: 's',
      angle: Math.PI / 2,
      inEdge: edges.get('st_c_-20_92__rb_s'),
      outEdge: edges.get('st_rb_s__c_-20_92'),
    },
    {
      key: 'e',
      angle: 0,
      inEdge: edges.get('st_c_64_18__rb_e'),
      outEdge: edges.get('st_rb_e__c_64_18'),
    },
    {
      key: 'n',
      angle: -Math.PI / 2,
      inEdge: edges.get('st_c_-20_-84__rb_n'),
      outEdge: edges.get('st_rb_n__c_-20_-84'),
    },
    {
      key: 'w',
      angle: Math.PI,
      inEdge: edges.get('st_c_-92_18__rb_w'),
      outEdge: edges.get('st_rb_w__c_-92_18'),
    },
  ];

  // 4 CCW ring arcs connecting split-offset entry/exit points around the circle
  const arcOffset = 0.24; // radians offset past exact cardinal axis for silky entry/exit merges
  for (let i = 0; i < 4; i++) {
    const cur = rbQuads[i];
    const nxt = rbQuads[(i + 1) % 4];
    const aEnter = cur.angle - arcOffset;
    const aExitNext = nxt.angle + arcOffset;
    // Ensure CCW decrease across -PI / PI seam
    let aEnd = aExitNext;
    while (aEnd > aEnter) aEnd -= Math.PI * 2;

    const ringId = `rb_ring_${cur.key}_${nxt.key}`;
    const ringGeom = sampleArc(rcX, rcZ, CITY_Y + 0.05, rbRingR, aEnter, aEnd, 1.8);
    registerEdge({
      id: ringId,
      fromNode: `rb_${cur.key}`,
      toNode: `rb_${nxt.key}`,
      kind: 'roundabout',
      samples: ringGeom.samples,
      length: ringGeom.length,
      speedLimit: 10.0,
      width: 12.8,
      laneOffset: 0,
      canOvertake: false,
      isHighwayLoop: false,
      oppositeEdgeId: null,
      signalStop: null,
      isRoundaboutRing: true,
      outgoing: [],
    });

    // Small bridge arc connecting nxt's exit-tangent point to nxt's entry-tangent point (keeps cars circling)
    const aNxtEnter = nxt.angle - arcOffset;
    let aContEnd = aNxtEnter;
    while (aContEnd > aEnd) aContEnd -= Math.PI * 2;
    const stayId = `rb_stay_${nxt.key}`;
    const stayGeom = sampleArc(rcX, rcZ, CITY_Y + 0.05, rbRingR, aEnd, aContEnd, 1.6);
    registerEdge({
      id: stayId,
      fromNode: `rb_${nxt.key}`,
      toNode: `rb_${nxt.key}`,
      kind: 'roundabout',
      samples: stayGeom.samples,
      length: stayGeom.length,
      speedLimit: 10.0,
      width: 12.8,
      laneOffset: 0,
      canOvertake: false,
      isHighwayLoop: false,
      oppositeEdgeId: null,
      signalStop: null,
      isRoundaboutRing: true,
      outgoing: [{ edgeId: `rb_ring_${nxt.key}_${rbQuads[(i + 2) % 4].key}`, turn: 'straight', weight: 1 }],
    });

    // Smooth entry curve from cur.inEdge -> ringId start
    if (cur.inEdge) {
      const aPt = cur.inEdge.samples[cur.inEdge.samples.length - 1];
      const bPt = ringGeom.samples[0];
      const cp = intersectLines2D(aPt.x, aPt.z, aPt.tx, aPt.tz, bPt.x, bPt.z, bPt.tx, bPt.tz);
      const entId = `rb_ent_${cur.key}`;
      const entGeom = sampleQuadBezier(aPt.x, aPt.y, aPt.z, cp.x, CITY_Y + 0.05, cp.z, bPt.x, bPt.y, bPt.z, 1.6);
      registerEdge({
        id: entId,
        fromNode: `rb_${cur.key}`,
        toNode: `rb_${cur.key}`,
        kind: 'turn',
        samples: entGeom.samples,
        length: entGeom.length,
        speedLimit: 9.0,
        width: 11.5,
        laneOffset: 0,
        canOvertake: false,
        isHighwayLoop: false,
        oppositeEdgeId: null,
        signalStop: null,
        outgoing: [{ edgeId: ringId, turn: 'straight', weight: 1 }],
      });
      cur.inEdge.outgoing.push({ edgeId: entId, turn: 'straight', weight: 1 });
    }

    // Smooth exit curve from ringId end -> nxt.outEdge start
    if (nxt.outEdge) {
      const aPt = ringGeom.samples[ringGeom.samples.length - 1];
      const bPt = nxt.outEdge.samples[0];
      const cp = intersectLines2D(aPt.x, aPt.z, aPt.tx, aPt.tz, bPt.x, bPt.z, bPt.tx, bPt.tz);
      const exId = `rb_ex_${nxt.key}`;
      const exGeom = sampleQuadBezier(aPt.x, aPt.y, aPt.z, cp.x, CITY_Y + 0.05, cp.z, bPt.x, bPt.y, bPt.z, 1.6);
      registerEdge({
        id: exId,
        fromNode: `rb_${nxt.key}`,
        toNode: `rb_${nxt.key}`,
        kind: 'turn',
        samples: exGeom.samples,
        length: exGeom.length,
        speedLimit: 9.5,
        width: 11.5,
        laneOffset: 0,
        canOvertake: false,
        isHighwayLoop: false,
        oppositeEdgeId: null,
        signalStop: null,
        outgoing: [{ edgeId: nxt.outEdge.id, turn: 'straight', weight: 1 }],
      });
      const ringEdge = edges.get(ringId)!;
      ringEdge.outgoing.push(
        { edgeId: stayId, turn: 'straight', weight: 1.5 },
        { edgeId: exId, turn: 'exit_rb', weight: 1.4 }
      );
    }
  }

  // --- 6. Exact Lighthouse Village Parking Lot Stalls ---
  // Matches architectureBuilder.ts:
  // pkX = 824, pkZ = 0, pkW = 32, pkD = 26 -> stalls along South edge facing South toward wooden stops at z=11.7
  // lines: sx = 812.5 + i * 4.6 -> centers at 814.8, 819.4, 824.0, 828.6, 833.2
  const parkingStalls: ParkingStall[] = [];
  for (let i = 0; i < 5; i++) {
    const sx = LIGHTHOUSE_PARKING.x - 11.5 + 2.3 + i * 4.6;
    parkingStalls.push({
      index: i,
      x: sx,
      y: LIGHTHOUSE_Y + 0.055,
      z: 8.6, // nose faces south (+Z) cleanly behind wheel stop at z=11.7
      aisleX: sx,
      aisleZ: 1.4,
      headingRad: Math.PI, // Car forward is -Z; PI faces +Z (south)
    });
  }

  // Note: we leave lhEntry's outgoing empty on purpose because traffic.ts drives
  // the dedicated parking lot state machine (pull into free stall, or U-turn when full!)

  // --- 7. Match Real Island Stop Lines / STOP & YIELD Signs onto Incoming Edges ---
  for (const sl of island.stopLines) {
    const inX = -sl.outX;
    const inZ = -sl.outZ;
    // Right-lane center point of the exact painted stop line
    const rx = -inZ;
    const rz = inX;
    const barX = sl.x + rx * (sl.roadWidth * 0.25);
    const barZ = sl.z + rz * (sl.roadWidth * 0.25);

    let bestEdge: RoadEdge | null = null;
    let bestDist = Infinity;
    for (const e of edgeList) {
      if (e.kind === 'turn' || e.kind === 'roundabout' || e.kind === 'highway') continue;
      if (e.signalStop) continue;
      const endPt = e.samples[e.samples.length - 1];
      const dot = endPt.tx * inX + endPt.tz * inZ;
      if (dot < 0.8) continue;
      const d = Math.hypot(endPt.x - barX, endPt.z - barZ);
      if (d < 16 && d < bestDist) {
        bestDist = d;
        bestEdge = e;
      }
    }

    if (bestEdge) {
      // Project stop line onto edge arc-length so vehicles stop right behind the painted bar!
      const endPt = bestEdge.samples[bestEdge.samples.length - 1];
      const alongFromEnd = (barX - endPt.x) * endPt.tx + (barZ - endPt.z) * endPt.tz;
      const stopS = Math.max(
        1.0,
        Math.min(bestEdge.length - 0.1, bestEdge.length + alongFromEnd - 0.9)
      );
      bestEdge.controlSign = {
        kind: sl.signKind ?? 'stop',
        stopS,
        nodeId: bestEdge.toNode,
      };
    }
  }

  // --- 8. Link Consecutive Highway Loop Edges for Curved Oncoming Lookahead ---
  for (let i = 0; i < hwNodeDefs.length; i++) {
    const prevIdx = (i - 1 + hwNodeDefs.length) % hwNodeDefs.length;
    const nextIdx = (i + 1) % hwNodeDefs.length;
    const next2Idx = (i + 2) % hwNodeDefs.length;
    const cwCur = edges.get(`hw_cw_${hwNodeDefs[i].id}__${hwNodeDefs[nextIdx].id}`);
    const cwNext = edges.get(`hw_cw_${hwNodeDefs[nextIdx].id}__${hwNodeDefs[next2Idx].id}`);
    if (cwCur && cwNext) cwCur.nextHighwayEdgeId = cwNext.id;

    const ccwCur = edges.get(`hw_ccw_${hwNodeDefs[nextIdx].id}__${hwNodeDefs[i].id}`);
    const ccwNext = edges.get(`hw_ccw_${hwNodeDefs[i].id}__${hwNodeDefs[prevIdx].id}`);
    if (ccwCur && ccwNext) ccwCur.nextHighwayEdgeId = ccwNext.id;
  }

  const highwayCwStartId = 'hw_cw_c_-162_162__c_-92_162';
  const highwayCcwStartId = 'hw_ccw_c_-92_162__c_-162_162';

  return {
    edges,
    edgeList,
    parkingStalls,
    lotEntryEdgeId,
    lotExitEdgeId,
    highwayCwStartId,
    highwayCcwStartId,
  };
}
