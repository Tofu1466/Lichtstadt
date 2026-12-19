import * as THREE from 'three';
import { createSeededRandom, randRange } from './random';
import {
  HARBOR_PIER_CENTER,
  IslandModel,
  LIGHTHOUSE_POS,
  MOUNTAIN_PEAK,
  ROUNDABOUT_CENTER,
  ROUNDABOUT_OUTER_R,
  WATER_LEVEL,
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
  dispose: () => void;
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

  // --- 1. Expansive Animated PBR Ocean ---
  const oceanUniforms = { uTime: { value: 0 } };
  const oceanGeo = trackGeo(new THREE.PlaneGeometry(6000, 6000, 110, 110));
  oceanGeo.rotateX(-Math.PI / 2);

  const oceanMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0f2e44,
      roughness: 0.24,
      metalness: 0.35,
    })
  );
  oceanMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = oceanUniforms.uTime;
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
      `uniform float uTime;\nvarying vec2 vOceanPos;\n` +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float shimmer = sin(vOceanPos.x * 0.075 + uTime * 1.25) * cos(vOceanPos.y * 0.085 - uTime * 1.05);
         float ripple = sin(vOceanPos.x * 0.18 - vOceanPos.y * 0.16 + uTime * 1.9);
         float swell = smoothstep(-0.2, 0.9, shimmer * 0.65 + ripple * 0.35);
         diffuseColor.rgb = mix(diffuseColor.rgb * 0.88, diffuseColor.rgb * 1.28 + vec3(0.03, 0.06, 0.08), swell * 0.55);`
      );
  };
  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.position.y = WATER_LEVEL;
  oceanMesh.receiveShadow = true;
  group.add(oceanMesh);

  // --- 2. Natural Vegetation & Grounded Boulders ---
  const broadleafMats: THREE.Matrix4[] = [];
  const broadleafColors: THREE.Color[] = [];
  const pineMats: THREE.Matrix4[] = [];
  const pineColors: THREE.Color[] = [];
  const palmMats: THREE.Matrix4[] = [];
  const palmColors: THREE.Color[] = [];
  const boulderMats: THREE.Matrix4[] = [];
  const boulderColors: THREE.Color[] = [];

  const _m = new THREE.Matrix4();
  const _p = new THREE.Vector3();
  const _q = new THREE.Quaternion();
  const _s = new THREE.Vector3();
  const _e = new THREE.Euler();

  const isClearForNature = (x: number, z: number, pad: number): boolean => {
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
    return true;
  };

  // Coastal palms along the entire Southern Waterfront & East Peninsula beaches
  for (let x = -740; x <= 230; x += 24) {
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
      palmMats.push(_m.clone());
      palmColors.push(new THREE.Color().setHSL(randRange(rng, 0.22, 0.31), 0.38, randRange(rng, 0.78, 1.0)));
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
        palmMats.push(_m.clone());
        palmColors.push(new THREE.Color().setHSL(randRange(rng, 0.23, 0.31), 0.36, randRange(rng, 0.8, 1.0)));
      }
    }
  }

  // Lush forest & meadow groves across the entire island (including coastal meadows & East Peninsula!)
  for (let i = 0; i < 3400; i++) {
    const x = randRange(rng, -960, 960);
    const z = randRange(rng, -320, 315);
    const h = island.terrainHeightAt(x, z);
    if (h < 2.0) continue;
    const n = island.getTerrainNormal(x, z);
    if (n.y < 0.76) continue;
    if (!isClearForNature(x, z, 5.8)) continue;

    const groveNoise =
      Math.sin(x * 0.015 + z * 0.012) * Math.cos(z * 0.017 - x * 0.011);
    if (groveNoise < -0.5 && h < 12) continue;

    const rotY = rng() * Math.PI * 2;
    const sc = randRange(rng, 0.9, 1.55);
    _e.set(randRange(rng, -0.03, 0.03), rotY, randRange(rng, -0.03, 0.03));
    _q.setFromEuler(_e);
    _p.set(x, h - 0.65, z);

    const isPine = h > 11.0 || (x < -280 && rng() < 0.68) || (x > 640 && rng() < 0.38);
    if (isPine) {
      _s.set(sc * 0.95, sc * randRange(rng, 0.95, 1.38), sc * 0.95);
      _m.compose(_p, _q, _s);
      pineMats.push(_m.clone());
      pineColors.push(
        new THREE.Color().setHSL(randRange(rng, 0.31, 0.41), randRange(rng, 0.22, 0.38), randRange(rng, 0.72, 1.0))
      );
    } else if (h < 6.0 && rng() < 0.16) {
      _s.set(sc * 0.9, sc * randRange(rng, 0.9, 1.25), sc * 0.9);
      _m.compose(_p, _q, _s);
      palmMats.push(_m.clone());
      palmColors.push(new THREE.Color().setHSL(randRange(rng, 0.24, 0.32), 0.35, randRange(rng, 0.8, 1.0)));
    } else {
      _s.set(sc, sc * randRange(rng, 0.92, 1.22), sc);
      _m.compose(_p, _q, _s);
      broadleafMats.push(_m.clone());
      const hue = rng() < 0.16 ? randRange(rng, 0.1, 0.17) : randRange(rng, 0.23, 0.35);
      broadleafColors.push(
        new THREE.Color().setHSL(hue, randRange(rng, 0.28, 0.48), randRange(rng, 0.72, 1.02))
      );
    }
  }

  // Strictly grounded shoreline & gentle-slope boulders (ZERO floating cliff boulders!)
  for (let i = 0; i < 240; i++) {
    const x = randRange(rng, -960, 960);
    const z = randRange(rng, -310, 305);
    const h = island.terrainHeightAt(x, z);
    if (h < 0.8 || h > 28) continue;
    const n = island.getTerrainNormal(x, z);
    if (n.y < 0.84) continue;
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
    boulderMats.push(_m.clone());
    const tone = randRange(rng, 0.38, 0.56);
    boulderColors.push(new THREE.Color(tone * 1.02, tone, tone * 0.96));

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
      });
    }
  }

  // --- Shared Bark & Alpha-Cutout Foliage Materials ---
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

  if (broadleafMats.length > 0) {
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

    const instT = new THREE.InstancedMesh(trunkGeo, barkMat, broadleafMats.length);
    const instL1 = new THREE.InstancedMesh(limbGeo, barkMat, broadleafMats.length);
    const instL2 = new THREE.InstancedMesh(limb2Geo, barkMat, broadleafMats.length);
    const instC = new THREE.InstancedMesh(crownGeo, broadleafMat, broadleafMats.length);
    instT.castShadow = true;
    instC.castShadow = true;
    instC.receiveShadow = true;

    for (let i = 0; i < broadleafMats.length; i++) {
      instT.setMatrixAt(i, broadleafMats[i]);
      instL1.setMatrixAt(i, broadleafMats[i]);
      instL2.setMatrixAt(i, broadleafMats[i]);
      instC.setMatrixAt(i, broadleafMats[i]);
      instC.setColorAt(i, broadleafColors[i]);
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
    group.add(instT, instL1, instL2, instC);
  }

  if (pineMats.length > 0) {
    const pTrunkGeo = trackGeo(createCurvedTrunkGeo(7.6, 0.3, 0.09, 0.16, 6, 5));
    const pCrownGeo = trackGeo(createPineCanopyGeo());
    const instPT = new THREE.InstancedMesh(pTrunkGeo, barkMat, pineMats.length);
    const instPC = new THREE.InstancedMesh(pCrownGeo, pineLeafMat, pineMats.length);
    instPT.castShadow = true;
    instPC.castShadow = true;
    instPC.receiveShadow = true;

    for (let i = 0; i < pineMats.length; i++) {
      instPT.setMatrixAt(i, pineMats[i]);
      instPC.setMatrixAt(i, pineMats[i]);
      instPC.setColorAt(i, pineColors[i]);
    }
    instPT.instanceMatrix.needsUpdate = true;
    instPC.instanceMatrix.needsUpdate = true;
    if (instPC.instanceColor) instPC.instanceColor.needsUpdate = true;
    instPT.computeBoundingSphere();
    instPC.computeBoundingSphere();
    group.add(instPT, instPC);
  }

  if (palmMats.length > 0) {
    const palmTrunkGeo = trackGeo(createCurvedTrunkGeo(8.2, 0.28, 0.14, 0.95, 7, 7));
    const palmCrownGeo = trackGeo(createPalmCrownGeo());
    palmCrownGeo.translate(0.75, 8.1, 0);

    const instPaT = new THREE.InstancedMesh(palmTrunkGeo, barkMat, palmMats.length);
    const instPaC = new THREE.InstancedMesh(palmCrownGeo, palmLeafMat, palmMats.length);
    instPaT.castShadow = true;
    instPaC.castShadow = true;

    for (let i = 0; i < palmMats.length; i++) {
      instPaT.setMatrixAt(i, palmMats[i]);
      instPaC.setMatrixAt(i, palmMats[i]);
      instPaC.setColorAt(i, palmColors[i]);
    }
    instPaT.instanceMatrix.needsUpdate = true;
    instPaC.instanceMatrix.needsUpdate = true;
    if (instPaC.instanceColor) instPaC.instanceColor.needsUpdate = true;
    instPaT.computeBoundingSphere();
    instPaC.computeBoundingSphere();
    group.add(instPaT, instPaC);
  }

  if (boulderMats.length > 0) {
    const bGeo = trackGeo(createBoulderGeo());
    const instB = new THREE.InstancedMesh(bGeo, boulderMat, boulderMats.length);
    instB.castShadow = true;
    instB.receiveShadow = true;
    for (let i = 0; i < boulderMats.length; i++) {
      instB.setMatrixAt(i, boulderMats[i]);
      instB.setColorAt(i, boulderColors[i]);
    }
    instB.instanceMatrix.needsUpdate = true;
    if (instB.instanceColor) instB.instanceColor.needsUpdate = true;
    instB.computeBoundingSphere();
    group.add(instB);
  }

  // Low natural coastal shrubs & meadow bushes filling open grass stretches
  {
    const shrubMats: THREE.Matrix4[] = [];
    const shrubColors: THREE.Color[] = [];
    for (let i = 0; i < 650; i++) {
      const x = randRange(rng, -930, 930);
      const z = randRange(rng, -295, 295);
      const h = island.terrainHeightAt(x, z);
      if (h < 1.8 || h > 26) continue;
      if (island.getTerrainNormal(x, z).y < 0.8) continue;
      if (!isClearForNature(x, z, 4.8)) continue;
      const sc = randRange(rng, 0.36, 0.72);
      _e.set(0, rng() * Math.PI * 2, 0);
      _q.setFromEuler(_e);
      _p.set(x, h + sc * 0.45, z);
      _s.set(sc * 1.25, sc * 0.82, sc * 1.25);
      _m.compose(_p, _q, _s);
      shrubMats.push(_m.clone());
      shrubColors.push(
        new THREE.Color().setHSL(randRange(rng, 0.22, 0.34), randRange(rng, 0.28, 0.46), randRange(rng, 0.62, 0.86))
      );
    }
    if (shrubMats.length > 0) {
      const shrubGeo = trackGeo(createBroadleafClusterGeo(3.6));
      const instS = new THREE.InstancedMesh(shrubGeo, broadleafMat, shrubMats.length);
      instS.receiveShadow = true;
      for (let i = 0; i < shrubMats.length; i++) {
        instS.setMatrixAt(i, shrubMats[i]);
        instS.setColorAt(i, shrubColors[i]);
      }
      instS.instanceMatrix.needsUpdate = true;
      if (instS.instanceColor) instS.instanceColor.needsUpdate = true;
      instS.computeBoundingSphere();
      group.add(instS);
    }
  }

  const updateLighting = (mood: LightingMood) => {
    if (mood.id === 'regennacht') {
      oceanMat.color.setHex(0x061322);
      oceanMat.roughness = 0.2;
    } else if (mood.id === 'abendrot') {
      oceanMat.color.setHex(0x162b42);
      oceanMat.roughness = 0.24;
    } else if (mood.id === 'goldene_stunde') {
      oceanMat.color.setHex(0x124563);
      oceanMat.roughness = 0.22;
    } else {
      oceanMat.color.setHex(0x28475e);
      oceanMat.roughness = 0.3;
    }
  };

  const updateAnimation = (elapsed: number) => {
    oceanUniforms.uTime.value = elapsed;
  };

  updateLighting(initialMood);

  return {
    group,
    oceanMat,
    oceanUniforms,
    colliders,
    updateLighting,
    updateAnimation,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
