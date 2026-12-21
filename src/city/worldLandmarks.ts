import * as THREE from 'three';
import { batchStaticMeshes } from './meshBatcher';
import {
  FOREST_CLEARING,
  IslandModel,
  QUARRY_CENTER,
  TUNNEL_BRANCHES,
  TUNNEL_EXIT,
  TUNNEL_MAIN,
  getTunnelCurve,
  projectOntoTunnel,
} from './islandTerrain';
import { CityTextureAtlas } from './textures';
import { CityCollider, LightingMood } from './types';

export interface WorldLandmarksResult {
  group: THREE.Group;
  colliders: CityCollider[];
  updateLighting: (mood: LightingMood) => void;
  updateAnimation: (elapsed: number) => void;
  dispose: () => void;
}

export function buildWorldLandmarks(
  island: IslandModel,
  atlas: CityTextureAtlas
): WorldLandmarksResult {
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
  const darkTunnelDoubleMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x353b46,
      roughness: 0.9,
      metalness: 0.08,
      side: THREE.DoubleSide,
    })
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
  // 1. ILLUMINATED CURVED Y-SHAPED ALPINE TUNNEL (MAIN + EXIT BRANCH)
  // =====================================================================
  const tunnelGlowMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffd590 }));
  const reflMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffe4b5 }));
  const tunnelFloorMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: atlas.asphaltMap,
      roughnessMap: atlas.asphaltRoughness,
      color: 0x626a78,
      roughness: 0.88,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );

  // Crisp backlit exit sign textures inside the tunnel at the Y-junction
  const createExitSignMat = (label: string) => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#0c4a6e';
      ctx.fillRect(0, 0, 512, 128);
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 8;
      ctx.strokeRect(8, 8, 496, 112);
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 42px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 256, 66);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    disposables.push(tex);
    return trackMat(new THREE.MeshBasicMaterial({ map: tex }));
  };
  const exitSignRightMat = createExitSignMat('↗ AUSFAHRT · SCHOTTERWEG');
  const exitSignLeftMat = createExitSignMat('↖ AUSFAHRT · SCHOTTERWEG');

  // Helper to build a sleek quad-strip tube face directly in world space along curve samples
  const buildCurveStripMesh = (
    verts: number[],
    mat: THREE.Material,
    receiveShadow = false,
    planarWorldUvs = false
  ): THREE.Mesh | null => {
    if (verts.length < 18) return null;
    const geo = trackGeo(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    if (planarWorldUvs) {
      const uvArr = new Float32Array((verts.length / 3) * 2);
      for (let i = 0, vi = 0; i < verts.length; i += 3, vi += 2) {
        uvArr[vi] = verts[i] / 14;
        uvArr[vi + 1] = verts[i + 2] / 14;
      }
      geo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    }
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = receiveShadow;
    return mesh;
  };

  // Compute exact index along TUNNEL_EXIT where both walls clear TUNNEL_MAIN's right outer wall
  const exitCurve = getTunnelCurve(TUNNEL_EXIT);
  let exitJoinIdx = 2;
  for (let k = 0; k < exitCurve.samples.length; k++) {
    const sp = exitCurve.samples[k];
    const lx = sp.x - sp.rx * TUNNEL_EXIT.halfW;
    const lz = sp.z - sp.rz * TUNNEL_EXIT.halfW;
    const rx = sp.x + sp.rx * TUNNEL_EXIT.halfW;
    const rz = sp.z + sp.rz * TUNNEL_EXIT.halfW;
    const pL = projectOntoTunnel(TUNNEL_MAIN, lx, lz);
    const pR = projectOntoTunnel(TUNNEL_MAIN, rx, rz);
    if (pL.side >= TUNNEL_MAIN.halfW + 1.8 && pR.side >= TUNNEL_MAIN.halfW + 1.8) {
      exitJoinIdx = k;
      break;
    }
  }

  for (const t of TUNNEL_BRANCHES) {
    const curve = getTunnelCurve(t);
    const samples = curve.samples;
    const len = curve.length;
    const wallH = t.clearH;
    const wallThick = 1.6;
    const isMain = t.id === TUNNEL_MAIN.id;
    const startTrim = t.openStart ? 0 : samples[exitJoinIdx].s;
    const endTrim = t.openEnd ? len : len - 9.0;
    const floorStartTrim = t.openStart ? 0 : 0;
    const floorEndTrim = t.openEnd ? len : len - 7.0;

    const tunnelGroup = new THREE.Group();
    const _m = new THREE.Matrix4();

    // Helper: check if arc distance `s` falls inside a junction gap on a given side
    const isGap = (side: -1 | 1, s: number, pad = 0): boolean =>
      !!(
        t.junctionGap &&
        t.junctionGap.side === side &&
        s >= t.junctionGap.startAlong - pad &&
        s <= t.junctionGap.endAlong + pad
      );

    // Helper: emit a watertight oriented wall/curb/roof segment between two consecutive curve samples
    // using exact world coordinates and (rx, rz) so visuals and colliders ALWAYS share one convention!
    const roofVerts: number[] = [];
    const roofOuterVerts: number[] = [];
    const floorVerts: number[] = [];
    const wallVertsBySide: Record<-1 | 1, number[]> = { [-1]: [], [1]: [] };
    const stripMatrices: THREE.Matrix4[] = [];
    const reflMatrices: THREE.Matrix4[] = [];

    const pushQuad = (
      out: number[],
      ax: number, ay: number, az: number,
      bx: number, by: number, bz: number,
      cx: number, cy: number, cz: number,
      dx: number, dy: number, dz: number
    ) => {
      // Two CCW triangles: a -> b -> c, a -> c -> d
      out.push(ax, ay, az, bx, by, bz, cx, cy, cz);
      out.push(ax, ay, az, cx, cy, cz, dx, dy, dz);
    };

    const roofHalfW = t.halfW + wallThick + 0.6;
    const innerHalfW = t.halfW;
    const outerHalfW = t.halfW + wallThick;

    for (let i = 0; i < samples.length - 1; i++) {
      const a = samples[i];
      const b = samples[i + 1];
      const midS = (a.s + b.s) * 0.5;

      // Ceiling slab spanning between a and b (skip inside main tunnel where exit branch starts!)
      if (midS >= startTrim && midS <= endTrim) {
        const alx = a.x - a.rx * roofHalfW;
        const alz = a.z - a.rz * roofHalfW;
        const arx = a.x + a.rx * roofHalfW;
        const arz = a.z + a.rz * roofHalfW;
        const blx = b.x - b.rx * roofHalfW;
        const blz = b.z - b.rz * roofHalfW;
        const brx = b.x + b.rx * roofHalfW;
        const brz = b.z + b.rz * roofHalfW;
        // Underside ceiling face (normal pointing -Y into tunnel interior)
        pushQuad(
          roofVerts,
          alx, a.y + wallH, alz,
          blx, b.y + wallH, blz,
          brx, b.y + wallH, brz,
          arx, a.y + wallH, arz
        );
        // Top cap face (normal pointing +Y) sealing beneath terrain
        pushQuad(
          roofOuterVerts,
          alx, a.y + wallH + 1.8, alz,
          arx, a.y + wallH + 1.8, arz,
          brx, b.y + wallH + 1.8, brz,
          blx, b.y + wallH + 1.8, blz
        );
      }

      // Asphalt floor slab for tunnel_exit branch (flush with tunnel_main floor!)
      if (!isMain && midS >= floorStartTrim && midS <= floorEndTrim) {
        const fw = t.halfW + 0.4;
        const alx = a.x - a.rx * fw;
        const alz = a.z - a.rz * fw;
        const arx = a.x + a.rx * fw;
        const arz = a.z + a.rz * fw;
        const blx = b.x - b.rx * fw;
        const blz = b.z - b.rz * fw;
        const brx = b.x + b.rx * fw;
        const brz = b.z + b.rz * fw;
        pushQuad(
          floorVerts,
          alx, a.y + 0.01, alz,
          arx, a.y + 0.01, arz,
          brx, b.y + 0.01, brz,
          blx, b.y + 0.01, blz
        );
      }

      // Smooth inner concrete side walls (split cleanly across junctionGap!)
      if (midS >= startTrim && midS <= endTrim) {
        for (const side of [-1, 1] as const) {
          if (isGap(side, midS)) continue;
          const v = wallVertsBySide[side];
          const awx = a.x + a.rx * side * innerHalfW;
          const awz = a.z + a.rz * side * innerHalfW;
          const bwx = b.x + b.rx * side * innerHalfW;
          const bwz = b.z + b.rz * side * innerHalfW;
          if (side === 1) {
            // Right wall faces inward (-rx, -rz)
            pushQuad(
              v,
              awx, a.y - 0.3, awz,
              awx, a.y + wallH + 0.2, awz,
              bwx, b.y + wallH + 0.2, bwz,
              bwx, b.y - 0.3, bwz
            );
          } else {
            // Left wall faces inward (+rx, +rz)
            pushQuad(
              v,
              awx, a.y - 0.3, awz,
              bwx, b.y - 0.3, bwz,
              bwx, b.y + wallH + 0.2, bwz,
              awx, a.y + wallH + 0.2, awz
            );
          }
          // Backside seal face so wall looks solid from outside near portals
          const aox = a.x + a.rx * side * outerHalfW;
          const aoz = a.z + a.rz * side * outerHalfW;
          const box = b.x + b.rx * side * outerHalfW;
          const boz = b.z + b.rz * side * outerHalfW;
          if (side === 1) {
            pushQuad(
              v,
              aox, a.y - 0.3, aoz,
              box, b.y - 0.3, boz,
              box, b.y + wallH + 0.2, boz,
              aox, a.y + wallH + 0.2, aoz
            );
          } else {
            pushQuad(
              v,
              aox, a.y - 0.3, aoz,
              aox, a.y + wallH + 0.2, aoz,
              box, b.y + wallH + 0.2, boz,
              box, b.y - 0.3, boz
            );
          }
        }
      }
    }

    const roofMesh = buildCurveStripMesh(roofVerts, darkTunnelMat);
    if (roofMesh) tunnelGroup.add(roofMesh);
    const roofCapMesh = buildCurveStripMesh(roofOuterVerts, darkTunnelMat);
    if (roofCapMesh) tunnelGroup.add(roofCapMesh);
    const floorMesh = buildCurveStripMesh(floorVerts, tunnelFloorMat, true, true);
    if (floorMesh) tunnelGroup.add(floorMesh);
    for (const side of [-1, 1] as const) {
      const wm = buildCurveStripMesh(wallVertsBySide[side], darkTunnelMat, true);
      if (wm) tunnelGroup.add(wm);
    }

    // Raised emergency curbs + exact oriented box colliders grouped in ~12m spans matching every active wall segment
    const curbGeo = trackGeo(new THREE.BoxGeometry(0.72, 0.44, 1));
    const colStep = 3; // 3 × ~4m = ~12m per collider box for tight curved alignment & low collider count
    for (const side of [-1, 1] as const) {
      // Build contiguous runs of active wall segments [k, k+1] using the exact same midS check as walls
      const activeRuns: Array<{ startIdx: number; endIdx: number }> = [];
      let curStart = -1;
      for (let k = 0; k < samples.length - 1; k++) {
        const midS = (samples[k].s + samples[k + 1].s) * 0.5;
        const active = midS >= startTrim && midS <= endTrim && !isGap(side, midS);
        if (active && curStart === -1) {
          curStart = k;
        } else if (!active && curStart !== -1) {
          activeRuns.push({ startIdx: curStart, endIdx: k });
          curStart = -1;
        }
      }
      if (curStart !== -1) {
        activeRuns.push({ startIdx: curStart, endIdx: samples.length - 1 });
      }

      for (const run of activeRuns) {
        for (let runStart = run.startIdx; runStart < run.endIdx; runStart += colStep) {
          const runEnd = Math.min(run.endIdx, runStart + colStep);
          const a = samples[runStart];
          const b = samples[runEnd];
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const segLen = Math.hypot(dx, dz);
          if (segLen < 0.8) continue;
          const tx = dx / segLen;
          const tz = dz / segLen;
          const rx = -tz;
          const rz = tx;
          const yaw = Math.atan2(tx, tz);
          const midX = (a.x + b.x) * 0.5;
          const midY = (a.y + b.y) * 0.5;
          const midZ = (a.z + b.z) * 0.5;
          const cSide = side * (t.halfW + wallThick * 0.5);
          const wx = midX + rx * cSide;
          const wz = midZ + rz * cSide;
          const halfLen = segLen * 0.5 + 0.35; // slight overlap seals curved outer joints
          const padX = Math.abs(rx) * (wallThick * 0.5) + Math.abs(tx) * halfLen;
          const padZ = Math.abs(rz) * (wallThick * 0.5) + Math.abs(tz) * halfLen;

          colliders.push({
            minX: wx - padX,
            maxX: wx + padX,
            minZ: wz - padZ,
            maxZ: wz + padZ,
            cx: wx,
            cz: wz,
            halfW: wallThick * 0.5,
            halfD: halfLen,
            rotY: yaw,
            kind: 'building',
            baseY: Math.min(a.y, b.y) - 0.5,
            maxY: Math.max(a.y, b.y) + wallH + 1.5,
          });

          // Raised concrete curb along this exact wall segment (slight length overlap seals angled joints)
          const curb = new THREE.Mesh(curbGeo, concreteMat);
          curb.position.set(
            midX + rx * side * (t.halfW - 0.36),
            midY + 0.22,
            midZ + rz * side * (t.halfW - 0.36)
          );
          curb.rotation.y = yaw;
          curb.scale.z = Math.max(0.5, segLen + 0.28);
          tunnelGroup.add(curb);
        }
      }
    }

    // Warm overhead sodium light strips & side reflectors placed cleanly along the curve
    const _q = new THREE.Quaternion();
    const _pos = new THREE.Vector3();
    const _scl = new THREE.Vector3(1, 1, 1);
    const _eul = new THREE.Euler(0, 0, 0, 'YXZ');
    for (let i = 0; i < samples.length; i++) {
      const sp = samples[i];
      if (i % 6 !== 3) continue; // ~24m spacing
      if (sp.s < startTrim + 8 || sp.s > endTrim - 8) continue;
      _eul.set(-Math.atan(sp.ty), sp.yaw, 0);
      _q.setFromEuler(_eul);
      _pos.set(sp.x, sp.y + wallH - 0.14, sp.z);
      stripMatrices.push(new THREE.Matrix4().compose(_pos, _q, _scl));
      for (const side of [-1, 1] as const) {
        if (isGap(side, sp.s, 2.5)) continue;
        _pos.set(
          sp.x + sp.rx * side * (t.halfW - 0.14),
          sp.y + 1.25,
          sp.z + sp.rz * side * (t.halfW - 0.14)
        );
        reflMatrices.push(new THREE.Matrix4().compose(_pos, _q, _scl));
      }
    }
    if (stripMatrices.length > 0) {
      const stripGeo = trackGeo(new THREE.BoxGeometry(1.4, 0.24, 4.4));
      const instStrips = new THREE.InstancedMesh(stripGeo, tunnelGlowMat, stripMatrices.length);
      for (let i = 0; i < stripMatrices.length; i++) instStrips.setMatrixAt(i, stripMatrices[i]);
      instStrips.instanceMatrix.needsUpdate = true;
      instStrips.computeBoundingSphere();
      tunnelGroup.add(instStrips);
    }
    if (reflMatrices.length > 0) {
      const reflGeo = trackGeo(new THREE.BoxGeometry(0.18, 0.3, 0.7));
      const instRefl = new THREE.InstancedMesh(reflGeo, reflMat, reflMatrices.length);
      for (let i = 0; i < reflMatrices.length; i++) instRefl.setMatrixAt(i, reflMatrices[i]);
      instRefl.instanceMatrix.needsUpdate = true;
      instRefl.computeBoundingSphere();
      tunnelGroup.add(instRefl);
    }

    // Sleek rock-hugging concrete portal arches tucked deep into the adaptive micro-subdivided cliff face
    const buildOpenPortal = (endSign: -1 | 1) => {
      const sp = endSign === -1 ? samples[0] : samples[samples.length - 1];
      const outX = endSign === -1 ? -sp.tx : sp.tx;
      const outZ = endSign === -1 ? -sp.tz : sp.tz;
      const yaw = Math.atan2(outX, outZ);
      const portalGroup = new THREE.Group();
      portalGroup.position.set(sp.x, sp.y, sp.z);
      portalGroup.rotation.y = yaw; // local +Z faces OUT of the mountain!

      // Concrete portal headwall lintel extending well back into the sloped rock face
      const lintel = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry((t.halfW + 4.0) * 2, 5.8, 9.4)),
        concreteMat
      );
      lintel.position.set(0, wallH + 2.9, -2.3);
      lintel.castShadow = true;
      lintel.receiveShadow = true;
      portalGroup.add(lintel);

      // Subtle coping cap along top of portal brow
      const capBeam = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry((t.halfW + 4.5) * 2, 0.72, 9.8)),
        concreteMat
      );
      capBeam.position.set(0, wallH + 5.85, -2.1);
      portalGroup.add(capBeam);

      // Tapered concrete retaining wing profile anchored deep into the hillside and sloping smoothly to roadbed
      const wingShape = new THREE.Shape();
      wingShape.moveTo(-4.8, -1.0);
      wingShape.lineTo(10.8, -1.0);
      wingShape.lineTo(10.8, 0.85);
      wingShape.lineTo(2.4, 2.8);
      wingShape.lineTo(-4.8, wallH + 2.8);
      wingShape.closePath();
      const wingGeo = trackGeo(
        new THREE.ExtrudeGeometry(wingShape, {
          depth: 1.7,
          bevelEnabled: false,
        })
      );
      // Shape XY maps X->+Z (outward), Y->+Y (up), extrusion depth -> +X; center thickness & orient
      wingGeo.translate(0, 0, -0.85);
      wingGeo.rotateY(-Math.PI / 2);

      const pierGeo = trackGeo(new THREE.BoxGeometry(4.1, wallH + 6.0, 9.8));
      for (const xs of [-1, 1]) {
        const pier = new THREE.Mesh(pierGeo, concreteMat);
        pier.position.set(xs * (t.halfW + 2.05), (wallH + 5.6) * 0.5, -2.1);
        pier.castShadow = true;
        pier.receiveShadow = true;
        portalGroup.add(pier);

        const wing = new THREE.Mesh(wingGeo, concreteMat);
        wing.position.set(xs * (t.halfW + 2.95), 0, 1.4);
        wing.rotation.y = xs * 0.24;
        wing.castShadow = true;
        wing.receiveShadow = true;
        portalGroup.add(wing);

        // Flanking orange clearance beacons
        const lamp = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.5, 0.5, 0.5)), beaconMat);
        lamp.position.set(xs * (t.halfW + 0.8), 3.9, 2.4);
        portalGroup.add(lamp);
      }

      // Crisp yellow height-clearance bar + warm soffit light strip
      const hazardBar = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(t.halfW * 2.0, 0.72, 0.38)),
        hazardYellowMat
      );
      hazardBar.position.set(0, wallH + 0.55, 2.35);
      portalGroup.add(hazardBar);

      const portalSoffit = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(t.halfW * 1.8, 0.24, 0.48)),
        tunnelGlowMat
      );
      portalSoffit.position.set(0, wallH - 0.1, 1.55);
      portalGroup.add(portalSoffit);

      tunnelGroup.add(portalGroup);
    };

    if (t.openStart) buildOpenPortal(-1);
    if (t.openEnd) buildOpenPortal(1);

    // Overhead backlit exit signs inside TUNNEL_MAIN approaching the NW exit branch from both directions!
    if (t.junctionGap) {
      const findAtS = (targetS: number) => {
        let best = samples[0];
        let bestD = Infinity;
        for (const sp of samples) {
          const d = Math.abs(sp.s - targetS);
          if (d < bestD) {
            bestD = d;
            best = sp;
          }
        }
        return best;
      };
      // Approaching from Portal A (exit is on driver's RIGHT: +rx, +rz)
      const sA = findAtS(t.junctionGap.startAlong - 22);
      const signA = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(7.8, 1.85, 0.25)),
        exitSignRightMat
      );
      signA.position.set(
        sA.x + sA.rx * (t.halfW * 0.28),
        sA.y + wallH - 1.35,
        sA.z + sA.rz * (t.halfW * 0.28)
      );
      signA.rotation.y = sA.yaw + Math.PI;
      tunnelGroup.add(signA);

      // Approaching from Portal B (exit is on driver's LEFT: still +rx, +rz side of forward tunnel)
      const sB = findAtS(t.junctionGap.endAlong + 22);
      const signB = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(7.8, 1.85, 0.25)),
        exitSignLeftMat
      );
      signB.position.set(
        sB.x + sB.rx * (t.halfW * 0.28),
        sB.y + wallH - 1.35,
        sB.z + sB.rz * (t.halfW * 0.28)
      );
      signB.rotation.y = sB.yaw;
      tunnelGroup.add(signB);
    }

    // Silence unused Matrix4 variable lint if compiler checks
    void _m;
    group.add(tunnelGroup);
  }

  // Watertight Y-junction sealing walls, ceiling & colliders joining TUNNEL_MAIN <-> TUNNEL_EXIT
  if (TUNNEL_MAIN.junctionGap) {
    const mCurve = getTunnelCurve(TUNNEL_MAIN);
    const mSamples = mCurve.samples;
    const gap = TUNNEL_MAIN.junctionGap;
    let mPre = mSamples[0];
    let mPost = mSamples[mSamples.length - 1];
    for (let i = 0; i < mSamples.length - 1; i++) {
      const midS = (mSamples[i].s + mSamples[i + 1].s) * 0.5;
      if (midS >= gap.startAlong && midS <= gap.endAlong) {
        mPre = mSamples[i];
        break;
      }
    }
    for (let i = mSamples.length - 2; i >= 0; i--) {
      const midS = (mSamples[i].s + mSamples[i + 1].s) * 0.5;
      if (midS >= gap.startAlong && midS <= gap.endAlong) {
        mPost = mSamples[i + 1];
        break;
      }
    }

    const eSp = exitCurve.samples[exitJoinIdx];
    const wallH = TUNNEL_MAIN.clearH;
    const wallThick = 1.6;
    const jVerts: number[] = [];

    const mPreInnerX = mPre.x + mPre.rx * TUNNEL_MAIN.halfW;
    const mPreInnerZ = mPre.z + mPre.rz * TUNNEL_MAIN.halfW;
    const eRightInnerX = eSp.x + eSp.rx * TUNNEL_EXIT.halfW;
    const eRightInnerZ = eSp.z + eSp.rz * TUNNEL_EXIT.halfW;

    const mPostInnerX = mPost.x + mPost.rx * TUNNEL_MAIN.halfW;
    const mPostInnerZ = mPost.z + mPost.rz * TUNNEL_MAIN.halfW;
    const eLeftInnerX = eSp.x - eSp.rx * TUNNEL_EXIT.halfW;
    const eLeftInnerZ = eSp.z - eSp.rz * TUNNEL_EXIT.halfW;

    const jCenterX = (mPreInnerX + mPostInnerX + eRightInnerX + eLeftInnerX) * 0.25;
    const jCenterZ = (mPreInnerZ + mPostInnerZ + eRightInnerZ + eLeftInnerZ) * 0.25;
    const bridgeCurbGeo = trackGeo(new THREE.BoxGeometry(0.72, 0.44, 1));

    const pushQ = (
      ax: number, ay: number, az: number,
      bx: number, by: number, bz: number,
      cx: number, cy: number, cz: number,
      dx: number, dy: number, dz: number
    ) => {
      jVerts.push(ax, ay, az, bx, by, bz, cx, cy, cz);
      jVerts.push(ax, ay, az, cx, cy, cz, dx, dy, dz);
    };

    const addBridgeWall = (
      ax: number, ay: number, az: number,
      bx: number, by: number, bz: number
    ) => {
      const dx = bx - ax;
      const dz = bz - az;
      const segLen = Math.hypot(dx, dz) || 1;
      const tx = dx / segLen;
      const tz = dz / segLen;
      const yaw = Math.atan2(tx, tz);
      const midX = (ax + bx) * 0.5;
      const midY = (ay + by) * 0.5;
      const midZ = (az + bz) * 0.5;

      // Double-sided wall span slightly taller than clearH to seal against ceiling cap
      pushQ(
        ax, ay - 0.5, az,
        bx, by - 0.5, bz,
        bx, by + wallH + 1.8, bz,
        ax, ay + wallH + 1.8, az
      );

      // Continuous raised concrete curb flush inside the bridge wall, overlapping both bore curbs cleanly
      let inX = -tz;
      let inZ = tx;
      if ((jCenterX - midX) * inX + (jCenterZ - midZ) * inZ < 0) {
        inX = -inX;
        inZ = -inZ;
      }
      const bridgeCurb = new THREE.Mesh(bridgeCurbGeo, concreteMat);
      bridgeCurb.position.set(midX + inX * 0.36, midY + 0.22, midZ + inZ * 0.36);
      bridgeCurb.rotation.y = yaw;
      bridgeCurb.scale.z = Math.max(0.5, segLen + 0.72);
      group.add(bridgeCurb);

      const padX = Math.abs(-tz) * (wallThick * 0.5) + Math.abs(tx) * (segLen * 0.5 + 0.3);
      const padZ = Math.abs(tx) * (wallThick * 0.5) + Math.abs(tz) * (segLen * 0.5 + 0.3);
      colliders.push({
        minX: midX - padX,
        maxX: midX + padX,
        minZ: midZ - padZ,
        maxZ: midZ + padZ,
        cx: midX,
        cz: midZ,
        halfW: wallThick * 0.5,
        halfD: segLen * 0.5 + 0.3,
        rotY: yaw,
        kind: 'building',
        baseY: Math.min(ay, by) - 0.5,
        maxY: Math.max(ay, by) + wallH + 1.8,
      });
    };

    // Bridge 1: TUNNEL_MAIN pre-gap right wall -> TUNNEL_EXIT right wall (+rx, +rz)
    addBridgeWall(mPreInnerX, mPre.y, mPreInnerZ, eRightInnerX, eSp.y, eRightInnerZ);

    // Bridge 2: TUNNEL_MAIN post-gap right wall -> TUNNEL_EXIT left wall (-rx, -rz)
    addBridgeWall(mPostInnerX, mPost.y, mPostInnerZ, eLeftInnerX, eSp.y, eLeftInnerZ);

    // Seamless textured asphalt floor apron sealing the entire Y-junction fork & covering concrete shoulder wedges
    interface FloorPt { x: number; y: number; z: number }
    const fYOffset = 0.058;
    const jPoly: FloorPt[] = [
      { x: mPre.x + mPre.rx * (TUNNEL_MAIN.halfW + 0.8), y: mPre.y + fYOffset, z: mPre.z + mPre.rz * (TUNNEL_MAIN.halfW + 0.8) },
      { x: eSp.x + eSp.rx * (TUNNEL_EXIT.halfW + 0.8) + eSp.tx * 5.0, y: eSp.y + fYOffset, z: eSp.z + eSp.rz * (TUNNEL_EXIT.halfW + 0.8) + eSp.tz * 5.0 },
      { x: eSp.x - eSp.rx * (TUNNEL_EXIT.halfW + 0.8) + eSp.tx * 5.0, y: eSp.y + fYOffset, z: eSp.z - eSp.rz * (TUNNEL_EXIT.halfW + 0.8) + eSp.tz * 5.0 },
      { x: mPost.x + mPost.rx * (TUNNEL_MAIN.halfW + 0.8), y: mPost.y + fYOffset, z: mPost.z + mPost.rz * (TUNNEL_MAIN.halfW + 0.8) },
      { x: mPost.x + mPost.rx * 4.2, y: mPost.y + fYOffset, z: mPost.z + mPost.rz * 4.2 },
      { x: mPre.x + mPre.rx * 4.2, y: mPre.y + fYOffset, z: mPre.z + mPre.rz * 4.2 },
    ];
    const fCentroid: FloorPt = {
      x: jPoly.reduce((acc, p) => acc + p.x, 0) / jPoly.length,
      y: jPoly.reduce((acc, p) => acc + p.y, 0) / jPoly.length,
      z: jPoly.reduce((acc, p) => acc + p.z, 0) / jPoly.length,
    };
    const jFloorPos: number[] = [];
    const jFloorUvs: number[] = [];
    const pushUpFloorTri = (a: FloorPt, b: FloorPt, c: FloorPt) => {
      const crossY = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z);
      const pts = crossY >= 0 ? [a, b, c] : [a, c, b];
      for (const p of pts) {
        jFloorPos.push(p.x, p.y, p.z);
        jFloorUvs.push(p.x / 14, p.z / 14);
      }
    };
    for (let i = 0; i < jPoly.length; i++) {
      pushUpFloorTri(fCentroid, jPoly[i], jPoly[(i + 1) % jPoly.length]);
    }
    const jFloorGeo = trackGeo(new THREE.BufferGeometry());
    jFloorGeo.setAttribute('position', new THREE.Float32BufferAttribute(jFloorPos, 3));
    jFloorGeo.setAttribute('uv', new THREE.Float32BufferAttribute(jFloorUvs, 2));
    jFloorGeo.computeVertexNormals();
    const jFloorMesh = new THREE.Mesh(jFloorGeo, tunnelFloorMat);
    jFloorMesh.receiveShadow = true;
    group.add(jFloorMesh);

    // Full ceiling + outer cap sealing the Y-junction trapezoid with generous overlap into both bores
    const c1x = mPre.x + mPre.rx * (TUNNEL_MAIN.halfW - 2.0) - mPre.tx * 2.0;
    const c1z = mPre.z + mPre.rz * (TUNNEL_MAIN.halfW - 2.0) - mPre.tz * 2.0;
    const c2x = mPost.x + mPost.rx * (TUNNEL_MAIN.halfW - 2.0) + mPost.tx * 2.0;
    const c2z = mPost.z + mPost.rz * (TUNNEL_MAIN.halfW - 2.0) + mPost.tz * 2.0;
    const c3x = eSp.x - eSp.rx * (TUNNEL_EXIT.halfW + 2.4) + eSp.tx * 2.5;
    const c3z = eSp.z - eSp.rz * (TUNNEL_EXIT.halfW + 2.4) + eSp.tz * 2.5;
    const c4x = eSp.x + eSp.rx * (TUNNEL_EXIT.halfW + 2.4) + eSp.tx * 2.5;
    const c4z = eSp.z + eSp.rz * (TUNNEL_EXIT.halfW + 2.4) + eSp.tz * 2.5;
    const yCeil = Math.min(mPre.y, mPost.y, eSp.y) + wallH;
    pushQ(
      c1x, yCeil, c1z,
      c4x, yCeil, c4z,
      c3x, yCeil, c3z,
      c2x, yCeil, c2z
    );
    pushQ(
      c1x, yCeil + 1.8, c1z,
      c2x, yCeil + 1.8, c2z,
      c3x, yCeil + 1.8, c3z,
      c4x, yCeil + 1.8, c4z
    );

    const jGeo = trackGeo(new THREE.BufferGeometry());
    jGeo.setAttribute('position', new THREE.Float32BufferAttribute(jVerts, 3));
    jGeo.computeVertexNormals();
    const jMesh = new THREE.Mesh(jGeo, darkTunnelDoubleMat);
    jMesh.receiveShadow = true;
    group.add(jMesh);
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
