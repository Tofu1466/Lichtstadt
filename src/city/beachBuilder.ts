import * as THREE from 'three';
import { batchStaticMeshes } from './meshBatcher';
import {
  CITY_Y,
  IslandModel,
  LIGHTHOUSE_POS,
  LIGHTHOUSE_Y,
  ROUNDABOUT_CENTER,
  ROUNDABOUT_OUTER_R,
  VILLAGE_CENTER_X,
  VILLAGE_Y,
  WATER_LEVEL,
} from './islandTerrain';
import { CityCollider, LightingMood, Point2D } from './types';

export type BenchCameraShot =
  | {
      kind: 'dolly';
      duration: number;
      from: { x: number; y: number; z: number };
      to: { x: number; y: number; z: number };
      lookFrom: { x: number; y: number; z: number };
      lookTo: { x: number; y: number; z: number };
    }
  | {
      kind: 'orbit';
      duration: number;
      center: { x: number; y: number; z: number };
      radius: number;
      height: number;
      startAngle: number;
      angularSpeed: number;
    };

export interface BenchSpot {
  id: string;
  label: string;
  /** World seat center X */
  x: number;
  /** World ground Y under the bench */
  groundY: number;
  /** World seat top Y (where seated character rests) */
  seatY: number;
  /** World seat center Z */
  z: number;
  /** Heading the seated character faces (Three.js: 0 faces -Z, PI faces +Z) */
  headingRad: number;
  /** Optional scenic camera distance when sitting */
  camDist?: number;
  /** Optional: orbit slightly behind the bench looking outward instead of in front looking back */
  camOrbitFromBack?: boolean;
  /** Optional: custom camera elevation offset above bench groundY */
  camHeightOffset?: number;
  /** Optional: explicit world-space scenic look target (e.g. Downtown City from Mountain Summit) */
  camLookTarget?: { x: number; y: number; z: number };
  /** Optional: multi-shot cinematic reel with clean hard cuts between straight glides & orbits */
  camShots?: BenchCameraShot[];
  /** If true, an ambient NPC may sit here (we always leave plenty free for the player!) */
  allowNpc?: boolean;
}

export interface BeachWalkZone {
  /** Centerline along the beach from west -> east */
  samples: Array<{
    x: number;
    z: number;
    ox: number;
    oz: number;
    roadY: number;
  }>;
  pier?: {
    startX: number;
    startZ: number;
    dirX: number;
    dirZ: number;
    length: number;
    y: number;
    halfW: number;
  };
  heightAt: (x: number, z: number, distFromRoad: number, roadY: number) => number;
}

export interface BuiltBeachArea {
  group: THREE.Group;
  colliders: CityCollider[];
  benches: BenchSpot[];
  walkZone: BeachWalkZone;
  beachPoly: Point2D[];
  getSurfaceY: (x: number, z: number) => number | null;
  updateLighting: (mood: LightingMood) => void;
  updateAnimation: (elapsed: number) => void;
  dispose: () => void;
}

interface BeachStripSample {
  x: number;
  z: number;
  y: number;
  tx: number;
  tz: number;
  ox: number; // outward toward sea (+Z roughly)
  oz: number;
}

function createSandTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f2deb1';
    ctx.fillRect(0, 0, size, size);
    // Gentle sunlit sand ripples + warm speckles
    for (let y = 0; y < size; y += 8) {
      ctx.fillStyle = y % 16 === 0 ? 'rgba(255,248,224,0.28)' : 'rgba(218,188,132,0.16)';
      ctx.fillRect(0, y, size, 4);
    }
    let s = 1337;
    const rand = () => {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };
    for (let i = 0; i < 4200; i++) {
      const px = rand() * size;
      const py = rand() * size;
      const r = 0.6 + rand() * 1.4;
      const tone = rand();
      ctx.fillStyle =
        tone > 0.66
          ? 'rgba(255,250,234,0.5)'
          : tone > 0.33
            ? 'rgba(214,183,128,0.4)'
            : 'rgba(195,160,104,0.28)';
      ctx.fillRect(px, py, r, r);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(9, 4);
  return tex;
}

function createBoardwalkTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#c29263';
    ctx.fillRect(0, 0, size, size);
    const plankCount = 12;
    const plankW = size / plankCount;
    for (let i = 0; i < plankCount; i++) {
      const shade = (i % 3) * 8 - 8;
      ctx.fillStyle = `rgb(${192 + shade}, ${144 + Math.round(shade * 0.7)}, ${96 + Math.round(shade * 0.5)})`;
      ctx.fillRect(i * plankW + 1, 0, plankW - 2, size);
      // Wood grain streaks
      ctx.fillStyle = 'rgba(115, 76, 42, 0.14)';
      ctx.fillRect(i * plankW + 4, 0, 2, size);
      ctx.fillRect(i * plankW + plankW * 0.6, 0, 1.5, size);
      // Seam gap
      ctx.fillStyle = 'rgba(72, 46, 26, 0.65)';
      ctx.fillRect(i * plankW, 0, 1.5, size);
    }
    // Cross joints
    ctx.fillStyle = 'rgba(72, 46, 26, 0.35)';
    ctx.fillRect(0, size * 0.33, size, 1.5);
    ctx.fillRect(0, size * 0.66, size, 1.5);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 1);
  return tex;
}

/**
 * Computes beach elevation as a smooth cross-section relative to distance `d` south of highway centerline.
 * - d <= 8.2: road shoulder blend
 * - d in [8.2, 16.8]: flat boardwalk / promenade strip
 * - d in [16.8, 66.0]: broad sunny beach gently sloping into shallow water
 * - d in [66.0, 102.0]: underwater sandbank
 */
function sampleBeachProfileY(d: number, roadY: number, endTaper: number): number {
  const flatY = roadY - 0.06;
  let profileY: number;
  if (d <= 8.0) {
    profileY = flatY;
  } else if (d <= 18.0) {
    profileY = flatY - ((d - 8.0) / 10.0) * 0.16;
  } else if (d <= 36.0) {
    const t = (d - 18.0) / 18.0;
    const smooth = t * t * (3 - 2 * t);
    profileY = flatY - 0.16 - smooth * 1.65;
  } else if (d <= 68.0) {
    const t = (d - 36.0) / 32.0;
    const smooth = t * t * (3 - 2 * t);
    profileY = flatY - 1.81 - smooth * (flatY - 1.81 - (WATER_LEVEL + 0.12));
  } else {
    const t = Math.min(1, (d - 68.0) / 34.0);
    profileY = WATER_LEVEL + 0.12 - t * 1.6;
  }
  // Smoothly taper beach ends beneath the terrain / water so there are zero hard edges
  if (endTaper < 1) {
    const drop = (1 - endTaper) * 2.2;
    return profileY - drop;
  }
  return profileY;
}

function buildBenchMesh(
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  woodMat: THREE.Material,
  darkMetalMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  const seatW = 2.15;
  const seatD = 0.56;
  const seatY = 0.48;

  // Seat slats (3 planks)
  for (let i = -1; i <= 1; i++) {
    const slat = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(seatW, 0.055, 0.14)), woodMat);
    slat.position.set(0, seatY, i * 0.175);
    slat.castShadow = true;
    slat.receiveShadow = true;
    g.add(slat);
  }
  // Backrest slats (2 planks, facing -Z)
  for (let i = 0; i < 2; i++) {
    const slat = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(seatW, 0.15, 0.05)), woodMat);
    slat.position.set(0, seatY + 0.25 + i * 0.2, seatD * 0.44 + i * 0.03);
    slat.rotation.x = -0.18;
    slat.castShadow = true;
    slat.receiveShadow = true;
    g.add(slat);
  }
  // Cast-iron legs & armrests
  for (const sx of [-0.88, 0.88]) {
    const legF = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.08, seatY, 0.08)), darkMetalMat);
    legF.position.set(sx, seatY * 0.5, -seatD * 0.34);
    legF.castShadow = true;
    g.add(legF);

    const legB = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.08, seatY + 0.46, 0.08)), darkMetalMat);
    legB.position.set(sx, (seatY + 0.46) * 0.5, seatD * 0.36);
    legB.castShadow = true;
    g.add(legB);

    const baseBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.08, 0.06, seatD * 0.86)), darkMetalMat);
    baseBar.position.set(sx, 0.08, 0);
    g.add(baseBar);

    const arm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.075, 0.055, seatD * 0.78)), darkMetalMat);
    arm.position.set(sx, seatY + 0.22, 0.03);
    g.add(arm);
  }
  return g;
}

function buildPalmTree(
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trunkMat: THREE.Material,
  leafMat: THREE.Material,
  coconutMat: THREE.Material,
  height: number,
  leanX: number,
  leanZ: number
): THREE.Group {
  const root = new THREE.Group();
  const segs = 6;
  let cx = 0;
  let cy = 0;
  let cz = 0;
  const segH = height / segs;

  for (let i = 0; i < segs; i++) {
    const t = i / (segs - 1);
    const rBot = THREE.MathUtils.lerp(0.32, 0.16, t);
    const rTop = THREE.MathUtils.lerp(0.28, 0.13, t);
    const seg = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(rTop, rBot, segH * 1.12, 7)), trunkMat);
    const nx = leanX * Math.pow(t + 0.16, 1.45);
    const nz = leanZ * Math.pow(t + 0.16, 1.45);
    seg.position.set((cx + nx) * 0.5, cy + segH * 0.5, (cz + nz) * 0.5);
    seg.rotation.z = -(nx - cx) * 0.72;
    seg.rotation.x = (nz - cz) * 0.72;
    seg.castShadow = true;
    seg.receiveShadow = true;
    root.add(seg);
    cx = nx;
    cy += segH;
    cz = nz;
  }

  const crown = new THREE.Group();
  crown.position.set(cx, cy - 0.15, cz);
  const frondCount = 7;
  for (let i = 0; i < frondCount; i++) {
    const angle = (i / frondCount) * Math.PI * 2 + (i % 2) * 0.16;
    const pivot = new THREE.Group();
    pivot.rotation.y = angle;
    pivot.rotation.x = 0.34 + (i % 3) * 0.12;

    // Stylized arching palm frond built from 2 angled blades (crisp low-poly coastal vibe!)
    const len1 = 1.9 + (i % 2) * 0.35;
    const blade1 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.56, 0.08, len1)), leafMat);
    blade1.position.set(0, 0.08, len1 * 0.48);
    blade1.rotation.x = 0.16;
    blade1.castShadow = true;
    pivot.add(blade1);

    const len2 = 1.7 + (i % 2) * 0.25;
    const blade2 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.42, 0.06, len2)), leafMat);
    blade2.position.set(0, -0.34, len1 * 0.92 + len2 * 0.44);
    blade2.rotation.x = 0.56;
    blade2.castShadow = true;
    pivot.add(blade2);

    crown.add(pivot);
  }
  for (let c = 0; c < 3; c++) {
    const a = (c / 3) * Math.PI * 2;
    const nut = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.16, 6, 5)), coconutMat);
    nut.position.set(Math.cos(a) * 0.2, -0.22, Math.sin(a) * 0.2);
    crown.add(nut);
  }
  root.add(crown);
  root.userData.crown = crown;
  return root;
}

function buildLifeguardTower(
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T
): THREE.Group {
  const g = new THREE.Group();
  const whiteMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xf4f6f9, roughness: 0.72, metalness: 0.04 })
  );
  const blueMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x2674b8, roughness: 0.65, metalness: 0.08 })
  );
  const redMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xd9382e, roughness: 0.5, metalness: 0.05 })
  );
  const woodMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xb98d62, roughness: 0.85, metalness: 0.02 })
  );
  const glassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x7cb9e8,
      roughness: 0.15,
      metalness: 0.35,
      transparent: true,
      opacity: 0.78,
    })
  );

  // Four sturdy stilts sunk into sand
  for (const sx of [-1.85, 1.85]) {
    for (const sz of [-1.85, 1.85]) {
      const post = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 4.4, 0.28)), whiteMat);
      post.position.set(sx, 1.8, sz);
      post.castShadow = true;
      post.receiveShadow = true;
      g.add(post);
    }
  }
  // Cross braces
  for (const sz of [-1.85, 1.85]) {
    const brace = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.0, 0.16, 0.16)), whiteMat);
    brace.position.set(0, 1.65, sz);
    g.add(brace);
  }
  // Deck platform
  const deck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.8, 0.24, 5.2)), woodMat);
  deck.position.set(0, 3.65, 0.15);
  deck.castShadow = true;
  deck.receiveShadow = true;
  g.add(deck);

  // Access stairs facing shore (-Z)
  for (let i = 0; i < 6; i++) {
    const step = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.5, 0.14, 0.42)), woodMat);
    step.position.set(0, 0.55 + i * 0.52, -4.35 + i * 0.36);
    step.castShadow = true;
    g.add(step);
  }
  // Guard cabin
  const cabin = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.2, 2.55, 3.0)), whiteMat);
  cabin.position.set(0, 5.05, -0.15);
  cabin.castShadow = true;
  cabin.receiveShadow = true;
  g.add(cabin);

  // Wrap-around window band
  const winF = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.65, 0.95, 0.12)), glassMat);
  winF.position.set(0, 5.42, 1.36);
  g.add(winF);
  const winL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.12, 0.95, 2.15)), glassMat);
  winL.position.set(-1.61, 5.42, -0.15);
  g.add(winL);
  const winR = winL.clone();
  winR.position.x = 1.61;
  g.add(winR);

  // Pitched coastal roof
  const roof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(3.25, 1.25, 4)), blueMat);
  roof.rotation.y = Math.PI / 4;
  roof.position.set(0, 6.9, -0.1);
  roof.castShadow = true;
  g.add(roof);

  // Railings
  for (const sx of [-2.25, 2.25]) {
    const rail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.12, 0.12, 4.9)), whiteMat);
    rail.position.set(sx, 4.55, 0.15);
    g.add(rail);
  }
  const railFront = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.6, 0.12, 0.12)), whiteMat);
  railFront.position.set(0, 4.55, 2.55);
  g.add(railFront);

  // Red lifebuoy on front railing
  const buoy = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.42, 0.12, 8, 16)), redMat);
  buoy.position.set(1.25, 4.35, 2.66);
  g.add(buoy);

  return g;
}

function buildUmbrellaAndLounger(
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  canopyMat: THREE.Material,
  whiteMat: THREE.Material,
  poleMat: THREE.Material,
  towelMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.055, 0.065, 2.75, 6)), poleMat);
  pole.position.set(0, 1.35, 0);
  pole.rotation.z = 0.06;
  pole.castShadow = true;
  g.add(pole);

  const canopy = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(1.95, 0.72, 8)), canopyMat);
  canopy.position.set(-0.08, 2.62, 0);
  canopy.rotation.z = 0.06;
  canopy.castShadow = true;
  canopy.receiveShadow = true;
  g.add(canopy);

  const cap = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.12, 6, 5)), whiteMat);
  cap.position.set(-0.1, 3.0, 0);
  g.add(cap);

  // Low beach towel + lounger beside umbrella
  const towel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.0, 0.05, 2.05)), towelMat);
  towel.position.set(1.15, 0.03, 0.2);
  towel.rotation.y = 0.12;
  towel.receiveShadow = true;
  g.add(towel);

  const pillow = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.68, 0.12, 0.34)), whiteMat);
  pillow.position.set(1.24, 0.09, -0.58);
  pillow.rotation.y = 0.12;
  g.add(pillow);

  return g;
}

function createYachtBowGeo(beam: number, height: number, bowLen: number): THREE.BufferGeometry {
  const hw = beam * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, 0);
  shape.quadraticCurveTo(-hw * 0.62, bowLen * 0.58, 0, bowLen);
  shape.quadraticCurveTo(hw * 0.62, bowLen * 0.58, hw, 0);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
  // Extrude is in XY (Y forward -> bowLen) with depth along +Z -> rotateX(PI/2) maps +Y to +Z; rotateY(PI) points prow cleanly to -Z
  geo.rotateX(Math.PI / 2);
  geo.translate(0, height * 0.5, 0);
  geo.rotateY(Math.PI);
  geo.computeVertexNormals();
  return geo;
}

function buildYacht(
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  whiteMat: THREE.Material,
  stripeMat: THREE.Material,
  glassMat: THREE.Material,
  deckMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  const hull = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.2, 1.65, 11.4)), whiteMat);
  hull.position.set(0, 0.55, 0);
  hull.castShadow = true;
  hull.receiveShadow = true;
  g.add(hull);

  const bow = new THREE.Mesh(trackGeo(createYachtBowGeo(4.2, 1.65, 4.4)), whiteMat);
  bow.position.set(0, 0.55, -5.7);
  bow.castShadow = true;
  bow.receiveShadow = true;
  g.add(bow);

  const bowStripe = new THREE.Mesh(trackGeo(createYachtBowGeo(4.28, 0.28, 4.46)), stripeMat);
  bowStripe.position.set(0, 0.22, -5.7);
  g.add(bowStripe);

  const stripe = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.28, 0.28, 11.5)), stripeMat);
  stripe.position.set(0, 0.22, 0);
  g.add(stripe);

  const deck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.8, 0.14, 10.6)), deckMat);
  deck.position.set(0, 1.42, 0.1);
  g.add(deck);

  const cabin = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.1, 1.55, 5.2)), whiteMat);
  cabin.position.set(0, 2.22, -0.6);
  cabin.castShadow = true;
  g.add(cabin);

  const win = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.2, 0.65, 3.8)), glassMat);
  win.position.set(0, 2.38, -0.8);
  g.add(win);

  const upperDeck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.7, 0.9, 2.8)), whiteMat);
  upperDeck.position.set(0, 3.35, 0.2);
  upperDeck.castShadow = true;
  g.add(upperDeck);

  return g;
}

export function buildBeachArea(
  island: IslandModel,
  initialMood: LightingMood
): BuiltBeachArea {
  const group = new THREE.Group();
  const colliders: CityCollider[] = [];
  const benches: BenchSpot[] = [];
  const disposables: Array<{ dispose: () => void }> = [];
  const palmCrowns: THREE.Object3D[] = [];
  const pierLampMats: THREE.MeshBasicMaterial[] = [];
  const animatedBoats: Array<{ group: THREE.Group; baseY: number; phase: number }> = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  // --- 1. Sample South-West Coastal Highway Strip (West -> East) ---
  const rawSamples = island.mainHighway.samples
    .filter((sp) => sp.z > 140 && sp.x >= -640 && sp.x <= -335)
    .sort((a, b) => a.x - b.x);

  const strip: BeachStripSample[] = [];
  const minStepSq = 12 * 12;
  for (const sp of rawSamples) {
    if (strip.length > 0) {
      const prev = strip[strip.length - 1];
      const dx = sp.x - prev.x;
      const dz = sp.z - prev.z;
      if (dx * dx + dz * dz < minStepSq) continue;
    }
    // Ensure outward normal always points South (+Z) toward the open ocean
    const sign = sp.rz >= 0 ? 1 : -1;
    const tSign = sp.tx >= 0 ? 1 : -1;
    strip.push({
      x: sp.x,
      z: sp.z,
      y: sp.y,
      tx: sp.tx * tSign,
      tz: sp.tz * tSign,
      ox: sp.rx * sign,
      oz: sp.rz * sign,
    });
  }

  // Fallback safeguard if filter returned too few samples
  if (strip.length < 4) {
    for (let i = 0; i <= 18; i++) {
      const t = i / 18;
      strip.push({
        x: THREE.MathUtils.lerp(-625, -345, t),
        z: 196 - Math.sin(t * Math.PI * 0.5) * 20,
        y: CITY_Y,
        tx: 1,
        tz: 0,
        ox: 0,
        oz: 1,
      });
    }
  }

  const endTaperAt = (idx: number, total: number) => {
    const u = idx / Math.max(1, total - 1);
    const fadeIn = THREE.MathUtils.clamp(u / 0.14, 0, 1);
    const fadeOut = THREE.MathUtils.clamp((1 - u) / 0.14, 0, 1);
    return Math.min(fadeIn, fadeOut);
  };

  // Helper to project any (x,z) onto the nearest beach segment for accurate surface height lookup
  const projectToBeach = (x: number, z: number) => {
    let bestD2 = Infinity;
    let bestDistOut = Infinity;
    let bestTaper = 0;
    let bestRoadY = CITY_Y;
    for (let i = 0; i < strip.length - 1; i++) {
      const a = strip[i];
      const b = strip[i + 1];
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const abLen2 = abx * abx + abz * abz || 1;
      const t = THREE.MathUtils.clamp(((x - a.x) * abx + (z - a.z) * abz) / abLen2, 0, 1);
      const px = a.x + abx * t;
      const pz = a.z + abz * t;
      const dx = x - px;
      const dz = z - pz;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        const ox = a.ox + (b.ox - a.ox) * t;
        const oz = a.oz + (b.oz - a.oz) * t;
        const oLen = Math.hypot(ox, oz) || 1;
        bestDistOut = (dx * ox + dz * oz) / oLen;
        bestRoadY = a.y + (b.y - a.y) * t;
        bestTaper = endTaperAt(i + t, strip.length);
      }
    }
    return { d2: bestD2, distOut: bestDistOut, roadY: bestRoadY, taper: bestTaper };
  };

  const sampleBeachWorld = (idxFloat: number, distOut: number) => {
    const i0 = Math.max(0, Math.min(strip.length - 2, Math.floor(idxFloat)));
    const f = THREE.MathUtils.clamp(idxFloat - i0, 0, 1);
    const a = strip[i0];
    const b = strip[i0 + 1];
    const x = a.x + (b.x - a.x) * f;
    const z = a.z + (b.z - a.z) * f;
    const ox = a.ox + (b.ox - a.ox) * f;
    const oz = a.oz + (b.oz - a.oz) * f;
    const oLen = Math.hypot(ox, oz) || 1;
    const uox = ox / oLen;
    const uoz = oz / oLen;
    const roadY = a.y + (b.y - a.y) * f;
    const taper = endTaperAt(i0 + f, strip.length);
    const y = sampleBeachProfileY(distOut, roadY, taper);
    return {
      x: x + uox * distOut,
      y,
      z: z + uoz * distOut,
      ox: uox,
      oz: uoz,
      roadY,
    };
  };

  // --- 2. Sculpted Golden-White Sandy Beach Mesh ---
  const sandTex = createSandTexture();
  disposables.push(sandTex);
  const sandMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: sandTex,
      color: 0xffffff,
      roughness: 0.94,
      metalness: 0.0,
    })
  );

  const distSlices = [7.4, 12.5, 18.2, 26, 36, 48, 60, 74, 92, 108];
  const nLen = strip.length;
  const nW = distSlices.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const beachPoly: Point2D[] = [];

  for (let i = 0; i < nLen; i++) {
    const s = strip[i];
    const taper = endTaperAt(i, nLen);
    const u = i / Math.max(1, nLen - 1);
    for (let j = 0; j < nW; j++) {
      const d = distSlices[j];
      const y = sampleBeachProfileY(d, s.y, taper);
      positions.push(s.x + s.ox * d, y, s.z + s.oz * d);
      uvs.push(u * 6, j / (nW - 1));
    }
  }
  for (let i = 0; i < nLen - 1; i++) {
    for (let j = 0; j < nW - 1; j++) {
      const a = i * nW + j;
      const b = a + 1;
      const c = (i + 1) * nW + j;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }
  // Collect rough shoreline polygon for MiniMap overlay
  for (let i = 0; i < nLen; i += 2) {
    beachPoly.push({ x: strip[i].x + strip[i].ox * 8.5, z: strip[i].z + strip[i].oz * 8.5 });
  }
  for (let i = nLen - 1; i >= 0; i -= 2) {
    beachPoly.push({ x: strip[i].x + strip[i].ox * 64, z: strip[i].z + strip[i].oz * 64 });
  }

  const sandGeo = trackGeo(new THREE.BufferGeometry());
  sandGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  sandGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  sandGeo.setIndex(indices);
  sandGeo.computeVertexNormals();
  const sandMesh = new THREE.Mesh(sandGeo, sandMat);
  sandMesh.receiveShadow = true;
  group.add(sandMesh);

  // Crisp subtle shoreline surf foam band
  const foamMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xf4fbff,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    })
  );
  const foamPos: number[] = [];
  const foamIdx: number[] = [];
  for (let i = 0; i < nLen; i++) {
    const s = strip[i];
    const taper = endTaperAt(i, nLen);
    if (taper < 0.05) {
      foamPos.push(s.x + s.ox * 60, -0.5, s.z + s.oz * 60);
      foamPos.push(s.x + s.ox * 66, -0.5, s.z + s.oz * 66);
    } else {
      foamPos.push(s.x + s.ox * 58, WATER_LEVEL + 0.08, s.z + s.oz * 58);
      foamPos.push(s.x + s.ox * 67, WATER_LEVEL + 0.05, s.z + s.oz * 67);
    }
  }
  for (let i = 0; i < nLen - 1; i++) {
    const a = i * 2;
    foamIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const foamGeo = trackGeo(new THREE.BufferGeometry());
  foamGeo.setAttribute('position', new THREE.Float32BufferAttribute(foamPos, 3));
  foamGeo.setIndex(foamIdx);
  foamGeo.computeVertexNormals();
  const foamMesh = new THREE.Mesh(foamGeo, foamMat);
  group.add(foamMesh);

  // --- 3. Wooden Boardwalk / Promenade (Holzsteg) flush along the Highway ---
  const boardTex = createBoardwalkTexture();
  disposables.push(boardTex);
  const boardMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: boardTex,
      roughness: 0.86,
      metalness: 0.02,
    })
  );
  const timberDarkMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x725036, roughness: 0.9, metalness: 0.02 })
  );
  const woodBenchMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x9b6b43, roughness: 0.82, metalness: 0.02 })
  );
  const darkMetalMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x2c343d, roughness: 0.45, metalness: 0.65 })
  );

  // Anchor pier squarely at the straightest central beach apex (x ≈ -512, perpendicular to shoreline)
  let pierMidIdx = Math.floor(nLen * 0.42);
  let bestApexDist = Infinity;
  for (let i = Math.floor(nLen * 0.25); i <= Math.floor(nLen * 0.65); i++) {
    const d = Math.abs(strip[i].x - -512);
    if (d < bestApexDist) {
      bestApexDist = d;
      pierMidIdx = i;
    }
  }
  const sPrev = strip[Math.max(0, pierMidIdx - 1)];
  const sNext = strip[Math.min(nLen - 1, pierMidIdx + 1)];
  const chordTx = sNext.x - sPrev.x;
  const chordTz = sNext.z - sPrev.z;
  const chordLen = Math.hypot(chordTx, chordTz) || 1;
  const pierAnchor = sampleBeachWorld(pierMidIdx, 16.6);
  const pierY = pierAnchor.roadY + 0.065;
  const pierLen = 78;
  const pierHalfW = 3.9;
  const pierDirX = -chordTz / chordLen;
  const pierDirZ = chordTx / chordLen;
  const pierYaw = Math.atan2(pierDirX, pierDirZ);

  const bwStartIdx = Math.max(1, Math.floor(nLen * 0.14));
  const bwEndIdx = Math.min(nLen - 2, Math.floor(nLen * 0.86));
  const bwPos: number[] = [];
  const bwUv: number[] = [];
  const bwIdx: number[] = [];
  const fasciaPos: number[] = [];
  const fasciaIdx: number[] = [];
  const bwInner = 7.6; // overlaps highway outer edge (7.75 m) cleanly with zero gap
  const bwOuter = 16.6;
  let bwArc = 0;

  for (let i = bwStartIdx; i <= bwEndIdx; i++) {
    const s = strip[i];
    if (i > bwStartIdx) {
      bwArc += Math.hypot(s.x - strip[i - 1].x, s.z - strip[i - 1].z);
    }
    const y = s.y + 0.05;
    const ox = s.x + s.ox * bwOuter;
    const oz = s.z + s.oz * bwOuter;
    bwPos.push(s.x + s.ox * bwInner, y, s.z + s.oz * bwInner);
    bwPos.push(ox, y, oz);
    bwUv.push(0, bwArc / 4.5, 1, bwArc / 4.5);

    // Continuous outer edge skirt vertices (top flush at deck edge, bottom tucked into sand)
    fasciaPos.push(ox, y + 0.01, oz);
    fasciaPos.push(ox, y - 0.68, oz);
  }
  const bwCount = bwEndIdx - bwStartIdx + 1;
  for (let i = 0; i < bwCount - 1; i++) {
    const a = i * 2;
    bwIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);

    // Skip outer boardwalk fascia directly across the pier mouth so pier joins cleanly flush
    const midX = (fasciaPos[a * 3] + fasciaPos[(a + 2) * 3]) * 0.5;
    const midZ = (fasciaPos[a * 3 + 2] + fasciaPos[(a + 2) * 3 + 2]) * 0.5;
    if (Math.hypot(midX - pierAnchor.x, midZ - pierAnchor.z) >= pierHalfW - 0.35) {
      const f0 = a;
      const f1 = a + 1;
      const f2 = a + 2;
      const f3 = a + 3;
      fasciaIdx.push(f0, f2, f1, f2, f3, f1);
    }
  }
  const bwGeo = trackGeo(new THREE.BufferGeometry());
  bwGeo.setAttribute('position', new THREE.Float32BufferAttribute(bwPos, 3));
  bwGeo.setAttribute('uv', new THREE.Float32BufferAttribute(bwUv, 2));
  bwGeo.setIndex(bwIdx);
  bwGeo.computeVertexNormals();
  const bwMesh = new THREE.Mesh(bwGeo, boardMat);
  bwMesh.receiveShadow = true;
  group.add(bwMesh);

  const fasciaGeo = trackGeo(new THREE.BufferGeometry());
  fasciaGeo.setAttribute('position', new THREE.Float32BufferAttribute(fasciaPos, 3));
  fasciaGeo.setIndex(fasciaIdx);
  fasciaGeo.computeVertexNormals();
  const fasciaMesh = new THREE.Mesh(fasciaGeo, timberDarkMat);
  fasciaMesh.receiveShadow = true;
  group.add(fasciaMesh);

  // --- 4. Wooden Pier (Seesteg) jutting flush from the boardwalk over the ocean ---
  const pierGroup = new THREE.Group();
  pierGroup.position.set(pierAnchor.x, 0, pierAnchor.z);
  pierGroup.rotation.y = pierYaw;
  group.add(pierGroup);

  const pierTex = createBoardwalkTexture();
  pierTex.repeat.set(1, 14);
  disposables.push(pierTex);
  const pierMat = trackMat(
    new THREE.MeshStandardMaterial({ map: pierTex, roughness: 0.85, metalness: 0.02 })
  );
  const pierStartZ = -1.2; // overlaps curved boardwalk apron cleanly with zero seam or z-fighting
  const pierFullLen = pierLen - pierStartZ;
  const pierDeck = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(pierHalfW * 2, 0.34, pierFullLen)),
    pierMat
  );
  pierDeck.position.set(0, pierY - 0.17, pierStartZ + pierFullLen * 0.5);
  pierDeck.receiveShadow = true;
  pierDeck.castShadow = true;
  pierGroup.add(pierDeck);

  // Pier wooden pilings (below deck), crossbeams, deck posts & warm sunset/night lanterns
  const bulbMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: initialMood.streetLampIntensity > 0.35 ? 0xffd185 : 0xdde6ee,
    })
  );
  pierLampMats.push(bulbMat);

  const postZs = [0.25, 11, 22, 33, 44, 55, 66, pierLen - 0.35];
  const pilingGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.26, pierY + 1.88, 7));
  const crossbeamGeo = trackGeo(new THREE.BoxGeometry(pierHalfW * 2 - 0.1, 0.26, 0.32));
  const postTopGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.16, 1.02, 8));
  const capGeo = trackGeo(new THREE.BoxGeometry(0.34, 0.08, 0.34));
  const lampGeo = trackGeo(new THREE.SphereGeometry(0.14, 8, 6));

  for (let pi = 0; pi < postZs.length; pi++) {
    const z = postZs[pi];
    const crossbeam = new THREE.Mesh(crossbeamGeo, timberDarkMat);
    crossbeam.position.set(0, pierY - 0.45, z);
    crossbeam.castShadow = true;
    pierGroup.add(crossbeam);

    for (const sx of [-pierHalfW + 0.32, pierHalfW - 0.32]) {
      const piling = new THREE.Mesh(pilingGeo, timberDarkMat);
      piling.position.set(sx, (pierY - 2.52) * 0.5, z);
      piling.castShadow = true;
      pierGroup.add(piling);

      const postTop = new THREE.Mesh(postTopGeo, timberDarkMat);
      postTop.position.set(sx, pierY + 0.51, z);
      postTop.castShadow = true;
      pierGroup.add(postTop);

      const cap = new THREE.Mesh(capGeo, timberDarkMat);
      cap.position.set(sx, pierY + 1.04, z);
      pierGroup.add(cap);

      if (pi % 2 === 0 || pi === postZs.length - 1) {
        const lamp = new THREE.Mesh(lampGeo, bulbMat);
        lamp.position.set(sx, pierY + 1.18, z);
        pierGroup.add(lamp);
      }
    }
  }
  // Connected top & mid side rails running cleanly from entrance post (z=0.25) to end post
  const railSpan = postZs[postZs.length - 1] - postZs[0];
  const railCenterZ = (postZs[0] + postZs[postZs.length - 1]) * 0.5;
  const topRailGeo = trackGeo(new THREE.BoxGeometry(0.13, 0.13, railSpan));
  const midRailGeo = trackGeo(new THREE.BoxGeometry(0.10, 0.10, railSpan));
  for (const sx of [-pierHalfW + 0.32, pierHalfW - 0.32]) {
    const topRail = new THREE.Mesh(topRailGeo, timberDarkMat);
    topRail.position.set(sx, pierY + 0.88, railCenterZ);
    pierGroup.add(topRail);

    const midRail = new THREE.Mesh(midRailGeo, timberDarkMat);
    midRail.position.set(sx, pierY + 0.46, railCenterZ);
    pierGroup.add(midRail);
  }
  // End deck widening for scenic benches overlooking the water (supported by outer pilings & beam!)
  const pierEndW = 11.6;
  const pierEndD = 7.4;
  const endDeckZ = pierLen + pierEndD * 0.5 - 0.4;
  const endDeck = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(pierEndW, 0.34, pierEndD)),
    boardMat
  );
  endDeck.position.set(0, pierY - 0.17, endDeckZ);
  endDeck.receiveShadow = true;
  endDeck.castShadow = true;
  pierGroup.add(endDeck);

  const endBeam = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(pierEndW - 0.4, 0.26, 0.34)),
    timberDarkMat
  );
  endBeam.position.set(0, pierY - 0.45, pierLen + pierEndD - 1.1);
  pierGroup.add(endBeam);
  for (const sx of [-pierEndW * 0.5 + 0.45, pierEndW * 0.5 - 0.45]) {
    const endPiling = new THREE.Mesh(pilingGeo, timberDarkMat);
    endPiling.position.set(sx, (pierY - 2.52) * 0.5, pierLen + pierEndD - 1.1);
    endPiling.castShadow = true;
    pierGroup.add(endPiling);
  }

  // --- 5. White Lifeguard Tower ---
  const lgAnchor = sampleBeachWorld(nLen * 0.62, 34);
  const lgTower = buildLifeguardTower(trackGeo, trackMat);
  lgTower.position.set(lgAnchor.x, lgAnchor.y - 0.15, lgAnchor.z);
  lgTower.rotation.y = Math.atan2(lgAnchor.ox, lgAnchor.oz);
  group.add(lgTower);
  colliders.push({
    kind: 'kiosk',
    minX: lgAnchor.x - 2.6,
    maxX: lgAnchor.x + 2.6,
    minZ: lgAnchor.z - 2.6,
    maxZ: lgAnchor.z + 2.6,
    cx: lgAnchor.x,
    cz: lgAnchor.z,
    radius: 2.35,
    baseY: lgAnchor.y,
    maxY: lgAnchor.y + 6.2,
  });

  // --- 6. Palm Trees along the promenade & sand ---
  const trunkMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x8f6239, roughness: 0.92, metalness: 0.0 })
  );
  const leafMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3ea651, roughness: 0.78, metalness: 0.02, side: THREE.DoubleSide })
  );
  const coconutMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x5c3c22, roughness: 0.85, metalness: 0.0 })
  );

  const palmIndices = [
    { i: nLen * 0.16, d: 18.2, h: 10.6, lx: -0.9, lz: 1.0 },
    { i: nLen * 0.23, d: 17.8, h: 11.4, lx: 0.8, lz: 1.2 },
    { i: nLen * 0.31, d: 18.6, h: 10.2, lx: -0.5, lz: 1.3 },
    { i: nLen * 0.39, d: 18.0, h: 11.9, lx: 0.6, lz: 1.1 },
    { i: nLen * 0.56, d: 18.2, h: 11.1, lx: -0.7, lz: 1.1 },
    { i: nLen * 0.68, d: 18.5, h: 10.4, lx: 0.9, lz: 0.9 },
    { i: nLen * 0.76, d: 17.9, h: 11.6, lx: -0.4, lz: 1.3 },
    { i: nLen * 0.83, d: 19.2, h: 10.1, lx: 0.7, lz: 1.0 },
    { i: nLen * 0.27, d: 35.0, h: 9.8, lx: -1.1, lz: 0.7 },
    { i: nLen * 0.74, d: 34.5, h: 10.0, lx: 1.0, lz: 0.8 },
  ];
  for (const p of palmIndices) {
    const pt = sampleBeachWorld(p.i, p.d);
    const palm = buildPalmTree(trackGeo, trunkMat, leafMat, coconutMat, p.h, p.lx, p.lz);
    palm.position.set(pt.x, pt.y - 0.18, pt.z);
    palm.rotation.y = (p.i * 1.7) % (Math.PI * 2);
    group.add(palm);
    if (palm.userData.crown) palmCrowns.push(palm.userData.crown);
    colliders.push({
      kind: 'pylon',
      minX: pt.x - 0.7,
      maxX: pt.x + 0.7,
      minZ: pt.z - 0.7,
      maxZ: pt.z + 0.7,
      cx: pt.x,
      cz: pt.z,
      radius: 0.52,
      baseY: pt.y,
      maxY: pt.y + p.h,
    });
  }

  // --- 7. Colorful Beach Umbrellas, Towels & Surfboards ---
  const umbrellaPalette = [0xf5c842, 0x3ec6e0, 0xf26b5b, 0x73d286, 0x6ba5f7, 0xf7a2c4];
  const whiteMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xf7f8fa, roughness: 0.75, metalness: 0.02 })
  );
  const poleMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xc29e70, roughness: 0.8, metalness: 0.05 })
  );
  const umbrellaSpots = [
    { i: nLen * 0.22, d: 32 },
    { i: nLen * 0.29, d: 44 },
    { i: nLen * 0.35, d: 31 },
    { i: nLen * 0.41, d: 43 },
    { i: nLen * 0.55, d: 42 },
    { i: nLen * 0.66, d: 46 },
    { i: nLen * 0.71, d: 30 },
    { i: nLen * 0.78, d: 41 },
    { i: nLen * 0.37, d: 24 },
    { i: nLen * 0.58, d: 26 },
  ];
  const canopyMatCache = new Map<number, THREE.MeshStandardMaterial>();
  const towelMatCache = new Map<number, THREE.MeshStandardMaterial>();
  const getCanopyMat = (hex: number) => {
    let m = canopyMatCache.get(hex);
    if (!m) {
      m = trackMat(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.82 }));
      canopyMatCache.set(hex, m);
    }
    return m;
  };
  const getTowelMat = (hex: number) => {
    let m = towelMatCache.get(hex);
    if (!m) {
      m = trackMat(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.9 }));
      towelMatCache.set(hex, m);
    }
    return m;
  };

  umbrellaSpots.forEach((spot, idx) => {
    const pt = sampleBeachWorld(spot.i, spot.d);
    const pdx = pt.x - pierAnchor.x;
    const pdz = pt.z - pierAnchor.z;
    const pAlong = pdx * pierDirX + pdz * pierDirZ;
    const pSide = Math.abs(-pdx * pierDirZ + pdz * pierDirX);
    if (pAlong > -4 && pAlong < pierLen + 10 && pSide < pierHalfW + 5.5) return;
    const col = umbrellaPalette[idx % umbrellaPalette.length];
    const towelCol = umbrellaPalette[(idx + 2) % umbrellaPalette.length];
    const uGroup = buildUmbrellaAndLounger(
      trackGeo,
      getCanopyMat(col),
      whiteMat,
      poleMat,
      getTowelMat(towelCol)
    );
    uGroup.position.set(pt.x, pt.y - 0.03, pt.z);
    uGroup.rotation.y = Math.atan2(pt.ox, pt.oz) + ((idx % 3) - 1) * 0.28;
    group.add(uGroup);
  });

  // Colorful surfboards planted upright near the lifeguard tower
  const surfCols = [0x38bdf8, 0xfb7185, 0xfacc15];
  const surfboardGeo = trackGeo(new THREE.BoxGeometry(0.55, 2.35, 0.12));
  surfCols.forEach((col, k) => {
    const sPt = sampleBeachWorld(nLen * 0.59 + k * 0.3, 30.5);
    const board = new THREE.Mesh(
      surfboardGeo,
      trackMat(new THREE.MeshStandardMaterial({ color: col, roughness: 0.35, metalness: 0.1 }))
    );
    board.position.set(sPt.x, sPt.y + 0.95, sPt.z);
    board.rotation.y = Math.atan2(sPt.ox, sPt.oz) + 0.3 * (k - 1);
    board.rotation.z = 0.09 * (k - 1);
    board.castShadow = true;
    group.add(board);
  });

  // --- 8. Two Gently Bobbing Yachts Offshore ---
  const stripeMatBlue = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x2266aa, roughness: 0.4, metalness: 0.2 })
  );
  const stripeMatCoral = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xd94848, roughness: 0.4, metalness: 0.2 })
  );
  const glassMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1b3a54, roughness: 0.12, metalness: 0.65 })
  );
  const boat1Pt = sampleBeachWorld(nLen * 0.36, 128);
  const yacht1 = buildYacht(trackGeo, whiteMat, stripeMatBlue, glassMat, boardMat);
  yacht1.position.set(boat1Pt.x, WATER_LEVEL + 0.05, boat1Pt.z);
  yacht1.rotation.y = Math.PI * 0.42;
  group.add(yacht1);
  animatedBoats.push({ group: yacht1, baseY: WATER_LEVEL + 0.05, phase: 0 });

  const boat2Pt = sampleBeachWorld(nLen * 0.68, 146);
  const yacht2 = buildYacht(trackGeo, whiteMat, stripeMatCoral, glassMat, boardMat);
  yacht2.scale.setScalar(0.82);
  yacht2.position.set(boat2Pt.x, WATER_LEVEL + 0.02, boat2Pt.z);
  yacht2.rotation.y = -Math.PI * 0.56;
  group.add(yacht2);
  animatedBoats.push({ group: yacht2, baseY: WATER_LEVEL + 0.02, phase: 2.1 });

  // --- 9. Scenic Benches (Bänke) with Cinematic Multi-Shot Camera Reels (clean cuts!) ---
  // Use outer sand distOut + tighter arc so the straight dolly chord stays over the sandy beach
  // instead of cutting inward over the coastal boardwalk.
  const bStart = sampleBeachWorld(nLen * 0.22, 54);
  const bEnd = sampleBeachWorld(nLen * 0.78, 54);
  const bLookStart = sampleBeachWorld(nLen * 0.36, 54);
  const bLookEnd = sampleBeachWorld(nLen * 0.90, 54);

  const beachDollyShot: BenchCameraShot = {
    kind: 'dolly',
    duration: 7.0,
    from: { x: bStart.x, y: bStart.roadY + 10.5, z: bStart.z },
    to: { x: bEnd.x, y: bEnd.roadY + 10.5, z: bEnd.z },
    lookFrom: { x: bLookStart.x, y: WATER_LEVEL + 1.0, z: bLookStart.z },
    lookTo: { x: bLookEnd.x, y: WATER_LEVEL + 1.0, z: bLookEnd.z },
  };

  const pierDollyShot: BenchCameraShot = {
    kind: 'dolly',
    duration: 6.0,
    from: {
      x: pierAnchor.x + pierDirX * 6,
      y: pierY + 6.5,
      z: pierAnchor.z + pierDirZ * 6,
    },
    to: {
      x: pierAnchor.x + pierDirX * (pierLen - 6),
      y: pierY + 4.8,
      z: pierAnchor.z + pierDirZ * (pierLen - 6),
    },
    lookFrom: {
      x: pierAnchor.x + pierDirX * (pierLen + 14),
      y: WATER_LEVEL + 1.4,
      z: pierAnchor.z + pierDirZ * (pierLen + 14),
    },
    lookTo: {
      x: pierAnchor.x + pierDirX * (pierLen + 48),
      y: WATER_LEVEL + 0.8,
      z: pierAnchor.z + pierDirZ * (pierLen + 48),
    },
  };

  const pierOrbitShot: BenchCameraShot = {
    kind: 'orbit',
    duration: 6.5,
    center: {
      x: pierAnchor.x + pierDirX * (pierLen + 6),
      y: WATER_LEVEL + 2.0,
      z: pierAnchor.z + pierDirZ * (pierLen + 6),
    },
    radius: 38,
    height: 14.0,
    startAngle: Math.atan2(-pierDirX, -pierDirZ) + 0.45,
    angularSpeed: 0.24,
  };

  const beachReel: BenchCameraShot[] = [beachDollyShot, pierDollyShot, pierOrbitShot];
  const pierReel: BenchCameraShot[] = [pierDollyShot, pierOrbitShot, beachDollyShot];

  const cityReel: BenchCameraShot[] = [
    {
      kind: 'orbit',
      duration: 7.0,
      center: { x: ROUNDABOUT_CENTER.x, y: CITY_Y + 3.0, z: ROUNDABOUT_CENTER.z },
      radius: 23.5, // directly above the circular roundabout ring road (zero building clipping!)
      height: CITY_Y + 14.5,
      startAngle: 0.4,
      angularSpeed: 0.34,
    },
    {
      kind: 'dolly',
      duration: 6.5,
      from: { x: -145, y: CITY_Y + 7.5, z: 18 },
      to: { x: 125, y: CITY_Y + 7.5, z: 18 },
      lookFrom: { x: -95, y: CITY_Y + 2.6, z: 18 },
      lookTo: { x: 165, y: CITY_Y + 2.4, z: 18 },
    },
    {
      kind: 'dolly',
      duration: 6.5,
      from: { x: -20, y: CITY_Y + 8.0, z: 145 },
      to: { x: -20, y: CITY_Y + 8.0, z: -145 },
      lookFrom: { x: -20, y: CITY_Y + 2.8, z: 95 },
      lookTo: { x: -20, y: CITY_Y + 2.4, z: -185 },
    },
  ];

  const lighthouseReel: BenchCameraShot[] = [
    {
      kind: 'orbit',
      duration: 7.5,
      center: { x: LIGHTHOUSE_POS.x - 18, y: LIGHTHOUSE_Y + 8.0, z: LIGHTHOUSE_POS.z },
      radius: 92,
      height: LIGHTHOUSE_Y + 30.0,
      startAngle: -0.9,
      angularSpeed: 0.22,
    },
    {
      kind: 'dolly',
      duration: 6.0,
      from: { x: 722, y: LIGHTHOUSE_Y + 8.5, z: 0 },
      to: { x: 814, y: LIGHTHOUSE_Y + 10.0, z: 0 },
      lookFrom: { x: 810, y: LIGHTHOUSE_Y + 6.5, z: 0 },
      lookTo: { x: LIGHTHOUSE_POS.x, y: LIGHTHOUSE_Y + 11.0, z: 0 },
    },
    {
      kind: 'dolly',
      duration: 7.0,
      from: { x: VILLAGE_CENTER_X, y: VILLAGE_Y + 9.0, z: 128 },
      to: { x: VILLAGE_CENTER_X, y: VILLAGE_Y + 9.0, z: -132 },
      lookFrom: { x: VILLAGE_CENTER_X, y: VILLAGE_Y + 2.8, z: 80 },
      lookTo: { x: VILLAGE_CENTER_X, y: VILLAGE_Y + 2.8, z: -175 },
    },
    {
      kind: 'dolly',
      duration: 6.0,
      from: { x: 904, y: LIGHTHOUSE_Y + 17.5, z: -24 },
      to: { x: 904, y: LIGHTHOUSE_Y + 15.5, z: 24 },
      lookFrom: { x: 812, y: LIGHTHOUSE_Y + 7.5, z: 0 },
      lookTo: { x: 740, y: LIGHTHOUSE_Y + 6.5, z: 0 },
    },
  ];

  const addBench = (
    id: string,
    label: string,
    x: number,
    groundY: number,
    z: number,
    headingRad: number,
    camDist = 9.5,
    allowNpc = false,
    camShots?: BenchCameraShot[]
  ) => {
    const bench = buildBenchMesh(trackGeo, woodBenchMat, darkMetalMat);
    bench.position.set(x, groundY, z);
    bench.rotation.y = headingRad; // Local front is -Z (matches character heading!)
    group.add(bench);
    benches.push({
      id,
      label,
      x,
      groundY,
      seatY: groundY + 0.52,
      z,
      headingRad,
      camDist,
      camShots,
      allowNpc,
    });
  };

  // Boardwalk benches overlooking the beach, palms & ocean
  const bwBenchSpecs = [
    { id: 'bw_1', label: 'Strandpromenade', i: nLen * 0.25, allowNpc: true },
    { id: 'bw_2', label: 'Strandbank', i: nLen * 0.36, allowNpc: false },
    { id: 'bw_3', label: 'Strandbank', i: nLen * 0.56, allowNpc: false },
    { id: 'bw_4', label: 'Strandpromenade', i: nLen * 0.72, allowNpc: true },
  ];
  for (const b of bwBenchSpecs) {
    const pt = sampleBeachWorld(b.i, 15.2);
    const faceHeading = Math.atan2(-pt.ox, -pt.oz); // face outward toward ocean
    addBench(b.id, b.label, pt.x, pt.roadY + 0.05, pt.z, faceHeading, 10.5, b.allowNpc, beachReel);
  }

  // Two scenic benches at the tip of the wooden pier (overlooking open water & yacht!)
  for (const sx of [-3.3, 3.3]) {
    const worldX = pierAnchor.x + Math.cos(pierYaw) * sx + Math.sin(pierYaw) * (pierLen + 4.4);
    const worldZ = pierAnchor.z - Math.sin(pierYaw) * sx + Math.cos(pierYaw) * (pierLen + 4.4);
    const faceHeading = Math.atan2(-pierDirX, -pierDirZ);
    addBench(
      sx < 0 ? 'pier_w' : 'pier_e',
      'Seesteg',
      worldX,
      pierY,
      worldZ,
      faceHeading,
      11.5,
      false,
      pierReel
    );
  }

  // Central roundabout plaza benches facing the illuminated fountain
  for (const ang of [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75]) {
    const r = ROUNDABOUT_OUTER_R + 3.2;
    const bx = ROUNDABOUT_CENTER.x + Math.cos(ang) * r;
    const bz = ROUNDABOUT_CENTER.z + Math.sin(ang) * r;
    const fx = ROUNDABOUT_CENTER.x - bx;
    const fz = ROUNDABOUT_CENTER.z - bz;
    addBench(
      `plaza_${ang.toFixed(2)}`,
      'Stadtplatz',
      bx,
      CITY_Y + 0.02,
      bz,
      Math.atan2(-fx, -fz),
      10.0,
      ang > Math.PI,
      cityReel
    );
  }

  // East Village Lighthouse viewpoint benches overlooking the sea
  addBench(
    'lighthouse_1',
    'Leuchtturm',
    LIGHTHOUSE_POS.x + 10.2,
    LIGHTHOUSE_Y + 0.28,
    LIGHTHOUSE_POS.z + 8.8,
    Math.atan2(-1, 0),
    11.0,
    false,
    lighthouseReel
  );
  addBench(
    'lighthouse_2',
    'Leuchtturm',
    LIGHTHOUSE_POS.x + 10.2,
    LIGHTHOUSE_Y + 0.28,
    LIGHTHOUSE_POS.z - 8.8,
    Math.atan2(-1, 0),
    11.0,
    false,
    lighthouseReel
  );

  // --- 10. Fast Surface Height Lookup (for car & walking player on sand, boardwalk, pier!) ---
  const pierCos = Math.cos(pierYaw);
  const pierSin = Math.sin(pierYaw);
  const getSurfaceY = (x: number, z: number): number | null => {
    // 1. Check wooden pier first (elevated above water & sand)
    const rpx = x - pierAnchor.x;
    const rpz = z - pierAnchor.z;
    const plx = rpx * pierCos - rpz * pierSin;
    const plz = rpx * pierSin + rpz * pierCos;
    if (plz >= -1.2 && plz <= pierLen + pierEndD && Math.abs(plx) <= pierHalfW + 0.2) {
      return pierY;
    }
    if (
      plz >= pierLen - 1.0 &&
      plz <= pierLen + pierEndD + 0.2 &&
      Math.abs(plx) <= pierEndW * 0.5 + 0.2
    ) {
      return pierY;
    }

    // 2. Quick bounding reject for beach + boardwalk
    if (x < -675 || x > -305 || z < 150 || z > 335) return null;
    const proj = projectToBeach(x, z);
    if (proj.taper <= 0.02) return null;
    if (proj.distOut < 7.4 || proj.distOut > 96) return null;
    if (proj.distOut >= 7.5 && proj.distOut <= 16.8 && proj.taper > 0.25) {
      return proj.roadY + 0.05;
    }
    return sampleBeachProfileY(proj.distOut, proj.roadY, proj.taper);
  };

  const walkZone: BeachWalkZone = {
    samples: strip.map((s) => ({ x: s.x, z: s.z, ox: s.ox, oz: s.oz, roadY: s.y })),
    pier: {
      startX: pierAnchor.x,
      startZ: pierAnchor.z,
      dirX: pierDirX,
      dirZ: pierDirZ,
      length: pierLen + 2.5,
      y: pierY,
      halfW: pierHalfW - 0.85,
    },
    heightAt: (_x, _z, distFromRoad, roadY) => sampleBeachProfileY(distFromRoad, roadY, 1),
  };

  const updateLighting = (mood: LightingMood) => {
    const lit = mood.streetLampIntensity > 0.35;
    for (const m of pierLampMats) {
      m.color.setHex(lit ? 0xffd185 : 0xdde6ee);
    }
    foamMat.opacity = mood.streetLampIntensity > 0.7 ? 0.2 : mood.streetLampIntensity > 0.35 ? 0.38 : 0.48;
  };

  const updateAnimation = (elapsed: number) => {
    // Gentle ocean breeze on palm fronds
    for (let i = 0; i < palmCrowns.length; i++) {
      const c = palmCrowns[i];
      c.rotation.z = Math.sin(elapsed * 1.15 + i * 0.9) * 0.045;
      c.rotation.x = Math.cos(elapsed * 0.9 + i * 1.3) * 0.032;
    }
    // Gentle wave bobbing on offshore yachts
    for (const b of animatedBoats) {
      b.group.position.y = b.baseY + Math.sin(elapsed * 1.45 + b.phase) * 0.16;
      b.group.rotation.z = Math.sin(elapsed * 1.1 + b.phase) * 0.025;
      b.group.rotation.x = Math.cos(elapsed * 0.85 + b.phase) * 0.015;
    }
  };

  const skipStaticBatch = new Set<THREE.Object3D>();
  for (const c of palmCrowns) {
    skipStaticBatch.add(c);
    if ((c as THREE.Group).isGroup) {
      batchStaticMeshes(c as THREE.Group, { cellSize: 0, disposables });
    }
  }
  for (const b of animatedBoats) {
    skipStaticBatch.add(b.group);
    batchStaticMeshes(b.group, { cellSize: 0, disposables });
  }
  const batchResult = batchStaticMeshes(group, {
    cellSize: 0,
    skipObjects: skipStaticBatch,
    disposables,
  });

  return {
    group,
    colliders,
    benches,
    walkZone,
    beachPoly,
    getSurfaceY,
    updateLighting,
    updateAnimation,
    dispose: () => {
      batchResult.dispose();
      for (const d of disposables) d.dispose();
    },
  };
}
