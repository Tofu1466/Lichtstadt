import * as THREE from 'three';
import { CityTextureAtlas } from './textures';
import { ConformingGrid, createConformingQuadGrid } from './groundLightProjection';

export interface PlayerPlane {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  propeller: THREE.Group;
  propBlur: THREE.Mesh;
  shadow: THREE.Mesh;
  landingPool: THREE.Mesh;
  landingPoolGrid: ConformingGrid;
  setLights: (on: boolean) => void;
  updateVisuals: (propAngle: number, rpmNorm: number, elapsed: number, aglHeight: number) => void;
  dispose: () => void;
}

function createPropBlurTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (ctx) {
    const cx = size * 0.5;
    const cy = size * 0.5;
    const g = ctx.createRadialGradient(cx, cy, 8, cx, cy, size * 0.48);
    g.addColorStop(0.0, 'rgba(220,232,245,0.05)');
    g.addColorStop(0.32, 'rgba(225,235,248,0.28)');
    g.addColorStop(0.75, 'rgba(205,220,236,0.22)');
    g.addColorStop(0.94, 'rgba(251,191,36,0.34)');
    g.addColorStop(1.0, 'rgba(251,191,36,0.0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.48, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Single-propeller high-wing light aircraft (Cessna 172 style), nose facing -Z,
 * tricycle landing gear grounded cleanly at local y = 0.
 */
export function createPlayerPlane(atlas: CityTextureAtlas, lightsInitiallyOn: boolean): PlayerPlane {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(d: T): T => {
    disposables.push(d);
    return d;
  };

  const paintWhiteMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.28,
      metalness: 0.18,
    })
  );
  const accentBlueMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x164e87,
      roughness: 0.34,
      metalness: 0.35,
    })
  );
  const accentAmberMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xd97706,
      roughness: 0.36,
      metalness: 0.25,
    })
  );
  const darkMetalMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x222831,
      roughness: 0.52,
      metalness: 0.68,
    })
  );
  const chromeMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xdbe3ec,
      roughness: 0.18,
      metalness: 0.9,
    })
  );
  const tireMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x13161c,
      roughness: 0.9,
      metalness: 0.05,
    })
  );
  const glassMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x102438,
      roughness: 0.1,
      metalness: 0.55,
      transparent: true,
      opacity: 0.84,
    })
  );
  const landingLightMat = track(
    new THREE.MeshBasicMaterial({ color: lightsInitiallyOn ? 0xfff5d6 : 0x8a95a3 })
  );
  const navRedMat = track(new THREE.MeshBasicMaterial({ color: 0xff2b2b }));
  const navGreenMat = track(new THREE.MeshBasicMaterial({ color: 0x22c55e }));
  const strobeMat = track(new THREE.MeshBasicMaterial({ color: 0xffffff }));

  const landingPoolMat = track(
    new THREE.MeshBasicMaterial({
      map: atlas.headlightPoolMap,
      transparent: true,
      opacity: lightsInitiallyOn ? 0.36 : 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexColors: true,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })
  );

  // --- 1. Main Fuselage Cabin + Tapered Tail Boom + Engine Cowling ---
  const cabin = new THREE.Mesh(track(new THREE.BoxGeometry(1.36, 1.18, 2.55)), paintWhiteMat);
  cabin.position.set(0, 1.32, -0.35);
  cabin.castShadow = true;
  cabin.receiveShadow = true;
  bodyPivot.add(cabin);

  // Nose engine cowling (-Z forward)
  const cowl = new THREE.Mesh(track(new THREE.BoxGeometry(1.16, 0.94, 1.48)), paintWhiteMat);
  cowl.position.set(0, 1.24, -2.32);
  cowl.castShadow = true;
  bodyPivot.add(cowl);

  const cowlBand = new THREE.Mesh(track(new THREE.BoxGeometry(1.18, 0.18, 1.44)), accentBlueMat);
  cowlBand.position.set(0, 1.06, -2.32);
  bodyPivot.add(cowlBand);

  const grille = new THREE.Mesh(track(new THREE.BoxGeometry(0.68, 0.34, 0.08)), darkMetalMat);
  grille.position.set(0, 1.04, -3.05);
  bodyPivot.add(grille);

  // Tapered tail cone (+Z aft)
  const tailGeo = track(new THREE.CylinderGeometry(0.24, 0.68, 3.15, 8));
  tailGeo.rotateX(Math.PI / 2);
  const tailBoom = new THREE.Mesh(tailGeo, paintWhiteMat);
  tailBoom.position.set(0, 1.24, 2.46);
  tailBoom.castShadow = true;
  bodyPivot.add(tailBoom);

  // Navy + Amber fuselage livery stripes
  const sideStripe = new THREE.Mesh(track(new THREE.BoxGeometry(1.39, 0.22, 3.85)), accentBlueMat);
  sideStripe.position.set(0, 1.08, 0.2);
  bodyPivot.add(sideStripe);

  const trimStripe = new THREE.Mesh(track(new THREE.BoxGeometry(1.4, 0.08, 3.8)), accentAmberMat);
  trimStripe.position.set(0, 1.22, 0.2);
  bodyPivot.add(trimStripe);

  // --- 2. Glazed Windscreen & Cabin Side Windows ---
  const windscreen = new THREE.Mesh(track(new THREE.BoxGeometry(1.22, 0.62, 0.92)), glassMat);
  windscreen.position.set(0, 1.72, -1.45);
  windscreen.rotation.x = 0.56;
  bodyPivot.add(windscreen);

  const sideWindows = new THREE.Mesh(track(new THREE.BoxGeometry(1.38, 0.44, 1.85)), glassMat);
  sideWindows.position.set(0, 1.62, -0.35);
  bodyPivot.add(sideWindows);

  // --- 3. High Cambered Main Wing + Dihedral Tips + Wing Struts ---
  const wingCenter = new THREE.Mesh(track(new THREE.BoxGeometry(8.8, 0.16, 1.56)), paintWhiteMat);
  wingCenter.position.set(0, 1.98, -0.45);
  wingCenter.castShadow = true;
  wingCenter.receiveShadow = true;
  bodyPivot.add(wingCenter);

  const wingStripe = new THREE.Mesh(track(new THREE.BoxGeometry(8.7, 0.17, 0.22)), accentBlueMat);
  wingStripe.position.set(0, 1.985, 0.06);
  bodyPivot.add(wingStripe);

  for (const side of [-1, 1] as const) {
    const tip = new THREE.Mesh(track(new THREE.BoxGeometry(1.05, 0.14, 1.32)), accentBlueMat);
    tip.position.set(side * 4.86, 2.08, -0.42);
    tip.rotation.z = side * 0.14;
    tip.castShadow = true;
    bodyPivot.add(tip);

    // Wing strut connecting mid-wing to lower fuselage
    const strut = new THREE.Mesh(track(new THREE.BoxGeometry(0.08, 1.68, 0.1)), darkMetalMat);
    strut.position.set(side * 1.78, 1.35, -0.45);
    strut.rotation.z = -side * 0.86;
    strut.castShadow = true;
    bodyPivot.add(strut);

    // Wingtip navigation lights (Red Port -X, Green Starboard +X)
    const navLight = new THREE.Mesh(
      track(new THREE.SphereGeometry(0.09, 8, 6)),
      side < 0 ? navRedMat : navGreenMat
    );
    navLight.position.set(side * 5.38, 2.15, -0.52);
    bodyPivot.add(navLight);
  }

  // --- 4. Empennage (Horizontal Stabilizer + Vertical Fin & Rudder) ---
  const hStab = new THREE.Mesh(track(new THREE.BoxGeometry(3.45, 0.11, 0.92)), paintWhiteMat);
  hStab.position.set(0, 1.34, 3.62);
  hStab.castShadow = true;
  bodyPivot.add(hStab);

  const vFinGeo = track(new THREE.BoxGeometry(0.14, 1.35, 1.12));
  const vFin = new THREE.Mesh(vFinGeo, paintWhiteMat);
  vFin.position.set(0, 1.98, 3.55);
  vFin.rotation.x = -0.28;
  vFin.castShadow = true;
  bodyPivot.add(vFin);

  const rudderCap = new THREE.Mesh(track(new THREE.BoxGeometry(0.16, 0.34, 0.95)), accentBlueMat);
  rudderCap.position.set(0, 2.55, 3.74);
  rudderCap.rotation.x = -0.24;
  bodyPivot.add(rudderCap);

  const tailStrobe = new THREE.Mesh(track(new THREE.SphereGeometry(0.09, 8, 6)), strobeMat);
  tailStrobe.position.set(0, 2.74, 3.92);
  bodyPivot.add(tailStrobe);

  // --- 5. Spinner & 2-Blade Animated Propeller + Blur Disc ---
  const propeller = new THREE.Group();
  propeller.position.set(0, 1.24, -3.14);
  bodyPivot.add(propeller);

  const spinnerGeo = track(new THREE.ConeGeometry(0.22, 0.42, 14));
  spinnerGeo.rotateX(-Math.PI / 2);
  const spinner = new THREE.Mesh(spinnerGeo, chromeMat);
  spinner.position.z = -0.16;
  propeller.add(spinner);

  const bladeGeo = track(new THREE.BoxGeometry(0.16, 1.88, 0.035));
  const blade = new THREE.Mesh(bladeGeo, darkMetalMat);
  blade.castShadow = true;
  propeller.add(blade);

  const tipGeo = track(new THREE.BoxGeometry(0.165, 0.18, 0.04));
  for (const sy of [-0.86, 0.86]) {
    const bt = new THREE.Mesh(tipGeo, accentAmberMat);
    bt.position.y = sy;
    propeller.add(bt);
  }

  const blurTex = track(createPropBlurTexture());
  const blurMat = track(
    new THREE.MeshBasicMaterial({
      map: blurTex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  const propBlur = new THREE.Mesh(track(new THREE.PlaneGeometry(1.94, 1.94)), blurMat);
  propBlur.position.set(0, 1.24, -3.15);
  propBlur.visible = false;
  bodyPivot.add(propBlur);

  // --- 6. Tricycle Landing Gear with Wheel Pants (tires rest cleanly at y = 0!) ---
  const wheelR = 0.24;
  const tireGeo = track(new THREE.CylinderGeometry(wheelR, wheelR, 0.16, 14));
  tireGeo.rotateZ(Math.PI / 2);
  const pantGeo = track(new THREE.BoxGeometry(0.22, 0.34, 0.68));

  const addWheel = (wx: number, wz: number, legTopY: number, legTopX: number) => {
    const wheel = new THREE.Mesh(tireGeo, tireMat);
    wheel.position.set(wx, wheelR, wz);
    wheel.castShadow = true;
    bodyPivot.add(wheel);

    const pant = new THREE.Mesh(pantGeo, paintWhiteMat);
    pant.position.set(wx, wheelR + 0.08, wz);
    bodyPivot.add(pant);

    const dx = wx - legTopX;
    const dy = legTopY - wheelR;
    const strutLen = Math.hypot(dx, dy);
    const strut = new THREE.Mesh(track(new THREE.CylinderGeometry(0.045, 0.055, strutLen, 8)), darkMetalMat);
    strut.position.set((wx + legTopX) * 0.5, (legTopY + wheelR) * 0.5, wz);
    strut.rotation.z = Math.atan2(dx, dy);
    bodyPivot.add(strut);
  };

  // Nose gear + Dual main gear
  addWheel(0, -2.35, 0.9, 0);
  addWheel(-1.12, 0.15, 0.92, -0.58);
  addWheel(1.12, 0.15, 0.92, 0.58);

  // --- 7. Nose Landing Light & Runway Pool ---
  const noseLamp = new THREE.Mesh(track(new THREE.SphereGeometry(0.11, 8, 6)), landingLightMat);
  noseLamp.position.set(0, 0.92, -3.06);
  bodyPivot.add(noseLamp);

  const landingPoolGrid = createConformingQuadGrid(5, 8, 11, 2.5, 22.5, 0.06);
  track(landingPoolGrid.geometry);
  const landingPool = new THREE.Mesh(landingPoolGrid.geometry, landingPoolMat);
  landingPool.frustumCulled = false;
  root.add(landingPool);

  // Ground contact shadow projected smoothly below aircraft
  const shadowMat = track(
    new THREE.MeshBasicMaterial({
      map: atlas.contactShadowMap,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    })
  );
  const shadow = new THREE.Mesh(track(new THREE.PlaneGeometry(9.8, 7.8)), shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, 0.04, 0.2);
  root.add(shadow);

  let lightsOnState = lightsInitiallyOn;

  return {
    root,
    bodyPivot,
    propeller,
    propBlur,
    shadow,
    landingPool,
    landingPoolGrid,
    setLights: (on: boolean) => {
      lightsOnState = on;
      landingLightMat.color.setHex(on ? 0xfff5d6 : 0x8a95a3);
      landingPoolMat.opacity = on ? 0.36 : 0;
      landingPool.visible = on;
    },
    updateVisuals: (propAngle: number, rpmNorm: number, elapsed: number, aglHeight: number) => {
      propeller.rotation.z = propAngle;
      const clampedRpm = Math.max(0, Math.min(1, rpmNorm));
      const showBlur = clampedRpm > 0.22;
      propBlur.visible = showBlur;
      if (showBlur) {
        blurMat.opacity = Math.min(0.68, (clampedRpm - 0.22) * 0.88);
        propBlur.rotation.z = propAngle * 0.35;
      }
      // Subtle tail strobe double-flash
      const flashCycle = elapsed % 1.4;
      const strobeOn = flashCycle < 0.08 || (flashCycle > 0.16 && flashCycle < 0.24);
      strobeMat.color.setHex(strobeOn ? 0xffffff : 0x334155);

      // Keep ground shadow planted smoothly at terrain below and fade gently with altitude
      shadow.position.y = Math.max(-aglHeight + 0.06, -45);
      const altFade = Math.max(0, 1 - aglHeight / 42);
      shadowMat.opacity = 0.58 * altFade;
      const altScale = 1 + Math.min(1.2, aglHeight * 0.025);
      shadow.scale.set(altScale, altScale, 1);
      shadow.visible = altFade > 0.03;

      const landingFade = Math.max(0, 1 - aglHeight / 13);
      landingPool.visible = lightsOnState && landingFade > 0.02;
      landingPoolMat.opacity = lightsOnState ? 0.36 * landingFade : 0;
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
