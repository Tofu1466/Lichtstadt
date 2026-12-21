import * as THREE from 'three';
import { createSeededRandom, randRange } from './random';
import {
  AIRPORT_APRON,
  AIRPORT_RUNWAY,
  FOREST_CLEARING,
  HARBOR_PIER_CENTER,
  IslandModel,
  LIGHTHOUSE_POS,
  MOUNTAIN_PEAK,
  QUARRY_CENTER,
  ROUNDABOUT_CENTER,
  ROUNDABOUT_OUTER_R,
  TERRAIN_CHUNK_SIZE,
  WATER_LEVEL,
  WEST_HARBOR_CENTER,
  isNearAnyOpenPortal,
} from './islandTerrain';
import { CityTextureAtlas } from './textures';
import { CityCollider, LightingMood } from './types';

export interface NatureBuildResult {
  group: THREE.Group;
  oceanMat: THREE.MeshStandardMaterial;
  oceanUniforms: { uTime: { value: number } };
  colliders: CityCollider[];
  updateLighting: (mood: LightingMood) => void;
  updateAnimation: (elapsed: number) => void;
  updateVisibility: (focusX: number, focusZ: number) => void;
  updateOceanCenter: (focusX: number, focusZ: number) => void;
  dispose: () => void;
}

interface NatureChunkEntry {
  worldX: number;
  worldZ: number;
  treeGroup: THREE.Group;
  shrubGroup: THREE.Group;
  shadowMeshes: THREE.InstancedMesh[];
  castingShadow: boolean;
}

function createCurvedTrunkGeo(
  height: number,
  rBottom: number,
  rTop: number,
  curveX: number,
  radialSegs = 7,
  heightSegs = 6
): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(rTop, rBottom, height, radialSegs, heightSegs);
  geo.translate(0, height * 0.5, 0);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = Math.max(0, Math.min(1, y / height));
    const bend = Math.sin(t * Math.PI * 0.72) * curveX * t;
    pos.setX(i, pos.getX(i) + bend);
  }
  geo.computeVertexNormals();
  return geo;
}

function createBroadleafClusterGeo(size: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const planes: Array<{ rx: number; ry: number; rz: number; ox: number; oy: number; oz: number; sc: number }> = [
    { rx: -0.25, ry: 0.0, rz: 0.1, ox: 0, oy: 0, oz: 0, sc: 1.0 },
    { rx: 0.2, ry: Math.PI * 0.36, rz: -0.08, ox: 0.18, oy: 0.32, oz: -0.1, sc: 0.96 },
    { rx: -0.18, ry: Math.PI * 0.71, rz: 0.12, ox: -0.2, oy: 0.18, oz: 0.16, sc: 0.92 },
    { rx: -Math.PI * 0.36, ry: 0.25, rz: 0.0, ox: 0.05, oy: 0.85, oz: 0.05, sc: 0.95 },
    { rx: Math.PI * 0.32, ry: 1.15, rz: 0.08, ox: -0.12, oy: -0.35, oz: -0.14, sc: 0.86 },
  ];

  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const e = new THREE.Euler();
  const q = new THREE.Quaternion();
  let vertOffset = 0;

  for (const p of planes) {
    const hs = size * 0.5 * p.sc;
    e.set(p.rx, p.ry, p.rz);
    q.setFromEuler(e);

    const corners: [number, number, number, number, number][] = [
      [-hs, -hs, -hs * 0.18, 0, 0],
      [hs, -hs, -hs * 0.18, 1, 0],
      [hs, hs, hs * 0.12, 1, 1],
      [-hs, hs, hs * 0.12, 0, 1],
    ];
    for (const [cx, cy, cz, u, tv] of corners) {
      v.set(cx, cy, cz).applyQuaternion(q);
      positions.push(v.x + p.ox, v.y + p.oy, v.z + p.oz);
      n.set(cx * 0.3, 0.55, 0.7).applyQuaternion(q).normalize();
      normals.push(n.x, n.y, n.z);
      uvs.push(u, tv);
    }
    indices.push(
      vertOffset, vertOffset + 1, vertOffset + 2,
      vertOffset, vertOffset + 2, vertOffset + 3
    );
    vertOffset += 4;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

function createPineCanopyGeo(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const tiers = [
    { y: 2.3, r: 2.75, droop: 1.05, rot: 0.0 },
    { y: 3.7, r: 2.38, droop: 0.95, rot: 0.65 },
    { y: 5.05, r: 1.98, droop: 0.85, rot: 1.3 },
    { y: 6.3, r: 1.52, droop: 0.7, rot: 2.0 },
    { y: 7.45, r: 1.06, droop: 0.55, rot: 2.7 },
    { y: 8.35, r: 0.62, droop: 0.42, rot: 0.4 },
  ];

  const segs = 12;
  let offset = 0;

  for (const t of tiers) {
    positions.push(0, t.y + 0.32, 0);
    normals.push(0, 1, 0);
    uvs.push(0.5, 0.5);
    const centerIdx = offset++;

    for (let i = 0; i <= segs; i++) {
      const a = t.rot + (i / segs) * Math.PI * 2;
      const wobble = 0.88 + Math.sin(i * 3.0 + t.y) * 0.12;
      const rad = t.r * wobble;
      const x = Math.cos(a) * rad;
      const z = Math.sin(a) * rad;
      const y = t.y - t.droop * (0.75 + 0.25 * Math.cos(i * 2.0));
      positions.push(x, y, z);
      normals.push(Math.cos(a) * 0.42, 0.86, Math.sin(a) * 0.42);
      uvs.push(0.5 + Math.cos(a) * 0.48, 0.5 + Math.sin(a) * 0.48);
      offset++;
    }

    for (let i = 0; i < segs; i++) {
      indices.push(centerIdx, centerIdx + 1 + i + 1, centerIdx + 1 + i);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createPalmCrownGeo(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const fronds = 7;
  const segs = 5;
  let vOffset = 0;

  for (let f = 0; f < fronds; f++) {
    const yaw = (f / fronds) * Math.PI * 2 + (f % 2) * 0.18;
    const len = 3.8 + (f % 3) * 0.45;
    const droop = 1.65 + (f % 2) * 0.45;
    const lift = 1.25 - (f % 3) * 0.22;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);

    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const dist = t * len;
      const height = Math.sin(t * Math.PI * 0.82) * lift - t * t * droop;
      const halfW = 0.88 * Math.sin(Math.pow(t, 0.72) * Math.PI * 0.96) + 0.12;

      const lx = -sinY * halfW;
      const lz = cosY * halfW;
      const cx = cosY * dist;
      const cz = sinY * dist;

      positions.push(cx - lx, height, cz - lz);
      positions.push(cx + lx, height, cz + lz);
      normals.push(0, 1, 0, 0, 1, 0);
      uvs.push(0, t, 1, t);
    }

    for (let i = 0; i < segs; i++) {
      const a = vOffset + i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    vOffset += (segs + 1) * 2;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createBoulderGeo(): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1.0, 1);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n =
      0.78 +
      0.22 * Math.sin(x * 3.1 + y * 2.4) +
      0.16 * Math.cos(z * 3.7 - x * 2.1);
    const flattenY = y < 0 ? 0.56 : 0.76;
    pos.setXYZ(i, x * n * 1.18, y * n * flattenY, z * n);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Minimal indexed BufferGeometry merger for multi-tree grove clusters */
function mergeGeometriesSimple(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIndices = 0;
  for (const g of geos) {
    totalVerts += g.attributes.position.count;
    totalIndices += g.index ? g.index.count : g.attributes.position.count;
  }
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const indices = new Uint32Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;
  for (const g of geos) {
    const pos = g.attributes.position as THREE.BufferAttribute;
    const norm = g.attributes.normal as THREE.BufferAttribute;
    const uv = g.attributes.uv as THREE.BufferAttribute;
    const count = pos.count;
    positions.set(pos.array as Float32Array, vOffset * 3);
    if (norm) normals.set(norm.array as Float32Array, vOffset * 3);
    if (uv) uvs.set(uv.array as Float32Array, vOffset * 2);
    if (g.index) {
      const idx = g.index.array;
      for (let i = 0; i < idx.length; i++) {
        indices[iOffset + i] = idx[i] + vOffset;
      }
      iOffset += idx.length;
    } else {
      for (let i = 0; i < count; i++) {
        indices[iOffset + i] = vOffset + i;
      }
      iOffset += count;
    }
    vOffset += count;
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  out.setIndex(new THREE.BufferAttribute(indices, 1));
  return out;
}

function transformGeoCopy(
  base: THREE.BufferGeometry,
  x: number,
  y: number,
  z: number,
  rotY: number,
  sx: number,
  sy: number,
  sz: number,
  tiltX = 0,
  tiltZ = 0
): THREE.BufferGeometry {
  const copy = base.clone();
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(tiltX, rotY, tiltZ));
  m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz));
  copy.applyMatrix4(m);
  return copy;
}

function createPineGroveClusterGeo(
  baseTrunk: THREE.BufferGeometry,
  baseCrown: THREE.BufferGeometry
): { trunk: THREE.BufferGeometry; crown: THREE.BufferGeometry } {
  const slots = [
    { x: 0.0, z: 0.0, rot: 0.2, sx: 1.12, sy: 1.38, y: -0.05, tx: 0.01, tz: -0.01 },
    { x: -4.2, z: -2.8, rot: 1.4, sx: 1.02, sy: 1.18, y: -0.22, tx: -0.02, tz: 0.02 },
    { x: 4.5, z: -2.1, rot: 2.6, sx: 1.06, sy: 1.28, y: -0.18, tx: 0.02, tz: 0.01 },
    { x: -2.4, z: 4.4, rot: 4.0, sx: 0.96, sy: 1.08, y: -0.26, tx: 0.01, tz: 0.02 },
    { x: 3.1, z: 3.9, rot: 5.1, sx: 1.0, sy: 1.22, y: -0.22, tx: -0.02, tz: -0.01 },
  ];
  const trunks = slots.map((s) =>
    transformGeoCopy(baseTrunk, s.x, s.y, s.z, s.rot, s.sx, s.sy, s.sx, s.tx, s.tz)
  );
  const crowns = slots.map((s) =>
    transformGeoCopy(baseCrown, s.x, s.y, s.z, s.rot, s.sx, s.sy, s.sx, s.tx, s.tz)
  );
  const trunk = mergeGeometriesSimple(trunks);
  const crown = mergeGeometriesSimple(crowns);
  for (const g of trunks) g.dispose();
  for (const g of crowns) g.dispose();
  return { trunk, crown };
}

function createMixedGroveClusterGeo(
  pineTrunk: THREE.BufferGeometry,
  pineCrown: THREE.BufferGeometry,
  leafTrunk: THREE.BufferGeometry,
  leafCrown: THREE.BufferGeometry
): { trunk: THREE.BufferGeometry; pine: THREE.BufferGeometry; leaf: THREE.BufferGeometry } {
  const pineSlots = [
    { x: -3.2, z: -2.6, rot: 0.8, sx: 1.08, sy: 1.32, y: -0.15 },
    { x: 3.8, z: -1.6, rot: 2.2, sx: 1.02, sy: 1.18, y: -0.22 },
    { x: 0.5, z: 4.2, rot: 4.4, sx: 0.98, sy: 1.12, y: -0.24 },
  ];
  const leafSlots = [
    { x: 0.4, z: 0.2, rot: 1.1, sx: 1.14, sy: 1.28, y: -0.12 },
    { x: -3.4, z: 2.8, rot: 3.7, sx: 1.0, sy: 1.14, y: -0.24 },
  ];
  const trunkGeos = [
    ...pineSlots.map((s) => transformGeoCopy(pineTrunk, s.x, s.y, s.z, s.rot, s.sx, s.sy, s.sx)),
    ...leafSlots.map((s) => transformGeoCopy(leafTrunk, s.x, s.y, s.z, s.rot, s.sx, s.sy, s.sx)),
  ];
  const pineGeos = pineSlots.map((s) =>
    transformGeoCopy(pineCrown, s.x, s.y, s.z, s.rot, s.sx, s.sy, s.sx)
  );
  const leafGeos = leafSlots.map((s) =>
    transformGeoCopy(leafCrown, s.x, s.y, s.z, s.rot, s.sx, s.sy, s.sx)
  );
  const trunk = mergeGeometriesSimple(trunkGeos);
  const pine = mergeGeometriesSimple(pineGeos);
  const leaf = mergeGeometriesSimple(leafGeos);
  for (const g of trunkGeos) g.dispose();
  for (const g of pineGeos) g.dispose();
  for (const g of leafGeos) g.dispose();
  return { trunk, pine, leaf };
}

interface ChunkBucket {
  cx: number;
  cz: number;
  broadleafMats: THREE.Matrix4[];
  broadleafColors: THREE.Color[];
  pineMats: THREE.Matrix4[];
  pineColors: THREE.Color[];
  pineGroveMats: THREE.Matrix4[];
  pineGroveColors: THREE.Color[];
  mixedGroveMats: THREE.Matrix4[];
  mixedGroveColors: THREE.Color[];
  palmMats: THREE.Matrix4[];
  palmColors: THREE.Color[];
  boulderMats: THREE.Matrix4[];
  boulderColors: THREE.Color[];
  shrubMats: THREE.Matrix4[];
  shrubColors: THREE.Color[];
}

const TREE_HIDE_DIST = 1850;
const SHRUB_HIDE_DIST = 980;
const OCEAN_SNAP = 40;

export function buildIslandNature(
  island: IslandModel,
  atlas: CityTextureAtlas,
  initialMood: LightingMood
): NatureBuildResult {
  const rng = createSeededRandom(4242);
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

  // --- 1. Expansive Animated PBR Ocean (snaps cleanly under player across 5.12 km map) ---
  const oceanUniforms = { uTime: { value: 0 }, uSunN: { value: 0.5 } };
  const oceanGeo = trackGeo(new THREE.PlaneGeometry(7200, 7200, 120, 120));
  oceanGeo.rotateX(-Math.PI / 2);

  const oceanMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0f2e44,
      roughness: 0.44,
      metalness: 0.16,
    })
  );
  oceanMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = oceanUniforms.uTime;
    shader.uniforms.uSunN = oceanUniforms.uSunN;
    shader.vertexShader =
      `uniform float uTime;\nvarying vec2 vOceanPos;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vec4 wpOcean = modelMatrix * vec4(transformed, 1.0);
         vOceanPos = wpOcean.xz;
         float w1 = sin(wpOcean.x * 0.028 + uTime * 0.95) * 0.22;
         float w2 = cos(wpOcean.z * 0.036 - uTime * 0.72) * 0.18;
         float w3 = sin((wpOcean.x + wpOcean.z) * 0.06 + uTime * 1.35) * 0.09;
         transformed.y += w1 + w2 + w3;`
      );
    shader.fragmentShader =
      `uniform float uTime;\nuniform float uSunN;\nvarying vec2 vOceanPos;\n` +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float shimmer = sin(vOceanPos.x * 0.075 + uTime * 1.25) * cos(vOceanPos.y * 0.085 - uTime * 1.05);
         float ripple = sin(vOceanPos.x * 0.18 - vOceanPos.y * 0.16 + uTime * 1.9);
         float swell = smoothstep(-0.2, 0.9, shimmer * 0.65 + ripple * 0.35);
         float nightDim = mix(0.18, 1.0, uSunN);
         diffuseColor.rgb = mix(diffuseColor.rgb * 0.88, diffuseColor.rgb * mix(1.08, 1.26, uSunN) + vec3(0.02, 0.045, 0.06) * nightDim, swell * 0.48);`
      );
  };
  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.position.y = WATER_LEVEL;
  oceanMesh.receiveShadow = true;
  group.add(oceanMesh);

  // --- 2. Chunked Spatial Buckets for Frustum & Distance Culling ---
  const buckets = new Map<string, ChunkBucket>();
  const getBucket = (x: number, z: number): ChunkBucket => {
    const cx = Math.floor(x / TERRAIN_CHUNK_SIZE);
    const cz = Math.floor(z / TERRAIN_CHUNK_SIZE);
    const key = `${cx},${cz}`;
    let b = buckets.get(key);
    if (!b) {
      b = {
        cx,
        cz,
        broadleafMats: [],
        broadleafColors: [],
        pineMats: [],
        pineColors: [],
        pineGroveMats: [],
        pineGroveColors: [],
        mixedGroveMats: [],
        mixedGroveColors: [],
        palmMats: [],
        palmColors: [],
        boulderMats: [],
        boulderColors: [],
        shrubMats: [],
        shrubColors: [],
      };
      buckets.set(key, b);
    }
    return b;
  };

  const _m = new THREE.Matrix4();
  const _p = new THREE.Vector3();
  const _q = new THREE.Quaternion();
  const _s = new THREE.Vector3();
  const _e = new THREE.Euler();

  // Spatial road-segment clearance index so NO tree or grove ever touches or overhangs a road!
  interface RoadSegEntry {
    ax: number;
    az: number;
    bx: number;
    bz: number;
    abx: number;
    abz: number;
    abLen2: number;
    halfW: number;
  }
  const ROAD_GRID_CELL = 28;
  const roadSegGrid = new Map<string, RoadSegEntry[]>();
  for (const road of island.roads) {
    const samples = road.samples;
    const count = road.closed ? samples.length : samples.length - 1;
    const hw = road.width * 0.5;
    for (let i = 0; i < count; i++) {
      const a = samples[i];
      const b = samples[(i + 1) % samples.length];
      const entry: RoadSegEntry = {
        ax: a.x,
        az: a.z,
        bx: b.x,
        bz: b.z,
        abx: b.x - a.x,
        abz: b.z - a.z,
        abLen2: (b.x - a.x) * (b.x - a.x) + (b.z - a.z) * (b.z - a.z) || 1,
        halfW: hw,
      };
      const minCx = Math.floor((Math.min(a.x, b.x) - hw - 22) / ROAD_GRID_CELL);
      const maxCx = Math.floor((Math.max(a.x, b.x) + hw + 22) / ROAD_GRID_CELL);
      const minCz = Math.floor((Math.min(a.z, b.z) - hw - 22) / ROAD_GRID_CELL);
      const maxCz = Math.floor((Math.max(a.z, b.z) + hw + 22) / ROAD_GRID_CELL);
      for (let cx = minCx; cx <= maxCx; cx++) {
        for (let cz = minCz; cz <= maxCz; cz++) {
          const k = `${cx},${cz}`;
          let arr = roadSegGrid.get(k);
          if (!arr) {
            arr = [];
            roadSegGrid.set(k, arr);
          }
          arr.push(entry);
        }
      }
    }
  }

  const isClearFromRoadEdge = (x: number, z: number, edgePad: number): boolean => {
    const cx = Math.floor(x / ROAD_GRID_CELL);
    const cz = Math.floor(z / ROAD_GRID_CELL);
    const list = roadSegGrid.get(`${cx},${cz}`);
    if (!list) return true;
    for (let i = 0; i < list.length; i++) {
      const seg = list[i];
      const t = Math.max(0, Math.min(1, ((x - seg.ax) * seg.abx + (z - seg.az) * seg.abz) / seg.abLen2));
      const px = seg.ax + seg.abx * t;
      const pz = seg.az + seg.abz * t;
      const req = seg.halfW + edgePad;
      const dx = x - px;
      const dz = z - pz;
      if (dx * dx + dz * dz < req * req) return false;
    }
    return true;
  };

  const isClearForNature = (x: number, z: number, pad: number): boolean => {
    if (!isClearFromRoadEdge(x, z, pad)) return false;
    const ds = island.getDriveSurface(x, z, 50);
    if (ds.onRoad && ds.distFromCenter < ds.roadHalfW + pad) return false;
    // Keep dense city blocks & streets clear of wild forest
    if (x > -178 && x < 162 && z > -178 && z < 176) return false;
    // Keep roundabout clear
    if (Math.hypot(x - ROUNDABOUT_CENTER.x, z - ROUNDABOUT_CENTER.z) < ROUNDABOUT_OUTER_R + 8) return false;
    // Keep East Village straight street, sidewalks & flanking houses clear of wild forest
    if (x > 684 && x < 740 && z > -134 && z < 128) return false;
    // Keep Lighthouse Street, flanking houses, parking lot & terrace clear
    if (x > 734 && x < 884 && z > -32 && z < 34) return false;
    // Keep summit lookout, East viewing balcony & North pavilion clear
    const sx = x - MOUNTAIN_PEAK.x;
    const sz = z - MOUNTAIN_PEAK.z;
    const sDist = Math.hypot(sx, sz);
    if (sDist < 38) return false;
    // Open scenic sightline corridor from summit looking East-Southeast toward the city skyline & bridges
    if (sDist < 210 && sx > 0) {
      const dotVista = (sx * 0.988 + sz * 0.152) / sDist;
      if (dotVista > 0.80) return false;
    }
    // Keep lighthouse terrace & keeper cottage clear
    if (Math.hypot(x - LIGHTHOUSE_POS.x, z - LIGHTHOUSE_POS.z) < 24) return false;
    // Keep expanded harbor pier clear
    if (Math.abs(x - HARBOR_PIER_CENTER.x) < 66 && z > 164 && z < 300) return false;
    // Keep West Harbor quay & bay shoreline clear
    if (
      Math.abs(x - WEST_HARBOR_CENTER.x) < WEST_HARBOR_CENTER.w * 0.5 + 14 &&
      Math.abs(z - WEST_HARBOR_CENTER.z) < WEST_HARBOR_CENTER.d * 0.5 + 14
    ) {
      return false;
    }
    // Keep Northeast Forest Airport runway, overrun approaches, apron & buildings clear
    if (
      x > AIRPORT_APRON.minX - 24 &&
      x < AIRPORT_RUNWAY.x + AIRPORT_RUNWAY.width * 0.5 + 24 &&
      z > AIRPORT_RUNWAY.zMin - 48 &&
      z < AIRPORT_RUNWAY.zMax + 48
    ) {
      return false;
    }
    // Keep Steinbruch quarry pit, terraced haul yard & approaches clear
    if (Math.hypot(x - QUARRY_CENTER.x, z - QUARRY_CENTER.z) < QUARRY_CENTER.radius * 0.82) return false;
    // Keep forest timber clearing & shelter hut open
    if (Math.hypot(x - FOREST_CLEARING.x, z - FOREST_CLEARING.z) < 42) return false;
    // Keep all 3 open alpine tunnel portal approaches & mouths unobstructed
    if (isNearAnyOpenPortal(x, z, 65, 22)) {
      return false;
    }
    // Natural alpine treeline — keep high craggy rock peaks & snow ridges bare
    if (island.terrainHeightAt(x, z) > 106.0) return false;
    // Keep restored SW sandy beach, boardwalk & pier clear
    if (x > -660 && x < -325 && z > 175 && z < 320) return false;
    return true;
  };

  // Coastal palms along the Southern Waterfront, SW Bay & East Peninsula beaches
  for (let x = -1120; x <= 230; x += 26) {
    if (x > -24 && x < 92) continue;
    const pz = 186 + Math.sin(x * 0.012) * 14;
    const h = island.terrainHeightAt(x, pz);
    if (h >= 1.1 && h <= 8.5 && isClearForNature(x, pz, 5.2)) {
      const sc = randRange(rng, 0.92, 1.38);
      _e.set(randRange(rng, -0.05, 0.05), rng() * Math.PI * 2, randRange(rng, -0.05, 0.05));
      _q.setFromEuler(_e);
      _p.set(x, h - 0.55, pz);
      _s.set(sc, sc * randRange(rng, 0.92, 1.18), sc);
      _m.compose(_p, _q, _s);
      const b = getBucket(x, pz);
      b.palmMats.push(_m.clone());
      b.palmColors.push(new THREE.Color().setHSL(randRange(rng, 0.22, 0.31), 0.38, randRange(rng, 0.78, 1.0)));
    }
  }
  for (let x = 560; x <= 860; x += 26) {
    for (const pz of [-174 + Math.sin(x * 0.028) * 12, 168 + Math.cos(x * 0.025) * 12]) {
      const h = island.terrainHeightAt(x, pz);
      if (h >= 1.1 && h <= 8.5 && isClearForNature(x, pz, 5.2)) {
        const sc = randRange(rng, 0.9, 1.3);
        _e.set(0, rng() * Math.PI * 2, 0);
        _q.setFromEuler(_e);
        _p.set(x, h - 0.55, pz);
        _s.set(sc, sc, sc);
        _m.compose(_p, _q, _s);
        const b = getBucket(x, pz);
        b.palmMats.push(_m.clone());
        b.palmColors.push(new THREE.Color().setHSL(randRange(rng, 0.23, 0.31), 0.36, randRange(rng, 0.8, 1.0)));
      }
    }
  }

  // Helper to spawn a tree candidate into chunk buckets
  const trySpawnTree = (x: number, z: number, pineBias: number, allowSkipNoise: boolean) => {
    const h = island.terrainHeightAt(x, z);
    if (h < 2.0) return;
    const n = island.getTerrainNormal(x, z);
    if (n.y < 0.76) return;
    if (!isClearForNature(x, z, 3.8)) return;

    if (allowSkipNoise) {
      const groveNoise =
        Math.sin(x * 0.015 + z * 0.012) * Math.cos(z * 0.017 - x * 0.011);
      if (groveNoise < -0.5 && h < 12) return;
    }

    const rotY = rng() * Math.PI * 2;
    const sc = randRange(rng, 1.05, 1.62);
    _e.set(randRange(rng, -0.03, 0.03), rotY, randRange(rng, -0.03, 0.03));
    _q.setFromEuler(_e);
    _p.set(x, h - 0.58, z);

    const b = getBucket(x, z);
    const isPine = h > 11.0 || rng() < pineBias;
    if (isPine) {
      _s.set(sc * 0.96, sc * randRange(rng, 1.02, 1.48), sc * 0.96);
      _m.compose(_p, _q, _s);
      b.pineMats.push(_m.clone());
      b.pineColors.push(
        new THREE.Color().setHSL(randRange(rng, 0.29, 0.38), randRange(rng, 0.30, 0.48), randRange(rng, 0.80, 1.06))
      );
    } else if (h < 6.0 && rng() < 0.14) {
      _s.set(sc * 0.9, sc * randRange(rng, 0.9, 1.25), sc * 0.9);
      _m.compose(_p, _q, _s);
      b.palmMats.push(_m.clone());
      b.palmColors.push(new THREE.Color().setHSL(randRange(rng, 0.24, 0.32), 0.35, randRange(rng, 0.82, 1.02)));
    } else {
      _s.set(sc, sc * randRange(rng, 0.96, 1.28), sc);
      _m.compose(_p, _q, _s);
      b.broadleafMats.push(_m.clone());
      const hue = rng() < 0.12 ? randRange(rng, 0.14, 0.19) : randRange(rng, 0.24, 0.35);
      b.broadleafColors.push(
        new THREE.Color().setHSL(hue, randRange(rng, 0.34, 0.54), randRange(rng, 0.80, 1.08))
      );
    }
  };

  // Helper to spawn a 5-tree grove cluster (renders 5 tall trees in 1 instance transform!)
  const trySpawnGrove = (x: number, z: number, pineOnlyBias: number) => {
    const h = island.terrainHeightAt(x, z);
    if (h < 2.5) return;
    const n = island.getTerrainNormal(x, z);
    if (n.y < 0.78) return;
    // Strict road-edge clearance so outer trees in the scaled ~8m cluster NEVER touch a road!
    if (!isClearForNature(x, z, 11.4)) return;

    const rotY = rng() * Math.PI * 2;
    const sc = randRange(rng, 1.04, 1.54);
    _e.set(0, rotY, 0);
    _q.setFromEuler(_e);
    _p.set(x, h - 0.55, z);
    _s.set(sc, sc * randRange(rng, 1.05, 1.32), sc);
    _m.compose(_p, _q, _s);

    const b = getBucket(x, z);
    if (rng() < pineOnlyBias) {
      b.pineGroveMats.push(_m.clone());
      b.pineGroveColors.push(
        new THREE.Color().setHSL(randRange(rng, 0.29, 0.38), randRange(rng, 0.30, 0.48), randRange(rng, 0.78, 1.04))
      );
    } else {
      b.mixedGroveMats.push(_m.clone());
      b.mixedGroveColors.push(
        new THREE.Color().setHSL(randRange(rng, 0.25, 0.36), randRange(rng, 0.34, 0.52), randRange(rng, 0.80, 1.06))
      );
    }
  };

  // A. Main island & expanded western/eastern landmasses (incl. outer East islets)
  for (let i = 0; i < 3600; i++) {
    const x = randRange(rng, -2080, 1480);
    const z = randRange(rng, -420, 680);
    const pineBias = x < -280 ? 0.62 : x > 640 ? 0.4 : 0.26;
    trySpawnTree(x, z, pineBias, true);
  }

  // A2. Dense tall multi-tree groves along Western highlands, quarry ridges & mountain flanks
  for (let i = 0; i < 650; i++) {
    const x = randRange(rng, -1980, -760);
    const z = randRange(rng, -460, 440);
    trySpawnGrove(x, z, 0.68);
  }

  // B. SUPER DENSE, TALL, LUSH GREEN northern woodland ("Nordwald") (~13,000+ trees in ~2,600 instances!)
  for (let i = 0; i < 2600; i++) {
    const x = randRange(rng, -1420, 580);
    const z = randRange(rng, -1200, -245);
    trySpawnGrove(x, z, 0.52);
  }

  // B2. Extra tall single pines & vibrant broadleafs framing the narrow muddy forest trails cleanly outside road edges
  for (let i = 0; i < 2900; i++) {
    const x = randRange(rng, -1320, 500);
    const z = randRange(rng, -1140, -245);
    trySpawnTree(x, z, 0.54, false);
  }

  // C. Grounded shoreline, hill & quarry-rim boulders
  for (let i = 0; i < 480; i++) {
    const x = randRange(rng, -2050, 1450);
    const z = randRange(rng, -1080, 620);
    const h = island.terrainHeightAt(x, z);
    if (h < 0.8 || h > 42) continue;
    const n = island.getTerrainNormal(x, z);
    if (n.y < 0.82) continue;
    const isShore = h >= 0.8 && h <= 3.2;
    const isHill = h > 10 && n.y < 0.96;
    if (!isShore && !isHill && rng() > 0.1) continue;
    if (!isClearForNature(x, z, 7.0)) continue;

    const sc = isHill ? randRange(rng, 2.2, 4.4) : randRange(rng, 1.3, 3.2);
    _e.set(rng() * 0.25, rng() * Math.PI * 2, rng() * 0.25);
    _q.setFromEuler(_e);
    _p.set(x, h - sc * 0.58, z);
    _s.set(sc * randRange(rng, 0.9, 1.35), sc * randRange(rng, 0.62, 1.02), sc * randRange(rng, 0.9, 1.35));
    _m.compose(_p, _q, _s);
    const b = getBucket(x, z);
    b.boulderMats.push(_m.clone());
    const tone = randRange(rng, 0.38, 0.56);
    b.boulderColors.push(new THREE.Color(tone * 1.02, tone, tone * 0.96));

    if (sc > 2.2) {
      colliders.push({
        minX: x - sc * 0.72,
        maxX: x + sc * 0.72,
        minZ: z - sc * 0.72,
        maxZ: z + sc * 0.72,
        cx: x,
        cz: z,
        radius: sc * 0.7,
        kind: 'rock',
        baseY: h - sc * 0.6,
        maxY: h + sc * 0.45,
      });
    }
  }

  // D. Low shrubs & woodland undergrowth (culled sooner at SHRUB_HIDE_DIST)
  for (let i = 0; i < 1600; i++) {
    const x = randRange(rng, -1980, 1320);
    const z = randRange(rng, -1080, 560);
    const h = island.terrainHeightAt(x, z);
    if (h < 1.8 || h > 30) continue;
    if (island.getTerrainNormal(x, z).y < 0.8) continue;
    if (!isClearForNature(x, z, 4.8)) continue;
    const sc = randRange(rng, 0.36, 0.74);
    _e.set(0, rng() * Math.PI * 2, 0);
    _q.setFromEuler(_e);
    _p.set(x, h + sc * 0.45, z);
    _s.set(sc * 1.25, sc * 0.82, sc * 1.25);
    _m.compose(_p, _q, _s);
    const b = getBucket(x, z);
    b.shrubMats.push(_m.clone());
    b.shrubColors.push(
      new THREE.Color().setHSL(randRange(rng, 0.22, 0.34), randRange(rng, 0.28, 0.46), randRange(rng, 0.62, 0.86))
    );
  }

  // --- Shared Bark & Alpha-Cutout Foliage Materials & Geometries ---
  const barkMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: atlas.barkMap,
      roughness: 0.94,
      metalness: 0.0,
    })
  );
  const broadleafMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: atlas.broadleafClusterMap,
      alphaTest: 0.36,
      side: THREE.DoubleSide,
      roughness: 0.86,
      metalness: 0.0,
    })
  );
  const pineLeafMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: atlas.pineBoughMap,
      alphaTest: 0.34,
      side: THREE.DoubleSide,
      roughness: 0.88,
      metalness: 0.0,
    })
  );
  const palmLeafMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: atlas.palmFrondMap,
      alphaTest: 0.34,
      side: THREE.DoubleSide,
      roughness: 0.78,
      metalness: 0.0,
    })
  );
  const boulderMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.92,
      metalness: 0.04,
      flatShading: true,
    })
  );

  // Shared tree & boulder geometries reused across every chunk!
  const trunkGeo = trackGeo(createCurvedTrunkGeo(4.4, 0.34, 0.16, 0.32, 7, 5));
  const limbGeo = trackGeo(createCurvedTrunkGeo(2.4, 0.14, 0.06, 0.25, 5, 3));
  limbGeo.rotateZ(0.68);
  limbGeo.translate(0.16, 2.8, 0);
  const limb2Geo = trackGeo(createCurvedTrunkGeo(2.1, 0.12, 0.05, -0.2, 5, 3));
  limb2Geo.rotateZ(-0.62);
  limb2Geo.rotateY(1.2);
  limb2Geo.translate(0.08, 3.1, 0.08);
  const crownGeo = trackGeo(createBroadleafClusterGeo(5.2));
  crownGeo.translate(0.15, 5.1, 0);

  const pTrunkGeo = trackGeo(createCurvedTrunkGeo(7.6, 0.3, 0.09, 0.16, 6, 5));
  const pCrownGeo = trackGeo(createPineCanopyGeo());

  // Multi-tree grove clusters (5 trees per single GPU matrix transform!)
  const pineGrove = createPineGroveClusterGeo(pTrunkGeo, pCrownGeo);
  trackGeo(pineGrove.trunk);
  trackGeo(pineGrove.crown);
  const mixedGrove = createMixedGroveClusterGeo(pTrunkGeo, pCrownGeo, trunkGeo, crownGeo);
  trackGeo(mixedGrove.trunk);
  trackGeo(mixedGrove.pine);
  trackGeo(mixedGrove.leaf);

  const palmTrunkGeo = trackGeo(createCurvedTrunkGeo(8.2, 0.28, 0.14, 0.95, 7, 7));
  const palmCrownGeo = trackGeo(createPalmCrownGeo());
  palmCrownGeo.translate(0.75, 8.1, 0);

  const bGeo = trackGeo(createBoulderGeo());
  const shrubGeo = trackGeo(createBroadleafClusterGeo(3.6));

  const chunks: NatureChunkEntry[] = [];

  for (const b of buckets.values()) {
    const treeGroup = new THREE.Group();
    const shrubGroup = new THREE.Group();
    const shadowMeshes: THREE.InstancedMesh[] = [];
    let hasTrees = false;
    let hasShrubs = false;

    if (b.broadleafMats.length > 0) {
      hasTrees = true;
      const count = b.broadleafMats.length;
      const instT = new THREE.InstancedMesh(trunkGeo, barkMat, count);
      const instL1 = new THREE.InstancedMesh(limbGeo, barkMat, count);
      const instL2 = new THREE.InstancedMesh(limb2Geo, barkMat, count);
      const instC = new THREE.InstancedMesh(crownGeo, broadleafMat, count);
      instT.castShadow = false;
      instC.castShadow = false;
      instC.receiveShadow = true;
      shadowMeshes.push(instT, instC);
      for (let i = 0; i < count; i++) {
        instT.setMatrixAt(i, b.broadleafMats[i]);
        instL1.setMatrixAt(i, b.broadleafMats[i]);
        instL2.setMatrixAt(i, b.broadleafMats[i]);
        instC.setMatrixAt(i, b.broadleafMats[i]);
        instC.setColorAt(i, b.broadleafColors[i]);
      }
      instT.instanceMatrix.needsUpdate = true;
      instL1.instanceMatrix.needsUpdate = true;
      instL2.instanceMatrix.needsUpdate = true;
      instC.instanceMatrix.needsUpdate = true;
      if (instC.instanceColor) instC.instanceColor.needsUpdate = true;
      instT.computeBoundingSphere();
      instL1.computeBoundingSphere();
      instL2.computeBoundingSphere();
      instC.computeBoundingSphere();
      treeGroup.add(instT, instL1, instL2, instC);
    }

    if (b.pineMats.length > 0) {
      hasTrees = true;
      const count = b.pineMats.length;
      const instPT = new THREE.InstancedMesh(pTrunkGeo, barkMat, count);
      const instPC = new THREE.InstancedMesh(pCrownGeo, pineLeafMat, count);
      instPT.castShadow = false;
      instPC.castShadow = false;
      instPC.receiveShadow = true;
      shadowMeshes.push(instPT, instPC);
      for (let i = 0; i < count; i++) {
        instPT.setMatrixAt(i, b.pineMats[i]);
        instPC.setMatrixAt(i, b.pineMats[i]);
        instPC.setColorAt(i, b.pineColors[i]);
      }
      instPT.instanceMatrix.needsUpdate = true;
      instPC.instanceMatrix.needsUpdate = true;
      if (instPC.instanceColor) instPC.instanceColor.needsUpdate = true;
      instPT.computeBoundingSphere();
      instPC.computeBoundingSphere();
      treeGroup.add(instPT, instPC);
    }

    if (b.pineGroveMats.length > 0) {
      hasTrees = true;
      const count = b.pineGroveMats.length;
      const instPGT = new THREE.InstancedMesh(pineGrove.trunk, barkMat, count);
      const instPGC = new THREE.InstancedMesh(pineGrove.crown, pineLeafMat, count);
      instPGC.receiveShadow = true;
      for (let i = 0; i < count; i++) {
        instPGT.setMatrixAt(i, b.pineGroveMats[i]);
        instPGC.setMatrixAt(i, b.pineGroveMats[i]);
        instPGC.setColorAt(i, b.pineGroveColors[i]);
      }
      instPGT.instanceMatrix.needsUpdate = true;
      instPGC.instanceMatrix.needsUpdate = true;
      if (instPGC.instanceColor) instPGC.instanceColor.needsUpdate = true;
      instPGT.computeBoundingSphere();
      instPGC.computeBoundingSphere();
      treeGroup.add(instPGT, instPGC);
    }

    if (b.mixedGroveMats.length > 0) {
      hasTrees = true;
      const count = b.mixedGroveMats.length;
      const instMGT = new THREE.InstancedMesh(mixedGrove.trunk, barkMat, count);
      const instMGP = new THREE.InstancedMesh(mixedGrove.pine, pineLeafMat, count);
      const instMGL = new THREE.InstancedMesh(mixedGrove.leaf, broadleafMat, count);
      instMGP.receiveShadow = true;
      instMGL.receiveShadow = true;
      for (let i = 0; i < count; i++) {
        instMGT.setMatrixAt(i, b.mixedGroveMats[i]);
        instMGP.setMatrixAt(i, b.mixedGroveMats[i]);
        instMGL.setMatrixAt(i, b.mixedGroveMats[i]);
        instMGP.setColorAt(i, b.mixedGroveColors[i]);
        instMGL.setColorAt(i, b.mixedGroveColors[i]);
      }
      instMGT.instanceMatrix.needsUpdate = true;
      instMGP.instanceMatrix.needsUpdate = true;
      instMGL.instanceMatrix.needsUpdate = true;
      if (instMGP.instanceColor) instMGP.instanceColor.needsUpdate = true;
      if (instMGL.instanceColor) instMGL.instanceColor.needsUpdate = true;
      instMGT.computeBoundingSphere();
      instMGP.computeBoundingSphere();
      instMGL.computeBoundingSphere();
      treeGroup.add(instMGT, instMGP, instMGL);
    }

    if (b.palmMats.length > 0) {
      hasTrees = true;
      const count = b.palmMats.length;
      const instPaT = new THREE.InstancedMesh(palmTrunkGeo, barkMat, count);
      const instPaC = new THREE.InstancedMesh(palmCrownGeo, palmLeafMat, count);
      instPaT.castShadow = false;
      instPaC.castShadow = false;
      shadowMeshes.push(instPaT, instPaC);
      for (let i = 0; i < count; i++) {
        instPaT.setMatrixAt(i, b.palmMats[i]);
        instPaC.setMatrixAt(i, b.palmMats[i]);
        instPaC.setColorAt(i, b.palmColors[i]);
      }
      instPaT.instanceMatrix.needsUpdate = true;
      instPaC.instanceMatrix.needsUpdate = true;
      if (instPaC.instanceColor) instPaC.instanceColor.needsUpdate = true;
      instPaT.computeBoundingSphere();
      instPaC.computeBoundingSphere();
      treeGroup.add(instPaT, instPaC);
    }

    if (b.boulderMats.length > 0) {
      hasTrees = true;
      const count = b.boulderMats.length;
      const instB = new THREE.InstancedMesh(bGeo, boulderMat, count);
      instB.castShadow = false;
      instB.receiveShadow = true;
      shadowMeshes.push(instB);
      for (let i = 0; i < count; i++) {
        instB.setMatrixAt(i, b.boulderMats[i]);
        instB.setColorAt(i, b.boulderColors[i]);
      }
      instB.instanceMatrix.needsUpdate = true;
      if (instB.instanceColor) instB.instanceColor.needsUpdate = true;
      instB.computeBoundingSphere();
      treeGroup.add(instB);
    }

    if (b.shrubMats.length > 0) {
      hasShrubs = true;
      const count = b.shrubMats.length;
      const instS = new THREE.InstancedMesh(shrubGeo, broadleafMat, count);
      instS.receiveShadow = true;
      for (let i = 0; i < count; i++) {
        instS.setMatrixAt(i, b.shrubMats[i]);
        instS.setColorAt(i, b.shrubColors[i]);
      }
      instS.instanceMatrix.needsUpdate = true;
      if (instS.instanceColor) instS.instanceColor.needsUpdate = true;
      instS.computeBoundingSphere();
      shrubGroup.add(instS);
    }

    if (hasTrees || hasShrubs) {
      const worldX = (b.cx + 0.5) * TERRAIN_CHUNK_SIZE;
      const worldZ = (b.cz + 0.5) * TERRAIN_CHUNK_SIZE;
      if (hasTrees) group.add(treeGroup);
      if (hasShrubs) group.add(shrubGroup);
      chunks.push({ worldX, worldZ, treeGroup, shrubGroup, shadowMeshes, castingShadow: false });
    }
  }

  const cNight = new THREE.Color(0x061322);
  const cDay = new THREE.Color(0x164a6a);
  const cDusk = new THREE.Color(0x1e2c44);
  const cHorizonTint = new THREE.Color();
  const cOcean = new THREE.Color();

  const updateLighting = (mood: LightingMood) => {
    const sunN = THREE.MathUtils.clamp(mood.sunIntensity / 1.85, 0, 1);
    const warmFactor = THREE.MathUtils.clamp(1 - Math.abs(mood.sunDirection[1] - 0.22) * 3.2, 0, 1);
    cOcean.copy(cNight).lerp(cDay, sunN);
    if (sunN > 0.15 && sunN < 0.85) {
      cOcean.lerp(cDusk, warmFactor * 0.48);
    }
    cHorizonTint.setHex(mood.skyHorizon);
    cOcean.lerp(cHorizonTint, 0.12);
    oceanMat.color.copy(cOcean);
    oceanMat.roughness = THREE.MathUtils.lerp(0.62, 0.34, sunN);
    oceanMat.metalness = THREE.MathUtils.lerp(0.06, 0.22, sunN);
    oceanUniforms.uSunN.value = sunN;
  };

  const updateAnimation = (elapsed: number) => {
    oceanUniforms.uTime.value = elapsed;
  };

  const TREE_HIDE_DIST_SQ = TREE_HIDE_DIST * TREE_HIDE_DIST;
  const SHRUB_HIDE_DIST_SQ = SHRUB_HIDE_DIST * SHRUB_HIDE_DIST;
  // Shadow camera frustum is ±145m; keep chunk castShadow enabled only within 420m center distance
  const SHADOW_DIST_SQ = 420 * 420;
  let lastVisX = Number.NaN;
  let lastVisZ = Number.NaN;

  const updateVisibility = (focusX: number, focusZ: number) => {
    if (!Number.isNaN(lastVisX)) {
      const mx = focusX - lastVisX;
      const mz = focusZ - lastVisZ;
      if (mx * mx + mz * mz < 20 * 20) return;
    }
    lastVisX = focusX;
    lastVisZ = focusZ;
    for (let i = 0; i < chunks.length; i++) {
      const ch = chunks[i];
      const dx = ch.worldX - focusX;
      const dz = ch.worldZ - focusZ;
      const d2 = dx * dx + dz * dz;
      const showTrees = d2 <= TREE_HIDE_DIST_SQ;
      const showShrubs = d2 <= SHRUB_HIDE_DIST_SQ;
      const castSh = showTrees && d2 <= SHADOW_DIST_SQ;
      if (ch.treeGroup.visible !== showTrees) ch.treeGroup.visible = showTrees;
      if (ch.shrubGroup.visible !== showShrubs) ch.shrubGroup.visible = showShrubs;
      if (ch.castingShadow !== castSh) {
        ch.castingShadow = castSh;
        for (let m = 0; m < ch.shadowMeshes.length; m++) {
          ch.shadowMeshes[m].castShadow = castSh;
        }
      }
    }
  };

  const updateOceanCenter = (focusX: number, focusZ: number) => {
    const sx = Math.round(focusX / OCEAN_SNAP) * OCEAN_SNAP;
    const sz = Math.round(focusZ / OCEAN_SNAP) * OCEAN_SNAP;
    if (oceanMesh.position.x !== sx || oceanMesh.position.z !== sz) {
      oceanMesh.position.x = sx;
      oceanMesh.position.z = sz;
    }
  };

  updateLighting(initialMood);
  updateVisibility(island.spawnPoint.x, island.spawnPoint.z);
  updateOceanCenter(island.spawnPoint.x, island.spawnPoint.z);

  return {
    group,
    oceanMat,
    oceanUniforms,
    colliders,
    updateLighting,
    updateAnimation,
    updateVisibility,
    updateOceanCenter,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
