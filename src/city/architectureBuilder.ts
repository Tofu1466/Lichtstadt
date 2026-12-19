import * as THREE from 'three';
import { createSeededRandom, pick, randRange } from './random';
import {
  CITY_BLOCKS,
  CITY_Y,
  CityBlockRect,
  HARBOR_DECK_D,
  HARBOR_DECK_W,
  HARBOR_DECK_Y,
  HARBOR_PIER_CENTER,
  IslandModel,
  LIGHTHOUSE_PARKING,
  LIGHTHOUSE_POS,
  LIGHTHOUSE_STREET_Z,
  LIGHTHOUSE_Y,
  MOUNTAIN_PEAK,
  ROUNDABOUT_CENTER,
  ROUNDABOUT_INNER_R,
  ROUNDABOUT_OUTER_R,
  SUMMIT_TURNAROUND_R,
  VILLAGE_CENTER_X,
  VILLAGE_ROAD_W,
  VILLAGE_Y,
} from './islandTerrain';
import { CityTextureAtlas } from './textures';
import { CityCollider, LightingMood } from './types';
import { createVolumetricConeMaterial } from './volumetricLight';

export interface ArchitectureBuildResult {
  group: THREE.Group;
  colliders: CityCollider[];
  updateLighting: (mood: LightingMood) => void;
  updateAnimation: (elapsed: number) => void;
  dispose: () => void;
}

function scaleBoxUVs(geo: THREE.BoxGeometry, w: number, h: number, d: number, tile = 16) {
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const scales: [number, number][] = [
    [Math.max(1, d / tile), Math.max(1, h / tile)],
    [Math.max(1, d / tile), Math.max(1, h / tile)],
    [Math.max(1, w / tile), Math.max(1, d / tile)],
    [Math.max(1, w / tile), Math.max(1, d / tile)],
    [Math.max(1, w / tile), Math.max(1, h / tile)],
    [Math.max(1, w / tile), Math.max(1, h / tile)],
  ];
  for (let face = 0; face < 6; face++) {
    const rx = Math.max(1, Math.round(scales[face][0]));
    const ry = Math.max(1, Math.round(scales[face][1]));
    for (let v = 0; v < 4; v++) {
      const idx = face * 4 + v;
      uv.setXY(idx, uv.getX(idx) * rx, uv.getY(idx) * ry);
    }
  }
  uv.needsUpdate = true;
}

function createGableRoofGeo(w: number, h: number, d: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-w * 0.5, 0);
  shape.lineTo(0, h);
  shape.lineTo(w * 0.5, 0);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: d,
    bevelEnabled: false,
  });
  geo.translate(0, 0, -d * 0.5);
  return geo;
}

/**
 * Extrudes a crisp raised sidewalk slab for a city block with rounded outer corners
 * AND exact circular arc cutouts flush around the central roundabout ring!
 */
function createSidewalkBlockGeo(block: CityBlockRect): THREE.BufferGeometry {
  const { minX, maxX, minZ, maxZ, roundaboutCorner } = block;
  const r = 4.2;
  const rcX = ROUNDABOUT_CENTER.x;
  const rcZ = ROUNDABOUT_CENTER.z;
  const cutR = ROUNDABOUT_OUTER_R + 0.1;

  // Map world (x, z) -> Shape (x, -z) so rotateX(-PI/2) puts geometry at EXACT (x, 0..depth, z)!
  const toPt = (x: number, z: number) => new THREE.Vector2(x, -z);
  const pts: THREE.Vector2[] = [];

  const pushArc = (cx: number, cz: number, rad: number, aStart: number, aEnd: number, segs = 10) => {
    for (let i = 0; i <= segs; i++) {
      const a = aStart + ((aEnd - aStart) * i) / segs;
      pts.push(toPt(cx + Math.cos(a) * rad, cz + Math.sin(a) * rad));
    }
  };

  // Walk perimeter in XZ clockwise: NW -> NE -> SE -> SW
  // 1. NW corner (left edge minX curving down-right to top edge minZ)
  if (roundaboutCorner === 'nw') {
    const dx = minX - rcX;
    const dz = minZ - rcZ;
    const dyX = Math.sqrt(Math.max(0, cutR * cutR - dx * dx));
    const dxZ = Math.sqrt(Math.max(0, cutR * cutR - dz * dz));
    const aStart = Math.atan2(dyX, dx);
    const aEnd = Math.atan2(dz, dxZ);
    pushArc(rcX, rcZ, cutR, aStart, aEnd, 16);
  } else {
    pushArc(minX + r, minZ + r, r, Math.PI, Math.PI * 1.5, 6);
  }

  // 2. NE corner (top edge minZ curving down-left to right edge maxX)
  if (roundaboutCorner === 'ne') {
    const dx = maxX - rcX;
    const dz = minZ - rcZ;
    const dyX = Math.sqrt(Math.max(0, cutR * cutR - dx * dx));
    const dxZ = Math.sqrt(Math.max(0, cutR * cutR - dz * dz));
    const aStart = Math.atan2(dz, -dxZ);
    const aEnd = Math.atan2(dyX, dx);
    pushArc(rcX, rcZ, cutR, aStart, aEnd, 16);
  } else {
    pushArc(maxX - r, minZ + r, r, Math.PI * 1.5, Math.PI * 2, 6);
  }

  // 3. SE corner (right edge maxX curving up-left to bottom edge maxZ)
  if (roundaboutCorner === 'se') {
    const dx = maxX - rcX;
    const dz = maxZ - rcZ;
    const dyX = Math.sqrt(Math.max(0, cutR * cutR - dx * dx));
    const dxZ = Math.sqrt(Math.max(0, cutR * cutR - dz * dz));
    const aStart = Math.atan2(-dyX, dx);
    const aEnd = Math.atan2(dz, -dxZ);
    pushArc(rcX, rcZ, cutR, aStart, aEnd, 16);
  } else {
    pushArc(maxX - r, maxZ - r, r, 0, Math.PI * 0.5, 6);
  }

  // 4. SW corner (bottom edge maxZ curving up-right to left edge minX)
  if (roundaboutCorner === 'sw') {
    const dx = minX - rcX;
    const dz = maxZ - rcZ;
    const dyX = Math.sqrt(Math.max(0, cutR * cutR - dx * dx));
    const dxZ = Math.sqrt(Math.max(0, cutR * cutR - dz * dz));
    const aStart = Math.atan2(dz, dxZ);
    const aEnd = Math.atan2(-dyX, dx);
    pushArc(rcX, rcZ, cutR, aStart, aEnd, 16);
  } else {
    pushArc(minX + r, maxZ - r, r, Math.PI * 0.5, Math.PI, 6);
  }

  const ordered = THREE.ShapeUtils.isClockWise(pts) ? pts.reverse() : pts;
  const shape = new THREE.Shape(ordered);
  const depth = 1.05;
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);

  // Tile top UVs nicely to realistic ~6m sidewalk paving scale
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, pos.getX(i) / 8, pos.getZ(i) / 8);
  }
  uv.needsUpdate = true;
  geo.translate(0, CITY_Y + 0.14 - depth, 0); // Top flush at CITY_Y + 0.14 (8cm above asphalt!)
  geo.computeVertexNormals();
  return geo;
}

export function buildIslandArchitecture(
  island: IslandModel,
  atlas: CityTextureAtlas,
  initialMood: LightingMood
): ArchitectureBuildResult {
  const rng = createSeededRandom(1337);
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

  // --- Shared PBR Materials ---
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

  const swTex = atlas.sidewalkMap.clone();
  swTex.repeat.set(1, 1);
  swTex.needsUpdate = true;
  disposables.push(swTex);

  const swRough = atlas.sidewalkRoughness.clone();
  swRough.repeat.set(1, 1);
  swRough.needsUpdate = true;
  disposables.push(swRough);

  const sidewalkMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: swTex,
      roughnessMap: swRough,
      roughness: 0.9,
      metalness: 0.04,
      color: 0x7b828e,
    })
  );

  const grassMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: atlas.grassMap,
      roughness: 0.96,
      metalness: 0.0,
      color: 0x5c7a60,
    })
  );

  const stoneBaseMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3b4049, roughness: 0.9, metalness: 0.06 })
  );
  const concreteMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x626872, roughness: 0.88, metalness: 0.05 })
  );
  const trimMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x252b36, roughness: 0.48, metalness: 0.55 })
  );
  const roofSlateMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x2c333f, roughness: 0.84, metalness: 0.14 })
  );
  const roofTileMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: atlas.roofTileMap,
      roughness: 0.88,
      metalness: 0.04,
      color: 0xc29e8c,
    })
  );
  const woodMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x6d4c37, roughness: 0.86, metalness: 0.02 })
  );
  const storefrontMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e222b,
      emissive: 0xc98744,
      emissiveMap: atlas.facades[1].emissiveMap,
      emissiveIntensity: initialMood.windowGlow * 0.52,
      roughness: 0.5,
      metalness: 0.2,
    })
  );
  const crownGlowMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffd2a0,
      transparent: true,
      opacity: Math.min(0.65, 0.12 + initialMood.windowGlow * 0.36),
    })
  );
  const beaconMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xff3b30 }));
  const lighthouseBeamMat = trackMat(
    createVolumetricConeMaterial({
      color: 0xffe6a8,
      opacity: initialMood.autoHeadlights ? 0.12 : 0.0,
      edgePower: 2.8,
      falloff: 2.4,
    })
  );
  const billboardMats = atlas.billboardMaps.map((tex) =>
    trackMat(
      new THREE.MeshStandardMaterial({
        map: tex,
        emissiveMap: tex,
        emissive: 0xffffff,
        emissiveIntensity: 0.3 + initialMood.windowGlow * 0.42,
        roughness: 0.3,
        metalness: 0.12,
      })
    )
  );

  const cityBarkMat = trackMat(new THREE.MeshStandardMaterial({ map: atlas.barkMap, roughness: 0.94 }));
  const cityLeafMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: atlas.broadleafClusterMap,
      alphaTest: 0.36,
      side: THREE.DoubleSide,
      roughness: 0.86,
    })
  );
  const sTrunkGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.22, 3.5, 6));
  sTrunkGeo.translate(0, 1.75, 0);
  const sCrownGeo = trackGeo(new THREE.PlaneGeometry(3.8, 3.8));

  const beaconMeshes: THREE.Mesh[] = [];
  const fountainRings: THREE.Mesh[] = [];
  const mooredBoats: THREE.Group[] = [];

  interface AnimatedCrane {
    baseZ: number;
    trolley: THREE.Group;
    cableL: THREE.Mesh;
    cableR: THREE.Mesh;
    spreader: THREE.Group;
    hangingCargo: THREE.Mesh;
    quayExportSlot: THREE.Mesh;
    quayImportSlot: THREE.Mesh;
    importMat: THREE.Material;
    exportMat: THREE.Material;
  }
  interface ActiveShip {
    group: THREE.Group;
    wake: THREE.Mesh;
    activeSlot: THREE.Mesh;
    craneIdx: number;
    startX: number;
    dockX: number;
    endX: number;
    z: number;
    phase: number;
    cycleDur: number;
    dir: 1 | -1;
  }
  const animatedCranes: AnimatedCrane[] = [];
  const activeShips: ActiveShip[] = [];

  const createSignTexture = (text: string, bg: string, fg: string, accent: string) => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, 256, 64);
      ctx.fillStyle = accent;
      ctx.fillRect(0, 0, 256, 8);
      ctx.fillRect(0, 56, 256, 8);
      ctx.fillStyle = fg;
      ctx.font = 'bold 30px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 128, 33);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    disposables.push(tex);
    return tex;
  };

  const createGasPylonTexture = (accent: string) => {
    const canvas = document.createElement('canvas');
    canvas.width = 192;
    canvas.height = 440;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#0f1a28';
      ctx.fillRect(0, 0, 192, 440);
      ctx.fillStyle = accent;
      ctx.fillRect(0, 0, 192, 42);
      ctx.fillRect(0, 404, 192, 36);

      ctx.fillStyle = '#eef6ff';
      ctx.font = 'bold 24px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('TANKSTELLE', 96, 22);

      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(18, 72, 156, 2);

      const fuels: Array<[string, string, string]> = [
        ['SUPER', '1.79', '#ffd166'],
        ['E10', '1.73', '#6ce5b1'],
        ['DIESEL', '1.65', '#8cc8ff'],
      ];
      fuels.forEach(([name, price, col], idx) => {
        const y = 114 + idx * 90;
        ctx.fillStyle = '#17283b';
        ctx.fillRect(16, y - 30, 160, 68);
        ctx.fillStyle = '#b9c9da';
        ctx.font = 'bold 17px sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(name, 26, y - 6);
        ctx.fillStyle = col;
        ctx.font = 'bold 28px monospace';
        ctx.textAlign = 'right';
        ctx.fillText(price, 166, y + 14);
      });

      ctx.fillStyle = '#0f1a28';
      ctx.font = 'bold 16px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('24h GEÖFFNET', 96, 422);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    disposables.push(tex);
    return tex;
  };

  const shopDefs: Array<{ label: string; bg: string; awning: number }> = [
    { label: 'CAFÉ', bg: '#2c1e16', awning: 0x9b392c },
    { label: 'BÄCKEREI', bg: '#382515', awning: 0xc2812b },
    { label: 'MARKT', bg: '#133128', awning: 0x1f6e52 },
    { label: 'BOUTIQUE', bg: '#291e34', awning: 0x6f437e },
    { label: 'BISTRO', bg: '#18283d', awning: 0x26598a },
    { label: 'APOTHEKE', bg: '#172e28', awning: 0x22705a },
  ];
  const shopSignMats = shopDefs.map((s) => {
    const tex = createSignTexture(s.label, s.bg, '#f5efe6', '#d9a452');
    return trackMat(
      new THREE.MeshStandardMaterial({
        map: tex,
        emissiveMap: tex,
        emissive: 0xffffff,
        emissiveIntensity: 0.25 + initialMood.windowGlow * 0.45,
        roughness: 0.35,
        metalness: 0.08,
      })
    );
  });
  const awningMats = shopDefs.map((s) =>
    trackMat(new THREE.MeshStandardMaterial({ color: s.awning, roughness: 0.85, metalness: 0.04 }))
  );

  const registerBoxCollider = (cx: number, cz: number, w: number, d: number, rotY: number, kind: CityCollider['kind']) => {
    const c = Math.abs(Math.cos(rotY));
    const s = Math.abs(Math.sin(rotY));
    const ex = w * 0.5 * c + d * 0.5 * s + 0.35;
    const ez = w * 0.5 * s + d * 0.5 * c + 0.35;
    colliders.push({
      minX: cx - ex,
      maxX: cx + ex,
      minZ: cz - ez,
      maxZ: cz + ez,
      cx,
      cz,
      halfW: w * 0.5 + 0.35,
      halfD: d * 0.5 + 0.35,
      rotY,
      kind,
    });
  };

  const addSidewalkTree = (tx: number, tz: number, baseY = CITY_Y + 0.14, sc = 1.0) => {
    const tGroup = new THREE.Group();
    tGroup.position.set(tx, baseY, tz);
    tGroup.scale.setScalar(sc);
    const trunk = new THREE.Mesh(sTrunkGeo, cityBarkMat);
    trunk.castShadow = true;
    tGroup.add(trunk);
    for (let k = 0; k < 3; k++) {
      const card = new THREE.Mesh(sCrownGeo, cityLeafMat);
      card.position.y = 4.1 + (k === 2 ? 0.55 : 0);
      card.rotation.y = (k / 3) * Math.PI + rng() * 0.4;
      card.rotation.x = k === 2 ? Math.PI * 0.36 : 0.12;
      card.castShadow = true;
      tGroup.add(card);
    }
    group.add(tGroup);
  };

  /** Sculpted multi-part downtown tower with vertical fins, storefront podium & stepped crown */
  const addSculptedTower = (
    x: number,
    z: number,
    w: number,
    d: number,
    h: number,
    rotY: number,
    facadeIdx: number,
    baseY = CITY_Y + 0.14
  ) => {
    const g = new THREE.Group();
    g.position.set(x, baseY, z);
    g.rotation.y = rotY;

    const fMat = facadeMaterials[facadeIdx % facadeMaterials.length];

    const skirt = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w + 0.8, 3.2, d + 0.8)), stoneBaseMat);
    skirt.position.y = -1.5;
    g.add(skirt);

    const podH = randRange(rng, 5.2, 7.2);
    const pod = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w + 0.9, podH, d + 0.9)), trimMat);
    pod.position.y = podH * 0.5;
    pod.castShadow = true;
    pod.receiveShadow = true;
    g.add(pod);

    const sf = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w + 1.08, 2.2, d + 1.08)), storefrontMat);
    sf.position.y = 1.9;
    g.add(sf);

    const awning = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w + 2.2, 0.26, d + 2.2)), roofSlateMat);
    awning.position.y = 4.0;
    awning.castShadow = true;
    g.add(awning);

    const shaftH = h - podH;
    const shaftGeo = trackGeo(new THREE.BoxGeometry(w, shaftH, d));
    scaleBoxUVs(shaftGeo, w, shaftH, d, 16);
    const shaft = new THREE.Mesh(shaftGeo, fMat);
    shaft.position.y = podH + shaftH * 0.5;
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    g.add(shaft);

    // 3D architectural fins
    const finGeo = trackGeo(new THREE.BoxGeometry(0.48, shaftH + 0.4, 0.55));
    const finCount = Math.max(2, Math.floor(w / 5.5));
    for (let i = 0; i <= finCount; i++) {
      const fx = -w * 0.5 + (i / finCount) * w;
      const f1 = new THREE.Mesh(finGeo, trimMat);
      f1.position.set(fx, podH + shaftH * 0.5, d * 0.5 + 0.16);
      const f2 = new THREE.Mesh(finGeo, trimMat);
      f2.position.set(fx, podH + shaftH * 0.5, -d * 0.5 - 0.16);
      g.add(f1, f2);
    }

    const cap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w + 1.15, 0.95, d + 1.15)), roofSlateMat);
    cap.position.y = h + 0.46;
    g.add(cap);

    let topY = h + 0.92;
    const crownW = w * randRange(rng, 0.58, 0.74);
    const crownD = d * randRange(rng, 0.58, 0.74);
    const crownH = randRange(rng, 6.5, 13.5);
    const crownGeo = trackGeo(new THREE.BoxGeometry(crownW, crownH, crownD));
    scaleBoxUVs(crownGeo, crownW, crownH, crownD, 14);
    const crown = new THREE.Mesh(crownGeo, fMat);
    crown.position.y = topY + crownH * 0.5;
    crown.castShadow = true;
    g.add(crown);

    const glowBand = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(crownW + 0.45, 0.58, crownD + 0.45)),
      crownGlowMat
    );
    glowBand.position.y = topY + crownH - 0.62;
    g.add(glowBand);
    topY += crownH;

    if (h > 44) {
      const spire = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.11, 0.28, 11, 7)), trimMat);
      spire.position.y = topY + 5.5;
      g.add(spire);
      const beacon = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.42, 8, 8)), beaconMat);
      beacon.position.y = topY + 11.2;
      g.add(beacon);
      beaconMeshes.push(beacon);
    }

    if (rng() < 0.36 && w > 12) {
      const bb = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(Math.min(w * 0.7, 9.8), 4.2, 0.38)),
        pick(rng, billboardMats)
      );
      bb.position.set(0, podH + 4.0, d * 0.5 + 0.55);
      g.add(bb);
    }

    // Ground-floor retail shop awning & illuminated German shop sign
    if (w > 11) {
      const shopIdx = Math.floor(rng() * shopDefs.length);
      const sideSign = rng() < 0.5 ? 1 : -1;
      const shopAwning = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(w * 0.72, 0.48, 2.2)),
        awningMats[shopIdx]
      );
      shopAwning.position.set(0, 3.65, sideSign * (d * 0.5 + 1.05));
      shopAwning.rotation.x = sideSign * 0.28;
      shopAwning.castShadow = true;
      g.add(shopAwning);

      const signBoard = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(Math.min(w * 0.58, 7.6), 1.35, 0.24)),
        shopSignMats[shopIdx]
      );
      signBoard.position.set(0, 4.95, sideSign * (d * 0.5 + 0.62));
      if (sideSign < 0) signBoard.rotation.y = Math.PI;
      g.add(signBoard);
    }

    // Rooftop HVAC & parapet details for richer city skyline silhouette
    const hvac = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(crownW * 0.32, 1.35, crownD * 0.28)),
      concreteMat
    );
    hvac.position.set(crownW * 0.16, topY + 0.68, -crownD * 0.12);
    g.add(hvac);

    group.add(g);
    registerBoxCollider(x, z, w + 0.85, d + 0.85, rotY, 'building');
  };

  /** Multi-part urban townhouse / apartment block with balconies & pitched gable roof */
  const addTownhouse = (
    x: number,
    z: number,
    w: number,
    d: number,
    h: number,
    rotY: number,
    facadeIdx: number,
    useTileRoof: boolean,
    baseYOverride?: number
  ) => {
    const rawH = island.terrainHeightAt(x, z);
    if (baseYOverride === undefined) {
      if (rawH < 3.9) return;
      if (island.getTerrainNormal(x, z).y < 0.86) return;
    }
    const baseY = baseYOverride ?? rawH;
    const g = new THREE.Group();
    g.position.set(x, baseY, z);
    g.rotation.y = rotY;

    const fMat = facadeMaterials[facadeIdx % facadeMaterials.length];

    const skirtH = baseYOverride !== undefined ? 1.8 : 6.0;
    const skirt = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w + 0.5, skirtH, d + 0.5)), stoneBaseMat);
    skirt.position.y = -skirtH * 0.5 + 0.08;
    g.add(skirt);

    const plinthH = 3.0;
    const plinth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w + 0.4, plinthH, d + 0.4)), concreteMat);
    plinth.position.y = plinthH * 0.5;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    g.add(plinth);

    const bodyH = h - plinthH;
    const bodyGeo = trackGeo(new THREE.BoxGeometry(w, bodyH, d));
    scaleBoxUVs(bodyGeo, w, bodyH, d, 11);
    const body = new THREE.Mesh(bodyGeo, fMat);
    body.position.y = plinthH + bodyH * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    const floors = Math.max(1, Math.floor(bodyH / 3.8));
    const balSlabGeo = trackGeo(new THREE.BoxGeometry(w * 0.34, 0.22, 1.2));
    const balRailGeo = trackGeo(new THREE.BoxGeometry(w * 0.34, 0.78, 0.1));
    for (let fl = 0; fl < Math.min(floors, 3); fl++) {
      const by = plinthH + 0.35 + fl * 3.8;
      if (by > h - 1.5) break;
      for (const sideZ of [-1, 1]) {
        const bx = (fl % 2 === 0 ? -1 : 1) * w * 0.2;
        const slab = new THREE.Mesh(balSlabGeo, concreteMat);
        slab.position.set(bx, by, sideZ * (d * 0.5 + 0.58));
        const rail = new THREE.Mesh(balRailGeo, trimMat);
        rail.position.set(bx, by + 0.46, sideZ * (d * 0.5 + 1.12));
        g.add(slab, rail);
      }
    }

    const eave = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w + 1.25, 0.42, d + 1.25)), trimMat);
    eave.position.y = h + 0.14;
    g.add(eave);

    const roofH = Math.min(5.2, w * 0.28);
    const roof = new THREE.Mesh(
      trackGeo(createGableRoofGeo(w + 1.4, roofH, d + 1.4)),
      useTileRoof ? roofTileMat : roofSlateMat
    );
    roof.position.y = h + 0.34;
    roof.castShadow = true;
    roof.receiveShadow = true;
    g.add(roof);

    const chim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.75, 1.9, 0.75)), stoneBaseMat);
    chim.position.set(w * 0.22, h + roofH * 0.6, -d * 0.22);
    g.add(chim);

    group.add(g);
    registerBoxCollider(x, z, w + 0.5, d + 0.5, rotY, 'building');
  };

  // --- 1. 16 EXTRUDED RAISED CITY SIDEWALK BLOCKS (DENSE OLD-CITY FEEL!) ---
  const isClearOfRoundabout = (x: number, z: number, hw: number, hd: number): boolean => {
    const cx = THREE.MathUtils.clamp(ROUNDABOUT_CENTER.x, x - hw, x + hw);
    const cz = THREE.MathUtils.clamp(ROUNDABOUT_CENTER.z, z - hd, z + hd);
    return Math.hypot(cx - ROUNDABOUT_CENTER.x, cz - ROUNDABOUT_CENTER.z) > ROUNDABOUT_OUTER_R + 4.8;
  };

  for (const block of CITY_BLOCKS) {
    const swGeo = trackGeo(createSidewalkBlockGeo(block));
    const swMesh = new THREE.Mesh(swGeo, sidewalkMat);
    swMesh.receiveShadow = true;
    group.add(swMesh);

    const bw = block.maxX - block.minX;
    const bd = block.maxZ - block.minZ;
    const bcx = (block.minX + block.maxX) * 0.5;
    const bcz = (block.minZ + block.maxZ) * 0.5;

    // Dedicated drivable Garage / Workshop block (col 1, row 3)
    if (block.col === 1 && block.row === 3) {
      const baseY = CITY_Y + 0.14;
      const gGroup = new THREE.Group();
      gGroup.position.set(bcx, baseY, bcz);

      // Clean paved forecourt & amber service bay outline
      const apron = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(bw - 4, 0.08, bd - 4)), concreteMat);
      apron.position.y = 0.04;
      apron.receiveShadow = true;
      gGroup.add(apron);

      const bayPaintMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xe6a635 }));
      for (const sx of [-11.5, 11.5]) {
        const line = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.45, 0.06, 16)), bayPaintMat);
        line.position.set(sx, 0.09, 6);
        gGroup.add(line);
      }
      const frontLine = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(23.5, 0.06, 0.45)), bayPaintMat);
      frontLine.position.set(0, 0.09, 14);
      gGroup.add(frontLine);

      // Open-bay steel garage hall positioned along the north edge so the front apron is fully drivable
      const hallW = 30;
      const hallD = 15;
      const hallH = 8.4;
      const hallZ = -13;
      const hallWallMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x363d48, roughness: 0.72, metalness: 0.25 }));
      const roofTrimMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xd98a1f, roughness: 0.52, metalness: 0.2 }));

      const backWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(hallW, hallH, 1.2)), hallWallMat);
      backWall.position.set(0, hallH * 0.5, hallZ - hallD * 0.5);
      backWall.castShadow = true;
      backWall.receiveShadow = true;
      const sideL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.2, hallH, hallD)), hallWallMat);
      sideL.position.set(-hallW * 0.5, hallH * 0.5, hallZ);
      sideL.castShadow = true;
      const sideR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.2, hallH, hallD)), hallWallMat);
      sideR.position.set(hallW * 0.5, hallH * 0.5, hallZ);
      sideR.castShadow = true;
      const hallRoof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(hallW + 2.2, 0.9, hallD + 4.5)), roofSlateMat);
      hallRoof.position.set(0, hallH + 0.45, hallZ + 1.2);
      hallRoof.castShadow = true;
      const fascia = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(hallW + 2.4, 1.2, 0.55)), roofTrimMat);
      fascia.position.set(0, hallH + 0.2, hallZ + hallD * 0.5 + 3.4);

      const garageSignTex = createSignTexture('WERKSTATT', '#1c2029', '#ffd166', '#e08b26');
      const garageSignMat = trackMat(
        new THREE.MeshStandardMaterial({
          map: garageSignTex,
          emissiveMap: garageSignTex,
          emissive: 0xffffff,
          emissiveIntensity: 0.45 + initialMood.windowGlow * 0.55,
          roughness: 0.3,
        })
      );
      shopSignMats.push(garageSignMat);
      const gSign = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(13.5, 2.3, 0.38)), garageSignMat);
      gSign.position.set(0, hallH + 2.1, hallZ + hallD * 0.5 + 3.4);

      // Steel 2-post car lift silhouette inside the bay
      const liftMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x2663a8, roughness: 0.45, metalness: 0.6 }));
      for (const lx of [-6.5, -1.5, 5.5, 10.5]) {
        const post = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.45, 4.4, 0.45)), liftMat);
        post.position.set(lx, 2.2, hallZ - 2.0);
        gGroup.add(post);
      }

      // Warm interior ceiling strip lights
      const bayLightMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffe4b5 }));
      for (const lx of [-8, 0, 8]) {
        const strip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.5, 0.16, 0.8)), bayLightMat);
        strip.position.set(lx, hallH - 0.15, hallZ);
        gGroup.add(strip);
      }

      gGroup.add(backWall, sideL, sideR, hallRoof, fascia, gSign);
      group.add(gGroup);

      // Colliders only on walls, leaving the entire front apron & drive-in bay open!
      registerBoxCollider(bcx, bcz + hallZ - hallD * 0.5, hallW, 1.4, 0, 'building');
      registerBoxCollider(bcx - hallW * 0.5, bcz + hallZ, 1.4, hallD, 0, 'building');
      registerBoxCollider(bcx + hallW * 0.5, bcz + hallZ, 1.4, hallD, 0, 'building');
      addSidewalkTree(bcx - 22, bcz + 18, baseY, 0.9);
      addSidewalkTree(bcx + 22, bcz + 18, baseY, 0.9);
      continue;
    }

    // Dedicated drive-through Gas Station blocks: col 0 row 3 (Tankstelle Süd) & col 3 row 0 (Tankstelle Nord)
    if ((block.col === 0 && block.row === 3) || (block.col === 3 && block.row === 0)) {
      const isNorth = block.row === 0;
      const baseY = CITY_Y + 0.14;
      const stGroup = new THREE.Group();
      stGroup.position.set(bcx, baseY, bcz);
      if (isNorth) stGroup.rotation.y = Math.PI;

      const apron = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(bw - 4, 0.08, bd - 4)), concreteMat);
      apron.position.y = 0.04;
      apron.receiveShadow = true;
      stGroup.add(apron);

      const canopyAccent = trackMat(
        new THREE.MeshStandardMaterial({ color: isNorth ? 0x1e6b5e : 0x1d5b96, roughness: 0.42, metalness: 0.25 })
      );
      const canopyWhite = trackMat(
        new THREE.MeshStandardMaterial({ color: 0xe6eaf0, roughness: 0.5, metalness: 0.15 })
      );

      // Drive-through canopy (tall clearance = 6.2 m, wide lanes between pillars!)
      const canW = 28;
      const canD = 18;
      const canY = 6.4;
      const canopy = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(canW, 1.15, canD)), canopyWhite);
      canopy.position.set(0, canY, 4);
      canopy.castShadow = true;
      canopy.receiveShadow = true;
      const stripe = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(canW + 0.3, 0.65, canD + 0.3)), canopyAccent);
      stripe.position.set(0, canY + 0.22, 4);
      stGroup.add(canopy, stripe);

      // Canopy downlights
      const downMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xfff0d4 }));
      for (const lx of [-8, 0, 8]) {
        const panel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.2, 0.1, 1.4)), downMat);
        panel.position.set(lx, canY - 0.6, 4);
        stGroup.add(panel);
      }

      // 2 fuel pump islands positioned symmetrically with generous drive-through lanes
      const islandMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x515966, roughness: 0.85 }));
      const pumpMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xd9dce2, roughness: 0.42, metalness: 0.3 }));
      for (const ix of [-8.0, 8.0]) {
        const isl = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.2, 0.28, 7.6)), islandMat);
        isl.position.set(ix, 0.14, 4);
        const p1 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.1, 2.0, 0.9)), pumpMat);
        p1.position.set(ix, 1.25, 2.2);
        const p2 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.1, 2.0, 0.9)), pumpMat);
        p2.position.set(ix, 1.25, 5.8);
        const colL = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.28, 0.32, canY - 0.4, 8)), canopyWhite);
        colL.position.set(ix, (canY - 0.4) * 0.5, 4);
        stGroup.add(isl, p1, p2, colL);

        const worldIx = isNorth ? bcx - ix : bcx + ix;
        const worldIz = isNorth ? bcz - 4 : bcz + 4;
        registerBoxCollider(worldIx, worldIz, 2.4, 7.8, 0, 'container');
      }

      // Small convenience shop at the back edge of the block
      const shopZ = -16;
      const shopBody = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(22, 4.6, 9.5)), concreteMat);
      shopBody.position.set(0, 2.3, shopZ);
      shopBody.castShadow = true;
      const shopWin = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(18, 2.4, 0.28)), storefrontMat);
      shopWin.position.set(0, 1.9, shopZ + 4.8);
      const shopRoof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(23.2, 0.55, 10.6)), canopyAccent);
      shopRoof.position.set(0, 4.8, shopZ);
      stGroup.add(shopBody, shopWin, shopRoof);
      registerBoxCollider(bcx, isNorth ? bcz - shopZ : bcz + shopZ, 22.4, 9.8, 0, 'building');

      // Illuminated upright Tankstelle & Price Pylon at corner (1:1 portrait texture aspect!)
      const pylonAccentHex = isNorth ? '#22a38a' : '#2f82d1';
      const tankSignTex = createGasPylonTexture(pylonAccentHex);
      const tankSignMat = trackMat(
        new THREE.MeshStandardMaterial({
          map: tankSignTex,
          emissiveMap: tankSignTex,
          emissive: 0xffffff,
          emissiveIntensity: 0.42 + initialMood.windowGlow * 0.55,
          roughness: 0.28,
        })
      );
      const pylonSideMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: isNorth ? 0x185c52 : 0x1e4d7a,
          roughness: 0.38,
          metalness: 0.42,
        })
      );
      shopSignMats.push(tankSignMat);
      const pylon = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.4, 7.8, 0.9)), [
        pylonSideMat,
        pylonSideMat,
        pylonSideMat,
        pylonSideMat,
        tankSignMat,
        tankSignMat,
      ]);
      pylon.position.set(17.5, 3.9, 15.5);
      pylon.castShadow = true;
      stGroup.add(pylon);
      registerBoxCollider(bcx + (isNorth ? -17.5 : 17.5), bcz + (isNorth ? -15.5 : 15.5), 3.6, 1.1, 0, 'pylon');

      group.add(stGroup);
      continue;
    }

    // One crisp manicured green urban park block (col 0, row 1) for charming contrast
    if (block.col === 0 && block.row === 1) {
      const lawn = new THREE.Mesh(
        trackGeo(new THREE.PlaneGeometry(bw - 7.5, bd - 7.5)),
        grassMat
      );
      lawn.rotation.x = -Math.PI / 2;
      lawn.position.set(bcx, CITY_Y + 0.16, bcz);
      lawn.receiveShadow = true;
      group.add(lawn);

      // Ring of broadleaf park trees
      for (let tx = block.minX + 10; tx <= block.maxX - 10; tx += 19) {
        for (let tz = block.minZ + 12; tz <= block.maxZ - 12; tz += 22) {
          addSidewalkTree(tx, tz, CITY_Y + 0.16, randRange(rng, 0.95, 1.3));
        }
      }
      continue;
    }

    // Tightly packed street-canyon skyscrapers & apartments filling every block!
    const isDowntownCore = block.col === 1 || block.col === 2;
    const pad = 4.2; // crisp narrow sidewalk promenade right next to road curb!
    const innerW = bw - pad * 2;
    const innerD = bd - pad * 2;
    const cols = 2;
    const rows = innerD > 72 ? 3 : 2;
    const cellW = innerW / cols;
    const cellD = innerD / rows;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const px = block.minX + pad + cellW * (c + 0.5);
        const pz = block.minZ + pad + cellD * (r + 0.5);
        const bW = Math.max(12, cellW - randRange(rng, 4.2, 6.2));
        const bD = Math.max(12, cellD - randRange(rng, 4.2, 6.2));

        // Skip slot if its footprint would intrude into the curved roundabout plaza!
        if (!isClearOfRoundabout(px, pz, bW * 0.5, bD * 0.5)) {
          // Place a graceful corner plaza tree instead of cutting into the roundabout!
          const distR = Math.hypot(px - ROUNDABOUT_CENTER.x, pz - ROUNDABOUT_CENTER.z);
          if (distR > ROUNDABOUT_OUTER_R + 6.5) {
            addSidewalkTree(px, pz, CITY_Y + 0.14, 1.05);
          }
          continue;
        }

        const heightBias = isDowntownCore ? randRange(rng, 34, 62) : randRange(rng, 16, 36);
        const isTower = isDowntownCore ? rng() < 0.85 : rng() < 0.45;
        if (isTower) {
          addSculptedTower(
            px,
            pz,
            bW,
            bD,
            heightBias,
            0,
            pick(rng, [0, 2, 4])
          );
        } else {
          addTownhouse(
            px,
            pz,
            bW,
            bD,
            randRange(rng, 13, 22),
            0,
            pick(rng, [1, 3]),
            rng() < 0.72,
            CITY_Y + 0.14
          );
        }
      }
    }

    // Neat sidewalk street trees framing the block corners away from roundabout
    const treeCorners: [number, number][] = [
      [block.minX + 2.4, block.minZ + 12],
      [block.maxX - 2.4, block.maxZ - 12],
    ];
    for (const [tx, tz] of treeCorners) {
      if (Math.hypot(tx - ROUNDABOUT_CENTER.x, tz - ROUNDABOUT_CENTER.z) > ROUNDABOUT_OUTER_R + 4.5) {
        addSidewalkTree(tx, tz, CITY_Y + 0.14, randRange(rng, 0.82, 0.98));
      }
    }
  }

  // --- 2. CENTRAL ROUNDABOUT ISLAND & ILLUMINATED FOUNTAIN ---
  {
    const rx = ROUNDABOUT_CENTER.x;
    const rz = ROUNDABOUT_CENTER.z;
    const ry = CITY_Y;

    const curbGeo = trackGeo(new THREE.CylinderGeometry(ROUNDABOUT_INNER_R, ROUNDABOUT_INNER_R + 0.55, 0.42, 40));
    const curb = new THREE.Mesh(curbGeo, concreteMat);
    curb.position.set(rx, ry + 0.21, rz);
    curb.receiveShadow = true;
    curb.castShadow = true;
    group.add(curb);

    const lawnGeo = trackGeo(new THREE.CylinderGeometry(ROUNDABOUT_INNER_R - 0.65, ROUNDABOUT_INNER_R - 0.65, 0.08, 36));
    const lawn = new THREE.Mesh(lawnGeo, grassMat);
    lawn.position.set(rx, ry + 0.43, rz);
    lawn.receiveShadow = true;
    group.add(lawn);

    const basin = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(5.1, 5.6, 0.9, 28)),
      stoneBaseMat
    );
    basin.position.set(rx, ry + 0.85, rz);
    basin.castShadow = true;
    basin.receiveShadow = true;
    group.add(basin);

    const waterMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x2b7a9e,
        emissive: 0x165370,
        emissiveIntensity: 0.38 + initialMood.windowGlow * 0.42,
        roughness: 0.08,
        metalness: 0.1,
        clearcoat: 1.0,
      })
    );
    const water = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(4.5, 4.5, 0.16, 24)),
      waterMat
    );
    water.position.set(rx, ry + 1.25, rz);
    group.add(water);

    const spout = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.42, 0.88, 2.5, 14)),
      stoneBaseMat
    );
    spout.position.set(rx, ry + 2.15, rz);
    group.add(spout);

    const ringMat = trackMat(
      new THREE.MeshBasicMaterial({ color: 0x8be2ff, transparent: true, opacity: 0.55 })
    );
    const ring = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(2.0, 0.09, 8, 24)), ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(rx, ry + 1.36, rz);
    group.add(ring);
    fountainRings.push(ring);

    colliders.push({
      minX: rx - ROUNDABOUT_INNER_R,
      maxX: rx + ROUNDABOUT_INNER_R,
      minZ: rz - ROUNDABOUT_INNER_R,
      maxZ: rz + ROUNDABOUT_INNER_R,
      cx: rx,
      cz: rz,
      radius: ROUNDABOUT_INNER_R,
      kind: 'fountain',
    });
  }

  // --- 3. Expanded Harbor Container Terminal, Warehouses, Cranes, Curbs & Moored Boats ---
  {
    const hx = HARBOR_PIER_CENTER.x;
    const hz = HARBOR_PIER_CENTER.z;
    const dy = HARBOR_DECK_Y;
    const halfW = HARBOR_DECK_W * 0.5;
    const halfD = HARBOR_DECK_D * 0.5;

    // Solid concrete wharf deck (top flush at HARBOR_DECK_Y)
    const deckMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: atlas.asphaltMap,
        roughness: 0.88,
        metalness: 0.06,
        color: 0x676e78,
      })
    );
    const deck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(HARBOR_DECK_W, 8.6, HARBOR_DECK_D)), deckMat);
    deck.position.set(hx, dy - 4.3, hz);
    deck.receiveShadow = true;
    deck.castShadow = true;
    group.add(deck);

    // Concrete sea-wall coping band around the water perimeter
    const copingH = 0.6;
    const copingThick = 1.2;
    const addSeaWallEdge = (ex: number, ez: number, w: number, d: number) => {
      const curb = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, copingH, d)), stoneBaseMat);
      curb.position.set(ex, dy + copingH * 0.5, ez);
      curb.receiveShadow = true;
      curb.castShadow = true;
      group.add(curb);
      registerBoxCollider(ex, ez, w, d, 0, 'container');
    };
    // West, South & East sea-wall edges keep the car safely on the pier
    addSeaWallEdge(hx - halfW + copingThick * 0.5, hz, copingThick, HARBOR_DECK_D);
    addSeaWallEdge(hx, hz + halfD - copingThick * 0.5, HARBOR_DECK_W, copingThick);
    addSeaWallEdge(hx + halfW - copingThick * 0.5, hz, copingThick, HARBOR_DECK_D);

    // Cast-iron mooring bollards along the south and east quays
    const bollardGeo = trackGeo(new THREE.CylinderGeometry(0.32, 0.42, 0.9, 8));
    const bollardCapGeo = trackGeo(new THREE.CylinderGeometry(0.46, 0.46, 0.2, 8));
    const addBollard = (bx: number, bz: number) => {
      const b = new THREE.Mesh(bollardGeo, trimMat);
      b.position.set(bx, dy + 0.45, bz);
      const cap = new THREE.Mesh(bollardCapGeo, trimMat);
      cap.position.set(bx, dy + 0.92, bz);
      group.add(b, cap);
    };
    for (let bx = hx - halfW + 10; bx <= hx + halfW - 10; bx += 20) {
      addBollard(bx, hz + halfD - 2.4);
    }
    for (let bz = hz - halfD + 16; bz <= hz + halfD - 16; bz += 22) {
      addBollard(hx + halfW - 2.4, bz);
      addBollard(hx - halfW + 2.4, bz);
    }

    // Two corrugated harbor warehouses along the west side
    const warehouseMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x77808b, roughness: 0.78, metalness: 0.22 })
    );
    const doorMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x2f3640, roughness: 0.6, metalness: 0.4 })
    );
    const addWarehouse = (wx: number, wz: number, ww: number, wd: number, wh: number) => {
      const wg = new THREE.Group();
      wg.position.set(wx, dy, wz);
      const body = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(ww, wh, wd)), warehouseMat);
      body.position.y = wh * 0.5;
      body.castShadow = true;
      body.receiveShadow = true;
      wg.add(body);
      const plinth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(ww + 0.6, 1.0, wd + 0.6)), stoneBaseMat);
      plinth.position.y = 0.5;
      wg.add(plinth);
      const roof = new THREE.Mesh(
        trackGeo(createGableRoofGeo(ww + 1.4, 3.0, wd + 1.4)),
        roofSlateMat
      );
      roof.position.y = wh;
      roof.castShadow = true;
      wg.add(roof);
      // Roll-up cargo doors facing the central driving apron (+X)
      for (const dz of [-wd * 0.26, wd * 0.26]) {
        const door = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 4.4, 5.2)), doorMat);
        door.position.set(ww * 0.5 + 0.08, 2.2, dz);
        wg.add(door);
      }
      group.add(wg);
      registerBoxCollider(wx, wz, ww + 0.5, wd + 0.5, 0, 'building');
    };
    addWarehouse(hx - 40, hz - 22, 22, 32, 8.2);
    addWarehouse(hx - 40, hz + 24, 22, 30, 7.6);

    // Colorful stacked shipping containers on the east side
    const containerPalette = [0x9e342c, 0x225a7a, 0xc88a24, 0x2a6953, 0x5c4775, 0xb8522a];
    const containerMats = containerPalette.map((col) =>
      trackMat(new THREE.MeshStandardMaterial({ color: col, roughness: 0.72, metalness: 0.28 }))
    );
    const cGeo = trackGeo(new THREE.BoxGeometry(2.8, 2.8, 10.6));
    const stackSpots: Array<[number, number, number]> = [
      [hx + 28, hz - 26, 2],
      [hx + 32, hz - 26, 1],
      [hx + 36, hz - 26, 3],
      [hx + 28, hz - 12, 1],
      [hx + 32, hz - 12, 2],
      [hx + 36, hz - 12, 2],
      [hx + 28, hz + 8, 2],
      [hx + 32, hz + 8, 3],
      [hx + 36, hz + 8, 1],
      [hx + 45, hz - 18, 2],
      [hx + 45, hz + 6, 2],
    ];
    stackSpots.forEach(([cx, cz, levels], idx) => {
      for (let lv = 0; lv < levels; lv++) {
        const cm = new THREE.Mesh(cGeo, containerMats[(idx + lv * 2) % containerMats.length]);
        cm.position.set(cx, dy + 1.4 + lv * 2.84, cz);
        cm.castShadow = true;
        cm.receiveShadow = true;
        group.add(cm);
      }
      registerBoxCollider(cx, cz, 3.0, 10.8, 0, 'container');
    });

    // Harbor delivery lane & loading apron markings
    const lanePaintMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xe2b13c,
        transparent: true,
        opacity: 0.78,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      })
    );
    for (let zOff = -36; zOff <= 32; zOff += 14) {
      const mark = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(18, 0.45)), lanePaintMat);
      mark.rotation.x = -Math.PI / 2;
      mark.position.set(hx + 2, dy + 0.04, hz + zOff);
      group.add(mark);
    }
    for (const sideX of [-18, 18]) {
      const truckLine = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.42, 82)), lanePaintMat);
      truckLine.rotation.x = -Math.PI / 2;
      truckLine.position.set(hx + sideX, dy + 0.04, hz - 4);
      group.add(truckLine);
    }

    // Two animated yellow gantry cranes along the south quay synchronized 1:1 with the two cargo freighters!
    const craneMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xc28127, roughness: 0.52, metalness: 0.45 })
    );
    const cableDarkMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x1c2028, roughness: 0.6, metalness: 0.75 })
    );
    const quayContainerGeo = trackGeo(new THREE.BoxGeometry(7.8, 2.6, 3.0));
    const addGantryCrane = (
      craneX: number,
      craneZ: number,
      importColorIdx: number,
      exportColorIdx: number,
      boomReachZ: number
    ) => {
      const importMat = containerMats[importColorIdx % containerMats.length];
      const exportMat = containerMats[exportColorIdx % containerMats.length];

      const legGeo = trackGeo(new THREE.BoxGeometry(1.15, 29, 1.15));
      for (const dx of [-5.2, 5.2]) {
        for (const dz of [-4.2, 4.2]) {
          const leg = new THREE.Mesh(legGeo, craneMat);
          leg.position.set(craneX + dx, dy + 14.5, craneZ + dz);
          leg.castShadow = true;
          group.add(leg);
          registerBoxCollider(craneX + dx, craneZ + dz, 1.25, 1.25, 0, 'pylon');
        }
      }
      const girder = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(12.2, 1.8, 10.0)), craneMat);
      girder.position.set(craneX, dy + 28.5, craneZ);
      girder.castShadow = true;
      group.add(girder);
      // Boom spans cleanly over BOTH quay staging slots (-16m) and ship deck centerline (+boomReachZ)
      const backReach = 16;
      const boomLen = backReach + boomReachZ;
      const boom = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.2, 1.8, boomLen)), craneMat);
      boom.position.set(craneX, dy + 29.5, craneZ + (boomReachZ - backReach) * 0.5);
      boom.castShadow = true;
      group.add(boom);

      // Quay staging slots directly under the rear boom (export waits at -8.5m, import drops at -12.8m)
      const quayExportSlot = new THREE.Mesh(quayContainerGeo, exportMat);
      quayExportSlot.position.set(craneX, dy + 1.3, craneZ - 8.5);
      quayExportSlot.castShadow = true;
      quayExportSlot.receiveShadow = true;
      group.add(quayExportSlot);

      const quayImportSlot = new THREE.Mesh(quayContainerGeo, importMat);
      quayImportSlot.position.set(craneX, dy + 1.3, craneZ - 12.8);
      quayImportSlot.castShadow = true;
      quayImportSlot.receiveShadow = true;
      quayImportSlot.visible = false;
      group.add(quayImportSlot);

      // Animated trolley + hoist cables + spreader + shipping container (matched to ship orientation along X!)
      const trolley = new THREE.Group();
      trolley.position.set(craneX, dy + 28.0, craneZ - 8.5);
      const trolleyBody = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.2, 1.6, 3.6)), trimMat);
      trolley.add(trolleyBody);

      const cableGeo = trackGeo(new THREE.CylinderGeometry(0.08, 0.08, 1, 5));
      const cableL = new THREE.Mesh(cableGeo, cableDarkMat);
      cableL.position.set(-2.4, -3.5, 0);
      const cableR = new THREE.Mesh(cableGeo, cableDarkMat);
      cableR.position.set(2.4, -3.5, 0);
      trolley.add(cableL, cableR);

      const spreader = new THREE.Group();
      spreader.position.set(0, -7, 0);
      const spFrame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(8.1, 0.55, 3.2)), craneMat);
      spreader.add(spFrame);
      const hangingCargo = new THREE.Mesh(quayContainerGeo, importMat);
      hangingCargo.position.y = -1.6;
      hangingCargo.castShadow = true;
      hangingCargo.visible = false;
      spreader.add(hangingCargo);
      trolley.add(spreader);

      group.add(trolley);
      animatedCranes.push({
        baseZ: craneZ,
        trolley,
        cableL,
        cableR,
        spreader,
        hangingCargo,
        quayExportSlot,
        quayImportSlot,
        importMat,
        exportMat,
      });
    };
    const southCraneZ = hz + halfD - 10;
    addGantryCrane(hx - 20, southCraneZ, 0, 3, 29);
    addGantryCrane(hx + 30, southCraneZ, 2, 1, 41);

    // Warm harbor floodlight masts lighting up the apron
    const mastPoleGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.28, 13, 8));
    const floodBulbMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffdea0 }));
    for (const [fx, fz] of [
      [hx - 20, hz - 38],
      [hx - 20, hz + 34],
      [hx + 20, hz - 38],
      [hx + 20, hz + 34],
    ]) {
      const pole = new THREE.Mesh(mastPoleGeo, trimMat);
      pole.position.set(fx, dy + 6.5, fz);
      group.add(pole);
      const head = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.4, 0.6, 0.9)), floodBulbMat);
      head.position.set(fx, dy + 13.1, fz);
      group.add(head);
    }

    // Two moored boats gently bobbing in the harbor water beside the quay
    const hullDarkMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x243447, roughness: 0.62, metalness: 0.2 }));
    const hullRedMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x8f2d28, roughness: 0.65, metalness: 0.15 }));
    const cabinWhiteMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xdce1e6, roughness: 0.6, metalness: 0.08 }));
    const cabinWinMat = trackMat(
      new THREE.MeshBasicMaterial({ color: 0xffe2a3, transparent: true, opacity: 0.85 })
    );

    const buildMooredBoat = (
      bx: number,
      bz: number,
      rotY: number,
      length: number,
      beam: number,
      withCargo: boolean
    ) => {
      const boat = new THREE.Group();
      boat.position.set(bx, 0.15, bz);
      boat.rotation.y = rotY;

      const lower = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(beam, 1.8, length * 0.86)), hullRedMat);
      lower.position.y = 0.2;
      boat.add(lower);

      const hull = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(beam + 0.4, 2.2, length)), hullDarkMat);
      hull.position.y = 1.9;
      hull.castShadow = true;
      boat.add(hull);

      const bow = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(beam * 0.56, length * 0.26, 4)), hullDarkMat);
      bow.rotation.x = Math.PI / 2;
      bow.rotation.y = Math.PI / 4;
      bow.scale.set(1.0, 1.0, 0.65);
      bow.position.set(0, 1.8, length * 0.58);
      boat.add(bow);

      const cabinLen = length * (withCargo ? 0.22 : 0.34);
      const cabinH = withCargo ? 5.2 : 3.4;
      const cabinZ = withCargo ? -length * 0.3 : -length * 0.1;
      const cabin = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(beam * 0.72, cabinH, cabinLen)), cabinWhiteMat);
      cabin.position.set(0, 3.0 + cabinH * 0.5, cabinZ);
      cabin.castShadow = true;
      boat.add(cabin);

      const winStrip = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(beam * 0.75, 0.9, cabinLen * 0.78)),
        cabinWinMat
      );
      winStrip.position.set(0, 3.0 + cabinH * 0.72, cabinZ + 0.15);
      boat.add(winStrip);

      const mast = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.12, 0.22, 6.2, 6)), cabinWhiteMat);
      mast.position.set(0, 3.0 + cabinH + 2.8, cabinZ);
      boat.add(mast);

      if (withCargo) {
        for (let ci = 0; ci < 3; ci++) {
          const cargo = new THREE.Mesh(
            trackGeo(new THREE.BoxGeometry(beam * 0.58, 2.4, 7.8)),
            containerMats[ci % containerMats.length]
          );
          cargo.position.set(0, 4.2, length * 0.05 + (ci - 0.5) * 8.4);
          cargo.castShadow = true;
          boat.add(cargo);
        }
      }

      group.add(boat);
      mooredBoats.push(boat);
    };

    const wakeMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xd8eef8,
        transparent: true,
        opacity: 0.36,
        depthWrite: false,
      })
    );
    const buildActiveFreighter = (
      craneIdx: number,
      startX: number,
      dockX: number,
      endX: number,
      z: number,
      dir: 1 | -1,
      phase: number,
      cycleDur: number,
      length: number,
      beam: number,
      importColorIdx: number
    ) => {
      const boat = new THREE.Group();
      boat.position.set(dockX, 0.15, z);
      boat.rotation.y = dir === 1 ? Math.PI / 2 : -Math.PI / 2;

      const lower = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(beam, 1.8, length * 0.86)), hullRedMat);
      lower.position.y = 0.2;
      boat.add(lower);

      const hull = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(beam + 0.4, 2.2, length)), hullDarkMat);
      hull.position.y = 1.9;
      hull.castShadow = true;
      boat.add(hull);

      const bow = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(beam * 0.56, length * 0.26, 4)), hullDarkMat);
      bow.rotation.x = Math.PI / 2;
      bow.rotation.y = Math.PI / 4;
      bow.scale.set(1.0, 1.0, 0.65);
      bow.position.set(0, 1.8, length * 0.58);
      boat.add(bow);

      const cabinLen = length * 0.22;
      const cabinH = 5.4;
      const cabinZ = -length * 0.34;
      const cabin = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(beam * 0.72, cabinH, cabinLen)), cabinWhiteMat);
      cabin.position.set(0, 3.0 + cabinH * 0.5, cabinZ);
      cabin.castShadow = true;
      boat.add(cabin);

      const winStrip = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(beam * 0.75, 0.9, cabinLen * 0.78)),
        cabinWinMat
      );
      winStrip.position.set(0, 3.0 + cabinH * 0.72, cabinZ + 0.15);
      boat.add(winStrip);

      const mast = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.12, 0.22, 6.4, 6)), cabinWhiteMat);
      mast.position.set(0, 3.0 + cabinH + 2.8, cabinZ);
      boat.add(mast);

      // Center cargo slot (localZ = 0) is actively unloaded & reloaded by the gantry crane!
      const activeSlot = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(3.0, 2.6, 7.8)),
        containerMats[importColorIdx % containerMats.length]
      );
      activeSlot.position.set(0, 4.3, 0);
      activeSlot.castShadow = true;
      boat.add(activeSlot);

      // Flanking fixed deck cargo containers on bow & stern
      for (const zOff of [-8.8, 8.8]) {
        const cargo = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(3.0, 2.6, 7.8)),
          containerMats[(importColorIdx + (zOff > 0 ? 1 : 4)) % containerMats.length]
        );
        cargo.position.set(0, 4.3, zOff);
        cargo.castShadow = true;
        boat.add(cargo);
      }

      // Subtle trailing foam wake when moving
      const wake = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(beam * 1.15, 22)), wakeMat);
      wake.rotation.x = -Math.PI / 2;
      wake.position.set(0, 0.08, -length * 0.72);
      boat.add(wake);

      group.add(boat);
      activeShips.push({
        group: boat,
        wake,
        activeSlot,
        craneIdx,
        startX,
        dockX,
        endX,
        z,
        phase,
        cycleDur,
        dir,
      });
    };

    // Both cargo freighters berth directly beneath their gantry cranes along the south quay!
    const shipBerthZ = hz + halfD + 14;
    buildActiveFreighter(0, hx - 460, hx - 20, hx + 460, shipBerthZ, 1, 0.25, 68, 38, 9.2, 0);
    buildActiveFreighter(1, hx + 480, hx + 30, hx - 480, shipBerthZ + 12, -1, 0.75, 68, 38, 9.2, 2);
    // Coastal trawler moored along the east quay
    buildMooredBoat(hx + halfW + 13, hz + 6, 0, 26, 6.2, false);
  }

  // --- 4. East Peninsula Coastal Village — Straight Sidewalks & Street-Facing Houses! ---
  {
    const vx = VILLAGE_CENTER_X;
    const vz = LIGHTHOUSE_STREET_Z;
    const roadHW = VILLAGE_ROAD_W * 0.5;
    const swW = 3.6;
    const swTopY = VILLAGE_Y + 0.12;
    const swDepth = 2.6;

    const addSidewalkStrip = (cx: number, cz: number, w: number, d: number) => {
      const geo = trackGeo(new THREE.BoxGeometry(w, swDepth, d));
      const uv = geo.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, uv.getX(i) * (w / 8), uv.getY(i) * (d / 8));
      }
      uv.needsUpdate = true;
      const mesh = new THREE.Mesh(geo, sidewalkMat);
      mesh.position.set(cx, swTopY - swDepth * 0.5, cz);
      mesh.receiveShadow = true;
      group.add(mesh);
    };

    // Straight sidewalks hugging both sides of the N-S Village Street (x = 712)
    addSidewalkStrip(vx - roadHW - swW * 0.5, 0, swW, 262);
    addSidewalkStrip(vx + roadHW + swW * 0.5, 69.8, swW, 122.4);
    addSidewalkStrip(vx + roadHW + swW * 0.5, -69.8, swW, 122.4);

    // Straight sidewalks hugging both sides of Lighthouse Street (z = 0), flush from curb to parking lot
    const lhStartX = vx + roadHW;
    const lhEndX = LIGHTHOUSE_PARKING.x - 16;
    const lhLen = lhEndX - lhStartX;
    addSidewalkStrip(lhStartX + lhLen * 0.5, vz - roadHW - swW * 0.5, lhLen, swW);
    addSidewalkStrip(lhStartX + lhLen * 0.5, vz + roadHW + swW * 0.5, lhLen, swW);

    // Small paved walkway strip linking each house front stoop seamlessly to its sidewalk
    const addVillageHouse = (
      hx: number,
      hz: number,
      w: number,
      d: number,
      h: number,
      rotY: number,
      facadeIdx: number,
      useTileRoof: boolean
    ) => {
      addTownhouse(hx, hz, w, d, h, rotY, facadeIdx, useTileRoof, VILLAGE_Y + 0.08);
    };

    // West row along N-S Village Street (houses face East = +X toward road)
    // House front edge sits flush right behind sidewalk (712 - 5 - 3.6 = 703.4)
    const westZSpots: Array<[number, number, number, number, number, boolean]> = [
      [-110, 14, 11, 11.5, 1, true],
      [-76, 15, 11, 12.5, 3, true],
      [-42, 13, 11, 10.5, 1, true],
      [-10, 15, 11, 13.0, 3, true],
      [24, 14, 11, 11.5, 1, true],
      [58, 15, 11, 12.0, 3, true],
      [94, 14, 11, 11.0, 1, false],
    ];
    for (const [hz, hw, hd, hh, fi, tile] of westZSpots) {
      addVillageHouse(vx - roadHW - swW - hd * 0.5 - 0.6, hz, hw, hd, hh, Math.PI / 2, fi, tile);
    }

    // East row along N-S Village Street (north & south of Lighthouse Street, facing West = -X)
    const eastZSpots: Array<[number, number, number, number, number, boolean]> = [
      [-110, 14, 11, 11.0, 3, true],
      [-76, 15, 11, 12.0, 1, true],
      [-40, 14, 11, 11.5, 3, true],
      [34, 14, 11, 12.0, 1, true],
      [68, 15, 11, 11.5, 3, true],
      [102, 14, 11, 11.0, 1, true],
    ];
    for (const [hz, hw, hd, hh, fi, tile] of eastZSpots) {
      addVillageHouse(vx + roadHW + swW + hd * 0.5 + 0.6, hz, hw, hd, hh, -Math.PI / 2, fi, tile);
    }

    // Houses lining both sides of Lighthouse Street (z = 0), facing directly onto the street!
    addVillageHouse(756, vz - roadHW - swW - 5.5 - 0.6, 14, 11, 11.5, 0, 1, true);
    addVillageHouse(786, vz - roadHW - swW - 5.5 - 0.6, 13, 11, 10.5, 0, 3, true);
    addVillageHouse(756, vz + roadHW + swW + 5.5 + 0.6, 14, 11, 11.0, Math.PI, 3, true);
    addVillageHouse(786, vz + roadHW + swW + 5.5 + 0.6, 13, 11, 10.0, Math.PI, 1, true);

    // Charming village street trees placed neatly in garden gaps between houses
    for (const [tx, tz] of [
      [vx - 11.5, -93],
      [vx - 11.5, -59],
      [vx - 11.5, 7],
      [vx - 11.5, 41],
      [vx - 11.5, 76],
      [vx + 11.5, -93],
      [vx + 11.5, -58],
      [vx + 11.5, 51],
      [vx + 11.5, 85],
      [740, vz - 12.5],
      [771, vz - 12.5],
      [740, vz + 12.5],
      [771, vz + 12.5],
    ]) {
      addSidewalkTree(tx, tz, VILLAGE_Y + 0.04, randRange(rng, 0.85, 1.08));
    }
  }

  // --- 5. Mountain Summit Lookout — Clear Turnaround, East Viewing Terrace & North-Side Pavilion ---
  {
    const mx = MOUNTAIN_PEAK.x;
    const mz = MOUNTAIN_PEAK.z;
    const my = MOUNTAIN_PEAK.y;
    const bollardGlowMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffd28a }));

    // A. Scenic East Panoramic Viewing Balcony (outside the asphalt turnaround, facing straight at Downtown City!)
    const deckW = 10.5;
    const deckD = 26.0;
    const deckX = mx + SUMMIT_TURNAROUND_R + deckW * 0.5 - 1.4;
    const deckZ = mz;
    const deckTopY = my + 0.24;
    const deckH = 14.0;

    const deckBase = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(deckW, deckH, deckD)),
      stoneBaseMat
    );
    deckBase.position.set(deckX, deckTopY - deckH * 0.5, deckZ);
    deckBase.receiveShadow = true;
    deckBase.castShadow = true;
    group.add(deckBase);

    const deckPaving = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(deckW - 0.8, 0.14, deckD - 0.8)),
      sidewalkMat
    );
    deckPaving.position.set(deckX, deckTopY + 0.01, deckZ);
    deckPaving.receiveShadow = true;
    group.add(deckPaving);

    // Low timber viewing railing along the East, North & South outer terrace edges (never blocks city skyline!)
    const addRailSegment = (x0: number, z0: number, x1: number, z1: number) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const yaw = Math.atan2(x1 - x0, z1 - z0);
      const cx = (x0 + x1) * 0.5;
      const cz = (z0 + z1) * 0.5;
      const topRail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.16, 0.1, len)), woodMat);
      topRail.position.set(cx, deckTopY + 1.0, cz);
      topRail.rotation.y = yaw;
      const midRail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.1, 0.08, len)), woodMat);
      midRail.position.set(cx, deckTopY + 0.52, cz);
      midRail.rotation.y = yaw;
      group.add(topRail, midRail);

      const postCount = Math.max(2, Math.round(len / 3.2) + 1);
      const postGeo = trackGeo(new THREE.BoxGeometry(0.16, 1.08, 0.16));
      for (let i = 0; i < postCount; i++) {
        const f = i / (postCount - 1);
        const post = new THREE.Mesh(postGeo, woodMat);
        post.position.set(x0 + (x1 - x0) * f, deckTopY + 0.54, z0 + (z1 - z0) * f);
        group.add(post);
      }
    };

    const eastEdge = deckX + deckW * 0.5 - 0.35;
    const westEdge = deckX - deckW * 0.5 + 0.35;
    const nEdge = deckZ - deckD * 0.5 + 0.35;
    const sEdge = deckZ + deckD * 0.5 - 0.35;
    addRailSegment(eastEdge, nEdge, eastEdge, sEdge);
    addRailSegment(westEdge, nEdge, eastEdge, nEdge);
    addRailSegment(westEdge, sEdge, eastEdge, sEdge);

    // Two scenic wooden benches facing the city
    const addBench = (bx: number, bz: number) => {
      const bg = new THREE.Group();
      bg.position.set(bx, deckTopY + 0.08, bz);
      bg.rotation.y = Math.PI / 2;
      const seat = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.4, 0.12, 0.58)), woodMat);
      seat.position.y = 0.46;
      const back = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.4, 0.48, 0.1)), woodMat);
      back.position.set(0, 0.82, -0.24);
      const legL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.14, 0.46, 0.5)), trimMat);
      legL.position.set(-0.95, 0.23, 0);
      const legR = legL.clone();
      legR.position.x = 0.95;
      bg.add(seat, back, legL, legR);
      group.add(bg);
    };
    addBench(eastEdge - 2.6, deckZ - 6.8);
    addBench(eastEdge - 2.6, deckZ + 6.8);

    // Classic lookout binocular telescope pointing right toward Downtown City (-20, 18)
    {
      const tx = eastEdge - 1.4;
      const tz = deckZ + 1.2;
      const teleG = new THREE.Group();
      teleG.position.set(tx, deckTopY + 0.08, tz);
      teleG.rotation.y = Math.atan2(-20 - tx, 18 - tz);
      const stand = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.08, 0.14, 1.32, 8)), trimMat);
      stand.position.y = 0.66;
      const body = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.32, 0.18, 0.58)), trimMat);
      body.position.set(0, 1.38, 0.05);
      teleG.add(stand, body);
      group.add(teleG);
    }

    // Warm low stone bollard lights along the East terrace edge
    const bGeo = trackGeo(new THREE.CylinderGeometry(0.16, 0.2, 0.82, 8));
    const bCapGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.14, 0.16, 8));
    for (const bz of [deckZ - 11.2, deckZ - 3.6, deckZ + 3.6, deckZ + 11.2]) {
      const b = new THREE.Mesh(bGeo, stoneBaseMat);
      b.position.set(eastEdge - 0.65, deckTopY + 0.42, bz);
      const cap = new THREE.Mesh(bCapGeo, bollardGlowMat);
      cap.position.set(eastEdge - 0.65, deckTopY + 0.86, bz);
      group.add(b, cap);
    }

    // Protect the raised viewing balcony edge while keeping the entire circular asphalt plaza free!
    registerBoxCollider(deckX + 1.6, deckZ, deckW - 2.6, deckD, 0, 'container');

    // B. Lookout Pavilion placed cleanly to the NORTH-EAST outside the turnaround road (zero overlap!)
    const px = mx + 17.5;
    const pz = mz - 22.8;
    const py = my + 0.18;
    const pav = new THREE.Group();
    pav.position.set(px, py, pz);

    const terrace = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(8.2, 10.6, 14.0, 8)),
      stoneBaseMat
    );
    terrace.position.y = -6.9;
    terrace.receiveShadow = true;
    terrace.castShadow = true;
    pav.add(terrace);

    const colGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.28, 5.0, 8));
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const col = new THREE.Mesh(colGeo, woodMat);
      col.position.set(Math.cos(a) * 5.6, 2.6, Math.sin(a) * 5.6);
      col.castShadow = true;
      pav.add(col);
    }
    const roof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(7.7, 3.4, 8)), roofTileMat);
    roof.position.y = 6.7;
    roof.castShadow = true;
    pav.add(roof);

    const rail = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(6.4, 0.14, 6, 8)), woodMat);
    rail.rotation.x = Math.PI / 2;
    rail.position.y = 1.1;
    pav.add(rail);

    const lantern = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.5, 10, 10)),
      bollardGlowMat
    );
    lantern.position.y = 4.4;
    pav.add(lantern);

    group.add(pav);
    colliders.push({
      minX: px - 6.6,
      maxX: px + 6.6,
      minZ: pz - 6.6,
      maxZ: pz + 6.6,
      cx: px,
      cz: pz,
      radius: 6.6,
      kind: 'kiosk',
    });

    // C. Low curved perimeter stone bollards around the circular turnaround edge (open gap for incoming mountain road & East viewing deck!)
    const entryAngle = Math.atan2(8 - mz, -532 - mx); // direction toward incoming mountain_pass (~+1.82 rad)
    const rimR = SUMMIT_TURNAROUND_R + 0.1;
    const rimCount = 28;
    const rimGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.3, 0.85, 8));
    for (let i = 0; i < rimCount; i++) {
      const a = (i / rimCount) * Math.PI * 2;
      // Leave wide open entry for incoming road (±34°)
      let dEntry = a - entryAngle;
      while (dEntry > Math.PI) dEntry -= Math.PI * 2;
      while (dEntry < -Math.PI) dEntry += Math.PI * 2;
      if (Math.abs(dEntry) < 0.6) continue;
      // Leave open East viewing balcony edge (-34° .. +34°)
      const aNorm = a > Math.PI ? a - Math.PI * 2 : a;
      if (Math.abs(aNorm) < 0.6) continue;

      const rx = mx + Math.cos(a) * rimR;
      const rz = mz + Math.sin(a) * rimR;
      const post = new THREE.Mesh(rimGeo, stoneBaseMat);
      post.position.set(rx, my + 0.42, rz);
      post.castShadow = true;
      group.add(post);

      if (i % 3 === 0) {
        const glow = new THREE.Mesh(bCapGeo, bollardGlowMat);
        glow.position.set(rx, my + 0.9, rz);
        group.add(glow);
      }
    }
  }

  // --- 6. East Cape Lighthouse Landmark — Flush Asphalt Parking Lot & Solid Grounded Stone Terrace ---
  {
    const lx = LIGHTHOUSE_POS.x;
    const lz = LIGHTHOUSE_POS.z;
    const ly = LIGHTHOUSE_Y;

    // Paved asphalt parking lot flush with east_lighthouse_road (no grass poking through!)
    const pkX = LIGHTHOUSE_PARKING.x;
    const pkZ = LIGHTHOUSE_PARKING.z;
    const pkY = LIGHTHOUSE_Y + 0.055;
    const pkW = 32;
    const pkD = 26;
    const lotMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: atlas.asphaltMap,
        roughness: 0.9,
        metalness: 0.04,
        color: 0x525a66,
      })
    );
    const lotSlab = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(pkW, 3.2, pkD)), lotMat);
    lotSlab.position.set(pkX, pkY - 1.6, pkZ);
    lotSlab.receiveShadow = true;
    group.add(lotSlab);

    // Crisp white parking stall lines (5 stalls along south edge facing north)
    const stallLineMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xe8ecf0,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      })
    );
    const stallLineGeo = trackGeo(new THREE.PlaneGeometry(0.18, 6.0));
    stallLineGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i <= 5; i++) {
      const sx = pkX - 11.5 + i * 4.6;
      const line = new THREE.Mesh(stallLineGeo, stallLineMat);
      line.position.set(sx, pkY + 0.025, pkZ + pkD * 0.5 - 3.6);
      group.add(line);
      if (i < 5) {
        const stop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.6, 0.2, 0.3)), woodMat);
        stop.position.set(sx + 2.3, pkY + 0.1, pkZ + pkD * 0.5 - 1.3);
        group.add(stop);
      }
    }

    // Low stone border curb around N, S & E edges (leaving West road entry completely wide open!)
    const addLotCurb = (cx: number, cz: number, w: number, d: number) => {
      const curb = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, 0.5, d)), stoneBaseMat);
      curb.position.set(cx, pkY + 0.25, cz);
      curb.receiveShadow = true;
      group.add(curb);
      registerBoxCollider(cx, cz, w, d, 0, 'container');
    };
    addLotCurb(pkX, pkZ - pkD * 0.5 + 0.4, pkW, 0.8);
    addLotCurb(pkX, pkZ + pkD * 0.5 - 0.4, pkW, 0.8);
    addLotCurb(pkX + pkW * 0.5 - 0.4, pkZ, 0.8, pkD);

    // Wide flat stone promenade connecting parking lot east edge straight to lighthouse plaza
    const path = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(10.5, 2.8, 6.4)), sidewalkMat);
    path.position.set(pkX + pkW * 0.5 + 4.4, ly - 1.24, lz);
    path.receiveShadow = true;
    group.add(path);

    const lh = new THREE.Group();
    lh.position.set(lx, ly, lz);

    // Solid ground-sunk masonry retaining wall + crisp flush paved plaza (NO floating torus ring!)
    const wall = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(15.8, 16.4, 4.8, 32)),
      stoneBaseMat
    );
    wall.position.y = -2.18; // top at ly + 0.22
    wall.receiveShadow = true;
    wall.castShadow = true;
    lh.add(wall);

    const plaza = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(15.0, 15.0, 0.14, 32)),
      sidewalkMat
    );
    plaza.position.y = 0.21; // top flush at ly + 0.28, nested cleanly inside retaining rim
    plaza.receiveShadow = true;
    lh.add(plaza);

    const base = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(5.2, 6.2, 4.2, 20)), stoneBaseMat);
    base.position.y = -1.6; // top at ly + 0.50
    base.receiveShadow = true;
    lh.add(base);

    const whiteMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xd9dde2, roughness: 0.72, metalness: 0.05 }));
    const redMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xa62b2b, roughness: 0.7, metalness: 0.08 }));
    const tower = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.3, 4.1, 22, 18)), whiteMat);
    tower.position.y = 11.4;
    tower.castShadow = true;
    lh.add(tower);

    const stripe = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.85, 3.35, 6.2, 18)), redMat);
    stripe.position.y = 13.0;
    lh.add(stripe);

    const gallery = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(3.2, 2.8, 1.0, 18)), trimMat);
    gallery.position.y = 22.8;
    lh.add(gallery);

    const lanternGlass = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(1.9, 1.9, 2.6, 16)),
      trackMat(new THREE.MeshBasicMaterial({ color: 0xffe4a1 }))
    );
    lanternGlass.position.y = 24.4;
    lh.add(lanternGlass);

    const cupola = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(2.4, 2.4, 16)), redMat);
    cupola.position.y = 26.8;
    lh.add(cupola);

    const beamGeo = trackGeo(new THREE.ConeGeometry(10.5, 110, 20, 1, true));
    beamGeo.rotateZ(Math.PI / 2);
    beamGeo.translate(55, 0, 0);
    const beam = new THREE.Mesh(beamGeo, lighthouseBeamMat);
    beam.position.y = 24.4;
    beam.visible = initialMood.autoHeadlights;
    beam.name = 'lighthouseBeam';
    lh.add(beam);

    group.add(lh);
    colliders.push({
      minX: lx - 16.0,
      maxX: lx + 16.0,
      minZ: lz - 16.0,
      maxZ: lz + 16.0,
      cx: lx,
      cz: lz,
      radius: 16.0,
      kind: 'kiosk',
    });

    // Keeper's cottage seated flush right beside the parking lot facing North onto it!
    addTownhouse(pkX, pkZ + 20.5, 10.5, 8.0, 7.2, Math.PI, 1, true, ly + 0.04);
    addSidewalkTree(lx - 11.5, lz - 10.5, ly + 0.22, 0.88);
    addSidewalkTree(lx + 10.5, lz - 9.5, ly + 0.22, 0.82);
  }

  const lighthouseBeam = group.getObjectByName('lighthouseBeam') as THREE.Mesh | undefined;

  const updateLighting = (mood: LightingMood) => {
    for (const fm of facadeMaterials) fm.emissiveIntensity = mood.windowGlow;
    storefrontMat.emissiveIntensity = mood.windowGlow * 0.52;
    crownGlowMat.opacity = Math.min(0.65, 0.1 + mood.windowGlow * 0.36);
    for (const bm of billboardMats) bm.emissiveIntensity = 0.24 + mood.windowGlow * 0.34;
    for (const sm of shopSignMats) sm.emissiveIntensity = 0.28 + mood.windowGlow * 0.52;
    lighthouseBeamMat.uniforms.uOpacity.value = mood.autoHeadlights ? 0.12 : 0.0;
    if (lighthouseBeam) lighthouseBeam.visible = mood.autoHeadlights;
  };

  const updateAnimation = (elapsed: number) => {
    beaconMat.color.setHex(Math.sin(elapsed * 3.1) > 0.2 ? 0xff3b30 : 0x451212);
    if (lighthouseBeam) lighthouseBeam.rotation.y = elapsed * 0.55;
    for (let i = 0; i < fountainRings.length; i++) {
      const r = fountainRings[i];
      const p = (elapsed * 0.65 + i * 0.5) % 1;
      const sc = 0.4 + p * 1.45;
      r.scale.set(sc, sc, 1);
      (r.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.55;
    }
    for (let i = 0; i < mooredBoats.length; i++) {
      const boat = mooredBoats[i];
      boat.position.y = 0.15 + Math.sin(elapsed * 1.35 + i * 2.1) * 0.18;
      boat.rotation.z = Math.sin(elapsed * 0.95 + i * 1.7) * 0.024;
    }

    // Synchronized Harbor Ships + Gantry Cranes (real container UNLOAD & LOAD state machine!)
    const smooth = (t: number) => t * t * (3 - 2 * t);
    for (let i = 0; i < activeShips.length; i++) {
      const s = activeShips[i];
      const p = (elapsed / s.cycleDur + s.phase) % 1;
      const c = animatedCranes[s.craneIdx];
      let wx = s.dockX;
      let moving = false;

      // Default parked crane state over quay
      let tz = -8.5;
      let drop = 6.5;
      let shipSlotVisible = true;
      let shipSlotMat = c.importMat;
      let quayExportVisible = true;
      let quayImportVisible = false;
      let hangingVisible = false;
      let hangingMat = c.importMat;
      const shipTargetZ = s.z - c.baseZ; // exact world offset from crane center to ship deck center!

      if (p < 0.22) {
        // 1. Ship arrives from open sea with import container aboard
        const t = p / 0.22;
        const ease = 1 - Math.pow(1 - t, 2);
        wx = THREE.MathUtils.lerp(s.startX, s.dockX, ease);
        moving = t < 0.96;
      } else if (p < 0.50) {
        // 2. DOCKED — UNLOAD import container from ship onto quay slot
        wx = s.dockX;
        const u = (p - 0.22) / 0.28; // 0..1 unload phase
        if (u < 0.18) {
          tz = THREE.MathUtils.lerp(-8.5, shipTargetZ, smooth(u / 0.18));
          drop = 6.5;
        } else if (u < 0.34) {
          tz = shipTargetZ;
          drop = THREE.MathUtils.lerp(6.5, 25.95, (u - 0.18) / 0.16);
        } else if (u < 0.52) {
          tz = shipTargetZ;
          drop = THREE.MathUtils.lerp(25.95, 6.5, (u - 0.34) / 0.18);
          shipSlotVisible = false;
          hangingVisible = true;
          hangingMat = c.importMat;
        } else if (u < 0.72) {
          tz = THREE.MathUtils.lerp(shipTargetZ, -12.8, smooth((u - 0.52) / 0.20));
          drop = 6.5;
          shipSlotVisible = false;
          hangingVisible = true;
          hangingMat = c.importMat;
        } else if (u < 0.88) {
          tz = -12.8;
          drop = THREE.MathUtils.lerp(6.5, 25.1, (u - 0.72) / 0.16);
          shipSlotVisible = false;
          hangingVisible = true;
          hangingMat = c.importMat;
        } else {
          tz = -12.8;
          drop = THREE.MathUtils.lerp(25.1, 6.5, (u - 0.88) / 0.12);
          shipSlotVisible = false;
          quayImportVisible = true;
        }
      } else if (p < 0.78) {
        // 3. DOCKED — LOAD waiting export container from quay onto ship deck
        wx = s.dockX;
        const u = (p - 0.50) / 0.28; // 0..1 load phase
        shipSlotVisible = false;
        quayImportVisible = true;
        if (u < 0.16) {
          tz = THREE.MathUtils.lerp(-12.8, -8.5, smooth(u / 0.16));
          drop = 6.5;
        } else if (u < 0.32) {
          tz = -8.5;
          drop = THREE.MathUtils.lerp(6.5, 25.1, (u - 0.16) / 0.16);
        } else if (u < 0.50) {
          tz = -8.5;
          drop = THREE.MathUtils.lerp(25.1, 6.5, (u - 0.32) / 0.18);
          quayExportVisible = false;
          hangingVisible = true;
          hangingMat = c.exportMat;
        } else if (u < 0.70) {
          tz = THREE.MathUtils.lerp(-8.5, shipTargetZ, smooth((u - 0.50) / 0.20));
          drop = 6.5;
          quayExportVisible = false;
          hangingVisible = true;
          hangingMat = c.exportMat;
        } else if (u < 0.86) {
          tz = shipTargetZ;
          drop = THREE.MathUtils.lerp(6.5, 25.95, (u - 0.70) / 0.16);
          quayExportVisible = false;
          hangingVisible = true;
          hangingMat = c.exportMat;
        } else {
          tz = shipTargetZ;
          drop = THREE.MathUtils.lerp(25.95, 6.5, (u - 0.86) / 0.14);
          quayExportVisible = false;
          shipSlotVisible = true;
          shipSlotMat = c.exportMat;
        }
      } else {
        // 4. Depart out into open water carrying newly loaded export container!
        const t = (p - 0.78) / 0.22;
        const ease = t * t;
        wx = THREE.MathUtils.lerp(s.dockX, s.endX, ease);
        moving = true;
        shipSlotVisible = true;
        shipSlotMat = c.exportMat;
        quayExportVisible = false;
        quayImportVisible = true;
        tz = THREE.MathUtils.lerp(shipTargetZ, -8.5, smooth(Math.min(1, t * 2.5)));
        drop = 6.5;
      }

      // Apply ship transform & cargo slot
      s.group.position.x = wx;
      s.group.position.y = 0.15 + Math.sin(elapsed * 1.15 + i * 2.4) * 0.18;
      s.group.rotation.z = Math.sin(elapsed * 0.85 + i * 1.9) * 0.018;
      s.wake.visible = moving;
      s.activeSlot.visible = shipSlotVisible;
      if (s.activeSlot.material !== shipSlotMat) s.activeSlot.material = shipSlotMat;

      // Apply crane trolley, hoist cables, spreader & quay slot visibility
      c.trolley.position.z = c.baseZ + tz;
      c.cableL.scale.y = Math.max(0.5, drop);
      c.cableR.scale.y = Math.max(0.5, drop);
      c.cableL.position.y = -drop * 0.5;
      c.cableR.position.y = -drop * 0.5;
      c.spreader.position.y = -drop;
      c.hangingCargo.visible = hangingVisible;
      if (c.hangingCargo.material !== hangingMat) c.hangingCargo.material = hangingMat;
      c.quayExportSlot.visible = quayExportVisible;
      c.quayImportSlot.visible = quayImportVisible;
    }
  };

  return {
    group,
    colliders,
    updateLighting,
    updateAnimation,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
