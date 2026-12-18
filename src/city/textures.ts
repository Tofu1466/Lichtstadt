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

  ctxR.fillStyle = '#b4b4b4';
  ctxR.fillRect(0, 0, size, size);

  // Subtle aggregate grain
  for (let i = 0; i < 11000; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const v = 24 + Math.floor(rng() * 24);
    ctxC.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
    ctxC.fillRect(x, y, 2, 2);

    const rv = 150 + Math.floor(rng() * 65);
    ctxR.fillStyle = `rgb(${rv},${rv},${rv})`;
    ctxR.fillRect(x, y, 3, 3);
  }

  // Smooth damp puddle patches (dark low roughness)
  for (let i = 0; i < 20; i++) {
    const px = rng() * size;
    const py = rng() * size;
    const r = 34 + rng() * 66;
    const gC = ctxC.createRadialGradient(px, py, 2, px, py, r);
    gC.addColorStop(0, 'rgba(14, 17, 24, 0.34)');
    gC.addColorStop(1, 'rgba(14, 17, 24, 0)');
    ctxC.fillStyle = gC;
    ctxC.fillRect(px - r, py - r, r * 2, r * 2);

    const gR = ctxR.createRadialGradient(px, py, 2, px, py, r);
    gR.addColorStop(0, 'rgba(30, 30, 30, 0.85)');
    gR.addColorStop(0.55, 'rgba(70, 70, 70, 0.45)');
    gR.addColorStop(1, 'rgba(180, 180, 180, 0)');
    ctxR.fillStyle = gR;
    ctxR.fillRect(px - r, py - r, r * 2, r * 2);
  }

  // Subtle tire wear lanes
  for (const lane of [0.24, 0.37, 0.63, 0.76]) {
    ctxC.fillStyle = 'rgba(10, 12, 16, 0.14)';
    ctxC.fillRect(size * lane - 14, 0, 28, size);
    ctxR.fillStyle = 'rgba(95, 95, 95, 0.25)';
    ctxR.fillRect(size * lane - 14, 0, 28, size);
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
  const [c, ctx] = makeCanvas(256, 512);
  ctx.clearRect(0, 0, 256, 512);
  const g = ctx.createRadialGradient(128, 495, 8, 128, 220, 260);
  g.addColorStop(0, 'rgba(255, 248, 226, 0.72)');
  g.addColorStop(0.4, 'rgba(255, 240, 200, 0.28)');
  g.addColorStop(1, 'rgba(255, 235, 190, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(96, 512);
  ctx.lineTo(160, 512);
  ctx.lineTo(256, 0);
  ctx.lineTo(0, 0);
  ctx.closePath();
  ctx.fill();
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

      // Glossy glass roughness
      ctxR.fillStyle = recipe.glassy ? 'rgb(28,28,28)' : 'rgb(45,45,45)';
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

  const billboardMaps = [
    buildBillboard(anisotropy, '#13213e', '#0c1222', '#f5a553', 'LICHTWERK', 'ARCHITEKTUR & DESIGN'),
    buildBillboard(anisotropy, '#1b1730', '#12263a', '#4fd1c5', 'NORDKRAFT', 'ENERGIE DER STADT'),
    buildBillboard(anisotropy, '#2d1a1f', '#12151f', '#f27059', 'ATELIER 09', 'GALERIE AM PARK'),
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
        baseRoughness: 0.48,
        metalness: 0.68,
        emissiveColor: 0xffffff,
        horizontalBands: true,
      },
      anisotropy
    ),
    buildFacadeSet(
      {
        name: 'limestone_mid',
        seed: 22,
        wallColor: '#7a7268',
        trimColor: '#5c554c',
        cols: 8,
        rows: 10,
        padX: 10,
        padY: 11,
        litChance: 0.46,
        warmPalette: warm,
        coolPalette: ['#e6e9ef', '#d4e2f2'],
        glassy: false,
        baseRoughness: 0.9,
        metalness: 0.08,
        emissiveColor: 0xffffff,
        horizontalBands: true,
      },
      anisotropy
    ),
    buildFacadeSet(
      {
        name: 'dark_steel',
        seed: 33,
        wallColor: '#232730',
        trimColor: '#434b5c',
        cols: 10,
        rows: 14,
        padX: 5,
        padY: 6,
        litChance: 0.48,
        warmPalette: warm,
        coolPalette: cool,
        glassy: true,
        baseRoughness: 0.56,
        metalness: 0.55,
        emissiveColor: 0xffffff,
        horizontalBands: false,
      },
      anisotropy
    ),
    buildFacadeSet(
      {
        name: 'terracotta_city',
        seed: 44,
        wallColor: '#6d4c41',
        trimColor: '#4e352c',
        cols: 7,
        rows: 9,
        padX: 12,
        padY: 12,
        litChance: 0.42,
        warmPalette: ['#ffcf88', '#ffb766', '#ffe3b3'],
        coolPalette: ['#d8e2ec'],
        glassy: false,
        baseRoughness: 0.94,
        metalness: 0.05,
        emissiveColor: 0xffffff,
        horizontalBands: true,
      },
      anisotropy
    ),
    buildFacadeSet(
      {
        name: 'silver_modern',
        seed: 55,
        wallColor: '#5c6674',
        trimColor: '#7a8696',
        cols: 12,
        rows: 12,
        padX: 4,
        padY: 6,
        litChance: 0.4,
        warmPalette: warm,
        coolPalette: cool,
        glassy: true,
        baseRoughness: 0.52,
        metalness: 0.62,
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
    billboardMaps,
    facades,
    dispose: () => {
      for (const tex of allTextures) tex.dispose();
    },
  };
}
