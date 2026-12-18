import * as THREE from 'three';
import { createSeededRandom, pick, randInt, randRange } from './random';
import { CityTextureAtlas } from './textures';
import { createVolumetricConeMaterial } from './volumetricLight';
import {
  CityCollider,
  LightingMood,
  MiniMapBlock,
  MiniMapData,
  MiniMapRoad,
  TrafficLane,
} from './types';

export interface GeneratedCity {
  group: THREE.Group;
  seed: number;
  boundHalf: number;
  colliders: CityCollider[];
  miniMap: MiniMapData;
  trafficLanes: TrafficLane[];
  spawnPoint: { x: number; z: number; heading: number };
  updateLighting: (mood: LightingMood) => void;
  updateAnimation: (elapsed: number) => void;
  dispose: () => void;
}

/**
 * Scales UVs of a BoxGeometry so facade windows keep uniform real-world aspect ratio
 * while allowing all buildings to share just 5 PBR facade materials (few draw calls).
 */
function scaleBoxUVs(
  geo: THREE.BoxGeometry,
  width: number,
  height: number,
  depth: number,
  tileMeters = 18
) {
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  // BoxGeometry face order: +x, -x, +y, -y, +z, -z (4 verts each)
  const scales: [number, number][] = [
    [Math.max(1, depth / tileMeters), Math.max(1, height / tileMeters)], // +x
    [Math.max(1, depth / tileMeters), Math.max(1, height / tileMeters)], // -x
    [Math.max(1, width / tileMeters), Math.max(1, depth / tileMeters)], // +y
    [Math.max(1, width / tileMeters), Math.max(1, depth / tileMeters)], // -y
    [Math.max(1, width / tileMeters), Math.max(1, height / tileMeters)], // +z
    [Math.max(1, width / tileMeters), Math.max(1, height / tileMeters)], // -z
  ];
  for (let face = 0; face < 6; face++) {
    const [sx, sy] = scales[face];
    const rx = Math.max(1, Math.round(sx));
    const ry = Math.max(1, Math.round(sy));
    for (let v = 0; v < 4; v++) {
      const idx = face * 4 + v;
      uv.setXY(idx, uv.getX(idx) * rx, uv.getY(idx) * ry);
    }
  }
  uv.needsUpdate = true;
}

export function generateCity(
  seed: number,
  atlas: CityTextureAtlas,
  initialMood: LightingMood
): GeneratedCity {
  const rng = createSeededRandom(seed);
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  // Layout dimensions: 7x7 blocks separated by wide avenues and side streets
  const gridN = 7;
  const blockSize = 36 + Math.floor(rng() * 5) * 2; // 36..44m
  const mainRoadW = 16;
  const sideRoadW = 12;

  const blockStarts: number[] = [];
  const blockCenters: number[] = [];
  const roadCenters: number[] = [];
  const roadWidths: number[] = [];

  // Build axis coordinates centered at 0
  let cursor = 0;
  for (let i = 0; i < gridN; i++) {
    const rw = i === 0 || i === gridN || i === Math.floor(gridN / 2) || i === Math.floor(gridN / 2) + 1
      ? mainRoadW
      : sideRoadW;
    roadWidths.push(rw);
    roadCenters.push(cursor + rw * 0.5);
    cursor += rw;
    blockStarts.push(cursor);
    blockCenters.push(cursor + blockSize * 0.5);
    cursor += blockSize;
  }
  roadWidths.push(mainRoadW);
  roadCenters.push(cursor + mainRoadW * 0.5);
  cursor += mainRoadW;

  const totalSize = cursor;
  const halfTotal = totalSize * 0.5;
  const offset = -halfTotal;

  // Shift coords so city is centered on (0,0)
  for (let i = 0; i < blockStarts.length; i++) {
    blockStarts[i] += offset;
    blockCenters[i] += offset;
  }
  for (let i = 0; i < roadCenters.length; i++) {
    roadCenters[i] += offset;
  }

  // Pick central avenue index so spawn is always right on a dramatic wide road
  const midRoadIdx = Math.floor(gridN / 2);
  const spawnX = roadCenters[midRoadIdx];
  const spawnZ = roadCenters[midRoadIdx + 2] ?? 48;

  const colliders: CityCollider[] = [];
  const miniMapBlocks: MiniMapBlock[] = [];
  const miniMapRoads: MiniMapRoad[] = [];
  const trafficLanes: TrafficLane[] = [];

  // Build traffic lanes along major and secondary roads
  for (let r = 1; r < roadCenters.length - 1; r++) {
    const rw = roadWidths[r];
    const laneOffset = rw * 0.24;
    const minCoord = -halfTotal + 10;
    const maxCoord = halfTotal - 10;
    // Along Z (north/south)
    trafficLanes.push({
      axis: 'z',
      coord: roadCenters[r] + laneOffset,
      dir: -1,
      min: minCoord,
      max: maxCoord,
    });
    trafficLanes.push({
      axis: 'z',
      coord: roadCenters[r] - laneOffset,
      dir: 1,
      min: minCoord,
      max: maxCoord,
    });
    // Along X (east/west)
    trafficLanes.push({
      axis: 'x',
      coord: roadCenters[r] - laneOffset,
      dir: -1,
      min: minCoord,
      max: maxCoord,
    });
    trafficLanes.push({
      axis: 'x',
      coord: roadCenters[r] + laneOffset,
      dir: 1,
      min: minCoord,
      max: maxCoord,
    });
  }

  // Shared materials
  const groundMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x151920,
      roughness: 0.96,
      metalness: 0.02,
    })
  );

  // Outer world ground plane extending seamlessly to horizon fog
  const horizonGroundGeo = trackGeo(new THREE.PlaneGeometry(2400, 2400));
  const horizonGround = new THREE.Mesh(horizonGroundGeo, groundMat);
  horizonGround.rotation.x = -Math.PI / 2;
  horizonGround.position.y = -0.14;
  horizonGround.receiveShadow = true;
  group.add(horizonGround);

  // Road base asphalt material (roughness dynamically tuned by lighting mood for wet rain night!)
  const roadAsphaltTex = atlas.asphaltMap.clone();
  roadAsphaltTex.repeat.set(Math.round(totalSize / 16), Math.round(totalSize / 16));
  roadAsphaltTex.needsUpdate = true;
  disposables.push(roadAsphaltTex);

  const roadRoughTex = atlas.asphaltRoughness.clone();
  roadRoughTex.repeat.set(Math.round(totalSize / 16), Math.round(totalSize / 16));
  roadRoughTex.needsUpdate = true;
  disposables.push(roadRoughTex);

  const roadMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: roadAsphaltTex,
      roughnessMap: roadRoughTex,
      roughness: initialMood.roadRoughness,
      metalness: 0.04,
      color: 0x626a78,
    })
  );

  const roadBaseGeo = trackGeo(new THREE.PlaneGeometry(totalSize + 18, totalSize + 18));
  const roadBase = new THREE.Mesh(roadBaseGeo, roadMat);
  roadBase.rotation.x = -Math.PI / 2;
  roadBase.position.y = 0;
  roadBase.receiveShadow = true;
  group.add(roadBase);

  // Seamless approach roads extending outward from the grid into horizon fog
  const extRoadLen = 280;
  const extRoadMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1d222b,
      roughness: Math.min(1, initialMood.roadRoughness + 0.14),
      metalness: 0.03,
    })
  );
  for (let i = 0; i < roadCenters.length; i++) {
    const rc = roadCenters[i];
    const rw = roadWidths[i];
    const nsGeo = trackGeo(new THREE.PlaneGeometry(rw, extRoadLen));
    const nRoad = new THREE.Mesh(nsGeo, extRoadMat);
    nRoad.rotation.x = -Math.PI / 2;
    nRoad.position.set(rc, -0.02, -halfTotal - extRoadLen * 0.5 + 1);
    group.add(nRoad);
    const sRoad = new THREE.Mesh(nsGeo, extRoadMat);
    sRoad.rotation.x = -Math.PI / 2;
    sRoad.position.set(rc, -0.02, halfTotal + extRoadLen * 0.5 - 1);
    group.add(sRoad);

    const ewGeo = trackGeo(new THREE.PlaneGeometry(extRoadLen, rw));
    const wRoad = new THREE.Mesh(ewGeo, extRoadMat);
    wRoad.rotation.x = -Math.PI / 2;
    wRoad.position.set(-halfTotal - extRoadLen * 0.5 + 1, -0.02, rc);
    group.add(wRoad);
    const eRoad = new THREE.Mesh(ewGeo, extRoadMat);
    eRoad.rotation.x = -Math.PI / 2;
    eRoad.position.set(halfTotal + extRoadLen * 0.5 - 1, -0.02, rc);
    group.add(eRoad);
  }

  // Shared sidewalk, curb, roof, trim, and emissive materials
  const sidewalkMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: atlas.sidewalkMap,
      roughnessMap: atlas.sidewalkRoughness,
      roughness: 0.92,
      metalness: 0.02,
      color: 0x7b828e,
    })
  );
  const curbMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x4f5662,
      roughness: 0.92,
      metalness: 0.03,
    })
  );
  const roofMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e222a,
      roughness: 0.94,
      metalness: 0.06,
    })
  );
  const metalTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x282d38,
      roughness: 0.56,
      metalness: 0.45,
    })
  );
  const grassMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: atlas.grassMap,
      roughness: 0.98,
      metalness: 0.0,
      color: 0x708274,
    })
  );
  const storefrontMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1b1e26,
      emissive: 0xc28140,
      emissiveMap: atlas.facades[1].emissiveMap,
      emissiveIntensity: initialMood.windowGlow * 0.45,
      roughness: 0.55,
      metalness: 0.18,
    })
  );
  const crownGlowMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffd2a0,
      transparent: true,
      opacity: Math.min(0.65, 0.14 + initialMood.windowGlow * 0.38),
    })
  );
  const beaconMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xff3b30,
    })
  );

  // Shared 5 facade materials
  const facadeMaterials = atlas.facades.map((f) =>
    trackMat(
      new THREE.MeshStandardMaterial({
        map: f.map,
        emissive: new THREE.Color(f.emissiveColor),
        emissiveMap: f.emissiveMap,
        emissiveIntensity: initialMood.windowGlow,
        roughnessMap: f.roughnessMap,
        roughness: f.baseRoughness,
        metalness: f.metalness,
      })
    )
  );

  const billboardMats = atlas.billboardMaps.map((tex) =>
    trackMat(
      new THREE.MeshStandardMaterial({
        map: tex,
        emissiveMap: tex,
        emissive: 0xffffff,
        emissiveIntensity: 0.35 + initialMood.windowGlow * 0.45,
        roughness: 0.28,
        metalness: 0.15,
      })
    )
  );

  // Record road rects for minimap
  for (let i = 0; i < roadCenters.length; i++) {
    miniMapRoads.push({
      x: roadCenters[i],
      z: 0,
      w: roadWidths[i],
      d: totalSize,
    });
    miniMapRoads.push({
      x: 0,
      z: roadCenters[i],
      w: totalSize,
      d: roadWidths[i],
    });
  }

  // Lane markings and crosswalks via InstancedMesh / merged groups
  const laneMarkMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xd8dce4,
      transparent: true,
      opacity: 0.72,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  const crosswalkMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: atlas.crosswalkMap,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );

  const dashMatrices: THREE.Matrix4[] = [];
  const cwMatrices: THREE.Matrix4[] = [];
  const _mat = new THREE.Matrix4();
  const _quat = new THREE.Quaternion();
  const _pos = new THREE.Vector3();
  const _scale = new THREE.Vector3();
  const _euler = new THREE.Euler();

  // Dashes along segments between intersections
  for (let r = 0; r < roadCenters.length; r++) {
    const rc = roadCenters[r];
    for (let b = 0; b < gridN; b++) {
      const segStart = blockStarts[b] + 2.5;
      const segEnd = blockStarts[b] + blockSize - 2.5;
      for (let t = segStart; t < segEnd; t += 6.5) {
        // Vertical road dash (along Z)
        _euler.set(-Math.PI / 2, 0, 0);
        _quat.setFromEuler(_euler);
        _pos.set(rc, 0.02, t);
        _scale.set(0.28, 3.0, 1);
        _mat.compose(_pos, _quat, _scale);
        dashMatrices.push(_mat.clone());

        // Horizontal road dash (along X)
        _euler.set(-Math.PI / 2, 0, Math.PI / 2);
        _quat.setFromEuler(_euler);
        _pos.set(t, 0.02, rc);
        _scale.set(0.28, 3.0, 1);
        _mat.compose(_pos, _quat, _scale);
        dashMatrices.push(_mat.clone());
      }
    }
  }

  // Dashes continuing gracefully along the extended approach roads
  for (let r = 0; r < roadCenters.length; r++) {
    const rc = roadCenters[r];
    for (let t = 8; t < 115; t += 7.5) {
      _euler.set(-Math.PI / 2, 0, 0);
      _quat.setFromEuler(_euler);
      _scale.set(0.26, 2.8, 1);
      _pos.set(rc, 0.0, -halfTotal - t);
      _mat.compose(_pos, _quat, _scale);
      dashMatrices.push(_mat.clone());
      _pos.set(rc, 0.0, halfTotal + t);
      _mat.compose(_pos, _quat, _scale);
      dashMatrices.push(_mat.clone());

      _euler.set(-Math.PI / 2, 0, Math.PI / 2);
      _quat.setFromEuler(_euler);
      _pos.set(-halfTotal - t, 0.0, rc);
      _mat.compose(_pos, _quat, _scale);
      dashMatrices.push(_mat.clone());
      _pos.set(halfTotal + t, 0.0, rc);
      _mat.compose(_pos, _quat, _scale);
      dashMatrices.push(_mat.clone());
    }
  }

  // Crosswalks strictly on inner intersection approaches (never dangling off outer perimeter)
  for (let rx = 0; rx < roadCenters.length; rx++) {
    for (let rz = 0; rz < roadCenters.length; rz++) {
      const x = roadCenters[rx];
      const z = roadCenters[rz];
      const rwx = roadWidths[rx];
      const rwz = roadWidths[rz];
      if (rz > 0 && rz < roadCenters.length - 1) {
        _euler.set(-Math.PI / 2, 0, 0);
        _quat.setFromEuler(_euler);
        _pos.set(x, 0.025, z - rwz * 0.5 - 2.0);
        _scale.set(rwx - 2.0, 3.2, 1);
        _mat.compose(_pos, _quat, _scale);
        cwMatrices.push(_mat.clone());

        _pos.set(x, 0.025, z + rwz * 0.5 + 2.0);
        _mat.compose(_pos, _quat, _scale);
        cwMatrices.push(_mat.clone());
      }
      if (rx > 0 && rx < roadCenters.length - 1) {
        _euler.set(-Math.PI / 2, 0, Math.PI / 2);
        _quat.setFromEuler(_euler);
        _pos.set(x - rwx * 0.5 - 2.0, 0.025, z);
        _scale.set(rwz - 2.0, 3.2, 1);
        _mat.compose(_pos, _quat, _scale);
        cwMatrices.push(_mat.clone());

        _pos.set(x + rwx * 0.5 + 2.0, 0.025, z);
        _mat.compose(_pos, _quat, _scale);
        cwMatrices.push(_mat.clone());
      }
    }
  }

  const unitPlaneGeo = trackGeo(new THREE.PlaneGeometry(1, 1));
  if (dashMatrices.length > 0) {
    const dashes = new THREE.InstancedMesh(unitPlaneGeo, laneMarkMat, dashMatrices.length);
    for (let i = 0; i < dashMatrices.length; i++) dashes.setMatrixAt(i, dashMatrices[i]);
    dashes.instanceMatrix.needsUpdate = true;
    dashes.computeBoundingSphere();
    group.add(dashes);
  }
  if (cwMatrices.length > 0) {
    const cws = new THREE.InstancedMesh(unitPlaneGeo, crosswalkMat, cwMatrices.length);
    for (let i = 0; i < cwMatrices.length; i++) cws.setMatrixAt(i, cwMatrices[i]);
    cws.instanceMatrix.needsUpdate = true;
    cws.computeBoundingSphere();
    group.add(cws);
  }

  // Collect instanced items
  const treeTrunks: THREE.Matrix4[] = [];
  const treeCrownsA: THREE.Matrix4[] = [];
  const treeCrownsB: THREE.Matrix4[] = [];
  const treeColors: THREE.Color[] = [];
  const lampTransforms: THREE.Matrix4[] = [];
  const lampBulbPos: THREE.Vector3[] = [];
  const lampPoolPos: THREE.Vector3[] = [];
  const beaconMeshes: THREE.Mesh[] = [];
  const fountainWaterRings: THREE.Mesh[] = [];
  const trafficLightGroups: Array<{
    red: THREE.MeshBasicMaterial;
    yellow: THREE.MeshBasicMaterial;
    green: THREE.MeshBasicMaterial;
    phase: number;
  }> = [];

  // Shared sidewalk slab geometry
  const sidewalkGeo = trackGeo(new THREE.BoxGeometry(blockSize, 0.24, blockSize));
  const beaconGeo = trackGeo(new THREE.SphereGeometry(0.45, 8, 8));
  const antennaGeo = trackGeo(new THREE.CylinderGeometry(0.12, 0.22, 10, 6));
  const benchGeo = trackGeo(new THREE.BoxGeometry(2.4, 0.55, 0.7));
  const benchMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.85, metalness: 0.1 })
  );

  // Pick 2 park blocks near center-ish offsets so driving encounters greenery & fountains
  const parkIndices = new Set<string>();
  parkIndices.add(`${2},${2}`);
  const altParkCol = rng() < 0.5 ? 4 : 1;
  const altParkRow = rng() < 0.5 ? 4 : 3;
  parkIndices.add(`${altParkCol},${altParkRow}`);

  const centerIdx = (gridN - 1) / 2;

  for (let gx = 0; gx < gridN; gx++) {
    for (let gz = 0; gz < gridN; gz++) {
      const cx = blockCenters[gx];
      const cz = blockCenters[gz];
      const distFromCenter = Math.hypot(gx - centerIdx, gz - centerIdx);

      // Raised sidewalk base
      const sw = new THREE.Mesh(sidewalkGeo, sidewalkMat);
      sw.position.set(cx, 0.12, cz);
      sw.receiveShadow = true;
      group.add(sw);

      // Streetlights around every block perimeter
      const lpInset = blockSize * 0.5 - 1.1;
      const sideCount = 2;
      for (let k = 0; k < sideCount; k++) {
        const offsetAlong = -blockSize * 0.28 + k * blockSize * 0.56;
        const edges: Array<[number, number, number]> = [
          [cx + offsetAlong, cz - lpInset, Math.PI], // faces -z
          [cx + offsetAlong, cz + lpInset, 0], // faces +z
          [cx - lpInset, cz + offsetAlong, -Math.PI / 2], // faces -x (over street)
          [cx + lpInset, cz + offsetAlong, Math.PI / 2], // faces +x (over street)
        ];
        for (const [lx, lz, rotY] of edges) {
          if (rng() > 0.72) continue;
          _euler.set(0, rotY, 0);
          _quat.setFromEuler(_euler);
          _pos.set(lx, 0.24, lz);
          _scale.set(1, 1, 1);
          _mat.compose(_pos, _quat, _scale);
          lampTransforms.push(_mat.clone());

          // Luminaire bulb offset inward toward the street (2.0m arm along local -Z rotated by rotY)
          const bx = lx + Math.sin(rotY) * 2.0;
          const bz = lz + Math.cos(rotY) * 2.0;
          lampBulbPos.push(new THREE.Vector3(bx, 6.95, bz));
          lampPoolPos.push(new THREE.Vector3(bx, 0.04, bz));
        }
      }

      // Park Block
      if (parkIndices.has(`${gx},${gz}`)) {
        miniMapBlocks.push({ x: cx, z: cz, w: blockSize, d: blockSize, kind: 'park' });

        const lawnGeo = trackGeo(new THREE.PlaneGeometry(blockSize - 5, blockSize - 5));
        const lawn = new THREE.Mesh(lawnGeo, grassMat);
        lawn.rotation.x = -Math.PI / 2;
        lawn.position.set(cx, 0.255, cz);
        lawn.receiveShadow = true;
        group.add(lawn);

        // Cross walkways
        const pathGeo = trackGeo(new THREE.PlaneGeometry(blockSize - 5, 4.2));
        const p1 = new THREE.Mesh(pathGeo, sidewalkMat);
        p1.rotation.x = -Math.PI / 2;
        p1.position.set(cx, 0.265, cz);
        group.add(p1);
        const p2 = new THREE.Mesh(pathGeo, sidewalkMat);
        p2.rotation.x = -Math.PI / 2;
        p2.rotation.z = Math.PI / 2;
        p2.position.set(cx, 0.265, cz);
        group.add(p2);

        // Central illuminated fountain
        const basinOuterGeo = trackGeo(new THREE.CylinderGeometry(5.2, 5.6, 0.85, 24));
        const basin = new THREE.Mesh(basinOuterGeo, curbMat);
        basin.position.set(cx, 0.68, cz);
        basin.castShadow = true;
        basin.receiveShadow = true;
        group.add(basin);

        const waterMat = trackMat(
          new THREE.MeshPhysicalMaterial({
            color: 0x2b7a9e,
            emissive: 0x165370,
            emissiveIntensity: 0.4 + initialMood.windowGlow * 0.45,
            roughness: 0.08,
            metalness: 0.1,
            clearcoat: 1.0,
          })
        );
        const waterGeo = trackGeo(new THREE.CylinderGeometry(4.65, 4.65, 0.15, 24));
        const water = new THREE.Mesh(waterGeo, waterMat);
        water.position.set(cx, 1.06, cz);
        group.add(water);

        const spoutGeo = trackGeo(new THREE.CylinderGeometry(0.45, 0.85, 2.2, 16));
        const spout = new THREE.Mesh(spoutGeo, curbMat);
        spout.position.set(cx, 1.9, cz);
        group.add(spout);

        const ringGeo = trackGeo(new THREE.TorusGeometry(2.1, 0.09, 8, 24));
        const ringMat = trackMat(
          new THREE.MeshBasicMaterial({
            color: 0x8be2ff,
            transparent: true,
            opacity: 0.55,
          })
        );
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(cx, 1.15, cz);
        group.add(ring);
        fountainWaterRings.push(ring);

        colliders.push({
          minX: cx - 5.6,
          maxX: cx + 5.6,
          minZ: cz - 5.6,
          maxZ: cz + 5.6,
          kind: 'fountain',
        });

        // Benches around plaza
        for (const [bx, bz, rot] of [
          [cx + 7.5, cz + 3.2, 0],
          [cx - 7.5, cz - 3.2, 0],
          [cx + 3.2, cz - 7.5, Math.PI / 2],
          [cx - 3.2, cz + 7.5, Math.PI / 2],
        ]) {
          const bench = new THREE.Mesh(benchGeo, benchMat);
          bench.position.set(bx, 0.52, bz);
          bench.rotation.y = rot;
          bench.castShadow = true;
          group.add(bench);
        }

        // Lush park trees
        for (let t = 0; t < 14; t++) {
          const angle = (t / 14) * Math.PI * 2 + rng() * 0.35;
          const radius = randRange(rng, 8.5, blockSize * 0.41);
          const tx = cx + Math.cos(angle) * radius;
          const tz = cz + Math.sin(angle) * radius;
          if (Math.abs(tx - cx) < 2.6 || Math.abs(tz - cz) < 2.6) continue;
          const s = randRange(rng, 0.85, 1.45);
          _euler.set(0, rng() * Math.PI * 2, 0);
          _quat.setFromEuler(_euler);
          _pos.set(tx, 0.25, tz);
          _scale.set(s, s * randRange(rng, 0.9, 1.2), s);
          _mat.compose(_pos, _quat, _scale);
          treeTrunks.push(_mat.clone());

          _pos.set(tx, 0.25 + 3.1 * s, tz);
          _scale.set(s, s * randRange(rng, 0.9, 1.15), s);
          _mat.compose(_pos, _quat, _scale);
          treeCrownsA.push(_mat.clone());

          _pos.set(tx + randRange(rng, -0.4, 0.4), 0.25 + 4.4 * s, tz + randRange(rng, -0.4, 0.4));
          _scale.set(s * 0.72, s * 0.72, s * 0.72);
          _mat.compose(_pos, _quat, _scale);
          treeCrownsB.push(_mat.clone());

          const tint = new THREE.Color().setHSL(
            randRange(rng, 0.26, 0.38),
            randRange(rng, 0.34, 0.52),
            randRange(rng, 0.24, 0.36)
          );
          treeColors.push(tint);
        }

        continue;
      }

      // Downtown Skyscraper Block vs Mid-rise Block
      const isDowntown = distFromCenter < 2.05;
      miniMapBlocks.push({
        x: cx,
        z: cz,
        w: blockSize,
        d: blockSize,
        kind: isDowntown ? 'downtown' : 'midrise',
      });

      const pad = 4.2;
      const inner = blockSize - pad * 2;
      const subdivide = isDowntown ? (rng() < 0.42 ? 1 : 2) : rng() < 0.3 ? 2 : 4;

      const slots: Array<{ x: number; z: number; w: number; d: number }> = [];
      if (subdivide === 1) {
        slots.push({ x: cx, z: cz, w: inner - 2, d: inner - 2 });
      } else if (subdivide === 2) {
        const splitX = rng() < 0.5;
        const gap = 3.2;
        if (splitX) {
          const w1 = (inner - gap) * randRange(rng, 0.42, 0.58);
          const w2 = inner - gap - w1;
          slots.push({ x: cx - inner * 0.5 + w1 * 0.5, z: cz, w: w1, d: inner - 1 });
          slots.push({ x: cx + inner * 0.5 - w2 * 0.5, z: cz, w: w2, d: inner - 1 });
        } else {
          const d1 = (inner - gap) * randRange(rng, 0.42, 0.58);
          const d2 = inner - gap - d1;
          slots.push({ x: cx, z: cz - inner * 0.5 + d1 * 0.5, w: inner - 1, d: d1 });
          slots.push({ x: cx, z: cz + inner * 0.5 - d2 * 0.5, w: inner - 1, d: d2 });
        }
      } else {
        const gap = 2.8;
        const cellW = (inner - gap) * 0.5;
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            slots.push({
              x: cx + sx * (cellW * 0.5 + gap * 0.5),
              z: cz + sz * (cellW * 0.5 + gap * 0.5),
              w: cellW,
              d: cellW,
            });
          }
        }
      }

      for (const slot of slots) {
        const facadeIdx = isDowntown
          ? pick(rng, [0, 2, 4])
          : pick(rng, [1, 3, 4, 2]);
        const facadeMat = facadeMaterials[facadeIdx];

        const baseH = isDowntown
          ? randRange(rng, 42, 108) - distFromCenter * 10
          : randRange(rng, 14, 34);
        const bw = slot.w * randRange(rng, 0.86, 0.98);
        const bd = slot.d * randRange(rng, 0.86, 0.98);
        const h = Math.max(12, baseH);

        // Ground-floor podium / storefront glow band
        const podiumH = isDowntown ? randRange(rng, 5.5, 9) : 4.2;
        const podiumGeo = trackGeo(new THREE.BoxGeometry(bw + 0.6, podiumH, bd + 0.6));
        const podium = new THREE.Mesh(podiumGeo, metalTrimMat);
        podium.position.set(slot.x, 0.24 + podiumH * 0.5, slot.z);
        podium.castShadow = true;
        podium.receiveShadow = true;
        group.add(podium);

        // Warm lit storefront band on ground level
        if (rng() < 0.72) {
          const sfGeo = trackGeo(new THREE.BoxGeometry(bw + 0.75, 1.9, bd + 0.75));
          const sf = new THREE.Mesh(sfGeo, storefrontMat);
          sf.position.set(slot.x, 1.65, slot.z);
          group.add(sf);
        }

        // Main tower shaft
        const shaftH = h - podiumH;
        const shaftGeo = trackGeo(new THREE.BoxGeometry(bw, shaftH, bd));
        scaleBoxUVs(shaftGeo, bw, shaftH, bd, isDowntown ? 18 : 14);
        const shaft = new THREE.Mesh(shaftGeo, facadeMat);
        shaft.position.set(slot.x, 0.24 + podiumH + shaftH * 0.5, slot.z);
        shaft.castShadow = true;
        shaft.receiveShadow = true;
        group.add(shaft);

        // Cornice roof lip
        const roofGeo = trackGeo(new THREE.BoxGeometry(bw + 0.7, 0.9, bd + 0.7));
        const roof = new THREE.Mesh(roofGeo, roofMat);
        roof.position.set(slot.x, 0.24 + h + 0.45, slot.z);
        group.add(roof);

        let topY = 0.24 + h + 0.9;

        // Stepped upper crown for taller skyscrapers
        if (isDowntown && h > 48) {
          const tierW = bw * randRange(rng, 0.62, 0.78);
          const tierD = bd * randRange(rng, 0.62, 0.78);
          const tierH = randRange(rng, 9, 20);
          const tierGeo = trackGeo(new THREE.BoxGeometry(tierW, tierH, tierD));
          scaleBoxUVs(tierGeo, tierW, tierH, tierD, 16);
          const tier = new THREE.Mesh(tierGeo, facadeMat);
          tier.position.set(slot.x, topY + tierH * 0.5, slot.z);
          tier.castShadow = true;
          group.add(tier);

          // Glowing crown accent band
          const bandGeo = trackGeo(new THREE.BoxGeometry(tierW + 0.5, 0.65, tierD + 0.5));
          const band = new THREE.Mesh(bandGeo, crownGlowMat);
          band.position.set(slot.x, topY + tierH - 0.5, slot.z);
          group.add(band);

          topY += tierH;

          // Spire & blinking aviation beacon on flagship towers
          if (h > 64 || rng() < 0.45) {
            const antenna = new THREE.Mesh(antennaGeo, metalTrimMat);
            antenna.position.set(slot.x, topY + 5, slot.z);
            group.add(antenna);

            const beacon = new THREE.Mesh(beaconGeo, beaconMat);
            beacon.position.set(slot.x, topY + 10.2, slot.z);
            group.add(beacon);
            beaconMeshes.push(beacon);
          }
        } else if (rng() < 0.65) {
          // Rooftop mechanical penthouse / skylight box
          const mhW = bw * randRange(rng, 0.26, 0.44);
          const mhD = bd * randRange(rng, 0.26, 0.44);
          const mhH = randRange(rng, 1.8, 3.4);
          const mhGeo = trackGeo(new THREE.BoxGeometry(mhW, mhH, mhD));
          const mh = new THREE.Mesh(mhGeo, metalTrimMat);
          mh.position.set(
            slot.x + randRange(rng, -bw * 0.14, bw * 0.14),
            topY + mhH * 0.5,
            slot.z + randRange(rng, -bd * 0.14, bd * 0.14)
          );
          group.add(mh);
        }

        // Occasional sleek architectural billboard facing main street
        if (rng() < 0.28 && bw > 10) {
          const bMat = pick(rng, billboardMats);
          const bGeo = trackGeo(new THREE.BoxGeometry(Math.min(bw * 0.72, 11), 4.6, 0.35));
          const bb = new THREE.Mesh(bGeo, bMat);
          const side = randInt(rng, 0, 3);
          const bY = Math.min(11, podiumH + 4.8);
          if (side === 0) {
            bb.position.set(slot.x, bY, slot.z + bd * 0.5 + 0.35);
          } else if (side === 1) {
            bb.position.set(slot.x, bY, slot.z - bd * 0.5 - 0.35);
            bb.rotation.y = Math.PI;
          } else if (side === 2) {
            bb.position.set(slot.x + bw * 0.5 + 0.35, bY, slot.z);
            bb.rotation.y = Math.PI / 2;
          } else {
            bb.position.set(slot.x - bw * 0.5 - 0.35, bY, slot.z);
            bb.rotation.y = -Math.PI / 2;
          }
          group.add(bb);
        }

        // Register building collider (expanded slightly for car clearance)
        colliders.push({
          minX: slot.x - bw * 0.5 - 0.4,
          maxX: slot.x + bw * 0.5 + 0.4,
          minZ: slot.z - bd * 0.5 - 0.4,
          maxZ: slot.z + bd * 0.5 + 0.4,
          kind: 'building',
        });
      }

      // Add a couple of subtle street trees on sidewalk corners
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          if (rng() > 0.45) continue;
          const tx = cx + sx * (blockSize * 0.5 - 2.3);
          const tz = cz + sz * (blockSize * 0.5 - 2.3);
          const s = randRange(rng, 0.65, 0.92);
          _euler.set(0, rng() * Math.PI * 2, 0);
          _quat.setFromEuler(_euler);
          _pos.set(tx, 0.24, tz);
          _scale.set(s, s, s);
          _mat.compose(_pos, _quat, _scale);
          treeTrunks.push(_mat.clone());

          _pos.set(tx, 0.24 + 3.0 * s, tz);
          _mat.compose(_pos, _quat, _scale);
          treeCrownsA.push(_mat.clone());

          _pos.set(tx, 0.24 + 4.1 * s, tz);
          _scale.set(s * 0.68, s * 0.68, s * 0.68);
          _mat.compose(_pos, _quat, _scale);
          treeCrownsB.push(_mat.clone());

          treeColors.push(
            new THREE.Color().setHSL(randRange(rng, 0.25, 0.36), 0.38, randRange(rng, 0.24, 0.34))
          );
        }
      }
    }
  }

  // Composite instanced trees (trunk + 2 layered canopy tiers)
  if (treeTrunks.length > 0) {
    const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.3, 3.2, 7));
    trunkGeo.translate(0, 1.6, 0);
    const trunkMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x4b382c, roughness: 0.95, metalness: 0.0 })
    );
    const crownAGeo = trackGeo(new THREE.DodecahedronGeometry(2.05, 1));
    const crownBGeo = trackGeo(new THREE.DodecahedronGeometry(1.55, 1));
    const crownMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, metalness: 0.0 })
    );

    const instTrunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeTrunks.length);
    const instA = new THREE.InstancedMesh(crownAGeo, crownMat, treeCrownsA.length);
    const instB = new THREE.InstancedMesh(crownBGeo, crownMat, treeCrownsB.length);
    instTrunks.castShadow = true;
    instA.castShadow = true;
    instB.castShadow = true;
    instA.receiveShadow = true;

    for (let i = 0; i < treeTrunks.length; i++) {
      instTrunks.setMatrixAt(i, treeTrunks[i]);
      instA.setMatrixAt(i, treeCrownsA[i]);
      instB.setMatrixAt(i, treeCrownsB[i]);
      instA.setColorAt(i, treeColors[i]);
      instB.setColorAt(i, treeColors[i].clone().offsetHSL(0, 0, 0.05));
    }
    instTrunks.instanceMatrix.needsUpdate = true;
    instA.instanceMatrix.needsUpdate = true;
    instB.instanceMatrix.needsUpdate = true;
    if (instA.instanceColor) instA.instanceColor.needsUpdate = true;
    if (instB.instanceColor) instB.instanceColor.needsUpdate = true;
    instTrunks.computeBoundingSphere();
    instA.computeBoundingSphere();
    instB.computeBoundingSphere();
    group.add(instTrunks, instA, instB);
  }

  // Streetlamp poles (composite vertical pole + curved arm) via InstancedMesh
  const poleGeo = trackGeo(new THREE.CylinderGeometry(0.09, 0.14, 6.8, 7));
  poleGeo.translate(0, 3.4, 0);
  const armGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.14, 2.15));
  armGeo.translate(0, 6.8, 1.02);
  const poleMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x20242c, roughness: 0.42, metalness: 0.85 })
  );

  const bulbGeo = trackGeo(new THREE.BoxGeometry(0.62, 0.18, 0.34));
  const bulbMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffd599,
    })
  );

  const lampConeGeo = trackGeo(new THREE.ConeGeometry(3.15, 6.82, 24, 1, true));
  lampConeGeo.translate(0, -3.41, 0);
  const lampConeMat = trackMat(
    createVolumetricConeMaterial({
      color: 0xffc078,
      opacity: initialMood.lampConeOpacity * 2.2,
      edgePower: 2.5,
      falloff: 1.9,
    })
  );

  const lampPoolGeo = trackGeo(new THREE.PlaneGeometry(9.2, 9.2));
  const lampPoolMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: atlas.lampPoolMap,
      color: 0xffb35c,
      transparent: true,
      opacity: Math.min(0.28, initialMood.streetLampIntensity * 0.24),
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );

  if (lampTransforms.length > 0) {
    const instPoles = new THREE.InstancedMesh(poleGeo, poleMat, lampTransforms.length);
    const instArms = new THREE.InstancedMesh(armGeo, poleMat, lampTransforms.length);
    const instBulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, lampBulbPos.length);
    const instCones = new THREE.InstancedMesh(lampConeGeo, lampConeMat, lampBulbPos.length);
    const instPools = new THREE.InstancedMesh(lampPoolGeo, lampPoolMat, lampPoolPos.length);

    for (let i = 0; i < lampTransforms.length; i++) {
      instPoles.setMatrixAt(i, lampTransforms[i]);
      instArms.setMatrixAt(i, lampTransforms[i]);

      _euler.set(0, 0, 0);
      _quat.setFromEuler(_euler);
      _scale.set(1, 1, 1);
      _mat.compose(lampBulbPos[i], _quat, _scale);
      instBulbs.setMatrixAt(i, _mat);

      // Anchor cone apex directly at underside of luminaire bulb (y = 6.86) so nothing floats
      _pos.set(lampBulbPos[i].x, lampBulbPos[i].y - 0.09, lampBulbPos[i].z);
      _mat.compose(_pos, _quat, _scale);
      instCones.setMatrixAt(i, _mat);

      _euler.set(-Math.PI / 2, 0, 0);
      _quat.setFromEuler(_euler);
      _mat.compose(lampPoolPos[i], _quat, _scale);
      instPools.setMatrixAt(i, _mat);
    }

    instPoles.instanceMatrix.needsUpdate = true;
    instArms.instanceMatrix.needsUpdate = true;
    instBulbs.instanceMatrix.needsUpdate = true;
    instCones.instanceMatrix.needsUpdate = true;
    instPools.instanceMatrix.needsUpdate = true;
    instPoles.computeBoundingSphere();
    instArms.computeBoundingSphere();
    instBulbs.computeBoundingSphere();
    instCones.computeBoundingSphere();
    instPools.computeBoundingSphere();

    group.add(instPoles, instArms, instBulbs, instCones, instPools);
  }

  // Traffic lights at inner intersections
  const tlPoleGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.14, 5.6, 8));
  tlPoleGeo.translate(0, 2.8, 0);
  const tlBoxGeo = trackGeo(new THREE.BoxGeometry(0.55, 1.5, 0.42));
  const tlDotGeo = trackGeo(new THREE.CircleGeometry(0.16, 10));

  for (let rx = 2; rx <= roadCenters.length - 3; rx += 2) {
    for (let rz = 2; rz <= roadCenters.length - 3; rz += 2) {
      const ix = roadCenters[rx];
      const iz = roadCenters[rz];
      const rwx = roadWidths[rx] * 0.5 + 1.0;
      const rwz = roadWidths[rz] * 0.5 + 1.0;

      const redMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xff3b30 }));
      const yelMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x3a2c10 }));
      const grnMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x103a24 }));

      const tlGroup = new THREE.Group();
      tlGroup.position.set(ix + rwx, 0.24, iz + rwz);

      const pole = new THREE.Mesh(tlPoleGeo, poleMat);
      const housing = new THREE.Mesh(tlBoxGeo, poleMat);
      housing.position.set(0, 5.4, 0);

      const rDot = new THREE.Mesh(tlDotGeo, redMat);
      rDot.position.set(0, 5.82, 0.22);
      const yDot = new THREE.Mesh(tlDotGeo, yelMat);
      yDot.position.set(0, 5.4, 0.22);
      const gDot = new THREE.Mesh(tlDotGeo, grnMat);
      gDot.position.set(0, 4.98, 0.22);

      // Also show on back side for drivers coming opposite direction
      const rDotB = rDot.clone();
      rDotB.position.z = -0.22;
      rDotB.rotation.y = Math.PI;
      const yDotB = yDot.clone();
      yDotB.position.z = -0.22;
      yDotB.rotation.y = Math.PI;
      const gDotB = gDot.clone();
      gDotB.position.z = -0.22;
      gDotB.rotation.y = Math.PI;

      tlGroup.add(pole, housing, rDot, yDot, gDot, rDotB, yDotB, gDotB);
      group.add(tlGroup);

      trafficLightGroups.push({
        red: redMat,
        yellow: yelMat,
        green: grnMat,
        phase: ((rx + rz) * 2.7) % 10,
      });
    }
  }

  // Seamless Tier 1 Outer Transition Belt: real textured mid-rise blocks & sidewalks right outside the edge street
  const outerBlockDepth = 42;
  const buildOuterBlock = (cx: number, cz: number, bw: number, bd: number) => {
    const swGeo = trackGeo(new THREE.BoxGeometry(bw, 0.22, bd));
    const swMesh = new THREE.Mesh(swGeo, sidewalkMat);
    swMesh.position.set(cx, 0.1, cz);
    group.add(swMesh);

    const sub = rng() < 0.45 ? 1 : 2;
    for (let s = 0; s < sub; s++) {
      const fMat = pick(rng, facadeMaterials);
      const sx = sub === 1 ? cx : cx + (s === 0 ? -bw * 0.22 : bw * 0.22);
      const swW = sub === 1 ? bw * randRange(rng, 0.68, 0.84) : bw * randRange(rng, 0.34, 0.42);
      const swD = bd * randRange(rng, 0.62, 0.82);
      const h = randRange(rng, 14, 48);
      const bGeo = trackGeo(new THREE.BoxGeometry(swW, h, swD));
      scaleBoxUVs(bGeo, swW, h, swD, 16);
      const bMesh = new THREE.Mesh(bGeo, fMat);
      bMesh.position.set(sx, 0.22 + h * 0.5, cz);
      group.add(bMesh);

      const capGeo = trackGeo(new THREE.BoxGeometry(swW + 0.5, 0.7, swD + 0.5));
      const cap = new THREE.Mesh(capGeo, roofMat);
      cap.position.set(sx, 0.22 + h + 0.35, cz);
      group.add(cap);
    }
  };

  const outerRingOffset = halfTotal + outerBlockDepth * 0.5 + 1.5;
  for (let i = 0; i < gridN; i++) {
    const bc = blockCenters[i];
    buildOuterBlock(bc, -outerRingOffset, blockSize, outerBlockDepth);
    buildOuterBlock(bc, outerRingOffset, blockSize, outerBlockDepth);
    buildOuterBlock(-outerRingOffset, bc, outerBlockDepth, blockSize);
    buildOuterBlock(outerRingOffset, bc, outerBlockDepth, blockSize);
  }
  // Fill the 4 outer corners with landscaped park groves + corner towers
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      buildOuterBlock(
        sx * outerRingOffset,
        sz * outerRingOffset,
        outerBlockDepth,
        outerBlockDepth
      );
    }
  }

  // Tier 2 Distant lit skyline ring fading gradually into horizon fog
  const outerGeo = trackGeo(new THREE.BoxGeometry(1, 1, 1));
  const outerMat = trackMat(facadeMaterials[0].clone());
  const outerCount = 110;
  const outerInst = new THREE.InstancedMesh(outerGeo, outerMat, outerCount);
  const outerColor = new THREE.Color();
  for (let i = 0; i < outerCount; i++) {
    const angle = (i / outerCount) * Math.PI * 2 + randRange(rng, -0.025, 0.025);
    const radius = halfTotal + randRange(rng, 76, 260);
    const w = randRange(rng, 22, 48);
    const d = randRange(rng, 22, 48);
    const h = randRange(rng, 22, 108);
    _euler.set(0, randRange(rng, -0.35, 0.35), 0);
    _quat.setFromEuler(_euler);
    _pos.set(Math.cos(angle) * radius, h * 0.5 - 0.5, Math.sin(angle) * radius);
    _scale.set(w, h, d);
    _mat.compose(_pos, _quat, _scale);
    outerInst.setMatrixAt(i, _mat);
    outerColor.setHSL(0.6, 0.14, randRange(rng, 0.55, 0.92));
    outerInst.setColorAt(i, outerColor);
  }
  outerInst.instanceMatrix.needsUpdate = true;
  if (outerInst.instanceColor) outerInst.instanceColor.needsUpdate = true;
  outerInst.computeBoundingSphere();
  group.add(outerInst);

  // Subtle perimeter barrier bollards visually marking the drivable boundary
  const boundHalf = halfTotal - 2;
  const bollardGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.17, 1.05, 8));
  bollardGeo.translate(0, 0.525, 0);
  const bollardCapGeo = trackGeo(new THREE.CylinderGeometry(0.145, 0.145, 0.16, 8));
  bollardCapGeo.translate(0, 0.94, 0);
  const bollardMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x262c36, roughness: 0.5, metalness: 0.7 })
  );
  const bollardCapMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xf59e0b }));
  const bMatrices: THREE.Matrix4[] = [];
  for (let i = 0; i < roadCenters.length; i++) {
    const rc = roadCenters[i];
    const rw = roadWidths[i];
    for (let k = -rw * 0.42; k <= rw * 0.42; k += 2.6) {
      for (const s of [-1, 1]) {
        _euler.set(0, 0, 0);
        _quat.setFromEuler(_euler);
        _scale.set(1, 1, 1);
        _pos.set(rc + k, 0, s * (halfTotal + 0.5));
        _mat.compose(_pos, _quat, _scale);
        bMatrices.push(_mat.clone());

        _pos.set(s * (halfTotal + 0.5), 0, rc + k);
        _mat.compose(_pos, _quat, _scale);
        bMatrices.push(_mat.clone());
      }
    }
  }
  if (bMatrices.length > 0) {
    const instBol = new THREE.InstancedMesh(bollardGeo, bollardMat, bMatrices.length);
    const instCap = new THREE.InstancedMesh(bollardCapGeo, bollardCapMat, bMatrices.length);
    for (let i = 0; i < bMatrices.length; i++) {
      instBol.setMatrixAt(i, bMatrices[i]);
      instCap.setMatrixAt(i, bMatrices[i]);
    }
    instBol.instanceMatrix.needsUpdate = true;
    instCap.instanceMatrix.needsUpdate = true;
    instBol.computeBoundingSphere();
    instCap.computeBoundingSphere();
    group.add(instBol, instCap);
  }

  const updateLighting = (mood: LightingMood) => {
    roadMat.roughness = mood.roadRoughness;
    extRoadMat.roughness = mood.roadRoughness + 0.12;
    for (const fm of facadeMaterials) {
      fm.emissiveIntensity = mood.windowGlow;
    }
    outerMat.emissiveIntensity = mood.windowGlow * 0.65;
    storefrontMat.emissiveIntensity = mood.windowGlow * 0.45;
    crownGlowMat.opacity = Math.min(0.65, 0.1 + mood.windowGlow * 0.36);
    for (const bm of billboardMats) {
      bm.emissiveIntensity = 0.24 + mood.windowGlow * 0.32;
    }
    lampConeMat.uniforms.uOpacity.value = mood.lampConeOpacity * 2.2;
    lampConeMat.visible = mood.lampConeOpacity > 0.01;
    lampPoolMat.opacity = Math.min(0.28, mood.streetLampIntensity * 0.24);
    lampPoolMat.visible = mood.streetLampIntensity > 0.05;
    bulbMat.color.setHex(mood.streetLampIntensity > 0.35 ? 0xf5c98a : 0x9aa4b2);
  };

  const updateAnimation = (elapsed: number) => {
    // Aviation beacons slow blink
    const beaconOn = Math.sin(elapsed * 3.1) > 0.2;
    beaconMat.color.setHex(beaconOn ? 0xff3b30 : 0x451212);

    // Fountain pulsing water rings
    for (let i = 0; i < fountainWaterRings.length; i++) {
      const r = fountainWaterRings[i];
      const p = (elapsed * 0.65 + i * 0.5) % 1;
      const sc = 0.4 + p * 1.45;
      r.scale.set(sc, sc, 1);
      const mat = r.material as THREE.MeshBasicMaterial;
      mat.opacity = (1 - p) * 0.55;
    }

    // Traffic light cycle
    for (const tl of trafficLightGroups) {
      const t = (elapsed + tl.phase) % 10;
      if (t < 4.5) {
        tl.green.color.setHex(0x34d399);
        tl.yellow.color.setHex(0x2a2210);
        tl.red.color.setHex(0x2d1414);
      } else if (t < 5.5) {
        tl.green.color.setHex(0x123022);
        tl.yellow.color.setHex(0xfbbf24);
        tl.red.color.setHex(0x2d1414);
      } else {
        tl.green.color.setHex(0x123022);
        tl.yellow.color.setHex(0x2a2210);
        tl.red.color.setHex(0xff3b30);
      }
    }
  };

  return {
    group,
    seed,
    boundHalf,
    colliders,
    miniMap: {
      halfSize: halfTotal,
      blocks: miniMapBlocks,
      roads: miniMapRoads,
    },
    trafficLanes,
    spawnPoint: { x: spawnX, z: spawnZ, heading: 0 },
    updateLighting,
    updateAnimation,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
