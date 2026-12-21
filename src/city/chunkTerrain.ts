import * as THREE from 'three';
import {
  IslandModel,
  QUARRY_CENTER,
  TERRAIN_CHUNK_SIZE,
  TERRAIN_WORLD_D,
  TERRAIN_WORLD_W,
  TUNNEL_BRANCHES,
  getTunnelCurve,
  projectOntoTunnel,
} from './islandTerrain';
import { CityTextureAtlas } from './textures';

export interface ChunkedTerrainSystem {
  group: THREE.Group;
  update: (focusX: number, focusZ: number, budget?: number) => void;
  dispose: () => void;
}

interface TerrainChunk {
  cx: number;
  cz: number;
  worldX: number;
  worldZ: number;
  lod0: THREE.Mesh | null;
  lod1: THREE.Mesh | null;
  builtLod: -1 | 0 | 1;
}

const LOD0_RADIUS = 980;
const LOD1_RADIUS = 2350;
const HIDE_RADIUS = 2700;
const LOD0_SEGS = 32;
const LOD1_SEGS = 8;
const SKIRT_DROP = 4.5;

const OPEN_PORTALS = TUNNEL_BRANCHES.flatMap((t) => {
  const c = getTunnelCurve(t);
  const list: Array<{
    px: number;
    pz: number;
    outFx: number;
    outFz: number;
    halfW: number;
    floorY: number;
    roofY: number;
  }> = [];
  if (t.openStart) {
    list.push({
      px: t.x0,
      pz: t.z0,
      outFx: -c.startTanX,
      outFz: -c.startTanZ,
      halfW: t.halfW,
      floorY: t.y0,
      roofY: t.y0 + t.clearH,
    });
  }
  if (t.openEnd) {
    list.push({
      px: t.x1,
      pz: t.z1,
      outFx: c.endTanX,
      outFz: c.endTanZ,
      halfW: t.halfW,
      floorY: t.y1,
      roofY: t.y1 + t.clearH,
    });
  }
  return list;
});

function buildChunkGeometry(
  island: IslandModel,
  centerX: number,
  centerZ: number,
  size: number,
  segs: number
): THREE.BufferGeometry {
  const stride = segs + 1;
  const gridVerts = stride * stride;
  const skirtVerts = stride * 4;
  const totalVerts = gridVerts + skirtVerts;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const half = size * 0.5;
  const step = size / segs;
  const openPortals = OPEN_PORTALS;

  const isInPortalMouth = (wx: number, wz: number, insideDepth = 16, outsideDepth = 8, sidePad = 2.5): boolean => {
    for (let i = 0; i < openPortals.length; i++) {
      const p = openPortals[i];
      const dx = wx - p.px;
      const dz = wz - p.pz;
      const outProj = dx * p.outFx + dz * p.outFz;
      const sideProj = Math.abs(-dx * p.outFz + dz * p.outFx);
      if (outProj >= -insideDepth && outProj <= outsideDepth && sideProj <= p.halfW + sidePad) {
        return true;
      }
    }
    return false;
  };

  const sampleH = (wx: number, wz: number): number => {
    let h = island.terrainHeightAt(wx, wz);
    // Keep approach ground cleanly flush beneath the road & wing walls right up to all 3 curved open tunnel portals
    for (let i = 0; i < openPortals.length; i++) {
      const p = openPortals[i];
      const dx = wx - p.px;
      const dz = wz - p.pz;
      const outProj = dx * p.outFx + dz * p.outFz;
      const sideProj = Math.abs(-dx * p.outFz + dz * p.outFx);
      const flareSide = outProj > 4.0 ? Math.min(7.5, 2.8 + (outProj - 4.0) * 0.45) : 2.8;
      if (sideProj <= p.halfW + flareSide && outProj >= 1.2 && outProj <= 38) {
        h = Math.min(h, p.floorY - 0.16);
      }
    }
    return h;
  };

  for (let iz = 0; iz <= segs; iz++) {
    const lz = -half + iz * step;
    const wz = centerZ + lz;
    for (let ix = 0; ix <= segs; ix++) {
      const lx = -half + ix * step;
      const wx = centerX + lx;
      const idx = iz * stride + ix;
      const y = sampleH(wx, wz);
      positions[idx * 3] = lx;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = lz;
      const n = island.getTerrainNormal(wx, wz);
      normals[idx * 3] = n.x;
      normals[idx * 3 + 1] = n.y;
      normals[idx * 3 + 2] = n.z;
      uvs[idx * 2] = wx / 64;
      uvs[idx * 2 + 1] = wz / 64;
    }
  }

  // Adaptive 8x8 micro-grid subdivision strictly on LOD0 quads overlapping an open portal mouth
  // so terrain wraps pier wings tightly with zero T-junction cracks and zero large cliff holes!
  const isLod0 = segs >= 24;
  const indices: number[] = [];
  const subdivideMask = new Uint8Array(segs * segs);
  if (isLod0) {
    for (let iz = 0; iz < segs; iz++) {
      const quadCz = centerZ - half + (iz + 0.5) * step;
      for (let ix = 0; ix < segs; ix++) {
        const quadCx = centerX - half + (ix + 0.5) * step;
        if (isInPortalMouth(quadCx, quadCz, 12.0, 16.0, 9.0)) {
          subdivideMask[iz * segs + ix] = 1;
        }
      }
    }
  }

  const extraPos: number[] = [];
  const extraNorm: number[] = [];
  const extraUv: number[] = [];
  const SUB = 8;

  const isDoorwayMicroQuad = (wx: number, wz: number, minCornerY: number): boolean => {
    for (let i = 0; i < openPortals.length; i++) {
      const p = openPortals[i];
      const dx = wx - p.px;
      const dz = wz - p.pz;
      const outProj = dx * p.outFx + dz * p.outFz;
      const sideProj = Math.abs(-dx * p.outFz + dz * p.outFx);
      if (
        outProj >= -4.2 &&
        outProj <= 9.0 &&
        sideProj <= p.halfW + 0.5 &&
        minCornerY < p.roofY + 0.2
      ) {
        return true;
      }
    }
    return false;
  };

  for (let iz = 0; iz < segs; iz++) {
    for (let ix = 0; ix < segs; ix++) {
      const a = iz * stride + ix;
      const b = a + stride;
      const c = b + 1;
      const d = a + 1;

      if (!subdivideMask[iz * segs + ix]) {
        indices.push(a, b, d, b, c, d);
        continue;
      }

      const subN = SUB + 1;
      const subVertIdx = new Int32Array(subN * subN);
      const subWest = ix > 0 && subdivideMask[iz * segs + (ix - 1)] === 1;
      const subEast = ix < segs - 1 && subdivideMask[iz * segs + (ix + 1)] === 1;
      const subNorth = iz > 0 && subdivideMask[(iz - 1) * segs + ix] === 1;
      const subSouth = iz < segs - 1 && subdivideMask[(iz + 1) * segs + ix] === 1;

      const x0 = positions[a * 3];
      const z0 = positions[a * 3 + 2];

      const pushLerpCorner = (i0: number, i1: number, t: number): number => {
        const vi = totalVerts + extraPos.length / 3;
        const px = positions[i0 * 3] + (positions[i1 * 3] - positions[i0 * 3]) * t;
        const py = positions[i0 * 3 + 1] + (positions[i1 * 3 + 1] - positions[i0 * 3 + 1]) * t;
        const pz = positions[i0 * 3 + 2] + (positions[i1 * 3 + 2] - positions[i0 * 3 + 2]) * t;
        let nx = normals[i0 * 3] + (normals[i1 * 3] - normals[i0 * 3]) * t;
        let ny = normals[i0 * 3 + 1] + (normals[i1 * 3 + 1] - normals[i0 * 3 + 1]) * t;
        let nz = normals[i0 * 3 + 2] + (normals[i1 * 3 + 2] - normals[i0 * 3 + 2]) * t;
        const nl = Math.hypot(nx, ny, nz) || 1;
        nx /= nl; ny /= nl; nz /= nl;
        extraPos.push(px, py, pz);
        extraNorm.push(nx, ny, nz);
        extraUv.push(
          uvs[i0 * 2] + (uvs[i1 * 2] - uvs[i0 * 2]) * t,
          uvs[i0 * 2 + 1] + (uvs[i1 * 2 + 1] - uvs[i0 * 2 + 1]) * t
        );
        return vi;
      };

      for (let sj = 0; sj <= SUB; sj++) {
        const fj = sj / SUB;
        const lz = z0 + fj * step;
        const wz = centerZ + lz;
        for (let si = 0; si <= SUB; si++) {
          const fi = si / SUB;
          if (si === 0 && sj === 0) { subVertIdx[sj * subN + si] = a; continue; }
          if (si === 0 && sj === SUB) { subVertIdx[sj * subN + si] = b; continue; }
          if (si === SUB && sj === SUB) { subVertIdx[sj * subN + si] = c; continue; }
          if (si === SUB && sj === 0) { subVertIdx[sj * subN + si] = d; continue; }

          // Clamp edges adjoining non-subdivided 10m quads to their exact straight linear edge (0 T-junctions!)
          if (si === 0 && !subWest) { subVertIdx[sj * subN + si] = pushLerpCorner(a, b, fj); continue; }
          if (si === SUB && !subEast) { subVertIdx[sj * subN + si] = pushLerpCorner(d, c, fj); continue; }
          if (sj === 0 && !subNorth) { subVertIdx[sj * subN + si] = pushLerpCorner(a, d, fi); continue; }
          if (sj === SUB && !subSouth) { subVertIdx[sj * subN + si] = pushLerpCorner(b, c, fi); continue; }

          const lx = x0 + fi * step;
          const wx = centerX + lx;
          const y = sampleH(wx, wz);
          const n = island.getTerrainNormal(wx, wz);
          const vi = totalVerts + extraPos.length / 3;
          extraPos.push(lx, y, lz);
          extraNorm.push(n.x, n.y, n.z);
          extraUv.push(wx / 64, wz / 64);
          subVertIdx[sj * subN + si] = vi;
        }
      }

      const getY = (vi: number) =>
        vi < totalVerts ? positions[vi * 3 + 1] : extraPos[(vi - totalVerts) * 3 + 1];

      for (let sj = 0; sj < SUB; sj++) {
        const mCz = centerZ + z0 + ((sj + 0.5) / SUB) * step;
        for (let si = 0; si < SUB; si++) {
          const mCx = centerX + x0 + ((si + 0.5) / SUB) * step;
          const sa = subVertIdx[sj * subN + si];
          const sb = subVertIdx[(sj + 1) * subN + si];
          const sc = subVertIdx[(sj + 1) * subN + (si + 1)];
          const sd = subVertIdx[sj * subN + (si + 1)];
          const minY = Math.min(getY(sa), getY(sb), getY(sc), getY(sd));
          if (isDoorwayMicroQuad(mCx, mCz, minY)) {
            continue;
          }
          indices.push(sa, sb, sd, sb, sc, sd);
        }
      }
    }
  }

  // Add downward perimeter skirts along all 4 edges to hide LOD0/LOD1 seam cracks
  let sCursor = gridVerts;
  const addSkirtEdge = (edgeIndices: number[], flip: boolean) => {
    const base = sCursor;
    for (let i = 0; i < edgeIndices.length; i++) {
      const src = edgeIndices[i];
      positions[sCursor * 3] = positions[src * 3];
      positions[sCursor * 3 + 1] = positions[src * 3 + 1] - SKIRT_DROP;
      positions[sCursor * 3 + 2] = positions[src * 3 + 2];
      normals[sCursor * 3] = normals[src * 3];
      normals[sCursor * 3 + 1] = normals[src * 3 + 1];
      normals[sCursor * 3 + 2] = normals[src * 3 + 2];
      uvs[sCursor * 2] = uvs[src * 2];
      uvs[sCursor * 2 + 1] = uvs[src * 2 + 1];
      sCursor++;
    }
    for (let i = 0; i < edgeIndices.length - 1; i++) {
      const t0 = edgeIndices[i];
      const t1 = edgeIndices[i + 1];
      const midWx = centerX + (positions[t0 * 3] + positions[t1 * 3]) * 0.5;
      const midWz = centerZ + (positions[t0 * 3 + 2] + positions[t1 * 3 + 2]) * 0.5;
      // Never emit downward chunk skirts across any tunnel bore or portal mouth seam
      let skipSkirt = false;
      if (isInPortalMouth(midWx, midWz, 28, 22, 8)) skipSkirt = true;
      if (!skipSkirt) {
        for (const t of TUNNEL_BRANCHES) {
          const tp = projectOntoTunnel(t, midWx, midWz);
          if (tp.along >= -10 && tp.along <= tp.frame.length + 10 && Math.abs(tp.side) <= t.halfW + 10) {
            skipSkirt = true;
            break;
          }
        }
      }
      if (skipSkirt) continue;
      const b0 = base + i;
      const b1 = base + i + 1;
      if (flip) {
        indices.push(t0, t1, b0, t1, b1, b0);
      } else {
        indices.push(t0, b0, t1, t1, b0, b1);
      }
    }
  };

  const northEdge: number[] = [];
  const southEdge: number[] = [];
  const westEdge: number[] = [];
  const eastEdge: number[] = [];
  for (let i = 0; i <= segs; i++) {
    northEdge.push(i);
    southEdge.push(segs * stride + i);
    westEdge.push(i * stride);
    eastEdge.push(i * stride + segs);
  }
  addSkirtEdge(northEdge, true);
  addSkirtEdge(southEdge, false);
  addSkirtEdge(westEdge, false);
  addSkirtEdge(eastEdge, true);

  let finalPos = positions;
  let finalNorm = normals;
  let finalUv = uvs;
  if (extraPos.length > 0) {
    const extraCount = extraPos.length / 3;
    finalPos = new Float32Array((totalVerts + extraCount) * 3);
    finalPos.set(positions);
    finalPos.set(extraPos, totalVerts * 3);
    finalNorm = new Float32Array((totalVerts + extraCount) * 3);
    finalNorm.set(normals);
    finalNorm.set(extraNorm, totalVerts * 3);
    finalUv = new Float32Array((totalVerts + extraCount) * 2);
    finalUv.set(uvs);
    finalUv.set(extraUv, totalVerts * 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(finalPos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(finalNorm, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(finalUv, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

export function createTerrainSplatMaterial(
  atlas: CityTextureAtlas,
  side: THREE.Side = THREE.FrontSide
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: atlas.terrainDetailMap,
    roughness: 0.94,
    metalness: 0.02,
    side,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uQuarryPos = { value: new THREE.Vector2(QUARRY_CENTER.x, QUARRY_CENTER.z) };
    shader.uniforms.uQuarryRadius = { value: QUARRY_CENTER.radius + 78 };

    shader.vertexShader =
      `varying vec3 vTerrainWorldPos;\nvarying vec3 vTerrainWorldNorm;\n` +
      shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vec4 twp = modelMatrix * vec4(transformed, 1.0);
         vTerrainWorldPos = twp.xyz;
         vTerrainWorldNorm = normalize(mat3(modelMatrix) * objectNormal);`
      );

    shader.fragmentShader =
      `uniform vec2 uQuarryPos;\nuniform float uQuarryRadius;\nvarying vec3 vTerrainWorldPos;\nvarying vec3 vTerrainWorldNorm;\n` +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float ty = vTerrainWorldPos.y;
         float slope = clamp(1.0 - vTerrainWorldNorm.y, 0.0, 1.0);
         vec2 txz = vTerrainWorldPos.xz;

         // Procedural multi-scale ground noise (no repeating tiled patchwork!)
         float nMacro = sin(txz.x * 0.011 + txz.y * 0.009) * cos(txz.y * 0.013 - txz.x * 0.008);
         float nMid = sin(txz.x * 0.048 - txz.y * 0.041) * cos(txz.x * 0.033 + txz.y * 0.052);
         float nMicro = sin(txz.x * 0.24) * cos(txz.y * 0.27);
         float strata = sin(ty * 0.85 + nMid * 1.4) * 0.5 + 0.5;

         vec3 cSeabed = vec3(0.06, 0.14, 0.17);
         vec3 cShallow = vec3(0.24, 0.39, 0.36);
         vec3 cWetSand = vec3(0.42, 0.36, 0.25);
         vec3 cSand = vec3(0.60, 0.53, 0.39);
         vec3 cMeadow = vec3(0.20, 0.31, 0.18);
         vec3 cForest = vec3(0.11, 0.21, 0.085);
         vec3 cForestHumus = vec3(0.13, 0.105, 0.062);
         vec3 cHill = vec3(0.16, 0.26, 0.16);
         vec3 cCliff = mix(vec3(0.28, 0.27, 0.25), vec3(0.41, 0.39, 0.35), strata);
         vec3 cPeak = vec3(0.42, 0.41, 0.39);
         vec3 cSnow = vec3(0.84, 0.87, 0.91);
         vec3 cQuarry = mix(vec3(0.50, 0.46, 0.39), vec3(0.62, 0.57, 0.48), strata * 0.7 + nMid * 0.3);

         // Keep northern inland terrain lush green rather than beach sand
         float inlandGreen = smoothstep(190.0, 310.0, -txz.y) * smoothstep(1.8, 3.2, ty);

         vec3 baseCol;
         if (ty < -2.4) {
           baseCol = cSeabed;
         } else if (ty < 0.2) {
           baseCol = mix(cSeabed, cShallow, smoothstep(-2.4, 0.2, ty));
         } else if (ty < 1.2) {
           baseCol = mix(cShallow, cWetSand, smoothstep(0.2, 0.85, ty));
         } else if (ty < 2.6) {
           baseCol = mix(cWetSand, cSand, smoothstep(1.0, 2.2, ty));
           baseCol = mix(baseCol, cMeadow, inlandGreen);
         } else if (ty < 4.5) {
           baseCol = mix(cSand, cMeadow, smoothstep(2.4, 4.4, ty));
           baseCol = mix(baseCol, cMeadow, inlandGreen);
         } else if (ty < 36.0) {
           baseCol = mix(cMeadow, cHill, smoothstep(4.5, 36.0, ty));
         } else if (ty < 108.0) {
           baseCol = mix(cHill, cCliff, smoothstep(36.0, 108.0, ty) * 0.82);
         } else {
           baseCol = mix(cCliff, cPeak, smoothstep(108.0, 150.0, ty) * 0.85);
         }

         // Northern woodland rich mossy pine-needle humus floor tint (strictly edge0 < edge1!)
         float forestMask = smoothstep(200.0, 390.0, -txz.y) * smoothstep(1.8, 4.2, ty) * (1.0 - smoothstep(65.0, 105.0, ty));
         float humusPatch = smoothstep(-0.25, 0.55, nMacro * 0.7 + nMid * 0.5);
         vec3 forestCol = mix(cForest, cForestHumus, humusPatch * 0.45);
         baseCol = mix(baseCol, forestCol, forestMask * 0.88);

         // Steep rock cliffs with horizontal strata
         float cliffMask = smoothstep(0.11, 0.34, slope) * smoothstep(2.0, 6.0, ty);
         baseCol = mix(baseCol, cCliff, cliffMask);

         // High-alpine frost & snow dusting on upper crests & gentler summit ledges
         float snowLine = smoothstep(140.0, 174.0, ty + nMacro * 12.0 + nMid * 5.0);
         float snowHold = 1.0 - smoothstep(0.28, 0.62, slope);
         baseCol = mix(baseCol, cSnow, snowLine * snowHold * 0.82);

         // Pale crushed limestone & gravel around the Quarry (Steinbruch)
         float qDist = length(txz - uQuarryPos);
         float quarryMask = 1.0 - smoothstep(uQuarryRadius * 0.65, uQuarryRadius * 1.15, qDist);
         quarryMask *= smoothstep(1.5, 5.0, ty);
         baseCol = mix(baseCol, cQuarry, quarryMask * 0.92);

         // Apply subtle macro variation & fine micro-detail grain
         baseCol *= (0.94 + nMacro * 0.09 + nMid * 0.05 + nMicro * 0.03);
         diffuseColor.rgb *= baseCol;`
      );
  };

  return mat;
}

export function createChunkedTerrain(
  island: IslandModel,
  atlas: CityTextureAtlas,
  focusX: number,
  focusZ: number
): ChunkedTerrainSystem {
  const group = new THREE.Group();
  const mat = createTerrainSplatMaterial(atlas);
  const disposables: Array<{ dispose: () => void }> = [mat];

  const countX = Math.round(TERRAIN_WORLD_W / TERRAIN_CHUNK_SIZE); // 16
  const countZ = Math.round(TERRAIN_WORLD_D / TERRAIN_CHUNK_SIZE); // 9
  const startX = -TERRAIN_WORLD_W * 0.5;
  const startZ = -TERRAIN_WORLD_D * 0.5;

  const chunks: TerrainChunk[] = [];
  for (let cz = 0; cz < countZ; cz++) {
    for (let cx = 0; cx < countX; cx++) {
      chunks.push({
        cx,
        cz,
        worldX: startX + (cx + 0.5) * TERRAIN_CHUNK_SIZE,
        worldZ: startZ + (cz + 0.5) * TERRAIN_CHUNK_SIZE,
        lod0: null,
        lod1: null,
        builtLod: -1,
      });
    }
  }

  const ensureLodMesh = (chunk: TerrainChunk, lod: 0 | 1): THREE.Mesh => {
    if (lod === 0 && chunk.lod0) return chunk.lod0;
    if (lod === 1 && chunk.lod1) return chunk.lod1;
    const segs = lod === 0 ? LOD0_SEGS : LOD1_SEGS;
    const geo = buildChunkGeometry(island, chunk.worldX, chunk.worldZ, TERRAIN_CHUNK_SIZE, segs);
    disposables.push(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(chunk.worldX, 0, chunk.worldZ);
    mesh.receiveShadow = lod === 0;
    mesh.castShadow = false;
    mesh.visible = false;
    group.add(mesh);
    if (lod === 0) chunk.lod0 = mesh;
    else chunk.lod1 = mesh;
    if (chunk.builtLod === -1 || lod < chunk.builtLod) chunk.builtLod = lod;
    return mesh;
  };

  const LOD0_RADIUS_SQ = LOD0_RADIUS * LOD0_RADIUS;
  const LOD1_RADIUS_SQ = LOD1_RADIUS * LOD1_RADIUS;
  const HIDE_RADIUS_SQ = HIDE_RADIUS * HIDE_RADIUS;
  let lastUpdateX = Number.NaN;
  let lastUpdateZ = Number.NaN;
  let hasPendingBuilds = true;

  const update = (fx: number, fz: number, budget = 2) => {
    if (!hasPendingBuilds && !Number.isNaN(lastUpdateX)) {
      const dx = fx - lastUpdateX;
      const dz = fz - lastUpdateZ;
      if (dx * dx + dz * dz < 18 * 18) return;
    }
    lastUpdateX = fx;
    lastUpdateZ = fz;
    hasPendingBuilds = false;

    let remaining = budget;

    // Update visible LOD chunks and defer any over-budget builds cleanly across frames
    for (let i = 0; i < chunks.length; i++) {
      const ch = chunks[i];
      const dx = ch.worldX - fx;
      const dz = ch.worldZ - fz;
      const d2 = dx * dx + dz * dz;

      if (d2 > HIDE_RADIUS_SQ) {
        if (ch.lod0) ch.lod0.visible = false;
        if (ch.lod1) ch.lod1.visible = false;
        continue;
      }

      if (d2 <= LOD0_RADIUS_SQ) {
        if (!ch.lod0) {
          if (remaining > 0) {
            ensureLodMesh(ch, 0);
            remaining--;
          } else {
            hasPendingBuilds = true;
          }
        }
        if (ch.lod0) {
          ch.lod0.visible = true;
          if (ch.lod1) ch.lod1.visible = false;
        } else {
          if (!ch.lod1) {
            if (remaining > 0) {
              ensureLodMesh(ch, 1);
              remaining--;
            } else {
              hasPendingBuilds = true;
            }
          }
          if (ch.lod1) ch.lod1.visible = true;
        }
      } else if (d2 <= LOD1_RADIUS_SQ) {
        if (!ch.lod1) {
          if (remaining > 0) {
            ensureLodMesh(ch, 1);
            remaining--;
          } else {
            hasPendingBuilds = true;
          }
        }
        if (ch.lod1) {
          ch.lod1.visible = true;
          if (ch.lod0) ch.lod0.visible = false;
        } else if (ch.lod0) {
          ch.lod0.visible = true;
        }
      } else {
        if (ch.lod0) ch.lod0.visible = false;
        if (ch.lod1) ch.lod1.visible = true;
      }
    }
  };

  // Pre-build immediate visible ring around spawn synchronously so frame 1 is complete and lush!
  update(focusX, focusZ, 999);

  return {
    group,
    update,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
