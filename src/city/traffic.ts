import * as THREE from 'three';
import { IslandModel, LIGHTHOUSE_PARKING, LIGHTHOUSE_Y } from './islandTerrain';
import { createSeededRandom, pick, randRange } from './random';
import { getTrafficLightPhases } from './roadFurniture';
import { CityTextureAtlas } from './textures';
import {
  buildNpcCarModel,
  buildTractorModel,
  buildTruckModel,
  BuiltVehicleModel,
  createSharedTrafficAssets,
  VehicleArchetype,
} from './trafficModels';
import {
  buildTrafficNetwork,
  EdgeOutgoing,
  RoadEdge,
  TrafficNetwork,
} from './trafficNetwork';
import { NpcAudioSource } from './audio';
import { updateConformingLocalPatch } from './groundLightProjection';
import { TrafficDensity, TrafficLane } from './types';

type BlinkerState = 'none' | 'left' | 'right' | 'hazard';
type OvertakeState = 'none' | 'announcing' | 'moving_out' | 'passing' | 'moving_in';
type ParkState =
  | 'driving'
  | 'entering_lot'
  | 'parking_in'
  | 'parked'
  | 'backing_out'
  | 'exiting_lot'
  | 'lot_uturn';

type VehicleKind = 'car' | 'tractor' | 'truck';

interface TrafficVehicle {
  id: number;
  kind: VehicleKind;
  archetype: VehicleArchetype;
  model: BuiltVehicleModel;
  edge: RoadEdge;
  /** Arc-length position (meters) along current edge */
  s: number;
  /** Planned outgoing transition at the end of current edge */
  plannedOut: EdgeOutgoing | null;
  /** Individual driver speed multiplier (some faster, some slower!) */
  speedFactor: number;
  speed: number;
  braking: boolean;
  blinker: BlinkerState;
  /** Lateral offset from lane center (0 = own lane, -2*laneOffset = oncoming lane for overtaking) */
  lateralOffset: number;
  steerVisual: number;
  wheelSpin: number;
  /** World-space cached pose (zero-GC reads for AI & collision) */
  x: number;
  y: number;
  z: number;
  fx: number;
  fz: number;
  rx: number;
  rz: number;
  headingRad: number;
  /** Overtaking state machine */
  overtakeState: OvertakeState;
  overtakeTargetId: number;
  overtakeTargetIsPlayer: boolean;
  overtakeTimer: number;
  overtakeCooldown: number;
  overtakePhase: number;
  overtakeLatStart: number;
  overtakeLatTarget: number;
  latVelSmoothed: number;
  /** Horn & player-blocking state */
  hornPitch: number;
  hornCooldown: number;
  highBeamFlashTimer: number;
  playerBlockTimer: number;
  /** Stop sign / yield sign hold state */
  stopHoldTimer: number;
  stopClearedEdgeId: string;
  yieldWaitTimer: number;
  /** Deadlock watchdog timer for out-of-sight recycling */
  stuckTimer: number;
  /** Parking lot state machine */
  parkState: ParkState;
  parkStallIdx: number;
  parkTimer: number;
  parkProgress: number;
  /** Tractor articulated trailer state */
  trailerX: number;
  trailerY: number;
  trailerZ: number;
  trailerHeadingRad: number;
  /** Cached pose for conforming headlight road patch */
  hlLastX: number;
  hlLastY: number;
  hlLastZ: number;
  hlLastH: number;
}

export interface TrafficSystem {
  group: THREE.Group;
  update: (
    dt: number,
    elapsed: number,
    playerX: number,
    playerY: number,
    playerZ: number,
    playerVx?: number,
    playerVz?: number
  ) => void;
  setLightsIntensity: (on: boolean) => void;
  setDensity: (density: TrafficDensity) => void;
  checkCollision: (
    carX: number,
    carY: number,
    carZ: number,
    radius: number
  ) => { hit: boolean; pushX: number; pushZ: number };
  getAudibleVehicles: (
    playerX: number,
    playerY: number,
    playerZ: number,
    playerVx: number,
    playerVz: number,
    rightX: number,
    rightZ: number,
    out: NpcAudioSource[]
  ) => void;
  getMapDots: () => Array<{ x: number; z: number }>;
  dispose: () => void;
}

const CAR_PALETTE = [
  0x2c3e50, // Slate blue
  0x8b95a5, // Silver
  0xdbe2e8, // Pearl white
  0x7a2b34, // Bordeaux
  0x1f4f4b, // Forest teal
  0x4a5568, // Graphite
  0xb88f4a, // Champagne gold
  0x2e5e8a, // Steel blue
  0xc45c2c, // Terracotta
  0x363b42, // Charcoal
];

const ARCHETYPE_WEIGHTS: Array<{
  type: Exclude<VehicleArchetype, 'tractor' | 'truck'>;
  weight: number;
  speedRange: [number, number];
}> = [
  { type: 'sedan', weight: 34, speedRange: [0.92, 1.12] },
  { type: 'compact', weight: 22, speedRange: [0.78, 0.96] },
  { type: 'coupe', weight: 18, speedRange: [1.2, 1.38] },
  { type: 'suv', weight: 16, speedRange: [0.85, 1.05] },
  { type: 'van', weight: 10, speedRange: [0.68, 0.84] },
];

const TRUCK_PALETTE = [
  0x1e4e79, // Freight blue
  0x9a342c, // Cargo crimson
  0xd98a1e, // Logistics amber
  0x265947, // Nordic pine
];

// Reusable zero-GC math helpers
const _fwd = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _carUp = new THREE.Vector3();
const _right = new THREE.Vector3();
const _negFwd = new THREE.Vector3();
const _rot = new THREE.Matrix4();

function sampleEdgeAt(
  edge: RoadEdge,
  s: number
): {
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
  rx: number;
  rz: number;
} {
  const samples = edge.samples;
  const n = samples.length;
  if (s <= 0) return samples[0];
  if (s >= edge.length) return samples[n - 1];

  // Binary search on monotonic s
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].s <= s) lo = mid;
    else hi = mid;
  }
  const a = samples[lo];
  const b = samples[hi];
  const span = Math.max(0.0001, b.s - a.s);
  const f = (s - a.s) / span;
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
}

function chooseNextOut(
  edge: RoadEdge,
  rng: () => number,
  kind: VehicleKind,
  network: TrafficNetwork
): EdgeOutgoing | null {
  const outs = edge.outgoing;
  if (outs.length === 0) return null;
  if (kind === 'tractor') {
    // Tractor stays strictly on the scenic outer coastal highway loop forever!
    for (const o of outs) {
      const target = network.edges.get(o.edgeId);
      if (target && target.isHighwayLoop) return o;
    }
    return outs[0];
  }

  // LKWs strongly prefer Airport Boulevard, Highway Cargo Loop & wider Harbor/East avenues, and skip tight lighthouse parking stalls
  let totalW = 0;
  const weights: number[] = [];
  for (const o of outs) {
    let w = o.weight;
    if (kind === 'truck') {
      const turnEdge = network.edges.get(o.edgeId);
      const nextOutId = turnEdge?.outgoing[0]?.edgeId ?? o.edgeId;
      if (nextOutId === network.lotEntryEdgeId) {
        w = 0;
      } else if (nextOutId === 'ap_c_144_-164__ap_forecourt') {
        w *= 8.5;
      } else if (nextOutId.includes('c_144_-164') || nextOutId.startsWith('hw_')) {
        w *= 2.4;
      } else if (turnEdge?.kind === 'turn') {
        const dest = network.edges.get(nextOutId);
        if (dest?.kind === 'village') w *= 0.25;
      }
    }
    weights.push(w);
    totalW += w;
  }
  if (totalW <= 0) return outs[0];
  let r = rng() * totalW;
  for (let i = 0; i < outs.length; i++) {
    r -= weights[i];
    if (r <= 0) return outs[i];
  }
  return outs[outs.length - 1];
}

function computeTurnSide(
  fromEdge: RoadEdge,
  out: EdgeOutgoing | null,
  network: TrafficNetwork
): 'none' | 'left' | 'right' {
  if (!out) return 'none';
  if (out.turn === 'left') return 'left';
  if (out.turn === 'right' || out.turn === 'exit_rb') return 'right';
  if (out.turn === 'park') {
    // Determine whether turning into Lighthouse Street is a left or right turn from current approach!
    const turnEdge = network.edges.get(out.edgeId);
    if (!turnEdge || turnEdge.samples.length < 2) return 'right';
    const a = fromEdge.samples[fromEdge.samples.length - 1];
    const b = turnEdge.samples[turnEdge.samples.length - 1];
    return a.rx * b.tx + a.rz * b.tz >= 0 ? 'right' : 'left';
  }
  return 'none';
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = b - a;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

export type TrafficHornStyle = 'short' | 'double' | 'long';
export type TrafficHornCallback = (
  x: number,
  y: number,
  z: number,
  style: TrafficHornStyle,
  pitch: number
) => void;

export function createTrafficSystem(
  _legacyLanes: TrafficLane[],
  atlas: CityTextureAtlas,
  lightsInitiallyOn: boolean,
  island: IslandModel,
  onHorn?: TrafficHornCallback,
  initialDensity: TrafficDensity = 'standard'
): TrafficSystem {
  let rng = createSeededRandom(2026);
  const group = new THREE.Group();
  const vehicleDisposables: Array<{ dispose: () => void }> = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    vehicleDisposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    vehicleDisposables.push(m);
    return m;
  };

  const shared = createSharedTrafficAssets(atlas, lightsInitiallyOn);
  const network = buildTrafficNetwork(island);
  // Precompute reverse highway link map so oncoming checks can walk multiple curved segments ahead!
  const prevHighwayEdge = new Map<string, RoadEdge>();
  for (const e of network.edgeList) {
    if (e.nextHighwayEdgeId) {
      prevHighwayEdge.set(e.nextHighwayEdgeId, e);
    }
  }
  const vehicles: TrafficVehicle[] = [];
  const stallReservedBy = new Array<number>(network.parkingStalls.length).fill(-1);
  let headlightsGlobalOn = lightsInitiallyOn;
  let nextId = 1;
  let currentDensity: TrafficDensity = initialDensity;
  let frameIdx = 0;
  const audioSourcePool: NpcAudioSource[] = [];
  const mapDotsPool: Array<{ x: number; z: number }> = [];

  const pickArchetype = () => {
    let total = 0;
    for (const a of ARCHETYPE_WEIGHTS) total += a.weight;
    let r = rng() * total;
    for (const a of ARCHETYPE_WEIGHTS) {
      r -= a.weight;
      if (r <= 0) return a;
    }
    return ARCHETYPE_WEIGHTS[0];
  };

  const applyPoseToMesh = (
    v: TrafficVehicle,
    px: number,
    py: number,
    pz: number,
    tx: number,
    ty: number,
    tz: number
  ) => {
    _fwd.set(tx, ty, tz).normalize();
    _right.crossVectors(_fwd, _up).normalize();
    _carUp.crossVectors(_right, _fwd).normalize();
    _negFwd.copy(_fwd).negate();
    _rot.makeBasis(_right, _carUp, _negFwd);
    v.model.group.position.set(px, py, pz);
    v.model.group.quaternion.setFromRotationMatrix(_rot);

    v.x = px;
    v.y = py;
    v.z = pz;
    v.fx = _fwd.x;
    v.fz = _fwd.z;
    v.rx = _right.x;
    v.rz = _right.z;
    // Note: heading = 0 faces -Z -> atan2(-fx, -fz)
    v.headingRad = Math.atan2(-_fwd.x, -_fwd.z);
  };

  const applyFlatPose = (v: TrafficVehicle, x: number, y: number, z: number, headingRad: number) => {
    const fx = -Math.sin(headingRad);
    const fz = -Math.cos(headingRad);
    v.x = x;
    v.y = y;
    v.z = z;
    v.fx = fx;
    v.fz = fz;
    v.rx = Math.cos(headingRad);
    v.rz = -Math.sin(headingRad);
    v.headingRad = headingRad;
    v.model.group.position.set(x, y, z);
    v.model.group.rotation.set(0, headingRad, 0);
  };

  const updateTrailerTransform = (v: TrafficVehicle, dt: number) => {
    const tg = v.model.lights.trailerGroup;
    if (!tg) return;
    // Hitch point at rear of tractor
    const hitchX = v.x - v.fx * 1.9;
    const hitchZ = v.z - v.fz * 1.9;
    const dx = hitchX - v.trailerX;
    const dz = hitchZ - v.trailerZ;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.01) {
      const desiredHeading = Math.atan2(-dx, -dz);
      v.trailerHeadingRad = lerpAngle(
        v.trailerHeadingRad,
        desiredHeading,
        1 - Math.exp(-8 * Math.max(0.016, dt))
      );
    }
    const tfx = -Math.sin(v.trailerHeadingRad);
    const tfz = -Math.cos(v.trailerHeadingRad);
    // Keep hitch pin locked accurately behind tractor drawbar (length ~3.0m)
    v.trailerX = hitchX - tfx * 3.0;
    v.trailerZ = hitchZ - tfz * 3.0;
    const surf = island.getDriveSurface(v.trailerX, v.trailerZ, v.y);
    v.trailerY = THREE.MathUtils.damp(v.trailerY, surf.y, 12, Math.max(0.016, dt));
    tg.position.set(v.trailerX, v.trailerY, v.trailerZ);
    tg.rotation.set(0, v.trailerHeadingRad, 0);

    if (v.model.lights.trailerWheels) {
      const spin = -v.wheelSpin * (v.model.wheelRadius / 0.46);
      for (const tw of v.model.lights.trailerWheels) {
        tw.rotation.x = spin;
      }
    }
  };

  const spawnOnEdge = (
    edgeId: string,
    sFrac: number,
    options?: {
      isTractor?: boolean;
      isTruck?: boolean;
      forcedArchetype?: Exclude<VehicleArchetype, 'tractor' | 'truck'>;
      forcedSpeedFactor?: number;
      forcedColor?: number;
    }
  ): TrafficVehicle | null => {
    const edge = network.edges.get(edgeId);
    if (!edge) return null;
    const isTractor = options?.isTractor ?? false;
    const isTruck = !isTractor && (options?.isTruck ?? false);
    const kind: VehicleKind = isTractor ? 'tractor' : isTruck ? 'truck' : 'car';

    let model: BuiltVehicleModel;
    let archetype: VehicleArchetype;
    let speedFactor: number;

    if (isTractor) {
      archetype = 'tractor';
      model = buildTractorModel(shared, headlightsGlobalOn, trackGeo, trackMat);
      speedFactor = 1.0;
      if (model.lights.trailerGroup) group.add(model.lights.trailerGroup);
    } else if (isTruck) {
      archetype = 'truck';
      model = buildTruckModel(
        options?.forcedColor ?? pick(rng, TRUCK_PALETTE),
        shared,
        headlightsGlobalOn,
        trackGeo,
        trackMat
      );
      speedFactor = options?.forcedSpeedFactor ?? randRange(rng, 0.78, 0.9);
    } else {
      const arch = options?.forcedArchetype
        ? ARCHETYPE_WEIGHTS.find((a) => a.type === options.forcedArchetype) ?? ARCHETYPE_WEIGHTS[0]
        : pickArchetype();
      archetype = arch.type;
      speedFactor = options?.forcedSpeedFactor ?? randRange(rng, arch.speedRange[0], arch.speedRange[1]);
      model = buildNpcCarModel(
        arch.type,
        options?.forcedColor ?? pick(rng, CAR_PALETTE),
        shared,
        headlightsGlobalOn,
        trackGeo,
        trackMat
      );
    }

    const s = Math.max(0.2, Math.min(edge.length - 0.5, edge.length * sFrac));
    const pt = sampleEdgeAt(edge, s);
    const v: TrafficVehicle = {
      id: nextId++,
      kind,
      archetype,
      model,
      edge,
      s,
      plannedOut: chooseNextOut(edge, rng, kind, network),
      speedFactor,
      speed: isTractor ? 7.6 : Math.min(edge.speedLimit * speedFactor, isTruck ? 15.5 : 18),
      braking: false,
      blinker: 'none',
      lateralOffset: 0,
      steerVisual: 0,
      wheelSpin: 0,
      x: pt.x,
      y: pt.y,
      z: pt.z,
      fx: pt.tx,
      fz: pt.tz,
      rx: pt.rx,
      rz: pt.rz,
      headingRad: Math.atan2(-pt.tx, -pt.tz),
      overtakeState: 'none',
      overtakeTargetId: -1,
      overtakeTargetIsPlayer: false,
      overtakeTimer: 0,
      overtakeCooldown: randRange(rng, 0.5, 2.5),
      overtakePhase: 0,
      overtakeLatStart: 0,
      overtakeLatTarget: 0,
      latVelSmoothed: 0,
      hornPitch: isTractor ? 0.72 : isTruck ? randRange(rng, 0.62, 0.74) : archetype === 'van' || archetype === 'suv'
        ? randRange(rng, 0.82, 0.92)
        : archetype === 'coupe' || archetype === 'compact'
          ? randRange(rng, 1.06, 1.18)
          : randRange(rng, 0.94, 1.06),
      hornCooldown: 0,
      highBeamFlashTimer: 0,
      playerBlockTimer: 0,
      stopHoldTimer: 0,
      stopClearedEdgeId: '',
      yieldWaitTimer: 0,
      stuckTimer: 0,
      parkState: 'driving',
      parkStallIdx: -1,
      parkTimer: 0,
      parkProgress: 0,
      trailerX: pt.x - pt.tx * 5.0,
      trailerY: pt.y,
      trailerZ: pt.z - pt.tz * 5.0,
      trailerHeadingRad: Math.atan2(-pt.tx, -pt.tz),
      hlLastX: Number.NaN,
      hlLastY: 0,
      hlLastZ: 0,
      hlLastH: 0,
    };

    applyPoseToMesh(v, pt.x, pt.y, pt.z, pt.tx, pt.ty, pt.tz);
    if (isTractor) {
      updateTrailerTransform(v, 0.1);
    }
    group.add(model.group);
    vehicles.push(v);
    return v;
  };

  const highwaySpawnEdges = network.edgeList
    .filter((e) => e.kind === 'highway' && e.length > 80)
    .map((e) => e.id);

  const clearVehicles = () => {
    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      group.remove(v.model.group);
      if (v.model.lights.trailerGroup) {
        group.remove(v.model.lights.trailerGroup);
      }
    }
    vehicles.length = 0;
    stallReservedBy.fill(-1);
    for (let i = 0; i < vehicleDisposables.length; i++) {
      vehicleDisposables[i].dispose();
    }
    vehicleDisposables.length = 0;
    nextId = 1;
  };

  const populateTraffic = (density: TrafficDensity) => {
    clearVehicles();
    if (density === 'none') return;

    rng = createSeededRandom(2026);

    const cfg: Record<
      Exclude<TrafficDensity, 'none'>,
      {
        tractor: boolean;
        convoy: boolean;
        preParkStalls: number[];
        highwayCars: number;
        cityCars: number;
        roundaboutCars: number;
        villageCars: number;
        extraTrucks: number;
        truckLimit: number;
        attempts: number;
        carGap: number;
      }
    > = {
      low: {
        tractor: true,
        convoy: false,
        preParkStalls: [1],
        highwayCars: 5,
        cityCars: 4,
        roundaboutCars: 1,
        villageCars: 1,
        extraTrucks: 0,
        truckLimit: 1,
        attempts: 6,
        carGap: 18,
      },
      standard: {
        tractor: true,
        convoy: true,
        preParkStalls: [1, 3],
        highwayCars: 18,
        cityCars: 12,
        roundaboutCars: 2,
        villageCars: 3,
        extraTrucks: 0,
        truckLimit: 4,
        attempts: 6,
        carGap: 17,
      },
      high: {
        tractor: true,
        convoy: true,
        preParkStalls: [1, 3],
        highwayCars: 32,
        cityCars: 22,
        roundaboutCars: 4,
        villageCars: 5,
        extraTrucks: 4,
        truckLimit: 4,
        attempts: 10,
        carGap: 15,
      },
      very_high: {
        tractor: true,
        convoy: true,
        // Keep stall 2 and player spawn stall 4 free at the lighthouse lot!
        preParkStalls: [0, 1, 3],
        highwayCars: 48,
        cityCars: 34,
        roundaboutCars: 6,
        villageCars: 7,
        extraTrucks: 10,
        truckLimit: 4,
        attempts: 12,
        carGap: 13.5,
      },
    };

    const plan = cfg[density];

    // --- 1. Spawn Hero Tractor + optional Convoy directly on the Coastal Highway ---
    if (plan.tractor) {
      spawnOnEdge('hw_cw_c_64_162__c_144_162', 0.55, { isTractor: true });
    }
    if (plan.convoy) {
      spawnOnEdge('hw_cw_c_64_162__c_144_162', 0.34, {
        forcedArchetype: 'coupe',
        forcedSpeedFactor: 1.32,
      });
      spawnOnEdge('hw_cw_c_64_162__c_144_162', 0.14, {
        forcedArchetype: 'sedan',
        forcedSpeedFactor: 1.05,
      });
    }

    // --- 2. Pre-park cars in the Lighthouse Village Parking Lot (always keeping player spawn stall 4 free!) ---
    for (const stallIdx of plan.preParkStalls) {
      const stall = network.parkingStalls[stallIdx];
      if (!stall) continue;
      const arch = pickArchetype();
      const model = buildNpcCarModel(arch.type, pick(rng, CAR_PALETTE), shared, headlightsGlobalOn, trackGeo, trackMat);
      const v: TrafficVehicle = {
        id: nextId++,
        kind: 'car',
        archetype: arch.type,
        model,
        edge: network.edges.get(network.lotExitEdgeId)!,
        s: 0,
        plannedOut: null,
        speedFactor: randRange(rng, arch.speedRange[0], arch.speedRange[1]),
        speed: 0,
        braking: false,
        blinker: 'none',
        lateralOffset: 0,
        steerVisual: 0,
        wheelSpin: 0,
        x: stall.x,
        y: stall.y,
        z: stall.z,
        fx: 0,
        fz: 1,
        rx: -1,
        rz: 0,
        headingRad: stall.headingRad,
        overtakeState: 'none',
        overtakeTargetId: -1,
        overtakeTargetIsPlayer: false,
        overtakeTimer: 0,
        overtakeCooldown: 4,
        overtakePhase: 0,
        overtakeLatStart: 0,
        overtakeLatTarget: 0,
        latVelSmoothed: 0,
        hornPitch: randRange(rng, 0.92, 1.12),
        hornCooldown: 3,
        highBeamFlashTimer: 0,
        playerBlockTimer: 0,
        stopHoldTimer: 0,
        stopClearedEdgeId: '',
        yieldWaitTimer: 0,
        stuckTimer: 0,
        parkState: 'parked',
        parkStallIdx: stallIdx,
        parkTimer: randRange(rng, 10, 26),
        parkProgress: 0,
        trailerX: 0,
        trailerY: 0,
        trailerZ: 0,
        trailerHeadingRad: 0,
        hlLastX: Number.NaN,
        hlLastY: 0,
        hlLastZ: 0,
        hlLastH: 0,
      };
      stallReservedBy[stallIdx] = v.id;
      applyFlatPose(v, stall.x, stall.y, stall.z, stall.headingRad);
      v.model.lights.hlPool.visible = false;
      group.add(model.group);
      vehicles.push(v);
    }

    // --- 3. Distribute Varied NPC Cars across Highway, City Grid, Roundabout & East Village ---

    const spawnWithClearance = (
      edgeId: string,
      preferredFrac: number,
      opts?: { isTruck?: boolean; forcedColor?: number }
    ) => {
      const edge = network.edges.get(edgeId);
      if (!edge) return;
      for (let attempt = 0; attempt < plan.attempts; attempt++) {
        const f = attempt === 0 ? preferredFrac : randRange(rng, 0.08, 0.9);
        const s = edge.length * f;
        const occupied = vehicles.some((o) => {
          if (o.edge.id !== edgeId) return false;
          const gap = Math.abs(o.s - s);
          const minSpan = o.kind === 'tractor' || opts?.isTruck ? 24 : plan.carGap;
          return gap < minSpan;
        });
        if (!occupied) {
          spawnOnEdge(edgeId, f, opts);
          return;
        }
      }
    };

    for (let i = 0; i < plan.highwayCars; i++) {
      const eid = highwaySpawnEdges[i % highwaySpawnEdges.length];
      spawnWithClearance(eid, randRange(rng, 0.12, 0.85));
    }

    const citySpawnEdges = network.edgeList
      .filter((e) => e.kind === 'city' && e.length > 26)
      .map((e) => e.id);
    for (let i = 0; i < plan.cityCars; i++) {
      const eid =
        citySpawnEdges[Math.floor((i / Math.max(1, plan.cityCars)) * citySpawnEdges.length) % citySpawnEdges.length];
      spawnWithClearance(eid, randRange(rng, 0.15, 0.72));
    }

    const roundaboutEdges = network.edgeList
      .filter((e) => e.id.startsWith('rb_ring_'))
      .map((e) => e.id);
    const coreRoundabout = ['rb_ring_s_e', 'rb_ring_n_w'];
    for (let i = 0; i < plan.roundaboutCars; i++) {
      const eid =
        i < coreRoundabout.length
          ? coreRoundabout[i]
          : roundaboutEdges[i % Math.max(1, roundaboutEdges.length)];
      if (eid) {
        if (density === 'standard') {
          spawnOnEdge(eid, 0.4);
        } else {
          spawnWithClearance(eid, i < coreRoundabout.length ? 0.4 : randRange(rng, 0.2, 0.8));
        }
      }
    }

    const baseVillageEdges = [
      'vl_v_712_146__v_712_0',
      'vl_v_712_-152__v_712_0',
      'lh_v_712_0__lh_lot',
    ];
    const allVillageEdges = network.edgeList
      .filter((e) => (e.id.startsWith('vl_') || e.id.startsWith('lh_')) && e.length > 18)
      .map((e) => e.id);
    const baseVillageFracs = [0.35, 0.55, 0.3];
    for (let i = 0; i < plan.villageCars; i++) {
      if (i < baseVillageEdges.length) {
        if (density === 'standard') {
          spawnOnEdge(baseVillageEdges[i], baseVillageFracs[i]);
        } else {
          spawnWithClearance(baseVillageEdges[i], baseVillageFracs[i]);
        }
      } else if (allVillageEdges.length > 0) {
        const eid = allVillageEdges[i % allVillageEdges.length];
        spawnWithClearance(eid, randRange(rng, 0.15, 0.82));
      }
    }

    // --- 4. Spawn Cargo LKWs running routes between Downtown / Harbor / Coastal Highway <-> Airport ---
    const coreTrucks: Array<[string, number, number]> = [
      ['ap_c_144_-164__ap_forecourt', 0.42, TRUCK_PALETTE[0]],
      ['ap_ap_forecourt__c_144_-164', 0.32, TRUCK_PALETTE[1]],
      ['hw_cw_c_144_-164__c_64_-164', 0.25, TRUCK_PALETTE[2]],
      ['hw_ccw_c_144_-164__v_712_-152', 0.72, TRUCK_PALETTE[3]],
    ];
    for (let i = 0; i < Math.min(plan.truckLimit, coreTrucks.length); i++) {
      const [eid, frac, col] = coreTrucks[i];
      spawnOnEdge(eid, frac, { isTruck: true, forcedColor: col });
    }
    for (let i = 0; i < plan.extraTrucks; i++) {
      const eid = highwaySpawnEdges[(i * 2 + 1) % Math.max(1, highwaySpawnEdges.length)];
      if (eid) {
        spawnWithClearance(eid, randRange(rng, 0.12, 0.88), {
          isTruck: true,
          forcedColor: TRUCK_PALETTE[i % TRUCK_PALETTE.length],
        });
      }
    }
  };

  populateTraffic(currentDensity);

  // Helper: find a free parking stall (checks both NPC reservations AND player's car!)
  const findFreeStall = (playerX: number, playerZ: number): number => {
    const free: number[] = [];
    for (const stall of network.parkingStalls) {
      if (stallReservedBy[stall.index] !== -1) continue;
      // Don't park on top of the player (check both distance and stall bay box!)
      if (
        Math.hypot(playerX - stall.x, playerZ - stall.z) < 4.5 ||
        (Math.abs(playerX - stall.x) < 3.1 && playerZ > 2.2 && playerZ < 12.6)
      ) {
        continue;
      }
      free.push(stall.index);
    }
    if (free.length === 0) return -1;
    return free[Math.floor(rng() * free.length)];
  };

  const advanceToNextEdge = (v: TrafficVehicle, leftover: number) => {
    const prevEdge = v.edge;
    let chosen = v.plannedOut;
    if (!chosen) {
      chosen = chooseNextOut(prevEdge, rng, v.kind, network);
    }
    if (!chosen) {
      v.s = 0;
      v.plannedOut = chooseNextOut(prevEdge, rng, v.kind, network);
      return;
    }
    const nextEdge = network.edges.get(chosen.edgeId);
    if (!nextEdge) {
      v.s = 0;
      return;
    }
    v.edge = nextEdge;
    v.s = Math.min(nextEdge.length - 0.1, Math.max(0, leftover));
    v.plannedOut = chooseNextOut(nextEdge, rng, v.kind, network);

    // If vehicle just transitioned onto a non-overtake edge, finish merging smoothly
    const keepBypass =
      v.overtakeTargetIsPlayer && nextEdge.kind !== 'turn' && nextEdge.kind !== 'roundabout';
    if (!nextEdge.canOvertake && !keepBypass && v.overtakeState !== 'none' && v.overtakeState !== 'moving_in') {
      v.overtakeState = 'moving_in';
      v.overtakePhase = 0;
      v.overtakeLatStart = v.lateralOffset;
      v.overtakeLatTarget = 0;
    }
    if (nextEdge.id !== v.stopClearedEdgeId) {
      v.stopHoldTimer = 0;
      v.yieldWaitTimer = 0;
    }
  };

  // Compute safe world-space gap to any vehicle, trailer, or player in front of `v`
  const checkObstacleAhead = (
    v: TrafficVehicle,
    playerX: number,
    playerY: number,
    playerZ: number,
    playerVx: number,
    playerVz: number
  ): {
    gap: number;
    obsSpeed: number;
    obsId: number;
    obsHalfLen: number;
    obsIsStoppedAtSignal: boolean;
    playerBlockingStop: boolean;
  } => {
    let bestGap = Infinity;
    let bestSpeed = 999;
    let bestId = -1;
    let bestHalfLen = 2.0;
    let bestStoppedSig = false;

    const myLatLane = v.lateralOffset;

    const vInRoundabout =
      v.edge.isRoundaboutRing || v.edge.id.startsWith('rb_') || v.edge.kind === 'turn';

    const testBox = (
      ox: number,
      oy: number,
      oz: number,
      ohLen: number,
      ohWid: number,
      ospeed: number,
      ofx: number,
      ofz: number,
      id: number,
      isSigStop: boolean,
      oInRoundabout = false
    ) => {
      if (Math.abs(v.y - oy) > 2.8) return;
      const dx = ox - v.x;
      const dz = oz - v.z;
      if (dx * dx + dz * dz > 72 * 72) return;
      const along = dx * v.fx + dz * v.fz;
      if (along <= 0.1 || along > 68) return;
      const latDiff = Math.abs(dx * v.rx + dz * v.rz);
      const mergeZone = vInRoundabout || oInRoundabout;
      const laneThresh =
        v.model.halfWidth + ohWid + (mergeZone && along < 16 ? 1.55 : 0.72);
      if (latDiff > laneThresh) return;
      // Ignore oncoming vehicles ONLY when strictly inside our own right lane on straights
      const headingDot = v.fx * ofx + v.fz * ofz;
      if (!mergeZone && headingDot < -0.4 && Math.abs(myLatLane) < 1.35) return;
      if (mergeZone && headingDot < -0.72) return;

      const gap = along - (v.model.halfLength + ohLen);
      if (gap < bestGap) {
        bestGap = gap;
        bestSpeed = headingDot >= 0 ? ospeed : 0;
        bestId = id;
        bestHalfLen = ohLen;
        bestStoppedSig = isSigStop;
      }
    };

    // Other NPC vehicles (world-space + same/next/planned-edge curved-road arc check so curves NEVER hide a car ahead!)
    for (const o of vehicles) {
      if (o.id === v.id) continue;
      if (o.parkState === 'parked') continue;
      const isSigStopped =
        o.speed < 0.8 && o.edge.signalStop !== null && o.edge.signalStop.stopS - o.s < 26;
      const oInRoundabout =
        o.edge.isRoundaboutRing || o.edge.id.startsWith('rb_') || o.edge.kind === 'turn';
      testBox(
        o.x,
        o.y,
        o.z,
        o.model.halfLength,
        o.model.halfWidth,
        o.speed,
        o.fx,
        o.fz,
        o.id,
        isSigStopped,
        oInRoundabout
      );

      // Arc-length backup check on same edge, next highway edge, OR planned outgoing edge (roundabout/exits/turns!)
      const sameEdgeAhead = o.edge.id === v.edge.id && o.s > v.s;
      const nextEdgeAhead =
        (v.edge.nextHighwayEdgeId !== undefined && o.edge.id === v.edge.nextHighwayEdgeId) ||
        (v.plannedOut !== null && o.edge.id === v.plannedOut.edgeId);
      if (
        (sameEdgeAhead || nextEdgeAhead) &&
        Math.abs(o.lateralOffset - v.lateralOffset) < v.model.halfWidth + o.model.halfWidth + 0.85
      ) {
        const arcAlong = sameEdgeAhead ? o.s - v.s : v.edge.length - v.s + o.s;
        if (arcAlong > 0.1 && arcAlong < 68) {
          const arcGap = arcAlong - (v.model.halfLength + o.model.halfLength);
          if (arcGap < bestGap) {
            bestGap = arcGap;
            bestSpeed = o.speed;
            bestId = o.id;
            bestHalfLen = o.model.halfLength;
            bestStoppedSig = isSigStopped;
          }
        }
      }
      if (o.kind === 'tractor' && o.model.lights.trailerGroup) {
        testBox(
          o.trailerX,
          o.trailerY,
          o.trailerZ,
          2.2,
          1.15,
          o.speed,
          -Math.sin(o.trailerHeadingRad),
          -Math.cos(o.trailerHeadingRad),
          o.id,
          isSigStopped
        );
      }
    }

    // Compute player speed & direction for generous early awareness
    const pSpeed = Math.hypot(playerVx, playerVz);
    const pfx = pSpeed > 0.5 ? playerVx / pSpeed : v.fx;
    const pfz = pSpeed > 0.5 ? playerVz / pSpeed : v.fz;

    // Dedicated extra-polite player check (wider lateral margin, longer braking zone, zero shoving!)
    // Skipped laterally ONLY when this NPC is actively steering around the stopped player with safe clearance.
    let playerBlockingStop = false;
    if (Math.abs(v.y - playerY) <= 3.0) {
      const roadPt = sampleEdgeAt(v.edge, v.s);
      const playerRoadLat = (playerX - roadPt.x) * roadPt.rx + (playerZ - roadPt.z) * roadPt.rz;
      const bypassingWithClearance =
        v.overtakeTargetIsPlayer &&
        (v.overtakeState === 'moving_out' || v.overtakeState === 'passing' || v.overtakeState === 'moving_in') &&
        Math.abs(v.lateralOffset - playerRoadLat) > v.model.halfWidth + 1.65;

      if (!bypassingWithClearance) {
        const pdx = playerX - v.x;
        const pdz = playerZ - v.z;
        const pAlong = pdx * v.fx + pdz * v.fz;
        const pLat = Math.abs(pdx * v.rx + pdz * v.rz);
        const headingDot = v.fx * pfx + v.fz * pfz;
        const passingOncoming =
          headingDot < -0.4 && pSpeed > 2.5 && Math.abs(myLatLane) < 1.5;
        // Generous stop bubble when player is stopped/slow/crossing; tighter when passing cleanly in opposite lane
        const stopBubbleLat = passingOncoming ? v.model.halfWidth + 1.45 : v.model.halfWidth + 2.35;
        if (pAlong > 0.1 && pAlong < v.model.halfLength + 9.2 && pLat < stopBubbleLat) {
          playerBlockingStop = true;
        }
        // Longer smooth anticipation zone so NPC brakes early and NEVER creeps into the player!
        const followLat = passingOncoming ? v.model.halfWidth + 1.35 : v.model.halfWidth + 2.15;
        if (pAlong > 0.1 && pAlong < 64 && pLat < followLat) {
          const gap = pAlong - (v.model.halfLength + 2.5);
          if (gap < bestGap) {
            bestGap = gap;
            bestSpeed = headingDot >= 0.2 ? pSpeed : 0;
            bestId = -999;
            bestHalfLen = 2.5;
            bestStoppedSig = false;
          }
        }
      }
    }

    return {
      gap: bestGap,
      obsSpeed: bestSpeed,
      obsId: bestId,
      obsHalfLen: bestHalfLen,
      obsIsStoppedAtSignal: bestStoppedSig,
      playerBlockingStop,
    };
  };

  // Walk road curvature ahead along current + next highway edge to forbid blind-curve overtaking!
  const isRoadStraightEnoughForOvertake = (v: TrafficVehicle, lookAheadDist = 115): boolean => {
    const startPt = sampleEdgeAt(v.edge, v.s);
    const baseTx = startPt.tx;
    const baseTz = startPt.tz;
    const step = 12;
    let walked = 0;
    let curEdge: RoadEdge | undefined = v.edge;
    let curS = v.s + step;
    while (curEdge && walked < lookAheadDist) {
      if (curS <= curEdge.length) {
        const p = sampleEdgeAt(curEdge, curS);
        const dot = p.tx * baseTx + p.tz * baseTz;
        // More than ~18 degrees curve ahead = blind curve -> NO overtaking!
        if (dot < 0.945) return false;
        curS += step;
        walked += step;
      } else {
        const carry = curS - curEdge.length;
        curEdge = curEdge.nextHighwayEdgeId
          ? network.edges.get(curEdge.nextHighwayEdgeId)
          : undefined;
        curS = carry;
      }
    }
    return true;
  };

  // Walk up to 3 chained preceding opposing edges to detect oncoming cars accurately around curves!
  const hasOncomingOnOppChain = (v: TrafficVehicle, horizonDist: number): boolean => {
    if (!v.edge.oppositeEdgeId) return false;
    const opp = network.edges.get(v.edge.oppositeEdgeId);
    if (!opp) return false;
    const myPosOnOpp = Math.max(0, Math.min(opp.length, opp.length - v.s));

    // Walk backward from `opp` (since oncoming cars travel INTO `opp` toward `s = opp.length`)
    let curEdge: RoadEdge | undefined = opp;
    let distOffset = myPosOnOpp; // distance along chain from start of `curEdge`
    for (let hop = 0; hop < 3 && curEdge; hop++) {
      const eId = curEdge.id;
      for (const o of vehicles) {
        if (o.id === v.id || o.id === v.overtakeTargetId || o.parkState === 'parked') continue;
        if (o.edge.id !== eId) continue;
        if (hop === 0) {
          // On same opposing edge: oncoming ahead has `s < myPosOnOpp`
          const distAhead = myPosOnOpp - o.s;
          if (distAhead >= -22 && distAhead <= horizonDist) return true;
        } else {
          const distAhead = distOffset + (curEdge.length - o.s);
          if (distAhead >= -20 && distAhead <= horizonDist) return true;
        }
      }
      if (hop > 0) {
        distOffset += curEdge.length;
      }
      if (distOffset > horizonDist) break;
      curEdge = prevHighwayEdge.get(eId);
    }
    return false;
  };

  // Curved-spline + world-space oncoming lane safety check so cars NEVER drive through oncoming traffic on curves!
  const isOvertakeLaneClear = (
    v: TrafficVehicle,
    leftLatOffset: number,
    playerX: number,
    playerY: number,
    playerZ: number,
    horizonDist = 180,
    ignorePlayer = false,
    allowSelfActive = false
  ): boolean => {
    // 1. Check actual curved opposing lane along `oppositeEdgeId` + up to 2 preceding opposing edges!
    if (leftLatOffset < -0.5 && hasOncomingOnOppChain(v, horizonDist)) {
      return false;
    }

    // 2. STRICT SINGLE-OVERTAKER LOCK: forbid tandem overtaking by a 2nd fast car behind an overtaker!
    if (!allowSelfActive) {
      for (const o of vehicles) {
        if (o.id === v.id || o.parkState === 'parked') continue;
        if (o.overtakeState === 'none') continue;
        const sameCorridor =
          o.edge.id === v.edge.id ||
          (v.edge.nextHighwayEdgeId !== undefined && o.edge.id === v.edge.nextHighwayEdgeId) ||
          (o.edge.nextHighwayEdgeId !== undefined && o.edge.nextHighwayEdgeId === v.edge.id);
        if (sameCorridor) {
          const dx = o.x - v.x;
          const dz = o.z - v.z;
          const along = dx * v.fx + dz * v.fz;
          if (along > -45 && along < 140) return false;
        }
      }
    }

    // 3. Also check world-space corridor (catches trailers, turning cars, AND the player car when not bypassing player!)
    const checkWorldOther = (
      ox: number,
      oy: number,
      oz: number,
      oHalfLen: number,
      oHalfW: number,
      extraAhead: number
    ) => {
      if (Math.abs(v.y - oy) > 3.5) return true;
      const dx = ox - v.x;
      const dz = oz - v.z;
      const along = dx * v.fx + dz * v.fz;
      if (along < -14 - oHalfLen || along > extraAhead + oHalfLen) return true;
      const lat = dx * v.rx + dz * v.rz;
      if (Math.abs(lat - leftLatOffset) < v.model.halfWidth + oHalfW + 2.15) {
        return false;
      }
      return true;
    };

    for (const o of vehicles) {
      if (o.id === v.id || o.id === v.overtakeTargetId || o.parkState === 'parked') continue;
      const ahead = o.fx * v.fx + o.fz * v.fz < -0.2 ? horizonDist : 65;
      if (!checkWorldOther(o.x, o.y, o.z, o.model.halfLength, o.model.halfWidth, ahead)) return false;
      if (o.kind === 'tractor' && o.model.lights.trailerGroup) {
        if (!checkWorldOther(o.trailerX, o.trailerY, o.trailerZ, 2.5, 1.3, ahead)) return false;
      }
    }
    // Never overtake into the player on the left/oncoming lane (unless specifically bypassing the stopped player!)
    if (!ignorePlayer && !checkWorldOther(playerX, playerY, playerZ, 2.8, 1.6, 165)) return false;
    return true;
  };

  // Detect imminent oncoming danger while already out in the left lane (even if curve-projected)!
  const hasImminentOncomingInPass = (
    v: TrafficVehicle,
    playerX: number,
    playerY: number,
    playerZ: number,
    playerVx: number,
    playerVz: number,
    horizonDist: number,
    ignorePlayer: boolean
  ): boolean => {
    if (hasOncomingOnOppChain(v, horizonDist)) return true;
    for (const o of vehicles) {
      if (o.id === v.id || o.id === v.overtakeTargetId || o.parkState === 'parked') continue;
      if (Math.abs(v.y - o.y) > 3.2) continue;
      if (v.fx * o.fx + v.fz * o.fz > -0.25) continue;
      const dx = o.x - v.x;
      const dz = o.z - v.z;
      const along = dx * v.fx + dz * v.fz;
      const lat = Math.abs(dx * v.rx + dz * v.rz);
      if (along > -4 && along < horizonDist && lat < v.model.halfWidth + o.model.halfWidth + 2.8) {
        return true;
      }
    }
    if (!ignorePlayer && Math.abs(v.y - playerY) <= 3.2) {
      const pSpd = Math.hypot(playerVx, playerVz);
      if (pSpd > 2.5 && (playerVx * v.fx + playerVz * v.fz) / pSpd < -0.25) {
        const pdx = playerX - v.x;
        const pdz = playerZ - v.z;
        const along = pdx * v.fx + pdz * v.fz;
        const lat = Math.abs(pdx * v.rx + pdz * v.rz);
        if (along > -4 && along < horizonDist && lat < v.model.halfWidth + 3.8) return true;
      }
    }
    return false;
  };

  const triggerHorn = (
    v: TrafficVehicle,
    style: TrafficHornStyle,
    cooldown = 4.0
  ) => {
    if (v.hornCooldown > 0) return;
    v.hornCooldown = cooldown;
    v.highBeamFlashTimer = style === 'double' ? 0.54 : style === 'long' ? 0.62 : 0.38;
    onHorn?.(v.x, v.y, v.z, style, v.hornPitch);
  };

  // Check if an intersection or turn ahead is genuinely clear of cross-traffic, oncoming cars & the player!
  const isIntersectionTurnClear = (
    v: TrafficVehicle,
    turnSide: 'none' | 'left' | 'right',
    isControlledStopOrYield: boolean,
    playerX: number,
    playerY: number,
    playerZ: number,
    playerVx: number,
    playerVz: number
  ): boolean => {
    const endPt = v.edge.samples[v.edge.samples.length - 1];
    // Approximate junction center slightly ahead of the stopped edge end
    const jx = endPt.x + endPt.tx * 9.5;
    const jz = endPt.z + endPt.tz * 9.5;
    const needCrossCheck = isControlledStopOrYield || turnSide !== 'none';
    if (!needCrossCheck) return true;

    // 1. Always give the player absolute right-of-way inside or approaching the junction!
    if (Math.abs(v.y - playerY) <= 3.2) {
      const pdx = playerX - jx;
      const pdz = playerZ - jz;
      const pDist = Math.hypot(pdx, pdz);
      if (pDist < 15.5) return false; // player is in or right next to junction!
      if (pDist < 48) {
        const pSpd = Math.hypot(playerVx, playerVz);
        if (pSpd > 2.0) {
          const toJx = -pdx / pDist;
          const toJz = -pdz / pDist;
          const closing = (playerVx * toJx + playerVz * toJz) / pSpd;
          if (closing > 0.35) return false; // player is heading into the junction!
        }
      }
    }

    // 2. Check other NPC vehicles inside the junction conflict zone or approaching with priority!
    const isMajorHighwayEntry =
      v.edge.controlSign &&
      (v.edge.toNode.endsWith('_162') ||
        v.edge.toNode.endsWith('_-164') ||
        v.edge.toNode === 'v_712_146' ||
        v.edge.toNode === 'v_712_-152');
    const crossLookDist = isMajorHighwayEntry ? 56 : 36;

    for (const o of vehicles) {
      if (o.id === v.id || o.parkState === 'parked') continue;
      if (Math.abs(v.y - o.y) > 3.0) continue;

      const checkPoint = (ox: number, oz: number, ofx: number, ofz: number, ospeed: number) => {
        const dx = ox - jx;
        const dz = oz - jz;
        const dSq = dx * dx + dz * dz;
        if (dSq >= crossLookDist * crossLookDist) return true;
        const dist = Math.sqrt(dSq);
        // Someone physically occupying the junction right now!
        if (dist < 13.5) {
          const dotMine = v.fx * ofx + v.fz * ofz;
          // Ignore cars moving identically right ahead in our own lane (already handled by car-following)
          if (dotMine > 0.7 && (ox - v.x) * v.fx + (oz - v.z) * v.fz > 0) return true;
          return false;
        }
        // Someone fast approaching on a crossing or oncoming road
        if (ospeed > 2.2) {
          const toJx = -dx / dist;
          const toJz = -dz / dist;
          const closing = ofx * toJx + ofz * toJz;
          if (closing > 0.52) {
            const headingDot = v.fx * ofx + v.fz * ofz;
            // Crossing traffic OR oncoming traffic when turning left!
            if (Math.abs(headingDot) < 0.45 && (isControlledStopOrYield || turnSide !== 'right')) {
              return false;
            }
            if (headingDot < -0.45 && turnSide === 'left' && dist < 38) {
              return false;
            }
          }
        }
        return true;
      };

      if (!checkPoint(o.x, o.z, o.fx, o.fz, o.speed)) return false;
      if (o.kind === 'tractor' && o.model.lights.trailerGroup) {
        if (
          !checkPoint(
            o.trailerX,
            o.trailerZ,
            -Math.sin(o.trailerHeadingRad),
            -Math.cos(o.trailerHeadingRad),
            o.speed
          )
        ) {
          return false;
        }
      }
    }

    return true;
  };

  // Roundabout yield check so cars entering the ring wait cleanly for cars inside & exiting (and the player!)
  const shouldYieldAtRoundabout = (
    v: TrafficVehicle,
    playerX: number,
    playerY: number,
    playerZ: number
  ): boolean => {
    const isEntering = v.edge.id.startsWith('rb_ent_');
    const isApproaching = v.edge.outgoing.some((o) => o.edgeId.startsWith('rb_ent_'));
    if (!isEntering && !isApproaching) return false;
    if (isApproaching && v.edge.length - v.s > 16.0) return false;
    if (isEntering && v.edge.length - v.s > 18.0) return false;

    const endPt = sampleEdgeAt(v.edge, v.edge.length);
    if (Math.abs(v.y - playerY) <= 3.0) {
      const pd = Math.hypot(playerX - endPt.x, playerZ - endPt.z);
      if (pd < 20.0) {
        const along = (playerX - v.x) * v.fx + (playerZ - v.z) * v.fz;
        if (along > -2 && along < 19) return true;
      }
    }
    for (const o of vehicles) {
      if (o.id === v.id || o.parkState === 'parked') continue;
      const inConflictZone =
        o.edge.isRoundaboutRing || o.edge.id.startsWith('rb_ex_');
      if (!inConflictZone) continue;
      const dxEnd = o.x - endPt.x;
      const dzEnd = o.z - endPt.z;
      if (dxEnd * dxEnd + dzEnd * dzEnd < 22.5 * 22.5) {
        // Ignore a ring car that has already safely driven far past our entry point
        const oMovingToward = -(dxEnd * o.fx + dzEnd * o.fz) > -6.5;
        if (oMovingToward) return true;
      }
      const dx = o.x - v.x;
      const dz = o.z - v.z;
      if (dx * dx + dz * dz < 17.5 * 17.5) {
        const along = dx * v.fx + dz * v.fz;
        if (along > -1 && along < 16) return true;
      }
    }
    return false;
  };

  const updateLightVisuals = (v: TrafficVehicle, blinkOn: boolean) => {
    const l = v.model.lights;
    const isParked = v.parkState === 'parked';
    const flashingHighBeam = !isParked && v.highBeamFlashTimer > 0;

    l.hlMat.color.setHex(
      flashingHighBeam
        ? 0xffffff
        : !isParked && headlightsGlobalOn
          ? 0xfff3d1
          : isParked
            ? 0x525a66
            : 0x8e96a3
    );
    l.hlPool.visible = flashingHighBeam || (!isParked && headlightsGlobalOn);

    // Individual brake light brightness!
    if (isParked) {
      l.tlMat.color.setHex(0x4a1616);
    } else if (v.braking) {
      l.tlMat.color.setHex(0xff2929);
    } else {
      l.tlMat.color.setHex(headlightsGlobalOn ? 0xb52424 : 0x5e1818);
    }

    // Crisp amber left / right / hazard blinkers!
    const leftActive = blinkOn && (v.blinker === 'left' || v.blinker === 'hazard');
    const rightActive = blinkOn && (v.blinker === 'right' || v.blinker === 'hazard');
    l.blinkerLeftMat.color.setHex(leftActive ? 0xffb300 : 0x3f2a08);
    l.blinkerRightMat.color.setHex(rightActive ? 0xffb300 : 0x3f2a08);
  };

  const isLotPathBlocked = (
    v: TrafficVehicle,
    dirSign: 1 | -1,
    lookAhead: number,
    latPad: number,
    playerX: number,
    playerY: number,
    playerZ: number
  ): boolean => {
    const mx = v.fx * dirSign;
    const mz = v.fz * dirSign;
    for (const o of vehicles) {
      if (o.id === v.id) continue;
      if (Math.abs(v.y - o.y) > 2.6) continue;
      const dx = o.x - v.x;
      const dz = o.z - v.z;
      const along = dx * mx + dz * mz;
      const lat = Math.abs(dx * v.rx + dz * v.rz);
      if (
        along > 0.15 &&
        along < v.model.halfLength + o.model.halfLength + lookAhead &&
        lat < v.model.halfWidth + o.model.halfWidth + latPad
      ) {
        return true;
      }
    }
    if (Math.abs(v.y - playerY) <= 2.8) {
      const pdx = playerX - v.x;
      const pdz = playerZ - v.z;
      const pAlong = pdx * mx + pdz * mz;
      const pLat = Math.abs(pdx * v.rx + pdz * v.rz);
      if (
        pAlong > 0.45 &&
        pAlong < v.model.halfLength + 2.2 + lookAhead &&
        pLat < v.model.halfWidth + 1.2 + latPad
      ) {
        return true;
      }
    }
    return false;
  };

  const isLotZoneOccupied = (
    excludeId: number,
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
    refY: number,
    playerX: number,
    playerY: number,
    playerZ: number,
    ignoreParked: boolean
  ): boolean => {
    if (
      Math.abs(refY - playerY) <= 2.8 &&
      playerX >= minX &&
      playerX <= maxX &&
      playerZ >= minZ &&
      playerZ <= maxZ
    ) {
      return true;
    }
    for (const o of vehicles) {
      if (o.id === excludeId) continue;
      if (ignoreParked && o.parkState === 'parked') continue;
      if (Math.abs(refY - o.y) > 2.6) continue;
      if (o.x >= minX && o.x <= maxX && o.z >= minZ && o.z <= maxZ) {
        return true;
      }
    }
    return false;
  };

  const evalParkingInPose = (
    stallX: number,
    stallZ: number,
    aisleTurnZ: number,
    inRadius: number,
    dist: number
  ): { x: number; z: number; heading: number; steer: number; inArc: boolean } => {
    const arcLen = inRadius * (Math.PI * 0.5);
    if (dist <= arcLen) {
      const u = Math.max(0, Math.min(1, dist / arcLen));
      const heading = -Math.PI * 0.5 - u * (Math.PI * 0.5);
      return {
        x: stallX - inRadius - inRadius * Math.cos(heading),
        z: aisleTurnZ + inRadius + inRadius * Math.sin(heading),
        heading,
        steer: u > 0.9 ? 0 : -0.36,
        inArc: true,
      };
    }
    const lin = dist - arcLen;
    return {
      x: stallX,
      z: Math.min(stallZ, aisleTurnZ + inRadius + lin),
      heading: Math.PI,
      steer: 0,
      inArc: false,
    };
  };

  const evalBackingOutPose = (
    stallX: number,
    stallZ: number,
    outRadius: number,
    zArcStart: number,
    straightDist: number,
    arcDist: number,
    dist: number,
    inGearPause: boolean
  ): { x: number; z: number; heading: number; steer: number } => {
    if (dist <= straightDist) {
      return {
        x: stallX,
        z: stallZ - dist,
        heading: Math.PI,
        steer: 0,
      };
    }
    const arcS = Math.min(arcDist, dist - straightDist);
    const u = Math.max(0, Math.min(1, arcS / arcDist));
    const heading = Math.PI - u * (Math.PI * 0.5);
    return {
      x: stallX + outRadius * (1 + Math.cos(heading)),
      z: zArcStart - outRadius * Math.sin(heading),
      heading,
      steer: inGearPause || u > 0.9 ? 0 : 0.4,
    };
  };

  const isFootprintClearAt = (
    v: TrafficVehicle,
    px: number,
    py: number,
    pz: number,
    heading: number,
    pad: number,
    playerX: number,
    playerY: number,
    playerZ: number
  ): boolean => {
    const fx = -Math.sin(heading);
    const fz = -Math.cos(heading);
    const vAxOffset = Math.max(0, v.model.halfLength - v.model.halfWidth * 0.72);
    const vr = v.model.halfWidth + pad;
    const vx1 = px + fx * vAxOffset;
    const vz1 = pz + fz * vAxOffset;
    const vx2 = px - fx * vAxOffset;
    const vz2 = pz - fz * vAxOffset;

    for (const o of vehicles) {
      if (o.id === v.id) continue;
      if (Math.abs(py - o.y) > 2.6) continue;
      const oAxOffset = Math.max(0, o.model.halfLength - o.model.halfWidth * 0.72);
      const minSep = vr + o.model.halfWidth;
      const minSepSq = minSep * minSep;
      const ox1 = o.x + o.fx * oAxOffset;
      const oz1 = o.z + o.fz * oAxOffset;
      const ox2 = o.x - o.fx * oAxOffset;
      const oz2 = o.z - o.fz * oAxOffset;
      if (
        (vx1 - ox1) * (vx1 - ox1) + (vz1 - oz1) * (vz1 - oz1) < minSepSq ||
        (vx1 - ox2) * (vx1 - ox2) + (vz1 - oz2) * (vz1 - oz2) < minSepSq ||
        (vx2 - ox1) * (vx2 - ox1) + (vz2 - oz1) * (vz2 - oz1) < minSepSq ||
        (vx2 - ox2) * (vx2 - ox2) + (vz2 - oz2) * (vz2 - oz2) < minSepSq
      ) {
        return false;
      }
    }

    if (Math.abs(py - playerY) <= 2.8) {
      const pMinSep = vr + 1.45;
      const pMinSepSq = pMinSep * pMinSep;
      if (
        (vx1 - playerX) * (vx1 - playerX) + (vz1 - playerZ) * (vz1 - playerZ) < pMinSepSq ||
        (vx2 - playerX) * (vx2 - playerX) + (vz2 - playerZ) * (vz2 - playerZ) < pMinSepSq
      ) {
        return false;
      }
    }
    return true;
  };

  const updateParkingLotBehavior = (
    v: TrafficVehicle,
    dt: number,
    playerX: number,
    playerY: number,
    playerZ: number,
    playerVx: number,
    _playerVz: number
  ) => {
    const pkY = LIGHTHOUSE_Y + 0.055;
    const lotEntryX = LIGHTHOUSE_PARKING.x - 16; // 808
    const aisleTurnZ = 1.6;
    const inRadius = 3.4;

    if (v.parkState === 'entering_lot') {
      const stall = network.parkingStalls[v.parkStallIdx];
      if (!stall) {
        v.parkState = 'lot_uturn';
        v.parkProgress = 0;
        return;
      }
      // If the player occupied our chosen stall before we turned in, switch to another free stall or U-turn!
      const playerInMyStall =
        Math.abs(playerY - pkY) <= 2.8 &&
        Math.abs(playerX - stall.x) < 2.9 &&
        playerZ > 2.2 &&
        playerZ < 12.6;
      if (playerInMyStall) {
        if (stallReservedBy[v.parkStallIdx] === v.id) {
          stallReservedBy[v.parkStallIdx] = -1;
        }
        const altIdx = findFreeStall(playerX, playerZ);
        if (altIdx !== -1 && network.parkingStalls[altIdx].aisleX - inRadius >= v.x - 1.5) {
          stallReservedBy[altIdx] = v.id;
          v.parkStallIdx = altIdx;
        } else {
          v.parkStallIdx = -1;
          v.parkState = 'lot_uturn';
          v.parkProgress = Math.max(0, Math.min(0.32, ((v.x - lotEntryX) / 14.5) * 0.35));
        }
        return;
      }

      const targetX = stall.aisleX - inRadius;
      const dist = Math.max(0, targetX - v.x);
      const pathBlocked =
        isLotPathBlocked(v, 1, 3.8, 0.45, playerX, playerY, playerZ) ||
        vehicles.some(
          (o) =>
            o.id !== v.id &&
            (o.parkState === 'backing_out' ||
              (o.parkState === 'parking_in' && o.x >= v.x - 2.0))
        );

      if (pathBlocked) {
        v.speed = THREE.MathUtils.damp(v.speed, 0, 12, dt);
        if (v.speed < 0.15) v.speed = 0;
        v.braking = true;
      } else {
        const targetSpeed = Math.max(2.2, Math.min(5.6, dist * 0.95 + 1.4));
        v.speed = THREE.MathUtils.damp(v.speed, targetSpeed, 5.0, dt);
        v.braking = dist < 5.0;
      }
      v.blinker = dist < 11.5 ? 'right' : 'none';
      const nextX = Math.min(targetX, v.x + v.speed * dt);
      const nextZ = v.speed > 0.1 ? THREE.MathUtils.damp(v.z, aisleTurnZ, 4.5, dt) : v.z;
      v.steerVisual = THREE.MathUtils.damp(v.steerVisual, 0, 8, dt);
      for (const p of v.model.frontSteerPivots) p.rotation.y = v.steerVisual;
      applyFlatPose(v, nextX, pkY, nextZ, -Math.PI / 2); // Heading East (+X)
      v.wheelSpin -= (v.speed / v.model.wheelRadius) * dt;
      for (const w of v.model.wheels) w.rotation.x = v.wheelSpin;
      if (nextX >= targetX - 0.05) {
        v.parkState = 'parking_in';
        v.parkProgress = 0;
      }
      return;
    }

    if (v.parkState === 'parking_in') {
      const stall = network.parkingStalls[v.parkStallIdx];
      if (!stall) {
        v.parkState = 'lot_uturn';
        v.parkProgress = 0;
        return;
      }
      const arcLen = inRadius * (Math.PI * 0.5);
      const straightIn = Math.max(0.5, stall.z - (aisleTurnZ + inRadius));
      const totalDist = arcLen + straightIn;

      // Sample strictly along the car's REAL curved path ahead (never straight-ray across neighbor stalls!)
      let blocked = false;
      for (let ahead = 0.7; ahead <= 3.1; ahead += 0.8) {
        const probeD = Math.min(totalDist, v.parkProgress + ahead);
        const probe = evalParkingInPose(stall.x, stall.z, aisleTurnZ, inRadius, probeD);
        if (
          !isFootprintClearAt(
            v,
            probe.x,
            pkY,
            probe.z,
            probe.heading,
            0.28,
            playerX,
            playerY,
            playerZ
          )
        ) {
          blocked = true;
          break;
        }
        if (probeD >= totalDist) break;
      }

      const remaining = totalDist - v.parkProgress;
      if (blocked) {
        v.speed = THREE.MathUtils.damp(v.speed, 0, 12, dt);
        if (v.speed < 0.12) v.speed = 0;
        v.braking = true;
      } else {
        const wantSpeed = remaining < 1.8 ? Math.max(1.4, remaining * 1.4) : 3.2;
        v.speed = THREE.MathUtils.damp(v.speed, wantSpeed, 5.5, dt);
        v.braking = remaining < 2.2;
      }

      v.parkProgress = Math.min(totalDist, v.parkProgress + v.speed * dt);
      const pose = evalParkingInPose(stall.x, stall.z, aisleTurnZ, inRadius, v.parkProgress);

      v.blinker = pose.inArc ? 'right' : 'none';
      v.steerVisual = THREE.MathUtils.damp(v.steerVisual, pose.steer, 8, dt);
      for (const p of v.model.frontSteerPivots) p.rotation.y = v.steerVisual;
      applyFlatPose(v, pose.x, pkY, pose.z, pose.heading);
      v.wheelSpin -= (v.speed / v.model.wheelRadius) * dt;
      for (const w of v.model.wheels) w.rotation.x = v.wheelSpin;
      if (v.parkProgress >= totalDist - 0.02) {
        applyFlatPose(v, stall.x, pkY, stall.z, stall.headingRad);
        v.parkState = 'parked';
        v.parkTimer = randRange(rng, 14, 28);
        v.speed = 0;
        v.braking = false;
        v.blinker = 'none';
        v.steerVisual = 0;
        for (const p of v.model.frontSteerPivots) p.rotation.y = 0;
      }
      return;
    }

    if (v.parkState === 'parked') {
      v.speed = 0;
      v.braking = false;
      v.blinker = 'none';
      v.parkTimer -= dt;
      if (v.parkTimer <= 0) {
        const stall = network.parkingStalls[v.parkStallIdx];
        if (!stall) return;
        const maxAllowR = LIGHTHOUSE_PARKING.x + 15.05 - v.model.halfLength - stall.x;
        const outRadius = Math.min(4.45, Math.max(3.25, maxAllowR));

        // Only one vehicle maneuvers in the lot at a time, and rear/exit corridor must be clear!
        const anotherManeuvering = vehicles.some(
          (o) =>
            o.id !== v.id &&
            (o.parkState === 'backing_out' ||
              o.parkState === 'parking_in' ||
              o.parkState === 'lot_uturn' ||
              (o.parkState === 'entering_lot' && o.x >= stall.x - 12))
        );
        const corridorOccupied = isLotZoneOccupied(
          v.id,
          stall.x - 4.5,
          stall.x + outRadius + 4.2,
          -5.0,
          stall.z - 2.3,
          pkY,
          playerX,
          playerY,
          playerZ,
          false
        );
        const playerEnteringLot =
          Math.abs(pkY - playerY) <= 2.8 &&
          playerX >= 786 &&
          playerX <= 814 &&
          playerZ >= -4.8 &&
          playerZ <= 5.2 &&
          playerVx > 1.2;

        if (!anotherManeuvering && !corridorOccupied && !playerEnteringLot) {
          v.parkState = 'backing_out';
          v.parkProgress = 0;
        } else {
          v.parkTimer = 0.85;
        }
      }
      return;
    }

    if (v.parkState === 'backing_out') {
      const stall = network.parkingStalls[v.parkStallIdx];
      if (!stall) {
        v.parkState = 'exiting_lot';
        return;
      }
      const exitZ = -2.45;
      const maxAllowR = LIGHTHOUSE_PARKING.x + 15.05 - v.model.halfLength - stall.x;
      const outRadius = Math.min(4.45, Math.max(3.25, maxAllowR));
      const zArcStart = exitZ + outRadius;
      const straightDist = Math.max(0, stall.z - zArcStart);
      const arcDist = outRadius * (Math.PI * 0.5);
      const totalReverseDist = straightDist + arcDist;
      const gearShiftHoldSpan = 0.9; // ~0.38s pause in gear-shift before rolling forward

      const dist = Math.min(v.parkProgress, totalReverseDist);
      const inGearPause = v.parkProgress >= totalReverseDist;

      let blocked = false;
      if (!inGearPause) {
        for (let ahead = 0.7; ahead <= 3.5; ahead += 0.8) {
          const probeD = Math.min(totalReverseDist, dist + ahead);
          const probe = evalBackingOutPose(
            stall.x,
            stall.z,
            outRadius,
            zArcStart,
            straightDist,
            arcDist,
            probeD,
            false
          );
          if (
            !isFootprintClearAt(
              v,
              probe.x,
              pkY,
              probe.z,
              probe.heading,
              0.3,
              playerX,
              playerY,
              playerZ
            )
          ) {
            blocked = true;
            break;
          }
          if (probeD >= totalReverseDist) break;
        }
        if (!blocked && dist >= straightDist - 1.35) {
          // Ensure exit aisle ahead/west is clear before finishing swing onto exit lane
          blocked = isLotZoneOccupied(
            v.id,
            Math.min(v.x, stall.x) - 2.4,
            stall.x + outRadius + 3.8,
            -5.0,
            zArcStart - 0.6,
            pkY,
            playerX,
            playerY,
            playerZ,
            false
          );
        }
      }

      if (inGearPause) {
        v.speed = 0;
        v.braking = true;
        v.blinker = 'none';
        v.parkProgress += dt * 2.4;
      } else if (blocked) {
        v.speed = THREE.MathUtils.damp(v.speed, 0, 14, dt);
        if (v.speed < 0.1) v.speed = 0;
        v.braking = true;
        v.blinker = 'hazard';
      } else {
        const rem = totalReverseDist - dist;
        const targetSpeed = rem < 1.6 ? Math.max(1.2, rem * 1.15 + 0.4) : 2.4;
        v.speed = THREE.MathUtils.damp(v.speed, targetSpeed, 5.5, dt);
        v.braking = rem < 1.1;
        v.blinker = 'hazard';
        v.parkProgress = Math.min(totalReverseDist, v.parkProgress + v.speed * dt);
      }

      const clampedDist = Math.min(v.parkProgress, totalReverseDist);
      const pose = evalBackingOutPose(
        stall.x,
        stall.z,
        outRadius,
        zArcStart,
        straightDist,
        arcDist,
        clampedDist,
        inGearPause
      );

      v.steerVisual = THREE.MathUtils.damp(v.steerVisual, pose.steer, 8.5, dt);
      for (const p of v.model.frontSteerPivots) p.rotation.y = v.steerVisual;
      applyFlatPose(v, pose.x, pkY, pose.z, pose.heading);
      if (!inGearPause) {
        v.wheelSpin += (v.speed / v.model.wheelRadius) * dt;
        for (const w of v.model.wheels) w.rotation.x = v.wheelSpin;
      }

      if (v.parkProgress >= totalReverseDist + gearShiftHoldSpan) {
        if (v.parkStallIdx >= 0 && stallReservedBy[v.parkStallIdx] === v.id) {
          stallReservedBy[v.parkStallIdx] = -1;
        }
        v.parkStallIdx = -1;
        v.parkState = 'exiting_lot';
      }
      return;
    }

    if (v.parkState === 'exiting_lot') {
      const blocked =
        isLotPathBlocked(v, 1, 5.8, 0.55, playerX, playerY, playerZ) ||
        vehicles.some(
          (o) =>
            o.id !== v.id &&
            o.parkState === 'driving' &&
            o.edge.id === network.lotExitEdgeId &&
            o.s < 11.5
        );
      v.blinker = 'none';
      if (blocked) {
        v.speed = THREE.MathUtils.damp(v.speed, 0, 12, dt);
        if (v.speed < 0.12) v.speed = 0;
        v.braking = true;
      } else {
        v.braking = false;
        v.speed = THREE.MathUtils.damp(v.speed, 5.8, 4.2, dt);
      }
      v.steerVisual = THREE.MathUtils.damp(v.steerVisual, 0, 8, dt);
      for (const p of v.model.frontSteerPivots) p.rotation.y = v.steerVisual;
      const nextX = v.x - v.speed * dt;
      const nextZ = v.speed > 0.1 ? THREE.MathUtils.damp(v.z, -2.45, 5.0, dt) : v.z;
      applyFlatPose(v, nextX, pkY, nextZ, Math.PI / 2); // Heading West (-X)
      v.wheelSpin -= (v.speed / v.model.wheelRadius) * dt;
      for (const w of v.model.wheels) w.rotation.x = v.wheelSpin;
      if (nextX <= lotEntryX) {
        const exitEdge = network.edges.get(network.lotExitEdgeId)!;
        v.edge = exitEdge;
        v.s = 0.2;
        v.plannedOut = chooseNextOut(exitEdge, rng, 'car', network);
        v.parkState = 'driving';
      }
      return;
    }

    if (v.parkState === 'lot_uturn') {
      // Smooth wide U-turn inside open northern area of parking lot when all 5 stalls are full!
      const blocked = isLotPathBlocked(v, 1, 5.2, 0.5, playerX, playerY, playerZ);
      if (blocked) {
        v.speed = THREE.MathUtils.damp(v.speed, 0, 12, dt);
        if (v.speed < 0.12) v.speed = 0;
        v.braking = true;
      } else {
        v.speed = THREE.MathUtils.damp(v.speed, 5.2, 4.5, dt);
        v.braking = false;
        // Total path length ~52m -> scale parkProgress cleanly by actual vehicle speed
        v.parkProgress = Math.min(1, v.parkProgress + (v.speed / 52) * dt);
      }

      const t = v.parkProgress;
      const cx = LIGHTHOUSE_PARKING.x - 1.5;
      const cz = -2.2;
      const rx = 14.0;
      const rz = 4.6;
      let nx: number;
      let nz: number;
      let heading: number;
      let targetSteer = 0;
      if (t < 0.35) {
        const f = t / 0.35;
        nx = lotEntryX + f * (cx - lotEntryX);
        nz = 2.45;
        heading = -Math.PI / 2;
      } else if (t < 0.72) {
        const f = (t - 0.35) / 0.37;
        const a = Math.PI / 2 - f * Math.PI; // +PI/2 (south) -> 0 (east) -> -PI/2 (north)
        nx = cx + Math.cos(a) * rx;
        nz = cz + Math.sin(a) * rz;
        const tx = Math.sin(a) * rx;
        const tz = -Math.cos(a) * rz;
        heading = Math.atan2(-tx, -tz);
        targetSteer = 0.32;
      } else {
        const f = (t - 0.72) / 0.28;
        nx = cx - f * (cx - lotEntryX);
        nz = -2.45;
        heading = Math.PI / 2;
      }
      v.blinker = t > 0.2 && t < 0.85 ? 'left' : 'none';
      v.steerVisual = THREE.MathUtils.damp(v.steerVisual, targetSteer, 8, dt);
      for (const p of v.model.frontSteerPivots) p.rotation.y = v.steerVisual;
      applyFlatPose(v, nx, pkY, nz, heading);
      v.wheelSpin -= (v.speed / v.model.wheelRadius) * dt;
      for (const w of v.model.wheels) w.rotation.x = v.wheelSpin;
      if (v.parkProgress >= 1) {
        v.steerVisual = 0;
        for (const p of v.model.frontSteerPivots) p.rotation.y = 0;
        const exitEdge = network.edges.get(network.lotExitEdgeId)!;
        v.edge = exitEdge;
        v.s = 0.2;
        v.plannedOut = chooseNextOut(exitEdge, rng, 'car', network);
        v.parkState = 'driving';
      }
    }
  };

  return {
    group,
    update: (
      dt: number,
      elapsed: number,
      playerX: number,
      playerY: number,
      playerZ: number,
      playerVx = 0,
      playerVz = 0
    ) => {
      frameIdx = (frameIdx + 1) | 0;
      const phases = getTrafficLightPhases(elapsed);
      const blinkOn = Math.floor(elapsed * 2.8) % 2 === 0;

      for (const v of vehicles) {
        // Dedicated Lighthouse Village parking lot state machine
        if (v.parkState !== 'driving') {
          updateParkingLotBehavior(v, dt, playerX, playerY, playerZ, playerVx, playerVz);
          updateLightVisuals(v, blinkOn);
          continue;
        }

        const isTractor = v.kind === 'tractor';
        const remainingOnEdge = v.edge.length - v.s;
        if (v.overtakeCooldown > 0) v.overtakeCooldown -= dt;
        if (v.hornCooldown > 0) v.hornCooldown -= dt;
        if (v.highBeamFlashTimer > 0) v.highBeamFlashTimer -= dt;

        // 1. Desired cruise speed
        let targetSpeed = isTractor
          ? 7.6
          : Math.min(31.5, v.edge.speedLimit * v.speedFactor);

        // Slow gently ahead of turns
        const nextTurnSide = computeTurnSide(v.edge, v.plannedOut, network);
        if (nextTurnSide !== 'none' && remainingOnEdge < 22 && v.edge.kind !== 'turn') {
          targetSpeed = Math.min(targetSpeed, 11.5);
        }

        // 2. Red / Yellow traffic light stop check (Ampeln!)
        let mustStopAtSignal = false;
        let mustStopAtSign = false;
        if (v.edge.signalStop) {
          const ph = phases[v.edge.signalStop.axis];
          const distToStop = v.edge.signalStop.stopS - v.s - v.model.halfLength;
          const stopNow =
            ph === 'red' ||
            ph === 'red_yellow' ||
            (ph === 'yellow' && distToStop > Math.max(4.0, v.speed * 0.55));
          if (stopNow && distToStop > -1.5) {
            mustStopAtSignal = true;
            if (distToStop <= 1.2) {
              targetSpeed = 0;
            } else {
              const approachSpeed = Math.sqrt(Math.max(0, 2 * 5.8 * Math.max(0, distToStop - 0.6)));
              targetSpeed = Math.min(targetSpeed, approachSpeed);
            }
          } else if (ph === 'green' && nextTurnSide === 'left' && distToStop >= -1.0 && distToStop < 9.5) {
            // Left turn at green light: yield to oncoming traffic & player!
            const clear = isIntersectionTurnClear(
              v,
              'left',
              false,
              playerX,
              playerY,
              playerZ,
              playerVx,
              playerVz
            );
            if (!clear) {
              v.yieldWaitTimer += dt;
              if (v.yieldWaitTimer < 7.5) {
                mustStopAtSign = true;
                targetSpeed = distToStop <= 2.2 ? 0 : Math.min(targetSpeed, Math.max(0, distToStop * 0.9));
              }
            } else {
              v.yieldWaitTimer = 0;
            }
          }
        }

        // 2b. Real STOP sign (mandatory full stop + hold!) & YIELD sign (Vorfahrt gewähren!)
        if (!mustStopAtSignal && v.edge.controlSign && v.stopClearedEdgeId !== v.edge.id) {
          const sign = v.edge.controlSign;
          const distToStop = sign.stopS - v.s - v.model.halfLength;
          if (distToStop > -2.5 && distToStop < 38) {
            const turnClear = isIntersectionTurnClear(
              v,
              nextTurnSide,
              true,
              playerX,
              playerY,
              playerZ,
              playerVx,
              playerVz
            );

            if (sign.kind === 'stop') {
              if (distToStop <= 1.6) {
                // Hold full stop at STOP line until ~1.3s elapsed AND junction is clear!
                if (v.speed < 0.7) {
                  v.stopHoldTimer += dt;
                }
                if (v.stopHoldTimer < 1.35 || !turnClear) {
                  mustStopAtSign = true;
                  targetSpeed = 0;
                  if (!turnClear) v.yieldWaitTimer += dt;
                  // Polite deadlock breaker for NPC-vs-NPC only (still checks player!)
                  if (v.stopHoldTimer >= 1.35 && v.yieldWaitTimer > 7.5 && Math.hypot(playerX - v.x, playerZ - v.z) > 22) {
                    v.stopClearedEdgeId = v.edge.id;
                  }
                } else {
                  v.stopClearedEdgeId = v.edge.id;
                  v.yieldWaitTimer = 0;
                }
              } else {
                // Smooth deceleration toward mandatory STOP line
                const prevTarget = targetSpeed;
                const approachSpeed = Math.sqrt(Math.max(0, 2 * 5.2 * Math.max(0, distToStop - 0.5)));
                targetSpeed = Math.min(targetSpeed, approachSpeed);
                if (approachSpeed < prevTarget || distToStop < 16) {
                  mustStopAtSign = true;
                }
              }
            } else {
              // YIELD sign: slow down on approach and stop if cross-traffic/player is coming!
              if (distToStop <= 2.4 && !turnClear) {
                mustStopAtSign = true;
                v.yieldWaitTimer += dt;
                targetSpeed = 0;
                if (v.yieldWaitTimer > 7.5 && Math.hypot(playerX - v.x, playerZ - v.z) > 22) {
                  v.stopClearedEdgeId = v.edge.id;
                }
              } else if (!turnClear && distToStop < 18) {
                const approachSpeed = Math.sqrt(Math.max(0, 2 * 4.8 * Math.max(0, distToStop - 0.8)));
                targetSpeed = Math.min(targetSpeed, approachSpeed);
              } else if (distToStop < 12) {
                targetSpeed = Math.min(targetSpeed, 7.5);
                if (distToStop <= 1.5 && turnClear) {
                  v.stopClearedEdgeId = v.edge.id;
                  v.yieldWaitTimer = 0;
                }
              }
            }
          }
        }

        // 2c. Non-signalized city/village left turn clearance check
        if (
          !mustStopAtSignal &&
          !mustStopAtSign &&
          !v.edge.signalStop &&
          !v.edge.controlSign &&
          v.edge.kind !== 'turn' &&
          v.edge.kind !== 'roundabout' &&
          nextTurnSide === 'left' &&
          remainingOnEdge < 16 &&
          remainingOnEdge > 0.5
        ) {
          const turnClear = isIntersectionTurnClear(
            v,
            'left',
            false,
            playerX,
            playerY,
            playerZ,
            playerVx,
            playerVz
          );
          if (!turnClear) {
            v.yieldWaitTimer += dt;
            if (v.yieldWaitTimer < 6.5 || Math.hypot(playerX - v.x, playerZ - v.z) < 22) {
              mustStopAtSign = true;
              targetSpeed = remainingOnEdge < 4.5 ? 0 : Math.min(targetSpeed, remainingOnEdge * 0.9);
            }
          } else {
            v.yieldWaitTimer = 0;
          }
        }

        // 3. Roundabout yield check (also yields to player!)
        if (shouldYieldAtRoundabout(v, playerX, playerY, playerZ)) {
          targetSpeed = Math.min(targetSpeed, 0.8);
          mustStopAtSign = true;
        }

        // 4. Obstacle / car-following check (physics braking curve + anti-overlap floor!)
        const obs = checkObstacleAhead(v, playerX, playerY, playerZ, playerVx, playerVz);
        if (obs.playerBlockingStop) {
          targetSpeed = 0;
          mustStopAtSign = true;
        }
        const safeFollowGap =
          obs.obsId === -999
            ? 7.8
            : v.overtakeState === 'none'
              ? 6.2 + v.speed * 0.36
              : 5.0;
        const passingThisLead =
          (v.overtakeState === 'moving_out' || v.overtakeState === 'passing') &&
          obs.obsId === v.overtakeTargetId &&
          Math.abs(v.lateralOffset) > 1.8;
        if (!passingThisLead && obs.gap < 64) {
          const brakeDist = obs.gap - safeFollowGap;
          if (brakeDist <= 0) {
            targetSpeed = Math.min(
              targetSpeed,
              obs.obsId === -999 || obs.obsSpeed < 1.2 ? 0 : Math.max(0, obs.obsSpeed * 0.55)
            );
          } else {
            const safeApproach = Math.sqrt(
              Math.max(0, obs.obsSpeed * obs.obsSpeed + 2 * 7.6 * brakeDist)
            );
            targetSpeed = Math.min(targetSpeed, safeApproach);
          }
        }

        // 4b. Track if the player is parked/stopped right in the middle of our driving lane (front car OR queued car behind!)
        const pSpeedNow = Math.hypot(playerVx, playerVz);
        const roadPtNow = sampleEdgeAt(v.edge, v.s);
        const pdxNow = playerX - v.x;
        const pdzNow = playerZ - v.z;
        const pAlongNow = pdxNow * v.fx + pdzNow * v.fz;
        const playerRoadLatNow =
          (playerX - roadPtNow.x) * roadPtNow.rx + (playerZ - roadPtNow.z) * roadPtNow.rz;
        const playerBlockingDirectLane =
          Math.abs(v.y - playerY) <= 3.0 &&
          pSpeedNow < 2.6 &&
          !mustStopAtSignal &&
          !mustStopAtSign &&
          pAlongNow > 0 &&
          pAlongNow < 42 &&
          Math.abs(playerRoadLatNow) < v.model.halfWidth + 2.55;
        const playerIsStoppedAheadInLane =
          playerBlockingDirectLane && obs.obsId === -999 && obs.gap < 24;
        const queuedBehindPlayerBlock =
          playerBlockingDirectLane &&
          !playerIsStoppedAheadInLane &&
          v.speed < 2.4 &&
          obs.obsId > 0;

        if ((playerIsStoppedAheadInLane || queuedBehindPlayerBlock) && v.overtakeState === 'none') {
          v.playerBlockTimer += dt;
          const firstHonkDelay = playerIsStoppedAheadInLane ? 0.65 : 1.45;
          if (v.playerBlockTimer > firstHonkDelay && v.hornCooldown <= 0) {
            const style: TrafficHornStyle =
              v.playerBlockTimer > 6.0
                ? 'long'
                : v.playerBlockTimer > 2.6
                  ? 'double'
                  : 'short';
            const nextCd = playerIsStoppedAheadInLane
              ? randRange(rng, 2.4, 4.0)
              : randRange(rng, 3.2, 5.2);
            triggerHorn(v, style, nextCd);
          }
        } else {
          v.playerBlockTimer = Math.max(0, v.playerBlockTimer - dt * 1.6);
        }

        // 5. Smart Arcing Overtaking & Bypassing-Around-Player state machine
        const prevLat = v.lateralOffset;
        const canRunOvertake =
          (!isTractor && v.edge.canOvertake) ||
          (v.overtakeTargetIsPlayer && v.edge.kind !== 'turn' && v.edge.kind !== 'roundabout') ||
          (!isTractor &&
            playerIsStoppedAheadInLane &&
            v.playerBlockTimer > 1.75 &&
            v.edge.kind !== 'turn' &&
            v.edge.kind !== 'roundabout');

        if (canRunOvertake) {
          const leftTargetLat = -v.edge.laneOffset * 2.0; // exact center of oncoming lane
          const bypassLatCandidate =
            playerRoadLatNow < -1.1
              ? Math.max(1.0, Math.min(v.edge.laneOffset * 0.45, playerRoadLatNow + v.model.halfWidth + 2.35))
              : Math.max(
                  leftTargetLat - 0.85,
                  Math.min(leftTargetLat, playerRoadLatNow - (v.model.halfWidth + 2.35))
                );

          if (v.overtakeState === 'none') {
            // Option A: Smoothly drive around a stopped player blocking the lane!
            if (
              playerIsStoppedAheadInLane &&
              v.playerBlockTimer > 1.75 &&
              !mustStopAtSignal &&
              !mustStopAtSign &&
              remainingOnEdge > 16 &&
              v.overtakeCooldown <= 0 &&
              isOvertakeLaneClear(
                v,
                bypassLatCandidate,
                playerX,
                playerY,
                playerZ,
                v.edge.canOvertake ? 135 : 85,
                true,
                false
              )
            ) {
              v.overtakeState = 'announcing';
              v.overtakeTargetId = -999;
              v.overtakeTargetIsPlayer = true;
              v.overtakeLatTarget = bypassLatCandidate;
              v.overtakeTimer = 0.4;
            } else if (!isTractor && v.edge.canOvertake) {
              // Option B: Normal highway overtaking of slow NPC vehicles / tractor
              const lead =
                obs.obsId > 0 ? vehicles.find((o) => o.id === obs.obsId) ?? null : null;
              const leadIsSlowMover =
                lead !== null &&
                lead.parkState === 'driving' &&
                lead.speed > 1.0 &&
                !obs.obsIsStoppedAtSignal &&
                v.edge.speedLimit * v.speedFactor > lead.speed + 3.8;
              if (
                leadIsSlowMover &&
                !mustStopAtSignal &&
                !mustStopAtSign &&
                !obs.playerBlockingStop &&
                obs.gap < 28 &&
                remainingOnEdge > 90 &&
                v.overtakeCooldown <= 0 &&
                isRoadStraightEnoughForOvertake(v, 130) &&
                isOvertakeLaneClear(v, leftTargetLat, playerX, playerY, playerZ, 185, false, false)
              ) {
                v.overtakeState = 'announcing';
                v.overtakeTargetId = lead.id;
                v.overtakeTargetIsPlayer = false;
                v.overtakeLatTarget = leftTargetLat;
                v.overtakeTimer = 0.55; // Clear blinker announcement before steering out!
              }
            }
          } else if (v.overtakeState === 'announcing') {
            v.overtakeTimer -= dt;
            const targetLat = v.overtakeTargetIsPlayer ? v.overtakeLatTarget : leftTargetLat;
            const abort = v.overtakeTargetIsPlayer
              ? remainingOnEdge < 12 ||
                mustStopAtSignal ||
                mustStopAtSign ||
                pSpeedNow > 5.5 ||
                !isOvertakeLaneClear(
                  v,
                  targetLat,
                  playerX,
                  playerY,
                  playerZ,
                  v.edge.canOvertake ? 125 : 75,
                  true,
                  true
                )
              : remainingOnEdge < 66 ||
                mustStopAtSignal ||
                mustStopAtSign ||
                !isRoadStraightEnoughForOvertake(v, 110) ||
                !isOvertakeLaneClear(v, targetLat, playerX, playerY, playerZ, 175, false, true);

            if (abort) {
              v.overtakeState = 'none';
              v.overtakeTargetId = -1;
              v.overtakeTargetIsPlayer = false;
              v.overtakeCooldown = 1.8;
            } else if (v.overtakeTimer <= 0) {
              v.overtakeState = 'moving_out';
              v.overtakePhase = 0;
              v.overtakeLatStart = v.lateralOffset;
            }
          } else if (v.overtakeState === 'moving_out') {
            const targetLat = v.overtakeLatTarget;
            const oncomingNow = hasImminentOncomingInPass(
              v,
              playerX,
              playerY,
              playerZ,
              playerVx,
              playerVz,
              v.overtakeTargetIsPlayer && !v.edge.canOvertake ? 70 : 145,
              v.overtakeTargetIsPlayer
            );
            // Abort immediately at ANY phase of moving_out if oncoming traffic appears ahead!
            if (oncomingNow) {
              v.overtakeState = 'moving_in';
              v.overtakePhase = 0;
              v.overtakeLatStart = v.lateralOffset;
              v.overtakeLatTarget = 0;
              const targetObj = vehicles.find((o) => o.id === v.overtakeTargetId);
              if (targetObj) targetSpeed = Math.min(targetSpeed, Math.max(0, targetObj.speed - 2.0));
              triggerHorn(v, 'long', 4.5);
            } else {
              // Smooth S-curve arc out into the bypass/left lane
              const outDur = v.overtakeTargetIsPlayer ? 1.25 : 1.45;
              v.overtakePhase = Math.min(1, v.overtakePhase + dt / outDur);
              const u = v.overtakePhase;
              const sCurve = u * u * (3 - 2 * u);
              v.lateralOffset = v.overtakeLatStart + (targetLat - v.overtakeLatStart) * sCurve;

              if (v.overtakeTargetIsPlayer) {
                const basePass = v.edge.canOvertake ? 16.5 : 9.2;
                const latClearFrac = Math.min(
                  1,
                  Math.abs(v.lateralOffset - playerRoadLatNow) / (v.model.halfWidth + 2.0)
                );
                // If parked very close behind the player, swing out smoothly before accelerating past
                const safeBypassSpeed =
                  obs.gap < 2.2 && latClearFrac < 0.72
                    ? 0
                    : obs.gap < 4.5 && latClearFrac < 0.72
                      ? Math.min(basePass, 2.8)
                      : basePass;
                targetSpeed = safeBypassSpeed;
              } else {
                const targetObj = vehicles.find((o) => o.id === v.overtakeTargetId);
                const minPass = targetObj ? targetObj.speed + 8.5 : 18;
                if (passingThisLead || obs.gap > 16) {
                  targetSpeed = Math.max(v.edge.speedLimit * v.speedFactor * 1.12, minPass);
                }
              }
              if (v.overtakePhase >= 1) {
                v.overtakeState = 'passing';
              }
            }
          } else if (v.overtakeState === 'passing') {
            const targetLat = v.overtakeLatTarget;
            v.lateralOffset = THREE.MathUtils.damp(v.lateralOffset, targetLat, 4.5, dt);
            const oncomingNow = hasImminentOncomingInPass(
              v,
              playerX,
              playerY,
              playerZ,
              playerVx,
              playerVz,
              v.overtakeTargetIsPlayer && !v.edge.canOvertake ? 62 : 112,
              v.overtakeTargetIsPlayer
            );

            let passed = false;
            let abortForOncoming = false;
            if (v.overtakeTargetIsPlayer) {
              const passSpeed = v.edge.canOvertake ? 17.5 : 9.8;
              targetSpeed = Math.max(targetSpeed, passSpeed);
              targetSpeed = Math.min(targetSpeed, v.edge.canOvertake ? 19.5 : 11.0);
              const alongToPlayer = (playerX - v.x) * v.fx + (playerZ - v.z) * v.fz;
              if (alongToPlayer < -(v.model.halfLength + 4.8) || remainingOnEdge < 10) {
                passed = true;
              } else if (pSpeedNow > 7.5 && alongToPlayer > 3.5) {
                passed = true; // player drove away, gently return to lane
              } else if (oncomingNow && alongToPlayer > 1.5) {
                abortForOncoming = true;
                targetSpeed = 0;
              }
            } else {
              const targetObj = vehicles.find((o) => o.id === v.overtakeTargetId);
              const minPass = targetObj ? targetObj.speed + 9.2 : 19;
              if (passingThisLead || obs.gap > 16) {
                targetSpeed = Math.max(v.edge.speedLimit * v.speedFactor * 1.16, minPass);
              }
              passed = !targetObj || remainingOnEdge < 34;
              if (targetObj) {
                const alongToLead =
                  (targetObj.x - v.x) * v.fx + (targetObj.z - v.z) * v.fz;
                const clearRear =
                  targetObj.kind === 'tractor'
                    ? 13.0 // clear both tractor AND hay-bale trailer before merging back!
                    : targetObj.model.halfLength + v.model.halfLength + 6.5;
                if (alongToLead < -clearRear) {
                  passed = true;
                } else if (oncomingNow) {
                  // Tuck back behind the slow vehicle instead of driving through oncoming traffic!
                  abortForOncoming = true;
                  if (alongToLead > -1.5) {
                    targetSpeed = Math.min(targetSpeed, Math.max(0, targetObj.speed - 3.0));
                  }
                  triggerHorn(v, 'long', 4.5);
                }
              }
            }
            if (passed || abortForOncoming) {
              v.overtakeState = 'moving_in';
              v.overtakePhase = 0;
              v.overtakeLatStart = v.lateralOffset;
              v.overtakeLatTarget = 0;
            }
          } else if (v.overtakeState === 'moving_in') {
            // Smooth S-curve arc back into the right lane
            const inDur = v.overtakeTargetIsPlayer ? 1.35 : 1.65;
            v.overtakePhase = Math.min(1, v.overtakePhase + dt / inDur);
            const u = v.overtakePhase;
            const sCurve = u * u * (3 - 2 * u);
            v.lateralOffset = v.overtakeLatStart + (v.overtakeLatTarget - v.overtakeLatStart) * sCurve;

            if (v.overtakePhase >= 1) {
              v.lateralOffset = 0;
              v.overtakeState = 'none';
              v.overtakeTargetId = -1;
              v.overtakeTargetIsPlayer = false;
              v.playerBlockTimer = 0;
              v.overtakeCooldown = randRange(rng, 2.2, 4.8);
            }
          }
        } else if (v.overtakeState !== 'none') {
          // Return smoothly to own lane with S-curve arc
          if (v.overtakeState !== 'moving_in') {
            v.overtakeState = 'moving_in';
            v.overtakePhase = 0;
            v.overtakeLatStart = v.lateralOffset;
            v.overtakeLatTarget = 0;
          }
          v.overtakePhase = Math.min(1, v.overtakePhase + dt / 1.2);
          const u = v.overtakePhase;
          const sCurve = u * u * (3 - 2 * u);
          v.lateralOffset = v.overtakeLatStart * (1 - sCurve);
          if (v.overtakePhase >= 1 || Math.abs(v.lateralOffset) < 0.08) {
            v.lateralOffset = 0;
            v.overtakeState = 'none';
            v.overtakeTargetId = -1;
            v.overtakeTargetIsPlayer = false;
          }
        }

        // Smooth lateral velocity used to genuinely yaw/rotate the vehicle along its overtaking/bypass arc!
        const rawLatVel = (v.lateralOffset - prevLat) / Math.max(0.001, dt);
        v.latVelSmoothed = THREE.MathUtils.damp(v.latVelSmoothed, rawLatVel, 9.5, dt);

        // 6. Determine authentic turn signal blinker state!
        if (v.overtakeState === 'announcing' || v.overtakeState === 'moving_out') {
          v.blinker = v.overtakeLatTarget > 0.2 ? 'right' : 'left';
        } else if (v.overtakeState === 'moving_in') {
          v.blinker = v.overtakeLatStart > 0.2 ? 'left' : 'right';
        } else if (v.overtakeState === 'passing') {
          v.blinker = 'none';
        } else if (v.edge.kind === 'turn') {
          v.blinker = v.blinker === 'left' || v.blinker === 'right' ? v.blinker : 'none';
        } else if (remainingOnEdge < 30 && nextTurnSide !== 'none') {
          v.blinker = nextTurnSide;
        } else {
          v.blinker = 'none';
        }

        // 7. Smooth acceleration / braking kinematics + hard anti-overlap safety floor!
        const prevSpeed = v.speed;
        if (targetSpeed < v.speed) {
          const decel =
            obs.playerBlockingStop || mustStopAtSignal || mustStopAtSign || obs.gap < 10.5
              ? 16.5
              : 7.4;
          v.speed = Math.max(targetSpeed, v.speed - decel * dt);
        } else {
          const accel = isTractor ? 2.4 : v.kind === 'truck' ? 3.5 : v.archetype === 'coupe' ? 8.2 : 5.6;
          v.speed = Math.min(targetSpeed, v.speed + accel * dt);
        }
        // Hard anti-overlap clamp: never coast or clip inside another vehicle ahead!
        if (!passingThisLead && obs.gap <= 3.6) {
          if (obs.obsSpeed < 1.0) {
            v.speed = 0;
          } else {
            v.speed = Math.min(v.speed, obs.obsSpeed * 0.9);
          }
        }
        v.braking = targetSpeed < prevSpeed - 0.8 || v.speed < 0.6;

        // 8. Advance arc length & transition smoothly to next edge (or parking lot!)
        const nextS = v.s + v.speed * dt;
        if (nextS >= v.edge.length) {
          const leftover = nextS - v.edge.length;
          if (v.edge.isLotEntry) {
            const stallIdx = findFreeStall(playerX, playerZ);
            if (stallIdx !== -1) {
              stallReservedBy[stallIdx] = v.id;
              v.parkStallIdx = stallIdx;
              v.parkState = 'entering_lot';
              v.parkProgress = 0;
            } else {
              v.parkState = 'lot_uturn';
              v.parkProgress = 0;
            }
            updateLightVisuals(v, blinkOn);
            continue;
          }
          advanceToNextEdge(v, leftover);
        } else {
          v.s = nextS;
        }

        // 9. Sample edge & rotate vehicle smoothly along its REAL travel vector (road + lateral arc!)
        const pt = sampleEdgeAt(v.edge, v.s);
        const px = pt.x + pt.rx * v.lateralOffset;
        const pz = pt.z + pt.rz * v.lateralOffset;
        const effFwdSpeed = Math.max(3.5, v.speed);
        const dirX = pt.tx * effFwdSpeed + pt.rx * v.latVelSmoothed;
        const dirZ = pt.tz * effFwdSpeed + pt.rz * v.latVelSmoothed;
        const dirY = pt.ty * effFwdSpeed;
        applyPoseToMesh(v, px, pt.y, pz, dirX, dirY, dirZ);

        // Animate wheel rolling & genuine steering angle matching arc/yaw!
        v.wheelSpin -= (v.speed / v.model.wheelRadius) * dt;
        for (const w of v.model.wheels) w.rotation.x = v.wheelSpin;

        const arcSteer = THREE.MathUtils.clamp(-v.latVelSmoothed * 0.085, -0.34, 0.34);
        const targetSteer =
          Math.abs(v.latVelSmoothed) > 0.25
            ? arcSteer
            : v.edge.kind === 'turn' && v.blinker === 'left'
              ? 0.28
              : v.edge.kind === 'turn' && v.blinker === 'right'
                ? -0.28
                : 0;
        v.steerVisual = THREE.MathUtils.damp(v.steerVisual, targetSteer, 8, dt);
        for (const p of v.model.frontSteerPivots) p.rotation.y = v.steerVisual;

        // 10. Tractor Rundumleuchte (rotating amber beacon) + articulated hay-bale trailer!
        if (isTractor) {
          if (v.model.lights.beaconGlowMat) {
            const flash = Math.sin(elapsed * 9.5) > 0;
            v.model.lights.beaconGlowMat.color.setHex(flash ? 0xffbb11 : 0x804400);
          }
          if (v.model.lights.beaconGroup) {
            v.model.lights.beaconGroup.rotation.y = elapsed * 8.0;
          }
          updateTrailerTransform(v, dt);
        }

        // 10b. Near-miss honking during overtaking & close passes!
        if (
          v.overtakeState === 'moving_out' ||
          v.overtakeState === 'passing' ||
          v.overtakeState === 'moving_in'
        ) {
          // Close pass with oncoming NPC or tight merge right in front of overtaken NPC
          for (const o of vehicles) {
            if (o.id === v.id || o.parkState === 'parked') continue;
            if (Math.abs(v.y - o.y) > 2.8) continue;
            const dx = o.x - v.x;
            const dz = o.z - v.z;
            const dSq = dx * dx + dz * dz;
            if (dSq > 17.5 * 17.5) continue;
            const dist = Math.sqrt(dSq);
            const dot = v.fx * o.fx + v.fz * o.fz;
            const latGap = Math.abs(dx * v.rx + dz * v.rz);
            if (dot < -0.35 && dist < 16.5 && latGap < 4.2) {
              // Oncoming car startled by close overtake!
              if (o.hornCooldown <= 0) {
                triggerHorn(o, 'long', 5.8);
              } else {
                triggerHorn(v, 'long', 5.8);
              }
            } else if (
              v.overtakeState === 'moving_in' &&
              o.id === v.overtakeTargetId &&
              Math.abs(v.lateralOffset) < 2.2
            ) {
              const alongToTarget = dx * v.fx + dz * v.fz;
              if (alongToTarget < -1.5 && alongToTarget > -12.5) {
                triggerHorn(o, 'double', 6.5);
              }
            }
          }
          // Close pass with oncoming player!
          if (Math.abs(v.y - playerY) <= 2.8 && pSpeedNow > 3.5) {
            const pdx = playerX - v.x;
            const pdz = playerZ - v.z;
            const pDist = Math.hypot(pdx, pdz);
            const pDot = (playerVx * v.fx + playerVz * v.fz) / pSpeedNow;
            const pLat = Math.abs(pdx * v.rx + pdz * v.rz);
            if (pDot < -0.35 && pDist < 16.5 && pLat < 4.2) {
              triggerHorn(v, 'long', 5.5);
            }
          }
        } else if (pSpeedNow > 9.5 && Math.abs(v.y - playerY) <= 2.8 && v.hornCooldown <= 0) {
          // Player narrowly overtakes or cuts right past this NPC!
          const pdx = playerX - v.x;
          const pdz = playerZ - v.z;
          const pDist = Math.hypot(pdx, pdz);
          if (pDist < 7.8) {
            const pAlong = pdx * v.fx + pdz * v.fz;
            const pLat = Math.abs(pdx * v.rx + pdz * v.rz);
            if (Math.abs(pAlong) < 6.2 && pLat < v.model.halfWidth + 2.45 && pLat > 0.6) {
              triggerHorn(v, 'long', 6.5);
            }
          }
        }

        // 11. Out-of-sight stuck-vehicle watchdog: recycle deadlocked NPCs far from the player
        if (v.speed < 0.35 && !mustStopAtSignal && v.overtakeState === 'none') {
          v.stuckTimer += dt;
          if (v.stuckTimer > 11.5 && highwaySpawnEdges.length > 0) {
            const distToPlayer = Math.hypot(v.x - playerX, v.z - playerZ);
            if (distToPlayer > 125) {
              // Try up to 6 open highway spots far from the player and other NPCs
              for (let attempt = 0; attempt < 6; attempt++) {
                const candId = pick(rng, highwaySpawnEdges);
                const candEdge = network.edges.get(candId);
                if (!candEdge || candEdge.length < 40) continue;
                const candS = randRange(rng, 10, candEdge.length - 18);
                const candPt = sampleEdgeAt(candEdge, candS);
                if (Math.hypot(candPt.x - playerX, candPt.z - playerZ) < 120) continue;
                let clear = true;
                for (const other of vehicles) {
                  if (other.id === v.id) continue;
                  if (Math.hypot(other.x - candPt.x, other.z - candPt.z) < 22) {
                    clear = false;
                    break;
                  }
                }
                if (clear) {
                  v.edge = candEdge;
                  v.s = candS;
                  v.plannedOut = null;
                  v.lateralOffset = 0;
                  v.latVelSmoothed = 0;
                  v.speed = candEdge.speedLimit * v.speedFactor * 0.72;
                  v.braking = false;
                  v.blinker = 'none';
                  v.stopHoldTimer = 0;
                  v.stopClearedEdgeId = '';
                  v.yieldWaitTimer = 0;
                  v.playerBlockTimer = 0;
                  v.stuckTimer = 0;
                  applyPoseToMesh(v, candPt.x, candPt.y, candPt.z, candPt.tx, candPt.ty, candPt.tz);
                  break;
                }
              }
            }
          }
        } else {
          v.stuckTimer = 0;
        }

        updateLightVisuals(v, blinkOn);
      }

      // 11. Final anti-clip safeguard between NPCs at merges & roundabout exits
      for (let i = 0; i < vehicles.length; i++) {
        const a = vehicles[i];
        if (a.parkState === 'parked') continue;
        for (let j = i + 1; j < vehicles.length; j++) {
          const b = vehicles[j];
          if (b.parkState === 'parked') continue;
          if (Math.abs(a.y - b.y) > 2.6) continue;
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const maxLen = a.model.halfLength + b.model.halfLength + 1.15;
          const distSq = dx * dx + dz * dz;
          if (distSq > maxLen * maxLen) continue;

          // Determine who is trailing in world frame
          const aAlong = dx * a.fx + dz * a.fz;
          const aLat = Math.abs(dx * a.rx + dz * a.rz);
          const bAlong = -dx * b.fx - dz * b.fz;
          const bLat = Math.abs(-dx * b.rx - dz * b.rz);
          const widthSum = a.model.halfWidth + b.model.halfWidth + 0.5;

          const aHitsB = aAlong > 0.25 && aAlong < maxLen && aLat < widthSum;
          const bHitsA = bAlong > 0.25 && bAlong < maxLen && bLat < widthSum;
          if (aHitsB && (!bHitsA || aAlong <= bAlong)) {
            a.speed = Math.min(a.speed, Math.max(0, b.speed * 0.2));
            a.braking = true;
            if (a.overtakeState === 'none' && distSq < (maxLen - 0.9) * (maxLen - 0.9)) {
              a.speed = 0;
            }
          } else if (bHitsA) {
            b.speed = Math.min(b.speed, Math.max(0, a.speed * 0.2));
            b.braking = true;
            if (b.overtakeState === 'none' && distSq < (maxLen - 0.9) * (maxLen - 0.9)) {
              b.speed = 0;
            }
          }
        }
      }

      // 12. Distance visibility culling + conform visible nearby NPC headlight pools to slopes/bridges
      const trafficCullSq = 460 * 460;
      const hlConformSq = 165 * 165;
      for (let i = 0; i < vehicles.length; i++) {
        const v = vehicles[i];
        const dx = v.x - playerX;
        const dz = v.z - playerZ;
        const distSq = dx * dx + dz * dz;
        const vis = distSq < trafficCullSq;
        v.model.group.visible = vis;
        if (v.model.lights.trailerGroup) v.model.lights.trailerGroup.visible = vis;

        if (vis && v.model.lights.hlPool.visible && distSq < hlConformSq) {
          const moved =
            Math.abs(v.x - v.hlLastX) >= 0.12 ||
            Math.abs(v.y - v.hlLastY) >= 0.08 ||
            Math.abs(v.z - v.hlLastZ) >= 0.12 ||
            Math.abs(v.headingRad - v.hlLastH) >= 0.015;
          if (moved && (distSq <= 8100 || (i & 1) === (frameIdx & 1))) {
            const spec = v.model.lights.hlPoolSpec;
            updateConformingLocalPatch(
              v.model.lights.hlPoolGrid,
              island,
              null,
              v.model.group.position,
              v.model.group.quaternion,
              v.headingRad,
              spec.width,
              spec.zStart,
              spec.zEnd,
              0.068
            );
            v.hlLastX = v.x;
            v.hlLastY = v.y;
            v.hlLastZ = v.z;
            v.hlLastH = v.headingRad;
          }
        }
      }
    },

    setLightsIntensity: (on: boolean) => {
      headlightsGlobalOn = on;
      shared.hlPoolMat.opacity = on ? 0.34 : 0;
    },

    setDensity: (density: TrafficDensity) => {
      if (density === currentDensity) return;
      currentDensity = density;
      populateTraffic(density);
    },

    checkCollision: (carX: number, carY: number, carZ: number, radius: number) => {
      for (const v of vehicles) {
        if (Math.abs(carY - v.y) <= 2.6) {
          const dx = carX - v.x;
          const dz = carZ - v.z;
          const minDist = radius + Math.max(v.model.halfWidth + 0.12, 1.22);
          const dist = Math.hypot(dx, dz);
          if (dist > 0.001 && dist < minDist) {
            // NPC yields & brakes immediately on contact instead of plowing into the player!
            if (v.parkState !== 'parked') {
              v.speed = Math.min(v.speed * 0.25, 0.8);
              v.braking = true;
            }
            const overlap = minDist - dist;
            return {
              hit: true,
              pushX: (dx / dist) * overlap,
              pushZ: (dz / dist) * overlap,
            };
          }
        }
        // Also collide with the tractor's towed hay-bale trailer!
        if (v.kind === 'tractor' && Math.abs(carY - v.trailerY) <= 2.6) {
          const dx = carX - v.trailerX;
          const dz = carZ - v.trailerZ;
          const minDist = radius + 1.45;
          const dist = Math.hypot(dx, dz);
          if (dist > 0.001 && dist < minDist) {
            v.speed = Math.min(v.speed * 0.25, 0.8);
            v.braking = true;
            const overlap = minDist - dist;
            return {
              hit: true,
              pushX: (dx / dist) * overlap,
              pushZ: (dz / dist) * overlap,
            };
          }
        }
      }
      return { hit: false, pushX: 0, pushZ: 0 };
    },

    getAudibleVehicles: (
      playerX: number,
      playerY: number,
      playerZ: number,
      playerVx: number,
      playerVz: number,
      rightX: number,
      rightZ: number,
      out: NpcAudioSource[]
    ) => {
      out.length = 0;
      const maxDist = 68;
      const maxDistSq = maxDist * maxDist;
      let poolIdx = 0;
      for (let i = 0; i < vehicles.length; i++) {
        const v = vehicles[i];
        if (v.parkState === 'parked') continue;
        if (Math.abs(v.y - playerY) > 18) continue;
        const dx = v.x - playerX;
        const dz = v.z - playerZ;
        const dSq = dx * dx + dz * dz;
        if (dSq > maxDistSq || dSq < 0.0001) continue;
        const dist = Math.sqrt(dSq);

        const pan = Math.max(-0.9, Math.min(0.9, (dx * rightX + dz * rightZ) / Math.max(6, dist)));
        // Line-of-sight unit vector from player to NPC
        const ux = dx / dist;
        const uz = dz / dist;
        const npcVx = v.fx * v.speed;
        const npcVz = v.fz * v.speed;
        // Positive closingSpeed = distance shrinking (pitch up), negative = receding (pitch down)
        const closingSpeed = (playerVx - npcVx) * ux + (playerVz - npcVz) * uz;

        let slot = audioSourcePool[poolIdx];
        if (!slot) {
          slot = {
            id: v.id,
            kind: v.kind,
            archetype: v.archetype,
            dist,
            pan,
            speed: v.speed,
            closingSpeed,
            idling: v.speed < 0.8,
          };
          audioSourcePool.push(slot);
        } else {
          slot.id = v.id;
          slot.kind = v.kind;
          slot.archetype = v.archetype;
          slot.dist = dist;
          slot.pan = pan;
          slot.speed = v.speed;
          slot.closingSpeed = closingSpeed;
          slot.idling = v.speed < 0.8;
        }
        poolIdx++;
        out.push(slot);
      }
      if (out.length > 1) {
        out.sort((a, b) => a.dist - b.dist);
        if (out.length > 4) out.length = 4;
      }
    },

    getMapDots: () => {
      const n = vehicles.length;
      if (mapDotsPool.length > n) {
        mapDotsPool.length = n;
      }
      for (let i = 0; i < n; i++) {
        const v = vehicles[i];
        const rx = Math.round(v.x);
        const rz = Math.round(v.z);
        if (i < mapDotsPool.length) {
          mapDotsPool[i].x = rx;
          mapDotsPool[i].z = rz;
        } else {
          mapDotsPool.push({ x: rx, z: rz });
        }
      }
      return mapDotsPool.slice();
    },

    dispose: () => {
      clearVehicles();
      shared.dispose();
    },
  };
}
