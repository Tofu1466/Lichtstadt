import * as THREE from 'three';
import { batchStaticMeshes } from './meshBatcher';
import { buildIslandArchitecture } from './architectureBuilder';
import { BenchSpot, buildBeachArea } from './beachBuilder';
import { createPedestrianSystem } from './characters';
import { createChunkedTerrain } from './chunkTerrain';
import {
  AIRPORT_CENTER,
  AIRPORT_RUNWAY,
  CITY_Y,
  createIslandModel,
  FOREST_CLEARING,
  getRoadSidePoint,
  IslandModel,
  JunctionSpec,
  LIGHTHOUSE_POS,
  MOUNTAIN_PEAK,
  QUARRY_CENTER,
  TUNNEL_MAIN,
  RoadDefinition,
  RoadSample,
  ROUNDABOUT_CENTER,
  ROUNDABOUT_OUTER_R,
  SUMMIT_TURNAROUND_R,
  WEST_HARBOR_CENTER,
  hasMountainGuardrail,
  isNearAnyOpenPortal,
  projectOntoTunnel,
} from './islandTerrain';
import { buildIslandNature } from './natureBuilder';
import { buildWorldLandmarks } from './worldLandmarks';
import {
  buildRoadFurniture,
  RoadSignSpec,
  TrafficLightSpec,
} from './roadFurniture';
import { CityTextureAtlas } from './textures';
import {
  CityCollider,
  LightingMood,
  MiniMapData,
  TrafficLane,
} from './types';
import { createVolumetricConeMaterial } from './volumetricLight';
import {
  buildConformingLampPoolsGeometry,
  StreetLampPoolSpec,
} from './groundLightProjection';

export interface GeneratedWorld {
  group: THREE.Group;
  island: IslandModel;
  colliders: CityCollider[];
  benches: BenchSpot[];
  miniMap: MiniMapData;
  trafficLanes: TrafficLane[];
  spawnPoint: { x: number; y: number; z: number; heading: number };
  getExtraWalkY: (x: number, z: number) => number | null;
  updateLighting: (mood: LightingMood) => void;
  updateAnimation: (elapsed: number, dt?: number, playerX?: number, playerZ?: number) => void;
  dispose: () => void;
}

/** Smoothly builds an indexed 3D road ribbon along sampled spline points with arc-length UVs */
function createRoadRibbonGeo(
  road: RoadDefinition,
  halfWidth: number,
  yOffset = 0,
  slabDepth = 0
): THREE.BufferGeometry {
  const samples = road.samples;
  const n = samples.length;
  const closed = road.closed;
  const count = closed ? n + 1 : n;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < count; i++) {
    const s = samples[i % n];
    const distS = i === n ? road.totalLength : s.s;
    const vCoord = distS / 14;
    const lx = s.x - s.rx * halfWidth;
    const lz = s.z - s.rz * halfWidth;
    const rx = s.x + s.rx * halfWidth;
    const rz = s.z + s.rz * halfWidth;
    const y = s.y + yOffset;

    positions.push(lx, y, lz);
    positions.push(rx, y, rz);
    uvs.push(0, vCoord);
    uvs.push(1, vCoord);
  }

  for (let i = 0; i < count - 1; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, c, b, d, c);
  }

  if (slabDepth > 0) {
    const baseOffset = positions.length / 3;
    for (let i = 0; i < count; i++) {
      const s = samples[i % n];
      const lx = s.x - s.rx * halfWidth;
      const lz = s.z - s.rz * halfWidth;
      const rx = s.x + s.rx * halfWidth;
      const rz = s.z + s.rz * halfWidth;
      const yTop = s.y + yOffset;
      const yBot = yTop - slabDepth;
      positions.push(lx, yTop, lz, lx, yBot, lz, rx, yTop, rz, rx, yBot, rz);
      uvs.push(0, i * 0.2, 0, i * 0.2, 1, i * 0.2, 1, i * 0.2);
    }
    for (let i = 0; i < count - 1; i++) {
      const o0 = baseOffset + i * 4;
      const o1 = baseOffset + (i + 1) * 4;
      indices.push(o0, o1, o0 + 1, o0 + 1, o1, o1 + 1);
      indices.push(o0 + 2, o0 + 3, o1 + 2, o0 + 3, o1 + 3, o1 + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Builds a thin raised guardrail or bridge parapet ribbon along one side of a sample subset */
function createEdgeBarrierGeo(
  samples: RoadSample[],
  side: -1 | 1,
  halfRoadW: number,
  height: number,
  bottomOffset: number,
  thickness: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const rInner = halfRoadW;
    const rOuter = halfRoadW + thickness;
    const ix = s.x + s.rx * side * rInner;
    const iz = s.z + s.rz * side * rInner;
    const ox = s.x + s.rx * side * rOuter;
    const oz = s.z + s.rz * side * rOuter;
    const y0 = s.y + bottomOffset;
    const y1 = s.y + height;
    positions.push(ix, y0, iz, ix, y1, iz, ox, y1, oz, ox, y0, oz);
  }

  for (let i = 0; i < samples.length - 1; i++) {
    const a = i * 4;
    const b = (i + 1) * 4;
    if (side === 1) {
      indices.push(a, a + 1, b, a + 1, b + 1, b);
      indices.push(a + 1, a + 2, b + 1, a + 2, b + 2, b + 1);
      indices.push(a + 2, a + 3, b + 2, a + 3, b + 3, b + 2);
      indices.push(a + 3, a, b + 3, a, b, b + 3); // bottom face
    } else {
      indices.push(a, b, a + 1, a + 1, b, b + 1);
      indices.push(a + 1, b + 1, a + 2, a + 2, b + 1, b + 2);
      indices.push(a + 2, b + 2, a + 3, a + 3, b + 2, b + 3);
      indices.push(a, a + 3, b, a + 3, b + 3, b); // bottom face
    }
  }

  // Dedicated flat-normal solid end caps so barrier ends are never hollow/transparent
  if (samples.length >= 2) {
    const addCap = (sampleIdx: number, isStart: boolean) => {
      const s = samples[sampleIdx];
      const rInner = halfRoadW;
      const rOuter = halfRoadW + thickness;
      const ix = s.x + s.rx * side * rInner;
      const iz = s.z + s.rz * side * rInner;
      const ox = s.x + s.rx * side * rOuter;
      const oz = s.z + s.rz * side * rOuter;
      const y0 = s.y + bottomOffset;
      const y1 = s.y + height;
      const base = positions.length / 3;
      positions.push(ix, y0, iz, ix, y1, iz, ox, y1, oz, ox, y0, oz);
      // side=+1: U×R = +T; side=-1: U×(-R) = -T
      const flip = (side === 1) === isStart;
      if (flip) {
        indices.push(base, base + 3, base + 2, base, base + 2, base + 1);
      } else {
        indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    };
    addCap(0, true);
    addCap(samples.length - 1, false);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a REAL flared asphalt intersection polygon (T-junction or X-junction)
 * with straight outer edges and smooth concave corner fillets — NO bulging circles!
 */
function createFlaredJunctionGeo(j: JunctionSpec, yOffset: number): THREE.BufferGeometry {
  const mLen = Math.hypot(j.mainTx, j.mainTz) || 1;
  const mx = j.mainTx / mLen;
  const mz = j.mainTz / mLen;
  let px = -mz;
  let pz = mx;
  if (j.sideTx * px + j.sideTz * pz < 0) {
    px = -px;
    pz = -pz;
  }

  const mhw = j.mainWidth * 0.5;
  const shw = j.sideWidth * 0.5;
  const fl = j.flare;

  const toShape = (u: number, v: number) =>
    new THREE.Vector2(j.x + mx * u + px * v, -(j.z + mz * u + pz * v));

  const addQuadCurve = (
    pts: THREE.Vector2[],
    p0: THREE.Vector2,
    pc: THREE.Vector2,
    p1: THREE.Vector2,
    segs = 8
  ) => {
    for (let i = 1; i <= segs; i++) {
      const t = i / segs;
      const omt = 1 - t;
      pts.push(
        new THREE.Vector2(
          omt * omt * p0.x + 2 * omt * t * pc.x + t * t * p1.x,
          omt * omt * p0.y + 2 * omt * t * pc.y + t * t * p1.y
        )
      );
    }
  };

  let outline: THREE.Vector2[] = [];
  if (j.kind === 'tee') {
    const pBL = toShape(-(shw + fl), -mhw);
    const pBR = toShape(shw + fl, -mhw);
    const pTR = toShape(shw + fl, mhw);
    const pRC = toShape(shw, mhw);
    const pRT = toShape(shw, mhw + fl);
    const pLT = toShape(-shw, mhw + fl);
    const pLC = toShape(-shw, mhw);
    const pTL = toShape(-(shw + fl), mhw);
    outline.push(pBL, pBR, pTR);
    addQuadCurve(outline, pTR, pRC, pRT);
    outline.push(pLT);
    addQuadCurve(outline, pLT, pLC, pTL);
  } else {
    const pN1 = toShape(-shw, -(mhw + fl));
    const pN2 = toShape(shw, -(mhw + fl));
    const pE1 = toShape(shw + fl, -mhw);
    const pE2 = toShape(shw + fl, mhw);
    const pS1 = toShape(shw, mhw + fl);
    const pS2 = toShape(-shw, mhw + fl);
    const pW1 = toShape(-(shw + fl), mhw);
    const pW2 = toShape(-(shw + fl), -mhw);
    outline.push(pN1, pN2);
    addQuadCurve(outline, pN2, toShape(shw, -mhw), pE1);
    outline.push(pE2);
    addQuadCurve(outline, pE2, toShape(shw, mhw), pS1);
    outline.push(pS2);
    addQuadCurve(outline, pS2, toShape(-shw, mhw), pW1);
    outline.push(pW2);
    addQuadCurve(outline, pW2, toShape(-shw, -mhw), pN1);
  }

  if (THREE.ShapeUtils.isClockWise(outline)) {
    outline = outline.reverse();
  }

  const shape = new THREE.Shape(outline);
  const geo = new THREE.ShapeGeometry(shape, 1);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, pos.getX(i) / 14, pos.getZ(i) / 14);
  }
  uv.needsUpdate = true;
  geo.translate(0, j.y + yOffset, 0);
  geo.computeVertexNormals();
  return geo;
}

function addCableStrut(
  parent: THREE.Group,
  a: THREE.Vector3,
  b: THREE.Vector3,
  radius: number,
  mat: THREE.Material,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T
) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  if (len < 0.1) return;
  const geo = trackGeo(new THREE.CylinderGeometry(radius, radius, len, 6));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  parent.add(mesh);
}

export function generateIslandWorld(
  atlas: CityTextureAtlas,
  initialMood: LightingMood
): GeneratedWorld {
  const island = createIslandModel();
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const colliders: CityCollider[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  // --- 1. Chunked 2-Stage LOD Island Terrain (16x9 tiles, skirts & world-space PBR splat shader) ---
  const chunkedTerrain = createChunkedTerrain(
    island,
    atlas,
    island.spawnPoint.x,
    island.spawnPoint.z
  );
  group.add(chunkedTerrain.group);

  // --- 2. Roads, Solid Edge Lines, Flared Intersections, Zebra Crosswalks & Right-Lane Stop Lines ---
  const roadAsphaltTex = atlas.asphaltMap.clone();
  roadAsphaltTex.repeat.set(1, 1);
  roadAsphaltTex.needsUpdate = true;
  disposables.push(roadAsphaltTex);

  const roadRoughTex = atlas.asphaltRoughness.clone();
  roadRoughTex.repeat.set(1, 1);
  roadRoughTex.needsUpdate = true;
  disposables.push(roadRoughTex);

  const roadMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: roadAsphaltTex,
      roughnessMap: roadRoughTex,
      roughness: initialMood.roadRoughness,
      metalness: 0.04,
      color: 0x626a78,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );

  const gravelRoadMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: atlas.terrainDetailMap,
      roughness: 0.96,
      metalness: 0.01,
      color: 0x9b907a,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );

  const forestRoadMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: atlas.forestMudMap,
      roughness: 0.99,
      metalness: 0.0,
      color: 0xffffff,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );

  const concreteMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x5c6470, roughness: 0.88, metalness: 0.06 })
  );
  const bridgeSteelMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3b4452, roughness: 0.45, metalness: 0.65 })
  );
  const cableMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xb5bec9, roughness: 0.32, metalness: 0.82 })
  );
  const railMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x7b8594, roughness: 0.42, metalness: 0.72 })
  );

  const laneDashMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xe2e6ee,
      transparent: true,
      opacity: 0.82,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })
  );

  const crosswalkMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xf2f5fa,
      transparent: true,
      opacity: 0.94,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -5,
    })
  );

  const isInsideAnyJunction = (x: number, z: number, extraPad = 0.0): boolean => {
    for (let i = 0; i < island.junctions.length; i++) {
      const jp = island.junctions[i];
      const r = Math.max(jp.mainWidth, jp.sideWidth) * 0.5 + jp.flare * 0.58 + extraPad;
      if (Math.hypot(x - jp.x, z - jp.z) < r) return true;
    }
    return false;
  };

  const isInsideTeeOpening = (x: number, z: number, roadId: string): boolean => {
    for (const jp of island.junctions) {
      if (jp.kind !== 'tee') continue;
      const dx = x - jp.x;
      const dz = z - jp.z;
      const dotSide = dx * jp.sideTx + dz * jp.sideTz;
      if (dotSide < -1.0) continue; // opposite straight outer edge stays SOLID!
      const along = Math.abs(dx * jp.mainTx + dz * jp.mainTz);
      if (along < jp.sideWidth * 0.5 + jp.flare * 0.78 && Math.hypot(dx, dz) < jp.mainWidth + jp.flare + 6) {
        if (roadId === 'coastal_highway' || jp.id === 'ev_lighthouse_tee') return true;
      }
    }
    return false;
  };

  const isNearRoundabout = (x: number, z: number, extraPad = 1.5): boolean =>
    Math.hypot(x - ROUNDABOUT_CENTER.x, z - ROUNDABOUT_CENTER.z) <
    ROUNDABOUT_OUTER_R + extraPad;

  const isNearSummit = (x: number, z: number, extraPad = 0.0): boolean =>
    Math.hypot(x - MOUNTAIN_PEAK.x, z - MOUNTAIN_PEAK.z) <
    SUMMIT_TURNAROUND_R + extraPad;

  const dashMatrices: THREE.Matrix4[] = [];
  const edgeMatrices: THREE.Matrix4[] = [];
  const zebraMatrices: THREE.Matrix4[] = [];
  const lampBasePositions: Array<{ x: number; y: number; z: number; yaw: number }> = [];
  const lampBulbPositions: THREE.Vector3[] = [];
  const lampPoolSpecs: StreetLampPoolSpec[] = [];

  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _p = new THREE.Vector3();
  const _s = new THREE.Vector3();
  const _fwd = new THREE.Vector3();
  const _up = new THREE.Vector3(0, 1, 0);
  const _right = new THREE.Vector3();
  const _rotMat = new THREE.Matrix4();

  for (const road of island.roads) {
    const isRoundabout = road.id === 'central_roundabout';
    const isMainHw = road.id === 'coastal_highway';
    const isMountain = road.id === 'mountain_pass';
    const isGravel = road.kind === 'gravel';
    const isForest = road.kind === 'forest';
    const isTunnel = road.kind === 'tunnel';

    // Crisp layer hierarchy avoids Z-fighting between intersecting road ribbons!
    const topYOffset = isRoundabout
      ? 0.074
      : isMainHw
        ? 0.068
        : isTunnel
          ? 0.052
          : isMountain
            ? 0.056
            : isGravel || isForest
              ? 0.08
              : 0.062;

    const rMat = isGravel ? gravelRoadMat : isForest ? forestRoadMat : roadMat;
    const ribbonDepth = isGravel || isForest ? 0.55 : 0;
    const ribbonGeo = trackGeo(createRoadRibbonGeo(road, road.width * 0.5, topYOffset, ribbonDepth));
    const ribbon = new THREE.Mesh(ribbonGeo, rMat);
    ribbon.receiveShadow = true;
    group.add(ribbon);

    if (road.kind !== 'city' && !isTunnel && !isGravel && !isForest || road.id === 'harbor_pier') {
      const shoulderGeo = trackGeo(
        createRoadRibbonGeo(road, road.width * 0.5 + 0.85, -0.14, 1.4)
      );
      const shoulder = new THREE.Mesh(shoulderGeo, concreteMat);
      shoulder.receiveShadow = true;
      group.add(shoulder);
    }

    const samples = road.samples;
    const n = samples.length;

    // 1. Dashed Center Markings (skip gravel & forest trails for authentic natural look!)
    if (!isGravel && !isForest) {
      for (let i = 0; i < n; i += 2) {
        const sp = samples[i];
        if (
          !isRoundabout &&
          (isInsideAnyJunction(sp.x, sp.z, 2.2) ||
            isNearRoundabout(sp.x, sp.z, 5.2) ||
            (isMountain && isNearSummit(sp.x, sp.z, 1.4)))
        ) {
          continue;
        }
        if (road.id === 'tunnel_exit') {
          const tpMain = projectOntoTunnel(TUNNEL_MAIN, sp.x, sp.z);
          if (sp.s < 24 || Math.abs(tpMain.side) < TUNNEL_MAIN.halfW + 1.8) {
            continue;
          }
        }

        _fwd.set(sp.tx, sp.ty, sp.tz).normalize();
        _right.set(sp.rx, 0, sp.rz).normalize();
        _up.crossVectors(_right, _fwd).normalize();
        _rotMat.makeBasis(_right, _up, _fwd.clone().negate());
        _q.setFromRotationMatrix(_rotMat);

        _p.set(sp.x, sp.y + topYOffset + 0.04, sp.z);
        _s.set(0.26, 0.04, isRoundabout ? 2.5 : 3.2);
        _m.compose(_p, _q, _s);
        dashMatrices.push(_m.clone());
      }
    }

    // 2. SOLID Continuous White Outer Edge Lines on Highway, Bridges & Mountain Road!
    if (road.kind === 'highway' || road.kind === 'mountain') {
      const edgeOff = road.width * 0.5 - 0.52;
      const segCount = road.closed ? n : n - 1;
      for (let i = 0; i < segCount; i++) {
        const a = samples[i];
        const b = samples[(i + 1) % n];
        const segLen = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
        if (segLen < 0.2) continue;

        for (const side of [-1, 1]) {
          const ax = a.x + a.rx * side * edgeOff;
          const az = a.z + a.rz * side * edgeOff;
          const bx = b.x + b.rx * side * edgeOff;
          const bz = b.z + b.rz * side * edgeOff;
          const mx = (ax + bx) * 0.5;
          const my = (a.y + b.y) * 0.5 + topYOffset + 0.036;
          const mz = (az + bz) * 0.5;

          if (isInsideTeeOpening(mx, mz, road.id)) continue;
          if (isMainHw && side === 1 && TUNNEL_MAIN.junctionGap) {
            const tp = projectOntoTunnel(TUNNEL_MAIN, mx, mz);
            if (
              tp.along >= TUNNEL_MAIN.junctionGap.startAlong - 4 &&
              tp.along <= TUNNEL_MAIN.junctionGap.endAlong + 4 &&
              Math.abs(tp.side) < TUNNEL_MAIN.halfW + 3
            ) {
              continue;
            }
          }
          if (isMountain && (isInsideAnyJunction(mx, mz, 1.8) || isNearSummit(mx, mz, 0.8))) continue;

          _fwd.set(bx - ax, b.y - a.y, bz - az).normalize();
          _right.crossVectors(_fwd, _up.set(0, 1, 0)).normalize();
          const lineUp = new THREE.Vector3().crossVectors(_right, _fwd).normalize();
          _rotMat.makeBasis(_right, lineUp, _fwd.clone().negate());
          _q.setFromRotationMatrix(_rotMat);

          _p.set(mx, my, mz);
          _s.set(0.22, 0.038, segLen + 0.16);
          _m.compose(_p, _q, _s);
          edgeMatrices.push(_m.clone());
        }
      }
    }

    // 3. Streetlamps (skip roundabout, gravel, forest, and tunnel interiors)
    if (isRoundabout || isGravel || isForest || isTunnel) continue;
    const isEastVillage =
      road.id === 'east_village_ns' || road.id === 'east_lighthouse_road';
    const lampEvery = road.kind === 'city' ? (isEastVillage ? 5 : 6) : road.kind === 'highway' ? 9 : 11;
    for (let i = 2; i < n - 1; i += lampEvery) {
      const sp = samples[i];
      if (sp.isBridge || sp.kind === 'tunnel') continue;
      if (
        isInsideAnyJunction(sp.x, sp.z, 3.0) ||
        isNearRoundabout(sp.x, sp.z, 4.0) ||
        isNearAnyOpenPortal(sp.x, sp.z, 26, 14) ||
        (isMountain && isNearSummit(sp.x, sp.z, 3.5))
      ) continue;

      const side = (Math.floor(i / lampEvery) % 2 === 0 ? 1 : -1) as 1 | -1;
      const offset = road.width * 0.5 + (road.kind === 'city' ? 1.25 : 1.45);
      const lx = sp.x + sp.rx * side * offset;
      const lz = sp.z + sp.rz * side * offset;
      if (
        isInsideAnyJunction(lx, lz, 2.2) ||
        isNearRoundabout(lx, lz, 2.5) ||
        isNearAnyOpenPortal(lx, lz, 26, 14) ||
        (isMountain && isNearSummit(lx, lz, 3.0))
      ) continue;

      const ly = road.kind === 'city' && road.id !== 'harbor_pier' ? sp.y + 0.14 : sp.y - 0.05;
      const yaw = Math.atan2(-sp.rx * side, -sp.rz * side);
      lampBasePositions.push({ x: lx, y: ly, z: lz, yaw });

      const bx = lx - sp.rx * side * 2.0;
      const bz = lz - sp.rz * side * 2.0;
      lampBulbPositions.push(new THREE.Vector3(bx, ly + 6.9, bz));
      lampPoolSpecs.push({
        x: bx,
        y: sp.y + 0.06,
        z: bz,
        tx: sp.tx,
        tz: sp.tz,
        rx: sp.rx,
        rz: sp.rz,
        isBridge: sp.isBridge,
      });
    }
  }

  // Real Flared Asphalt Intersection Aprons
  for (const jp of island.junctions) {
    const jGeo = trackGeo(createFlaredJunctionGeo(jp, 0.06));
    const jMesh = new THREE.Mesh(jGeo, roadMat);
    jMesh.receiveShadow = true;
    group.add(jMesh);
  }

  // Crisp RIGHT-LANE ONLY German Stop Lines (Haltelinien) — derived strictly from approach vector!
  for (const sl of island.stopLines) {
    const inX = -sl.outX;
    const inZ = -sl.outZ;
    const rightPt = getRoadSidePoint(sl.x, sl.z, inX, inZ, 1, sl.roadWidth * 0.25, 0);
    const rightX = -inZ;
    const rightZ = inX;
    const lineWidth = sl.roadWidth * 0.40;

    _fwd.set(inX, 0, inZ).normalize();
    _right.set(rightX, 0, rightZ).normalize();
    _up.set(0, 1, 0);
    _rotMat.makeBasis(_right, _up, _fwd.clone().negate());
    _q.setFromRotationMatrix(_rotMat);

    _p.set(rightPt.x, sl.y + 0.135, rightPt.z);
    _s.set(lineWidth, 0.045, 0.62);
    _m.compose(_p, _q, _s);
    zebraMatrices.push(_m.clone());
  }

  // Crisp White Zebra Crosswalks (ONLY between real raised sidewalks!)
  for (const cw of island.crosswalks) {
    const len = Math.hypot(cw.dx, cw.dz) || 1;
    const fx = cw.dx / len;
    const fz = cw.dz / len;
    const rx = -fz;
    const rz = fx;
    _fwd.set(fx, 0, fz);
    _right.set(rx, 0, rz);
    _up.set(0, 1, 0);
    _rotMat.makeBasis(_right, _up, _fwd.clone().negate());
    _q.setFromRotationMatrix(_rotMat);

    const usableW = cw.roadWidth - 1.2;
    const stripeCount = Math.max(4, Math.floor(usableW / 1.45));
    for (let i = 0; i < stripeCount; i++) {
      const t = stripeCount === 1 ? 0 : i / (stripeCount - 1) - 0.5;
      const off = t * usableW;
      _p.set(cw.x + rx * off, cw.y + 0.125, cw.z + rz * off);
      _s.set(0.62, 0.04, 2.7);
      _m.compose(_p, _q, _s);
      zebraMatrices.push(_m.clone());
    }
  }

  // Solid grounded summit turnaround plaza (deep masonry retaining base + flush asphalt top — zero floating edge!)
  {
    const baseGeo = trackGeo(
      new THREE.CylinderGeometry(SUMMIT_TURNAROUND_R + 0.65, SUMMIT_TURNAROUND_R + 8.5, 26.0, 40)
    );
    const baseMesh = new THREE.Mesh(baseGeo, concreteMat);
    baseMesh.position.set(MOUNTAIN_PEAK.x, MOUNTAIN_PEAK.y - 12.99, MOUNTAIN_PEAK.z);
    baseMesh.receiveShadow = true;
    baseMesh.castShadow = true;
    group.add(baseMesh);

    const apronGeo = trackGeo(
      new THREE.CylinderGeometry(SUMMIT_TURNAROUND_R - 0.1, SUMMIT_TURNAROUND_R - 0.1, 0.14, 40)
    );
    const apron = new THREE.Mesh(apronGeo, roadMat);
    apron.position.set(MOUNTAIN_PEAK.x, MOUNTAIN_PEAK.y - 0.01, MOUNTAIN_PEAK.z);
    apron.receiveShadow = true;
    group.add(apron);
  }

  // Mountain road guardrails (exact same range as engine.ts collision via hasMountainGuardrail!)
  const mtnRoad = island.roads.find((r) => r.id === 'mountain_pass');
  if (mtnRoad) {
    const railSamples = mtnRoad.samples.filter((s) =>
      hasMountainGuardrail(s.x, s.y, s.z)
    );
    if (railSamples.length > 2) {
      const rL = trackGeo(createEdgeBarrierGeo(railSamples, -1, mtnRoad.width * 0.5 + 0.15, 0.95, 0.28, 0.3));
      const rR = trackGeo(createEdgeBarrierGeo(railSamples, 1, mtnRoad.width * 0.5 + 0.15, 0.95, 0.28, 0.3));
      group.add(new THREE.Mesh(rL, railMat), new THREE.Mesh(rR, railMat));
    }
  }

  // --- 3. German StVO Traffic Signs (mathematically guaranteed RIGHT side!) & Clean Major-Intersection Traffic Lights ---
  const roadSigns: RoadSignSpec[] = [];
  const trafficLights: TrafficLightSpec[] = [];

  // A. STOP / Vorfahrt gewähren signs automatically placed beside every stop line on the driver's RIGHT side!
  for (const sl of island.stopLines) {
    const inX = -sl.outX;
    const inZ = -sl.outZ;
    const sideOff = sl.signSideOffset ?? sl.roadWidth * 0.5 + 1.35;
    const sp = getRoadSidePoint(sl.x, sl.z, inX, inZ, 1, sideOff, -0.75);
    const groundY = island.terrainHeightAt(sp.x, sp.z);
    const signY = groundY < sl.y - 0.05 ? Math.max(sl.y - 0.45, groundY - 0.05) : sl.y;
    roadSigns.push({
      kind: sl.signKind ?? 'stop',
      x: sp.x,
      y: signY,
      z: sp.z,
      faceX: sp.faceX,
      faceZ: sp.faceZ,
    });
  }

  // B. Kreisverkehr + Vorfahrt gewähren sign combo on the exact RIGHT side of all 4 roundabout approaches!
  const rcX = ROUNDABOUT_CENTER.x;
  const rcZ = ROUNDABOUT_CENTER.z;
  const rbSignD = ROUNDABOUT_OUTER_R + 7.2;
  const rbApproaches: Array<[number, number, number, number, number]> = [
    [rcX, rcZ + rbSignD, 0, -1, 12.5], // South approach heading North (-Z)
    [rcX, rcZ - rbSignD, 0, 1, 12.5],  // North approach heading South (+Z)
    [rcX - rbSignD, rcZ, 1, 0, 11.5],  // West approach heading East (+X)
    [rcX + rbSignD, rcZ, -1, 0, 11.5], // East approach heading West (-X)
  ];
  for (const [ax, az, fx, fz, rw] of rbApproaches) {
    const sp = getRoadSidePoint(ax, az, fx, fz, 1, rw * 0.5 + 1.25, 0);
    roadSigns.push({
      kind: 'roundabout',
      x: sp.x,
      y: CITY_Y + 0.14,
      z: sp.z,
      faceX: sp.faceX,
      faceZ: sp.faceZ,
      withYieldBelow: true,
    });
  }

  // C. Vorfahrtstraße (yellow diamond) on the exact RIGHT side of the South & North Boulevards
  for (const [ax, az, fx, fz] of [
    [-128, 162, 1, 0],  // South Blvd heading East
    [-55, 162, 1, 0],   // South Blvd heading East
    [104, 162, 1, 0],   // South Blvd heading East
    [104, -164, -1, 0], // North Blvd heading West
    [-55, -164, -1, 0], // North Blvd heading West
    [-242, 162, 1, 0],  // Approaching mountain pass T-junction eastbound
  ]) {
    const sp = getRoadSidePoint(ax, az, fx, fz, 1, 15.5 * 0.5 + 1.35, 0);
    roadSigns.push({
      kind: 'priority',
      x: sp.x,
      y: CITY_Y + 0.14,
      z: sp.z,
      faceX: sp.faceX,
      faceZ: sp.faceZ,
    });
  }

  // D. Clean German StVO Near-Side Traffic Lights (Ampeln) ONLY on the 4 major central intersections!
  // Cantilever arm hangs cleanly sideways over the driver's right lane from the NEAR-RIGHT corner.
  const signalizedIds = new Set([
    'city_x_-92_18',
    'city_x_64_18',
    'city_x_-20_92',
    'city_x_-20_-84',
  ]);
  for (const jp of island.junctions) {
    if (jp.kind !== 'cross' || !signalizedIds.has(jp.id)) continue;
    const hwX = jp.sideWidth * 0.5 + 1.15;
    const hwZ = jp.mainWidth * 0.5 + 1.15;
    const approaches: Array<[number, number, 'ns' | 'ew']> = [
      [0, -1, 'ns'], // Northbound (from +Z) -> near-right SE corner
      [0, 1, 'ns'],  // Southbound (from -Z) -> near-right NW corner
      [1, 0, 'ew'],  // Eastbound (from -X)  -> near-right SW corner
      [-1, 0, 'ew'], // Westbound (from +X)  -> near-right NE corner
    ];
    for (const [fx, fz, axis] of approaches) {
      // Near-side edge center is -fwd * dist; right curb is +right * sideDist
      const startDist = axis === 'ns' ? hwZ + 2.2 : hwX + 2.2;
      const sideDist = axis === 'ns' ? hwX : hwZ;
      const base = getRoadSidePoint(jp.x, jp.z, fx, fz, 1, sideDist, -startDist);
      trafficLights.push({
        x: base.x,
        y: jp.y + 0.14,
        z: base.z,
        axis,
        faceX: base.faceX,
        faceZ: base.faceZ,
      });
    }
  }

  const furniture = buildRoadFurniture(roadSigns, trafficLights);
  group.add(furniture.group);

  // --- 4. HERO SOUTH CABLE-STAYED BAY BRIDGE ---
  const bridgeGroup = new THREE.Group();
  const sBridge = island.southBridgeSamples;
  const beaconMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xff3b30 }));

  if (sBridge.length > 4) {
    const bw = sBridge[0].width;
    const deckRoad: RoadDefinition = {
      id: 'sb_deck',
      kind: 'bridge',
      width: bw + 2.4,
      closed: false,
      samples: sBridge.map((sp) => ({ ...sp })),
      totalLength: 280,
    };
    const girderGeo = trackGeo(createRoadRibbonGeo(deckRoad, bw * 0.5 + 1.2, -0.35, 2.2));
    bridgeGroup.add(new THREE.Mesh(girderGeo, bridgeSteelMat));

    const pL = trackGeo(createEdgeBarrierGeo(sBridge, -1, bw * 0.5 + 0.2, 1.25, -0.1, 0.55));
    const pR = trackGeo(createEdgeBarrierGeo(sBridge, 1, bw * 0.5 + 0.2, 1.25, -0.1, 0.55));
    bridgeGroup.add(new THREE.Mesh(pL, concreteMat), new THREE.Mesh(pR, concreteMat));

    const pylonIndices = [
      Math.floor(sBridge.length * 0.27),
      Math.floor(sBridge.length * 0.73),
    ];
    for (const pIdx of pylonIndices) {
      const sp = sBridge[pIdx];
      const halfSpan = bw * 0.5 + 1.35;
      const pylonTopY = sp.y + 44;
      const pylonBotY = -12;
      const pylonH = pylonTopY - pylonBotY;

      const legGeo = trackGeo(new THREE.BoxGeometry(2.3, pylonH, 2.6));
      const legL = new THREE.Mesh(legGeo, concreteMat);
      legL.position.set(sp.x - sp.rx * halfSpan, pylonBotY + pylonH * 0.5, sp.z - sp.rz * halfSpan);
      legL.castShadow = true;
      const legR = new THREE.Mesh(legGeo, concreteMat);
      legR.position.set(sp.x + sp.rx * halfSpan, pylonBotY + pylonH * 0.5, sp.z + sp.rz * halfSpan);
      legR.castShadow = true;
      bridgeGroup.add(legL, legR);

      const pierGeo = trackGeo(new THREE.BoxGeometry(7.2, 15, halfSpan * 2 + 5.2));
      const pier = new THREE.Mesh(pierGeo, concreteMat);
      pier.position.set(sp.x, -4.5, sp.z);
      bridgeGroup.add(pier);

      const beamGeo = trackGeo(new THREE.BoxGeometry(2.0, 2.2, halfSpan * 2 + 1.0));
      const beamLow = new THREE.Mesh(beamGeo, bridgeSteelMat);
      beamLow.position.set(sp.x, sp.y - 1.8, sp.z);
      const beamMid = new THREE.Mesh(beamGeo, bridgeSteelMat);
      beamMid.position.set(sp.x, sp.y + 19.5, sp.z);
      const beamTop = new THREE.Mesh(beamGeo, bridgeSteelMat);
      beamTop.position.set(sp.x, pylonTopY - 2.2, sp.z);
      bridgeGroup.add(beamLow, beamMid, beamTop);

      const bGeo = trackGeo(new THREE.SphereGeometry(0.55, 8, 8));
      for (const side of [-1, 1]) {
        const bx = sp.x + sp.rx * side * halfSpan;
        const bz = sp.z + sp.rz * side * halfSpan;
        const beacon = new THREE.Mesh(bGeo, beaconMat);
        beacon.position.set(bx, pylonTopY + 0.6, bz);
        bridgeGroup.add(beacon);
      }

      for (let k = 1; k <= 5; k++) {
        const anchorOffset = k * 3;
        for (const dirSign of [-1, 1]) {
          const targetIdx = pIdx + dirSign * anchorOffset;
          if (targetIdx < 1 || targetIdx >= sBridge.length - 1) continue;
          const tsp = sBridge[targetIdx];
          for (const side of [-1, 1]) {
            const topAnchor = new THREE.Vector3(
              sp.x + sp.rx * side * halfSpan,
              sp.y + 24 + k * 3.4,
              sp.z + sp.rz * side * halfSpan
            );
            const deckAnchor = new THREE.Vector3(
              tsp.x + tsp.rx * side * (bw * 0.5 + 0.6),
              tsp.y + 1.0,
              tsp.z + tsp.rz * side * (bw * 0.5 + 0.6)
            );
            addCableStrut(bridgeGroup, topAnchor, deckAnchor, 0.14, cableMat, trackGeo);
          }
        }
      }
    }

    for (let i = 2; i < sBridge.length - 1; i += 6) {
      const sp = sBridge[i];
      for (const side of [-1, 1]) {
        const off = bw * 0.5 + 0.9;
        const lx = sp.x + sp.rx * side * off;
        const lz = sp.z + sp.rz * side * off;
        const yaw = Math.atan2(-sp.rx * side, -sp.rz * side);
        lampBasePositions.push({ x: lx, y: sp.y + 0.1, z: lz, yaw });
        const bx = lx - sp.rx * side * 2.0;
        const bz = lz - sp.rz * side * 2.0;
        lampBulbPositions.push(new THREE.Vector3(bx, sp.y + 7.0, bz));
        lampPoolSpecs.push({
          x: bx,
          y: sp.y + 0.06,
          z: bz,
          tx: sp.tx,
          tz: sp.tz,
          rx: sp.rx,
          rz: sp.rz,
          isBridge: true,
        });
      }
    }
  }
  group.add(bridgeGroup);

  // --- 5. NORTH MULTI-ARCH COASTAL VIADUCT ---
  const viaductGroup = new THREE.Group();
  const nViaduct = island.northViaductSamples;
  if (nViaduct.length > 4) {
    const vw = nViaduct[0].width;
    const vDeckRoad: RoadDefinition = {
      id: 'nv_deck',
      kind: 'viaduct',
      width: vw + 1.8,
      closed: false,
      samples: nViaduct.map((sp) => ({ ...sp })),
      totalLength: 280,
    };
    const vGirderGeo = trackGeo(createRoadRibbonGeo(vDeckRoad, vw * 0.5 + 0.9, -0.35, 1.8));
    viaductGroup.add(new THREE.Mesh(vGirderGeo, concreteMat));

    const pL = trackGeo(createEdgeBarrierGeo(nViaduct, -1, vw * 0.5 + 0.2, 1.15, -0.1, 0.5));
    const pR = trackGeo(createEdgeBarrierGeo(nViaduct, 1, vw * 0.5 + 0.2, 1.15, -0.1, 0.5));
    viaductGroup.add(new THREE.Mesh(pL, concreteMat), new THREE.Mesh(pR, concreteMat));

    for (let i = 4; i < nViaduct.length - 4; i += 7) {
      const sp = nViaduct[i];
      const h = sp.y + 11.5;
      const pGeo = trackGeo(new THREE.BoxGeometry(3.2, h, vw + 1.8));
      const pier = new THREE.Mesh(pGeo, concreteMat);
      pier.position.set(sp.x, sp.y - 0.8 - h * 0.5, sp.z);
      viaductGroup.add(pier);
    }

    for (let i = 3; i < nViaduct.length - 2; i += 7) {
      const sp = nViaduct[i];
      const side = (i % 2 === 0 ? 1 : -1) as 1 | -1;
      const off = vw * 0.5 + 0.9;
      const lx = sp.x + sp.rx * side * off;
      const lz = sp.z + sp.rz * side * off;
      const yaw = Math.atan2(-sp.rx * side, -sp.rz * side);
      lampBasePositions.push({ x: lx, y: sp.y + 0.1, z: lz, yaw });
      const bx = lx - sp.rx * side * 2.0;
      const bz = lz - sp.rz * side * 2.0;
      lampBulbPositions.push(new THREE.Vector3(bx, sp.y + 7.0, bz));
      lampPoolSpecs.push({
        x: bx,
        y: sp.y + 0.06,
        z: bz,
        tx: sp.tx,
        tz: sp.tz,
        rx: sp.rx,
        rz: sp.rz,
        isBridge: true,
      });
    }
  }
  batchStaticMeshes(bridgeGroup, { cellSize: 0, disposables });
  batchStaticMeshes(viaductGroup, { cellSize: 0, disposables });
  group.add(viaductGroup);

  // --- 6. Instanced Markings ---
  const unitBoxGeo = trackGeo(new THREE.BoxGeometry(1, 1, 1));
  if (dashMatrices.length > 0) {
    const instD = new THREE.InstancedMesh(unitBoxGeo, laneDashMat, dashMatrices.length);
    for (let i = 0; i < dashMatrices.length; i++) instD.setMatrixAt(i, dashMatrices[i]);
    instD.instanceMatrix.needsUpdate = true;
    instD.computeBoundingSphere();
    group.add(instD);
  }
  if (edgeMatrices.length > 0) {
    const instE = new THREE.InstancedMesh(unitBoxGeo, laneDashMat, edgeMatrices.length);
    for (let i = 0; i < edgeMatrices.length; i++) instE.setMatrixAt(i, edgeMatrices[i]);
    instE.instanceMatrix.needsUpdate = true;
    instE.computeBoundingSphere();
    group.add(instE);
  }
  if (zebraMatrices.length > 0) {
    const instZ = new THREE.InstancedMesh(unitBoxGeo, crosswalkMat, zebraMatrices.length);
    for (let i = 0; i < zebraMatrices.length; i++) instZ.setMatrixAt(i, zebraMatrices[i]);
    instZ.instanceMatrix.needsUpdate = true;
    instZ.computeBoundingSphere();
    group.add(instZ);
  }

  // --- 7. Warm Volumetric Streetlamps (UNCHANGED lighting aesthetic!) ---
  const poleGeo = trackGeo(new THREE.CylinderGeometry(0.09, 0.14, 6.8, 7));
  poleGeo.translate(0, 3.4, 0);
  const armGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.14, 2.15));
  armGeo.translate(0, 6.8, 1.02);
  const poleMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x20242c, roughness: 0.42, metalness: 0.85 })
  );
  const bulbGeo = trackGeo(new THREE.BoxGeometry(0.62, 0.18, 0.34));
  const bulbMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffd599 }));

  const lampConeGeo = trackGeo(new THREE.ConeGeometry(3.15, 6.82, 20, 1, true));
  lampConeGeo.translate(0, -3.41, 0);
  const lampConeMat = trackMat(
    createVolumetricConeMaterial({
      color: 0xffc078,
      opacity: initialMood.lampConeOpacity * 2.2,
      edgePower: 2.5,
      falloff: 1.9,
      endSoft: 0.34,
    })
  );

  const lampPoolMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: atlas.lampPoolMap,
      color: 0xffb35c,
      transparent: true,
      opacity: Math.min(0.28, initialMood.streetLampIntensity * 0.24),
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexColors: true,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })
  );

  if (lampBasePositions.length > 0) {
    const instPoles = new THREE.InstancedMesh(poleGeo, poleMat, lampBasePositions.length);
    const instArms = new THREE.InstancedMesh(armGeo, poleMat, lampBasePositions.length);
    const instBulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, lampBulbPositions.length);
    const instCones = new THREE.InstancedMesh(lampConeGeo, lampConeMat, lampBulbPositions.length);

    const _e = new THREE.Euler();
    for (let i = 0; i < lampBasePositions.length; i++) {
      const lb = lampBasePositions[i];
      _e.set(0, lb.yaw, 0);
      _q.setFromEuler(_e);
      _p.set(lb.x, lb.y, lb.z);
      _s.set(1, 1, 1);
      _m.compose(_p, _q, _s);
      instPoles.setMatrixAt(i, _m);
      instArms.setMatrixAt(i, _m);

      _e.set(0, 0, 0);
      _q.setFromEuler(_e);
      _m.compose(lampBulbPositions[i], _q, _s);
      instBulbs.setMatrixAt(i, _m);

      _p.set(lampBulbPositions[i].x, lampBulbPositions[i].y - 0.09, lampBulbPositions[i].z);
      _m.compose(_p, _q, _s);
      instCones.setMatrixAt(i, _m);
    }
    instPoles.instanceMatrix.needsUpdate = true;
    instArms.instanceMatrix.needsUpdate = true;
    instBulbs.instanceMatrix.needsUpdate = true;
    instCones.instanceMatrix.needsUpdate = true;
    instPoles.computeBoundingSphere();
    instArms.computeBoundingSphere();
    instBulbs.computeBoundingSphere();
    instCones.computeBoundingSphere();
    group.add(instPoles, instArms, instBulbs, instCones);
  }

  // --- 8. Nature, World Landmarks & Expanded Architecture ---
  const nature = buildIslandNature(island, atlas, initialMood);
  group.add(nature.group);
  colliders.push(...nature.colliders);

  const landmarks = buildWorldLandmarks(island, atlas);
  group.add(landmarks.group);
  colliders.push(...landmarks.colliders);

  const arch = buildIslandArchitecture(island, atlas, initialMood);
  group.add(arch.group);
  colliders.push(...arch.colliders);

  // Sandy coastal beach, boardwalk, pier, palms, yachts & scenic benches
  const beach = buildBeachArea(island, initialMood);
  group.add(beach.group);
  colliders.push(...beach.colliders);

  // Build surface-conforming streetlamp light pools across sloped roads, bridges, sidewalks & terrain
  if (lampPoolSpecs.length > 0) {
    const getExtraWalkY = (x: number, z: number) => arch.getExtraWalkY(x, z) ?? beach.getSurfaceY(x, z);
    const conformingPoolsGeo = trackGeo(
      buildConformingLampPoolsGeometry(island, getExtraWalkY, lampPoolSpecs, 9.2, 6)
    );
    const lampPoolsMesh = new THREE.Mesh(conformingPoolsGeo, lampPoolMat);
    lampPoolsMesh.frustumCulled = false;
    group.add(lampPoolsMesh);
  }

  // Walking & sitting ambient pedestrians across beach, pier, roundabout plaza & village
  const pedestrians = createPedestrianSystem(beach.benches, beach.walkZone);
  group.add(pedestrians.group);

  // --- 9. Curved 3D Spline Traffic Lanes ---
  const trafficLanes: TrafficLane[] = [];
  const hw = island.mainHighway;
  trafficLanes.push({
    samples: hw.samples.map((sp) => ({ x: sp.x, y: sp.y, z: sp.z, tx: sp.tx, ty: sp.ty, tz: sp.tz })),
    closed: true,
    laneOffset: 3.8,
    dir: 1,
    speedRange: [19, 29],
    vehicleCount: 15,
  });
  trafficLanes.push({
    samples: hw.samples.map((sp) => ({ x: sp.x, y: sp.y, z: sp.z, tx: sp.tx, ty: sp.ty, tz: sp.tz })),
    closed: true,
    laneOffset: 3.8,
    dir: -1,
    speedRange: [18, 28],
    vehicleCount: 15,
  });

  const rb = island.roundaboutRoad;
  trafficLanes.push({
    samples: rb.samples.map((sp) => ({ x: sp.x, y: sp.y, z: sp.z, tx: sp.tx, ty: sp.ty, tz: sp.tz })),
    closed: true,
    laneOffset: 0,
    dir: -1,
    speedRange: [9, 13],
    vehicleCount: 2,
  });

  const southXSt = island.roads.find((r) => r.id === 'south_cross_st');
  if (southXSt) {
    trafficLanes.push({
      samples: southXSt.samples.map((sp) => ({ x: sp.x, y: sp.y, z: sp.z, tx: sp.tx, ty: sp.ty, tz: sp.tz })),
      closed: false,
      laneOffset: 2.7,
      dir: 1,
      speedRange: [10, 14],
      vehicleCount: 2,
    });
  }
  const northXSt = island.roads.find((r) => r.id === 'north_cross_st');
  if (northXSt) {
    trafficLanes.push({
      samples: northXSt.samples.map((sp) => ({ x: sp.x, y: sp.y, z: sp.z, tx: sp.tx, ty: sp.ty, tz: sp.tz })),
      closed: false,
      laneOffset: 2.7,
      dir: -1,
      speedRange: [10, 14],
      vehicleCount: 2,
    });
  }

  // --- 10. MiniMap Data (expanded bounds + quarry, forest, tunnel, service stations) ---
  const miniMap: MiniMapData = {
    halfX: 2450,
    halfZ: 1320,
    centerX: -120,
    centerZ: -120,
    islands: island.coastlines,
    cityZones: island.cityZones,
    beachPoly: beach.beachPoly,
    mountainPeak: { x: MOUNTAIN_PEAK.x, z: MOUNTAIN_PEAK.z, label: MOUNTAIN_PEAK.label },
    lighthouse: { x: LIGHTHOUSE_POS.x, z: LIGHTHOUSE_POS.z },
    quarry: { x: QUARRY_CENTER.x, z: QUARRY_CENTER.z, label: QUARRY_CENTER.label },
    forestLabel: { x: FOREST_CLEARING.x, z: FOREST_CLEARING.z, label: FOREST_CLEARING.label },
    tunnel: {
      x0: TUNNEL_MAIN.x0,
      z0: TUNNEL_MAIN.z0,
      x1: TUNNEL_MAIN.x1,
      z1: TUNNEL_MAIN.z1,
      label: 'Tunnel',
    },
    westHarbor: {
      x: WEST_HARBOR_CENTER.x,
      z: WEST_HARBOR_CENTER.z,
      label: WEST_HARBOR_CENTER.label,
    },
    airport: {
      x: AIRPORT_CENTER.x,
      z: AIRPORT_CENTER.z,
      runwayX: AIRPORT_RUNWAY.x,
      runwayZ0: AIRPORT_RUNWAY.zMin,
      runwayZ1: AIRPORT_RUNWAY.zMax,
      label: AIRPORT_CENTER.label,
    },
    serviceStations: island.serviceStations,
    roads: island.roads.map((r) => ({
      points: r.samples
        .filter((_, idx) => idx % 2 === 0 || idx === r.samples.length - 1)
        .map((sp) => ({ x: sp.x, z: sp.z })),
      width: r.width,
      kind: r.kind,
      closed: r.closed,
    })),
  };

  miniMap.roads.push({
    points: sBridge.map((sp) => ({ x: sp.x, z: sp.z })),
    width: sBridge[0]?.width ?? 15,
    kind: 'bridge',
  });
  miniMap.roads.push({
    points: nViaduct.map((sp) => ({ x: sp.x, z: sp.z })),
    width: nViaduct[0]?.width ?? 15,
    kind: 'viaduct',
  });

  const updateLighting = (mood: LightingMood) => {
    roadMat.roughness = mood.roadRoughness;
    lampConeMat.uniforms.uOpacity.value = mood.lampConeOpacity * 2.2;
    lampConeMat.visible = mood.lampConeOpacity > 0.01;
    lampPoolMat.opacity = Math.min(0.28, mood.streetLampIntensity * 0.24);
    lampPoolMat.visible = mood.streetLampIntensity > 0.05;
    bulbMat.color.setHex(mood.streetLampIntensity > 0.35 ? 0xf5c98a : 0x9aa4b2);
    nature.updateLighting(mood);
    landmarks.updateLighting(mood);
    arch.updateLighting(mood);
    beach.updateLighting(mood);
  };

  const updateAnimation = (
    elapsed: number,
    dt = 0.016,
    playerX = 99999,
    playerZ = 99999
  ) => {
    const on = Math.sin(elapsed * 3.1) > 0.2;
    beaconMat.color.setHex(on ? 0xff3b30 : 0x451212);
    if (playerX < 90000) {
      chunkedTerrain.update(playerX, playerZ, 2);
      nature.updateVisibility(playerX, playerZ);
      nature.updateOceanCenter(playerX, playerZ);
    }
    furniture.updateAnimation(elapsed);
    nature.updateAnimation(elapsed);
    landmarks.updateAnimation(elapsed);
    arch.updateAnimation(elapsed);
    beach.updateAnimation(elapsed);
    pedestrians.update(elapsed, dt, playerX, playerZ);
  };

  return {
    group,
    island,
    colliders,
    benches: [...beach.benches, ...arch.benches],
    miniMap,
    trafficLanes,
    spawnPoint: island.spawnPoint,
    getExtraWalkY: (x: number, z: number) => arch.getExtraWalkY(x, z) ?? beach.getSurfaceY(x, z),
    updateLighting,
    updateAnimation,
    dispose: () => {
      chunkedTerrain.dispose();
      furniture.dispose();
      nature.dispose();
      landmarks.dispose();
      arch.dispose();
      beach.dispose();
      pedestrians.dispose();
      for (const d of disposables) d.dispose();
    },
  };
}
