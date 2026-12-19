import { Color } from 'three';
import { LIGHTING_MOODS, LightingMood, LightingMoodId } from './types';

/** Default full day-night cycle length in real seconds at 1x speed (7 minutes). */
export const DAY_CYCLE_SECONDS = 420;

interface TimeAnchor {
  hour: number;
  mood: LightingMood;
  sunDir: [number, number, number];
}

const byId = (id: LightingMoodId): LightingMood =>
  LIGHTING_MOODS.find((m) => m.id === id) ?? LIGHTING_MOODS[0];

const NIGHT = byId('regennacht');
const DAWN = byId('morgennebel');
const DAY = byId('goldene_stunde');
const DUSK = byId('abendrot');

// Smooth noon anchor derived from Goldene Stunde with higher sun & crisp blue sky
const NOON: LightingMood = {
  ...DAY,
  id: 'goldene_stunde',
  skyTop: 0x1d5fa3,
  skyMid: 0x4f92cc,
  skyHorizon: 0xb6d0e3,
  skyGround: 0x4d504a,
  sunColor: 0xfff1d6,
  sunGlowColor: 0xfff6e3,
  sunDirection: [0.22, 0.88, -0.42],
  sunDiscSize: 0.028,
  sunIntensity: 2.05,
  hemiSky: 0x89bbe8,
  hemiGround: 0x525245,
  hemiIntensity: 0.85,
  fillColor: 0x7ca7d1,
  fillIntensity: 0.36,
  rimColor: 0xdcebf7,
  rimIntensity: 0.22,
  fogColor: 0xaec4d4,
  fogDensity: 0.00072,
  envIntensity: 0.48,
  exposure: 0.94,
  windowGlow: 0.02,
  streetLampIntensity: 0.0,
  lampConeOpacity: 0.0,
  autoHeadlights: false,
  starVisibility: 0.0,
  cloudTint: 0xf4f7fb,
  cloudOpacity: 0.34,
  bloomStrength: 0.06,
  bloomThreshold: 1.32,
  roadRoughness: 0.92,
};

// Keep fog softer than before so expanded landscape stays scenic while distant LOD hides cleanly in haze
const ANCHORS: TimeAnchor[] = [
  { hour: 0, mood: { ...NIGHT, fogDensity: 0.0011 }, sunDir: [0.35, 0.52, -0.78] },
  { hour: 4.5, mood: { ...NIGHT, fogDensity: 0.00115 }, sunDir: [0.78, 0.14, -0.61] },
  { hour: 6.5, mood: { ...DAWN, fogDensity: 0.00125 }, sunDir: [0.88, 0.22, 0.42] },
  { hour: 9.5, mood: { ...DAY, fogDensity: 0.0008 }, sunDir: [0.68, 0.56, 0.46] },
  { hour: 13.0, mood: NOON, sunDir: [0.16, 0.89, -0.42] },
  { hour: 16.5, mood: { ...DAY, fogDensity: 0.00085 }, sunDir: [-0.66, 0.44, -0.61] },
  { hour: 19.2, mood: { ...DUSK, fogDensity: 0.00105 }, sunDir: [-0.88, 0.16, -0.44] },
  { hour: 21.3, mood: { ...NIGHT, fogDensity: 0.0011 }, sunDir: [-0.45, 0.46, -0.76] },
  { hour: 24.0, mood: { ...NIGHT, fogDensity: 0.0011 }, sunDir: [0.35, 0.52, -0.78] },
];

const _cA = new Color();
const _cB = new Color();

function lerpColorHex(a: number, b: number, t: number): number {
  _cA.setHex(a);
  _cB.setHex(b);
  _cA.lerp(_cB, t);
  return _cA.getHex();
}

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

/** Map a named mood preset to its representative hour of day. */
export function moodToHour(id: LightingMoodId): number {
  switch (id) {
    case 'morgennebel':
      return 6.8;
    case 'goldene_stunde':
      return 16.4;
    case 'abendrot':
      return 19.2;
    case 'regennacht':
      return 23.0;
  }
}

/** Map an hour [0..24) to the closest named mood id for UI highlighting. */
export function hourToMoodId(hour: number): LightingMoodId {
  const h = ((hour % 24) + 24) % 24;
  if (h >= 5.5 && h < 8.5) return 'morgennebel';
  if (h >= 8.5 && h < 17.8) return 'goldene_stunde';
  if (h >= 17.8 && h < 20.6) return 'abendrot';
  return 'regennacht';
}

/** Formats 0..24 float hours as HH:MM. */
export function formatDayTime(hour: number): string {
  const hNorm = ((hour % 24) + 24) % 24;
  const hh = Math.floor(hNorm);
  const mm = Math.floor((hNorm - hh) * 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/** Smoothly interpolates a full LightingMood for any hour in [0, 24). */
export function sampleDayMood(hour: number, target: LightingMood): LightingMood {
  const h = ((hour % 24) + 24) % 24;
  let a = ANCHORS[0];
  let b = ANCHORS[1];
  for (let i = 0; i < ANCHORS.length - 1; i++) {
    if (h >= ANCHORS[i].hour && h <= ANCHORS[i + 1].hour) {
      a = ANCHORS[i];
      b = ANCHORS[i + 1];
      break;
    }
  }
  const span = Math.max(0.001, b.hour - a.hour);
  const t = smooth(Math.max(0, Math.min(1, (h - a.hour) / span)));

  const ma = a.mood;
  const mb = b.mood;

  const dx = lerpNum(a.sunDir[0], b.sunDir[0], t);
  const dy = lerpNum(a.sunDir[1], b.sunDir[1], t);
  const dz = lerpNum(a.sunDir[2], b.sunDir[2], t);
  const dLen = Math.hypot(dx, dy, dz) || 1;

  target.id = hourToMoodId(h);
  target.label = mb.label;
  target.shortDesc = mb.shortDesc;
  target.swatch = mb.swatch;

  target.skyTop = lerpColorHex(ma.skyTop, mb.skyTop, t);
  target.skyMid = lerpColorHex(ma.skyMid, mb.skyMid, t);
  target.skyHorizon = lerpColorHex(ma.skyHorizon, mb.skyHorizon, t);
  target.skyGround = lerpColorHex(ma.skyGround, mb.skyGround, t);
  target.sunColor = lerpColorHex(ma.sunColor, mb.sunColor, t);
  target.sunGlowColor = lerpColorHex(ma.sunGlowColor, mb.sunGlowColor, t);
  target.sunDirection[0] = dx / dLen;
  target.sunDirection[1] = dy / dLen;
  target.sunDirection[2] = dz / dLen;
  target.sunDiscSize = lerpNum(ma.sunDiscSize, mb.sunDiscSize, t);
  target.sunIntensity = lerpNum(ma.sunIntensity, mb.sunIntensity, t);
  target.hemiSky = lerpColorHex(ma.hemiSky, mb.hemiSky, t);
  target.hemiGround = lerpColorHex(ma.hemiGround, mb.hemiGround, t);
  target.hemiIntensity = lerpNum(ma.hemiIntensity, mb.hemiIntensity, t);
  target.fillColor = lerpColorHex(ma.fillColor, mb.fillColor, t);
  target.fillIntensity = lerpNum(ma.fillIntensity, mb.fillIntensity, t);
  target.rimColor = lerpColorHex(ma.rimColor, mb.rimColor, t);
  target.rimIntensity = lerpNum(ma.rimIntensity, mb.rimIntensity, t);
  target.fogColor = lerpColorHex(ma.fogColor, mb.fogColor, t);
  target.fogDensity = lerpNum(ma.fogDensity, mb.fogDensity, t);
  target.envIntensity = lerpNum(ma.envIntensity, mb.envIntensity, t);
  target.exposure = lerpNum(ma.exposure, mb.exposure, t);
  target.windowGlow = lerpNum(ma.windowGlow, mb.windowGlow, t);
  target.streetLampIntensity = lerpNum(ma.streetLampIntensity, mb.streetLampIntensity, t);
  target.lampConeOpacity = lerpNum(ma.lampConeOpacity, mb.lampConeOpacity, t);
  target.autoHeadlights = h < 6.4 || h >= 18.2;
  target.starVisibility = lerpNum(ma.starVisibility, mb.starVisibility, t);
  target.cloudTint = lerpColorHex(ma.cloudTint, mb.cloudTint, t);
  target.cloudOpacity = lerpNum(ma.cloudOpacity, mb.cloudOpacity, t);
  target.bloomStrength = lerpNum(ma.bloomStrength, mb.bloomStrength, t);
  target.bloomThreshold = lerpNum(ma.bloomThreshold, mb.bloomThreshold, t);
  target.roadRoughness = lerpNum(ma.roadRoughness, mb.roadRoughness, t);

  return target;
}
