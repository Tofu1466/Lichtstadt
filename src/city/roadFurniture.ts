import * as THREE from 'three';
import { batchStaticMeshes } from './meshBatcher';

export interface TrafficLightSpec {
  x: number;
  y: number;
  z: number;
  /** Phase group: 0 = N-S road green while E-W red, 1 = opposite */
  axis: 'ns' | 'ew';
  /** Direction the traffic light faces (pointing TOWARD oncoming drivers) */
  faceX: number;
  faceZ: number;
}

export interface RoadSignSpec {
  kind: 'stop' | 'yield' | 'priority' | 'roundabout';
  x: number;
  y: number;
  z: number;
  /** Direction the sign face points (TOWARD oncoming drivers) */
  faceX: number;
  faceZ: number;
  /** Optional secondary yield triangle mounted below (German StVO Kreisverkehr combo!) */
  withYieldBelow?: boolean;
}

export type TrafficLightPhase = 'green' | 'yellow' | 'red' | 'red_yellow';

export function getTrafficLightPhases(elapsed: number): {
  ns: TrafficLightPhase;
  ew: TrafficLightPhase;
} {
  const t = ((elapsed % 14.0) + 14.0) % 14.0;
  if (t < 5.0) return { ns: 'green', ew: 'red' };
  if (t < 6.2) return { ns: 'yellow', ew: 'red' };
  if (t < 7.0) return { ns: 'red', ew: 'red_yellow' };
  if (t < 12.0) return { ns: 'red', ew: 'green' };
  if (t < 13.2) return { ns: 'red', ew: 'yellow' };
  return { ns: 'red_yellow', ew: 'red' };
}

export interface RoadFurnitureResult {
  group: THREE.Group;
  updateAnimation: (elapsed: number) => void;
  dispose: () => void;
}

function makeSignCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);
  return [canvas, ctx];
}

function createStopTexture(): THREE.CanvasTexture {
  const s = 256;
  const [c, ctx] = makeSignCanvas(s);
  const r = 116;
  const cx = s / 2;
  const cy = s / 2;

  const drawOct = (rad: number) => {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const px = cx + Math.cos(a) * rad;
      const py = cy + Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };

  drawOct(r);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  drawOct(r - 12);
  ctx.fillStyle = '#c81e2b';
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 64px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('STOP', cx, cy + 4);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createYieldTexture(): THREE.CanvasTexture {
  const s = 256;
  const [c, ctx] = makeSignCanvas(s);

  const drawTri = (pad: number) => {
    ctx.beginPath();
    ctx.moveTo(pad, pad + 18);
    ctx.lineTo(s - pad, pad + 18);
    ctx.lineTo(s / 2, s - pad);
    ctx.closePath();
  };

  ctx.lineJoin = 'round';
  drawTri(16);
  ctx.fillStyle = '#c81e2b';
  ctx.fill();
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#c81e2b';
  ctx.stroke();

  drawTri(44);
  ctx.fillStyle = '#f6f7f9';
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPriorityTexture(): THREE.CanvasTexture {
  const s = 256;
  const [c, ctx] = makeSignCanvas(s);
  const cx = s / 2;
  const cy = s / 2;

  const drawDiamond = (rad: number) => {
    ctx.beginPath();
    ctx.moveTo(cx, cy - rad);
    ctx.lineTo(cx + rad, cy);
    ctx.lineTo(cx, cy + rad);
    ctx.lineTo(cx - rad, cy);
    ctx.closePath();
  };

  ctx.lineJoin = 'round';
  drawDiamond(114);
  ctx.fillStyle = '#f5f6f8';
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = '#1f232a';
  ctx.stroke();

  drawDiamond(74);
  ctx.fillStyle = '#f5be1f';
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRoundaboutTexture(): THREE.CanvasTexture {
  const s = 256;
  const [c, ctx] = makeSignCanvas(s);
  const cx = s / 2;
  const cy = s / 2;

  ctx.beginPath();
  ctx.arc(cx, cy, 114, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, 102, 0, Math.PI * 2);
  ctx.fillStyle = '#1859a9';
  ctx.fill();

  // Three curved white counter-clockwise arrows
  ctx.strokeStyle = '#ffffff';
  ctx.fillStyle = '#ffffff';
  ctx.lineWidth = 18;
  ctx.lineCap = 'round';
  for (let i = 0; i < 3; i++) {
    const a0 = (i / 3) * Math.PI * 2 - Math.PI / 2 + 0.25;
    const a1 = a0 + (Math.PI * 2) / 3 - 0.62;
    ctx.beginPath();
    ctx.arc(cx, cy, 56, a0, a1, false);
    ctx.stroke();

    // Arrowhead tangent at a1 (pointing CCW in canvas coordinates)
    const tipX = cx + Math.cos(a1 + 0.24) * 56;
    const tipY = cy + Math.sin(a1 + 0.24) * 56;
    const nx = Math.cos(a1);
    const ny = Math.sin(a1);
    const tx = -ny;
    const ty = nx;
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(tipX - tx * 28 + nx * 20, tipY - ty * 28 + ny * 20);
    ctx.lineTo(tipX - tx * 28 - nx * 20, tipY - ty * 28 - ny * 20);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildRoadFurniture(
  signs: RoadSignSpec[],
  trafficLights: TrafficLightSpec[]
): RoadFurnitureResult {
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

  const poleMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x6f7782, roughness: 0.45, metalness: 0.72 })
  );
  const darkMetalMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1d2129, roughness: 0.42, metalness: 0.8 })
  );
  const backMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x454c56, roughness: 0.6, metalness: 0.45 })
  );

  const stopTex = createStopTexture();
  const yieldTex = createYieldTexture();
  const prioTex = createPriorityTexture();
  const rbTex = createRoundaboutTexture();
  disposables.push(stopTex, yieldTex, prioTex, rbTex);

  const signMat = (map: THREE.Texture) =>
    trackMat(
      new THREE.MeshStandardMaterial({
        map,
        transparent: true,
        alphaTest: 0.35,
        roughness: 0.42,
        metalness: 0.1,
      })
    );

  const stopMat = signMat(stopTex);
  const yieldMat = signMat(yieldTex);
  const prioMat = signMat(prioTex);
  const rbMat = signMat(rbTex);

  const signPoleGeo = trackGeo(new THREE.CylinderGeometry(0.055, 0.065, 3.05, 6));
  signPoleGeo.translate(0, 1.525, 0);
  const faceGeo = trackGeo(new THREE.PlaneGeometry(0.95, 0.95));
  const faceBackGeo = trackGeo(new THREE.PlaneGeometry(0.88, 0.88));
  faceBackGeo.rotateY(Math.PI);

  for (const s of signs) {
    const sg = new THREE.Group();
    sg.position.set(s.x, s.y, s.z);
    sg.rotation.y = Math.atan2(s.faceX, s.faceZ);

    const pole = new THREE.Mesh(signPoleGeo, poleMat);
    sg.add(pole);

    const mat =
      s.kind === 'stop'
        ? stopMat
        : s.kind === 'yield'
          ? yieldMat
          : s.kind === 'priority'
            ? prioMat
            : rbMat;

    const front = new THREE.Mesh(faceGeo, mat);
    front.position.set(0, s.withYieldBelow ? 2.88 : 2.65, 0.08);
    const back = new THREE.Mesh(faceBackGeo, backMat);
    back.position.set(0, s.withYieldBelow ? 2.88 : 2.65, 0.06);
    sg.add(front, back);

    if (s.withYieldBelow) {
      const yFront = new THREE.Mesh(faceGeo, yieldMat);
      yFront.scale.setScalar(0.86);
      yFront.position.set(0, 1.98, 0.08);
      const yBack = new THREE.Mesh(faceBackGeo, backMat);
      yBack.scale.setScalar(0.82);
      yBack.position.set(0, 1.98, 0.06);
      sg.add(yFront, yBack);
    }

    group.add(sg);
  }

  // --- City Traffic Lights (Ampeln) — German StVO near-side right-curb cantilever overhanging the right lane (-X) ---
  const tlPoleGeo = trackGeo(new THREE.CylinderGeometry(0.085, 0.12, 5.4, 8));
  tlPoleGeo.translate(0, 2.7, 0);
  // Arm extends sideways along local -X (over the right lane when local +Z faces oncoming traffic!)
  const tlArmGeo = trackGeo(new THREE.BoxGeometry(2.6, 0.12, 0.12));
  tlArmGeo.translate(-1.25, 5.25, 0);
  const tlBoxGeo = trackGeo(new THREE.BoxGeometry(0.46, 1.38, 0.34));
  const lensGeo = trackGeo(new THREE.CircleGeometry(0.15, 14));

  // Shared phase materials (only 6 dynamic materials -> super fast & clean!)
  const makeLensMat = (hex: number) =>
    trackMat(new THREE.MeshBasicMaterial({ color: hex }));

  const nsRedMat = makeLensMat(0x2d0d0d);
  const nsYelMat = makeLensMat(0x2d240b);
  const nsGrnMat = makeLensMat(0x22e56b);

  const ewRedMat = makeLensMat(0xff2d2d);
  const ewYelMat = makeLensMat(0x2d240b);
  const ewGrnMat = makeLensMat(0x0b2d18);

  for (const tl of trafficLights) {
    const g = new THREE.Group();
    g.position.set(tl.x, tl.y, tl.z);
    g.rotation.y = Math.atan2(tl.faceX, tl.faceZ);

    const pole = new THREE.Mesh(tlPoleGeo, darkMetalMat);
    const arm = new THREE.Mesh(tlArmGeo, darkMetalMat);
    g.add(pole, arm);

    // One clean mast-mounted repeater + one overhead head hanging from the cantilever arm over the right lane
    const housingOffsets: Array<[number, number, number]> = [
      [0, 3.15, 0.17],
      [-2.15, 4.58, 0.08],
    ];
    const rMat = tl.axis === 'ns' ? nsRedMat : ewRedMat;
    const yMat = tl.axis === 'ns' ? nsYelMat : ewYelMat;
    const gMat = tl.axis === 'ns' ? nsGrnMat : ewGrnMat;

    for (const [hx, hy, hz] of housingOffsets) {
      const box = new THREE.Mesh(tlBoxGeo, darkMetalMat);
      box.position.set(hx, hy, hz);
      g.add(box);

      const lRed = new THREE.Mesh(lensGeo, rMat);
      lRed.position.set(hx, hy + 0.42, hz + 0.18);
      const lYel = new THREE.Mesh(lensGeo, yMat);
      lYel.position.set(hx, hy, hz + 0.18);
      const lGrn = new THREE.Mesh(lensGeo, gMat);
      lGrn.position.set(hx, hy - 0.42, hz + 0.18);
      g.add(lRed, lYel, lGrn);
    }

    group.add(g);
  }

  // Smooth German traffic light cycle (14 s full cycle: G -> Y -> R+R -> R+Y -> G)
  const updateAnimation = (elapsed: number) => {
    const phases = getTrafficLightPhases(elapsed);
    const setPhase = (
      rm: THREE.MeshBasicMaterial,
      ym: THREE.MeshBasicMaterial,
      gm: THREE.MeshBasicMaterial,
      state: TrafficLightPhase
    ) => {
      const rOn = state === 'red' || state === 'red_yellow';
      const yOn = state === 'yellow' || state === 'red_yellow';
      const gOn = state === 'green';
      rm.color.setHex(rOn ? 0xff2e2e : 0x260b0b);
      ym.color.setHex(yOn ? 0xffc824 : 0x261e09);
      gm.color.setHex(gOn ? 0x22e86c : 0x092614);
    };

    setPhase(nsRedMat, nsYelMat, nsGrnMat, phases.ns);
    setPhase(ewRedMat, ewYelMat, ewGrnMat, phases.ew);
  };

  const batchResult = batchStaticMeshes(group, {
    cellSize: 0,
    disposables,
  });

  return {
    group,
    updateAnimation,
    dispose: () => {
      batchResult.dispose();
      for (const d of disposables) d.dispose();
    },
  };
}
