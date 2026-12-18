import * as THREE from 'three';
import { createSeededRandom, pick, randRange } from './random';
import { CityTextureAtlas } from './textures';
import { TrafficLane } from './types';

interface TrafficVehicle {
  group: THREE.Group;
  lane: TrafficLane;
  pos: number;
  speed: number;
  length: number;
}

export interface TrafficSystem {
  group: THREE.Group;
  update: (dt: number, playerX: number, playerZ: number) => void;
  setLightsIntensity: (on: boolean) => void;
  checkCollision: (
    carX: number,
    carZ: number,
    radius: number
  ) => { hit: boolean; pushX: number; pushZ: number };
  dispose: () => void;
}

const TRAFFIC_PALETTE = [
  0x2c3e50,
  0x8b95a5,
  0xdbe2e8,
  0x5b3036,
  0x1f3d3b,
  0x4a5568,
  0xb08b4f,
];

export function createTrafficSystem(
  lanes: TrafficLane[],
  seed: number,
  atlas: CityTextureAtlas,
  lightsInitiallyOn: boolean
): TrafficSystem {
  const rng = createSeededRandom(seed + 777);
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

  const bodyGeo = trackGeo(new THREE.BoxGeometry(1.9, 0.72, 4.1));
  const cabinGeo = trackGeo(new THREE.BoxGeometry(1.62, 0.56, 2.05));
  const wheelGeo = trackGeo(new THREE.CylinderGeometry(0.32, 0.32, 0.24, 12));
  wheelGeo.rotateZ(Math.PI / 2);
  const hlGeo = trackGeo(new THREE.BoxGeometry(0.38, 0.14, 0.08));
  const tlGeo = trackGeo(new THREE.BoxGeometry(1.48, 0.12, 0.08));
  const poolGeo = trackGeo(new THREE.PlaneGeometry(9.6, 14.5));
  const shadowGeo = trackGeo(new THREE.PlaneGeometry(2.8, 5.1));

  const glassMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x0d1522, roughness: 0.14, metalness: 0.35 })
  );
  const tireMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x121417, roughness: 0.9, metalness: 0.05 })
  );
  const hlMat = trackMat(
    new THREE.MeshBasicMaterial({ color: lightsInitiallyOn ? 0xfff3d1 : 0x8e96a3 })
  );
  const tlMat = trackMat(
    new THREE.MeshBasicMaterial({ color: lightsInitiallyOn ? 0xff3b30 : 0x7a1c1c })
  );
  const hlPoolMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: atlas.headlightPoolMap,
      transparent: true,
      opacity: lightsInitiallyOn ? 0.42 : 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: atlas.contactShadowMap,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    })
  );

  const vehicles: TrafficVehicle[] = [];
  const count = Math.min(20, Math.max(10, Math.floor(lanes.length * 0.65)));

  for (let i = 0; i < count; i++) {
    const lane = lanes[i % lanes.length];
    const g = new THREE.Group();
    const paint = trackMat(
      new THREE.MeshStandardMaterial({
        color: pick(rng, TRAFFIC_PALETTE),
        roughness: 0.32,
        metalness: 0.55,
      })
    );

    const body = new THREE.Mesh(bodyGeo, paint);
    body.position.y = 0.66;
    body.castShadow = true;

    const cabin = new THREE.Mesh(cabinGeo, glassMat);
    cabin.position.set(0, 1.24, 0.12);

    const roofCap = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.5, 0.1, 1.55)),
      paint
    );
    roofCap.position.set(0, 1.52, 0.14);

    for (const [wx, wz] of [
      [-0.92, -1.25],
      [0.92, -1.25],
      [-0.92, 1.25],
      [0.92, 1.25],
    ]) {
      const w = new THREE.Mesh(wheelGeo, tireMat);
      w.position.set(wx, 0.32, wz);
      g.add(w);
    }

    for (const sx of [-0.62, 0.62]) {
      const hl = new THREE.Mesh(hlGeo, hlMat);
      hl.position.set(sx, 0.68, -2.06);
      g.add(hl);
    }
    const tl = new THREE.Mesh(tlGeo, tlMat);
    tl.position.set(0, 0.72, 2.06);

    const hlPool = new THREE.Mesh(poolGeo, hlPoolMat);
    hlPool.rotation.x = -Math.PI / 2;
    hlPool.position.set(0, 0.045, -8.85);

    const sh = new THREE.Mesh(shadowGeo, shadowMat);
    sh.rotation.x = -Math.PI / 2;
    sh.position.y = 0.025;

    g.add(body, cabin, roofCap, tl, hlPool, sh);

    const pos = randRange(rng, lane.min, lane.max);
    const speed = randRange(rng, 7.5, 13.5);

    if (lane.axis === 'z') {
      g.position.set(lane.coord, 0, pos);
      g.rotation.y = lane.dir === -1 ? 0 : Math.PI;
    } else {
      g.position.set(pos, 0, lane.coord);
      g.rotation.y = lane.dir === -1 ? Math.PI / 2 : -Math.PI / 2;
    }

    group.add(g);
    vehicles.push({ group: g, lane, pos, speed, length: 4.4 });
  }

  return {
    group,
    update: (dt: number, playerX: number, playerZ: number) => {
      for (const v of vehicles) {
        // Gentle slow-down if player is directly in front
        const dx = playerX - v.group.position.x;
        const dz = playerZ - v.group.position.z;
        const dist = Math.hypot(dx, dz);
        const speedFactor = dist < 8.5 ? 0.25 : 1.0;

        v.pos += v.lane.dir * v.speed * speedFactor * dt;
        if (v.lane.dir === 1 && v.pos > v.lane.max) v.pos = v.lane.min;
        if (v.lane.dir === -1 && v.pos < v.lane.min) v.pos = v.lane.max;

        if (v.lane.axis === 'z') {
          v.group.position.set(v.lane.coord, 0, v.pos);
        } else {
          v.group.position.set(v.pos, 0, v.lane.coord);
        }
      }
    },
    setLightsIntensity: (on: boolean) => {
      hlMat.color.setHex(on ? 0xfff3d1 : 0x8e96a3);
      tlMat.color.setHex(on ? 0xff3b30 : 0x7a1c1c);
      hlPoolMat.opacity = on ? 0.42 : 0;
    },
    checkCollision: (carX: number, carZ: number, radius: number) => {
      for (const v of vehicles) {
        const dx = carX - v.group.position.x;
        const dz = carZ - v.group.position.z;
        const minDist = radius + 1.45;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.001 && dist < minDist) {
          const overlap = minDist - dist;
          return {
            hit: true,
            pushX: (dx / dist) * overlap,
            pushZ: (dz / dist) * overlap,
          };
        }
      }
      return { hit: false, pushX: 0, pushZ: 0 };
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
