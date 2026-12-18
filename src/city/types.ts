export type LightingMoodId = 'abendrot' | 'goldene_stunde' | 'regennacht' | 'morgennebel';

export type CameraMode = 'chase' | 'hood' | 'cinema';

export interface CarColorOption {
  id: string;
  label: string;
  hex: number;
  swatch: string;
}

export const CAR_COLORS: CarColorOption[] = [
  { id: 'nachtblau', label: 'Nachtblau', hex: 0x1b4f8c, swatch: '#2766b0' },
  { id: 'kirschrot', label: 'Kirschrot', hex: 0xa91d2d, swatch: '#c92a3d' },
  { id: 'silber', label: 'Silbergrau', hex: 0xbac4cf, swatch: '#c6cfd8' },
  { id: 'bernstein', label: 'Sonnengelb', hex: 0xd98a12, swatch: '#e89d22' },
  { id: 'smaragd', label: 'Smaragd', hex: 0x146356, swatch: '#1d8272' },
];

export interface LightingMood {
  id: LightingMoodId;
  label: string;
  shortDesc: string;
  swatch: string;
  skyTop: number;
  skyMid: number;
  skyHorizon: number;
  skyGround: number;
  sunColor: number;
  sunGlowColor: number;
  sunDirection: [number, number, number];
  sunDiscSize: number;
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  fillColor: number;
  fillIntensity: number;
  rimColor: number;
  rimIntensity: number;
  fogColor: number;
  fogDensity: number;
  envIntensity: number;
  exposure: number;
  windowGlow: number;
  streetLampIntensity: number;
  lampConeOpacity: number;
  autoHeadlights: boolean;
  starVisibility: number;
  cloudTint: number;
  cloudOpacity: number;
  bloomStrength: number;
  bloomThreshold: number;
  roadRoughness: number;
  hasRain: boolean;
  dustTint: number;
  dustOpacity: number;
}

export const LIGHTING_MOODS: LightingMood[] = [
  {
    id: 'abendrot',
    label: 'Abendrot',
    shortDesc: 'Tiefstehende Sonne & warme Laternen',
    swatch: 'linear-gradient(135deg, #273469 0%, #c85c5c 55%, #f6a960 100%)',
    skyTop: 0x18234a,
    skyMid: 0x5c3c6e,
    skyHorizon: 0xee8555,
    skyGround: 0x2a1d28,
    sunColor: 0xff9b5e,
    sunGlowColor: 0xffc68c,
    sunDirection: [-0.78, 0.17, -0.6],
    sunDiscSize: 0.042,
    sunIntensity: 2.9,
    hemiSky: 0x6f7cc4,
    hemiGround: 0x3a2628,
    hemiIntensity: 1.05,
    fillColor: 0x5a7bc0,
    fillIntensity: 0.72,
    rimColor: 0xffa670,
    rimIntensity: 0.95,
    fogColor: 0xc26e5e,
    fogDensity: 0.0029,
    envIntensity: 0.78,
    exposure: 1.0,
    windowGlow: 0.72,
    streetLampIntensity: 0.56,
    lampConeOpacity: 0.08,
    autoHeadlights: true,
    starVisibility: 0.25,
    cloudTint: 0xffb28a,
    cloudOpacity: 0.42,
    bloomStrength: 0.18,
    bloomThreshold: 0.96,
    roadRoughness: 0.42,
    hasRain: false,
    dustTint: 0xffb980,
    dustOpacity: 0.32,
  },
  {
    id: 'goldene_stunde',
    label: 'Goldene Stunde',
    shortDesc: 'Warmes Nachmittagslicht & lange Schatten',
    swatch: 'linear-gradient(135deg, #3c78b4 0%, #86b3d1 48%, #f2b76b 100%)',
    skyTop: 0x2862a4,
    skyMid: 0x76a6c9,
    skyHorizon: 0xf4c587,
    skyGround: 0x6a5c4e,
    sunColor: 0xffd599,
    sunGlowColor: 0xffe8bf,
    sunDirection: [0.68, 0.34, -0.65],
    sunDiscSize: 0.036,
    sunIntensity: 3.0,
    hemiSky: 0x8ebce6,
    hemiGround: 0x6b563e,
    hemiIntensity: 1.15,
    fillColor: 0x8cb8e8,
    fillIntensity: 0.75,
    rimColor: 0xffdfb0,
    rimIntensity: 0.65,
    fogColor: 0xdec4a2,
    fogDensity: 0.0021,
    envIntensity: 0.92,
    exposure: 0.98,
    windowGlow: 0.12,
    streetLampIntensity: 0.08,
    lampConeOpacity: 0.0,
    autoHeadlights: false,
    starVisibility: 0.0,
    cloudTint: 0xfff0d4,
    cloudOpacity: 0.5,
    bloomStrength: 0.1,
    bloomThreshold: 1.05,
    roadRoughness: 0.68,
    hasRain: false,
    dustTint: 0xffe0a8,
    dustOpacity: 0.22,
  },
  {
    id: 'regennacht',
    label: 'Regennacht',
    shortDesc: 'Nasser Asphalt, Neon & Scheinwerferkegel',
    swatch: 'linear-gradient(135deg, #060a16 0%, #10243f 55%, #d9822b 100%)',
    skyTop: 0x050914,
    skyMid: 0x0d1930,
    skyHorizon: 0x203452,
    skyGround: 0x080b12,
    sunColor: 0x8eb4e8,
    sunGlowColor: 0xaad0ff,
    sunDirection: [0.42, 0.48, -0.77],
    sunDiscSize: 0.025,
    sunIntensity: 0.78,
    hemiSky: 0x2e4a78,
    hemiGround: 0x231a16,
    hemiIntensity: 0.76,
    fillColor: 0x3b6394,
    fillIntensity: 0.48,
    rimColor: 0x5ea3d6,
    rimIntensity: 0.65,
    fogColor: 0x132036,
    fogDensity: 0.0038,
    envIntensity: 0.46,
    exposure: 1.06,
    windowGlow: 1.02,
    streetLampIntensity: 0.78,
    lampConeOpacity: 0.13,
    autoHeadlights: true,
    starVisibility: 0.85,
    cloudTint: 0x274066,
    cloudOpacity: 0.35,
    bloomStrength: 0.26,
    bloomThreshold: 0.88,
    roadRoughness: 0.16,
    hasRain: true,
    dustTint: 0xa6c8ff,
    dustOpacity: 0.0,
  },
  {
    id: 'morgennebel',
    label: 'Morgennebel',
    shortDesc: 'Weiches Frühlicht im klaren Dunst',
    swatch: 'linear-gradient(135deg, #4b6d8a 0%, #a8beca 52%, #f4d3bc 100%)',
    skyTop: 0x4b7091,
    skyMid: 0x99b3c4,
    skyHorizon: 0xf4d2bc,
    skyGround: 0x6f747a,
    sunColor: 0xffe2c7,
    sunGlowColor: 0xfff0df,
    sunDirection: [0.35, 0.22, 0.91],
    sunDiscSize: 0.04,
    sunIntensity: 2.15,
    hemiSky: 0xc2d5e3,
    hemiGround: 0x6a6870,
    hemiIntensity: 1.25,
    fillColor: 0xaec8de,
    fillIntensity: 0.82,
    rimColor: 0xffd7ba,
    rimIntensity: 0.55,
    fogColor: 0xcfd6dc,
    fogDensity: 0.0044,
    envIntensity: 0.85,
    exposure: 0.96,
    windowGlow: 0.34,
    streetLampIntensity: 0.32,
    lampConeOpacity: 0.05,
    autoHeadlights: false,
    starVisibility: 0.0,
    cloudTint: 0xffeadd,
    cloudOpacity: 0.46,
    bloomStrength: 0.12,
    bloomThreshold: 1.0,
    roadRoughness: 0.52,
    hasRain: false,
    dustTint: 0xfff0e0,
    dustOpacity: 0.26,
  },
];

export interface CityCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  kind: 'building' | 'fountain' | 'kiosk';
}

export interface MiniMapBlock {
  x: number;
  z: number;
  w: number;
  d: number;
  kind: 'downtown' | 'midrise' | 'park' | 'plaza';
}

export interface MiniMapRoad {
  x: number;
  z: number;
  w: number;
  d: number;
}

export interface MiniMapData {
  halfSize: number;
  blocks: MiniMapBlock[];
  roads: MiniMapRoad[];
}

export interface TrafficLane {
  axis: 'x' | 'z';
  coord: number; // fixed z for axis='x', fixed x for axis='z'
  dir: 1 | -1;
  min: number;
  max: number;
}

export interface HudSnapshot {
  speedKmh: number;
  gear: string;
  headingRad: number;
  carX: number;
  carZ: number;
  boosting: boolean;
  drifting: boolean;
  headlightsOn: boolean;
}
