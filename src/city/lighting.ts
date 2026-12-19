import * as THREE from 'three';
import { LightingMood } from './types';

export interface SkySystem {
  mesh: THREE.Mesh;
  uniforms: {
    uTopColor: { value: THREE.Color };
    uMidColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uGroundColor: { value: THREE.Color };
    uSunColor: { value: THREE.Color };
    uSunGlowColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uSunDiscSize: { value: number };
    uStarVisibility: { value: number };
    uCloudTint: { value: THREE.Color };
    uCloudOpacity: { value: number };
    uTime: { value: number };
  };
  applyMood: (mood: LightingMood) => void;
  dispose: () => void;
}

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uTopColor;
  uniform vec3 uMidColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uGroundColor;
  uniform vec3 uSunColor;
  uniform vec3 uSunGlowColor;
  uniform vec3 uSunDir;
  uniform float uSunDiscSize;
  uniform float uStarVisibility;
  uniform vec3 uCloudTint;
  uniform float uCloudOpacity;
  uniform float uTime;

  varying vec3 vWorldDir;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p *= 2.04;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float y = dir.y;

    // Multi-stop vertical gradient
    vec3 sky;
    if (y >= 0.0) {
      float t1 = smoothstep(0.0, 0.24, y);
      float t2 = smoothstep(0.18, 0.82, y);
      sky = mix(uHorizonColor, uMidColor, t1);
      sky = mix(sky, uTopColor, t2);
    } else {
      sky = mix(uHorizonColor, uGroundColor, smoothstep(0.0, -0.25, y));
    }

    // Sun / moon glow and disc (calibrated for ACES tone mapping + subtle bloom)
    vec3 sunDir = normalize(uSunDir);
    float sunDot = max(dot(dir, sunDir), 0.0);
    float wideHalo = pow(sunDot, 5.0) * 0.24;
    float tightGlow = pow(sunDot, 48.0) * 0.34;
    float disc = smoothstep(cos(uSunDiscSize * 1.18), cos(uSunDiscSize * 0.82), sunDot);

    float horizonBoost = pow(1.0 - abs(y), 4.0) * pow(sunDot, 2.5) * 0.26;
    sky += uSunGlowColor * (wideHalo + horizonBoost);
    sky += uSunColor * (tightGlow + disc * 0.88);

    // Subtle drifting atmospheric clouds above horizon
    if (y > 0.02 && uCloudOpacity > 0.01) {
      vec2 cuv = dir.xz / (y + 0.18) * 1.15 + vec2(uTime * 0.008, uTime * 0.003);
      float n = fbm(cuv);
      float cloud = smoothstep(0.46, 0.78, n);
      float cloudFade = smoothstep(0.02, 0.2, y) * smoothstep(0.95, 0.35, y);
      vec3 litCloud = mix(uCloudTint * 0.68, uSunGlowColor * 0.95, pow(sunDot, 3.0));
      sky = mix(sky, litCloud, cloud * cloudFade * uCloudOpacity);
    }

    // Crisp subtle stars at dusk/night
    if (y > 0.08 && uStarVisibility > 0.01) {
      vec2 suv = floor(dir.xz / (y + 0.08) * 140.0);
      float s = hash(suv);
      if (s > 0.9965) {
        float twinkle = 0.65 + 0.35 * sin(uTime * 2.2 + s * 900.0);
        float starMask = smoothstep(0.08, 0.38, y) * uStarVisibility * twinkle;
        sky += vec3(0.75, 0.85, 1.0) * starMask * 0.7;
      }
    }

    // Hard-cap sky HDR output so sun/horizon never triggers bloom explosions or mirror whiteout
    sky = clamp(sky, vec3(0.0), vec3(0.95));
    gl_FragColor = vec4(sky, 1.0);
  }
`;

export function createSkySystem(initialMood: LightingMood): SkySystem {
  const uniforms = {
    uTopColor: { value: new THREE.Color(initialMood.skyTop) },
    uMidColor: { value: new THREE.Color(initialMood.skyMid) },
    uHorizonColor: { value: new THREE.Color(initialMood.skyHorizon) },
    uGroundColor: { value: new THREE.Color(initialMood.skyGround) },
    uSunColor: { value: new THREE.Color(initialMood.sunColor) },
    uSunGlowColor: { value: new THREE.Color(initialMood.sunGlowColor) },
    uSunDir: { value: new THREE.Vector3(...initialMood.sunDirection).normalize() },
    uSunDiscSize: { value: initialMood.sunDiscSize },
    uStarVisibility: { value: initialMood.starVisibility },
    uCloudTint: { value: new THREE.Color(initialMood.cloudTint) },
    uCloudOpacity: { value: initialMood.cloudOpacity },
    uTime: { value: 0 },
  };

  const geo = new THREE.SphereGeometry(2600, 40, 24);
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: SKY_VERTEX_SHADER,
    fragmentShader: SKY_FRAGMENT_SHADER,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;

  return {
    mesh,
    uniforms,
    applyMood: (mood: LightingMood) => {
      uniforms.uTopColor.value.setHex(mood.skyTop);
      uniforms.uMidColor.value.setHex(mood.skyMid);
      uniforms.uHorizonColor.value.setHex(mood.skyHorizon);
      uniforms.uGroundColor.value.setHex(mood.skyGround);
      uniforms.uSunColor.value.setHex(mood.sunColor);
      uniforms.uSunGlowColor.value.setHex(mood.sunGlowColor);
      uniforms.uSunDir.value.set(...mood.sunDirection).normalize();
      uniforms.uSunDiscSize.value = mood.sunDiscSize;
      uniforms.uStarVisibility.value = mood.starVisibility;
      uniforms.uCloudTint.value.setHex(mood.cloudTint);
      uniforms.uCloudOpacity.value = mood.cloudOpacity;
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}
