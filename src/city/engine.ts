import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { EngineAudio } from './audio';
import { createPlayerCar, PlayerCar } from './carBuilder';
import { generateCity, GeneratedCity } from './cityGenerator';
import { createSkySystem, SkySystem } from './lighting';
import { createCityTextureAtlas, CityTextureAtlas } from './textures';
import { createTrafficSystem, TrafficSystem } from './traffic';
import {
  CameraMode,
  HudSnapshot,
  LIGHTING_MOODS,
  LightingMood,
  LightingMoodId,
  MiniMapData,
} from './types';

export interface EngineCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onMiniMapReady: (data: MiniMapData, seed: number) => void;
  onHeadlightsChange: (on: boolean) => void;
  onContextLost: () => void;
  onContextRestored: () => void;
}

export interface ControlState {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  brake: boolean;
  boost: boolean;
}

// Reusable zero-GC math helpers
const _camTarget = new THREE.Vector3();
const _camDesired = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _sunPos = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  const probe = document.createElement('canvas');
  const gl = probe.getContext('webgl2');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
}

export class CityDriveEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private atlas: CityTextureAtlas;
  private sky: SkySystem;
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private fillLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private fog: THREE.FogExp2;
  private city: GeneratedCity;
  private traffic: TrafficSystem;
  private car: PlayerCar;
  private audio: EngineAudio;

  // Atmosphere particles (rain & golden dust motes)
  private rainLines: THREE.LineSegments;
  private rainPositions: Float32Array;
  private dustPoints: THREE.Points;
  private dustPositions: Float32Array;

  // Current state
  private mood: LightingMood;
  private cameraMode: CameraMode = 'chase';
  private headlightsOn = true;
  private carX = 0;
  private carZ = 0;
  private carHeading = 0; // 0 = facing -Z
  private carVx = 0;
  private carVz = 0;
  private steerAngle = 0;
  private bodyPitch = 0;
  private bodyRoll = 0;
  private wheelSpin = 0;
  private camFov = 58;
  private cinemaOrbit = 0;

  private keys: ControlState = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    brake: false,
    boost: false,
  };
  private touchControls: ControlState = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    brake: false,
    boost: false,
  };

  private frameId = 0;
  private lastTime = 0;
  private elapsed = 0;
  private lastHudPush = 0;
  private disposed = false;

  private onKeyDownBound: (e: KeyboardEvent) => void;
  private onKeyUpBound: (e: KeyboardEvent) => void;
  private onResizeBound: () => void;
  private onContextLostBound: (e: Event) => void;
  private onContextRestoredBound: () => void;
  private onWindowBlurBound: () => void;

  constructor(
    container: HTMLElement,
    initialSeed: number,
    initialMoodId: LightingMoodId,
    initialColorHex: number,
    callbacks: EngineCallbacks
  ) {
    this.container = container;
    this.callbacks = callbacks;
    this.mood =
      LIGHTING_MOODS.find((m) => m.id === initialMoodId) ?? LIGHTING_MOODS[0];
    this.headlightsOn = this.mood.autoHeadlights;
    this.isSoftwareGl = detectSoftwareGl();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.mood.exposure;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.fog = new THREE.FogExp2(this.mood.fogColor, this.mood.fogDensity);
    this.scene.fog = this.fog;
    this.scene.background = new THREE.Color(this.mood.skyHorizon);

    // Zero-dependency procedural studio environment map for crisp metallic & car clearcoat reflections
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = this.mood.envIntensity;
    pmrem.dispose();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(58, width / Math.max(1, height), 0.3, 1400);

    // Balanced warm/cool outdoor lighting rig (1 shadow caster!)
    this.hemiLight = new THREE.HemisphereLight(
      this.mood.hemiSky,
      this.mood.hemiGround,
      this.mood.hemiIntensity
    );
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(this.mood.sunColor, this.mood.sunIntensity);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 360;
    const d = 115;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.04;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.fillLight = new THREE.DirectionalLight(this.mood.fillColor, this.mood.fillIntensity);
    this.fillLight.position.set(80, 70, 90);
    this.scene.add(this.fillLight);

    this.rimLight = new THREE.DirectionalLight(this.mood.rimColor, this.mood.rimIntensity);
    this.rimLight.position.set(-70, 45, -85);
    this.scene.add(this.rimLight);

    // Sky dome
    this.sky = createSkySystem(this.mood);
    this.scene.add(this.sky.mesh);

    // Procedural PBR textures
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.atlas = createCityTextureAtlas(Math.min(8, maxAniso));

    // Generate city + traffic
    this.city = generateCity(initialSeed, this.atlas, this.mood);
    this.scene.add(this.city.group);
    this.traffic = createTrafficSystem(
      this.city.trafficLanes,
      initialSeed,
      this.atlas,
      this.mood.autoHeadlights
    );
    this.scene.add(this.traffic.group);

    // Player sports car
    this.car = createPlayerCar(this.atlas, initialColorHex);
    this.car.setHeadlights(this.headlightsOn);
    this.scene.add(this.car.root);
    this.resetCarToSpawn();

    // Rain streaks (visible in regennacht)
    const rainCount = 1200;
    this.rainPositions = new Float32Array(rainCount * 6);
    for (let i = 0; i < rainCount; i++) {
      const rx = (Math.random() - 0.5) * 90;
      const ry = Math.random() * 44;
      const rz = (Math.random() - 0.5) * 90;
      this.rainPositions[i * 6] = rx;
      this.rainPositions[i * 6 + 1] = ry;
      this.rainPositions[i * 6 + 2] = rz;
      this.rainPositions[i * 6 + 3] = rx + 0.15;
      this.rainPositions[i * 6 + 4] = ry - 1.9;
      this.rainPositions[i * 6 + 5] = rz + 0.2;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    const rainMat = new THREE.LineBasicMaterial({
      color: 0xaad0ff,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(rainGeo, rainMat);
    this.rainLines.visible = this.mood.hasRain;
    this.rainLines.frustumCulled = false;
    this.scene.add(this.rainLines);

    // Floating sunlit dust motes (visible in Abendrot / Goldene Stunde / Morgennebel)
    const dustCount = 320;
    this.dustPositions = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      this.dustPositions[i * 3] = (Math.random() - 0.5) * 85;
      this.dustPositions[i * 3 + 1] = 1 + Math.random() * 22;
      this.dustPositions[i * 3 + 2] = (Math.random() - 0.5) * 85;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(this.dustPositions, 3));
    const dustMat = new THREE.PointsMaterial({
      color: this.mood.dustTint,
      size: 0.28,
      transparent: true,
      opacity: this.mood.dustOpacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.dustPoints = new THREE.Points(dustGeo, dustMat);
    this.dustPoints.frustumCulled = false;
    this.scene.add(this.dustPoints);

    // Optional Bloom Post-Processing on hardware GPUs only (software WebGL skips multi-pass)
    if (!this.isSoftwareGl) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.max(1, width / 2), Math.max(1, height / 2)),
        this.mood.bloomStrength,
        0.48,
        this.mood.bloomThreshold
      );
      this.composer.addPass(this.bloomPass);
    }

    this.audio = new EngineAudio();

    // Update sun anchor relative to spawn and pre-warm shaders
    this.updateSunPosition();
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Bind events
    this.onKeyDownBound = this.handleKeyDown.bind(this);
    this.onKeyUpBound = this.handleKeyUp.bind(this);
    this.onResizeBound = this.handleResize.bind(this);
    this.onContextLostBound = (e: Event) => {
      e.preventDefault();
      this.callbacks.onContextLost();
    };
    this.onContextRestoredBound = () => {
      this.callbacks.onContextRestored();
    };
    this.onWindowBlurBound = () => {
      this.keys = {
        forward: false,
        backward: false,
        left: false,
        right: false,
        brake: false,
        boost: false,
      };
    };

    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('resize', this.onResizeBound);
    window.addEventListener('blur', this.onWindowBlurBound);
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLostBound);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestoredBound);

    this.callbacks.onMiniMapReady(this.city.miniMap, this.city.seed);
    this.callbacks.onHeadlightsChange(this.headlightsOn);

    // Position camera nicely on initial frame
    this.snapCameraImmediate();
    this.lastTime = performance.now();
    this.tick();
  }

  private resetCarToSpawn() {
    this.carX = this.city.spawnPoint.x;
    this.carZ = this.city.spawnPoint.z;
    this.carHeading = this.city.spawnPoint.heading;
    this.carVx = 0;
    this.carVz = 0;
    this.steerAngle = 0;
    this.bodyPitch = 0;
    this.bodyRoll = 0;
    this.car.root.position.set(this.carX, 0, this.carZ);
    this.car.root.rotation.y = this.carHeading;
  }

  private snapCameraImmediate() {
    const backX = Math.sin(this.carHeading) * 9.6;
    const backZ = Math.cos(this.carHeading) * 9.6;
    this.camera.position.set(this.carX + backX, 4.1, this.carZ + backZ);
    this.camera.lookAt(
      this.carX - Math.sin(this.carHeading) * 8,
      1.6,
      this.carZ - Math.cos(this.carHeading) * 8
    );
  }

  private updateSunPosition() {
    _sunPos.set(...this.mood.sunDirection).normalize().multiplyScalar(170);
    this.sunLight.position.set(this.carX + _sunPos.x, Math.max(18, _sunPos.y), this.carZ + _sunPos.z);
    this.sunLight.target.position.set(this.carX, 0, this.carZ);
    this.sunLight.target.updateMatrixWorld();
  }

  public setLightingMood(moodId: LightingMoodId) {
    const next = LIGHTING_MOODS.find((m) => m.id === moodId);
    if (!next) return;
    this.mood = next;
    this.sky.applyMood(next);

    this.fog.color.setHex(next.fogColor);
    this.fog.density = next.fogDensity;
    this.scene.background = new THREE.Color(next.skyHorizon);
    this.scene.environmentIntensity = next.envIntensity;
    this.renderer.toneMappingExposure = next.exposure;

    this.sunLight.color.setHex(next.sunColor);
    this.sunLight.intensity = next.sunIntensity;
    this.hemiLight.color.setHex(next.hemiSky);
    this.hemiLight.groundColor.setHex(next.hemiGround);
    this.hemiLight.intensity = next.hemiIntensity;
    this.fillLight.color.setHex(next.fillColor);
    this.fillLight.intensity = next.fillIntensity;
    this.rimLight.color.setHex(next.rimColor);
    this.rimLight.intensity = next.rimIntensity;

    this.rainLines.visible = next.hasRain;
    const dustMat = this.dustPoints.material as THREE.PointsMaterial;
    dustMat.color.setHex(next.dustTint);
    dustMat.opacity = next.dustOpacity;
    this.dustPoints.visible = next.dustOpacity > 0.01;

    if (this.bloomPass) {
      this.bloomPass.strength = next.bloomStrength;
      this.bloomPass.threshold = next.bloomThreshold;
    }

    this.city.updateLighting(next);
    this.headlightsOn = next.autoHeadlights;
    this.car.setHeadlights(this.headlightsOn);
    this.traffic.setLightsIntensity(this.headlightsOn);
    this.callbacks.onHeadlightsChange(this.headlightsOn);
    this.updateSunPosition();
  }

  public setCameraMode(mode: CameraMode) {
    this.cameraMode = mode;
  }

  public setCarColor(hex: number) {
    this.car.setPaintColor(hex);
  }

  public toggleHeadlights(): boolean {
    this.headlightsOn = !this.headlightsOn;
    this.car.setHeadlights(this.headlightsOn);
    this.callbacks.onHeadlightsChange(this.headlightsOn);
    return this.headlightsOn;
  }

  public setAudioMuted(muted: boolean) {
    this.audio.setMuted(muted);
  }

  public resetPosition() {
    this.resetCarToSpawn();
    this.snapCameraImmediate();
  }

  public regenerateCity(newSeed: number) {
    this.scene.remove(this.city.group);
    this.city.dispose();
    this.scene.remove(this.traffic.group);
    this.traffic.dispose();

    this.city = generateCity(newSeed, this.atlas, this.mood);
    this.scene.add(this.city.group);
    this.traffic = createTrafficSystem(
      this.city.trafficLanes,
      newSeed,
      this.atlas,
      this.headlightsOn
    );
    this.scene.add(this.traffic.group);

    this.resetCarToSpawn();
    this.snapCameraImmediate();
    this.callbacks.onMiniMapReady(this.city.miniMap, this.city.seed);
  }

  public setTouchControl(key: keyof ControlState, active: boolean) {
    this.touchControls[key] = active;
    if (active) this.audio.unlock();
  }

  private handleKeyDown(e: KeyboardEvent) {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const code = e.code;
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      e.preventDefault();
    }
    this.audio.unlock();

    if (code === 'KeyW' || code === 'ArrowUp') this.keys.forward = true;
    if (code === 'KeyS' || code === 'ArrowDown') this.keys.backward = true;
    if (code === 'KeyA' || code === 'ArrowLeft') this.keys.left = true;
    if (code === 'KeyD' || code === 'ArrowRight') this.keys.right = true;
    if (code === 'Space') this.keys.brake = true;
    if (code === 'ShiftLeft' || code === 'ShiftRight') this.keys.boost = true;
  }

  private handleKeyUp(e: KeyboardEvent) {
    const code = e.code;
    if (code === 'KeyW' || code === 'ArrowUp') this.keys.forward = false;
    if (code === 'KeyS' || code === 'ArrowDown') this.keys.backward = false;
    if (code === 'KeyA' || code === 'ArrowLeft') this.keys.left = false;
    if (code === 'KeyD' || code === 'ArrowRight') this.keys.right = false;
    if (code === 'Space') this.keys.brake = false;
    if (code === 'ShiftLeft' || code === 'ShiftRight') this.keys.boost = false;
  }

  private handleResize() {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setSize(w, h);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(Math.max(1, w / 2), Math.max(1, h / 2));
    }
  }

  private stepPhysics(dt: number) {
    const fwdInput = (this.keys.forward || this.touchControls.forward ? 1 : 0) -
      (this.keys.backward || this.touchControls.backward ? 1 : 0);
    const steerInput = (this.keys.left || this.touchControls.left ? 1 : 0) -
      (this.keys.right || this.touchControls.right ? 1 : 0);
    const handbrake = this.keys.brake || this.touchControls.brake;
    const boosting = (this.keys.boost || this.touchControls.boost) && fwdInput > 0;

    // Forward & right unit vectors (heading=0 faces -Z)
    const fx = -Math.sin(this.carHeading);
    const fz = -Math.cos(this.carHeading);
    const rx = Math.cos(this.carHeading);
    const rz = -Math.sin(this.carHeading);

    // Decompose velocity into forward & lateral components
    let forwardVel = this.carVx * fx + this.carVz * fz;
    let lateralVel = this.carVx * rx + this.carVz * rz;

    const maxSpeed = boosting ? 44 : 30;
    const maxRev = -12;
    const accel = boosting ? 28 : 19;
    const brakingActive = handbrake || (fwdInput < 0 && forwardVel > 1.5);

    if (fwdInput > 0) {
      forwardVel += accel * dt;
    } else if (fwdInput < 0) {
      forwardVel += (forwardVel > 0.5 ? 30 : 12) * fwdInput * dt;
    } else {
      // Natural rolling drag
      forwardVel *= Math.exp(-1.55 * dt);
    }

    if (handbrake) {
      forwardVel *= Math.exp(-3.4 * dt);
    }

    forwardVel = THREE.MathUtils.clamp(forwardVel, maxRev, maxSpeed);

    // Smooth steering angle
    this.steerAngle = THREE.MathUtils.damp(this.steerAngle, steerInput * 0.44, 11, dt);

    // Speed-sensitive turning (reverse flips steering)
    const speedFactor = THREE.MathUtils.clamp(Math.abs(forwardVel) / 6.5, 0, 1);
    const turnRate = handbrake ? 2.55 : 2.05;
    const dirSign = forwardVel >= -0.2 ? 1 : -1;
    const highSpeedTaper = 1 / (1 + Math.abs(forwardVel) * 0.018);
    this.carHeading += steerInput * turnRate * speedFactor * highSpeedTaper * dirSign * dt;

    // Recompute forward/right after yaw change
    const nfx = -Math.sin(this.carHeading);
    const nfz = -Math.cos(this.carHeading);
    const nrx = Math.cos(this.carHeading);
    const nrz = -Math.sin(this.carHeading);

    // Lateral grip (looser while drifting on handbrake!)
    const grip = handbrake ? 1.8 : 7.8;
    lateralVel *= Math.exp(-grip * dt);

    this.carVx = nfx * forwardVel + nrx * lateralVel;
    this.carVz = nfz * forwardVel + nrz * lateralVel;

    this.carX += this.carVx * dt;
    this.carZ += this.carVz * dt;

    // Building & fountain AABB collision with smooth sliding response
    const carRadius = 1.42;
    for (const c of this.city.colliders) {
      const closestX = THREE.MathUtils.clamp(this.carX, c.minX, c.maxX);
      const closestZ = THREE.MathUtils.clamp(this.carZ, c.minZ, c.maxZ);
      const dx = this.carX - closestX;
      const dz = this.carZ - closestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq < carRadius * carRadius) {
        const dist = Math.sqrt(distSq);
        let nx = 0;
        let nz = 1;
        let push = carRadius;
        if (dist > 0.0001) {
          nx = dx / dist;
          nz = dz / dist;
          push = carRadius - dist;
        } else {
          // Inside box edge fallback
          const dl = Math.abs(this.carX - c.minX);
          const dr = Math.abs(c.maxX - this.carX);
          const dtEdge = Math.abs(this.carZ - c.minZ);
          const db = Math.abs(c.maxZ - this.carZ);
          const m = Math.min(dl, dr, dtEdge, db);
          if (m === dl) { nx = -1; nz = 0; push = dl + carRadius; }
          else if (m === dr) { nx = 1; nz = 0; push = dr + carRadius; }
          else if (m === dtEdge) { nx = 0; nz = -1; push = dtEdge + carRadius; }
          else { nx = 0; nz = 1; push = db + carRadius; }
        }
        this.carX += nx * push;
        this.carZ += nz * push;
        const vn = this.carVx * nx + this.carVz * nz;
        if (vn < 0) {
          this.carVx -= 1.25 * vn * nx;
          this.carVz -= 1.25 * vn * nz;
          this.carVx *= 0.85;
          this.carVz *= 0.85;
        }
      }
    }

    // Traffic collision
    const tc = this.traffic.checkCollision(this.carX, this.carZ, carRadius);
    if (tc.hit) {
      this.carX += tc.pushX;
      this.carZ += tc.pushZ;
      this.carVx *= 0.65;
      this.carVz *= 0.65;
    }

    // Soft outer boundary clamp so player stays inside the sprawling city
    const limit = this.city.boundHalf;
    if (this.carX > limit) { this.carX = limit; this.carVx = Math.min(0, this.carVx) * -0.4; }
    if (this.carX < -limit) { this.carX = -limit; this.carVx = Math.max(0, this.carVx) * -0.4; }
    if (this.carZ > limit) { this.carZ = limit; this.carVz = Math.min(0, this.carVz) * -0.4; }
    if (this.carZ < -limit) { this.carZ = -limit; this.carVz = Math.max(0, this.carVz) * -0.4; }

    // Update car transforms & dynamic suspension pitch/roll
    const targetPitch = (boosting ? -0.04 : fwdInput * -0.025) + (brakingActive ? 0.042 : 0);
    const targetRoll = -steerInput * THREE.MathUtils.clamp(Math.abs(forwardVel) / 18, 0, 1) * 0.055;
    this.bodyPitch = THREE.MathUtils.damp(this.bodyPitch, targetPitch, 8, dt);
    this.bodyRoll = THREE.MathUtils.damp(this.bodyRoll, targetRoll, 9, dt);

    this.car.root.position.set(this.carX, 0, this.carZ);
    this.car.root.rotation.y = this.carHeading;
    this.car.bodyPivot.rotation.x = this.bodyPitch;
    this.car.bodyPivot.rotation.z = this.bodyRoll;

    // Spin wheels & steer front wheels
    this.wheelSpin -= (forwardVel / 0.36) * dt;
    for (const fw of this.car.frontWheels) fw.rotation.y = this.steerAngle;
    for (const wr of this.car.wheelRollers) wr.rotation.x = this.wheelSpin;

    this.car.setBraking(brakingActive);
    this.car.setBoosting(boosting);

    const speedAbs = Math.hypot(this.carVx, this.carVz);
    const isDrifting = handbrake && speedAbs > 6;
    this.audio.update(speedAbs, isDrifting, boosting);

    // Update atmosphere particles centered on player
    this.updateAtmosphereParticles(dt);

    // Push throttled HUD updates
    const now = performance.now();
    if (now - this.lastHudPush > 65) {
      this.lastHudPush = now;
      const speedKmh = Math.round(speedAbs * 3.6);
      const gear =
        forwardVel < -0.5
          ? 'R'
          : speedKmh < 3
            ? 'N'
            : String(Math.min(6, Math.max(1, Math.ceil(speedKmh / 28))));
      this.callbacks.onHudUpdate({
        speedKmh,
        gear,
        headingRad: this.carHeading,
        carX: this.carX,
        carZ: this.carZ,
        boosting,
        drifting: isDrifting,
        headlightsOn: this.headlightsOn,
      });
    }
  }

  private updateAtmosphereParticles(dt: number) {
    if (this.rainLines.visible) {
      const arr = this.rainPositions;
      for (let i = 0; i < arr.length; i += 6) {
        arr[i + 1] -= 32 * dt;
        arr[i + 4] -= 32 * dt;
        if (arr[i + 1] < 0) {
          const rx = this.carX + (Math.random() - 0.5) * 90;
          const ry = 28 + Math.random() * 18;
          const rz = this.carZ + (Math.random() - 0.5) * 90;
          arr[i] = rx;
          arr[i + 1] = ry;
          arr[i + 2] = rz;
          arr[i + 3] = rx + 0.14;
          arr[i + 4] = ry - 2.0;
          arr[i + 5] = rz + 0.22;
        }
      }
      this.rainLines.geometry.attributes.position.needsUpdate = true;
    }

    if (this.dustPoints.visible) {
      this.dustPoints.position.set(this.carX * 0.92, Math.sin(this.elapsed * 0.4) * 0.6, this.carZ * 0.92);
      this.dustPoints.rotation.y = this.elapsed * 0.015;
    }
  }

  private updateCamera(dt: number) {
    const speedAbs = Math.hypot(this.carVx, this.carVz);
    const fx = -Math.sin(this.carHeading);
    const fz = -Math.cos(this.carHeading);

    // Subtle dynamic FOV widening with speed
    const targetFov = this.cameraMode === 'hood' ? 66 + speedAbs * 0.28 : 57 + speedAbs * 0.34;
    this.camFov = THREE.MathUtils.damp(this.camFov, targetFov, 4.5, dt);
    if (Math.abs(this.camera.fov - this.camFov) > 0.04) {
      this.camera.fov = this.camFov;
      this.camera.updateProjectionMatrix();
    }

    if (this.cameraMode === 'chase') {
      const dist = 9.4 + THREE.MathUtils.clamp(speedAbs * 0.06, 0, 2.2);
      _camDesired.set(
        this.carX - fx * dist,
        3.95 + THREE.MathUtils.clamp(speedAbs * 0.02, 0, 0.7),
        this.carZ - fz * dist
      );
      _lookTarget.set(this.carX + fx * 7.5, 1.55, this.carZ + fz * 7.5);
      const lambda = this.isSoftwareGl ? 12 : 6.5;
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camDesired.x, lambda, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camDesired.y, lambda, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camDesired.z, lambda, dt);
      this.camera.lookAt(_lookTarget);
    } else if (this.cameraMode === 'hood') {
      _camDesired.set(this.carX + fx * 0.35, 1.56, this.carZ + fz * 0.35);
      _lookTarget.set(this.carX + fx * 26, 1.35, this.carZ + fz * 26);
      this.camera.position.copy(_camDesired);
      this.camera.lookAt(_lookTarget);
    } else {
      // Cinema drone orbit gliding over the lit city
      this.cinemaOrbit += dt * 0.22;
      const r = 24;
      _camDesired.set(
        this.carX + Math.sin(this.carHeading + this.cinemaOrbit) * r,
        13.5,
        this.carZ + Math.cos(this.carHeading + this.cinemaOrbit) * r
      );
      _camTarget.set(this.carX, 2.2, this.carZ);
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camDesired.x, 3.8, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camDesired.y, 3.8, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camDesired.z, 3.8, dt);
      this.camera.lookAt(_camTarget);
    }

    // Keep sky dome centered on camera so horizon never shifts
    this.sky.mesh.position.copy(this.camera.position);
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = () => {
    if (this.disposed) return;
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.elapsed += dt;

    this.stepPhysics(dt);
    this.traffic.update(dt, this.carX, this.carZ);
    this.city.updateAnimation(this.elapsed);
    this.sky.uniforms.uTime.value = this.elapsed;
    this.updateCamera(dt);
    this.updateSunPosition();

    if (this.composer && !this.isSoftwareGl) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('resize', this.onResizeBound);
    window.removeEventListener('blur', this.onWindowBlurBound);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLostBound);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestoredBound);

    this.city.dispose();
    this.traffic.dispose();
    this.car.dispose();
    this.sky.dispose();
    this.atlas.dispose();
    this.rainLines.geometry.dispose();
    (this.rainLines.material as THREE.Material).dispose();
    this.dustPoints.geometry.dispose();
    (this.dustPoints.material as THREE.Material).dispose();
    this.audio.dispose();

    if (this.composer) {
      this.composer.dispose();
    }
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
