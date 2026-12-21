import * as THREE from 'three';
import { CityTextureAtlas } from './textures';
import { createVolumetricConeMaterial } from './volumetricLight';
import { ConformingGrid, createConformingQuadGrid } from './groundLightProjection';

export interface PlayerCar {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  frontWheels: THREE.Group[];
  wheelRollers: THREE.Object3D[];
  headlightSpots: THREE.SpotLight[];
  headlightCones: THREE.Mesh[];
  headlightPool: THREE.Mesh;
  headlightGrid: ConformingGrid;
  brakeGlowGrid: ConformingGrid;
  contactShadowGrid: ConformingGrid;
  headlightBarMat: THREE.MeshBasicMaterial;
  taillightBarMat: THREE.MeshBasicMaterial;
  brakeGlowMat: THREE.MeshBasicMaterial;
  paintMat: THREE.MeshPhysicalMaterial;
  boostFlameMat: THREE.MeshBasicMaterial;
  setPaintColor: (hex: number) => void;
  setHeadlights: (on: boolean) => void;
  setBraking: (braking: boolean) => void;
  setBoosting: (boosting: boolean) => void;
  dispose: () => void;
}

export function createPlayerCar(atlas: CityTextureAtlas, initialColorHex: number): PlayerCar {
  const disposables: Array<{ dispose: () => void }> = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  // Root faces -Z (forward = -Z)
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const paintMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: initialColorHex,
      metalness: 0.72,
      roughness: 0.22,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      reflectivity: 0.9,
    })
  );

  const darkTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x15181f,
      roughness: 0.62,
      metalness: 0.35,
    })
  );

  const glassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x0d1522,
      roughness: 0.08,
      metalness: 0.2,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
    })
  );

  const chromeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd0d7e2,
      roughness: 0.16,
      metalness: 0.95,
    })
  );

  const tireMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x141518,
      roughness: 0.9,
      metalness: 0.04,
    })
  );

  const caliperMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd92626,
      roughness: 0.35,
      metalness: 0.35,
    })
  );

  // 1. Primary sculpted side-profile body via ExtrudeGeometry (beveled!)
  const profile = new THREE.Shape();
  profile.moveTo(-2.22, 0.26); // front splitter base
  profile.lineTo(-2.25, 0.56); // front nose
  profile.lineTo(-1.95, 0.72); // hood front
  profile.lineTo(-0.85, 0.84); // windshield base
  profile.lineTo(-0.18, 1.24); // roof front
  profile.lineTo(0.88, 1.22); // roof rear
  profile.lineTo(1.75, 0.86); // fastback rear deck
  profile.lineTo(2.18, 0.82); // rear lip
  profile.lineTo(2.22, 0.34); // rear bumper
  profile.lineTo(1.88, 0.24); // rear diffuser
  profile.closePath();

  const chassisWidth = 1.88;
  const chassisGeo = trackGeo(
    new THREE.ExtrudeGeometry(profile, {
      depth: chassisWidth,
      bevelEnabled: true,
      bevelThickness: 0.1,
      bevelSize: 0.07,
      bevelSegments: 3,
    })
  );
  // Center extruded Z width and rotate so shape X (-2.25 front .. +2.22 rear) maps to Z (-Z front)
  chassisGeo.translate(0, 0, -chassisWidth * 0.5);
  chassisGeo.rotateY(Math.PI / 2);
  // Note: rotateY(+PI/2) maps +X -> -Z, so flip sign: rotateY(-PI/2) maps -X -> -Z!
  chassisGeo.rotateY(Math.PI);

  const chassisMesh = new THREE.Mesh(chassisGeo, paintMat);
  chassisMesh.castShadow = true;
  chassisMesh.receiveShadow = true;
  bodyPivot.add(chassisMesh);

  // 2. Sculpted lower splitter, side skirts & rear diffuser
  const underTrayGeo = trackGeo(new THREE.BoxGeometry(2.04, 0.12, 4.56));
  const underTray = new THREE.Mesh(underTrayGeo, darkTrimMat);
  underTray.position.set(0, 0.26, 0.02);
  underTray.castShadow = true;
  bodyPivot.add(underTray);

  const frontSplitterGeo = trackGeo(new THREE.BoxGeometry(2.08, 0.07, 0.44));
  const frontSplitter = new THREE.Mesh(frontSplitterGeo, darkTrimMat);
  frontSplitter.position.set(0, 0.25, -2.18);
  bodyPivot.add(frontSplitter);

  // 3. Tinted wraparound cockpit greenhouse glass (matched cleanly to the beveled chassis profile)
  const sideGlassShape = new THREE.Shape();
  sideGlassShape.moveTo(-0.70, 0.89); // bottom-front inside A-pillar
  sideGlassShape.lineTo(-0.14, 1.21); // top-front below roof lip
  sideGlassShape.lineTo(0.84, 1.19);  // top-rear below roof lip
  sideGlassShape.lineTo(1.44, 0.91);  // bottom-rear inside C-pillar
  sideGlassShape.closePath();

  const sideGlassDepth = chassisWidth + 0.22; // sits 1 cm proud of ±1.04 beveled body sides
  const glassGeo = trackGeo(
    new THREE.ExtrudeGeometry(sideGlassShape, {
      depth: sideGlassDepth,
      bevelEnabled: false,
    })
  );
  glassGeo.translate(0, 0, -sideGlassDepth * 0.5);
  glassGeo.rotateY(Math.PI / 2);
  glassGeo.rotateY(Math.PI);
  const glass = new THREE.Mesh(glassGeo, glassMat);
  bodyPivot.add(glass);

  // Slanted windshield & rear window planes derived directly from profile vertices + bevel (0.07)
  // Chassis profile maps shape X -> world Z, with forward = -Z.
  const placeSlopeWindow = (
    z0: number,
    y0: number,
    z1: number,
    y1: number,
    width: number,
    lenTrim: number
  ) => {
    const dz = z1 - z0;
    const dy = y1 - y0;
    const segLen = Math.hypot(dz, dy);
    // Outward normal in YZ plane (pointing upward/outward away from cabin interior)
    const ny = dz / segLen;
    const nz = -dy / segLen;
    const bevelOut = 0.075; // 0.07 bevelSize + 0.005 proud to avoid z-fighting
    const geo = trackGeo(new THREE.BoxGeometry(width, 0.036, Math.max(0.2, segLen - lenTrim)));
    const mesh = new THREE.Mesh(geo, glassMat);
    mesh.position.set(0, (y0 + y1) * 0.5 + ny * bevelOut, (z0 + z1) * 0.5 + nz * bevelOut);
    // Right-handed X rotation maps local (0, 0, +L) -> (0, -L*sin(rx), L*cos(rx))
    mesh.rotation.x = -Math.atan2(dy, dz);
    bodyPivot.add(mesh);
  };

  // Front windshield: hood base (-0.85, 0.84) -> roof front (-0.18, 1.24)
  placeSlopeWindow(-0.85, 0.84, -0.18, 1.24, 1.66, 0.08);
  // Rear window: roof rear (0.88, 1.22) -> fastback deck (1.75, 0.86)
  placeSlopeWindow(0.88, 1.22, 1.75, 0.86, 1.62, 0.14);

  // 4. Sleek rear wing / spoiler
  const wingBladeGeo = trackGeo(new THREE.BoxGeometry(1.88, 0.06, 0.32));
  const wingBlade = new THREE.Mesh(wingBladeGeo, darkTrimMat);
  wingBlade.position.set(0, 1.06, 2.08);
  wingBlade.rotation.x = 0.14;
  wingBlade.castShadow = true;
  bodyPivot.add(wingBlade);

  const wingStrutGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.24, 0.22));
  for (const sx of [-0.52, 0.52]) {
    const strut = new THREE.Mesh(wingStrutGeo, darkTrimMat);
    strut.position.set(sx, 0.92, 2.06);
    bodyPivot.add(strut);
  }

  // 5. Dual wing mirrors
  const mirrorGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.11, 0.16));
  for (const sx of [-1.06, 1.06]) {
    const m = new THREE.Mesh(mirrorGeo, paintMat);
    m.position.set(sx, 0.89, -0.78);
    bodyPivot.add(m);
  }

  // 6. Dual chrome exhaust tips + boost flame cones
  const exhaustGeo = trackGeo(new THREE.CylinderGeometry(0.08, 0.09, 0.28, 12));
  exhaustGeo.rotateX(Math.PI / 2);
  const flameGeo = trackGeo(new THREE.ConeGeometry(0.09, 0.65, 10));
  flameGeo.rotateX(Math.PI / 2);
  flameGeo.translate(0, 0, 0.32);
  const boostFlameMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x56c8ff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  for (const sx of [-0.55, 0.55]) {
    const ex = new THREE.Mesh(exhaustGeo, chromeMat);
    ex.position.set(sx, 0.34, 2.26);
    bodyPivot.add(ex);

    const flame = new THREE.Mesh(flameGeo, boostFlameMat);
    flame.position.set(sx, 0.34, 2.38);
    bodyPivot.add(flame);
  }

  // 7. LED Headlights & continuous taillight strip
  const headlightBarMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xfff5dc }));
  const hlGeo = trackGeo(new THREE.BoxGeometry(0.46, 0.09, 0.1));
  for (const sx of [-0.66, 0.66]) {
    const hl = new THREE.Mesh(hlGeo, headlightBarMat);
    hl.position.set(sx, 0.58, -2.28);
    bodyPivot.add(hl);
  }

  const taillightBarMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xb81d24 }));
  const tlGeo = trackGeo(new THREE.BoxGeometry(1.78, 0.08, 0.08));
  const tl = new THREE.Mesh(tlGeo, taillightBarMat);
  tl.position.set(0, 0.72, 2.27);
  bodyPivot.add(tl);

  // Soft red taillight glow pool on road behind car (dynamically conformed to road/terrain!)
  const brakeGlowGrid = createConformingQuadGrid(4, 4, 4.2, -4.9, -1.3, 0.05);
  trackGeo(brakeGlowGrid.geometry);
  const brakeGlowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: atlas.lampPoolMap,
      color: 0xff2b2b,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexColors: true,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })
  );
  const brakeGlow = new THREE.Mesh(brakeGlowGrid.geometry, brakeGlowMat);
  brakeGlow.frustumCulled = false;
  root.add(brakeGlow);

  // 8. Real SpotLight headlights + Fresnel-faded volumetric headlight beams + conforming road sheen pool
  const headlightSpots: THREE.SpotLight[] = [];
  const headlightCones: THREE.Mesh[] = [];
  const coneGeo = trackGeo(new THREE.ConeGeometry(1.9, 16.5, 24, 1, true));
  coneGeo.rotateX(Math.PI / 2);
  coneGeo.translate(0, 0, -8.25);
  const coneMat = trackMat(
    createVolumetricConeMaterial({
      color: 0xffefc9,
      opacity: 0.13,
      edgePower: 2.9,
      falloff: 2.0,
      endSoft: 0.30,
    })
  );

  for (const sx of [-0.66, 0.66]) {
    // Raised slightly & given wider soft fan so illumination wraps seamlessly over curbs onto sidewalks & walls
    const spot = new THREE.SpotLight(0xfff2d4, 68, 95, Math.PI / 4.0, 0.92, 1.44);
    spot.position.set(sx, 0.96, -2.28);
    const target = new THREE.Object3D();
    target.position.set(sx * 1.45, 0.34, -26);
    bodyPivot.add(target);
    spot.target = target;
    bodyPivot.add(spot);
    headlightSpots.push(spot);

    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.set(sx, 0.58, -2.26);
    cone.rotation.x = -0.018;
    cone.rotation.y = sx < 0 ? 0.042 : -0.042;
    bodyPivot.add(cone);
    headlightCones.push(cone);
  }

  // Conforming wet-asphalt headlight projection grid matched to headlamps & terrain/road slope
  const headlightGrid = createConformingQuadGrid(6, 10, 11.0, 1.9, 31.9, 0.06);
  trackGeo(headlightGrid.geometry);
  const hlPoolMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: atlas.headlightPoolMap,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexColors: true,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })
  );
  const headlightPool = new THREE.Mesh(headlightGrid.geometry, hlPoolMat);
  headlightPool.frustumCulled = false;
  root.add(headlightPool);

  // 9. Four articulated wheels (tire + metallic multi-spoke rim + disc + caliper)
  const tireGeo = trackGeo(new THREE.CylinderGeometry(0.36, 0.36, 0.28, 22));
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.24, 0.295, 14));
  rimGeo.rotateZ(Math.PI / 2);
  const spokeGeo = trackGeo(new THREE.BoxGeometry(0.31, 0.05, 0.44));
  const discGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.18, 0.12, 16));
  discGeo.rotateZ(Math.PI / 2);
  const caliperGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.14, 0.12));

  const wheelPositions: Array<{ x: number; z: number; front: boolean }> = [
    { x: -1.02, z: -1.36, front: true },
    { x: 1.02, z: -1.36, front: true },
    { x: -1.02, z: 1.38, front: false },
    { x: 1.02, z: 1.38, front: false },
  ];

  const frontWheels: THREE.Group[] = [];
  const wheelRollers: THREE.Object3D[] = [];

  for (const wp of wheelPositions) {
    const steerGroup = new THREE.Group();
    steerGroup.position.set(wp.x, 0.36, wp.z);

    const roller = new THREE.Group();
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;
    const rim = new THREE.Mesh(rimGeo, chromeMat);
    const sp1 = new THREE.Mesh(spokeGeo, darkTrimMat);
    const sp2 = new THREE.Mesh(spokeGeo, darkTrimMat);
    sp2.rotation.x = Math.PI / 3;
    const sp3 = new THREE.Mesh(spokeGeo, darkTrimMat);
    sp3.rotation.x = (2 * Math.PI) / 3;
    const disc = new THREE.Mesh(discGeo, chromeMat);
    roller.add(tire, rim, sp1, sp2, sp3, disc);

    const caliper = new THREE.Mesh(caliperGeo, caliperMat);
    caliper.position.set(wp.x > 0 ? -0.05 : 0.05, 0.12, wp.front ? 0.1 : -0.1);

    steerGroup.add(roller, caliper);
    root.add(steerGroup);

    if (wp.front) frontWheels.push(steerGroup);
    wheelRollers.push(roller);
  }

  // 10. Soft radial contact shadow beneath chassis (conformed to ground crests/curbs!)
  const contactShadowGrid = createConformingQuadGrid(4, 5, 3.4, -3.1, 3.1, 0.03);
  trackGeo(contactShadowGrid.geometry);
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: atlas.contactShadowMap,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      vertexColors: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  const contactShadow = new THREE.Mesh(contactShadowGrid.geometry, shadowMat);
  contactShadow.frustumCulled = false;
  root.add(contactShadow);

  return {
    root,
    bodyPivot,
    frontWheels,
    wheelRollers,
    headlightSpots,
    headlightCones,
    headlightPool,
    headlightGrid,
    brakeGlowGrid,
    contactShadowGrid,
    headlightBarMat,
    taillightBarMat,
    brakeGlowMat,
    paintMat,
    boostFlameMat,
    setPaintColor: (hex: number) => {
      paintMat.color.setHex(hex);
    },
    setHeadlights: (on: boolean) => {
      for (const s of headlightSpots) s.visible = on;
      for (const c of headlightCones) c.visible = on;
      headlightPool.visible = on;
      headlightBarMat.color.setHex(on ? 0xfff5dc : 0x5c6472);
    },
    setBraking: (braking: boolean) => {
      taillightBarMat.color.setHex(braking ? 0xff2b2b : 0xb81d24);
      brakeGlowMat.opacity = braking ? 0.68 : 0.24;
    },
    setBoosting: (boosting: boolean) => {
      boostFlameMat.opacity = boosting ? 0.85 : 0;
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
