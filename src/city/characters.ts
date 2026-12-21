import * as THREE from 'three';
import { BeachWalkZone, BenchSpot } from './beachBuilder';
import {
  CITY_Y,
  LIGHTHOUSE_POS,
  LIGHTHOUSE_Y,
  ROUNDABOUT_CENTER,
  ROUNDABOUT_OUTER_R,
} from './islandTerrain';

export interface CharacterPalette {
  skin: number;
  hair: number;
  shirt: number;
  pants: number;
  shoes: number;
}

export interface CharacterRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  head: THREE.Mesh;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
}

export type CharacterAnimMode = 'idle' | 'walk' | 'sit';

export const PLAYER_CHAR_PALETTE: CharacterPalette = {
  skin: 0xf1c7a4,
  hair: 0x5c3e26,
  shirt: 0x253247,
  pants: 0x456080,
  shoes: 0xf2f4f7,
};

const NPC_PALETTES: CharacterPalette[] = [
  { skin: 0xf2c8a2, hair: 0x3b281a, shirt: 0xe85d5d, pants: 0x3b4e66, shoes: 0xffffff },
  { skin: 0xdba980, hair: 0x1e1815, shirt: 0x3fb8af, pants: 0xf2e4c9, shoes: 0x2f3540 },
  { skin: 0xf5d4b6, hair: 0xc29346, shirt: 0xf4c44e, pants: 0x4d7396, shoes: 0xf5f5f5 },
  { skin: 0xba845c, hair: 0x1c1715, shirt: 0xf7f7f7, pants: 0x323b4a, shoes: 0xe85d5d },
  { skin: 0xecc09a, hair: 0x733a22, shirt: 0x67b868, pants: 0x3f4c5e, shoes: 0xeaecef },
  { skin: 0xf3cfb0, hair: 0x2f2520, shirt: 0xf28db2, pants: 0x587aa3, shoes: 0xffffff },
  { skin: 0xd9a279, hair: 0x261d17, shirt: 0x4e8ef7, pants: 0xeadec6, shoes: 0x3b424d },
  { skin: 0xf4d2b4, hair: 0x8f6736, shirt: 0xff8c42, pants: 0x354354, shoes: 0xfafafa },
];

let sharedCharGeos: {
  torso: THREE.BoxGeometry;
  head: THREE.BoxGeometry;
  hair: THREE.BoxGeometry;
  hairBack: THREE.BoxGeometry;
  sleeve: THREE.BoxGeometry;
  forearm: THREE.BoxGeometry;
  leg: THREE.BoxGeometry;
  shoe: THREE.BoxGeometry;
} | null = null;

function getSharedCharGeos() {
  if (!sharedCharGeos) {
    sharedCharGeos = {
      torso: new THREE.BoxGeometry(0.46, 0.56, 0.25),
      head: new THREE.BoxGeometry(0.36, 0.36, 0.34),
      hair: new THREE.BoxGeometry(0.39, 0.14, 0.38),
      hairBack: new THREE.BoxGeometry(0.38, 0.2, 0.1),
      sleeve: new THREE.BoxGeometry(0.15, 0.26, 0.15),
      forearm: new THREE.BoxGeometry(0.13, 0.3, 0.13),
      leg: new THREE.BoxGeometry(0.19, 0.66, 0.19),
      shoe: new THREE.BoxGeometry(0.2, 0.14, 0.29),
    };
  }
  return sharedCharGeos;
}

const sharedCharMatCache = new Map<string, THREE.MeshStandardMaterial>();
function getSharedCharMat(color: number, roughness: number): THREE.MeshStandardMaterial {
  const key = `${color}|${roughness}`;
  let mat = sharedCharMatCache.get(key);
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({ color, roughness });
    sharedCharMatCache.set(key, mat);
  }
  return mat;
}

export function buildCharacterMesh(
  palette: CharacterPalette,
  _trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  _trackMat: <T extends THREE.Material>(m: T) => T
): CharacterRig {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const geos = getSharedCharGeos();
  const skinMat = getSharedCharMat(palette.skin, 0.72);
  const hairMat = getSharedCharMat(palette.hair, 0.85);
  const shirtMat = getSharedCharMat(palette.shirt, 0.78);
  const pantsMat = getSharedCharMat(palette.pants, 0.82);
  const shoeMat = getSharedCharMat(palette.shoes, 0.65);

  // Forward direction is -Z (matches car heading convention in Lichtstadt!)
  const torso = new THREE.Mesh(geos.torso, shirtMat);
  torso.position.set(0, 1.07, 0);
  torso.castShadow = true;
  torso.receiveShadow = true;
  bodyPivot.add(torso);

  const head = new THREE.Mesh(geos.head, skinMat);
  head.position.set(0, 1.56, 0);
  head.castShadow = true;
  bodyPivot.add(head);

  // Stylized swept hair cap
  const hair = new THREE.Mesh(geos.hair, hairMat);
  hair.position.set(0, 0.14, 0.01);
  head.add(hair);
  const hairBack = new THREE.Mesh(geos.hairBack, hairMat);
  hairBack.position.set(0, 0.03, 0.14);
  head.add(hairBack);

  const makeArm = (side: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.31, 1.32, 0);
    const sleeve = new THREE.Mesh(geos.sleeve, shirtMat);
    sleeve.position.set(0, -0.12, 0);
    sleeve.castShadow = true;
    pivot.add(sleeve);
    const forearm = new THREE.Mesh(geos.forearm, skinMat);
    forearm.position.set(0, -0.37, 0);
    forearm.castShadow = true;
    pivot.add(forearm);
    return pivot;
  };

  const makeLeg = (side: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.12, 0.78, 0);
    const legMesh = new THREE.Mesh(geos.leg, pantsMat);
    legMesh.position.set(0, -0.33, 0);
    legMesh.castShadow = true;
    legMesh.receiveShadow = true;
    pivot.add(legMesh);
    const shoe = new THREE.Mesh(geos.shoe, shoeMat);
    shoe.position.set(0, -0.71, -0.05);
    shoe.castShadow = true;
    pivot.add(shoe);
    return pivot;
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  bodyPivot.add(leftArm, rightArm, leftLeg, rightLeg);

  return { root, bodyPivot, head, leftArm, rightArm, leftLeg, rightLeg };
}

export function animateCharacter(rig: CharacterRig, mode: CharacterAnimMode, phase: number) {
  if (mode === 'sit') {
    // Seated pose: hips dropped onto bench seat, legs angled cleanly forward (-Z)
    rig.bodyPivot.position.y = -0.34;
    rig.bodyPivot.rotation.x = 0.08;
    rig.leftLeg.rotation.x = Math.PI * 0.48;
    rig.rightLeg.rotation.x = Math.PI * 0.48;
    rig.leftArm.rotation.x = 0.42;
    rig.rightArm.rotation.x = 0.42;
    rig.leftArm.rotation.z = -0.08;
    rig.rightArm.rotation.z = 0.08;
    rig.head.rotation.x = -0.04;
    rig.head.rotation.y = Math.sin(phase * 0.45) * 0.12;
    return;
  }

  rig.bodyPivot.rotation.x = 0;
  rig.head.rotation.x = 0;
  rig.head.rotation.y = 0;

  if (mode === 'walk') {
    const swing = Math.sin(phase) * 0.62;
    const armSwing = Math.sin(phase) * 0.56;
    rig.bodyPivot.position.y = Math.abs(Math.sin(phase)) * 0.045;
    rig.leftLeg.rotation.x = swing;
    rig.rightLeg.rotation.x = -swing;
    rig.leftArm.rotation.x = -armSwing;
    rig.rightArm.rotation.x = armSwing;
    rig.leftArm.rotation.z = -0.06;
    rig.rightArm.rotation.z = 0.06;
  } else {
    rig.bodyPivot.position.y = Math.sin(phase * 1.6) * 0.015;
    rig.leftLeg.rotation.x = 0;
    rig.rightLeg.rotation.x = 0;
    rig.leftArm.rotation.x = 0.04;
    rig.rightArm.rotation.x = -0.04;
    rig.leftArm.rotation.z = -0.06;
    rig.rightArm.rotation.z = 0.06;
  }
}

interface PedestrianAgent {
  rig: CharacterRig;
  kind: 'path' | 'orbit' | 'sit';
  waypoints?: Array<{ x: number; y: number; z: number }>;
  progress: number;
  dir: 1 | -1;
  speed: number;
  phase: number;
  // Orbit (roundabout plaza walkers)
  centerX?: number;
  centerZ?: number;
  radius?: number;
  groundY?: number;
  angle?: number;
  angularSpeed?: number;
  // Sitting
  bench?: BenchSpot;
}

export interface PedestrianSystem {
  group: THREE.Group;
  update: (elapsed: number, dt: number, playerX: number, playerZ: number) => void;
  dispose: () => void;
}

function makeBeachLinePath(
  walkZone: BeachWalkZone,
  startFrac: number,
  endFrac: number,
  distFromRoad: number,
  yOverride?: number
): Array<{ x: number; y: number; z: number }> {
  const s = walkZone.samples;
  const n = s.length;
  const i0 = Math.max(1, Math.floor(n * startFrac));
  const i1 = Math.min(n - 2, Math.floor(n * endFrac));
  const pts: Array<{ x: number; y: number; z: number }> = [];
  for (let i = i0; i <= i1; i++) {
    const sp = s[i];
    pts.push({
      x: sp.x + sp.ox * distFromRoad,
      y: yOverride !== undefined ? sp.roadY + yOverride : walkZone.heightAt(sp.x, sp.z, distFromRoad, sp.roadY),
      z: sp.z + sp.oz * distFromRoad,
    });
  }
  return pts;
}

export function createPedestrianSystem(
  benches: BenchSpot[],
  walkZone: BeachWalkZone
): PedestrianSystem {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const agents: PedestrianAgent[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  let palIdx = 0;
  const nextRig = () => {
    const pal = NPC_PALETTES[palIdx % NPC_PALETTES.length];
    palIdx++;
    const rig = buildCharacterMesh(pal, trackGeo, trackMat);
    group.add(rig.root);
    return rig;
  };

  const addPathWalker = (
    waypoints: Array<{ x: number; y: number; z: number }>,
    startProgress: number,
    dir: 1 | -1,
    speed: number
  ) => {
    if (waypoints.length < 2) return;
    agents.push({
      rig: nextRig(),
      kind: 'path',
      waypoints,
      progress: startProgress,
      dir,
      speed,
      phase: Math.random() * Math.PI * 2,
    });
  };

  // --- 1. Boardwalk strollers ---
  const bwPath = makeBeachLinePath(walkZone, 0.16, 0.84, 12.2, 0.05);
  addPathWalker(bwPath, 0.1, 1, 1.8);
  addPathWalker(bwPath, 0.38, -1, 1.55);
  addPathWalker(bwPath, 0.62, 1, 1.95);
  addPathWalker(bwPath, 0.86, -1, 1.65);

  // --- 2. Sandy beach strollers ---
  const sandUpper = makeBeachLinePath(walkZone, 0.2, 0.8, 28.0);
  addPathWalker(sandUpper, 0.15, 1, 1.5);
  addPathWalker(sandUpper, 0.52, -1, 1.75);
  addPathWalker(sandUpper, 0.78, -1, 1.45);

  const sandShore = makeBeachLinePath(walkZone, 0.22, 0.78, 52.0);
  addPathWalker(sandShore, 0.12, 1, 1.35);
  addPathWalker(sandShore, 0.48, 1, 1.6);
  addPathWalker(sandShore, 0.82, -1, 1.4);

  // --- 3. Wooden Pier (Seesteg) walkers ---
  if (walkZone.pier) {
    const p = walkZone.pier;
    const pierPts: Array<{ x: number; y: number; z: number }> = [];
    for (const side of [-1.4, 1.4]) {
      // One side outward, opposite slightly shifted
      const dStart = 1.5;
      const dEnd = p.length - 1.5;
      const rx = -p.dirZ;
      const rz = p.dirX;
      pierPts.length = 0;
      pierPts.push({
        x: p.startX + p.dirX * dStart + rx * side,
        y: p.y,
        z: p.startZ + p.dirZ * dStart + rz * side,
      });
      pierPts.push({
        x: p.startX + p.dirX * dEnd + rx * side,
        y: p.y,
        z: p.startZ + p.dirZ * dEnd + rz * side,
      });
      addPathWalker([...pierPts], side < 0 ? 0.2 : 0.75, side < 0 ? 1 : -1, 1.65);
    }
  }

  // --- 4. Central Roundabout Plaza sidewalk strollers ---
  const rbCount = 6;
  for (let i = 0; i < rbCount; i++) {
    const ang = (i / rbCount) * Math.PI * 2;
    const cw = i % 2 === 0 ? 1 : -1;
    agents.push({
      rig: nextRig(),
      kind: 'orbit',
      centerX: ROUNDABOUT_CENTER.x,
      centerZ: ROUNDABOUT_CENTER.z,
      radius: ROUNDABOUT_OUTER_R + (i % 2 === 0 ? 1.8 : 4.4),
      groundY: CITY_Y + 0.02,
      angle: ang,
      angularSpeed: cw * (0.055 + (i % 3) * 0.012),
      speed: 1.7,
      phase: i * 1.1,
      progress: 0,
      dir: 1,
    });
  }

  // --- 5. East Lighthouse Village strollers ---
  addPathWalker(
    [
      { x: LIGHTHOUSE_POS.x - 18, y: LIGHTHOUSE_Y + 0.02, z: -10.5 },
      { x: LIGHTHOUSE_POS.x + 8, y: LIGHTHOUSE_Y + 0.02, z: -10.5 },
    ],
    0.2,
    1,
    1.5
  );
  addPathWalker(
    [
      { x: LIGHTHOUSE_POS.x - 14, y: LIGHTHOUSE_Y + 0.02, z: 10.5 },
      { x: LIGHTHOUSE_POS.x + 9, y: LIGHTHOUSE_Y + 0.02, z: 10.5 },
    ],
    0.7,
    -1,
    1.6
  );

  // --- 6. Calm sitting NPCs on select ambient benches ---
  for (const bench of benches) {
    if (!bench.allowNpc) continue;
    const rig = nextRig();
    rig.root.position.set(bench.x, bench.seatY - 0.16, bench.z);
    rig.root.rotation.y = bench.headingRad;
    animateCharacter(rig, 'sit', 0);
    agents.push({
      rig,
      kind: 'sit',
      bench,
      progress: 0,
      dir: 1,
      speed: 0,
      phase: Math.random() * 6,
    });
  }

  const PED_VIEW_DIST_SQ = 185 * 185;
  const SIT_ANIM_DIST_SQ = 85 * 85;

  const update = (elapsed: number, dt: number, playerX: number, playerZ: number) => {
    for (let i = 0; i < agents.length; i++) {
      const a = agents[i];
      if (a.kind === 'sit') {
        const dx = a.rig.root.position.x - playerX;
        const dz = a.rig.root.position.z - playerZ;
        const dSq = dx * dx + dz * dz;
        const vis = dSq < PED_VIEW_DIST_SQ;
        a.rig.root.visible = vis;
        if (!vis || dSq > SIT_ANIM_DIST_SQ) continue;
        a.phase += dt;
        animateCharacter(a.rig, 'sit', a.phase + elapsed * 0.1);
        continue;
      }

      if (a.kind === 'orbit' && a.centerX !== undefined && a.centerZ !== undefined && a.radius !== undefined) {
        const curX = a.centerX + Math.cos(a.angle ?? 0) * a.radius;
        const curZ = a.centerZ + Math.sin(a.angle ?? 0) * a.radius;
        const pDistSq = (curX - playerX) ** 2 + (curZ - playerZ) ** 2;
        const pauseMult = pDistSq < 6.2 ? 0 : 1;
        a.angle = (a.angle ?? 0) + (a.angularSpeed ?? 0.06) * dt * pauseMult;
        const nx = a.centerX + Math.cos(a.angle) * a.radius;
        const nz = a.centerZ + Math.sin(a.angle) * a.radius;
        const dirSign = (a.angularSpeed ?? 0) >= 0 ? 1 : -1;
        const fx = -Math.sin(a.angle) * dirSign;
        const fz = Math.cos(a.angle) * dirSign;
        a.rig.root.position.set(nx, a.groundY ?? CITY_Y, nz);
        a.rig.root.rotation.y = Math.atan2(-fx, -fz);
        const vis = pDistSq < PED_VIEW_DIST_SQ;
        a.rig.root.visible = vis;
        if (!vis) continue;
        if (pauseMult > 0) {
          a.phase += dt * 7.2;
          animateCharacter(a.rig, 'walk', a.phase);
        } else {
          animateCharacter(a.rig, 'idle', elapsed + i);
        }
        continue;
      }

      const wps = a.waypoints;
      if (!wps || wps.length < 2) continue;
      const segCount = wps.length - 1;
      const curIdxF = THREE.MathUtils.clamp(a.progress * segCount, 0, segCount - 0.0001);
      const segIdx = Math.floor(curIdxF);
      const segT = curIdxF - segIdx;
      const p0 = wps[segIdx];
      const p1 = wps[segIdx + 1];
      const cx = p0.x + (p1.x - p0.x) * segT;
      const cy = p0.y + (p1.y - p0.y) * segT;
      const cz = p0.z + (p1.z - p0.z) * segT;

      const pDistSq = (cx - playerX) ** 2 + (cz - playerZ) ** 2;
      const pauseMult = pDistSq < 5.5 ? 0 : 1;

      const totalSegLen = Math.max(0.5, Math.hypot(p1.x - p0.x, p1.z - p0.z) * segCount);
      a.progress += ((a.speed * dt * pauseMult) / totalSegLen) * a.dir;
      if (a.progress >= 1) {
        a.progress = 1;
        a.dir = -1;
      } else if (a.progress <= 0) {
        a.progress = 0;
        a.dir = 1;
      }

      const fx = (p1.x - p0.x) * a.dir;
      const fz = (p1.z - p0.z) * a.dir;
      a.rig.root.position.set(cx, cy, cz);
      a.rig.root.rotation.y = Math.atan2(-fx, -fz);

      const vis = pDistSq < PED_VIEW_DIST_SQ;
      a.rig.root.visible = vis;
      if (!vis) continue;

      if (pauseMult > 0) {
        a.phase += dt * (4.4 * a.speed);
        animateCharacter(a.rig, 'walk', a.phase);
      } else {
        animateCharacter(a.rig, 'idle', elapsed + i);
      }
    }
  };

  return {
    group,
    update,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
