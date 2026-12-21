import * as THREE from 'three';

export interface VolumetricConeOptions {
  color: number;
  opacity: number;
  /** Higher value = softer fade toward left/right cone silhouette edges (eliminates polygon edges) */
  edgePower?: number;
  /** Higher value = faster fade away from bulb / headlight */
  falloff?: number;
  /** Fraction from base (0) upward that smoothly fades out before ground intersection */
  endSoft?: number;
}

const VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vViewNormal;
  varying vec3 vViewDir;

  void main() {
    vUv = uv;
    vec4 mvPos;
    vec3 n = normal;

    #ifdef USE_INSTANCING
      mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      n = mat3(instanceMatrix) * n;
    #else
      mvPos = modelViewMatrix * vec4(position, 1.0);
    #endif

    vViewNormal = normalize(normalMatrix * n);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uEdgePower;
  uniform float uFalloff;
  uniform float uEndSoft;

  varying vec2 vUv;
  varying vec3 vViewNormal;
  varying vec3 vViewDir;

  void main() {
    // ConeGeometry UV v=1 is apex (bulb), v=0 is wide base (ground / far end)
    float distT = clamp(1.0 - vUv.y, 0.0, 1.0);

    // Smooth entry just under bulb + quadratic decay before hitting the ground
    float startFade = smoothstep(0.0, 0.08, distT);
    float lengthFade = pow(max(0.0, 1.0 - distT), uFalloff);
    float endSoft = smoothstep(0.0, uEndSoft, vUv.y);

    // Fresnel edge fade completely hides polygon silhouette edges from any camera angle
    float ndotv = abs(dot(normalize(vViewNormal), normalize(vViewDir)));
    float edgeFade = pow(clamp(ndotv, 0.0, 1.0), uEdgePower);

    float alpha = uOpacity * startFade * lengthFade * endSoft * edgeFade;
    if (alpha < 0.002) discard;

    // Output premultiplied color for clean additive blending without edge artifacts
    gl_FragColor = vec4(uColor * alpha, alpha);
  }
`;

export function createVolumetricConeMaterial(options: VolumetricConeOptions): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(options.color) },
      uOpacity: { value: options.opacity },
      uEdgePower: { value: options.edgePower ?? 2.3 },
      uFalloff: { value: options.falloff ?? 1.8 },
      uEndSoft: { value: options.endSoft ?? 0.22 },
    },
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    fog: false,
  });
}
