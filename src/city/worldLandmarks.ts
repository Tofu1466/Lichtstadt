import * as THREE from 'three';
import { batchStaticMeshes } from './meshBatcher';
import {
  FOREST_CLEARING,
  IslandModel,
  NORTH_TUNNEL,
  QUARRY_CENTER,
} from './islandTerrain';
import { CityCollider, LightingMood } from './types';

export interface WorldLandmarksResult {
  group: THREE.Group;
  colliders: CityCollider[];
  updateLighting: (mood: LightingMood) => void;
  updateAnimation: (elapsed: number) => void;
  dispose: () => void;
}

export function buildWorldLandmarks(island: IslandModel): WorldLandmarksResult {
  const group = new THREE.Group();
  const colliders: CityCollider[] = [];
  const disposables: Array<{ dispose: () => void }> = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  const concreteMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x5c626d, roughness: 0.9, metalness: 0.05 })
  );
  const darkTunnelMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x353b46, roughness: 0.9, metalness: 0.08 })
  );
  const hazardYellowMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xdca02a, roughness: 0.52, metalness: 0.18 })
  );
  const steelDarkMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x2e3540, roughness: 0.44, metalness: 0.72 })
  );
  const woodMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x6b4c32, roughness: 0.92, metalness: 0.0 })
  );
  const rockMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x354230, roughness: 0.96, metalness: 0.02, flatShading: true })
  );
  const beaconMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffa726 }));

  // =====================================================================
  // 1. ILLUMINATED MOUNTAIN TUNNEL (NORTH PASS)
  // =====================================================================
  let tunnelGlowMat: THREE.MeshBasicMaterial;
  {
    const t = NORTH_TUNNEL;
    const len = t.maxX - t.minX;
    const midX = (t.minX + t.maxX) * 0.5;
    const wallH = t.roofY - t.floorY;
    const wallThick = 1.4;

    const tunnelGroup = new THREE.Group();
    tunnelGroup.position.set(midX, 0, t.z);

    // Side concrete walls ending cleanly inside the portal headwalls (never poking out past lintel)
    const wallLen = len + 8;
    const wallGeo = trackGeo(new THREE.BoxGeometry(wallLen, wallH + 1.0, wallThick));
    const wallN = new THREE.Mesh(wallGeo, darkTunnelMat);
    wallN.position.set(0, t.floorY + wallH * 0.5, -(t.halfW + wallThick * 0.5));
    wallN.receiveShadow = true;
    const wallS = new THREE.Mesh(wallGeo, darkTunnelMat);
    wallS.position.set(0, t.floorY + wallH * 0.5, t.halfW + wallThick * 0.5);
    wallS.receiveShadow = true;
    tunnelGroup.add(wallN, wallS);

    // Ceiling slab sealing solidly beneath the mountain ridge
    const roofGeo = trackGeo(new THREE.BoxGeometry(wallLen, 2.0, (t.halfW + wallThick + 1.4) * 2));
    const roof = new THREE.Mesh(roofGeo, darkTunnelMat);
    roof.position.set(0, t.roofY + 0.95, 0);
    tunnelGroup.add(roof);

    // Solid flared concrete portal headwalls & angled wing walls at West & East entrances
    const lintelGeo = trackGeo(new THREE.BoxGeometry(8.0, 3.2, (t.halfW + 4.8) * 2));
    const cheekGeo = trackGeo(new THREE.BoxGeometry(11.0, wallH + 4.2, 5.4));
    const wingGeo = trackGeo(new THREE.BoxGeometry(14.0, wallH + 1.4, 2.4));
    tunnelGlowMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffd590 }));
    const portalSoffitGeo = trackGeo(new THREE.BoxGeometry(0.45, 0.24, t.halfW * 1.75));

    for (const side of [-1, 1]) {
      const px = side * (len * 0.5 + 2.6);
      // Heavy side buttress cheeks covering the full terrain cut border (z ∈ [-493.2, -466.8])
      const cN = new THREE.Mesh(cheekGeo, concreteMat);
      cN.position.set(px - side * 1.5, t.floorY + (wallH + 1.2) * 0.5, -(t.halfW + 2.7));
      cN.castShadow = true;
      cN.receiveShadow = true;
      const cS = new THREE.Mesh(cheekGeo, concreteMat);
      cS.position.set(px - side * 1.5, t.floorY + (wallH + 1.2) * 0.5, t.halfW + 2.7);
      cS.castShadow = true;
      cS.receiveShadow = true;

      // Angled flared retaining wing walls guiding smoothly into the hillside embankment
      for (const zs of [-1, 1]) {
        const wing = new THREE.Mesh(wingGeo, concreteMat);
        wing.position.set(px + side * 6.8, t.floorY + wallH * 0.34, zs * (t.halfW + 4.7));
        wing.rotation.y = side * zs * -0.42;
        wing.receiveShadow = true;
        tunnelGroup.add(wing);
      }

      const lintel = new THREE.Mesh(lintelGeo, concreteMat);
      lintel.position.set(px, t.roofY + 1.6, 0);
      lintel.castShadow = true;
      lintel.receiveShadow = true;

      // Upper concrete coping beam crowning the portal face
      const capBeam = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(3.2, 1.3, (t.halfW + 5.6) * 2)),
        concreteMat
      );
      capBeam.position.set(px + side * 2.4, t.roofY + 3.2, 0);

      // Hazard clearance stripe bar & warm entry soffit light on portal lintel
      const bar = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.45, 0.72, t.halfW * 2.0)),
        hazardYellowMat
      );
      bar.position.set(px + side * 4.05, t.roofY + 0.65, 0);

      const portalSoffit = new THREE.Mesh(portalSoffitGeo, tunnelGlowMat);
      portalSoffit.position.set(px + side * 3.2, t.roofY - 0.1, 0);

      tunnelGroup.add(cN, cS, lintel, capBeam, bar, portalSoffit);

      // Subtle glowing clearance beacons flanking portal entry
      for (const zs of [-1, 1]) {
        const lamp = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.45, 0.45, 0.45)), beaconMat);
        lamp.position.set(px + side * 4.1, t.floorY + 3.8, zs * (t.halfW + 0.85));
        tunnelGroup.add(lamp);
      }
    }

    // Raised emergency concrete curbs along inner tunnel sides
    const curbGeo = trackGeo(new THREE.BoxGeometry(len, 0.45, 0.75));
    const curbN = new THREE.Mesh(curbGeo, concreteMat);
    curbN.position.set(0, t.floorY + 0.22, -(t.halfW - 0.35));
    const curbS = new THREE.Mesh(curbGeo, concreteMat);
    curbS.position.set(0, t.floorY + 0.22, t.halfW - 0.35);
    tunnelGroup.add(curbN, curbS);

    // Warm overhead sodium ceiling light strips (instanced for single draw call!)
    const stripGeo = trackGeo(new THREE.BoxGeometry(4.2, 0.22, 1.35));
    const stripCount = Math.floor(len / 20);
    const instStrips = new THREE.InstancedMesh(stripGeo, tunnelGlowMat, stripCount);
    const _m = new THREE.Matrix4();
    for (let i = 0; i < stripCount; i++) {
      const lx = -len * 0.5 + 14 + i * 20;
      _m.makeTranslation(lx, t.roofY - 0.14, 0);
      instStrips.setMatrixAt(i, _m);
    }
    instStrips.instanceMatrix.needsUpdate = true;
    instStrips.computeBoundingSphere();
    tunnelGroup.add(instStrips);

    // Side reflectors along tunnel walls for strong sense of speed!
    const reflGeo = trackGeo(new THREE.BoxGeometry(0.65, 0.28, 0.16));
    const reflMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffe4b5 }));
    const instRefl = new THREE.InstancedMesh(reflGeo, reflMat, stripCount * 2);
    let rIdx = 0;
    for (let i = 0; i < stripCount; i++) {
      const lx = -len * 0.5 + 14 + i * 20;
      _m.makeTranslation(lx, t.floorY + 1.2, -(t.halfW - 0.1));
      instRefl.setMatrixAt(rIdx++, _m);
      _m.makeTranslation(lx, t.floorY + 1.2, t.halfW - 0.1);
      instRefl.setMatrixAt(rIdx++, _m);
    }
    instRefl.instanceMatrix.needsUpdate = true;
    instRefl.computeBoundingSphere();
    tunnelGroup.add(instRefl);

    group.add(tunnelGroup);

    // Exact tunnel side-wall colliders (keeps vehicle smoothly inside bore!)
    colliders.push({
      minX: t.minX,
      maxX: t.maxX,
      minZ: t.z - t.halfW - 2.2,
      maxZ: t.z - t.halfW,
      cx: midX,
      cz: t.z - t.halfW - 1.1,
      halfW: len * 0.5,
      halfD: 1.1,
      kind: 'building',
      baseY: t.floorY,
      maxY: t.roofY + 1.0,
    });
    colliders.push({
      minX: t.minX,
      maxX: t.maxX,
      minZ: t.z + t.halfW,
      maxZ: t.z + t.halfW + 2.2,
      cx: midX,
      cz: t.z + t.halfW + 1.1,
      halfW: len * 0.5,
      halfD: 1.1,
      kind: 'building',
      baseY: t.floorY,
      maxY: t.roofY + 1.0,
    });
  }

  // =====================================================================
  // 2. QUARRY LANDMARKS (STEINBRUCH: Excavator, Conveyor, Rock Piles, Office)
  // =====================================================================
  const excavatorCabGroups: THREE.Group[] = [];
  {
    const qx = QUARRY_CENTER.x;
    const qz = QUARRY_CENTER.z;
    const qy = QUARRY_CENTER.pitY;

    // Flat crushed-gravel apron inside quarry floor
    const yardMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x9b9280, roughness: 0.96, metalness: 0.0 })
    );
    const yard = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(58, 64, 1.2, 28)), yardMat);
    yard.position.set(qx, qy - 0.55, qz);
    yard.receiveShadow = true;
    group.add(yard);

    // Crushed gravel stockpile cones kept strictly along the WEST & SOUTH-EAST outer pit rim (never blocking road!)
    const piles: Array<[number, number, number, number]> = [
      [qx - 58, qz - 42, 16, 11.5],
      [qx - 64, qz + 6, 14, 9.5],
      [qx - 48, qz + 44, 13, 8.2],
      [qx + 42, qz - 62, 12, 8.0],
    ];
    for (const [px, pz, rad, h] of piles) {
      const pileY = island.terrainHeightAt(px, pz);
      const pile = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(rad, h, 10)), rockMat);
      pile.position.set(px, Math.max(qy, pileY) + h * 0.42 - 1.2, pz);
      pile.castShadow = true;
      pile.receiveShadow = true;
      group.add(pile);
      const pileBaseY = Math.max(qy, pileY) - 1.2;
      colliders.push({
        minX: px - rad * 0.72,
        maxX: px + rad * 0.72,
        minZ: pz - rad * 0.72,
        maxZ: pz + rad * 0.72,
        cx: px,
        cz: pz,
        radius: rad * 0.72,
        kind: 'rock',
        baseY: pileBaseY,
        maxY: pileBaseY + h * 0.92,
      });
    }

    // Inclined Quarry Conveyor Belt & Crusher Hopper on the WEST side well clear of the haul road
    const crusherX = qx - 44;
    const crusherZ = qz - 22;
    const crusherGroup = new THREE.Group();
    crusherGroup.position.set(crusherX, qy, crusherZ);
    const hopper = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(10, 9.5, 10)), steelDarkMat);
    hopper.position.set(0, 4.75, 0);
    hopper.castShadow = true;
    const chute = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(5.8, 3.2, 4.2, 4)), hazardYellowMat);
    chute.rotation.y = Math.PI / 4;
    chute.position.set(0, 11.4, 0);
    const beltLen = 30;
    const belt = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(beltLen, 1.4, 2.6)), steelDarkMat);
    belt.position.set(-10, 10.6, -12);
    belt.rotation.y = Math.atan2(-18, -22);
    belt.rotation.z = -0.22;
    belt.castShadow = true;
    crusherGroup.add(hopper, chute, belt);
    group.add(crusherGroup);
    colliders.push({
      minX: crusherX - 5.5,
      maxX: crusherX + 5.5,
      minZ: crusherZ - 5.5,
      maxZ: crusherZ + 5.5,
      cx: crusherX,
      cz: crusherZ,
      halfW: 5.5,
      halfD: 5.5,
      kind: 'building',
      baseY: qy,
      maxY: qy + 13.5,
    });

    // Articulated Heavy Mining Excavator on the EAST rim watching over the drivable haul road
    const exX = qx + 34;
    const exZ = qz - 32;
    const exGroup = new THREE.Group();
    exGroup.position.set(exX, qy, exZ);
    const trackGeoBox = trackGeo(new THREE.BoxGeometry(5.4, 1.35, 1.55));
    const trL = new THREE.Mesh(trackGeoBox, steelDarkMat);
    trL.position.set(0, 0.68, -2.0);
    const trR = new THREE.Mesh(trackGeoBox, steelDarkMat);
    trR.position.set(0, 0.68, 2.0);
    exGroup.add(trL, trR);

    const turret = new THREE.Group();
    turret.position.y = 1.6;
    const body = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.2, 2.4, 4.2)), hazardYellowMat);
    body.position.set(-0.6, 1.2, 0);
    body.castShadow = true;
    const cab = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.2, 2.8, 1.7)), steelDarkMat);
    cab.position.set(1.2, 2.0, -1.2);
    const boom = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(8.5, 0.95, 0.9)), hazardYellowMat);
    boom.position.set(4.5, 4.2, 0.4);
    boom.rotation.z = 0.55;
    boom.castShadow = true;
    const stick = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.0, 0.72, 0.72)), hazardYellowMat);
    stick.position.set(8.8, 3.6, 0.4);
    stick.rotation.z = -0.85;
    const bucket = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.0, 1.5, 1.9)), steelDarkMat);
    bucket.position.set(10.6, 1.2, 0.4);
    turret.add(body, cab, boom, stick, bucket);
    exGroup.add(turret);
    excavatorCabGroups.push(turret);
    group.add(exGroup);
    colliders.push({
      minX: exX - 4.5,
      maxX: exX + 4.5,
      minZ: exZ - 4.5,
      maxZ: exZ + 4.5,
      cx: exX,
      cz: exZ,
      radius: 4.5,
      kind: 'container',
      baseY: qy,
      maxY: qy + 6.5,
    });

    // Quarry Container Site Office + Warning Beacon on South-East side clear of entry lane
    const officeX = qx + 56;
    const officeZ = qz + 38;
    const office = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(9.0, 3.2, 4.4)), concreteMat);
    office.position.set(officeX, qy + 1.6, officeZ);
    office.castShadow = true;
    group.add(office);
    const bPole = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.12, 0.16, 4.2, 6)), steelDarkMat);
    bPole.position.set(officeX - 4.8, qy + 2.1, officeZ - 2.0);
    const bHead = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.32, 8, 8)), beaconMat);
    bHead.position.set(officeX - 4.8, qy + 4.35, officeZ - 2.0);
    group.add(bPole, bHead);
    colliders.push({
      minX: officeX - 4.7,
      maxX: officeX + 4.7,
      minZ: officeZ - 2.4,
      maxZ: officeZ + 2.4,
      cx: officeX,
      cz: officeZ,
      halfW: 4.7,
      halfD: 2.4,
      kind: 'building',
      baseY: qy,
      maxY: qy + 3.4,
    });
  }

  // =====================================================================
  // 3. FOREST TIMBER CLEARING (HOLZLAGER & RASTHÜTTE)
  // =====================================================================
  {
    const fx = FOREST_CLEARING.x;
    const fz = FOREST_CLEARING.z;
    const fy = island.terrainHeightAt(fx + 14, fz - 14);

    // Timber log piles stacked neatly on the open clearing well off the forest road
    const logGeo = trackGeo(new THREE.CylinderGeometry(0.34, 0.36, 7.2, 7));
    logGeo.rotateZ(Math.PI / 2);
    const isOffRoad = (sx: number, sz: number, minEdgeClear = 5.5): boolean => {
      for (const road of island.roads) {
        const hw = road.width * 0.5 + minEdgeClear;
        const hw2 = hw * hw;
        for (const sp of road.samples) {
          const dx = sx - sp.x;
          const dz = sz - sp.z;
          if (dx * dx + dz * dz < hw2) return false;
        }
      }
      return true;
    };
    const addLogStack = (sx: number, sz: number, yaw: number) => {
      if (!isOffRoad(sx, sz, 5.2)) return;
      const sy = island.terrainHeightAt(sx, sz);
      const sg = new THREE.Group();
      sg.position.set(sx, sy, sz);
      sg.rotation.y = yaw;
      for (let row = 0; row < 3; row++) {
        const count = 4 - row;
        for (let i = 0; i < count; i++) {
          const log = new THREE.Mesh(logGeo, woodMat);
          log.position.set(0, 0.34 + row * 0.56, (i - (count - 1) * 0.5) * 0.68);
          log.castShadow = true;
          sg.add(log);
        }
      }
      group.add(sg);
      colliders.push({
        minX: sx - 3.6,
        maxX: sx + 3.6,
        minZ: sz - 2.0,
        maxZ: sz + 2.0,
        cx: sx,
        cz: sz,
        halfW: 3.6,
        halfD: 1.6,
        rotY: yaw,
        kind: 'container',
        baseY: sy,
        maxY: sy + 2.2,
      });
    };
    addLogStack(fx - 14, fz + 22, 0.24);
    addLogStack(fx - 4, fz + 29, -0.32);
    addLogStack(fx + 24, fz + 18, 0.48);

    // Small rustic forest shelter hut
    const hut = new THREE.Group();
    hut.position.set(fx + 10, fy, fz + 18);
    hut.rotation.y = 0.6;
    const base = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.2, 3.0, 5.2)), woodMat);
    base.position.y = 1.5;
    base.castShadow = true;
    const roof = new THREE.Mesh(
      trackGeo(new THREE.ConeGeometry(5.2, 2.4, 4)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0x3b4d3e, roughness: 0.9 }))
    );
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 4.2;
    roof.castShadow = true;
    hut.add(base, roof);
    group.add(hut);
    colliders.push({
      minX: fx + 6.5,
      maxX: fx + 13.5,
      minZ: fz + 14.5,
      maxZ: fz + 21.5,
      cx: fx + 10,
      cz: fz + 18,
      radius: 3.6,
      kind: 'kiosk',
      baseY: fy,
      maxY: fy + 5.4,
    });
  }

  const updateLighting = (_mood: LightingMood) => {
    // Tunnel lamps stay warm & bright regardless of time of day!
    tunnelGlowMat.color.setHex(0xffda9e);
  };

  const updateAnimation = (elapsed: number) => {
    // Gentle excavator cab slew in the quarry
    for (let i = 0; i < excavatorCabGroups.length; i++) {
      excavatorCabGroups[i].rotation.y = Math.sin(elapsed * 0.28 + i) * 0.65 - 0.35;
    }
    // Subtle construction beacon pulse
    beaconMat.color.setHex(Math.sin(elapsed * 3.8) > 0.15 ? 0xffab2e : 0x5c340b);
  };

  const skipStaticBatch = new Set<THREE.Object3D>();
  for (const cab of excavatorCabGroups) skipStaticBatch.add(cab);
  const batchResult = batchStaticMeshes(group, {
    cellSize: 0,
    skipObjects: skipStaticBatch,
    disposables,
  });

  return {
    group,
    colliders,
    updateLighting,
    updateAnimation,
    dispose: () => {
      batchResult.dispose();
      for (const d of disposables) d.dispose();
    },
  };
}
