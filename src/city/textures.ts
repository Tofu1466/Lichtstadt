import * as THREE from 'three';
import { createSeededRandom } from './random';

export interface FacadeTextureSet {
  name: string;
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  baseRoughness: number;
  metalness: number;
  emissiveColor: number;
  repeatX: number;
  repeatY: number;
}

export interface CityTextureAtlas {
  asphaltMap: THREE.CanvasTexture;
  asphaltRoughness: THREE.CanvasTexture;
  sidewalkMap: THREE.CanvasTexture;
  sidewalkRoughness: THREE.CanvasTexture;
  grassMap: THREE.CanvasTexture;
  crosswalkMap: THREE.CanvasTexture;
  lampPoolMap: THREE.CanvasTexture;
  headlightPoolMap: THREE.CanvasTexture;
  coneFadeMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  broadleafClusterMap: THREE.CanvasTexture;
  pineBoughMap: THREE.CanvasTexture;
  palmFrondMap: THREE.CanvasTexture;
  barkMap: THREE.CanvasTexture;
  roofTileMap: THREE.CanvasTexture;
  terrainDetailMap: THREE.CanvasTexture;
  forestMudMap: THREE.CanvasTexture;
  billboardMaps: THREE.CanvasTexture[];
  facades: FacadeTextureSet[];
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function configureTexture(
  canvas: HTMLCanvasElement,
  {
    isColor,
    repeatX = 1,
    repeatY = 1,
    anisotropy,
    wrap = THREE.RepeatWrapping,
  }: {
    isColor: boolean;
    repeatX?: number;
    repeatY?: number;
    anisotropy: number;
    wrap?: THREE.Wrapping;
  }
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = wrap;
  tex.wrapT = wrap;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function buildAsphalt(anisotropy: number) {
  const size = 512;
  const [cColor, ctxC] = makeCanvas(size, size);
  const [cRough, ctxR] = makeCanvas(size, size);
  const rng = createSeededRandom(101);

  ctxC.fillStyle = '#1f232b';
  ctxC.fillRect(0, 0, size, size);

  ctxR.fillStyle = '#d4d4d4';
  ctxR.fillRect(0, 0, size, size);

  // Subtle aggregate grain
  for (let i = 0; i < 11000; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const v = 22 + Math.floor(rng() * 20);
    ctxC.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctxC.fillRect(x, y, 2, 2);

    const rv = 185 + Math.floor(rng() * 50);
    ctxR.fillStyle = `rgb(${rv},${rv},${rv})`;
    ctxR.fillRect(x, y, 3, 3);
  }

  // Smooth damp puddle patches wrapped seamlessly across tile boundaries
  for (let i = 0; i < 20; i++) {
    const px = rng() * size;
    const py = rng() * size;
    const r = 34 + rng() * 66;
    for (let dy = -size; dy <= size; dy += size) {
      if (py + dy + r < 0 || py + dy - r > size) continue;
      for (let dx = -size; dx <= size; dx += size) {
        if (px + dx + r < 0 || px + dx - r > size) continue;
        const cx = px + dx;
        const cy = py + dy;
        const gC = ctxC.createRadialGradient(cx, cy, 2, cx, cy, r);
        gC.addColorStop(0, 'rgba(12, 15, 22, 0.36)');
        gC.addColorStop(1, 'rgba(12, 15, 22, 0)');
        ctxC.fillStyle = gC;
        ctxC.fillRect(cx - r, cy - r, r * 2, r * 2);

        const gR = ctxR.createRadialGradient(cx, cy, 2, cx, cy, r);
        gR.addColorStop(0, 'rgba(118, 118, 118, 0.72)');
        gR.addColorStop(0.55, 'rgba(155, 155, 155, 0.38)');
        gR.addColorStop(1, 'rgba(212, 212, 212, 0)');
        ctxR.fillStyle = gR;
        ctxR.fillRect(cx - r, cy - r, r * 2, r * 2);
      }
    }
  }

  // Softly feathered tire wear lanes (no hard-edged rectangular bands)
  for (const lane of [0.24, 0.37, 0.63, 0.76]) {
    const cx = size * lane;
    const hw = 24;
    const gLaneC = ctxC.createLinearGradient(cx - hw, 0, cx + hw, 0);
    gLaneC.addColorStop(0, 'rgba(10, 12, 16, 0)');
    gLaneC.addColorStop(0.5, 'rgba(10, 12, 16, 0.14)');
    gLaneC.addColorStop(1, 'rgba(10, 12, 16, 0)');
    ctxC.fillStyle = gLaneC;
    ctxC.fillRect(cx - hw, 0, hw * 2, size);

    const gLaneR = ctxR.createLinearGradient(cx - hw, 0, cx + hw, 0);
    gLaneR.addColorStop(0, 'rgba(150, 150, 150, 0)');
    gLaneR.addColorStop(0.5, 'rgba(150, 150, 150, 0.22)');
    gLaneR.addColorStop(1, 'rgba(150, 150, 150, 0)');
    ctxR.fillStyle = gLaneR;
    ctxR.fillRect(cx - hw, 0, hw * 2, size);
  }

  return {
    map: configureTexture(cColor, { isColor: true, anisotropy }),
    roughness: configureTexture(cRough, { isColor: false, anisotropy }),
  };
}

function buildSidewalk(anisotropy: number) {
  const size = 512;
  const [cColor, ctxC] = makeCanvas(size, size);
  const [cRough, ctxR] = makeCanvas(size, size);
  const rng = createSeededRandom(202);

  ctxC.fillStyle = '#555b66';
  ctxC.fillRect(0, 0, size, size);
  ctxR.fillStyle = '#c8c8c8';
  ctxR.fillRect(0, 0, size, size);

  const tiles = 8;
  const step = size / tiles;
  for (let y = 0; y < tiles; y++) {
    for (let x = 0; x < tiles; x++) {
      const shade = 82 + Math.floor(rng() * 18);
      ctxC.fillStyle = `rgb(${shade},${shade + 3},${shade + 7})`;
      ctxC.fillRect(x * step + 2, y * step + 2, step - 4, step - 4);

      const rs = 155 + Math.floor(rng() * 48);
      ctxR.fillStyle = `rgb(${rs},${rs},${rs})`;
      ctxR.fillRect(x * step + 2, y * step + 2, step - 4, step - 4);
    }
  }

  for (let i = 0; i < 3500; i++) {
    const v = 65 + Math.floor(rng() * 45);
    ctxC.fillStyle = `rgba(${v},${v},${v},0.2)`;
    ctxC.fillRect(rng() * size, rng() * size, 2, 2);
  }

  return {
    map: configureTexture(cColor, { isColor: true, repeatX: 4, repeatY: 4, anisotropy }),
    roughness: configureTexture(cRough, { isColor: false, repeatX: 4, repeatY: 4, anisotropy }),
  };
}

function buildGrass(anisotropy: number) {
  const size = 256;
  const [c, ctx] = makeCanvas(size, size);
  const rng = createSeededRandom(303);

  ctx.fillStyle = '#2d4b37';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 4200; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 34 + Math.floor(rng() * 24);
    const g = 68 + Math.floor(rng() * 34);
    const b = 42 + Math.floor(rng() * 22);
    ctx.fillStyle = `rgba(${r},${g},${b},0.65)`;
    ctx.fillRect(x, y, 2 + rng() * 3, 2 + rng() * 3);
  }

  return configureTexture(c, { isColor: true, repeatX: 5, repeatY: 5, anisotropy });
}

function buildCrosswalk(anisotropy: number) {
  const [c, ctx] = makeCanvas(256, 128);
  ctx.clearRect(0, 0, 256, 128);
  ctx.fillStyle = 'rgba(232, 236, 240, 0.86)';
  const stripes = 6;
  const stripeW = 24;
  const gap = (256 - stripes * stripeW) / (stripes + 1);
  for (let i = 0; i < stripes; i++) {
    const x = gap + i * (stripeW + gap);
    ctx.fillRect(x, 10, stripeW, 108);
  }
  return configureTexture(c, {
    isColor: true,
    anisotropy,
    wrap: THREE.ClampToEdgeWrapping,
  });
}

function buildRadialGlow(inner: string, mid: string, outer: string, size = 256) {
  const [c, ctx] = makeCanvas(size, size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(0.42, mid);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return configureTexture(c, {
    isColor: true,
    anisotropy: 1,
    wrap: THREE.ClampToEdgeWrapping,
  });
}

function buildHeadlightPool() {
  const w = 256;
  const h = 256;
  const [c, ctx] = makeCanvas(w, h);
  const img = ctx.createImageData(w, h);
  const data = img.data;

  const smoothstep = (e0: number, e1: number, x: number) => {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };

  for (let py = 0; py < h; py++) {
    // v = 0 at bumper (bottom row), v = 1 at far tip (top row)
    const v = 1 - py / (h - 1);
    const entry = smoothstep(0.0, 0.06, v);
    const edgeV = 1 - smoothstep(0.65, 1.0, v);
    const lengthFade = Math.pow(Math.max(0, 1 - v), 1.45);

    // Smooth automotive low-beam fan: narrow at lamps (v=0), flaring outward ahead
    const flare = Math.pow(v, 0.72);
    const centerOffset = 0.12 + flare * 0.27;
    const sigma = 0.07 + flare * 0.41;
    const invSigmaSq = 1 / (sigma * sigma);

    // Gentle center bridge fades in past the bumper so twin beams merge naturally with zero X-seam
    const bridgeStrength = smoothstep(0.04, 0.34, v) * 0.38;
    const bridgeSigma = 0.16 + flare * 0.46;
    const invBridgeSq = 1 / (bridgeSigma * bridgeSigma);

    for (let px = 0; px < w; px++) {
      const x = (px / (w - 1)) * 2 - 1; // -1 left .. +1 right
      const edgeH = 1 - smoothstep(0.56, 1.0, Math.abs(x));

      const dl = x + centerOffset;
      const dr = x - centerOffset;
      const gL = Math.exp(-dl * dl * invSigmaSq * 1.35);
      const gR = Math.exp(-dr * dr * invSigmaSq * 1.35);
      const bridge = Math.exp(-x * x * invBridgeSq * 1.45) * bridgeStrength;

      const raw = gL * 0.9 + gR * 0.9 + bridge;
      const beam = 1 - Math.exp(-raw * 1.05);
      const alpha = Math.max(0, Math.min(1, beam * entry * edgeV * lengthFade * edgeH * 0.92));

      const idx = (py * w + px) * 4;
      data[idx] = 255;
      data[idx + 1] = Math.round(246 - v * 16);
      data[idx + 2] = Math.round(224 - v * 36);
      data[idx + 3] = Math.round(alpha * 255);
    }
  }

  ctx.putImageData(img, 0, 0);

  return configureTexture(c, {
    isColor: true,
    anisotropy: 4,
    wrap: THREE.ClampToEdgeWrapping,
  });
}

function buildConeFade() {
  const [c, ctx] = makeCanvas(64, 256);
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
  g.addColorStop(0.28, 'rgba(255, 255, 255, 0.36)');
  g.addColorStop(0.7, 'rgba(255, 255, 255, 0.08)');
  g.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 256);
  return configureTexture(c, {
    isColor: false,
    anisotropy: 1,
    wrap: THREE.ClampToEdgeWrapping,
  });
}

function buildBillboard(
  anisotropy: number,
  bgTop: string,
  bgBot: string,
  accent: string,
  title: string,
  subtitle: string
) {
  const [c, ctx] = makeCanvas(512, 256);
  const g = ctx.createLinearGradient(0, 0, 512, 256);
  g.addColorStop(0, bgTop);
  g.addColorStop(1, bgBot);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 256);

  // Geometric light accent bars
  ctx.fillStyle = accent;
  ctx.globalAlpha = 0.22;
  ctx.beginPath();
  ctx.arc(430, 128, 120, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillRect(36, 44, 68, 6);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 54px "Oxanium", "Plus Jakarta Sans", sans-serif';
  ctx.fillText(title, 36, 134);

  ctx.fillStyle = accent;
  ctx.font = '600 22px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(subtitle, 38, 178);

  return configureTexture(c, {
    isColor: true,
    anisotropy,
    wrap: THREE.ClampToEdgeWrapping,
  });
}

interface FacadeRecipe {
  name: string;
  seed: number;
  wallColor: string;
  trimColor: string;
  cols: number;
  rows: number;
  padX: number;
  padY: number;
  litChance: number;
  warmPalette: string[];
  coolPalette: string[];
  glassy: boolean;
  baseRoughness: number;
  metalness: number;
  emissiveColor: number;
  horizontalBands?: boolean;
  storefront?: boolean;
}

function buildFacadeSet(recipe: FacadeRecipe, anisotropy: number): FacadeTextureSet {
  const w = 512;
  const h = 512;
  const [cColor, ctxC] = makeCanvas(w, h);
  const [cEmis, ctxE] = makeCanvas(w, h);
  const [cRough, ctxR] = makeCanvas(w, h);
  const rng = createSeededRandom(recipe.seed);

  ctxC.fillStyle = recipe.wallColor;
  ctxC.fillRect(0, 0, w, h);

  ctxE.fillStyle = '#000000';
  ctxE.fillRect(0, 0, w, h);

  const wallR = recipe.glassy ? 90 : 210;
  ctxR.fillStyle = `rgb(${wallR},${wallR},${wallR})`;
  ctxR.fillRect(0, 0, w, h);

  const cellW = w / recipe.cols;
  const cellH = h / recipe.rows;

  // Optional architectural horizontal slab bands
  if (recipe.horizontalBands) {
    ctxC.fillStyle = recipe.trimColor;
    for (let r = 0; r < recipe.rows; r++) {
      ctxC.fillRect(0, r * cellH, w, Math.max(4, recipe.padY * 0.65));
    }
  }

  for (let r = 0; r < recipe.rows; r++) {
    const isFloorBandLit = rng() < 0.25;
    for (let c = 0; c < recipe.cols; c++) {
      const wx = c * cellW + recipe.padX;
      const wy = r * cellH + recipe.padY;
      const ww = cellW - recipe.padX * 2;
      const wh = cellH - recipe.padY * 2;

      // Subtle window tint variation on albedo
      const glassTone = recipe.glassy
        ? `rgb(${26 + Math.floor(rng() * 24)},${42 + Math.floor(rng() * 28)},${62 + Math.floor(rng() * 34)})`
        : `rgb(${20 + Math.floor(rng() * 16)},${26 + Math.floor(rng() * 18)},${38 + Math.floor(rng() * 22)})`;
      ctxC.fillStyle = glassTone;
      ctxC.fillRect(wx, wy, ww, wh);

      // Satin glass roughness (prevents harsh mirror blowout against sun/moon/studio env)
      ctxR.fillStyle = recipe.glassy ? 'rgb(112,112,112)' : 'rgb(128,128,128)';
      ctxR.fillRect(wx, wy, ww, wh);

      // Mullion crossbars for realism
      if (!recipe.glassy && ww > 18) {
        ctxC.fillStyle = recipe.trimColor;
        ctxC.fillRect(wx + ww * 0.5 - 1, wy, 2, wh);
      }

      const chance = isFloorBandLit ? recipe.litChance * 1.45 : recipe.litChance;
      if (rng() < chance) {
        const useWarm = rng() < 0.68;
        const palette = useWarm ? recipe.warmPalette : recipe.coolPalette;
        const col = palette[Math.floor(rng() * palette.length)];
        const dim = 0.45 + rng() * 0.55;
        ctxE.save();
        ctxE.globalAlpha = dim;
        ctxE.fillStyle = col;
        ctxE.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);
        // Subtle interior ceiling glow gradient
        const grad = ctxE.createLinearGradient(0, wy, 0, wy + wh);
        grad.addColorStop(0, 'rgba(255,255,255,0.28)');
        grad.addColorStop(0.5, 'rgba(0,0,0,0)');
        grad.addColorStop(1, 'rgba(0,0,0,0.42)');
        ctxE.fillStyle = grad;
        ctxE.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);
        ctxE.restore();

        // Slightly brighten window base albedo too
        ctxC.save();
        ctxC.globalAlpha = 0.22;
        ctxC.fillStyle = col;
        ctxC.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);
        ctxC.restore();
      }
    }
  }

  return {
    name: recipe.name,
    map: configureTexture(cColor, { isColor: true, anisotropy }),
    emissiveMap: configureTexture(cEmis, { isColor: true, anisotropy }),
    roughnessMap: configureTexture(cRough, { isColor: false, anisotropy }),
    baseRoughness: recipe.baseRoughness,
    metalness: recipe.metalness,
    emissiveColor: recipe.emissiveColor,
    repeatX: 1,
    repeatY: 1,
  };
}

export function createCityTextureAtlas(anisotropy: number): CityTextureAtlas {
  const asphalt = buildAsphalt(anisotropy);
  const sidewalk = buildSidewalk(anisotropy);
  const grassMap = buildGrass(anisotropy);
  const crosswalkMap = buildCrosswalk(anisotropy);
  const lampPoolMap = buildRadialGlow(
    'rgba(255, 206, 130, 0.72)',
    'rgba(255, 168, 86, 0.28)',
    'rgba(255, 140, 60, 0)'
  );
  const headlightPoolMap = buildHeadlightPool();
  const coneFadeMap = buildConeFade();
  const contactShadowMap = buildRadialGlow(
    'rgba(0, 0, 0, 0.76)',
    'rgba(0, 0, 0, 0.36)',
    'rgba(0, 0, 0, 0)'
  );

  const broadleafClusterMap = buildBroadleafCluster(anisotropy);
  const pineBoughMap = buildPineBough(anisotropy);
  const palmFrondMap = buildPalmFrond(anisotropy);
  const barkMap = buildBark(anisotropy);
  const roofTileMap = buildRoofTile(anisotropy);
  const terrainDetailMap = buildTerrainDetail(anisotropy);
  const forestMudMap = buildForestMud(anisotropy);

  const billboardMaps = [
    buildBillboard(anisotropy, '#13213e', '#0c1222', '#f5a553', 'LICHTWERK', 'ARCHITEKTUR & DESIGN'),
    buildBillboard(anisotropy, '#1b1730', '#12263a', '#4fd1c5', 'NORDKRAFT', 'ENERGIE DER STADT'),
    buildBillboard(anisotropy, '#2d1a1f', '#12151f', '#f27059', 'ATELIER 09', 'HAFEN & GALERIE'),
    buildBillboard(anisotropy, '#10242c', '#183642', '#ffd166', 'KRONENHOF', 'HOTEL & SKYBAR'),
  ];

  const warm = ['#ffd494', '#ffbe73', '#ffe5bd', '#ffad5e'];
  const cool = ['#cfe4ff', '#9ec8f5', '#dcecff', '#b8e0e8'];

  const facades: FacadeTextureSet[] = [
    buildFacadeSet(
      {
        name: 'glass_tower',
        seed: 11,
        wallColor: '#1f2b3a',
        trimColor: '#364659',
        cols: 12,
        rows: 16,
        padX: 3,
        padY: 4,
        litChance: 0.44,
        warmPalette: warm,
        coolPalette: cool,
        glassy: true,
        baseRoughness: 0.72,
        metalness: 0.38,
        emissiveColor: 0xffffff,
        horizontalBands: true,
      },
      anisotropy
    ),
    buildFacadeSet(
      {
        name: 'limestone_mid',
        seed: 22,
        wallColor: '#665f56',
        trimColor: '#4c463e',
        cols: 8,
        rows: 10,
        padX: 10,
        padY: 11,
        litChance: 0.46,
        warmPalette: warm,
        coolPalette: ['#e6e9ef', '#d4e2f2'],
        glassy: false,
        baseRoughness: 0.92,
        metalness: 0.05,
        emissiveColor: 0xffffff,
        horizontalBands: true,
      },
      anisotropy
    ),
    buildFacadeSet(
      {
        name: 'dark_steel',
        seed: 33,
        wallColor: '#1e222b',
        trimColor: '#363d4c',
        cols: 10,
        rows: 14,
        padX: 5,
        padY: 6,
        litChance: 0.48,
        warmPalette: warm,
        coolPalette: cool,
        glassy: true,
        baseRoughness: 0.74,
        metalness: 0.34,
        emissiveColor: 0xffffff,
        horizontalBands: false,
      },
      anisotropy
    ),
    buildFacadeSet(
      {
        name: 'terracotta_city',
        seed: 44,
        wallColor: '#5c3f36',
        trimColor: '#422c25',
        cols: 7,
        rows: 9,
        padX: 12,
        padY: 12,
        litChance: 0.42,
        warmPalette: ['#ffcf88', '#ffb766', '#ffe3b3'],
        coolPalette: ['#d8e2ec'],
        glassy: false,
        baseRoughness: 0.95,
        metalness: 0.04,
        emissiveColor: 0xffffff,
        horizontalBands: true,
      },
      anisotropy
    ),
    buildFacadeSet(
      {
        name: 'silver_modern',
        seed: 55,
        wallColor: '#4b5461',
        trimColor: '#667282',
        cols: 12,
        rows: 12,
        padX: 4,
        padY: 6,
        litChance: 0.4,
        warmPalette: warm,
        coolPalette: cool,
        glassy: true,
        baseRoughness: 0.74,
        metalness: 0.36,
        emissiveColor: 0xffffff,
        horizontalBands: true,
      },
      anisotropy
    ),
  ];

  const allTextures: THREE.Texture[] = [
    asphalt.map,
    asphalt.roughness,
    sidewalk.map,
    sidewalk.roughness,
    grassMap,
    crosswalkMap,
    lampPoolMap,
    headlightPoolMap,
    coneFadeMap,
    contactShadowMap,
    broadleafClusterMap,
    pineBoughMap,
    palmFrondMap,
    barkMap,
    roofTileMap,
    terrainDetailMap,
    forestMudMap,
    ...billboardMaps,
    ...facades.flatMap((f) => [f.map, f.emissiveMap, f.roughnessMap]),
  ];

  return {
    asphaltMap: asphalt.map,
    asphaltRoughness: asphalt.roughness,
    sidewalkMap: sidewalk.map,
    sidewalkRoughness: sidewalk.roughness,
    grassMap,
    crosswalkMap,
    lampPoolMap,
    headlightPoolMap,
    coneFadeMap,
    contactShadowMap,
    broadleafClusterMap,
    pineBoughMap,
    palmFrondMap,
    barkMap,
    roofTileMap,
    terrainDetailMap,
    forestMudMap,
    billboardMaps,
    facades,
    dispose: () => {
      for (const tex of allTextures) tex.dispose();
    },
  };
}

function buildBroadleafCluster(anisotropy: number) {
  const size = 256;
  const [c, ctx] = makeCanvas(size, size);
  const rng = createSeededRandom(901);
  ctx.clearRect(0, 0, size, size);

  // Subtle dark twig skeleton radiating from bottom center
  ctx.strokeStyle = '#3b2f24';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  for (let i = 0; i < 5; i++) {
    const ang = -Math.PI * 0.85 + (i / 4) * Math.PI * 0.7;
    ctx.beginPath();
    ctx.moveTo(size * 0.5, size * 0.78);
    ctx.lineTo(
      size * 0.5 + Math.cos(ang) * (72 + rng() * 24),
      size * 0.6 + Math.sin(ang) * (76 + rng() * 22)
    );
    ctx.stroke();
  }

  // Painted organic cluster of individual leaf silhouettes (no round disc look)
  for (let i = 0; i < 155; i++) {
    const spreadAng = rng() * Math.PI * 2;
    const dist = Math.pow(rng(), 0.62) * 96;
    const lx = size * 0.5 + Math.cos(spreadAng) * dist * 1.05;
    const ly = size * 0.48 + Math.sin(spreadAng) * dist * 0.9;
    const rx = 10 + rng() * 11;
    const ry = 5 + rng() * 6;
    const rot = spreadAng + (rng() - 0.5) * 1.2;

    const shade = 0.74 + rng() * 0.42;
    const r = Math.min(255, Math.round((86 + rng() * 34) * shade));
    const g = Math.min(255, Math.round((122 + rng() * 42) * shade));
    const b = Math.min(255, Math.round((64 + rng() * 26) * shade));

    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(rot);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.beginPath();
    ctx.moveTo(-rx, 0);
    ctx.quadraticCurveTo(0, -ry * 1.3, rx, 0);
    ctx.quadraticCurveTo(0, ry * 1.3, -rx, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  return configureTexture(c, {
    isColor: true,
    anisotropy,
    wrap: THREE.ClampToEdgeWrapping,
  });
}

function buildPineBough(anisotropy: number) {
  const size = 256;
  const [c, ctx] = makeCanvas(size, size);
  const rng = createSeededRandom(902);
  ctx.clearRect(0, 0, size, size);

  const cx = size * 0.5;
  const cy = size * 0.5;

  // Star-shaped radiating evergreen boughs with sharp needle tufts
  const arms = 11;
  for (let a = 0; a < arms; a++) {
    const baseAngle = (a / arms) * Math.PI * 2 + (rng() - 0.5) * 0.25;
    const len = 84 + rng() * 32;
    const ex = cx + Math.cos(baseAngle) * len;
    const ey = cy + Math.sin(baseAngle) * len;

    ctx.strokeStyle = '#332920';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    const steps = 26;
    for (let s = 2; s <= steps; s++) {
      const t = s / steps;
      const bx = cx + Math.cos(baseAngle) * len * t;
      const by = cy + Math.sin(baseAngle) * len * t;
      const needleLen = (1 - t * 0.65) * (16 + rng() * 14);
      const bright = 0.78 + t * 0.42 + rng() * 0.16;
      const r = Math.min(255, Math.round(52 * bright));
      const g = Math.min(255, Math.round(122 * bright));
      const b = Math.min(255, Math.round(54 * bright));
      ctx.strokeStyle = `rgb(${r},${g},${b})`;
      ctx.lineWidth = 3.2;
      for (const side of [-1, 1]) {
        const na = baseAngle + side * (0.65 + rng() * 0.38);
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + Math.cos(na) * needleLen, by + Math.sin(na) * needleLen);
        ctx.stroke();
      }
    }
  }

  return configureTexture(c, {
    isColor: true,
    anisotropy,
    wrap: THREE.ClampToEdgeWrapping,
  });
}

function buildPalmFrond(anisotropy: number) {
  const w = 128;
  const h = 256;
  const [c, ctx] = makeCanvas(w, h);
  const rng = createSeededRandom(903);
  ctx.clearRect(0, 0, w, h);

  // Central spine
  ctx.strokeStyle = '#526b32';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(w * 0.5, h);
  ctx.lineTo(w * 0.5, 8);
  ctx.stroke();

  // Feathered leaflets tapering at base and tip
  const pairs = 26;
  for (let i = 0; i < pairs; i++) {
    const t = i / (pairs - 1);
    const y = h - 18 - t * (h - 32);
    const env = Math.sin(t * Math.PI);
    const len = 14 + env * 46;
    for (const side of [-1, 1]) {
      const shade = 0.78 + rng() * 0.34;
      const r = Math.min(255, Math.round(78 * shade));
      const g = Math.min(255, Math.round(118 * shade));
      const b = Math.min(255, Math.round(52 * shade));
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.beginPath();
      ctx.moveTo(w * 0.5, y);
      ctx.quadraticCurveTo(
        w * 0.5 + side * len * 0.55,
        y - 8 - rng() * 4,
        w * 0.5 + side * len,
        y + 5
      );
      ctx.quadraticCurveTo(
        w * 0.5 + side * len * 0.45,
        y + 3,
        w * 0.5,
        y + 5
      );
      ctx.closePath();
      ctx.fill();
    }
  }

  return configureTexture(c, {
    isColor: true,
    anisotropy,
    wrap: THREE.ClampToEdgeWrapping,
  });
}

function buildBark(anisotropy: number) {
  const size = 256;
  const [c, ctx] = makeCanvas(size, size);
  const rng = createSeededRandom(904);

  ctx.fillStyle = '#4c3a2e';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 180; i++) {
    const x = rng() * size;
    const w = 2 + rng() * 6;
    const tone = 42 + Math.floor(rng() * 42);
    ctx.fillStyle = `rgba(${tone + 14},${tone + 2},${tone - 8},0.55)`;
    ctx.fillRect(x, 0, w, size);
  }
  for (let i = 0; i < 900; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const dark = rng() < 0.5;
    ctx.fillStyle = dark ? 'rgba(20,14,10,0.28)' : 'rgba(110,88,70,0.22)';
    ctx.fillRect(x, y, 2, 10 + rng() * 24);
  }

  return configureTexture(c, {
    isColor: true,
    repeatX: 1,
    repeatY: 2,
    anisotropy,
  });
}

function buildRoofTile(anisotropy: number) {
  const size = 256;
  const [c, ctx] = makeCanvas(size, size);
  const rng = createSeededRandom(905);

  ctx.fillStyle = '#5c3c31';
  ctx.fillRect(0, 0, size, size);
  const rows = 12;
  const cols = 10;
  const rh = size / rows;
  const cw = size / cols;

  for (let r = 0; r < rows; r++) {
    const offset = r % 2 === 0 ? 0 : cw * 0.5;
    for (let col = -1; col <= cols; col++) {
      const shade = 0.8 + rng() * 0.35;
      const cr = Math.min(255, Math.round(126 * shade));
      const cg = Math.min(255, Math.round(78 * shade));
      const cb = Math.min(255, Math.round(62 * shade));
      ctx.fillStyle = `rgb(${cr},${cg},${cb})`;
      ctx.fillRect(col * cw + offset + 1, r * rh + 1, cw - 2, rh - 2);
      ctx.fillStyle = 'rgba(20,10,8,0.26)';
      ctx.fillRect(col * cw + offset, r * rh + rh - 3, cw, 3);
    }
  }

  return configureTexture(c, {
    isColor: true,
    repeatX: 2,
    repeatY: 2,
    anisotropy,
  });
}

function buildTerrainDetail(anisotropy: number) {
  const size = 512;
  const [c, ctx] = makeCanvas(size, size);
  const rng = createSeededRandom(906);

  ctx.fillStyle = '#d4d4d4';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 16000; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const v = 175 + Math.floor(rng() * 75);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, y, 2 + rng() * 4, 2 + rng() * 4);
  }
  for (let i = 0; i < 45; i++) {
    const px = rng() * size;
    const py = rng() * size;
    const r = 18 + rng() * 52;
    const g = ctx.createRadialGradient(px, py, 2, px, py, r);
    const v = rng() < 0.5 ? 145 : 235;
    g.addColorStop(0, `rgba(${v},${v},${v},0.22)`);
    g.addColorStop(1, `rgba(${v},${v},${v},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(px - r, py - r, r * 2, r * 2);
  }

  return configureTexture(c, {
    isColor: true,
    repeatX: 34,
    repeatY: 20,
    anisotropy,
  });
}

function buildForestMud(anisotropy: number) {
  const size = 512;
  const [c, ctx] = makeCanvas(size, size);
  const rng = createSeededRandom(907);

  // Damp earthy base soil
  ctx.fillStyle = '#4a3726';
  ctx.fillRect(0, 0, size, size);

  // Soft mossy dirt shoulders along left/right edges (u = 0..0.14 & 0.86..1.0)
  const leftEdge = ctx.createLinearGradient(0, 0, size * 0.2, 0);
  leftEdge.addColorStop(0, 'rgba(46, 56, 30, 0.82)');
  leftEdge.addColorStop(0.55, 'rgba(62, 50, 32, 0.35)');
  leftEdge.addColorStop(1, 'rgba(74, 55, 38, 0)');
  ctx.fillStyle = leftEdge;
  ctx.fillRect(0, 0, size * 0.22, size);

  const rightEdge = ctx.createLinearGradient(size, 0, size * 0.8, 0);
  rightEdge.addColorStop(0, 'rgba(46, 56, 30, 0.82)');
  rightEdge.addColorStop(0.55, 'rgba(62, 50, 32, 0.35)');
  rightEdge.addColorStop(1, 'rgba(74, 55, 38, 0)');
  ctx.fillStyle = rightEdge;
  ctx.fillRect(size * 0.78, 0, size * 0.22, size);

  // Two dark compacted muddy wheel ruts
  for (const rutX of [size * 0.30, size * 0.70]) {
    const grad = ctx.createLinearGradient(rutX - 48, 0, rutX + 48, 0);
    grad.addColorStop(0, 'rgba(38, 26, 17, 0)');
    grad.addColorStop(0.5, 'rgba(32, 21, 13, 0.65)');
    grad.addColorStop(1, 'rgba(38, 26, 17, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(rutX - 52, 0, 104, size);
  }

  // Slight raised grassy/loamy center crown
  const centerGrad = ctx.createLinearGradient(size * 0.42, 0, size * 0.58, 0);
  centerGrad.addColorStop(0, 'rgba(66, 62, 34, 0)');
  centerGrad.addColorStop(0.5, 'rgba(64, 62, 36, 0.36)');
  centerGrad.addColorStop(1, 'rgba(66, 62, 34, 0)');
  ctx.fillStyle = centerGrad;
  ctx.fillRect(size * 0.4, 0, size * 0.2, size);

  // Organic damp mud puddles & dark blotches
  for (let i = 0; i < 48; i++) {
    const px = size * (0.14 + rng() * 0.72);
    const py = rng() * size;
    const rx = 14 + rng() * 34;
    const ry = 22 + rng() * 58;
    const dark = rng() < 0.68;
    const col = dark ? '30, 20, 12' : '96, 74, 48';
    const g = ctx.createRadialGradient(px, py, 2, px, py, Math.max(rx, ry));
    g.addColorStop(0, `rgba(${col}, 0.36)`);
    g.addColorStop(1, `rgba(${col}, 0)`);
    ctx.save();
    ctx.translate(px, py);
    ctx.scale(rx / Math.max(rx, ry), ry / Math.max(rx, ry));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(rx, ry), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Fine grit, gravel pebbles & pine needles
  for (let i = 0; i < 9500; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const t = rng();
    if (t < 0.42) {
      ctx.fillStyle = 'rgba(34, 24, 16, 0.55)';
    } else if (t < 0.75) {
      ctx.fillStyle = 'rgba(104, 80, 56, 0.42)';
    } else {
      ctx.fillStyle = 'rgba(64, 72, 40, 0.38)';
    }
    const w = 1 + rng() * 3.5;
    const h = 1 + rng() * 3.5;
    ctx.fillRect(x, y, w, h);
  }

  return configureTexture(c, {
    isColor: true,
    repeatX: 1,
    repeatY: 1,
    anisotropy,
  });
}
