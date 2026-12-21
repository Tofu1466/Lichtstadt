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
  { id: 'silber', label: 'Silbergrau', hex: 0x9aa6b5, swatch: '#b6c1cf' },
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
}

export const LIGHTING_MOODS: LightingMood[] = [
  {
    id: 'abendrot',
    label: 'Abendrot',
    shortDesc: 'Tiefstehende Sonne & warme Laternen',
    swatch: 'linear-gradient(135deg, #273469 0%, #c85c5c 55%, #f6a960 100%)',
    skyTop: 0x121b38,
    skyMid: 0x452c56,
    skyHorizon: 0xc86b46,
    skyGround: 0x1d141d,
    sunColor: 0xff9d63,
    sunGlowColor: 0xffb882,
    sunDirection: [-0.76, 0.2, -0.62],
    sunDiscSize: 0.036,
    sunIntensity: 1.45,
    hemiSky: 0x5564a3,
    hemiGround: 0x261a1e,
    hemiIntensity: 0.56,
    fillColor: 0x486299,
    fillIntensity: 0.22,
    rimColor: 0xd9885c,
    rimIntensity: 0.26,
    fogColor: 0x6b4145,
    fogDensity: 0.0019,
    envIntensity: 0.3,
    exposure: 0.92,
    windowGlow: 0.85,
    streetLampIntensity: 0.62,
    lampConeOpacity: 0.09,
    autoHeadlights: true,
    starVisibility: 0.32,
    cloudTint: 0xd48d72,
    cloudOpacity: 0.36,
    bloomStrength: 0.14,
    bloomThreshold: 1.15,
    roadRoughness: 0.78,
  },
  {
    id: 'goldene_stunde',
    label: 'Goldene Stunde',
    shortDesc: 'Warmes Nachmittagslicht & lange Schatten',
    swatch: 'linear-gradient(135deg, #3c78b4 0%, #86b3d1 48%, #f2b76b 100%)',
    skyTop: 0x23528a,
    skyMid: 0x5d8eb5,
    skyHorizon: 0xd8ad79,
    skyGround: 0x4f4439,
    sunColor: 0xffd296,
    sunGlowColor: 0xffe0b0,
    sunDirection: [0.68, 0.36, -0.63],
    sunDiscSize: 0.032,
    sunIntensity: 1.85,
    hemiSky: 0x7ba5cc,
    hemiGround: 0x4f4130,
    hemiIntensity: 0.72,
    fillColor: 0x6e98c4,
    fillIntensity: 0.3,
    rimColor: 0xebc694,
    rimIntensity: 0.24,
    fogColor: 0xb09e88,
    fogDensity: 0.0016,
    envIntensity: 0.42,
    exposure: 0.92,
    windowGlow: 0.08,
    streetLampIntensity: 0.05,
    lampConeOpacity: 0.0,
    autoHeadlights: false,
    starVisibility: 0.0,
    cloudTint: 0xe8d9bf,
    cloudOpacity: 0.42,
    bloomStrength: 0.08,
    bloomThreshold: 1.25,
    roadRoughness: 0.9,
  },
  {
    id: 'regennacht',
    label: 'Nacht',
    shortDesc: 'Dunkle Nacht, feuchter Asphalt & warme Fenster',
    swatch: 'linear-gradient(135deg, #060a16 0%, #10243f 55%, #d9822b 100%)',
    skyTop: 0x02040a,
    skyMid: 0x060b17,
    skyHorizon: 0x0f1a2f,
    skyGround: 0x03050a,
    sunColor: 0x6e8cb8,
    sunGlowColor: 0x4b6a96,
    sunDirection: [0.42, 0.56, -0.71],
    sunDiscSize: 0.02,
    sunIntensity: 0.22,
    hemiSky: 0x1d2e4d,
    hemiGround: 0x0b0b10,
    hemiIntensity: 0.26,
    fillColor: 0x1c3152,
    fillIntensity: 0.08,
    rimColor: 0x2c4a70,
    rimIntensity: 0.12,
    fogColor: 0x080f1d,
    fogDensity: 0.0022,
    envIntensity: 0.14,
    exposure: 0.92,
    windowGlow: 1.12,
    streetLampIntensity: 0.72,
    lampConeOpacity: 0.11,
    autoHeadlights: true,
    starVisibility: 0.9,
    cloudTint: 0x16243d,
    cloudOpacity: 0.28,
    bloomStrength: 0.16,
    bloomThreshold: 1.1,
    roadRoughness: 0.62,
  },
  {
    id: 'morgennebel',
    label: 'Morgennebel',
    shortDesc: 'Weiches Frühlicht im klaren Dunst',
    swatch: 'linear-gradient(135deg, #4b6d8a 0%, #a8beca 52%, #f4d3bc 100%)',
    skyTop: 0x3b5975,
    skyMid: 0x7690a3,
    skyHorizon: 0xc8b2a6,
    skyGround: 0x52575e,
    sunColor: 0xedd1b8,
    sunGlowColor: 0xe6d4c5,
    sunDirection: [0.35, 0.24, 0.91],
    sunDiscSize: 0.032,
    sunIntensity: 1.2,
    hemiSky: 0x9ab0c2,
    hemiGround: 0x4f4e54,
    hemiIntensity: 0.78,
    fillColor: 0x8ea6ba,
    fillIntensity: 0.34,
    rimColor: 0xd9bda8,
    rimIntensity: 0.2,
    fogColor: 0x9ea8b2,
    fogDensity: 0.0030,
    envIntensity: 0.36,
    exposure: 0.9,
    windowGlow: 0.3,
    streetLampIntensity: 0.28,
    lampConeOpacity: 0.04,
    autoHeadlights: false,
    starVisibility: 0.0,
    cloudTint: 0xdccbc0,
    cloudOpacity: 0.4,
    bloomStrength: 0.08,
    bloomThreshold: 1.22,
    roadRoughness: 0.82,
  },
];

export type RoadKind = 'highway' | 'city' | 'mountain' | 'bridge' | 'viaduct' | 'gravel' | 'forest' | 'tunnel';

export type DayCycleMode = 'auto1x' | 'auto4x' | 'paused';

export interface CarUpgrades {
  engine: number;     // 0..3
  grip: number;       // 0..3
  suspension: number; // 0..3
  boost: number;      // 0..3
}

export interface ServiceStationSpec {
  id: string;
  kind: 'garage' | 'gas';
  label: string;
  x: number;
  y: number;
  z: number;
  radius: number;
}

export interface TunnelSpec {
  id: string;
  /** Straight east-west tunnel spanning [minX, maxX] centered at z */
  minX: number;
  maxX: number;
  z: number;
  halfW: number;
  floorY: number;
  roofY: number;
}

export interface TunnelCurvePoint {
  x: number;
  y: number;
  z: number;
}

export interface TunnelBranchSpec {
  id: string;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  y0: number;
  y1: number;
  /** Optional 3D spline control points from start to end for curved alpine tunnels */
  waypoints?: TunnelCurvePoint[];
  halfW: number;
  clearH: number;
  /** True when the start end opens out of the mountain side with a portal headwall */
  openStart: boolean;
  /** True when the end opens out of the mountain side with a portal headwall */
  openEnd: boolean;
  /** Optional junction gap along a side wall where another tunnel branch joins this bore */
  junctionGap?: {
    /** Signed side: -1 = left (-rightVec), +1 = right (+rightVec) */
    side: -1 | 1;
    /** Start & end distance along branch centerline from start portal */
    startAlong: number;
    endAlong: number;
  };
}

export interface CityCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  kind: 'building' | 'fountain' | 'kiosk' | 'rock' | 'pylon' | 'container';
  /** Optional oriented box center & rotation (radians around Y) */
  cx?: number;
  cz?: number;
  halfW?: number;
  halfD?: number;
  rotY?: number;
  /** Optional circular collision radius (rocks, fountain, pylons) */
  radius?: number;
  /** Optional base Y of collider */
  baseY?: number;
  /** Optional max Y so car can drive under elevated beams if needed */
  maxY?: number;
  /** Optional: blocks vehicles only, allowing pedestrians on foot to pass onto terraces/steps */
  carOnly?: boolean;
}

export interface Point2D {
  x: number;
  z: number;
}

export interface MiniMapRoadPath {
  points: Point2D[];
  width: number;
  kind: RoadKind;
  closed?: boolean;
}

export interface MiniMapData {
  halfX: number;
  halfZ: number;
  centerX?: number;
  centerZ?: number;
  islands: Point2D[][];
  cityZones: Point2D[][];
  beachPoly?: Point2D[];
  mountainPeak: { x: number; z: number; label: string };
  lighthouse: { x: number; z: number };
  quarry?: { x: number; z: number; label: string };
  forestLabel?: { x: number; z: number; label: string };
  tunnel?: { x0: number; z0: number; x1: number; z1: number; label: string };
  westHarbor?: { x: number; z: number; label: string };
  airport?: {
    x: number;
    z: number;
    runwayX: number;
    runwayZ0: number;
    runwayZ1: number;
    label: string;
  };
  serviceStations?: ServiceStationSpec[];
  roads: MiniMapRoadPath[];
}

export interface TrafficRouteSample {
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
}

export interface TrafficLane {
  samples: TrafficRouteSample[];
  closed: boolean;
  speedRange: [number, number];
  laneOffset: number;
  dir: 1 | -1;
  vehicleCount?: number;
}

export interface MapTrafficDot {
  x: number;
  z: number;
}

export type PlayerMode = 'car' | 'foot' | 'sitting' | 'plane';

export interface HudSnapshot {
  speedKmh: number;
  gear: string;
  rpm: number;
  rpmNorm: number;
  headingRad: number;
  carX: number;
  carZ: number;
  elevation: number;
  boosting: boolean;
  drifting: boolean;
  offroad: boolean;
  inTunnel?: boolean;
  surfaceKind?: 'road' | 'gravel' | 'forest' | 'offroad' | 'tunnel';
  fuel?: number;
  dayTimeHours?: number;
  dayCycleMode?: DayCycleMode;
  nearService?: { id: string; kind: 'garage' | 'gas'; label: string } | null;
  upgrades?: CarUpgrades;
  airborne: boolean;
  headlightsOn: boolean;
  camOffsetActive: boolean;
  waterResetSeq: number;
  trafficDots?: MapTrafficDot[];
  playerMode: PlayerMode;
  canExitCar: boolean;
  nearCar: boolean;
  nearPlane?: boolean;
  canExitPlane?: boolean;
  throttlePct?: number;
  stalling?: boolean;
  brakeActive?: boolean;
  nearBench: boolean;
  benchLabel?: string;
}

export interface PerfStats {
  fps: number;
  frameMs: number;
  peakFrameMs: number;
  physicsMs: number;
  trafficMs: number;
  worldMs: number;
  moodMs: number;
  renderMs: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  pixelRatio: number;
  renderW: number;
  renderH: number;
  bloomEnabled: boolean;
  shadowsEnabled: boolean;
  lowDpr: boolean;
  isSoftwareGl: boolean;
}

export type MaxFpsOption = 0 | 30 | 45 | 60 | 90 | 120;

export type TrafficDensity = 'none' | 'low' | 'standard' | 'high' | 'very_high';

export interface GraphicsSettings {
  /** Render resolution multiplier relative to native DPR (0.5 .. 1.0) */
  resolutionScale: number;
  /** Target max frame rate (0 = unbegrenzt) */
  maxFps: MaxFpsOption;
  /** Number of active NPC vehicles including trucks & tractor */
  trafficDensity: TrafficDensity;
  bloomEnabled: boolean;
  shadowsEnabled: boolean;
  fogEnabled: boolean;
  // Geplante Erweiterungen für rechenintensivere Grafik-Optionen:
  // - weatherEnabled?: boolean;        // Dynamischer Regen / Wetterpartikel
  // - volumetricFogEnabled?: boolean;  // Dichter / volumetrischer Nebel-Pass
  // - viewDistanceScale?: number;      // Chunk- & Natur-Sichtweite (0.6 .. 1.2)
  // - reflectionsEnabled?: boolean;    // Wasser-/Fahrzeug-Reflexionen (GPU-intensiv)
  // - ssaoEnabled?: boolean;           // Umgebungsverdeckung (GPU-intensiv)
}

