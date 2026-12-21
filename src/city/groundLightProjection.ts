import * as THREE from 'three';
import {
  IslandModel,
  TERRAIN_WORLD_D,
  TERRAIN_WORLD_W,
} from './islandTerrain';

export type ExtraWalkYFn = ((x: number, z: number) => number | null) | null | undefined;

export interface SurfaceSample {
  y: number;
  nx: number;
  ny: number;
  nz: number;
  onRoad: boolean;
  isBridge: boolean;
  inTunnel: boolean;
  distFromCenter: number;
  roadHalfW: number;
}

const TERRAIN_HALF_W = TERRAIN_WORLD_W * 0.5;
const TERRAIN_HALF_D = TERRAIN_WORLD_D * 0.5;
const TERRAIN_STEP = 10; // TERRAIN_CHUNK_SIZE (320) / LOD0_SEGS (32)

/**
 * Computes the exact height of the rendered 10m x 10m LOD0 terrain triangle at (x, z)
 * so conforming light meshes never dip beneath concave terrain quad chords.
 */
function sampleRenderedTerrainTriY(island: IslandModel, x: number, z: number): number {
  if (
    x <= -TERRAIN_HALF_W ||
    x >= TERRAIN_HALF_W ||
    z <= -TERRAIN_HALF_D ||
    z >= TERRAIN_HALF_D
  ) {
    return island.terrainHeightAt(x, z);
  }
  const gx = Math.floor((x + TERRAIN_HALF_W) / TERRAIN_STEP);
  const gz = Math.floor((z + TERRAIN_HALF_D) / TERRAIN_STEP);
  const x0 = -TERRAIN_HALF_W + gx * TERRAIN_STEP;
  const z0 = -TERRAIN_HALF_D + gz * TERRAIN_STEP;
  const u = (x - x0) / TERRAIN_STEP;
  const v = (z - z0) / TERRAIN_STEP;

  const hb = island.terrainHeightAt(x0, z0 + TERRAIN_STEP);
  const hd = island.terrainHeightAt(x0 + TERRAIN_STEP, z0);

  if (u + v <= 1) {
    const ha = island.terrainHeightAt(x0, z0);
    return ha + u * (hd - ha) + v * (hb - ha);
  }
  const hc = island.terrainHeightAt(x0 + TERRAIN_STEP, z0 + TERRAIN_STEP);
  return hc + (1 - u) * (hb - hc) + (1 - v) * (hd - hc);
}

const _surfOut: SurfaceSample = {
  y: 0,
  nx: 0,
  ny: 1,
  nz: 0,
  onRoad: false,
  isBridge: false,
  inTunnel: false,
  distFromCenter: Infinity,
  roadHalfW: 0,
};

export function sampleVisualSurface(
  island: IslandModel,
  getExtraWalkY: ExtraWalkYFn,
  x: number,
  z: number,
  refY: number,
  out: SurfaceSample = _surfOut
): SurfaceSample {
  const ds = island.getDriveSurface(x, z, refY);
  const extraY = getExtraWalkY ? getExtraWalkY(x, z) : null;

  let y = ds.y;
  let nx = ds.nx;
  let ny = ds.ny;
  let nz = ds.nz;

  if (extraY !== null && extraY > y) {
    y = extraY;
    nx = 0;
    ny = 1;
    nz = 0;
  } else if (!ds.onRoad && !ds.inTunnel && !island.hasTerrainGrid()) {
    // Match the rendered 10m terrain mesh triangle so light decals never clip under concave terrain valleys
    const triY = sampleRenderedTerrainTriY(island, x, z);
    if (triY > y) {
      y = triY;
    }
  }

  out.y = y;
  out.nx = nx;
  out.ny = ny;
  out.nz = nz;
  out.onRoad = ds.onRoad;
  out.isBridge = ds.isBridge;
  out.inTunnel = !!ds.inTunnel;
  out.distFromCenter = ds.distFromCenter;
  out.roadHalfW = ds.roadHalfW;
  return out;
}

export interface StreetLampPoolSpec {
  x: number;
  y: number;
  z: number;
  tx: number;
  tz: number;
  rx: number;
  rz: number;
  isBridge: boolean;
}

/**
 * Builds ONE merged, surface-conforming BufferGeometry for all streetlamp ground pools.
 * Eliminates flat-quad slicing on sloped roads, curved bridges, viaducts, and curbs.
 */
export function buildConformingLampPoolsGeometry(
  island: IslandModel,
  getExtraWalkY: ExtraWalkYFn,
  specs: StreetLampPoolSpec[],
  poolSize = 9.2,
  segs = 6
): THREE.BufferGeometry {
  const vertsPerRow = segs + 1;
  const vertsPerPool = vertsPerRow * vertsPerRow;
  const trisPerPool = segs * segs * 2;
  const totalVerts = specs.length * vertsPerPool;

  const positions = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 4);
  const indices = new Uint32Array(specs.length * trisPerPool * 3);

  const half = poolSize * 0.5;
  const surf: SurfaceSample = {
    y: 0,
    nx: 0,
    ny: 1,
    nz: 0,
    onRoad: false,
    isBridge: false,
    inTunnel: false,
    distFromCenter: Infinity,
    roadHalfW: 0,
  };

  let vCursor = 0;
  let iCursor = 0;

  for (let p = 0; p < specs.length; p++) {
    const sp = specs[p];
    const baseVert = vCursor;

    // Normalize horizontal tangent/right vectors
    const tLen = Math.hypot(sp.tx, sp.tz) || 1;
    const fx = sp.tx / tLen;
    const fz = sp.tz / tLen;
    const rLen = Math.hypot(sp.rx, sp.rz) || 1;
    const rx = sp.rx / rLen;
    const rz = sp.rz / rLen;

    for (let iv = 0; iv <= segs; iv++) {
      const v = iv / segs;
      const along = (v - 0.5) * poolSize;
      for (let iu = 0; iu <= segs; iu++) {
        const u = iu / segs;
        const side = (u - 0.5) * poolSize;

        const wx = sp.x + rx * side + fx * along;
        const wz = sp.z + rz * side + fz * along;

        sampleVisualSurface(island, getExtraWalkY, wx, wz, sp.y, surf);

        let vy = surf.y + 0.068;
        let fade = 1.0;

        if (sp.isBridge) {
          // Keep bridge/viaduct light pools strictly inside deck & fade smoothly at parapet edge
          if (!surf.onRoad || Math.abs(surf.y - sp.y) > 2.2) {
            vy = sp.y + 0.068;
            fade = 0.0;
          } else {
            const edgeDist = surf.distFromCenter - (surf.roadHalfW + 0.15);
            if (edgeDist > 0) {
              fade = Math.max(0, 1 - edgeDist / 0.45);
            }
          }
        } else {
          const dy = surf.y - sp.y;
          // Fade smoothly rather than stretching up steep rock cliffs or dropping into deep ditches
          if (dy > 1.8) {
            vy = sp.y + 1.8;
            fade = Math.max(0, 1 - (dy - 1.8) / 1.4);
          } else if (dy < -2.2) {
            vy = sp.y - 2.2;
            fade = Math.max(0, 1 - (-2.2 - dy) / 1.4);
          }
        }

        // Edge taper in world space keeps UV bounds clean
        const edgeX = Math.abs(side) / half;
        const edgeZ = Math.abs(along) / half;
        if (edgeX > 0.99 || edgeZ > 0.99) fade *= 0.95;

        positions[vCursor * 3] = wx;
        positions[vCursor * 3 + 1] = vy;
        positions[vCursor * 3 + 2] = wz;

        uvs[vCursor * 2] = u;
        uvs[vCursor * 2 + 1] = v;

        colors[vCursor * 4] = fade;
        colors[vCursor * 4 + 1] = fade;
        colors[vCursor * 4 + 2] = fade;
        colors[vCursor * 4 + 3] = fade;
        vCursor++;
      }
    }

    for (let iv = 0; iv < segs; iv++) {
      for (let iu = 0; iu < segs; iu++) {
        const a = baseVert + iv * vertsPerRow + iu;
        const b = a + 1;
        const c = a + vertsPerRow;
        const d = c + 1;
        indices[iCursor++] = a;
        indices[iCursor++] = b;
        indices[iCursor++] = d;
        indices[iCursor++] = a;
        indices[iCursor++] = d;
        indices[iCursor++] = c;
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 4));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeBoundingSphere();
  return geo;
}

export interface ConformingGrid {
  geometry: THREE.BufferGeometry;
  cols: number;
  rows: number;
  posAttr: THREE.BufferAttribute;
  colorAttr: THREE.BufferAttribute;
}

/**
 * Allocates a reusable subdivided BufferGeometry grid for dynamic vehicle light/shadow projection.
 * Initialized flat in local XZ space (facing -Z) as a safe default before first runtime update.
 */
export function createConformingQuadGrid(
  cols: number,
  rows: number,
  width: number,
  zStart: number,
  zEnd: number,
  defaultY = 0.055
): ConformingGrid {
  const vertsX = cols + 1;
  const vertsZ = rows + 1;
  const vertCount = vertsX * vertsZ;

  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const colors = new Float32Array(vertCount * 4);
  const indices: number[] = [];

  for (let iv = 0; iv <= rows; iv++) {
    const v = iv / rows;
    const lz = -(zStart + (zEnd - zStart) * v);
    for (let iu = 0; iu <= cols; iu++) {
      const u = iu / cols;
      const lx = (u - 0.5) * width;
      const idx = iv * vertsX + iu;
      positions[idx * 3] = lx;
      positions[idx * 3 + 1] = defaultY;
      positions[idx * 3 + 2] = lz;
      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = v;
      colors[idx * 4] = 1;
      colors[idx * 4 + 1] = 1;
      colors[idx * 4 + 2] = 1;
      colors[idx * 4 + 3] = 1;
    }
  }

  for (let iv = 0; iv < rows; iv++) {
    for (let iu = 0; iu < cols; iu++) {
      const a = iv * vertsX + iu;
      const b = a + 1;
      const c = a + vertsX;
      const d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  const colorAttr = new THREE.BufferAttribute(colors, 4);
  colorAttr.setUsage(THREE.DynamicDrawUsage);

  geo.setAttribute('position', posAttr);
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', colorAttr);
  geo.setIndex(indices);
  geo.computeBoundingSphere();

  return { geometry: geo, cols, rows, posAttr, colorAttr };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// Reusable zero-GC math scratchpad
const _invQuat = new THREE.Quaternion();
const _localPt = new THREE.Vector3();
const _surfSample: SurfaceSample = {
  y: 0,
  nx: 0,
  ny: 1,
  nz: 0,
  onRoad: false,
  isBridge: false,
  inTunnel: false,
  distFromCenter: Infinity,
  roadHalfW: 0,
};

/**
 * Updates the player car's headlight ground projection grid so it conforms accurately to
 * road crests, valleys, bridges, embankments, and steep hills, while also responding to
 * the car's 3D body tilt (pitch/roll) relative to the road ahead.
 */
export function updateHeadlightProjectionGrid(
  grid: ConformingGrid,
  island: IslandModel,
  getExtraWalkY: ExtraWalkYFn,
  rootPos: THREE.Vector3,
  rootQuat: THREE.Quaternion,
  carHeading: number,
  headlampWorldPos: THREE.Vector3,
  beamWorldFwd: THREE.Vector3,
  beamWorldUp: THREE.Vector3,
  width: number,
  zStart: number,
  zEnd: number,
  yOffset = 0.072
): void {
  const { cols, rows, posAttr, colorAttr } = grid;
  const posArr = posAttr.array as Float32Array;
  const colArr = colorAttr.array as Float32Array;
  const vertsX = cols + 1;

  const fx = -Math.sin(carHeading);
  const fz = -Math.cos(carHeading);
  const rx = Math.cos(carHeading);
  const rz = -Math.sin(carHeading);

  _invQuat.copy(rootQuat).invert();

  // Check surface directly under car to detect elevated bridges/viaducts & airborne height
  sampleVisualSurface(island, getExtraWalkY, rootPos.x, rootPos.z, rootPos.y, _surfSample);
  const centerY = _surfSample.y;
  const centerIsBridge = _surfSample.isBridge;
  const airHeight = Math.max(0, rootPos.y - centerY);
  const airFade = 1 - smoothstep(1.6, 10.5, airHeight);
  const airSpread = 1 + Math.min(0.42, airHeight * 0.06);

  // Aimed downward low-beam axis (~1.8 deg below car chassis forward)
  const aimX = beamWorldFwd.x - beamWorldUp.x * 0.031;
  const aimY = beamWorldFwd.y - beamWorldUp.y * 0.031;
  const aimZ = beamWorldFwd.z - beamWorldUp.z * 0.031;
  const aimLen = Math.hypot(aimX, aimY, aimZ) || 1;
  const ax = aimX / aimLen;
  const ay = aimY / aimLen;
  const az = aimZ / aimLen;

  // March each column forward from bumper to tip so colPrevY smoothly tracks bridges/tunnels
  for (let iu = 0; iu <= cols; iu++) {
    const u = iu / cols;
    const lateralBase = (u - 0.5) * width;
    let colPrevY = centerY;
    let colValid = true;

    for (let iv = 0; iv <= rows; iv++) {
      const v = iv / rows;
      const dist = zStart + (zEnd - zStart) * v;
      const lateral = lateralBase * (1 + v * (airSpread - 1));

      const wx = rootPos.x + fx * dist + rx * lateral;
      const wz = rootPos.z + fz * dist + rz * lateral;

      sampleVisualSurface(island, getExtraWalkY, wx, wz, colPrevY, _surfSample);

      let gy = _surfSample.y;
      let fade = airFade;

      if (centerIsBridge && (!_surfSample.onRoad || Math.abs(gy - colPrevY) > 2.4)) {
        // Off the side of a bridge/viaduct: clamp height and fade to 0 instead of dropping into sea
        gy = colPrevY;
        fade = 0;
        colValid = false;
      } else if (!colValid) {
        gy = colPrevY;
        fade = 0;
      } else {
        if (centerIsBridge && _surfSample.distFromCenter > _surfSample.roadHalfW + 0.1) {
          const edgeOver = _surfSample.distFromCenter - (_surfSample.roadHalfW + 0.1);
          fade *= Math.max(0, 1 - edgeOver / 0.45);
        }
        colPrevY = gy;
      }

      // 3D tilt-aware beam elevation & slope modulation
      if (fade > 0.002) {
        const dx = wx - headlampWorldPos.x;
        const dy = gy - headlampWorldPos.y;
        const dz = wz - headlampWorldPos.z;
        const dLen = Math.hypot(dx, dy, dz) || 1;
        const dirX = dx / dLen;
        const dirY = dy / dLen;
        const dirZ = dz / dLen;

        // Vertical angle relative to tilted car's beam up vector
        const sinElev = dirX * beamWorldUp.x + dirY * beamWorldUp.y + dirZ * beamWorldUp.z;
        // Downward crest dropoff: fades softly if ground drops >14 deg below car's tilted nose
        const crestFade = smoothstep(-0.42, -0.14, sinElev);
        // Upward steep cliff: softly tapers if slope rises extremely steeply (>24 deg above nose)
        const cliffFade = 1 - smoothstep(0.24, 0.56, sinElev);

        // Slight directional alignment with forward beam
        const fwdDot = Math.max(0, dirX * ax + dirY * ay + dirZ * az);
        const coneAlign = smoothstep(0.45, 0.85, fwdDot);

        // Gentle slope facing factor (hills facing the headlights stay warm, away-sloping ridges soften)
        const surfFacing =
          -(dirX * _surfSample.nx + dirY * _surfSample.ny + dirZ * _surfSample.nz);
        const slopeMod = 0.62 + 0.38 * smoothstep(-0.08, 0.32, surfFacing);

        fade *= crestFade * cliffFade * coneAlign * slopeMod;
      }

      _localPt.set(wx, gy + yOffset, wz).sub(rootPos).applyQuaternion(_invQuat);

      const idx = iv * vertsX + iu;
      posArr[idx * 3] = _localPt.x;
      posArr[idx * 3 + 1] = _localPt.y;
      posArr[idx * 3 + 2] = _localPt.z;

      colArr[idx * 4] = fade;
      colArr[idx * 4 + 1] = fade;
      colArr[idx * 4 + 2] = fade;
      colArr[idx * 4 + 3] = fade;
    }
  }

  posAttr.needsUpdate = true;
  colorAttr.needsUpdate = true;
}

/**
 * Conforms a general vehicle ground patch (NPC headlight pool, player brake glow,
 * contact shadow, or aircraft landing pool) to the actual road/terrain surface.
 */
export function updateConformingLocalPatch(
  grid: ConformingGrid,
  island: IslandModel,
  getExtraWalkY: ExtraWalkYFn,
  rootPos: THREE.Vector3,
  rootQuat: THREE.Quaternion,
  headingRad: number,
  width: number,
  zStart: number,
  zEnd: number,
  yOffset = 0.065,
  globalFade = 1.0
): void {
  const { cols, rows, posAttr, colorAttr } = grid;
  const posArr = posAttr.array as Float32Array;
  const colArr = colorAttr.array as Float32Array;
  const vertsX = cols + 1;

  const fx = -Math.sin(headingRad);
  const fz = -Math.cos(headingRad);
  const rx = Math.cos(headingRad);
  const rz = -Math.sin(headingRad);

  _invQuat.copy(rootQuat).invert();

  sampleVisualSurface(island, getExtraWalkY, rootPos.x, rootPos.z, rootPos.y, _surfSample);
  const centerY = _surfSample.y;
  const centerIsBridge = _surfSample.isBridge;
  const airHeight = Math.max(0, rootPos.y - centerY);
  const airFade = globalFade * (1 - smoothstep(1.8, 9.0, airHeight));

  for (let iu = 0; iu <= cols; iu++) {
    const u = iu / cols;
    const lateral = (u - 0.5) * width;
    let colPrevY = centerY;

    for (let iv = 0; iv <= rows; iv++) {
      const v = iv / rows;
      const dist = zStart + (zEnd - zStart) * v;

      const wx = rootPos.x + fx * dist + rx * lateral;
      const wz = rootPos.z + fz * dist + rz * lateral;

      sampleVisualSurface(island, getExtraWalkY, wx, wz, colPrevY, _surfSample);
      let gy = _surfSample.y;
      let fade = airFade;

      if (centerIsBridge && (!_surfSample.onRoad || Math.abs(gy - colPrevY) > 2.4)) {
        gy = colPrevY;
        fade = 0;
      } else {
        if (centerIsBridge && _surfSample.distFromCenter > _surfSample.roadHalfW + 0.1) {
          const edgeOver = _surfSample.distFromCenter - (_surfSample.roadHalfW + 0.1);
          fade *= Math.max(0, 1 - edgeOver / 0.45);
        }
        colPrevY = gy;
      }

      _localPt.set(wx, gy + yOffset, wz).sub(rootPos).applyQuaternion(_invQuat);

      const idx = iv * vertsX + iu;
      posArr[idx * 3] = _localPt.x;
      posArr[idx * 3 + 1] = _localPt.y;
      posArr[idx * 3 + 2] = _localPt.z;

      colArr[idx * 4] = fade;
      colArr[idx * 4 + 1] = fade;
      colArr[idx * 4 + 2] = fade;
      colArr[idx * 4 + 3] = fade;
    }
  }

  posAttr.needsUpdate = true;
  colorAttr.needsUpdate = true;
}
