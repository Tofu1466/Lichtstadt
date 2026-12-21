import * as THREE from 'three';
import { CityTextureAtlas } from './textures';
import { ConformingGrid, createConformingQuadGrid } from './groundLightProjection';

export type VehicleArchetype = 'sedan' | 'coupe' | 'suv' | 'van' | 'compact' | 'tractor' | 'truck';

export interface VehicleLightRefs {
  hlMat: THREE.MeshBasicMaterial;
  tlMat: THREE.MeshBasicMaterial;
  blinkerLeftMat: THREE.MeshBasicMaterial;
  blinkerRightMat: THREE.MeshBasicMaterial;
  hlPool: THREE.Mesh;
  hlPoolGrid: ConformingGrid;
  hlPoolSpec: { width: number; zStart: number; zEnd: number };
  beaconGroup?: THREE.Group;
  beaconGlowMat?: THREE.MeshBasicMaterial;
  /** Trailer rear light refs (tractor only) */
  trailerGroup?: THREE.Group;
  trailerWheels?: THREE.Object3D[];
}

export interface BuiltVehicleModel {
  group: THREE.Group;
  wheels: THREE.Object3D[];
  frontSteerPivots: THREE.Group[];
  lights: VehicleLightRefs;
  halfLength: number;
  halfWidth: number;
  wheelRadius: number;
}

export interface SharedTrafficAssets {
  glassMat: THREE.MeshStandardMaterial;
  tireMat: THREE.MeshStandardMaterial;
  rimMat: THREE.MeshStandardMaterial;
  darkTrimMat: THREE.MeshStandardMaterial;
  chromeMat: THREE.MeshStandardMaterial;
  hlPoolMat: THREE.MeshBasicMaterial;
  shadowMat: THREE.MeshBasicMaterial;
  hayMat: THREE.MeshStandardMaterial;
  twineMat: THREE.MeshStandardMaterial;
  woodMat: THREE.MeshStandardMaterial;
  yellowRimMat: THREE.MeshStandardMaterial;
  tractorGreenMat: THREE.MeshStandardMaterial;
  tractorRedMat: THREE.MeshStandardMaterial;
  tractorChassisMat: THREE.MeshStandardMaterial;
  getBoxGeo: (w: number, h: number, d: number) => THREE.BoxGeometry;
  getCylGeo: (rt: number, rb: number, h: number, segs: number, rotZ?: number) => THREE.CylinderGeometry;
  getPlaneGeo: (w: number, d: number) => THREE.PlaneGeometry;
  getPaintMat: (hex: number, roughness: number, metalness: number) => THREE.MeshStandardMaterial;
  dispose: () => void;
}

export function createSharedTrafficAssets(
  atlas: CityTextureAtlas,
  lightsInitiallyOn: boolean
): SharedTrafficAssets {
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };
  const boxCache = new Map<string, THREE.BoxGeometry>();
  const cylCache = new Map<string, THREE.CylinderGeometry>();
  const planeCache = new Map<string, THREE.PlaneGeometry>();
  const paintCache = new Map<string, THREE.MeshStandardMaterial>();

  const getBoxGeo = (w: number, h: number, d: number): THREE.BoxGeometry => {
    const key = `${w}|${h}|${d}`;
    let g = boxCache.get(key);
    if (!g) {
      g = new THREE.BoxGeometry(w, h, d);
      boxCache.set(key, g);
      disposables.push(g);
    }
    return g;
  };
  const getCylGeo = (rt: number, rb: number, h: number, segs: number, rotZ = 0): THREE.CylinderGeometry => {
    const key = `${rt}|${rb}|${h}|${segs}|${rotZ}`;
    let g = cylCache.get(key);
    if (!g) {
      g = new THREE.CylinderGeometry(rt, rb, h, segs);
      if (rotZ !== 0) g.rotateZ(rotZ);
      cylCache.set(key, g);
      disposables.push(g);
    }
    return g;
  };
  const getPlaneGeo = (w: number, d: number): THREE.PlaneGeometry => {
    const key = `${w}|${d}`;
    let g = planeCache.get(key);
    if (!g) {
      g = new THREE.PlaneGeometry(w, d);
      planeCache.set(key, g);
      disposables.push(g);
    }
    return g;
  };
  const getPaintMat = (hex: number, roughness: number, metalness: number): THREE.MeshStandardMaterial => {
    const key = `${hex}|${roughness}|${metalness}`;
    let m = paintCache.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color: hex, roughness, metalness });
      paintCache.set(key, m);
      disposables.push(m);
    }
    return m;
  };

  return {
    glassMat: track(
      new THREE.MeshStandardMaterial({
        color: 0x0d1522,
        roughness: 0.12,
        metalness: 0.45,
      })
    ),
    tireMat: track(
      new THREE.MeshStandardMaterial({
        color: 0x131519,
        roughness: 0.92,
        metalness: 0.04,
      })
    ),
    rimMat: track(
      new THREE.MeshStandardMaterial({
        color: 0xbac3cf,
        roughness: 0.25,
        metalness: 0.85,
      })
    ),
    darkTrimMat: track(
      new THREE.MeshStandardMaterial({
        color: 0x1d2128,
        roughness: 0.65,
        metalness: 0.3,
      })
    ),
    chromeMat: track(
      new THREE.MeshStandardMaterial({
        color: 0xd0d7e2,
        roughness: 0.18,
        metalness: 0.92,
      })
    ),
    hlPoolMat: track(
      new THREE.MeshBasicMaterial({
        map: atlas.headlightPoolMap,
        transparent: true,
        opacity: lightsInitiallyOn ? 0.34 : 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexColors: true,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      })
    ),
    shadowMat: track(
      new THREE.MeshBasicMaterial({
        map: atlas.contactShadowMap,
        transparent: true,
        opacity: 0.56,
        depthWrite: false,
      })
    ),
    hayMat: track(
      new THREE.MeshStandardMaterial({
        color: 0xc9a34e,
        roughness: 0.95,
        metalness: 0.0,
      })
    ),
    twineMat: track(
      new THREE.MeshStandardMaterial({
        color: 0x5d4528,
        roughness: 0.9,
        metalness: 0.0,
      })
    ),
    woodMat: track(
      new THREE.MeshStandardMaterial({
        color: 0x6e4f34,
        roughness: 0.88,
        metalness: 0.02,
      })
    ),
    yellowRimMat: track(
      new THREE.MeshStandardMaterial({
        color: 0xe0b422,
        roughness: 0.38,
        metalness: 0.35,
      })
    ),
    tractorGreenMat: track(
      new THREE.MeshStandardMaterial({
        color: 0x266e2f,
        roughness: 0.4,
        metalness: 0.3,
      })
    ),
    tractorRedMat: track(
      new THREE.MeshStandardMaterial({
        color: 0xa62626,
        roughness: 0.42,
        metalness: 0.3,
      })
    ),
    tractorChassisMat: track(
      new THREE.MeshStandardMaterial({
        color: 0x23262b,
        roughness: 0.62,
        metalness: 0.55,
      })
    ),
    getBoxGeo,
    getCylGeo,
    getPlaneGeo,
    getPaintMat,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}

interface CarDims {
  bodyW: number;
  bodyH: number;
  bodyL: number;
  bodyY: number;
  cabinW: number;
  cabinH: number;
  cabinL: number;
  cabinZ: number;
  roofL: number;
  wheelR: number;
  wheelW: number;
  wheelZFront: number;
  wheelZRear: number;
}

const CAR_DIMS: Record<Exclude<VehicleArchetype, 'tractor' | 'truck'>, CarDims> = {
  sedan: {
    bodyW: 1.9,
    bodyH: 0.66,
    bodyL: 4.25,
    bodyY: 0.64,
    cabinW: 1.62,
    cabinH: 0.54,
    cabinL: 2.1,
    cabinZ: 0.14,
    roofL: 1.55,
    wheelR: 0.32,
    wheelW: 0.24,
    wheelZFront: -1.32,
    wheelZRear: 1.32,
  },
  coupe: {
    bodyW: 1.96,
    bodyH: 0.56,
    bodyL: 4.18,
    bodyY: 0.56,
    cabinW: 1.56,
    cabinH: 0.44,
    cabinL: 1.75,
    cabinZ: 0.28,
    roofL: 1.25,
    wheelR: 0.33,
    wheelW: 0.26,
    wheelZFront: -1.34,
    wheelZRear: 1.32,
  },
  compact: {
    bodyW: 1.78,
    bodyH: 0.64,
    bodyL: 3.55,
    bodyY: 0.62,
    cabinW: 1.52,
    cabinH: 0.56,
    cabinL: 1.95,
    cabinZ: 0.22,
    roofL: 1.55,
    wheelR: 0.29,
    wheelW: 0.21,
    wheelZFront: -1.08,
    wheelZRear: 1.12,
  },
  suv: {
    bodyW: 2.04,
    bodyH: 0.82,
    bodyL: 4.48,
    bodyY: 0.78,
    cabinW: 1.82,
    cabinH: 0.66,
    cabinL: 2.65,
    cabinZ: 0.32,
    roofL: 2.25,
    wheelR: 0.38,
    wheelW: 0.27,
    wheelZFront: -1.42,
    wheelZRear: 1.4,
  },
  van: {
    bodyW: 2.02,
    bodyH: 1.02,
    bodyL: 4.78,
    bodyY: 0.86,
    cabinW: 1.92,
    cabinH: 0.86,
    cabinL: 4.25,
    cabinZ: 0.2,
    roofL: 4.05,
    wheelR: 0.34,
    wheelW: 0.25,
    wheelZFront: -1.52,
    wheelZRear: 1.45,
  },
};

export function buildNpcCarModel(
  archetype: Exclude<VehicleArchetype, 'tractor' | 'truck'>,
  paintHex: number,
  shared: SharedTrafficAssets,
  lightsInitiallyOn: boolean,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T
): BuiltVehicleModel {
  const d = CAR_DIMS[archetype];
  const group = new THREE.Group();

  const paintMat = shared.getPaintMat(
    paintHex,
    archetype === 'coupe' ? 0.24 : 0.34,
    archetype === 'van' ? 0.3 : 0.58
  );

  // Per-vehicle dynamic light materials (brake lights + individual L/R blinkers!)
  const hlMat = trackMat(
    new THREE.MeshBasicMaterial({ color: lightsInitiallyOn ? 0xfff3d1 : 0x8e96a3 })
  );
  const tlMat = trackMat(
    new THREE.MeshBasicMaterial({ color: lightsInitiallyOn ? 0xc92525 : 0x5c1818 })
  );
  const blinkerLeftMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x45300b }));
  const blinkerRightMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x45300b }));

  // 1. Primary body
  const body = new THREE.Mesh(
    shared.getBoxGeo(d.bodyW, d.bodyH, d.bodyL),
    paintMat
  );
  body.position.y = d.bodyY;
  body.castShadow = true;
  group.add(body);

  // Lower dark bumper / skirt trim
  const trim = new THREE.Mesh(
    shared.getBoxGeo(d.bodyW + 0.05, 0.16, d.bodyL + 0.06),
    shared.darkTrimMat
  );
  trim.position.y = d.wheelR - 0.01;
  group.add(trim);

  // 2. Cabin greenhouse glass + painted roof cap
  const cabin = new THREE.Mesh(
    shared.getBoxGeo(d.cabinW, d.cabinH, d.cabinL),
    shared.glassMat
  );
  cabin.position.set(0, d.bodyY + d.bodyH * 0.5 + d.cabinH * 0.45, d.cabinZ);
  group.add(cabin);

  const roofCap = new THREE.Mesh(
    shared.getBoxGeo(d.cabinW - 0.08, 0.1, d.roofL),
    paintMat
  );
  roofCap.position.set(0, d.bodyY + d.bodyH * 0.5 + d.cabinH * 0.9 + 0.02, d.cabinZ + 0.02);
  group.add(roofCap);

  // Optional sport rear lip on coupe or roof rails on SUV
  if (archetype === 'coupe') {
    const lip = new THREE.Mesh(
      shared.getBoxGeo(d.bodyW * 0.82, 0.08, 0.24),
      shared.darkTrimMat
    );
    lip.position.set(0, d.bodyY + d.bodyH * 0.5 + 0.12, d.bodyL * 0.5 - 0.18);
    group.add(lip);
  } else if (archetype === 'suv') {
    const railGeo = shared.getBoxGeo(0.08, 0.08, d.roofL * 0.86);
    for (const sx of [-d.cabinW * 0.38, d.cabinW * 0.38]) {
      const rail = new THREE.Mesh(railGeo, shared.chromeMat);
      rail.position.set(sx, d.bodyY + d.bodyH * 0.5 + d.cabinH * 0.9 + 0.1, d.cabinZ + 0.02);
      group.add(rail);
    }
  }

  // Front grille accent
  const grille = new THREE.Mesh(
    shared.getBoxGeo(d.bodyW * 0.44, 0.2, 0.06),
    shared.darkTrimMat
  );
  grille.position.set(0, d.bodyY - 0.08, -d.bodyL * 0.5 - 0.01);
  group.add(grille);

  // Wing mirrors
  const mirrorGeo = shared.getBoxGeo(0.22, 0.11, 0.14);
  for (const sx of [-(d.bodyW * 0.5 + 0.06), d.bodyW * 0.5 + 0.06]) {
    const mir = new THREE.Mesh(mirrorGeo, paintMat);
    mir.position.set(sx, d.bodyY + d.bodyH * 0.45, -d.bodyL * 0.16);
    group.add(mir);
  }

  // 3. Articulated wheels (tire + metallic rim)
  const tireGeo = shared.getCylGeo(d.wheelR, d.wheelR, d.wheelW, 14, Math.PI / 2);
  const rimGeo = shared.getCylGeo(d.wheelR * 0.58, d.wheelR * 0.58, d.wheelW + 0.02, 10, Math.PI / 2);

  const wheels: THREE.Object3D[] = [];
  const frontSteerPivots: THREE.Group[] = [];
  const wxOff = d.bodyW * 0.5 - 0.02;

  for (const [wx, wz, isFront] of [
    [-wxOff, d.wheelZFront, true],
    [wxOff, d.wheelZFront, true],
    [-wxOff, d.wheelZRear, false],
    [wxOff, d.wheelZRear, false],
  ] as const) {
    const pivot = new THREE.Group();
    pivot.position.set(wx, d.wheelR, wz);
    const roller = new THREE.Group();
    roller.add(new THREE.Mesh(tireGeo, shared.tireMat));
    roller.add(new THREE.Mesh(rimGeo, shared.rimMat));
    pivot.add(roller);
    group.add(pivot);
    wheels.push(roller);
    if (isFront) frontSteerPivots.push(pivot);
  }

  // 4. Headlights & Taillights
  const hlGeo = shared.getBoxGeo(0.36, 0.14, 0.08);
  const frontZ = -d.bodyL * 0.5 - 0.015;
  const rearZ = d.bodyL * 0.5 + 0.015;

  for (const sx of [-(d.bodyW * 0.3), d.bodyW * 0.3]) {
    const hl = new THREE.Mesh(hlGeo, hlMat);
    hl.position.set(sx, d.bodyY + 0.06, frontZ);
    group.add(hl);
  }

  const tlBar = new THREE.Mesh(
    shared.getBoxGeo(d.bodyW * 0.62, 0.14, 0.08),
    tlMat
  );
  tlBar.position.set(0, d.bodyY + 0.12, rearZ);
  group.add(tlBar);

  // 5. Crisp wraparound amber turn signal blinkers (visible from front, rear & side!)
  const blinkGeo = shared.getBoxGeo(0.24, 0.15, 0.24);
  const blX = d.bodyW * 0.5 - 0.05;
  const blY = d.bodyY + 0.1;

  // Note: Car faces -Z! So driver's LEFT is -X, driver's RIGHT is +X.
  const flBlink = new THREE.Mesh(blinkGeo, blinkerLeftMat);
  flBlink.position.set(-blX, blY, frontZ + 0.08);
  const rlBlink = new THREE.Mesh(blinkGeo, blinkerLeftMat);
  rlBlink.position.set(-blX, blY, rearZ - 0.08);
  const frBlink = new THREE.Mesh(blinkGeo, blinkerRightMat);
  frBlink.position.set(blX, blY, frontZ + 0.08);
  const rrBlink = new THREE.Mesh(blinkGeo, blinkerRightMat);
  rrBlink.position.set(blX, blY, rearZ - 0.08);
  group.add(flBlink, rlBlink, frBlink, rrBlink);

  // 6. Headlight road glow pool (conforming grid) + soft contact shadow
  const hlZStart = d.bodyL * 0.5 - 0.05;
  const hlZEnd = hlZStart + 13.5;
  const hlPoolGrid = createConformingQuadGrid(3, 5, 8.8, hlZStart, hlZEnd, 0.055);
  trackGeo(hlPoolGrid.geometry);
  const hlPool = new THREE.Mesh(hlPoolGrid.geometry, shared.hlPoolMat);
  hlPool.frustumCulled = false;
  group.add(hlPool);

  const shadow = new THREE.Mesh(
    shared.getPlaneGeo(d.bodyW + 0.9, d.bodyL + 1.0),
    shared.shadowMat
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.03;
  group.add(shadow);

  return {
    group,
    wheels,
    frontSteerPivots,
    lights: {
      hlMat,
      tlMat,
      blinkerLeftMat,
      blinkerRightMat,
      hlPool,
      hlPoolGrid,
      hlPoolSpec: { width: 8.8, zStart: hlZStart, zEnd: hlZEnd },
    },
    halfLength: d.bodyL * 0.5,
    halfWidth: d.bodyW * 0.5,
    wheelRadius: d.wheelR,
  };
}

/**
 * Composite multi-part procedural Tractor (Trecker) + Articulated Hay-Bale Trailer!
 * Root faces -Z (forward = -Z), bottom-center grounded at y = 0.
 */
export function buildTractorModel(
  shared: SharedTrafficAssets,
  lightsInitiallyOn: boolean,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T
): BuiltVehicleModel {
  const group = new THREE.Group();
  const wheels: THREE.Object3D[] = [];
  const frontSteerPivots: THREE.Group[] = [];

  const bodyMat = shared.tractorGreenMat; // Classic John Deere / Fendt green!
  const hlMat = trackMat(
    new THREE.MeshBasicMaterial({ color: lightsInitiallyOn ? 0xfff0c2 : 0x9aa2ad })
  );
  const tlMat = trackMat(
    new THREE.MeshBasicMaterial({ color: lightsInitiallyOn ? 0xd92525 : 0x5e1818 })
  );
  const blinkerLeftMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x45300b }));
  const blinkerRightMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x45300b }));
  const beaconGlowMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffaa00 }));

  // 1. Dark steel underframe chassis
  const frame = new THREE.Mesh(
    shared.getBoxGeo(1.18, 0.42, 3.65),
    shared.tractorChassisMat
  );
  frame.position.set(0, 0.85, -0.05);
  frame.castShadow = true;
  group.add(frame);

  // Front weight bumper block
  const weight = new THREE.Mesh(
    shared.getBoxGeo(1.0, 0.48, 0.42),
    shared.tractorChassisMat
  );
  weight.position.set(0, 0.72, -2.02);
  weight.castShadow = true;
  group.add(weight);

  // 2. Sculpted engine hood (tapered forward green silhouette!)
  const hood = new THREE.Mesh(
    shared.getBoxGeo(1.08, 0.78, 1.98),
    bodyMat
  );
  hood.position.set(0, 1.4, -0.88);
  hood.castShadow = true;
  group.add(hood);

  // Radiator grille & side vents
  const grille = new THREE.Mesh(
    shared.getBoxGeo(0.92, 0.62, 0.08),
    shared.darkTrimMat
  );
  grille.position.set(0, 1.38, -1.89);
  group.add(grille);

  // Yellow racing stripe along tractor hood
  const stripe = new THREE.Mesh(
    shared.getBoxGeo(1.11, 0.1, 1.88),
    shared.yellowRimMat
  );
  stripe.position.set(0, 1.48, -0.88);
  group.add(stripe);

  // Tall vertical exhaust stack pipe
  const pipe = new THREE.Mesh(
    shared.getCylGeo(0.06, 0.07, 1.35, 8),
    shared.darkTrimMat
  );
  pipe.position.set(0.46, 2.28, -1.18);
  pipe.castShadow = true;
  group.add(pipe);

  // 3. Elevated glazed operator cab + green overhanging roof
  const cabFloor = new THREE.Mesh(
    shared.getBoxGeo(1.52, 0.18, 1.56),
    shared.tractorChassisMat
  );
  cabFloor.position.set(0, 1.24, 0.86);
  group.add(cabFloor);

  const cabGlass = new THREE.Mesh(
    shared.getBoxGeo(1.4, 1.32, 1.38),
    shared.glassMat
  );
  cabGlass.position.set(0, 1.98, 0.86);
  group.add(cabGlass);

  // Cab corner pillars
  const pillarGeo = shared.getBoxGeo(0.11, 1.38, 0.11);
  for (const sx of [-0.69, 0.69]) {
    for (const sz of [0.18, 1.54]) {
      const p = new THREE.Mesh(pillarGeo, shared.tractorChassisMat);
      p.position.set(sx, 1.98, sz);
      group.add(p);
    }
  }

  const cabRoof = new THREE.Mesh(
    shared.getBoxGeo(1.66, 0.18, 1.72),
    bodyMat
  );
  cabRoof.position.set(0, 2.74, 0.86);
  cabRoof.castShadow = true;
  group.add(cabRoof);

  // Rear wheel mudguard fenders (curved box arches over giant rear tires)
  const fenderGeo = shared.getBoxGeo(0.56, 0.16, 1.45);
  for (const sx of [-0.92, 0.92]) {
    const f = new THREE.Mesh(fenderGeo, bodyMat);
    f.position.set(sx, 1.78, 0.98);
    group.add(f);
  }

  // 4. Amber Rotating Roof Beacon (Rundumleuchte!)
  const beaconGroup = new THREE.Group();
  beaconGroup.position.set(0.45, 2.95, 0.86);
  const beaconBase = new THREE.Mesh(
    shared.getCylGeo(0.12, 0.14, 0.14, 10),
    shared.darkTrimMat
  );
  beaconBase.position.y = -0.05;
  const beaconLamp = new THREE.Mesh(
    shared.getCylGeo(0.11, 0.11, 0.24, 10),
    beaconGlowMat
  );
  beaconLamp.position.y = 0.12;
  beaconGroup.add(beaconBase, beaconLamp);
  group.add(beaconGroup);

  // 5. Giant Rear Wheels (r = 0.86) + Smaller Steerable Front Wheels (r = 0.52)
  const rearTireGeo = shared.getCylGeo(0.86, 0.86, 0.52, 18, Math.PI / 2);
  const rearRimGeo = shared.getCylGeo(0.48, 0.48, 0.55, 12, Math.PI / 2);

  for (const sx of [-0.96, 0.96]) {
    const roller = new THREE.Group();
    roller.position.set(sx, 0.86, 0.96);
    roller.add(new THREE.Mesh(rearTireGeo, shared.tireMat));
    roller.add(new THREE.Mesh(rearRimGeo, shared.yellowRimMat));
    group.add(roller);
    wheels.push(roller);
  }

  const frontTireGeo = shared.getCylGeo(0.52, 0.52, 0.34, 16, Math.PI / 2);
  const frontRimGeo = shared.getCylGeo(0.28, 0.28, 0.36, 10, Math.PI / 2);

  for (const sx of [-0.84, 0.84]) {
    const pivot = new THREE.Group();
    pivot.position.set(sx, 0.52, -1.36);
    const roller = new THREE.Group();
    roller.add(new THREE.Mesh(frontTireGeo, shared.tireMat));
    roller.add(new THREE.Mesh(frontRimGeo, shared.yellowRimMat));
    pivot.add(roller);
    group.add(pivot);
    wheels.push(roller);
    frontSteerPivots.push(pivot);
  }

  // 6. Headlights, Taillights, & Wraparound Amber Blinkers
  const hlGeo = shared.getBoxGeo(0.22, 0.16, 0.08);
  for (const sx of [-0.36, 0.36]) {
    const hl = new THREE.Mesh(hlGeo, hlMat);
    hl.position.set(sx, 1.48, -1.91);
    group.add(hl);
  }
  const tlGeo = shared.getBoxGeo(0.28, 0.14, 0.08);
  for (const sx of [-0.72, 0.72]) {
    const tl = new THREE.Mesh(tlGeo, tlMat);
    tl.position.set(sx, 1.66, 1.66);
    group.add(tl);
  }
  const blGeo = shared.getBoxGeo(0.2, 0.16, 0.18);
  for (const zPos of [-1.85, 1.62]) {
    const blL = new THREE.Mesh(blGeo, blinkerLeftMat);
    blL.position.set(-0.88, 1.56, zPos);
    const blR = new THREE.Mesh(blGeo, blinkerRightMat);
    blR.position.set(0.88, 1.56, zPos);
    group.add(blL, blR);
  }

  const hlPoolGrid = createConformingQuadGrid(3, 5, 8.5, 1.8, 13.8, 0.055);
  trackGeo(hlPoolGrid.geometry);
  const hlPool = new THREE.Mesh(hlPoolGrid.geometry, shared.hlPoolMat);
  hlPool.frustumCulled = false;
  group.add(hlPool);

  const shadow = new THREE.Mesh(
    shared.getPlaneGeo(3.2, 4.9),
    shared.shadowMat
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, 0.03, 0.05);
  group.add(shadow);

  // --- 7. Articulated Hay-Bale Flatbed Trailer (added to world group & updated smoothly by tractor!) ---
  const trailerGroup = new THREE.Group();
  const trailerWheels: THREE.Object3D[] = [];

  // Steel drawbar hitch tongue reaching forward to tractor rear
  const drawbar = new THREE.Mesh(
    shared.getBoxGeo(0.18, 0.14, 2.2),
    shared.tractorChassisMat
  );
  drawbar.position.set(0, 0.56, -2.55);
  trailerGroup.add(drawbar);

  // Wooden flatbed deck
  const deck = new THREE.Mesh(
    shared.getBoxGeo(2.18, 0.22, 4.2),
    shared.woodMat
  );
  deck.position.set(0, 0.92, 0.35);
  deck.castShadow = true;
  trailerGroup.add(deck);

  // Low timber side slats
  const railGeo = shared.getBoxGeo(0.12, 0.58, 4.2);
  for (const sx of [-1.03, 1.03]) {
    const r = new THREE.Mesh(railGeo, shared.woodMat);
    r.position.set(sx, 1.32, 0.35);
    trailerGroup.add(r);
  }
  const frontWall = new THREE.Mesh(
    shared.getBoxGeo(2.18, 0.58, 0.12),
    shared.woodMat
  );
  frontWall.position.set(0, 1.32, -1.7);
  trailerGroup.add(frontWall);
  const rearWall = frontWall.clone();
  rearWall.position.z = 2.4;
  trailerGroup.add(rearWall);

  // Three golden cylindrical hay bales strapped cleanly onto the flatbed!
  const baleGeo = shared.getCylGeo(0.68, 0.68, 1.72, 16, Math.PI / 2);
  const twineGeo = trackGeo(new THREE.TorusGeometry(0.69, 0.03, 6, 16));
  twineGeo.rotateY(Math.PI / 2);
  for (const [by, bz] of [
    [1.7, -0.58],
    [1.7, 0.98],
    [2.68, 0.2],
  ] as const) {
    const bale = new THREE.Mesh(baleGeo, shared.hayMat);
    bale.position.set(0, by, bz);
    bale.castShadow = true;
    trailerGroup.add(bale);
    for (const tx of [-0.45, 0.45]) {
      const tw = new THREE.Mesh(twineGeo, shared.twineMat);
      tw.position.set(tx, by, bz);
      trailerGroup.add(tw);
    }
  }

  // Trailer wheels
  const tTireGeo = shared.getCylGeo(0.46, 0.46, 0.34, 14, Math.PI / 2);
  const tRimGeo = shared.getCylGeo(0.26, 0.26, 0.36, 10, Math.PI / 2);
  for (const sx of [-0.94, 0.94]) {
    const tw = new THREE.Group();
    tw.position.set(sx, 0.46, 0.55);
    tw.add(new THREE.Mesh(tTireGeo, shared.tireMat));
    tw.add(new THREE.Mesh(tRimGeo, shared.tractorRedMat));
    trailerGroup.add(tw);
    trailerWheels.push(tw);
  }

  // Trailer rear taillights & blinkers so following drivers clearly see the tractor signaling!
  const tRearTl = new THREE.Mesh(
    shared.getBoxGeo(0.32, 0.14, 0.08),
    tlMat
  );
  tRearTl.position.set(-0.62, 0.78, 2.48);
  const tRearTl2 = tRearTl.clone();
  tRearTl2.position.x = 0.62;
  trailerGroup.add(tRearTl, tRearTl2);

  const tBlL = new THREE.Mesh(
    shared.getBoxGeo(0.22, 0.15, 0.1),
    blinkerLeftMat
  );
  tBlL.position.set(-0.92, 0.78, 2.48);
  const tBlR = new THREE.Mesh(
    shared.getBoxGeo(0.22, 0.15, 0.1),
    blinkerRightMat
  );
  tBlR.position.set(0.92, 0.78, 2.48);
  trailerGroup.add(tBlL, tBlR);

  const tShadow = new THREE.Mesh(
    shared.getPlaneGeo(2.9, 5.2),
    shared.shadowMat
  );
  tShadow.rotation.x = -Math.PI / 2;
  tShadow.position.set(0, 0.03, 0.35);
  trailerGroup.add(tShadow);

  return {
    group,
    wheels,
    frontSteerPivots,
    lights: {
      hlMat,
      tlMat,
      blinkerLeftMat,
      blinkerRightMat,
      hlPool,
      hlPoolGrid,
      hlPoolSpec: { width: 8.5, zStart: 1.8, zEnd: 13.8 },
      beaconGroup,
      beaconGlowMat,
      trailerGroup,
      trailerWheels,
    },
    halfLength: 2.15,
    halfWidth: 1.15,
    wheelRadius: 0.7,
  };
}

/**
 * European Cab-Over Cargo LKW (7.4m long, 3 axles / 6 wheels, tall painted cab,
 * insulated box container with livery stripe, amber cab roof markers, and headlights).
 */
export function buildTruckModel(
  cabColorHex: number,
  shared: SharedTrafficAssets,
  lightsInitiallyOn: boolean,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T
): BuiltVehicleModel {
  const group = new THREE.Group();
  const wheels: THREE.Object3D[] = [];
  const frontSteerPivots: THREE.Group[] = [];

  const cabMat = shared.getPaintMat(cabColorHex, 0.32, 0.55);
  const cargoBoxMat = shared.getPaintMat(0xe6ebf0, 0.58, 0.14);
  const stripeMat = shared.getPaintMat(cabColorHex, 0.42, 0.38);

  const hlMat = trackMat(new THREE.MeshBasicMaterial({ color: lightsInitiallyOn ? 0xfff3d1 : 0x8a929e }));
  const tlMat = trackMat(new THREE.MeshBasicMaterial({ color: lightsInitiallyOn ? 0xb52424 : 0x5c1818 }));
  const blinkerLeftMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x3f2a08 }));
  const blinkerRightMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x3f2a08 }));
  const markerMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffb320 }));

  // 1. Heavy steel chassis frame rails & bumpers
  const chassis = new THREE.Mesh(
    shared.getBoxGeo(1.76, 0.34, 7.05),
    shared.tractorChassisMat
  );
  chassis.position.set(0, 0.64, 0.05);
  chassis.castShadow = true;
  group.add(chassis);

  const frontBumper = new THREE.Mesh(
    shared.getBoxGeo(2.34, 0.42, 0.32),
    shared.darkTrimMat
  );
  frontBumper.position.set(0, 0.64, -3.52);
  group.add(frontBumper);

  const rearBar = new THREE.Mesh(
    shared.getBoxGeo(2.26, 0.24, 0.2),
    shared.darkTrimMat
  );
  rearBar.position.set(0, 0.56, 3.62);
  group.add(rearBar);

  // Side fuel tanks / toolboxes tucked cleanly between front & rear axles
  const tankGeo = shared.getBoxGeo(0.38, 0.44, 1.45);
  for (const sx of [-0.94, 0.94]) {
    const tank = new THREE.Mesh(tankGeo, shared.chromeMat);
    tank.position.set(sx, 0.66, -0.35);
    group.add(tank);
  }

  // 2. Forward Cab-Over Driver Cabin
  const cabBody = new THREE.Mesh(
    shared.getBoxGeo(2.32, 2.15, 1.95),
    cabMat
  );
  cabBody.position.set(0, 1.85, -2.55);
  cabBody.castShadow = true;
  cabBody.receiveShadow = true;
  group.add(cabBody);

  // Aerodynamic roof spoiler fairing tapering toward cargo box
  const fairing = new THREE.Mesh(
    shared.getBoxGeo(2.22, 0.58, 1.45),
    cabMat
  );
  fairing.position.set(0, 3.16, -2.25);
  fairing.rotation.x = -0.2;
  fairing.castShadow = true;
  group.add(fairing);

  // Panoramic windshield + cab side windows
  const windshield = new THREE.Mesh(
    shared.getBoxGeo(2.12, 0.92, 0.08),
    shared.glassMat
  );
  windshield.position.set(0, 2.32, -3.51);
  group.add(windshield);

  const sideWinGeo = shared.getBoxGeo(0.08, 0.78, 1.25);
  const truckMirrorGeo = shared.getBoxGeo(0.14, 0.44, 0.16);
  for (const sx of [-1.14, 1.14]) {
    const sideWin = new THREE.Mesh(sideWinGeo, shared.glassMat);
    sideWin.position.set(sx, 2.32, -2.62);
    group.add(sideWin);

    // Tall wing mirror arm
    const mirror = new THREE.Mesh(truckMirrorGeo, shared.darkTrimMat);
    mirror.position.set(sx * 1.12, 2.25, -3.28);
    group.add(mirror);
  }

  // Front radiator grille + sun visor
  const grille = new THREE.Mesh(
    shared.getBoxGeo(1.64, 0.68, 0.08),
    shared.darkTrimMat
  );
  grille.position.set(0, 1.32, -3.52);
  group.add(grille);

  const visor = new THREE.Mesh(
    shared.getBoxGeo(2.28, 0.14, 0.3),
    shared.darkTrimMat
  );
  visor.position.set(0, 2.94, -3.6);
  group.add(visor);

  const markerGeo = shared.getBoxGeo(0.16, 0.1, 0.1);
  for (const mx of [-0.72, 0, 0.72]) {
    const mk = new THREE.Mesh(markerGeo, markerMat);
    mk.position.set(mx, 3.04, -3.48);
    group.add(mk);
  }

  // 3. Insulated Cargo Box Body + Livery Band + Roll-up Rear Door
  const boxLen = 4.92;
  const boxW = 2.42;
  const boxH = 2.52;
  const boxZ = 1.12;
  const cargoBox = new THREE.Mesh(
    shared.getBoxGeo(boxW, boxH, boxLen),
    cargoBoxMat
  );
  cargoBox.position.set(0, 2.1, boxZ);
  cargoBox.castShadow = true;
  cargoBox.receiveShadow = true;
  group.add(cargoBox);

  const liveryStripe = new THREE.Mesh(
    shared.getBoxGeo(boxW + 0.04, 0.46, boxLen - 0.12),
    stripeMat
  );
  liveryStripe.position.set(0, 2.08, boxZ);
  group.add(liveryStripe);

  const rearDoor = new THREE.Mesh(
    shared.getBoxGeo(boxW - 0.24, boxH - 0.24, 0.08),
    shared.rimMat
  );
  rearDoor.position.set(0, 2.1, boxZ + boxLen * 0.5 + 0.02);
  group.add(rearDoor);

  // 4. Heavy Duty Wheels (1 Steerable Front Axle + Tandem Dual-Rear Axles)
  const wheelR = 0.5;
  const tireGeo = shared.getCylGeo(wheelR, wheelR, 0.34, 16, Math.PI / 2);
  const rimGeo = shared.getCylGeo(0.28, 0.28, 0.36, 10, Math.PI / 2);

  for (const sx of [-1.06, 1.06]) {
    const pivot = new THREE.Group();
    pivot.position.set(sx, wheelR, -2.55);
    const roller = new THREE.Group();
    roller.add(new THREE.Mesh(tireGeo, shared.tireMat));
    roller.add(new THREE.Mesh(rimGeo, shared.rimMat));
    pivot.add(roller);
    group.add(pivot);
    wheels.push(roller);
    frontSteerPivots.push(pivot);
  }

  for (const rz of [1.28, 2.48]) {
    for (const sx of [-1.04, 1.04]) {
      const roller = new THREE.Group();
      roller.position.set(sx, wheelR, rz);
      roller.add(new THREE.Mesh(tireGeo, shared.tireMat));
      roller.add(new THREE.Mesh(rimGeo, shared.rimMat));
      group.add(roller);
      wheels.push(roller);
    }
  }

  // 5. Headlights, Taillights, Amber Blinkers & Ground Pools
  const hlGeo = shared.getBoxGeo(0.32, 0.16, 0.08);
  const tlGeo = shared.getBoxGeo(0.34, 0.14, 0.08);
  const blGeo = shared.getBoxGeo(0.18, 0.14, 0.12);

  for (const sx of [-0.88, 0.88]) {
    const hl = new THREE.Mesh(hlGeo, hlMat);
    hl.position.set(sx, 0.68, -3.66);
    group.add(hl);

    const tl = new THREE.Mesh(tlGeo, tlMat);
    tl.position.set(sx, 0.62, 3.68);
    group.add(tl);
  }
  for (const zPos of [-3.6, 3.64]) {
    const blL = new THREE.Mesh(blGeo, blinkerLeftMat);
    blL.position.set(-1.08, 0.68, zPos);
    const blR = new THREE.Mesh(blGeo, blinkerRightMat);
    blR.position.set(1.08, 0.68, zPos);
    group.add(blL, blR);
  }

  const hlPoolGrid = createConformingQuadGrid(3, 5, 9.6, 3.05, 16.55, 0.055);
  trackGeo(hlPoolGrid.geometry);
  const hlPool = new THREE.Mesh(hlPoolGrid.geometry, shared.hlPoolMat);
  hlPool.frustumCulled = false;
  group.add(hlPool);

  const shadow = new THREE.Mesh(
    shared.getPlaneGeo(3.4, 8.2),
    shared.shadowMat
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, 0.03, 0.05);
  group.add(shadow);

  return {
    group,
    wheels,
    frontSteerPivots,
    lights: {
      hlMat,
      tlMat,
      blinkerLeftMat,
      blinkerRightMat,
      hlPool,
      hlPoolGrid,
      hlPoolSpec: { width: 9.6, zStart: 3.05, zEnd: 16.55 },
    },
    halfLength: 3.6,
    halfWidth: 1.22,
    wheelRadius: wheelR,
  };
}
