import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { EngineAudio, NpcAudioSource, SpatialAudioEnvironment } from './audio';
import { createPlayerCar, PlayerCar } from './carBuilder';
import { GeneratedWorld, generateIslandWorld } from './cityGenerator';
import {
  HARBOR_PIER_CENTER,
  LIGHTHOUSE_POS,
  ROUNDABOUT_CENTER,
  VILLAGE_CENTER_X,
} from './islandTerrain';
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
  onMiniMapReady: (data: MiniMapData) => void;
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

/**
 * Physical speed multiplier: the car genuinely travels ~72% faster across the
 * elongated island while the displayed km/h readout stays calibrated to the
 * original comfortable range (0..108 normal / 0..158 boost).
 */
const WORLD_SPEED_FACTOR = 1.85;

// Reusable zero-GC math helpers
const _camTarget = new THREE.Vector3();
const _camDesired = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _sunPos = new THREE.Vector3();
const _surfNormal = new THREE.Vector3(0, 1, 0);
const _carFwd = new THREE.Vector3();
const _carRight = new THREE.Vector3();
const _carUp = new THREE.Vector3();
const _basisMat = new THREE.Matrix4();
const _targetQuat = new THREE.Quaternion();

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
  private world: GeneratedWorld;
  private traffic: TrafficSystem;
  private car: PlayerCar;
  private audio: EngineAudio;
  private audibleNpcs: NpcAudioSource[] = [];
  private spatialEnv: SpatialAudioEnvironment = {
    oceanProximity: 0,
    cityProximity: 1,
    fountainProximity: 0,
    harborDistance: 200,
    harborPan: 0,
    elevation: 4,
  };

  // Current vehicle state
  private mood: LightingMood;
  private cameraMode: CameraMode = 'chase';
  private headlightsOn = true;
  private carX = 0;
  private carY = 4.3;
  private carZ = 0;
  private carHeading = -Math.PI / 2;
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
  private onFirstGestureBound: () => void;

  constructor(
    container: HTMLElement,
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
    this.renderer.setSize(
      container.clientWidth || window.innerWidth,
      container.clientHeight || window.innerHeight
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.fog = new THREE.FogExp2(this.mood.fogColor, this.mood.fogDensity);
    this.scene.fog = this.fog;
    this.scene.background = new THREE.Color(this.mood.skyHorizon);

    // Zero-dependency procedural studio environment map for crisp metallic & clearcoat reflections
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = this.mood.envIntensity;
    pmrem.dispose();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(58, width / Math.max(1, height), 0.3, 3400);

    // UNCHANGED warm/cool outdoor lighting rig (1 shadow caster!)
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
    this.sunLight.shadow.camera.far = 420;
    const d = 145;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.05;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.fillLight = new THREE.DirectionalLight(this.mood.fillColor, this.mood.fillIntensity);
    this.fillLight.position.set(80, 70, 90);
    this.scene.add(this.fillLight);

    this.rimLight = new THREE.DirectionalLight(this.mood.rimColor, this.mood.rimIntensity);
    this.rimLight.position.set(-70, 45, -85);
    this.scene.add(this.rimLight);

    // UNCHANGED Sky dome
    this.sky = createSkySystem(this.mood);
    this.scene.add(this.sky.mesh);

    // Procedural PBR & nature textures
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.atlas = createCityTextureAtlas(Math.min(8, maxAniso));

    // Handcrafted fixed island world + curved 3D spline traffic
    this.world = generateIslandWorld(this.atlas, this.mood);
    this.scene.add(this.world.group);
    this.traffic = createTrafficSystem(
      this.world.trafficLanes,
      this.atlas,
      this.mood.autoHeadlights,
      this.world.island,
      (hx, _hy, hz, style, pitch) => {
        const dx = hx - this.carX;
        const dz = hz - this.carZ;
        const dist = Math.hypot(dx, dz);
        if (dist > 95) return;
        const att = 1 - dist / 95;
        const rx = Math.cos(this.carHeading);
        const rz = -Math.sin(this.carHeading);
        const pan = (dx * rx + dz * rz) / Math.max(8, dist);
        this.audio.playHorn(style, att * att, pitch, pan);
      }
    );
    this.scene.add(this.traffic.group);

    // Player sports car (unchanged sculpted model!)
    this.car = createPlayerCar(this.atlas, initialColorHex);
    this.car.setHeadlights(this.headlightsOn);
    this.scene.add(this.car.root);
    this.resetCarToSpawn();

    // UNCHANGED subtle bloom post-processing on hardware GPUs
    if (!this.isSoftwareGl) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.max(1, width / 2), Math.max(1, height / 2)),
        this.mood.bloomStrength,
        0.38,
        this.mood.bloomThreshold
      );
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(new OutputPass());
    }

    this.audio = new EngineAudio();
    this.audio.setMood(this.mood.id);
    this.audio.unlock();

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
    this.onFirstGestureBound = () => {
      this.audio.unlock();
    };

    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('resize', this.onResizeBound);
    window.addEventListener('blur', this.onWindowBlurBound);
    window.addEventListener('pointerdown', this.onFirstGestureBound, { passive: true });
    window.addEventListener('touchstart', this.onFirstGestureBound, { passive: true });
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLostBound);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestoredBound);

    this.callbacks.onMiniMapReady(this.world.miniMap);
    this.callbacks.onHeadlightsChange(this.headlightsOn);

    this.snapCameraImmediate();
    this.lastTime = performance.now();
    this.tick();
  }

  private resetCarToSpawn() {
    this.carX = this.world.spawnPoint.x;
    this.carY = this.world.spawnPoint.y;
    this.carZ = this.world.spawnPoint.z;
    this.carHeading = this.world.spawnPoint.heading;
    this.carVx = 0;
    this.carVz = 0;
    this.steerAngle = 0;
    this.bodyPitch = 0;
    this.bodyRoll = 0;
    _surfNormal.set(0, 1, 0);
    this.car.root.position.set(this.carX, this.carY, this.carZ);
    this.car.root.rotation.set(0, this.carHeading, 0);
  }

  private snapCameraImmediate() {
    const backX = Math.sin(this.carHeading) * 9.8;
    const backZ = Math.cos(this.carHeading) * 9.8;
    this.camera.position.set(this.carX + backX, this.carY + 4.1, this.carZ + backZ);
    this.camera.lookAt(
      this.carX - Math.sin(this.carHeading) * 10,
      this.carY + 1.6,
      this.carZ - Math.cos(this.carHeading) * 10
    );
  }

  private updateSunPosition() {
    _sunPos.set(...this.mood.sunDirection).normalize().multiplyScalar(185);
    this.sunLight.position.set(
      this.carX + _sunPos.x,
      this.carY + Math.max(18, _sunPos.y),
      this.carZ + _sunPos.z
    );
    this.sunLight.target.position.set(this.carX, this.carY, this.carZ);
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

    if (this.bloomPass) {
      this.bloomPass.strength = next.bloomStrength;
      this.bloomPass.threshold = next.bloomThreshold;
    }

    this.world.updateLighting(next);
    this.headlightsOn = next.autoHeadlights;
    this.car.setHeadlights(this.headlightsOn);
    this.traffic.setLightsIntensity(this.headlightsOn);
    this.audio.setMood(next.id);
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

  public setMusicEnabled(enabled: boolean) {
    this.audio.setMusicEnabled(enabled);
  }

  public playPlayerHorn() {
    this.audio.unlock();
    this.audio.playHorn('short', 0.85, 1.0, 0);
  }

  public resetPosition() {
    this.resetCarToSpawn();
    this.snapCameraImmediate();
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
    if (code === 'KeyE' && !e.repeat) this.playPlayerHorn();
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
    const fwdInput =
      (this.keys.forward || this.touchControls.forward ? 1 : 0) -
      (this.keys.backward || this.touchControls.backward ? 1 : 0);
    const steerInput =
      (this.keys.left || this.touchControls.left ? 1 : 0) -
      (this.keys.right || this.touchControls.right ? 1 : 0);
    const handbrake = this.keys.brake || this.touchControls.brake;
    const boosting = (this.keys.boost || this.touchControls.boost) && fwdInput > 0;

    // Forward & right unit vectors (heading=0 faces -Z)
    const fx = -Math.sin(this.carHeading);
    const fz = -Math.cos(this.carHeading);
    const rx = Math.cos(this.carHeading);
    const rz = -Math.sin(this.carHeading);

    let forwardVel = this.carVx * fx + this.carVz * fz;
    let lateralVel = this.carVx * rx + this.carVz * rz;

    // Genuinely faster world speeds (~1.72x old speed) without raising displayed km/h!
    const maxSpeed = (boosting ? 44 : 30) * WORLD_SPEED_FACTOR;
    const maxRev = -12 * WORLD_SPEED_FACTOR;
    const accel = (boosting ? 28 : 19.5) * WORLD_SPEED_FACTOR;
    const brakingActive = handbrake || (fwdInput < 0 && forwardVel > 2.0);

    if (fwdInput > 0) {
      forwardVel += accel * dt;
    } else if (fwdInput < 0) {
      forwardVel += (forwardVel > 0.8 ? 34 : 13) * WORLD_SPEED_FACTOR * fwdInput * dt;
    } else {
      forwardVel *= Math.exp(-1.45 * dt);
    }

    if (handbrake) {
      forwardVel *= Math.exp(-3.1 * dt);
    }

    forwardVel = THREE.MathUtils.clamp(forwardVel, maxRev, maxSpeed);

    this.steerAngle = THREE.MathUtils.damp(this.steerAngle, steerInput * 0.44, 11, dt);

    // Smooth speed-sensitive steering tuned for higher real speed sweeping curves
    const displaySpeedRef = Math.abs(forwardVel) / WORLD_SPEED_FACTOR;
    const speedFactor = THREE.MathUtils.clamp(displaySpeedRef / 6.2, 0, 1);
    const turnRate = handbrake ? 2.45 : 1.92;
    const dirSign = forwardVel >= -0.2 ? 1 : -1;
    const highSpeedTaper = 1 / (1 + displaySpeedRef * 0.022);
    this.carHeading += steerInput * turnRate * speedFactor * highSpeedTaper * dirSign * dt;

    const nfx = -Math.sin(this.carHeading);
    const nfz = -Math.cos(this.carHeading);
    const nrx = Math.cos(this.carHeading);
    const nrz = -Math.sin(this.carHeading);

    const grip = handbrake ? 2.0 : 8.2;
    lateralVel *= Math.exp(-grip * dt);

    this.carVx = nfx * forwardVel + nrx * lateralVel;
    this.carVz = nfz * forwardVel + nrz * lateralVel;

    const prevX = this.carX;
    const prevZ = this.carZ;
    this.carX += this.carVx * dt;
    this.carZ += this.carVz * dt;

    // Sample road / terrain surface right underneath the car
    const surface = this.world.island.getDriveSurface(this.carX, this.carZ, this.carY);

    // Bridge & mountain cliffside guardrail containment (keeps car safely sliding on deck!)
    if (surface.roadSample && (surface.isBridge || (surface.roadKind === 'mountain' && surface.y > 13.5 && surface.y < 34.8))) {
      const sp = surface.roadSample;
      const dx = this.carX - sp.x;
      const dz = this.carZ - sp.z;
      const sideDist = dx * sp.rx + dz * sp.rz;
      const maxEdge = surface.roadHalfW - 1.15;
      if (Math.abs(sideDist) > maxEdge) {
        const sign = Math.sign(sideDist);
        const corr = sideDist - sign * maxEdge;
        this.carX -= sp.rx * corr;
        this.carZ -= sp.rz * corr;
        const vn = this.carVx * sp.rx * sign + this.carVz * sp.rz * sign;
        if (vn > 0) {
          this.carVx -= 1.15 * vn * sp.rx * sign;
          this.carVz -= 1.15 * vn * sp.rz * sign;
          this.carVx *= 0.92;
          this.carVz *= 0.92;
        }
      }
    }

    // Soft natural shoreline containment so the car doesn't drive deep into the ocean
    if (!surface.isBridge && surface.y < 0.35) {
      this.carX = prevX;
      this.carZ = prevZ;
      this.carVx *= -0.35;
      this.carVz *= -0.35;
    }

    // Building, rock, fountain & landmark collisions (supports rotated OBB + circles!)
    const carRadius = 1.42;
    for (const c of this.world.colliders) {
      // Quick broadphase AABB reject
      if (
        this.carX + carRadius < c.minX ||
        this.carX - carRadius > c.maxX ||
        this.carZ + carRadius < c.minZ ||
        this.carZ - carRadius > c.maxZ
      ) {
        continue;
      }

      if (c.radius !== undefined && c.cx !== undefined && c.cz !== undefined) {
        const dx = this.carX - c.cx;
        const dz = this.carZ - c.cz;
        const dist = Math.hypot(dx, dz);
        const minDist = c.radius + carRadius;
        if (dist < minDist) {
          const nx = dist > 0.001 ? dx / dist : 0;
          const nz = dist > 0.001 ? dz / dist : 1;
          const push = minDist - dist;
          this.carX += nx * push;
          this.carZ += nz * push;
          const vn = this.carVx * nx + this.carVz * nz;
          if (vn < 0) {
            this.carVx -= 1.2 * vn * nx;
            this.carVz -= 1.2 * vn * nz;
            this.carVx *= 0.85;
            this.carVz *= 0.85;
          }
        }
        continue;
      }

      if (
        c.cx !== undefined &&
        c.cz !== undefined &&
        c.halfW !== undefined &&
        c.halfD !== undefined
      ) {
        const rot = c.rotY ?? 0;
        const cosR = Math.cos(-rot);
        const sinR = Math.sin(-rot);
        const relX = this.carX - c.cx;
        const relZ = this.carZ - c.cz;
        const lx = relX * cosR - relZ * sinR;
        const lz = relX * sinR + relZ * cosR;
        const clampedX = THREE.MathUtils.clamp(lx, -c.halfW, c.halfW);
        const clampedZ = THREE.MathUtils.clamp(lz, -c.halfD, c.halfD);
        const dlx = lx - clampedX;
        const dlz = lz - clampedZ;
        const distSq = dlx * dlx + dlz * dlz;
        if (distSq < carRadius * carRadius) {
          const dist = Math.sqrt(distSq);
          let lnx = 0;
          let lnz = 1;
          let push = carRadius - dist;
          if (dist > 0.0001) {
            lnx = dlx / dist;
            lnz = dlz / dist;
          } else {
            const ox = c.halfW - Math.abs(lx);
            const oz = c.halfD - Math.abs(lz);
            if (ox < oz) {
              lnx = lx >= 0 ? 1 : -1;
              lnz = 0;
              push = ox + carRadius;
            } else {
              lnx = 0;
              lnz = lz >= 0 ? 1 : -1;
              push = oz + carRadius;
            }
          }
          const cosW = Math.cos(rot);
          const sinW = Math.sin(rot);
          const nx = lnx * cosW - lnz * sinW;
          const nz = lnx * sinW + lnz * cosW;
          this.carX += nx * push;
          this.carZ += nz * push;
          const vn = this.carVx * nx + this.carVz * nz;
          if (vn < 0) {
            this.carVx -= 1.2 * vn * nx;
            this.carVz -= 1.2 * vn * nz;
            this.carVx *= 0.85;
            this.carVz *= 0.85;
          }
        }
      }
    }

    // Re-sample ground height after collisions & clamp smooth vertical follow
    const finalSurf = this.world.island.getDriveSurface(this.carX, this.carZ, this.carY);
    this.carY = THREE.MathUtils.damp(this.carY, finalSurf.y, 18, dt);

    // Traffic collision — gentle push & slide along contact normal so glancing brushes don't shove or stick
    const tc = this.traffic.checkCollision(this.carX, this.carY, this.carZ, carRadius);
    if (tc.hit) {
      this.carX += tc.pushX * 0.85;
      this.carZ += tc.pushZ * 0.85;
      const pushLen = Math.hypot(tc.pushX, tc.pushZ);
      if (pushLen > 0.0001) {
        const nx = tc.pushX / pushLen;
        const nz = tc.pushZ / pushLen;
        const vn = this.carVx * nx + this.carVz * nz;
        if (vn < 0) {
          this.carVx -= 1.05 * vn * nx;
          this.carVz -= 1.05 * vn * nz;
        }
        this.carVx *= 0.9;
        this.carVz *= 0.9;
      }
    }

    // Align car orientation smoothly to road/terrain normal + yaw heading
    _surfNormal.x = THREE.MathUtils.damp(_surfNormal.x, finalSurf.nx, 10, dt);
    _surfNormal.y = THREE.MathUtils.damp(_surfNormal.y, finalSurf.ny, 10, dt);
    _surfNormal.z = THREE.MathUtils.damp(_surfNormal.z, finalSurf.nz, 10, dt);
    _carUp.copy(_surfNormal).normalize();

    _carFwd.set(nfx, 0, nfz);
    // Project heading forward vector onto surface plane
    const dotFU = _carFwd.dot(_carUp);
    _carFwd.addScaledVector(_carUp, -dotFU).normalize();
    _carRight.crossVectors(_carFwd, _carUp).normalize();
    _basisMat.makeBasis(_carRight, _carUp, _carFwd.clone().negate());
    _targetQuat.setFromRotationMatrix(_basisMat);

    this.car.root.position.set(this.carX, this.carY, this.carZ);
    this.car.root.quaternion.slerp(_targetQuat, 1 - Math.exp(-12 * dt));

    // Suspension pitch/roll response
    const targetPitch = (boosting ? -0.042 : fwdInput * -0.026) + (brakingActive ? 0.042 : 0);
    const targetRoll =
      -steerInput * THREE.MathUtils.clamp(displaySpeedRef / 18, 0, 1) * 0.055;
    this.bodyPitch = THREE.MathUtils.damp(this.bodyPitch, targetPitch, 8, dt);
    this.bodyRoll = THREE.MathUtils.damp(this.bodyRoll, targetRoll, 9, dt);
    this.car.bodyPivot.rotation.x = this.bodyPitch;
    this.car.bodyPivot.rotation.z = this.bodyRoll;

    // Spin wheels authentically at real ground speed
    this.wheelSpin -= (forwardVel / 0.36) * dt;
    for (const fw of this.car.frontWheels) fw.rotation.y = this.steerAngle;
    for (const wr of this.car.wheelRollers) wr.rotation.x = this.wheelSpin;

    this.car.setBraking(brakingActive);
    this.car.setBoosting(boosting);

    const speedAbs = Math.hypot(this.carVx, this.carVz);
    const displaySpeedMs = speedAbs / WORLD_SPEED_FACTOR;
    const isDrifting = handbrake && displaySpeedMs > 6;
    const throttleActive = fwdInput > 0 && !handbrake;

    // Sample spatial audio environment (coast/ocean, downtown city, fountain, harbor ship direction)
    const rawLand = this.world.island.rawLandHeightAt;
    let waterHits = 0;
    const probeR = 62;
    if (rawLand(this.carX + probeR, this.carZ) < 1.2) waterHits++;
    if (rawLand(this.carX - probeR, this.carZ) < 1.2) waterHits++;
    if (rawLand(this.carX, this.carZ + probeR) < 1.2) waterHits++;
    if (rawLand(this.carX, this.carZ - probeR) < 1.2) waterHits++;
    if (rawLand(this.carX, this.carZ) < 1.5) waterHits += 2;

    const harborDx = HARBOR_PIER_CENTER.x + 8 - this.carX;
    const harborDz = HARBOR_PIER_CENTER.z + 55 - this.carZ;
    const harborDist = Math.hypot(harborDx, harborDz);
    const bayDist = Math.hypot(418 - this.carX, -15 - this.carZ);
    const lhDist = Math.hypot(LIGHTHOUSE_POS.x - this.carX, LIGHTHOUSE_POS.z - this.carZ);

    let oceanProx = Math.min(1, waterHits / 3.5);
    if (finalSurf.isBridge) oceanProx = Math.max(oceanProx, 0.92);
    if (harborDist < 150) oceanProx = Math.max(oceanProx, 1 - harborDist / 150);
    if (lhDist < 150) oceanProx = Math.max(oceanProx, 1 - lhDist / 150);
    if (this.carY > 22) {
      oceanProx *= Math.max(0.15, 1 - (this.carY - 22) / 24);
    }

    const cityDx = Math.max(0, Math.abs(this.carX + 9) - 158);
    const cityDz = Math.max(0, Math.abs(this.carZ + 1) - 166);
    const cityDist = Math.hypot(cityDx, cityDz);
    const downtownProx = Math.max(0, 1 - cityDist / 105);
    const villageDist = Math.hypot(this.carX - VILLAGE_CENTER_X, this.carZ);
    const villageProx = Math.max(0, 1 - villageDist / 115) * 0.35;

    const rbDist = Math.hypot(this.carX - ROUNDABOUT_CENTER.x, this.carZ - ROUNDABOUT_CENTER.z);
    const fountainProx = Math.max(0, 1 - Math.max(0, rbDist - 12) / 48);

    // Pick closest maritime horn origin (harbor freighter vs bay shipping channel)
    const shipDx = harborDist <= bayDist ? harborDx : 418 - this.carX;
    const shipDz = harborDist <= bayDist ? harborDz : -15 - this.carZ;
    const shipDist = Math.min(harborDist, bayDist);
    const shipPan = (shipDx * nrx + shipDz * nrz) / Math.max(25, shipDist);

    this.spatialEnv.oceanProximity = oceanProx;
    this.spatialEnv.cityProximity = Math.max(downtownProx, villageProx);
    this.spatialEnv.fountainProximity = fountainProx;
    this.spatialEnv.harborDistance = shipDist;
    this.spatialEnv.harborPan = shipPan;
    this.spatialEnv.elevation = this.carY;

    this.traffic.getAudibleVehicles(
      this.carX,
      this.carY,
      this.carZ,
      this.carVx,
      this.carVz,
      nrx,
      nrz,
      this.audibleNpcs
    );

    this.audio.update(
      dt,
      displaySpeedMs,
      isDrifting,
      boosting,
      throttleActive,
      this.spatialEnv,
      this.audibleNpcs
    );

    // Push throttled HUD updates (displayed km/h intentionally stays calibrated to original scale!)
    const now = performance.now();
    if (now - this.lastHudPush > 65) {
      this.lastHudPush = now;
      const speedKmh = Math.round(displaySpeedMs * 3.6);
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
        elevation: Math.max(0, Math.round(this.carY)),
        boosting,
        drifting: isDrifting,
        headlightsOn: this.headlightsOn,
      });
    }
  }

  private updateCamera(dt: number) {
    const speedAbs = Math.hypot(this.carVx, this.carVz);
    const displaySpeed = speedAbs / WORLD_SPEED_FACTOR;
    const fx = -Math.sin(this.carHeading);
    const fz = -Math.cos(this.carHeading);

    // Subtle speed-reactive FOV widening adds natural speed sensation without distorting horizon
    const targetFov =
      this.cameraMode === 'hood' ? 68 + displaySpeed * 0.34 : 58 + displaySpeed * 0.42;
    this.camFov = THREE.MathUtils.damp(this.camFov, targetFov, 4.5, dt);
    if (Math.abs(this.camera.fov - this.camFov) > 0.04) {
      this.camera.fov = this.camFov;
      this.camera.updateProjectionMatrix();
    }

    if (this.cameraMode === 'chase') {
      const dist = 9.4 + THREE.MathUtils.clamp(displaySpeed * 0.065, 0, 2.4);
      const desX = this.carX - fx * dist;
      const desZ = this.carZ - fz * dist;
      const groundAtCam = this.world.island.terrainHeightAt(desX, desZ);
      const desY = Math.max(
        groundAtCam + 1.8,
        this.carY + 3.9 + THREE.MathUtils.clamp(displaySpeed * 0.018, 0, 0.7)
      );
      _camDesired.set(desX, desY, desZ);
      _lookTarget.set(this.carX + fx * 10, this.carY + 1.55, this.carZ + fz * 10);
      const lambda = this.isSoftwareGl ? 12 : 7.0;
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camDesired.x, lambda, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camDesired.y, lambda, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camDesired.z, lambda, dt);
      this.camera.lookAt(_lookTarget);
    } else if (this.cameraMode === 'hood') {
      _camDesired.set(this.carX + fx * 0.35, this.carY + 1.58, this.carZ + fz * 0.35);
      _lookTarget.set(this.carX + fx * 28, this.carY + 1.4, this.carZ + fz * 28);
      this.camera.position.copy(_camDesired);
      this.camera.lookAt(_lookTarget);
    } else {
      this.cinemaOrbit += dt * 0.22;
      const r = 28;
      const desX = this.carX + Math.sin(this.carHeading + this.cinemaOrbit) * r;
      const desZ = this.carZ + Math.cos(this.carHeading + this.cinemaOrbit) * r;
      const groundAtCam = this.world.island.terrainHeightAt(desX, desZ);
      _camDesired.set(desX, Math.max(groundAtCam + 3.5, this.carY + 14.5), desZ);
      _camTarget.set(this.carX, this.carY + 2.2, this.carZ);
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
    this.traffic.update(
      dt,
      this.elapsed,
      this.carX,
      this.carY,
      this.carZ,
      this.carVx,
      this.carVz
    );
    this.world.updateAnimation(this.elapsed);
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
    window.removeEventListener('pointerdown', this.onFirstGestureBound);
    window.removeEventListener('touchstart', this.onFirstGestureBound);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLostBound);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestoredBound);

    this.world.dispose();
    this.traffic.dispose();
    this.car.dispose();
    this.sky.dispose();
    this.atlas.dispose();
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
