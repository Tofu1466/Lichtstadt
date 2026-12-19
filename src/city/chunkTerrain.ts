import * as THREE from 'three';
import {
  IslandModel,
  NORTH_TUNNEL,
  QUARRY_CENTER,
  TERRAIN_CHUNK_SIZE,
  TERRAIN_WORLD_D,
  TERRAIN_WORLD_W,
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

  const tunnelZ = NORTH_TUNNEL.z;
  const tunnelMinX = NORTH_TUNNEL.minX;
  const tunnelMaxX = NORTH_TUNNEL.maxX;
  const tunnelHW = NORTH_TUNNEL.halfW;
  const tunnelFloor = NORTH_TUNNEL.floorY;

  const sampleH = (wx: number, wz: number): number => {
    let h = island.terrainHeightAt(wx, wz);
    // Keep approach ground cleanly flush beneath the road right up to both tunnel portals
    if (Math.abs(wz - tunnelZ) <= tunnelHW + 5.5) {
      const inWestApron = wx >= tunnelMinX - 36 && wx <= tunnelMinX + 2;
      const inEastApron = wx >= tunnelMaxX - 2 && wx <= tunnelMaxX + 36;
      if (inWestApron || inEastApron) {
        h = Math.min(h, tunnelFloor - 0.14);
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

  // Indices for main grid — replace the two 10m LOD0 quads at each tunnel portal with a terrain brow meeting the lintel
  const isLod0 = segs >= 24;
  const browY = NORTH_TUNNEL.roofY + 1.4;
  const indices: number[] = [];
  const extraPos: number[] = [];
  const extraNorm: number[] = [];
  const extraUv: number[] = [];
  const addExtraVert = (
    lx: number,
    y: number,
    lz: number,
    nx: number,
    ny: number,
    nz: number,
    u: number,
    v: number
  ): number => {
    const idx = totalVerts + extraPos.length / 3;
    extraPos.push(lx, y, lz);
    extraNorm.push(nx, ny, nz);
    extraUv.push(u, v);
    return idx;
  };

  for (let iz = 0; iz < segs; iz++) {
    const quadCz = centerZ - half + (iz + 0.5) * step;
    const inTunnelZ = Math.abs(quadCz - tunnelZ) < tunnelHW;
    for (let ix = 0; ix < segs; ix++) {
      const a = iz * stride + ix;
      const b = a + stride;
      const c = b + 1;
      const d = a + 1;

      if (isLod0 && inTunnelZ) {
        const quadCx = centerX - half + (ix + 0.5) * step;
        const inWestMouth = quadCx > tunnelMinX && quadCx < tunnelMinX + 10.5;
        const inEastMouth = quadCx > tunnelMaxX - 10.5 && quadCx < tunnelMaxX;
        if (inWestMouth) {
          const yd = positions[d * 3 + 1];
          const yc = positions[c * 3 + 1];
          const sx0 = Math.max(0.25, (yd - browY) / step);
          const sx1 = Math.max(0.25, (yc - browY) / step);
          const l0 = Math.hypot(sx0, 1);
          const l1 = Math.hypot(sx1, 1);
          const aBrow = addExtraVert(
            positions[a * 3],
            browY,
            positions[a * 3 + 2],
            -sx0 / l0,
            1 / l0,
            0,
            uvs[a * 2],
            uvs[a * 2 + 1]
          );
          const bBrow = addExtraVert(
            positions[b * 3],
            browY,
            positions[b * 3 + 2],
            -sx1 / l1,
            1 / l1,
            0,
            uvs[b * 2],
            uvs[b * 2 + 1]
          );
          indices.push(aBrow, bBrow, d, bBrow, c, d);
          if (quadCz < tunnelZ) {
            indices.push(a, d, aBrow, a, aBrow, d);
          } else {
            indices.push(b, bBrow, c, b, c, bBrow);
          }
          continue;
        }
        if (inEastMouth) {
          const ya = positions[a * 3 + 1];
          const yb = positions[b * 3 + 1];
          const sx0 = Math.max(0.25, (ya - browY) / step);
          const sx1 = Math.max(0.25, (yb - browY) / step);
          const l0 = Math.hypot(sx0, 1);
          const l1 = Math.hypot(sx1, 1);
          const cBrow = addExtraVert(
            positions[c * 3],
            browY,
            positions[c * 3 + 2],
            sx1 / l1,
            1 / l1,
            0,
            uvs[c * 2],
            uvs[c * 2 + 1]
          );
          const dBrow = addExtraVert(
            positions[d * 3],
            browY,
            positions[d * 3 + 2],
            sx0 / l0,
            1 / l0,
            0,
            uvs[d * 2],
            uvs[d * 2 + 1]
          );
          indices.push(a, b, dBrow, b, cBrow, dBrow);
          if (quadCz < tunnelZ) {
            indices.push(a, d, dBrow, a, dBrow, d);
          } else {
            indices.push(b, cBrow, c, b, c, cBrow);
          }
          continue;
        }
      }

      indices.push(a, b, d, b, c, d);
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
      // Never emit downward chunk skirts across the z=-480 mountain tunnel bore/mouth seams
      if (
        Math.abs(midWz - tunnelZ) < 16 &&
        midWx >= tunnelMinX - 24 &&
        midWx <= tunnelMaxX + 24
      ) {
        continue;
      }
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

function createTerrainSplatMaterial(atlas: CityTextureAtlas): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: atlas.terrainDetailMap,
    roughness: 0.94,
    metalness: 0.02,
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
         vec3 cCliff = mix(vec3(0.28, 0.27, 0.25), vec3(0.39, 0.37, 0.33), strata);
         vec3 cPeak = vec3(0.38, 0.37, 0.34);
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
         } else if (ty < 18.0) {
           baseCol = mix(cMeadow, cHill, smoothstep(4.5, 18.0, ty));
         } else {
           baseCol = mix(cHill, cPeak, smoothstep(18.0, 44.0, ty) * 0.7);
         }

         // Northern woodland rich mossy pine-needle humus floor tint (strictly edge0 < edge1!)
         float forestMask = smoothstep(200.0, 390.0, -txz.y) * smoothstep(1.8, 4.2, ty);
         float humusPatch = smoothstep(-0.25, 0.55, nMacro * 0.7 + nMid * 0.5);
         vec3 forestCol = mix(cForest, cForestHumus, humusPatch * 0.45);
         baseCol = mix(baseCol, forestCol, forestMask * 0.88);

         // Steep rock cliffs with horizontal strata
         float cliffMask = smoothstep(0.08, 0.28, slope) * smoothstep(0.8, 2.4, ty);
         baseCol = mix(baseCol, cCliff, cliffMask);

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

  const update = (fx: number, fz: number, budget = 2) => {
    let remaining = budget;

    // Sort candidates close-first when building so near terrain always upgrades first
    for (let i = 0; i < chunks.length; i++) {
      const ch = chunks[i];
      const dist = Math.hypot(ch.worldX - fx, ch.worldZ - fz);

      if (dist > HIDE_RADIUS) {
        if (ch.lod0) ch.lod0.visible = false;
        if (ch.lod1) ch.lod1.visible = false;
        continue;
      }

      if (dist <= LOD0_RADIUS) {
        if (!ch.lod0 && remaining > 0) {
          ensureLodMesh(ch, 0);
          remaining--;
        }
        if (ch.lod0) {
          ch.lod0.visible = true;
          if (ch.lod1) ch.lod1.visible = false;
        } else {
          if (!ch.lod1 && remaining > 0) {
            ensureLodMesh(ch, 1);
            remaining--;
          }
          if (ch.lod1) ch.lod1.visible = true;
        }
      } else if (dist <= LOD1_RADIUS) {
        if (!ch.lod1 && remaining > 0) {
          ensureLodMesh(ch, 1);
          remaining--;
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
