import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { EngineAudio, NpcAudioSource, SpatialAudioEnvironment } from './audio';
import { createPlayerPlane, PlayerPlane } from './airplaneBuilder';
import { BenchCameraShot, BenchSpot } from './beachBuilder';
import { createPlayerCar, PlayerCar } from './carBuilder';
import {
  animateCharacter,
  buildCharacterMesh,
  CharacterRig,
  PLAYER_CHAR_PALETTE,
} from './characters';
import { GeneratedWorld, generateIslandWorld } from './cityGenerator';
import { SpatialColliderGrid } from './colliderSpatial';
import {
  updateConformingLocalPatch,
  updateHeadlightProjectionGrid,
} from './groundLightProjection';
import {
  AIRPORT_PLANE_SPAWN,
  DriveSurface,
  HARBOR_PIER_CENTER,
  LIGHTHOUSE_POS,
  ROUNDABOUT_CENTER,
  TUNNEL_BRANCHES,
  VILLAGE_CENTER_X,
  WATER_LEVEL,
  hasMountainGuardrail,
  projectOntoTunnel,
} from './islandTerrain';
import {
  DEFAULT_KEYBINDS,
  KeybindMap,
  matchesKeybind,
} from './keybinds';
import { createSkySystem, SkySystem } from './lighting';
import {
  DAY_CYCLE_SECONDS,
  moodToHour,
  sampleDayMood,
} from './dayNight';
import { createCityTextureAtlas, CityTextureAtlas } from './textures';
import { createTrafficSystem, TrafficSystem } from './traffic';
import { loadGraphicsSettings } from './graphicsSettings';
import {
  CameraMode,
  CarUpgrades,
  DayCycleMode,
  GraphicsSettings,
  HudSnapshot,
  LIGHTING_MOODS,
  LightingMood,
  LightingMoodId,
  MaxFpsOption,
  MiniMapData,
  PerfStats,
  PlayerMode,
  TrafficDensity,
} from './types';
import {
  clampUpgradeLevel,
  DEFAULT_UPGRADES,
  loadCarUpgrades,
  saveCarUpgrades,
} from './upgrades';

export interface EngineCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onMiniMapReady: (data: MiniMapData) => void;
  onHeadlightsChange: (on: boolean) => void;
  onPerfUpdate?: (stats: PerfStats) => void;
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
const _negFwd = new THREE.Vector3();
const _headlampWorldPos = new THREE.Vector3();
const _beamWorldFwd = new THREE.Vector3();
const _beamWorldUp = new THREE.Vector3();
const _titleFocus = new THREE.Vector3(ROUNDABOUT_CENTER.x, 22, ROUNDABOUT_CENTER.z);

const GEAR_BANDS_KMH: ReadonlyArray<{
  min: number;
  max: number;
  upAt: number;
  downAt: number;
}> = [
  { min: 0, max: 35, upAt: 31, downAt: -1 }, // 1. Gang
  { min: 15, max: 64, upAt: 58, downAt: 19 }, // 2. Gang
  { min: 38, max: 94, upAt: 86, downAt: 42 }, // 3. Gang
  { min: 64, max: 124, upAt: 115, downAt: 68 }, // 4. Gang
  { min: 90, max: 152, upAt: 143, downAt: 94 }, // 5. Gang
  { min: 116, max: 192, upAt: 999, downAt: 116 }, // 6. Gang
];

interface PuffParticle {
  sprite: THREE.Sprite;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  startScale: number;
  endScale: number;
  maxOpacity: number;
}

function createSoftPuffTexture(): THREE.CanvasTexture {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,255,255,0.9)');
    g.addColorStop(0.45, 'rgba(240,240,245,0.45)');
    g.addColorStop(1, 'rgba(240,240,245,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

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
  private colliderGrid: SpatialColliderGrid;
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

  // Current vehicle state & continuous day-night cycle
  private mood: LightingMood;
  private liveMood: LightingMood;
  private dayTimeHours = 19.2;
  private dayCycleMode: DayCycleMode = 'auto1x';
  private lastDayApplyTime = 0;
  private lastMoodAudioId: LightingMoodId = 'abendrot';
  private manualHeadlightOverride: boolean | null = null;
  private cameraMode: CameraMode = 'chase';
  private headlightsOn = true;
  private upgrades: CarUpgrades = loadCarUpgrades();
  private fuel = 100;
  private currentSurfaceKind: 'road' | 'gravel' | 'forest' | 'offroad' | 'tunnel' = 'road';
  private inTunnelNow = false;
  private tunnelRoofY = 16.8;
  private nearService: { id: string; kind: 'garage' | 'gas'; label: string } | null = null;
  private carX = 0;
  private carY = 4.3;
  private carZ = 0;
  private carHeading = -Math.PI / 2;
  private carVx = 0;
  private carVy = 0;
  private carVz = 0;
  private airborne = false;
  private suspensionOffset = 0;
  private suspensionVel = 0;
  private offroadBlend = 0;
  private isOffroadNow = false;
  private steerAngle = 0;
  private bodyPitch = 0;
  private bodyRoll = 0;
  private wheelSpin = 0;
  private camFov = 58;
  private cinemaOrbit = 0;
  private cinemaFollowHeading = 0;
  private cinemaTunnelBlend = 0;
  private smoothRpm = 0.1;
  private currentRpm = 850;
  private currentGear = 'N';
  private gearNum = 0; // -1=R, 0=N, 1..6=Gears
  private shiftTimer = 0;
  private shiftTotal = 0.2;
  private shiftDir: -1 | 0 | 1 = 0;
  private shiftCooldown = 0;
  private driftBlend = 0;
  private driftSlipNorm = 0;
  private waterResetSeq = 0;
  private waterResetCooldown = 0;

  // Playable on-foot character, bench sitting & flyable light aircraft state
  private playerChar: CharacterRig;
  private charDisposables: Array<{ dispose: () => void }> = [];
  private plane: PlayerPlane;
  private playerMode: PlayerMode = 'car';
  private charX = 0;
  private charY = 4.6;
  private charZ = 0;
  private charHeading = -Math.PI / 2;
  private walkPhase = 0;
  private activeBench: BenchSpot | null = null;
  private nearestBench: BenchSpot | null = null;
  private sitCamAngle = 0;
  private sitShotIdx = 0;
  private sitShotTimer = 0;
  private sitShotCutPending = false;
  private touchJoyX = 0;
  private touchJoyY = 0;

  private planeX = AIRPORT_PLANE_SPAWN.x;
  private planeY = AIRPORT_PLANE_SPAWN.y;
  private planeZ = AIRPORT_PLANE_SPAWN.z;
  private planeHeading = AIRPORT_PLANE_SPAWN.heading;
  private planePitch = 0;
  private planeRoll = 0;
  private planeSpeed = 0;
  private planeThrottle = 0;
  private planeAirborne = false;
  private planeStalling = false;
  private planeJoyX = 0;
  private planeJoyY = 0;
  private planeTouchThrottle: number | null = null;
  private planeWheelBrake = false;
  private propAngle = 0;
  private propRpm = 0;

  // Car-relative camera drag offset (turns WITH the car heading!)
  private camYawOffset = 0;
  private camPitchOffset = 0;
  private camYawTarget = 0;
  private camPitchTarget = 0;
  private camResetting = false;
  private dragPointerId: number | null = null;
  private dragIsRight = false;
  private dragLastX = 0;
  private dragLastY = 0;
  private lastCanvasTapTime = 0;

  // Configurable keybinds
  private keybinds: KeybindMap = { ...DEFAULT_KEYBINDS };
  private controlsSuspended = false;

  // Lightweight tire smoke / offroad dust puffs
  private puffTex: THREE.CanvasTexture;
  private puffs: PuffParticle[] = [];
  private puffCursor = 0;
  private puffEmitTimer = 0;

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
  private lastTrafficDotsPush = 0;
  private cachedTrafficDots: Array<{ x: number; z: number }> = [];
  private disposed = false;

  // Performance caches for ground lights, car support sampling, audio probes & sun updates
  private glCacheX = Number.NaN;
  private glCacheY = 0;
  private glCacheZ = 0;
  private glCacheHeading = 0;
  private glCachePitch = 0;
  private glCacheRoll = 0;
  private glCacheHeadlights = false;
  private supportPrevScratch: DriveSurface = {
    y: 0, nx: 0, ny: 1, nz: 0, onRoad: false, roadKind: null, isBridge: false, distFromCenter: Infinity, roadHalfW: 0, roadSample: null,
  };
  private supportCurrScratch: DriveSurface = {
    y: 0, nx: 0, ny: 1, nz: 0, onRoad: false, roadKind: null, isBridge: false, distFromCenter: Infinity, roadHalfW: 0, roadSample: null,
  };
  private supportFinalScratch: DriveSurface = {
    y: 0, nx: 0, ny: 1, nz: 0, onRoad: false, roadKind: null, isBridge: false, distFromCenter: Infinity, roadHalfW: 0, roadSample: null,
  };
  private lastWaterProbeX = Number.NaN;
  private lastWaterProbeZ = 0;
  private cachedWaterHits = 0;
  private lastSunX = Number.NaN;
  private lastSunY = 0;
  private lastSunZ = 0;
  private lastSunDirX = 0;
  private lastSunDirY = 0;
  private lastSunDirZ = 0;
  private lastHudIdleKey = '';

  // Toggleable live performance profiler (zero overhead when closed)
  private perfEnabled = false;
  private bloomEnabled = true;
  private shadowsEnabled = true;
  private fogEnabled = true;
  private lowDpr = false;
  private resolutionScale = 1.0;
  private maxFps: MaxFpsOption = 0;
  private lastRenderTickMs = 0;
  private paused = false;
  private titleScreenMode = true;
  private titleShots: BenchCameraShot[] = [];
  private titleShotIdx = 0;
  private titleShotTimer = 0;
  private titleShotCutPending = true;
  private perfFrames = 0;
  private perfAccumMs = 0;
  private perfPeakMs = 0;
  private perfPhysicsMs = 0;
  private perfTrafficMs = 0;
  private perfWorldMs = 0;
  private perfMoodMs = 0;
  private perfRenderMs = 0;
  private perfLastPush = 0;
  private perfPrevTickStart = 0;

  private onKeyDownBound: (e: KeyboardEvent) => void;
  private onKeyUpBound: (e: KeyboardEvent) => void;
  private onResizeBound: () => void;
  private onContextLostBound: (e: Event) => void;
  private onContextRestoredBound: () => void;
  private onWindowBlurBound: () => void;
  private onFirstGestureBound: () => void;
  private onCanvasPointerDownBound: (e: PointerEvent) => void;
  private onWindowPointerDownBound: (e: PointerEvent) => void;
  private onWindowPointerMoveBound: (e: PointerEvent) => void;
  private onWindowPointerUpBound: (e: PointerEvent) => void;

  constructor(
    container: HTMLElement,
    initialMoodId: LightingMoodId,
    initialColorHex: number,
    callbacks: EngineCallbacks
  ) {
    this.container = container;
    this.callbacks = callbacks;
    const baseMood =
      LIGHTING_MOODS.find((m) => m.id === initialMoodId) ?? LIGHTING_MOODS[0];
    this.dayTimeHours = moodToHour(baseMood.id);
    this.lastMoodAudioId = baseMood.id;
    this.liveMood = {
      ...baseMood,
      sunDirection: [...baseMood.sunDirection] as [number, number, number],
    };
    this.mood = sampleDayMood(this.dayTimeHours, this.liveMood);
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
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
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
    this.camera = new THREE.PerspectiveCamera(58, width / Math.max(1, height), 0.3, 3800);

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
    this.titleShots = this.collectTitleShots(this.world.benches);
    this.colliderGrid = new SpatialColliderGrid(this.world.colliders, 48);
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
      },
      loadGraphicsSettings().trafficDensity
    );
    this.scene.add(this.traffic.group);

    // Player sports car (unchanged sculpted model!)
    this.car = createPlayerCar(this.atlas, initialColorHex);
    this.car.setHeadlights(this.headlightsOn);
    this.scene.add(this.car.root);

    // Playable on-foot articulated character (hidden while driving)
    this.playerChar = buildCharacterMesh(
      PLAYER_CHAR_PALETTE,
      (g) => {
        this.charDisposables.push(g);
        return g;
      },
      (m) => {
        this.charDisposables.push(m);
        return m;
      }
    );
    this.playerChar.root.visible = false;
    this.scene.add(this.playerChar.root);

    // Flyable single-propeller light aircraft stationed at NE Forest Airport Runway
    this.plane = createPlayerPlane(this.atlas, this.headlightsOn);
    this.resetPlaneToRunway();
    this.scene.add(this.plane.root);

    this.resetCarToSpawn();

    // Lightweight drift smoke / offroad dust sprite pool
    this.puffTex = createSoftPuffTexture();
    const puffCount = this.isSoftwareGl ? 18 : 34;
    for (let i = 0; i < puffCount; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.puffTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        color: 0xe6e8ee,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.scene.add(sprite);
      this.puffs.push({
        sprite,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 1,
        life: 0.6,
        startScale: 0.6,
        endScale: 2.2,
        maxOpacity: 0.35,
      });
    }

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
    this.onCanvasPointerDownBound = this.handleCanvasPointerDown.bind(this);
    this.onWindowPointerDownBound = this.handleWindowPointerDown.bind(this);
    this.onWindowPointerMoveBound = this.handleWindowPointerMove.bind(this);
    this.onWindowPointerUpBound = this.handleWindowPointerUp.bind(this);

    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('resize', this.onResizeBound);
    window.addEventListener('blur', this.onWindowBlurBound);
    window.addEventListener('pointerdown', this.onFirstGestureBound, { passive: true });
    window.addEventListener('pointerdown', this.onWindowPointerDownBound);
    window.addEventListener('pointermove', this.onWindowPointerMoveBound);
    window.addEventListener('pointerup', this.onWindowPointerUpBound);
    window.addEventListener('pointercancel', this.onWindowPointerUpBound);
    window.addEventListener('touchstart', this.onFirstGestureBound, { passive: true });
    this.renderer.domElement.addEventListener('pointerdown', this.onCanvasPointerDownBound);
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLostBound);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestoredBound);

    this.callbacks.onMiniMapReady(this.world.miniMap);
    this.callbacks.onHeadlightsChange(this.headlightsOn);

    this.snapCameraImmediate();
    this.lastTime = performance.now();
    this.tick();
  }

  private resetCarToPoint(x: number, y: number, z: number, heading: number) {
    this.carX = x;
    this.carY = y;
    this.carZ = z;
    this.carHeading = heading;
    this.carVx = 0;
    this.carVy = 0;
    this.carVz = 0;
    this.airborne = false;
    this.suspensionOffset = 0;
    this.suspensionVel = 0;
    this.steerAngle = 0;
    this.bodyPitch = 0;
    this.bodyRoll = 0;
    this.smoothRpm = 0.1;
    this.currentRpm = 850;
    this.currentGear = 'N';
    this.gearNum = 0;
    this.shiftTimer = 0;
    this.shiftDir = 0;
    this.shiftCooldown = 0;
    this.driftBlend = 0;
    this.driftSlipNorm = 0;
    _surfNormal.set(0, 1, 0);
    this.car.root.position.set(this.carX, this.carY, this.carZ);
    this.car.root.rotation.set(0, this.carHeading, 0);
    this.car.bodyPivot.rotation.set(0, 0, 0);
    this.updateCarGroundLights(true);
  }

  private updateCarGroundLights(force = false) {
    const rootY = this.car.root.position.y;
    if (
      !force &&
      !Number.isNaN(this.glCacheX) &&
      Math.abs(this.carX - this.glCacheX) < 0.004 &&
      Math.abs(rootY - this.glCacheY) < 0.004 &&
      Math.abs(this.carZ - this.glCacheZ) < 0.004 &&
      Math.abs(this.carHeading - this.glCacheHeading) < 0.0015 &&
      Math.abs(this.bodyPitch - this.glCachePitch) < 0.002 &&
      Math.abs(this.bodyRoll - this.glCacheRoll) < 0.002 &&
      this.glCacheHeadlights === this.headlightsOn
    ) {
      return;
    }
    this.glCacheX = this.carX;
    this.glCacheY = rootY;
    this.glCacheZ = this.carZ;
    this.glCacheHeading = this.carHeading;
    this.glCachePitch = this.bodyPitch;
    this.glCacheRoll = this.bodyRoll;
    this.glCacheHeadlights = this.headlightsOn;

    this.car.root.updateMatrixWorld(true);
    const m = this.car.bodyPivot.matrixWorld;
    _beamWorldFwd.setFromMatrixColumn(m, 2).negate().normalize();
    _beamWorldUp.setFromMatrixColumn(m, 1).normalize();
    _headlampWorldPos.set(0, 0.58, -2.28).applyMatrix4(m);

    if (this.headlightsOn) {
      updateHeadlightProjectionGrid(
        this.car.headlightGrid,
        this.world.island,
        this.world.getExtraWalkY,
        this.car.root.position,
        this.car.root.quaternion,
        this.carHeading,
        _headlampWorldPos,
        _beamWorldFwd,
        _beamWorldUp,
        11.0,
        1.9,
        31.9,
        0.072
      );
    }

    updateConformingLocalPatch(
      this.car.brakeGlowGrid,
      this.world.island,
      this.world.getExtraWalkY,
      this.car.root.position,
      this.car.root.quaternion,
      this.carHeading,
      4.2,
      -4.9,
      -1.3,
      0.072
    );

    updateConformingLocalPatch(
      this.car.contactShadowGrid,
      this.world.island,
      this.world.getExtraWalkY,
      this.car.root.position,
      this.car.root.quaternion,
      this.carHeading,
      3.4,
      -3.1,
      3.1,
      0.036
    );
  }

  private resetCarToSpawn() {
    this.resetCarToPoint(
      this.world.spawnPoint.x,
      this.world.spawnPoint.y,
      this.world.spawnPoint.z,
      this.world.spawnPoint.heading
    );
  }

  private resetPlaneToRunway() {
    this.planeX = AIRPORT_PLANE_SPAWN.x;
    this.planeY = this.world.island.getDriveSurface(AIRPORT_PLANE_SPAWN.x, AIRPORT_PLANE_SPAWN.z, AIRPORT_PLANE_SPAWN.y).y;
    this.planeZ = AIRPORT_PLANE_SPAWN.z;
    this.planeHeading = AIRPORT_PLANE_SPAWN.heading;
    this.planePitch = 0;
    this.planeRoll = 0;
    this.planeSpeed = 0;
    this.planeThrottle = 0;
    this.planeAirborne = false;
    this.planeStalling = false;
    this.planeJoyX = 0;
    this.planeJoyY = 0;
    this.planeTouchThrottle = null;
    this.planeWheelBrake = false;
    this.propRpm = 0;
    this.plane.root.position.set(this.planeX, this.planeY, this.planeZ);
    this.plane.root.rotation.set(0, this.planeHeading, 0);
    this.plane.bodyPivot.rotation.set(0, 0, 0);
    this.plane.updateVisuals(this.propAngle, 0, this.elapsed, 0);
    if (this.headlightsOn) {
      updateConformingLocalPatch(
        this.plane.landingPoolGrid,
        this.world.island,
        this.world.getExtraWalkY,
        this.plane.root.position,
        this.plane.root.quaternion,
        this.planeHeading,
        11,
        2.5,
        22.5,
        0.068
      );
    }
  }

  private collectTitleShots(benches: BenchSpot[]): BenchCameraShot[] {
    const seen = new Set<BenchCameraShot>();
    const shots: BenchCameraShot[] = [];
    const addFromFilter = (pred: (b: BenchSpot) => boolean) => {
      for (const b of benches) {
        if (!pred(b) || !b.camShots) continue;
        for (const s of b.camShots) {
          if (!seen.has(s)) {
            seen.add(s);
            shots.push(s);
          }
        }
      }
    };
    addFromFilter((b) => b.id.startsWith('plaza_'));
    addFromFilter((b) => b.id.startsWith('bw_') || b.id.startsWith('pier_'));
    addFromFilter((b) => b.id.startsWith('lighthouse_'));
    addFromFilter(() => true);
    return shots;
  }

  private snapCameraImmediate() {
    if (this.titleScreenMode && this.titleShots.length > 0) {
      this.titleShotCutPending = true;
      this.updateCamera(0);
      return;
    }
    const refX = this.playerMode === 'plane' ? this.planeX : this.carX;
    const refY = this.playerMode === 'plane' ? this.planeY : this.carY;
    const refZ = this.playerMode === 'plane' ? this.planeZ : this.carZ;
    const refH = this.playerMode === 'plane' ? this.planeHeading : this.carHeading;
    const viewHeading = refH + this.camYawOffset;
    const dist = this.playerMode === 'plane' ? 14.5 : 9.8;
    const backX = Math.sin(viewHeading) * dist;
    const backZ = Math.cos(viewHeading) * dist;
    this.camera.position.set(
      refX + backX,
      refY + (this.playerMode === 'plane' ? 4.8 : 4.1) + Math.sin(this.camPitchOffset) * 3.0,
      refZ + backZ
    );
    this.camera.lookAt(
      refX - Math.sin(viewHeading) * 12,
      refY + 1.6,
      refZ - Math.cos(viewHeading) * 12
    );
  }

  private updateSunPosition(force = false) {
    const px = this.titleScreenMode
      ? _titleFocus.x
      : this.playerMode === 'car'
        ? this.carX
        : this.playerMode === 'plane'
          ? this.planeX
          : this.charX;
    const py = this.titleScreenMode
      ? _titleFocus.y
      : this.playerMode === 'car'
        ? this.carY
        : this.playerMode === 'plane'
          ? this.planeY
          : this.charY;
    const pz = this.titleScreenMode
      ? _titleFocus.z
      : this.playerMode === 'car'
        ? this.carZ
        : this.playerMode === 'plane'
          ? this.planeZ
          : this.charZ;
    const [sdx, sdy, sdz] = this.mood.sunDirection;
    if (
      !force &&
      !Number.isNaN(this.lastSunX) &&
      Math.abs(px - this.lastSunX) < 0.25 &&
      Math.abs(py - this.lastSunY) < 0.25 &&
      Math.abs(pz - this.lastSunZ) < 0.25 &&
      Math.abs(sdx - this.lastSunDirX) < 0.0005 &&
      Math.abs(sdy - this.lastSunDirY) < 0.0005 &&
      Math.abs(sdz - this.lastSunDirZ) < 0.0005
    ) {
      return;
    }
    this.lastSunX = px;
    this.lastSunY = py;
    this.lastSunZ = pz;
    this.lastSunDirX = sdx;
    this.lastSunDirY = sdy;
    this.lastSunDirZ = sdz;

    _sunPos.set(sdx, sdy, sdz).normalize().multiplyScalar(185);
    this.sunLight.position.set(
      px + _sunPos.x,
      py + Math.max(18, _sunPos.y),
      pz + _sunPos.z
    );
    this.sunLight.target.position.set(px, py, pz);
    this.sunLight.target.updateMatrixWorld();
  }

  private applyContinuousMood(next: LightingMood) {
    this.mood = next;
    this.sky.applyMood(next);

    this.fog.color.setHex(next.fogColor);
    this.fog.density = next.fogDensity;
    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.setHex(next.skyHorizon);
    } else {
      this.scene.background = new THREE.Color(next.skyHorizon);
    }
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
    if (this.manualHeadlightOverride === null && this.headlightsOn !== next.autoHeadlights) {
      this.headlightsOn = next.autoHeadlights;
      this.car.setHeadlights(this.headlightsOn);
      this.plane.setLights(this.headlightsOn);
      this.traffic.setLightsIntensity(this.headlightsOn);
      if (this.headlightsOn) this.updateCarGroundLights(true);
      this.callbacks.onHeadlightsChange(this.headlightsOn);
    }
    if (this.lastMoodAudioId !== next.id) {
      this.lastMoodAudioId = next.id;
      this.audio.setMood(next.id);
    }
    this.updateSunPosition(true);
  }

  public setLightingMood(moodId: LightingMoodId) {
    const next = LIGHTING_MOODS.find((m) => m.id === moodId);
    if (!next) return;
    this.dayTimeHours = moodToHour(moodId);
    this.manualHeadlightOverride = null;
    const sampled = sampleDayMood(this.dayTimeHours, this.liveMood);
    this.applyContinuousMood(sampled);
    this.headlightsOn = sampled.autoHeadlights;
    this.car.setHeadlights(this.headlightsOn);
    this.plane.setLights(this.headlightsOn);
    this.traffic.setLightsIntensity(this.headlightsOn);
    if (this.headlightsOn) this.updateCarGroundLights(true);
    this.callbacks.onHeadlightsChange(this.headlightsOn);
  }

  public setDayCycleMode(mode: DayCycleMode) {
    this.dayCycleMode = mode;
  }

  public setDayTimeHour(hour: number) {
    this.dayTimeHours = ((hour % 24) + 24) % 24;
    this.manualHeadlightOverride = null;
    const sampled = sampleDayMood(this.dayTimeHours, this.liveMood);
    this.applyContinuousMood(sampled);
  }

  public setUpgrade(key: keyof CarUpgrades, level: number) {
    this.upgrades = {
      ...this.upgrades,
      [key]: clampUpgradeLevel(level),
    };
    saveCarUpgrades(this.upgrades);
  }

  public resetUpgrades() {
    this.upgrades = { ...DEFAULT_UPGRADES };
    saveCarUpgrades(this.upgrades);
  }

  public refuelCar() {
    this.fuel = 100;
  }

  public setCameraMode(mode: CameraMode) {
    this.cameraMode = mode;
    if (mode === 'cinema') {
      this.cinemaFollowHeading = this.carHeading;
      this.cinemaTunnelBlend = this.inTunnelNow ? 1 : 0;
    }
  }

  public setCarColor(hex: number) {
    this.car.setPaintColor(hex);
  }

  public toggleHeadlights(): boolean {
    this.headlightsOn = !this.headlightsOn;
    this.manualHeadlightOverride = this.headlightsOn;
    this.car.setHeadlights(this.headlightsOn);
    this.plane.setLights(this.headlightsOn);
    this.traffic.setLightsIntensity(this.headlightsOn);
    if (this.headlightsOn) this.updateCarGroundLights(true);
    this.callbacks.onHeadlightsChange(this.headlightsOn);
    return this.headlightsOn;
  }

  public setAudioMuted(muted: boolean) {
    this.audio.setMuted(muted);
  }

  public setMusicEnabled(enabled: boolean) {
    this.audio.setMusicEnabled(enabled);
  }

  public setPerfEnabled(enabled: boolean) {
    this.perfEnabled = enabled;
    this.renderer.info.autoReset = !enabled;
    this.perfFrames = 0;
    this.perfAccumMs = 0;
    this.perfPeakMs = 0;
    this.perfPhysicsMs = 0;
    this.perfTrafficMs = 0;
    this.perfWorldMs = 0;
    this.perfMoodMs = 0;
    this.perfRenderMs = 0;
    this.perfLastPush = performance.now();
    this.perfPrevTickStart = performance.now();
  }

  public setBloomEnabled(enabled: boolean) {
    this.bloomEnabled = enabled;
    if (this.bloomPass) {
      this.bloomPass.enabled = enabled;
    }
  }

  public setShadowsEnabled(enabled: boolean) {
    this.shadowsEnabled = enabled;
    if (this.isSoftwareGl) return;
    this.renderer.shadowMap.enabled = enabled;
    this.sunLight.castShadow = enabled;
    this.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mat = (obj as THREE.Mesh).material;
        if (Array.isArray(mat)) {
          for (const m of mat) m.needsUpdate = true;
        } else if (mat) {
          mat.needsUpdate = true;
        }
      }
    });
  }

  public setLowDpr(enabled: boolean) {
    this.lowDpr = enabled;
    const baseDpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetDpr = this.isSoftwareGl
      ? 1
      : enabled
        ? 1
        : Math.max(0.5, Math.min(2, baseDpr * this.resolutionScale));
    this.renderer.setPixelRatio(targetDpr);
    this.handleResize();
  }

  public setResolutionScale(scale: number) {
    this.resolutionScale = Math.max(0.5, Math.min(1.0, scale));
    this.lowDpr = false;
    const baseDpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetDpr = this.isSoftwareGl
      ? 1
      : Math.max(0.5, Math.min(2, baseDpr * this.resolutionScale));
    this.renderer.setPixelRatio(targetDpr);
    this.handleResize();
  }

  public setMaxFps(cap: MaxFpsOption) {
    this.maxFps = cap;
    this.lastRenderTickMs = 0;
  }

  public setFogEnabled(enabled: boolean) {
    this.fogEnabled = enabled;
    this.scene.fog = enabled ? this.fog : null;
  }

  public setTrafficDensity(density: TrafficDensity) {
    this.traffic.setDensity(density);
    this.cachedTrafficDots = this.traffic.getMapDots();
  }

  public applyGraphicsSettings(settings: GraphicsSettings) {
    this.setResolutionScale(settings.resolutionScale);
    this.setMaxFps(settings.maxFps);
    this.setTrafficDensity(settings.trafficDensity);
    this.setBloomEnabled(settings.bloomEnabled);
    this.setShadowsEnabled(settings.shadowsEnabled);
    this.setFogEnabled(settings.fogEnabled);
  }

  public setPaused(paused: boolean) {
    this.paused = paused;
    if (paused) {
      this.clearKeyboardInputs();
      this.dragPointerId = null;
    } else {
      this.lastTime = performance.now();
    }
  }

  public setTitleScreenMode(active: boolean) {
    this.titleScreenMode = active;
    if (active) {
      this.clearKeyboardInputs();
      this.dragPointerId = null;
      this.titleShotIdx = 0;
      this.titleShotTimer = 0;
      this.titleShotCutPending = true;
      this.updateCamera(0);
      this.updateSunPosition();
    } else {
      this.lastTime = performance.now();
      this.snapCameraImmediate();
    }
  }

  public playPlayerHorn() {
    this.audio.unlock();
    this.audio.playHorn('short', 0.85, 1.0, 0);
  }

  public setKeybinds(binds: KeybindMap) {
    this.keybinds = { ...binds };
    this.clearKeyboardInputs();
  }

  public setControlsSuspended(suspended: boolean) {
    this.controlsSuspended = suspended;
    if (suspended) {
      this.clearKeyboardInputs();
      this.dragPointerId = null;
    }
  }

  public resetCameraOffset() {
    this.camYawTarget = 0;
    this.camPitchTarget = 0;
    this.camResetting = true;
  }

  private clearKeyboardInputs() {
    this.keys.forward = false;
    this.keys.backward = false;
    this.keys.left = false;
    this.keys.right = false;
    this.keys.brake = false;
    this.keys.boost = false;
  }

  public resetPosition() {
    if (this.playerMode === 'plane') {
      this.resetPlaneToRunway();
    } else {
      this.playerMode = 'car';
      this.activeBench = null;
      this.nearestBench = null;
      this.playerChar.root.visible = false;
      this.touchJoyX = 0;
      this.touchJoyY = 0;
      this.resetCarToSpawn();
    }
    this.camYawOffset = 0;
    this.camPitchOffset = 0;
    this.camYawTarget = 0;
    this.camPitchTarget = 0;
    this.snapCameraImmediate();
  }

  public setTouchControl(key: keyof ControlState, active: boolean) {
    this.touchControls[key] = active;
    if (active) this.audio.unlock();
  }

  public setTouchJoystick(x: number, y: number) {
    this.touchJoyX = THREE.MathUtils.clamp(x, -1, 1);
    this.touchJoyY = THREE.MathUtils.clamp(y, -1, 1);
    if (Math.abs(x) > 0.08 || Math.abs(y) > 0.08) this.audio.unlock();
  }

  public setPlaneJoystick(x: number, y: number) {
    this.planeJoyX = THREE.MathUtils.clamp(x, -1, 1);
    this.planeJoyY = THREE.MathUtils.clamp(y, -1, 1);
    if (Math.abs(x) > 0.08 || Math.abs(y) > 0.08) this.audio.unlock();
  }

  public setPlaneThrottle(pct: number | null) {
    if (pct === null) {
      this.planeTouchThrottle = null;
      return;
    }
    const clamped = THREE.MathUtils.clamp(pct, 0, 1);
    this.planeTouchThrottle = clamped;
    this.planeThrottle = clamped;
    this.audio.unlock();
  }

  public setPlaneBrake(active: boolean) {
    this.planeWheelBrake = active;
    if (active) this.audio.unlock();
  }

  private sampleWalkY(x: number, z: number, refY: number): number {
    const base = this.world.island.getDriveSurface(x, z, refY).y;
    const extra = this.world.getExtraWalkY(x, z);
    if (extra !== null) {
      return Math.max(base, extra);
    }
    return base;
  }

  public exitCar(): boolean {
    if (this.playerMode !== 'car') return false;
    const speedKmh = (Math.hypot(this.carVx, this.carVz) / WORLD_SPEED_FACTOR) * 3.6;
    if (speedKmh > 32) return false;
    // Pick a clean door spot on the left side (fall back to right / behind if blocked)
    const rx = Math.cos(this.carHeading);
    const rz = -Math.sin(this.carHeading);
    const fx = -Math.sin(this.carHeading);
    const fz = -Math.cos(this.carHeading);
    const candidates = [
      { x: this.carX - rx * 2.35, z: this.carZ - rz * 2.35 },
      { x: this.carX + rx * 2.35, z: this.carZ + rz * 2.35 },
      { x: this.carX - fx * 3.0, z: this.carZ - fz * 3.0 },
    ];
    let pick = candidates[0];
    for (const cand of candidates) {
      const sy = this.sampleWalkY(cand.x, cand.z, this.carY);
      if (sy > WATER_LEVEL + 0.15) {
        pick = cand;
        break;
      }
    }
    this.carVx = 0;
    this.carVz = 0;
    this.car.setBraking(true);
    this.car.setBoosting(false);
    this.charX = pick.x;
    this.charZ = pick.z;
    this.charY = this.sampleWalkY(this.charX, this.charZ, this.carY);
    this.charHeading = this.carHeading;
    this.walkPhase = 0;
    this.playerMode = 'foot';
    this.activeBench = null;
    this.playerChar.root.position.set(this.charX, this.charY, this.charZ);
    this.playerChar.root.rotation.y = this.charHeading;
    this.playerChar.root.visible = true;
    animateCharacter(this.playerChar, 'idle', 0);
    this.camYawTarget = 0;
    this.camPitchTarget = 0.08;
    this.audio.unlock();
    return true;
  }

  public enterCar(): boolean {
    if (this.playerMode !== 'foot') return false;
    const dist = Math.hypot(this.charX - this.carX, this.charZ - this.carZ);
    if (dist > 5.4) return false;
    this.playerMode = 'car';
    this.activeBench = null;
    this.nearestBench = null;
    this.playerChar.root.visible = false;
    this.touchJoyX = 0;
    this.touchJoyY = 0;
    this.camYawTarget = 0;
    this.camPitchTarget = 0;
    this.camResetting = true;
    this.audio.unlock();
    return true;
  }

  public sitOnBench(): boolean {
    if (this.playerMode !== 'foot') return false;
    const bench = this.nearestBench;
    if (!bench) return false;
    this.activeBench = bench;
    this.playerMode = 'sitting';
    this.charX = bench.x;
    this.charY = bench.seatY - 0.16;
    this.charZ = bench.z;
    this.charHeading = bench.headingRad;
    this.playerChar.root.position.set(this.charX, this.charY, this.charZ);
    this.playerChar.root.rotation.y = this.charHeading;
    this.playerChar.root.visible = true;
    animateCharacter(this.playerChar, 'sit', 0);
    this.sitCamAngle = bench.camOrbitFromBack ? -0.35 : -0.58;
    this.sitShotIdx = 0;
    this.sitShotTimer = 0;
    this.sitShotCutPending = true;
    this.camYawTarget = 0;
    this.camPitchTarget = 0;
    this.camYawOffset = 0;
    this.camPitchOffset = 0;
    this.touchJoyX = 0;
    this.touchJoyY = 0;
    this.audio.unlock();
    return true;
  }

  public standUp(): boolean {
    if (this.playerMode !== 'sitting') return false;
    const bench = this.activeBench;
    if (bench) {
      const fx = -Math.sin(bench.headingRad);
      const fz = -Math.cos(bench.headingRad);
      this.charX = bench.x + fx * 1.3;
      this.charZ = bench.z + fz * 1.3;
      this.charY = this.sampleWalkY(this.charX, this.charZ, bench.groundY);
      this.charHeading = bench.headingRad;
    }
    this.activeBench = null;
    this.playerMode = 'foot';
    this.playerChar.root.position.set(this.charX, this.charY, this.charZ);
    this.playerChar.root.rotation.y = this.charHeading;
    animateCharacter(this.playerChar, 'idle', 0);
    this.camYawTarget = 0;
    this.camPitchTarget = 0.08;
    return true;
  }

  public enterPlane(): boolean {
    if (this.playerMode !== 'foot') return false;
    const dist = Math.hypot(this.charX - this.planeX, this.charZ - this.planeZ);
    if (dist > 6.8) return false;
    this.playerMode = 'plane';
    this.activeBench = null;
    this.nearestBench = null;
    this.playerChar.root.visible = false;
    this.touchJoyX = 0;
    this.touchJoyY = 0;
    this.camYawTarget = 0;
    this.camPitchTarget = 0;
    this.camResetting = true;
    this.propRpm = Math.max(this.propRpm, 0.16);
    this.audio.unlock();
    return true;
  }

  public exitPlane(): boolean {
    if (this.playerMode !== 'plane') return false;
    if (this.planeAirborne || this.planeSpeed > 5.0) return false;
    const rx = Math.cos(this.planeHeading);
    const rz = -Math.sin(this.planeHeading);
    const candX = this.planeX - rx * 2.8;
    const candZ = this.planeZ - rz * 2.8;
    const sy = this.sampleWalkY(candX, candZ, this.planeY);
    this.charX = sy > WATER_LEVEL + 0.15 ? candX : this.planeX + rx * 2.8;
    this.charZ = sy > WATER_LEVEL + 0.15 ? candZ : this.planeZ + rz * 2.8;
    this.charY = this.sampleWalkY(this.charX, this.charZ, this.planeY);
    this.charHeading = this.planeHeading;
    this.planeThrottle = 0;
    this.planeSpeed = 0;
    this.planeStalling = false;
    this.planeJoyX = 0;
    this.planeJoyY = 0;
    this.planeTouchThrottle = null;
    this.planeWheelBrake = false;
    this.walkPhase = 0;
    this.playerMode = 'foot';
    this.playerChar.root.position.set(this.charX, this.charY, this.charZ);
    this.playerChar.root.rotation.y = this.charHeading;
    this.playerChar.root.visible = true;
    animateCharacter(this.playerChar, 'idle', 0);
    this.camYawTarget = 0;
    this.camPitchTarget = 0.08;
    this.audio.unlock();
    return true;
  }

  public toggleInteract() {
    if (this.playerMode === 'car') {
      this.exitCar();
    } else if (this.playerMode === 'plane') {
      this.exitPlane();
    } else if (this.playerMode === 'sitting') {
      this.standUp();
    } else {
      const distPlane = Math.hypot(this.charX - this.planeX, this.charZ - this.planeZ);
      const distCar = Math.hypot(this.charX - this.carX, this.charZ - this.carZ);
      if (this.nearestBench) {
        this.sitOnBench();
      } else if (distPlane <= 6.8 && (distPlane <= distCar || distCar > 5.4)) {
        this.enterPlane();
      } else {
        this.enterCar();
      }
    }
  }

  private handleCanvasPointerDown(e: PointerEvent) {
    if (this.controlsSuspended) return;
    // Empty screen drag with left mouse or single touch
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (this.dragPointerId !== null) return;

    // Double-tap / double-click on empty canvas centers the camera
    const now = performance.now();
    if (e.button === 0 && now - this.lastCanvasTapTime < 280) {
      this.resetCameraOffset();
      this.lastCanvasTapTime = 0;
    } else if (e.button === 0) {
      this.lastCanvasTapTime = now;
    }

    this.dragPointerId = e.pointerId;
    this.dragIsRight = false;
    this.dragLastX = e.clientX;
    this.dragLastY = e.clientY;
    this.camResetting = false;
    this.audio.unlock();
  }

  private handleWindowPointerDown(e: PointerEvent) {
    if (this.controlsSuspended) return;
    // Right-click drag works anywhere outside modals/inputs
    if (e.button === 2) {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-modal-surface="true"]')) return;
      this.dragPointerId = e.pointerId;
      this.dragIsRight = true;
      this.dragLastX = e.clientX;
      this.dragLastY = e.clientY;
      this.camResetting = false;
      this.audio.unlock();
    }
  }

  private handleWindowPointerMove(e: PointerEvent) {
    if (this.dragPointerId === null || e.pointerId !== this.dragPointerId) return;
    const dx = e.clientX - this.dragLastX;
    const dy = e.clientY - this.dragLastY;
    this.dragLastX = e.clientX;
    this.dragLastY = e.clientY;

    const sensYaw = this.dragIsRight ? 0.0068 : 0.0072;
    const sensPitch = 0.0052;
    this.camYawTarget -= dx * sensYaw;
    this.camPitchTarget = THREE.MathUtils.clamp(
      this.camPitchTarget + dy * sensPitch,
      -0.28,
      0.85
    );
    // Keep target wrapped nicely around [-PI, PI] for smooth display
    if (this.camYawTarget > Math.PI * 2) {
      this.camYawTarget -= Math.PI * 2;
      this.camYawOffset -= Math.PI * 2;
    } else if (this.camYawTarget < -Math.PI * 2) {
      this.camYawTarget += Math.PI * 2;
      this.camYawOffset += Math.PI * 2;
    }
  }

  private handleWindowPointerUp(e: PointerEvent) {
    if (this.dragPointerId === e.pointerId) {
      this.dragPointerId = null;
      this.dragIsRight = false;
    }
  }

  private handleKeyDown(e: KeyboardEvent) {
    if (
      this.controlsSuspended ||
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLTextAreaElement
    ) {
      return;
    }
    const code = e.code;
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space' ||
      code === 'Tab'
    ) {
      e.preventDefault();
    }
    this.audio.unlock();

    if (matchesKeybind(code, 'forward', this.keybinds)) this.keys.forward = true;
    if (matchesKeybind(code, 'backward', this.keybinds)) this.keys.backward = true;
    if (matchesKeybind(code, 'left', this.keybinds)) this.keys.left = true;
    if (matchesKeybind(code, 'right', this.keybinds)) this.keys.right = true;
    if (matchesKeybind(code, 'drift', this.keybinds)) this.keys.brake = true;
    if (matchesKeybind(code, 'boost', this.keybinds)) this.keys.boost = true;
    if (matchesKeybind(code, 'horn', this.keybinds) && !e.repeat) {
      if (this.playerMode === 'car') {
        this.playPlayerHorn();
      } else {
        this.toggleInteract();
      }
    }
    if (matchesKeybind(code, 'interact', this.keybinds) && !e.repeat) {
      this.toggleInteract();
    }
    if (matchesKeybind(code, 'cameraReset', this.keybinds) && !e.repeat) {
      this.resetCameraOffset();
    }
  }

  private handleKeyUp(e: KeyboardEvent) {
    const code = e.code;
    if (matchesKeybind(code, 'forward', this.keybinds)) this.keys.forward = false;
    if (matchesKeybind(code, 'backward', this.keybinds)) this.keys.backward = false;
    if (matchesKeybind(code, 'left', this.keybinds)) this.keys.left = false;
    if (matchesKeybind(code, 'right', this.keybinds)) this.keys.right = false;
    if (matchesKeybind(code, 'drift', this.keybinds)) this.keys.brake = false;
    if (matchesKeybind(code, 'boost', this.keybinds)) this.keys.boost = false;
  }

  private handleResize() {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(w, h);
    }
    if (this.bloomPass) {
      const pr = this.renderer.getPixelRatio();
      this.bloomPass.resolution.set(
        Math.max(1, (w * pr) / 2),
        Math.max(1, (h * pr) / 2)
      );
    }
  }

  private spawnPuff(x: number, y: number, z: number, colorHex: number, maxOpacity: number, scaleEnd: number) {
    if (this.puffs.length === 0) return;
    const p = this.puffs[this.puffCursor];
    this.puffCursor = (this.puffCursor + 1) % this.puffs.length;
    p.sprite.position.set(x, y, z);
    (p.sprite.material as THREE.SpriteMaterial).color.setHex(colorHex);
    (p.sprite.material as THREE.SpriteMaterial).opacity = maxOpacity;
    p.sprite.visible = true;
    p.vx = (Math.random() - 0.5) * 1.4;
    p.vy = 0.7 + Math.random() * 0.9;
    p.vz = (Math.random() - 0.5) * 1.4;
    p.age = 0;
    p.life = 0.48 + Math.random() * 0.34;
    p.startScale = 0.55;
    p.endScale = scaleEnd;
    p.maxOpacity = maxOpacity;
  }

  private updatePuffs(dt: number) {
    for (let i = 0; i < this.puffs.length; i++) {
      const p = this.puffs[i];
      if (!p.sprite.visible) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.sprite.visible = false;
        continue;
      }
      const t = p.age / p.life;
      p.sprite.position.x += p.vx * dt;
      p.sprite.position.y += p.vy * dt;
      p.sprite.position.z += p.vz * dt;
      const sc = p.startScale + (p.endScale - p.startScale) * t;
      p.sprite.scale.set(sc, sc, 1);
      (p.sprite.material as THREE.SpriteMaterial).opacity = p.maxOpacity * (1 - t) * (1 - t);
    }
  }

  private sampleCarSupport(cx: number, cz: number, heading: number, refY: number, out: DriveSurface): DriveSurface {
    const island = this.world.island;
    const fx = -Math.sin(heading);
    const fz = -Math.cos(heading);
    const rx = Math.cos(heading);
    const rz = -Math.sin(heading);

    const centerSurf = island.getDriveSurface(cx, cz, refY);
    // Exact wheel positions from carBuilder.ts (±1.02 track, ±1.37 wheelbase)
    const hw = 1.02;
    const hl = 1.37;
    const fl = island.getDriveSurface(cx + fx * hl - rx * hw, cz + fz * hl - rz * hw, refY);
    const fr = island.getDriveSurface(cx + fx * hl + rx * hw, cz + fz * hl + rz * hw, refY);
    const rl = island.getDriveSurface(cx - fx * hl - rx * hw, cz - fz * hl - rz * hw, refY);
    const rr = island.getDriveSurface(cx - fx * hl + rx * hw, cz - fz * hl + rz * hw, refY);

    // Compute exact ground plane normal across the 4 wheels (ignore steep cliff drop on a stray outer verge wheel while center is on-road)
    const cOnRoad = centerSurf.onRoad;
    const cy = centerSurf.y;
    const flY = cOnRoad && !fl.onRoad && Math.abs(fl.y - cy) > 0.65 ? cy : fl.y;
    const frY = cOnRoad && !fr.onRoad && Math.abs(fr.y - cy) > 0.65 ? cy : fr.y;
    const rlY = cOnRoad && !rl.onRoad && Math.abs(rl.y - cy) > 0.65 ? cy : rl.y;
    const rrY = cOnRoad && !rr.onRoad && Math.abs(rr.y - cy) > 0.65 ? cy : rr.y;

    const avgFront = (flY + frY) * 0.5;
    const avgRear = (rlY + rrY) * 0.5;
    const avgRight = (frY + rrY) * 0.5;
    const avgLeft = (flY + rlY) * 0.5;

    const maxSlope = cOnRoad ? 0.55 : 1.05;
    const pitchSlope = THREE.MathUtils.clamp((avgFront - avgRear) / (hl * 2), -maxSlope, maxSlope);
    const rollSlope = THREE.MathUtils.clamp((avgRight - avgLeft) / (hw * 2), -maxSlope, maxSlope);

    let nx = -rx * rollSlope - fx * pitchSlope;
    let ny = 1;
    let nz = -rz * rollSlope - fz * pitchSlope;
    const nLen = Math.hypot(nx, ny, nz) || 1;
    nx /= nLen;
    ny /= nLen;
    nz /= nLen;

    // Anti-clip guarantee: never sit below center, wheel plane, OR beach/boardwalk/pier deck!
    const avgWheelY = (flY + frY + rlY + rrY) * 0.25;
    const maxCornerY = Math.max(flY, frY, rlY, rrY);
    const extraY = this.world.getExtraWalkY(cx, cz);
    const supportY = Math.max(
      cy,
      avgWheelY,
      maxCornerY - 0.14,
      extraY ?? -999
    );
    const onExtraSurface = extraY !== null && extraY >= cy - 0.12;

    // Blend normal smoothly with center terrain normal on extreme ridges
    if (!cOnRoad) {
      nx = nx * 0.72 + centerSurf.nx * 0.28;
      ny = ny * 0.72 + centerSurf.ny * 0.28;
      nz = nz * 0.72 + centerSurf.nz * 0.28;
      const len2 = Math.hypot(nx, ny, nz) || 1;
      nx /= len2;
      ny /= len2;
      nz /= len2;
    }

    out.y = supportY;
    out.nx = onExtraSurface ? 0 : nx;
    out.ny = onExtraSurface ? 1 : ny;
    out.nz = onExtraSurface ? 0 : nz;
    out.onRoad = centerSurf.onRoad;
    out.roadKind = centerSurf.roadKind;
    out.isBridge = centerSurf.isBridge;
    out.inTunnel = centerSurf.inTunnel;
    out.tunnelRoofY = centerSurf.tunnelRoofY;
    out.distFromCenter = centerSurf.distFromCenter;
    out.roadHalfW = centerSurf.roadHalfW;
    out.roadSample = centerSurf.roadSample;
    return out;
  }

  private stepPhysics(dt: number) {
    if (this.waterResetCooldown > 0) this.waterResetCooldown -= dt;
    if (this.shiftCooldown > 0) this.shiftCooldown = Math.max(0, this.shiftCooldown - dt);

    const fwdInput =
      (this.keys.forward || this.touchControls.forward ? 1 : 0) -
      (this.keys.backward || this.touchControls.backward ? 1 : 0);
    const steerInput =
      (this.keys.left || this.touchControls.left ? 1 : 0) -
      (this.keys.right || this.touchControls.right ? 1 : 0);
    const driftHeld = this.keys.brake || this.touchControls.brake;
    const boosting = (this.keys.boost || this.touchControls.boost) && fwdInput > 0;

    // Forward & right unit vectors (heading=0 faces -Z)
    const startHeading = this.carHeading;
    const fx = -Math.sin(this.carHeading);
    const fz = -Math.cos(this.carHeading);
    const rx = Math.cos(this.carHeading);
    const rz = -Math.sin(this.carHeading);

    let forwardVel = this.carVx * fx + this.carVz * fz;
    let lateralVel = this.carVx * rx + this.carVz * rz;
    let travelSpeed = Math.hypot(this.carVx, this.carVz);

    // Smoothly track surface kind (road / tunnel / gravel / forest / offroad)
    const prevSurf = this.sampleCarSupport(this.carX, this.carZ, this.carHeading, this.carY, this.supportPrevScratch);
    const onGravel = prevSurf.onRoad && prevSurf.roadKind === 'gravel';
    const onForest = prevSurf.onRoad && prevSurf.roadKind === 'forest';
    const inTunnelPrev = Boolean(prevSurf.inTunnel);
    const rawOffroadTarget =
      !prevSurf.onRoad && !prevSurf.isBridge && !inTunnelPrev
        ? 1.0
        : onGravel
          ? 0.42
          : onForest
            ? 0.25
            : 0.0;
    const suspPenaltyScale = Math.max(0.32, 1 - this.upgrades.suspension * 0.22);
    this.offroadBlend = THREE.MathUtils.damp(this.offroadBlend, rawOffroadTarget, 6.5, dt);
    this.isOffroadNow = !prevSurf.onRoad && !prevSurf.isBridge && !inTunnelPrev && this.offroadBlend > 0.45;
    this.currentSurfaceKind = inTunnelPrev
      ? 'tunnel'
      : onGravel
        ? 'gravel'
        : onForest
          ? 'forest'
          : prevSurf.onRoad || prevSurf.isBridge
            ? 'road'
            : 'offroad';

    // --- Sequential 6-Speed Gearbox with Clutch/Thrust Cut ("kurz kein Schub & Schalten") ---
    const travelDisplayMs = travelSpeed / WORLD_SPEED_FACTOR;
    const travelKmh = travelDisplayMs * 3.6;
    const reverseBraking = fwdInput < 0 && forwardVel > 2.0;

    if (this.shiftTimer > 0) {
      this.shiftTimer = Math.max(0, this.shiftTimer - dt);
      if (this.shiftTimer === 0) {
        this.shiftDir = 0;
      }
    } else if (forwardVel < -0.6 && !driftHeld) {
      this.gearNum = -1;
    } else if (travelKmh < 2.2 && fwdInput <= 0) {
      this.gearNum = 0;
    } else if (fwdInput < 0 && travelKmh < 4.5) {
      this.gearNum = -1;
    } else {
      if (this.gearNum <= 0) this.gearNum = 1;
      if (this.shiftCooldown <= 0 && !this.airborne && this.gearNum >= 1) {
        const band = GEAR_BANDS_KMH[this.gearNum - 1];
        const upSpeed =
          band.upAt + (boosting ? 3.5 : fwdInput > 0 ? 0 : -5.5);
        if (this.gearNum < 6 && travelKmh >= upSpeed && fwdInput > 0 && forwardVel > 1) {
          this.gearNum += 1;
          this.shiftTotal = boosting ? 0.14 : 0.22;
          this.shiftTimer = this.shiftTotal;
          this.shiftDir = 1;
          this.shiftCooldown = 0.36;
          this.audio.playGearShift(true, boosting);
        } else if (this.gearNum > 1 && travelKmh <= band.downAt && !driftHeld) {
          this.gearNum -= 1;
          this.shiftTotal = 0.16;
          this.shiftTimer = this.shiftTotal;
          this.shiftDir = -1;
          this.shiftCooldown = 0.32;
          this.audio.playGearShift(false, false);
        }
      }
    }

    const isShifting = this.shiftTimer > 0;
    const shiftProgress =
      isShifting && this.shiftTotal > 0 ? 1 - this.shiftTimer / this.shiftTotal : 0;

    // Apply vehicle upgrades (Motor, Fahrwerk, Boost & Tank) + gentle fuel consumption
    const effectiveOffroad = this.offroadBlend * suspPenaltyScale;
    const engineSpeedMult = 1 + this.upgrades.engine * 0.07;
    const engineAccelMult = 1 + this.upgrades.engine * 0.10;
    const boostMult = 1 + this.upgrades.boost * 0.12;
    const fuelEfficiency = Math.max(0.55, 1 - this.upgrades.boost * 0.14);
    const speedLimitMult = (1 - effectiveOffroad * 0.36) * engineSpeedMult * (this.fuel > 0.1 ? 1 : 0.48);
    const accelMult = (1 - effectiveOffroad * 0.38) * engineAccelMult * (this.fuel > 0.1 ? 1 : 0.55);
    const maxSpeed = (boosting ? 44 * boostMult : 30) * WORLD_SPEED_FACTOR * speedLimitMult;
    const maxRev = -12 * WORLD_SPEED_FACTOR * (1 - effectiveOffroad * 0.28);
    // Low gears deliver stronger mechanical punch!
    const gearTorqueMult =
      this.gearNum >= 1 ? 1.14 - (this.gearNum - 1) * 0.045 : 1.0;
    const accel = (boosting ? 29.0 * boostMult : 20.5) * WORLD_SPEED_FACTOR * accelMult * gearTorqueMult;

    if (fwdInput !== 0 && !this.airborne) {
      const burnRate = (boosting ? 0.95 : 0.22) * fuelEfficiency;
      this.fuel = Math.max(0, this.fuel - burnRate * dt);
    }

    const displaySpeedRef = travelDisplayMs;
    const driftActive = !this.airborne && driftHeld && displaySpeedRef > 3.8 && forwardVel > -1.0;
    this.driftBlend = THREE.MathUtils.damp(this.driftBlend, driftActive ? 1 : 0, driftActive ? 14 : 8, dt);

    // Slip angle between car chassis heading and velocity vector
    const travelHeading =
      travelSpeed > 1.2 ? Math.atan2(-this.carVx, -this.carVz) : this.carHeading;
    let slipAngle = this.carHeading - travelHeading;
    while (slipAngle > Math.PI) slipAngle -= Math.PI * 2;
    while (slipAngle < -Math.PI) slipAngle += Math.PI * 2;
    const slipAbs = Math.abs(slipAngle);
    this.driftSlipNorm = THREE.MathUtils.clamp(slipAbs / 0.48, 0, 1);

    if (!this.airborne) {
      if (fwdInput > 0) {
        if (isShifting) {
          // Real gear shift thrust cut: brief coast while clutch engages next gear!
          forwardVel *= Math.exp(-0.95 * dt);
        } else if (driftActive) {
          // Powerslide acceleration pushes smoothly along the corner trajectory (NOT like a brake!)
          const steerPushMult = 1.02;
          const driveSpeedInc = accel * steerPushMult * dt;
          const pushHeading =
            travelSpeed > 4.0 ? travelHeading + slipAngle * 0.45 : this.carHeading;
          const pfx = -Math.sin(pushHeading);
          const pfz = -Math.cos(pushHeading);
          this.carVx += pfx * driveSpeedInc;
          this.carVz += pfz * driveSpeedInc;
          forwardVel = this.carVx * fx + this.carVz * fz;
          lateralVel = this.carVx * rx + this.carVz * rz;
        } else {
          forwardVel += accel * dt;
        }
      } else if (fwdInput < 0) {
        forwardVel += (forwardVel > 0.8 ? 38 : 13.5 * accelMult) * WORLD_SPEED_FACTOR * fwdInput * dt;
      } else {
        // Gentle coasting drag (no harsh drift speed-kill!)
        const coastDrag = driftActive ? 0.42 : 1.32 + this.offroadBlend * 2.1;
        forwardVel *= Math.exp(-coastDrag * dt);
      }

      // Slope gravity along road/terrain direction
      const slopeForwardSin = THREE.MathUtils.clamp(-(fx * prevSurf.nx + fz * prevSurf.nz), -0.6, 0.6);
      const downhillSin = THREE.MathUtils.clamp(fx * prevSurf.nx + fz * prevSurf.nz, -0.6, 0.6);
      forwardVel += downhillSin * (this.offroadBlend > 0.4 ? 19 : 13) * dt;
      if (!prevSurf.onRoad && slopeForwardSin > 0.38 && forwardVel > 0) {
        forwardVel -= (slopeForwardSin - 0.38) * 52 * dt;
      }

      // Handbrake stops only at very low speeds (not while drifting!)
      if (!driftActive && driftHeld && displaySpeedRef <= 3.8) {
        forwardVel *= Math.exp(-5.5 * dt);
      }

      // Smooth top-speed clamp on total velocity (preserves slide velocity when sideways!)
      const totalNow = Math.hypot(forwardVel, lateralVel);
      if (forwardVel > 0 && totalNow > maxSpeed) {
        const damped = THREE.MathUtils.damp(
          totalNow,
          maxSpeed,
          this.offroadBlend > 0.2 ? 3.2 : 6.0,
          dt
        );
        const ratio = damped / totalNow;
        forwardVel *= ratio;
        lateralVel *= ratio;
      } else if (forwardVel < maxRev) {
        forwardVel = maxRev;
      }
    } else {
      forwardVel *= Math.exp(-0.22 * dt);
    }

    // --- Expressive Powerslide Steering & Counter-Steer Envelope ---
    const speedFactor = THREE.MathUtils.clamp(displaySpeedRef / 4.8, 0, 1);
    const dirSign = forwardVel >= -0.2 ? 1 : -1;
    const highSpeedTaper = 1 / (1 + displaySpeedRef * (driftActive ? 0.0085 : 0.02));
    const airSteerMult = this.airborne ? 0.18 : 1.0;

    let turnDelta = 0;
    if (driftActive) {
      // Allow quick turn-in + wide controllable drift up to ~42°, plus effortless counter-steering!
      const counterSteering = steerInput !== 0 && Math.sign(steerInput) !== Math.sign(slipAngle) && slipAbs > 0.14;
      const baseDriftTurn = counterSteering ? 2.45 : 3.12;
      // Soft self-stabilizer cap so holding turn+Space never spins you backwards
      const overRotateGuard =
        !counterSteering && steerInput !== 0 && Math.sign(steerInput) === Math.sign(slipAngle)
          ? THREE.MathUtils.clamp(1 - Math.max(0, slipAbs - 0.52) / 0.26, 0.18, 1)
          : 1;
      turnDelta = steerInput * baseDriftTurn * overRotateGuard * speedFactor * highSpeedTaper * dirSign * dt;
      // Small snappy rear-swing assist on drift entry when turning in
      if (!counterSteering && steerInput !== 0 && slipAbs < 0.26) {
        turnDelta += steerInput * 0.75 * speedFactor * dt;
      }
      // Subtle gentle pull back toward travel vector when no steer input is held
      if (steerInput === 0 && slipAbs > 0.06) {
        turnDelta -= slipAngle * 1.45 * dt;
      }
    } else {
      const normalTurn = 2.02 * (1 - this.offroadBlend * 0.18);
      turnDelta = steerInput * normalTurn * speedFactor * highSpeedTaper * dirSign * airSteerMult * dt;
    }

    this.carHeading += turnDelta;

    const nfx = -Math.sin(this.carHeading);
    const nfz = -Math.cos(this.carHeading);
    const nrx = Math.cos(this.carHeading);
    const nrz = -Math.sin(this.carHeading);

    // Visual front wheel angle: cleanly counter-steers into the slide during drifts!
    const targetWheelSteer = driftActive
      ? THREE.MathUtils.clamp(steerInput * 0.44 - slipAngle * 0.46, -0.52, 0.52)
      : steerInput * 0.46;
    this.steerAngle = THREE.MathUtils.damp(this.steerAngle, targetWheelSteer, 13, dt);

    // Rotate momentum vector smoothly in car frame (keeps real sideways glide!)
    if (!this.airborne) {
      const cosD = Math.cos(-turnDelta);
      const sinD = Math.sin(-turnDelta);
      const rotFwd = forwardVel * cosD + lateralVel * sinD;
      const rotLat = -forwardVel * sinD + lateralVel * cosD;
      forwardVel = rotFwd;
      lateralVel = rotLat;

      // Low lateral grip during drift lets rear glide gracefully without killing speed
      const gripUpgradeMult = 1 + this.upgrades.grip * 0.10;
      const surfaceGripMult = this.currentSurfaceKind === 'gravel' ? 0.78 : this.currentSurfaceKind === 'forest' ? 0.88 : 1.0;
      const normalGrip = THREE.MathUtils.lerp(9.6, 4.0, effectiveOffroad) * gripUpgradeMult * surfaceGripMult;
      const driftGrip = (steerInput === 0 ? 1.85 : 0.78) * (1 + this.upgrades.grip * 0.05);
      const grip = THREE.MathUtils.lerp(normalGrip, driftGrip, this.driftBlend);
      const latBefore = lateralVel;
      lateralVel *= Math.exp(-grip * dt);

      // Re-channel a bit of cornering grip into forward exit drive as rear hooks back up!
      if (!driftActive && Math.abs(latBefore) > 1.5 && fwdInput >= 0) {
        const recovered = (Math.abs(latBefore) - Math.abs(lateralVel)) * 0.28;
        forwardVel = Math.min(maxSpeed, forwardVel + recovered);
      }

      // Preserve momentum smoothly around curved drifts so drifting feels fast & fluid!
      const newSpeedAbs = Math.hypot(forwardVel, lateralVel);
      if (driftActive && travelSpeed > 6 && fwdInput > 0) {
        const minMaintain = Math.min(maxSpeed, travelSpeed * (1 - 0.04 * dt));
        if (newSpeedAbs > 0.2 && newSpeedAbs < minMaintain) {
          const boostRatio = minMaintain / newSpeedAbs;
          forwardVel *= boostRatio;
          lateralVel *= boostRatio;
        }
      }

      this.carVx = nfx * forwardVel + nrx * lateralVel;
      this.carVz = nfz * forwardVel + nrz * lateralVel;
    }

    const prevCarX = this.carX;
    const prevCarY = this.carY;
    const prevCarZ = this.carZ;
    this.carX += this.carVx * dt;
    this.carZ += this.carVz * dt;

    // Sample road / exact terrain triangle surface beneath center & all 4 wheels (reuse prevSurf if stationary)
    const carMoved =
      Math.abs(this.carX - prevCarX) >= 0.0005 ||
      Math.abs(this.carZ - prevCarZ) >= 0.0005 ||
      Math.abs(this.carHeading - startHeading) >= 0.0005;
    let surface = carMoved
      ? this.sampleCarSupport(this.carX, this.carZ, this.carHeading, this.carY, this.supportCurrScratch)
      : prevSurf;

    // Realistic steep-slope limit: prevent rocketing straight up near-vertical mountain cliffs!
    if (!surface.onRoad && !surface.isBridge && !surface.inTunnel && !this.airborne) {
      const horizStep = Math.hypot(this.carX - prevCarX, this.carZ - prevCarZ);
      const climbRise = surface.y - prevCarY;
      const slopeTan = horizStep > 0.005 ? climbRise / horizStep : 0;
      const normalSteep = surface.ny < 0.72; // steeper than ~44°
      if (climbRise > 0.06 && (slopeTan > 0.85 || normalSteep)) {
        // Compute downhill tangent (projection of terrain normal onto XZ)
        const nLenXZ = Math.hypot(surface.nx, surface.nz);
        const slopeX = nLenXZ > 0.001 ? surface.nx / nLenXZ : 0;
        const slopeZ = nLenXZ > 0.001 ? surface.nz / nLenXZ : 0;
        const intoSlope = this.carVx * slopeX + this.carVz * slopeZ;
        if (intoSlope < 0) {
          this.carX = prevCarX + (this.carX - prevCarX) * 0.18;
          this.carZ = prevCarZ + (this.carZ - prevCarZ) * 0.18;
          this.carVx -= 1.08 * intoSlope * slopeX;
          this.carVz -= 1.08 * intoSlope * slopeZ;
          this.carVx *= 0.88;
          this.carVz *= 0.88;
          surface = this.sampleCarSupport(this.carX, this.carZ, this.carHeading, this.carY, this.supportCurrScratch);
        }
      }
    }

    // Bridge & mountain cliffside guardrail containment (exact same range as cityGenerator.ts visual barriers!)
    if (
      surface.roadSample &&
      (surface.isBridge ||
        (surface.roadKind === 'mountain' &&
          hasMountainGuardrail(surface.roadSample.x, surface.roadSample.y, surface.roadSample.z)))
    ) {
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

    // Building, rock, fountain & landmark collisions via unified 3D SpatialColliderGrid
    const preColX = this.carX;
    const preColZ = this.carZ;
    const carRadius = 1.42;
    this.colliderGrid.resolveCircle(
      this.carX,
      this.carZ,
      carRadius,
      this.carY,
      this.carY + 1.8,
      undefined,
      (hit) => {
        this.carX += hit.nx * hit.penetration;
        this.carZ += hit.nz * hit.penetration;
        const vn = this.carVx * hit.nx + this.carVz * hit.nz;
        if (vn < 0) {
          this.carVx -= 1.2 * vn * hit.nx;
          this.carVz -= 1.2 * vn * hit.nz;
          this.carVx *= 0.85;
          this.carVz *= 0.85;
        }
      }
    );

    // Re-sample exact rendered terrain/road height only if collision adjusted position
    const finalSurf =
      Math.abs(this.carX - preColX) < 0.0005 && Math.abs(this.carZ - preColZ) < 0.0005
        ? surface
        : this.sampleCarSupport(this.carX, this.carZ, this.carHeading, this.carY, this.supportFinalScratch);
    const groundY = finalSurf.y;
    this.inTunnelNow = Boolean(finalSurf.inTunnel);
    if (finalSurf.tunnelRoofY !== undefined) {
      this.tunnelRoofY = finalSurf.tunnelRoofY;
    }

    // --- Real Vertical Gravity, Hill Crests & Airtime (no longer glued to hills!) ---
    const GRAVITY = 28.0;
    const slopeVy = (groundY - prevSurf.y) / Math.max(0.004, dt);
    const nextGroundedVy = Math.max(-22, Math.min(22, slopeVy));

    if (!this.airborne) {
      const groundDrop = prevCarY - groundY;
      // Launch into air when cresting a hill or plunging down a steep drop at speed!
      if (groundDrop > 0.14 && this.carVy - nextGroundedVy > 2.4) {
        this.airborne = true;
        this.carVy = Math.min(this.carVy, 8.5);
        this.carVy -= GRAVITY * dt;
        this.carY += this.carVy * dt;
      } else {
        // Track terrain tightly upwards so car NEVER clips into hills/slopes!
        const upwardStep = groundY - this.carY;
        if (upwardStep > 0) {
          // Instant anti-clip floor follow going uphill, softened visually via suspension spring
          this.suspensionOffset = THREE.MathUtils.clamp(
            this.suspensionOffset - Math.min(0.28, upwardStep * 0.45),
            -0.28,
            0.18
          );
          this.carY = groundY;
        } else {
          // Going smoothly downhill: allow gentle crest follow below launch threshold
          this.carY = THREE.MathUtils.damp(this.carY, groundY, 22, dt);
        }
        this.carVy = THREE.MathUtils.damp(this.carVy, nextGroundedVy, 12, dt);
      }
    } else {
      this.carVy -= GRAVITY * dt;
      this.carY += this.carVy * dt;
      if (this.carY <= groundY) {
        // Touchdown with subtle suspension compression!
        const impactSpeed = Math.max(0, -this.carVy);
        this.carY = groundY;
        this.carVy = nextGroundedVy;
        this.airborne = false;
        this.suspensionOffset = THREE.MathUtils.clamp(-impactSpeed * 0.018, -0.26, 0);
        this.suspensionVel = impactSpeed * 0.35;
      }
    }

    // Absolute anti-clip safeguard: never sink below the terrain mesh triangle!
    if (this.carY < groundY) {
      this.carY = groundY;
      if (this.carVy < 0) this.carVy = 0;
      this.airborne = false;
    }

    // Soft spring suspension + offroad gravel jitter
    const springK = 58;
    const springDamp = 9.5;
    this.suspensionVel += (-springK * this.suspensionOffset - springDamp * this.suspensionVel) * dt;
    this.suspensionOffset = THREE.MathUtils.clamp(
      this.suspensionOffset + this.suspensionVel * dt,
      -0.28,
      0.16
    );
    const bumpShake =
      !this.airborne && this.offroadBlend > 0.1
        ? Math.sin(this.elapsed * 26) *
          Math.cos(this.elapsed * 19.3) *
          this.offroadBlend *
          THREE.MathUtils.clamp(displaySpeedRef / 16, 0, 1) *
          0.075
        : 0;

    // --- Water Detection & Reset to Nearest Road (skipped inside mountain tunnel!) ---
    if (
      !finalSurf.isBridge &&
      !finalSurf.inTunnel &&
      finalSurf.y < WATER_LEVEL - 0.12 &&
      this.carY < WATER_LEVEL + 0.42 &&
      this.waterResetCooldown <= 0
    ) {
      this.waterResetCooldown = 1.25;
      this.waterResetSeq += 1;
      this.audio.playSplash();
      const nearest = this.world.island.findNearestRoadPoint(this.carX, this.carZ);
      this.resetCarToPoint(nearest.x, nearest.y, nearest.z, nearest.heading);
      this.snapCameraImmediate();
      this.callbacks.onHudUpdate({
        speedKmh: 0,
        gear: 'N',
        rpm: 850,
        rpmNorm: 0.105,
        headingRad: this.carHeading,
        carX: this.carX,
        carZ: this.carZ,
        elevation: Math.max(0, Math.round(this.carY)),
        boosting: false,
        drifting: false,
        offroad: false,
        airborne: false,
        headlightsOn: this.headlightsOn,
        camOffsetActive:
          Math.abs(this.camYawTarget) > 0.04 || Math.abs(this.camPitchTarget) > 0.04,
        waterResetSeq: this.waterResetSeq,
        trafficDots: this.cachedTrafficDots,
        playerMode: 'car',
        canExitCar: true,
        nearCar: false,
        nearBench: false,
      });
      return;
    }

    // Traffic collision — gentle push & slide along contact normal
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

    // Align car orientation smoothly to road/terrain normal (or level slightly in air)
    const normalDamp = this.airborne ? 2.5 : 11;
    const tNx = this.airborne ? 0 : finalSurf.nx;
    const tNy = this.airborne ? 1 : finalSurf.ny;
    const tNz = this.airborne ? 0 : finalSurf.nz;
    _surfNormal.x = THREE.MathUtils.damp(_surfNormal.x, tNx, normalDamp, dt);
    _surfNormal.y = THREE.MathUtils.damp(_surfNormal.y, tNy, normalDamp, dt);
    _surfNormal.z = THREE.MathUtils.damp(_surfNormal.z, tNz, normalDamp, dt);
    _carUp.copy(_surfNormal).normalize();

    _carFwd.set(nfx, 0, nfz);
    const dotFU = _carFwd.dot(_carUp);
    _carFwd.addScaledVector(_carUp, -dotFU).normalize();
    _carRight.crossVectors(_carFwd, _carUp).normalize();
    _negFwd.copy(_carFwd).negate();
    _basisMat.makeBasis(_carRight, _carUp, _negFwd);
    _targetQuat.setFromRotationMatrix(_basisMat);

    this.car.root.position.set(
      this.carX,
      this.carY + this.suspensionOffset * 0.28 + bumpShake * 0.5,
      this.carZ
    );
    this.car.root.quaternion.slerp(_targetQuat, 1 - Math.exp(-(this.airborne ? 5 : 14) * dt));

    // Suspension pitch/roll response (authentic shift nose-dip + drift lean!)
    const airPitch = this.airborne ? THREE.MathUtils.clamp(this.carVy * -0.015, -0.18, 0.14) : 0;
    const shiftPitchDip =
      isShifting && this.shiftDir > 0 ? Math.sin(shiftProgress * Math.PI) * 0.032 : 0;
    const targetPitch =
      airPitch +
      shiftPitchDip +
      (isShifting ? 0 : boosting ? -0.046 : fwdInput * -0.028) +
      (reverseBraking ? 0.044 : 0);
    const driftRollBonus = Math.sign(slipAngle || steerInput) * this.driftSlipNorm * 0.05;
    const targetRoll =
      -steerInput * THREE.MathUtils.clamp(displaySpeedRef / 16, 0, 1) * (driftActive ? 0.075 : 0.055) +
      driftRollBonus +
      bumpShake * 0.55;
    this.bodyPitch = THREE.MathUtils.damp(this.bodyPitch, targetPitch, 10, dt);
    this.bodyRoll = THREE.MathUtils.damp(this.bodyRoll, targetRoll, 9, dt);
    this.car.bodyPivot.rotation.x = this.bodyPitch;
    this.car.bodyPivot.rotation.z = this.bodyRoll;

    // Spin wheels authentically at real ground speed (faster rear wheelspin during drift!)
    const spinMult = driftActive && fwdInput > 0 ? 1.65 : 1.0;
    this.wheelSpin -= ((forwardVel * spinMult) / 0.36) * dt;
    for (const fw of this.car.frontWheels) fw.rotation.y = this.steerAngle;
    for (const wr of this.car.wheelRollers) wr.rotation.x = this.wheelSpin;

    const brakingVisual = reverseBraking || (!driftActive && driftHeld && displaySpeedRef <= 3.8);
    this.car.setBraking(brakingVisual);
    this.car.setBoosting(boosting && !isShifting);
    this.updateCarGroundLights();

    const speedAbs = Math.hypot(this.carVx, this.carVz);
    const displaySpeedMs = speedAbs / WORLD_SPEED_FACTOR;
    const speedKmh = Math.round(displaySpeedMs * 3.6);
    const throttleActive = fwdInput > 0 && !reverseBraking && !isShifting;

    // Spawn subtle rear-wheel drift smoke (stronger with real sideways slip!) & offroad dust
    this.puffEmitTimer -= dt;
    if (!this.airborne && this.puffEmitTimer <= 0) {
      if ((driftActive || this.driftSlipNorm > 0.38) && displaySpeedMs > 4.5) {
        this.puffEmitTimer = this.driftSlipNorm > 0.4 ? 0.038 : 0.065;
        const backX = this.carX - nfx * 1.45;
        const backZ = this.carZ - nfz * 1.45;
        const col = this.currentSurfaceKind === 'gravel'
          ? 0xc9beab
          : this.offroadBlend > 0.45
            ? 0x9b8262
            : 0xe8ecf2;
        const op = 0.22 + this.driftSlipNorm * 0.24;
        const endSc = 2.0 + this.driftSlipNorm * 1.1;
        this.spawnPuff(backX - nrx * 1.0, this.carY + 0.16, backZ - nrz * 1.0, col, op, endSc);
        this.spawnPuff(backX + nrx * 1.0, this.carY + 0.16, backZ + nrz * 1.0, col, op, endSc);
      } else if ((this.offroadBlend > 0.5 || this.currentSurfaceKind === 'gravel') && displaySpeedMs > 5.0) {
        this.puffEmitTimer = 0.09;
        const backX = this.carX - nfx * 1.5;
        const backZ = this.carZ - nfz * 1.5;
        const dustCol = this.currentSurfaceKind === 'gravel' ? 0xc8beac : 0x9e8868;
        this.spawnPuff(backX - nrx * 0.95, this.carY + 0.14, backZ - nrz * 0.95, dustCol, 0.24, 1.9);
        this.spawnPuff(backX + nrx * 0.95, this.carY + 0.14, backZ + nrz * 0.95, dustCol, 0.24, 1.9);
      }
    }
    this.updatePuffs(dt);

    // --- Realistic Sequential 6-Gear RPM Computation (drops cleanly on upshift, blips on downshift!) ---
    let gearStr = 'N';
    let targetRpmNorm = 0.105; // ~840 RPM idle
    if (this.gearNum < 0) {
      gearStr = 'R';
      const revFrac = Math.min(1, displaySpeedMs / 12);
      targetRpmNorm = 0.16 + revFrac * 0.62 + (fwdInput < 0 ? 0.12 : 0);
    } else if (this.gearNum === 0) {
      gearStr = fwdInput > 0 ? '1' : 'N';
      targetRpmNorm = fwdInput > 0 ? 0.34 : 0.105;
    } else {
      gearStr = String(this.gearNum);
      const band = GEAR_BANDS_KMH[this.gearNum - 1];
      const frac = THREE.MathUtils.clamp(
        (travelKmh - band.min) / Math.max(18, band.max - band.min),
        0,
        1
      );
      if (isShifting) {
        if (this.shiftDir > 0) {
          // Upshift: clutch disengaged -> RPM falls crisply from redline down into next gear's rev range
          const postGearFrac = THREE.MathUtils.clamp(
            (travelKmh - band.min) / Math.max(18, band.max - band.min),
            0,
            1
          );
          const settleRpm = 0.28 + postGearFrac * 0.56;
          targetRpmNorm = THREE.MathUtils.lerp(0.88, settleRpm, shiftProgress);
        } else {
          // Downshift: crisp rev-match blip!
          targetRpmNorm = Math.min(0.86, 0.32 + frac * 0.56 + Math.sin(shiftProgress * Math.PI) * 0.16);
        }
      } else {
        targetRpmNorm =
          0.20 +
          frac * 0.66 +
          (throttleActive ? 0.08 : 0) +
          (boosting ? 0.09 : 0) +
          (driftActive && fwdInput > 0 ? 0.11 + this.driftSlipNorm * 0.08 : 0);
        if (speedKmh < 2 && fwdInput > 0) targetRpmNorm = 0.34;
      }
    }
    this.currentGear = gearStr;
    const rpmDamp = isShifting ? 19.5 : 9.5;
    this.smoothRpm = THREE.MathUtils.damp(this.smoothRpm, Math.min(1.0, targetRpmNorm), rpmDamp, dt);
    this.currentRpm = Math.round(this.smoothRpm * 8000);

    // Sample spatial audio environment (coast/ocean, downtown city, fountain, harbor ship direction)
    if (
      Number.isNaN(this.lastWaterProbeX) ||
      (this.carX - this.lastWaterProbeX) * (this.carX - this.lastWaterProbeX) +
        (this.carZ - this.lastWaterProbeZ) * (this.carZ - this.lastWaterProbeZ) >
        2.25
    ) {
      this.lastWaterProbeX = this.carX;
      this.lastWaterProbeZ = this.carZ;
      const rawLand = this.world.island.rawLandHeightAt;
      let waterHits = 0;
      const probeR = 62;
      if (rawLand(this.carX + probeR, this.carZ) < 1.2) waterHits++;
      if (rawLand(this.carX - probeR, this.carZ) < 1.2) waterHits++;
      if (rawLand(this.carX, this.carZ + probeR) < 1.2) waterHits++;
      if (rawLand(this.carX, this.carZ - probeR) < 1.2) waterHits++;
      if (rawLand(this.carX, this.carZ) < 1.5) waterHits += 2;
      this.cachedWaterHits = waterHits;
    }

    const harborDx = HARBOR_PIER_CENTER.x + 8 - this.carX;
    const harborDz = HARBOR_PIER_CENTER.z + 55 - this.carZ;
    const harborDist = Math.hypot(harborDx, harborDz);
    const bayDist = Math.hypot(418 - this.carX, -15 - this.carZ);
    const lhDist = Math.hypot(LIGHTHOUSE_POS.x - this.carX, LIGHTHOUSE_POS.z - this.carZ);

    let oceanProx = Math.min(1, this.cachedWaterHits / 3.5);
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

    const audibleDrift = (driftActive && (this.driftSlipNorm > 0.14 || Math.abs(steerInput) > 0.1)) || this.driftSlipNorm > 0.42;
    this.audio.update(
      dt,
      displaySpeedMs,
      audibleDrift,
      boosting && !isShifting,
      throttleActive,
      this.spatialEnv,
      this.audibleNpcs,
      this.offroadBlend,
      this.airborne,
      this.smoothRpm,
      isShifting,
      0.25 + this.driftSlipNorm * 0.95
    );

    // Service station proximity (Werkstatt / Tankstellen)
    let hitService: { id: string; kind: 'garage' | 'gas'; label: string } | null = null;
    if (speedKmh < 24) {
      for (const st of this.world.island.serviceStations) {
        if (Math.hypot(this.carX - st.x, this.carZ - st.z) <= st.radius) {
          hitService = { id: st.id, kind: st.kind, label: st.label };
          break;
        }
      }
    }
    this.nearService = hitService;

    // Push throttled HUD updates (25Hz while moving; ~3Hz when parked idle with unchanged telemetry)
    const now = performance.now();
    const camOffsetActive =
      Math.abs(this.camYawTarget) > 0.04 || Math.abs(this.camPitchTarget) > 0.04;
    const clockMin = Math.floor(this.dayTimeHours * 60);
    const idleKey = `${speedKmh}|${this.currentGear}|${Math.round(this.currentRpm / 40)}|${Math.round(this.fuel)}|${clockMin}|${this.nearService?.id ?? ''}|${this.headlightsOn ? 1 : 0}|${camOffsetActive ? 1 : 0}|${this.currentSurfaceKind}|${this.isOffroadNow ? 1 : 0}`;
    const isMovingHud = speedKmh > 0 || boosting || driftActive || this.airborne || idleKey !== this.lastHudIdleKey;
    const pushInterval = isMovingHud ? 40 : 320;
    if (now - this.lastHudPush >= pushInterval) {
      this.lastHudPush = now;
      this.lastHudIdleKey = idleKey;
      if (now - this.lastTrafficDotsPush > 320) {
        this.lastTrafficDotsPush = now;
        this.cachedTrafficDots = this.traffic.getMapDots();
      }
      this.callbacks.onHudUpdate({
        speedKmh,
        gear: this.currentGear,
        rpm: this.currentRpm,
        rpmNorm: this.smoothRpm,
        headingRad: this.carHeading,
        carX: this.carX,
        carZ: this.carZ,
        elevation: Math.max(0, Math.round(this.carY)),
        boosting,
        drifting: driftActive,
        offroad: this.isOffroadNow,
        inTunnel: this.inTunnelNow,
        surfaceKind: this.currentSurfaceKind,
        fuel: Math.round(this.fuel),
        dayTimeHours: this.dayTimeHours,
        dayCycleMode: this.dayCycleMode,
        nearService: this.nearService,
        upgrades: this.upgrades,
        airborne: this.airborne,
        headlightsOn: this.headlightsOn,
        camOffsetActive,
        waterResetSeq: this.waterResetSeq,
        trafficDots: this.cachedTrafficDots,
        playerMode: this.playerMode,
        canExitCar: speedKmh <= 32,
        nearCar: false,
        nearBench: false,
      });
    }
  }

  private stepOnFoot(dt: number) {
    this.updatePuffs(dt);

    // Compute camera-relative input from keyboard + mobile virtual joystick
    let moveRight =
      (this.keys.right || this.touchControls.right ? 1 : 0) -
      (this.keys.left || this.touchControls.left ? 1 : 0) +
      this.touchJoyX;
    let moveFwd =
      (this.keys.forward || this.touchControls.forward ? 1 : 0) -
      (this.keys.backward || this.touchControls.backward ? 1 : 0) -
      this.touchJoyY;

    const inputLen = Math.hypot(moveRight, moveFwd);
    if (inputLen > 1) {
      moveRight /= inputLen;
      moveFwd /= inputLen;
    }

    if (this.playerMode === 'sitting') {
      if (inputLen > 0.28) {
        this.standUp();
      } else {
        this.walkPhase += dt * 0.8;
        animateCharacter(this.playerChar, 'sit', this.walkPhase);
        this.pushFootHud();
        return;
      }
    }

    const sprint = this.keys.boost || this.touchControls.boost;
    const moveSpeed = sprint ? 15.9 : 9.9;

    if (inputLen > 0.08) {
      // Move relative to current camera horizontal facing direction
      this.camera.getWorldDirection(_carFwd);
      _carFwd.y = 0;
      if (_carFwd.lengthSq() < 0.0001) _carFwd.set(-Math.sin(this.charHeading), 0, -Math.cos(this.charHeading));
      _carFwd.normalize();
      const camRx = -_carFwd.z;
      const camRz = _carFwd.x;

      const wx = _carFwd.x * moveFwd + camRx * moveRight;
      const wz = _carFwd.z * moveFwd + camRz * moveRight;
      const wLen = Math.hypot(wx, wz) || 1;
      const ux = wx / wLen;
      const uz = wz / wLen;

      const mag = Math.min(1, inputLen);
      const nextX = this.charX + ux * moveSpeed * mag * dt;
      const nextZ = this.charZ + uz * moveSpeed * mag * dt;
      const nextY = this.sampleWalkY(nextX, nextZ, this.charY);

      // Keep player safely at or above shoreline (no drowning while walking!)
      if (nextY >= WATER_LEVEL + 0.08) {
        this.charX = nextX;
        this.charZ = nextZ;
        this.charY = THREE.MathUtils.damp(this.charY, nextY, 16, dt);
      }

      // Smoothly turn character toward walking direction
      const targetHeading = Math.atan2(-ux, -uz);
      let dH = targetHeading - this.charHeading;
      while (dH > Math.PI) dH -= Math.PI * 2;
      while (dH < -Math.PI) dH += Math.PI * 2;
      this.charHeading += dH * Math.min(1, dt * 11.5);

      this.walkPhase += dt * (sprint ? 14.5 : 10.2) * mag;
      animateCharacter(this.playerChar, 'walk', this.walkPhase);
    } else {
      const groundY = this.sampleWalkY(this.charX, this.charZ, this.charY);
      this.charY = THREE.MathUtils.damp(this.charY, Math.max(WATER_LEVEL + 0.08, groundY), 16, dt);
      this.walkPhase += dt * 1.4;
      animateCharacter(this.playerChar, 'idle', this.walkPhase);
    }

    // Soft collision against buildings/palms/lifeguard tower via unified 3D SpatialColliderGrid
    const charR = 0.48;
    this.colliderGrid.resolveCircle(
      this.charX,
      this.charZ,
      charR,
      this.charY,
      this.charY + 1.8,
      undefined,
      (hit) => {
        this.charX += hit.nx * hit.penetration;
        this.charZ += hit.nz * hit.penetration;
      },
      true
    );

    // Soft collision against parked player car
    {
      const dx = this.charX - this.carX;
      const dz = this.charZ - this.carZ;
      const d = Math.hypot(dx, dz);
      const minD = 1.9;
      if (d < minD && d > 0.001) {
        this.charX += (dx / d) * (minD - d);
        this.charZ += (dz / d) * (minD - d);
      }
    }

    // Soft collision against traffic cars
    const trafHit = this.traffic.checkCollision(this.charX, this.charY, this.charZ, charR);
    if (trafHit.hit) {
      this.charX += trafHit.pushX;
      this.charZ += trafHit.pushZ;
    }

    this.playerChar.root.position.set(this.charX, this.charY, this.charZ);
    this.playerChar.root.rotation.y = this.charHeading;

    // Locate closest free bench within sitting range
    let bestBench: BenchSpot | null = null;
    let bestDist = 3.55;
    for (const b of this.world.benches) {
      if (Math.abs(b.groundY - this.charY) > 2.2) continue;
      const d = Math.hypot(this.charX - b.x, this.charZ - b.z);
      if (d < bestDist) {
        bestDist = d;
        bestBench = b;
      }
    }
    this.nearestBench = bestBench;

    // Keep gentle ocean & ambient audio alive while walking/sitting!
    const rawLand = this.world.island.rawLandHeightAt;
    const beachNear = this.world.getExtraWalkY(this.charX, this.charZ) !== null;
    this.spatialEnv.oceanProximity = beachNear ? 0.85 : rawLand(this.charX, this.charZ) < 2.2 ? 0.65 : 0.15;
    this.spatialEnv.elevation = this.charY;
    this.audio.update(dt, 0, false, false, false, this.spatialEnv, [], 0, false, 0.05);

    this.pushFootHud();
  }

  private pushFootHud() {
    const now = performance.now();
    if (now - this.lastHudPush <= 55) return;
    this.lastHudPush = now;
    if (now - this.lastTrafficDotsPush > 320) {
      this.lastTrafficDotsPush = now;
      this.cachedTrafficDots = this.traffic.getMapDots();
    }
    const nearCar = Math.hypot(this.charX - this.carX, this.charZ - this.carZ) <= 5.4;
    const nearPlane = Math.hypot(this.charX - this.planeX, this.charZ - this.planeZ) <= 6.8;
    const camOffsetActive =
      Math.abs(this.camYawTarget) > 0.04 || Math.abs(this.camPitchTarget) > 0.04;
    this.callbacks.onHudUpdate({
      speedKmh: 0,
      gear: 'N',
      rpm: 0,
      rpmNorm: 0,
      headingRad: this.charHeading,
      carX: this.charX,
      carZ: this.charZ,
      elevation: Math.max(0, Math.round(this.charY)),
      boosting: false,
      drifting: false,
      offroad: false,
      inTunnel: false,
      surfaceKind: 'road',
      fuel: Math.round(this.fuel),
      dayTimeHours: this.dayTimeHours,
      dayCycleMode: this.dayCycleMode,
      nearService: null,
      upgrades: this.upgrades,
      airborne: false,
      headlightsOn: this.headlightsOn,
      camOffsetActive,
      waterResetSeq: this.waterResetSeq,
      trafficDots: this.cachedTrafficDots,
      playerMode: this.playerMode,
      canExitCar: false,
      nearCar,
      nearPlane,
      canExitPlane: false,
      nearBench: this.nearestBench !== null,
      benchLabel: this.activeBench?.label ?? this.nearestBench?.label,
    });
  }

  private stepFlight(dt: number) {
    this.updatePuffs(dt);
    if (this.waterResetCooldown > 0) {
      this.waterResetCooldown -= dt;
    }

    const throttleUp = this.keys.forward || this.touchControls.forward;
    const throttleDown = this.keys.backward || this.touchControls.backward;
    const steerLeft = this.keys.left || this.touchControls.left;
    const steerRight = this.keys.right || this.touchControls.right;
    const climbHeld = this.keys.boost || this.touchControls.boost; // Shift / Steigen
    const descendHeld = this.keys.brake || this.touchControls.brake; // Space / Sinken

    const keySteer = (steerLeft ? 1 : 0) - (steerRight ? 1 : 0);
    const keyPitch = (climbHeld ? 1 : 0) - (descendHeld ? 1 : 0);
    const joyActive = Math.hypot(this.planeJoyX, this.planeJoyY) > 0.08;
    const steerInput = joyActive ? -this.planeJoyX : keySteer;
    // Joystick up (negative Y) -> climb / nose up, down (positive Y) -> descend / nose down
    const pitchInput = joyActive ? -this.planeJoyY : keyPitch;

    // Smooth throttle quadrant (touch slider overrides when active)
    if (this.planeTouchThrottle !== null) {
      this.planeThrottle = this.planeTouchThrottle;
    } else if (throttleUp) {
      this.planeThrottle = Math.min(1, this.planeThrottle + 0.56 * dt);
    } else if (throttleDown) {
      this.planeThrottle = Math.max(0, this.planeThrottle - 0.68 * dt);
    }

    const groundUnderBefore = this.world.island.getDriveSurface(this.planeX, this.planeZ, this.planeY);
    const roughRolling = !this.planeAirborne && !groundUnderBefore.onRoad;

    // Realistic airspeed acceleration, stall aerodynamics & firm wheel brakes down to 0 km/h
    const STALL_SPEED = 19.5; // ~70 km/h
    const brakeHeld = !this.planeAirborne && (this.planeWheelBrake || throttleDown || this.planeThrottle < 0.08);
    const rawTargetSpeed = this.planeThrottle * (roughRolling ? 32 : 58);

    if (brakeHeld) {
      const decel = this.planeWheelBrake ? 24.0 : throttleDown ? 19.5 : 10.5;
      this.planeSpeed = Math.max(0, this.planeSpeed - decel * dt);
    } else if (rawTargetSpeed > this.planeSpeed) {
      this.planeSpeed = THREE.MathUtils.damp(this.planeSpeed, rawTargetSpeed, 0.95, dt);
    } else {
      const dragRate = this.planeAirborne ? 0.34 : 0.72;
      this.planeSpeed = THREE.MathUtils.damp(this.planeSpeed, rawTargetSpeed, dragRate, dt);
    }

    // Gravity energy coupling: diving gains speed, steep climbing bleeds speed
    if (this.planeAirborne) {
      this.planeSpeed = THREE.MathUtils.clamp(
        this.planeSpeed - Math.sin(this.planePitch) * 9.2 * dt,
        5.5,
        66
      );
    }

    // Stall check when airborne below stall speed
    this.planeStalling = this.planeAirborne && this.planeSpeed < STALL_SPEED;

    // Takeoff rotation & airborne flight attitude
    let sinkRate = 0;
    if (!this.planeAirborne) {
      this.planeStalling = false;
      this.planeRoll = THREE.MathUtils.damp(this.planeRoll, 0, 10, dt);
      const wheelTurn = steerInput * Math.min(1, this.planeSpeed / 6.5) * 1.15 * dt;
      this.planeHeading += wheelTurn;

      // Smooth takeoff rotation above V_rot (~18.0 m/s with climb, or natural lift-off above ~24.0 m/s)
      if ((pitchInput > 0.2 && this.planeSpeed >= 18.0) || this.planeSpeed >= 24.0) {
        this.planeAirborne = true;
        this.planePitch = 0.17;
        this.planeY = Math.max(this.planeY + 0.25, groundUnderBefore.y + 0.25);
      } else {
        const noseUpGround = pitchInput > 0.2 && this.planeSpeed > 9 ? 0.08 * pitchInput : 0;
        this.planePitch = THREE.MathUtils.damp(this.planePitch, noseUpGround, 6.0, dt);
      }
    } else {
      // Banked coordinated turns & pitch authority (auto-levels gently when neutral)
      const authority = THREE.MathUtils.clamp(this.planeSpeed / 24, 0.38, 1.35);
      const targetRoll = steerInput * 0.72;
      this.planeRoll = THREE.MathUtils.damp(this.planeRoll, targetRoll, 5.2, dt);
      const turnRate = Math.sin(this.planeRoll) * authority * 0.88;
      this.planeHeading += turnRate * dt;

      let targetPitch = Math.abs(pitchInput) > 0.04 ? (pitchInput > 0 ? 0.42 * pitchInput : 0.38 * pitchInput) : 0.01;
      if (this.planeStalling) {
        const stallFrac = THREE.MathUtils.clamp((STALL_SPEED - this.planeSpeed) / 9.5, 0, 1);
        // Nose naturally drops during a stall and aircraft loses altitude realistically
        targetPitch = Math.min(targetPitch, THREE.MathUtils.lerp(-0.14, -0.44, stallFrac));
        sinkRate = THREE.MathUtils.lerp(2.2, 10.5, stallFrac);
      }
      if (this.planeY > 245 && targetPitch > 0) {
        targetPitch = 0;
      }
      this.planePitch = THREE.MathUtils.damp(this.planePitch, targetPitch, this.planeStalling ? 5.8 : 4.4, dt);
    }

    // Integrate 3D flight velocity
    const cosP = Math.cos(this.planePitch);
    const vx = -Math.sin(this.planeHeading) * cosP * this.planeSpeed;
    const vz = -Math.cos(this.planeHeading) * cosP * this.planeSpeed;
    const vy = this.planeAirborne ? Math.sin(this.planePitch) * this.planeSpeed - sinkRate : 0;

    this.planeX += vx * dt;
    this.planeZ += vz * dt;
    this.planeY += vy * dt;

    // Soft island airspace geofence turns aircraft gently back toward island center
    if (this.planeX < -2580 || this.planeX > 2280 || this.planeZ < -1480 || this.planeZ > 980) {
      const toCenterHeading = Math.atan2(-(this.planeX - 0), -(this.planeZ - -150));
      let diff = toCenterHeading - this.planeHeading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.planeHeading += diff * Math.min(1, dt * 1.4);
    }

    // Ground / Runway surface check & soft collider guard
    const surf = this.world.island.getDriveSurface(this.planeX, this.planeZ, this.planeY);
    const groundY = surf.y;

    // Collide horizontally only when actually overlapping an obstacle's real 3D footprint & height
    let hitBuilding = false;
    const planeR = 2.6;
    const planeTopY = this.planeY + 2.4;
    this.colliderGrid.resolveCircle(
      this.planeX,
      this.planeZ,
      planeR,
      this.planeY,
      planeTopY,
      groundY,
      (hit) => {
        this.planeX += hit.nx * hit.penetration;
        this.planeZ += hit.nz * hit.penetration;
        if (this.planeAirborne && this.planeSpeed > 18) {
          hitBuilding = true;
        } else {
          this.planeSpeed *= 0.45;
        }
      }
    );

    // Water landing or hard terrain impact -> splash & clean reset on Airport Runway
    if (
      (hitBuilding ||
        (groundY < WATER_LEVEL - 0.12 && this.planeY <= WATER_LEVEL + 0.45)) &&
      this.waterResetCooldown <= 0
    ) {
      this.waterResetCooldown = 1.25;
      this.waterResetSeq += 1;
      if (groundY < WATER_LEVEL - 0.12) {
        this.audio.playSplash();
      }
      this.resetPlaneToRunway();
      this.snapCameraImmediate();
      return;
    }

    // Touchdown or rolling along runway / terrain
    if (this.planeY <= groundY + 0.04) {
      this.planeY = groundY;
      this.planeAirborne = false;
      this.planePitch = THREE.MathUtils.damp(this.planePitch, 0, 12, dt);
      this.planeRoll = THREE.MathUtils.damp(this.planeRoll, 0, 12, dt);
    }

    // Update aircraft transform & spinning propeller
    const targetPropRpm = 0.18 + this.planeThrottle * 0.82;
    this.propRpm = THREE.MathUtils.damp(this.propRpm, targetPropRpm, 5.5, dt);
    this.propAngle += dt * (10 + this.propRpm * 66);

    this.plane.root.position.set(this.planeX, this.planeY, this.planeZ);
    this.plane.root.rotation.set(0, this.planeHeading, 0);
    this.plane.bodyPivot.rotation.set(this.planePitch, 0, this.planeRoll);
    const planeAgl = Math.max(0, this.planeY - groundY);
    this.plane.updateVisuals(this.propAngle, this.propRpm, this.elapsed, planeAgl);
    if (this.plane.landingPool.visible) {
      updateConformingLocalPatch(
        this.plane.landingPoolGrid,
        this.world.island,
        this.world.getExtraWalkY,
        this.plane.root.position,
        this.plane.root.quaternion,
        this.planeHeading,
        11,
        2.5,
        22.5,
        0.068
      );
    }

    // Spatial audio & propeller sound
    this.spatialEnv.oceanProximity = Math.max(0.12, 1 - Math.max(0, this.planeY - 12) / 140) * 0.35;
    this.spatialEnv.cityProximity = Math.max(0, 1 - Math.hypot(this.planeX, this.planeZ) / 380) * 0.35;
    this.spatialEnv.elevation = this.planeY;
    this.audio.update(
      dt,
      this.planeSpeed,
      false,
      false,
      throttleUp,
      this.spatialEnv,
      [],
      0,
      this.planeAirborne,
      this.propRpm,
      false,
      1,
      true
    );

    // Push HUD update (~25Hz)
    const now = performance.now();
    if (now - this.lastHudPush > 40) {
      this.lastHudPush = now;
      if (now - this.lastTrafficDotsPush > 320) {
        this.lastTrafficDotsPush = now;
        this.cachedTrafficDots = this.traffic.getMapDots();
      }
      const camOffsetActive =
        Math.abs(this.camYawTarget) > 0.04 || Math.abs(this.camPitchTarget) > 0.04;
      this.callbacks.onHudUpdate({
        speedKmh: Math.round(this.planeSpeed * 3.6),
        gear: this.planeAirborne ? 'AIR' : 'GND',
        rpm: Math.round(700 + this.propRpm * 2000),
        rpmNorm: this.propRpm,
        headingRad: this.planeHeading,
        carX: this.planeX,
        carZ: this.planeZ,
        elevation: Math.max(0, Math.round(this.planeY)),
        boosting: climbHeld,
        drifting: false,
        offroad: false,
        inTunnel: false,
        surfaceKind: 'road',
        fuel: 100,
        dayTimeHours: this.dayTimeHours,
        dayCycleMode: this.dayCycleMode,
        nearService: null,
        upgrades: this.upgrades,
        airborne: this.planeAirborne,
        headlightsOn: this.headlightsOn,
        camOffsetActive,
        waterResetSeq: this.waterResetSeq,
        trafficDots: this.cachedTrafficDots,
        playerMode: 'plane',
        canExitCar: false,
        nearCar: false,
        nearPlane: false,
        canExitPlane: !this.planeAirborne && this.planeSpeed < 5.0,
        throttlePct: Math.round(this.planeThrottle * 100),
        stalling: this.planeStalling,
        brakeActive: !this.planeAirborne && this.planeWheelBrake,
        nearBench: false,
      });
    }
  }

  private stepCameraShotReel(
    shots: BenchCameraShot[],
    dt: number,
    idx: number,
    timer: number,
    cutPending: boolean,
    yawOffset: number,
    pitchOffset: number
  ): { idx: number; timer: number; cutPending: boolean } {
    let shotIdx = idx % shots.length;
    let shotTimer = timer + dt;
    let shotCut = cutPending;
    let shot = shots[shotIdx];
    if (shotTimer >= shot.duration) {
      shotIdx = (shotIdx + 1) % shots.length;
      shotTimer = 0;
      shotCut = true;
      shot = shots[shotIdx];
    }
    const t = THREE.MathUtils.clamp(shotTimer / Math.max(0.1, shot.duration), 0, 1);
    // Smooth ease-in / ease-out curve for cinematic acceleration & deceleration on every shot
    const ease = t * t * (3 - 2 * t);
    if (shot.kind === 'dolly') {
      _camDesired.set(
        THREE.MathUtils.lerp(shot.from.x, shot.to.x, ease),
        THREE.MathUtils.lerp(shot.from.y, shot.to.y, ease) + Math.sin(pitchOffset) * 5.0,
        THREE.MathUtils.lerp(shot.from.z, shot.to.z, ease)
      );
      _lookTarget.set(
        THREE.MathUtils.lerp(shot.lookFrom.x, shot.lookTo.x, ease),
        THREE.MathUtils.lerp(shot.lookFrom.y, shot.lookTo.y, ease),
        THREE.MathUtils.lerp(shot.lookFrom.z, shot.lookTo.z, ease)
      );
    } else {
      const totalSweep = shot.angularSpeed * shot.duration;
      const ang = shot.startAngle + totalSweep * ease + yawOffset;
      _camDesired.set(
        shot.center.x + Math.sin(ang) * shot.radius,
        shot.height + Math.sin(pitchOffset) * 5.5,
        shot.center.z + Math.cos(ang) * shot.radius
      );
      _lookTarget.set(shot.center.x, shot.center.y, shot.center.z);
    }
    if (shotCut) {
      // Crisp cinematic hard cut directly onto the new shot framing
      this.camera.position.copy(_camDesired);
      shotCut = false;
    } else {
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camDesired.x, 8.0, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camDesired.y, 8.0, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camDesired.z, 8.0, dt);
    }
    this.camera.lookAt(_lookTarget);
    this.sky.mesh.position.copy(this.camera.position);
    return { idx: shotIdx, timer: shotTimer, cutPending: shotCut };
  }

  private getTunnelCamCeiling(x: number, z: number, refY: number): number | null {
    let bestRoof: number | null = null;
    for (let i = 0; i < TUNNEL_BRANCHES.length; i++) {
      const t = TUNNEL_BRANCHES[i];
      const tp = projectOntoTunnel(t, x, z);
      const padStart = t.openStart ? 16.0 : 2.5;
      const padEnd = t.openEnd ? 16.0 : 2.5;
      const nearPortal = tp.along < 16.0 || tp.along > tp.frame.length - 16.0;
      const sideLimit = t.halfW + (nearPortal ? 8.5 : 3.2);
      if (
        tp.along >= -padStart &&
        tp.along <= tp.frame.length + padEnd &&
        Math.abs(tp.side) <= sideLimit &&
        refY < tp.roofY + 2.8
      ) {
        if (bestRoof === null || tp.roofY > bestRoof) {
          bestRoof = tp.roofY;
        }
      }
    }
    return bestRoof;
  }

  private updateCamera(dt: number) {
    // Live scenic bench camera reel behind the Title Screen
    if (this.titleScreenMode) {
      if (Math.abs(this.camera.fov - 55) > 0.2) {
        this.camera.fov = 55;
        this.camera.updateProjectionMatrix();
      }
      if (this.titleShots.length > 0) {
        const res = this.stepCameraShotReel(
          this.titleShots,
          dt,
          this.titleShotIdx,
          this.titleShotTimer,
          this.titleShotCutPending,
          0,
          0
        );
        this.titleShotIdx = res.idx;
        this.titleShotTimer = res.timer;
        this.titleShotCutPending = res.cutPending;
        _titleFocus.copy(_lookTarget);
      }
      return;
    }

    const speedAbs = Math.hypot(this.carVx, this.carVz);
    const displaySpeed = speedAbs / WORLD_SPEED_FACTOR;

    // Smoothly damp manual camera orbit offset (automatically stays relative to carHeading!)
    const orbitLambda = this.camResetting ? 7.5 : 14;
    this.camYawOffset = THREE.MathUtils.damp(this.camYawOffset, this.camYawTarget, orbitLambda, dt);
    this.camPitchOffset = THREE.MathUtils.damp(this.camPitchOffset, this.camPitchTarget, orbitLambda, dt);
    if (
      this.camResetting &&
      Math.abs(this.camYawOffset) < 0.005 &&
      Math.abs(this.camPitchOffset) < 0.005
    ) {
      this.camYawOffset = 0;
      this.camPitchOffset = 0;
      this.camResetting = false;
    }

    const viewHeading = this.carHeading + this.camYawOffset;
    const fx = -Math.sin(viewHeading);
    const fz = -Math.cos(viewHeading);

    // Subtle speed-reactive FOV widening adds natural speed sensation
    const targetFov =
      this.cameraMode === 'hood' ? 68 + displaySpeed * 0.34 : 58 + displaySpeed * 0.42;
    this.camFov = THREE.MathUtils.damp(this.camFov, targetFov, 4.5, dt);
    if (Math.abs(this.camera.fov - this.camFov) > 0.04) {
      this.camera.fov = this.camFov;
      this.camera.updateProjectionMatrix();
    }

    // Sitting scenic camera reel & orbit ("Kamerafahrt aus der Umgebung")
    if (this.playerMode === 'sitting' && this.activeBench) {
      const b = this.activeBench;
      if (b.camShots && b.camShots.length > 0) {
        const res = this.stepCameraShotReel(
          b.camShots,
          dt,
          this.sitShotIdx,
          this.sitShotTimer,
          this.sitShotCutPending,
          this.camYawOffset,
          this.camPitchOffset
        );
        this.sitShotIdx = res.idx;
        this.sitShotTimer = res.timer;
        this.sitShotCutPending = res.cutPending;
        return;
      }

      const dist = b.camDist ?? 10.5;
      if (b.camOrbitFromBack && b.camLookTarget) {
        // High, brisk sweeping arc behind the bench ("(  @") looking continuously at the city
        this.sitCamAngle += dt * 0.28;
        const swing = Math.sin(this.sitCamAngle) * 0.88;
        const lookDx = b.camLookTarget.x - b.x;
        const lookDz = b.camLookTarget.z - b.z;
        // viewYaw points from camera -> lookTarget; behind bench along sightline is +sin(viewYaw), +cos(viewYaw)
        const viewYaw = Math.atan2(-lookDx, -lookDz);
        const orbitYaw = viewYaw + swing + this.camYawOffset;
        const camX = b.x + Math.sin(orbitYaw) * dist;
        const camZ = b.z + Math.cos(orbitYaw) * dist;
        const gY = Math.max(WATER_LEVEL + 0.6, this.sampleWalkY(camX, camZ, b.groundY));
        const baseH = b.camHeightOffset ?? 15.0;
        const camY = Math.max(
          gY + 4.0,
          b.groundY + baseH + Math.sin(this.sitCamAngle * 0.65) * 2.2 + Math.sin(this.camPitchOffset) * 6.0
        );
        _camDesired.set(camX, camY, camZ);
        _lookTarget.set(b.camLookTarget.x, b.camLookTarget.y, b.camLookTarget.z);
      } else {
        this.sitCamAngle += dt * 0.14;
        // Gently sweep in a wide panoramic arc facing the bench's scenic view + ocean/city
        const swing = Math.sin(this.sitCamAngle) * 0.95;
        const orbitYaw = b.headingRad + Math.PI + swing + this.camYawOffset;
        const camX = b.x + Math.sin(orbitYaw) * dist;
        const camZ = b.z + Math.cos(orbitYaw) * dist;
        const gY = Math.max(WATER_LEVEL + 0.6, this.sampleWalkY(camX, camZ, b.groundY));
        const camY = Math.max(
          gY + 1.8,
          b.groundY + 3.4 + Math.sin(this.sitCamAngle * 0.6) * 0.9 + Math.sin(this.camPitchOffset) * 4.5
        );
        _camDesired.set(camX, camY, camZ);
        const bFx = -Math.sin(b.headingRad);
        const bFz = -Math.cos(b.headingRad);
        _lookTarget.set(b.x + bFx * 1.4, b.groundY + 1.45, b.z + bFz * 1.4);
      }
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camDesired.x, 3.2, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camDesired.y, 3.2, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camDesired.z, 3.2, dt);
      this.camera.lookAt(_lookTarget);
      this.sky.mesh.position.copy(this.camera.position);
      return;
    }

    // Close third-person walking camera (follows mouse/touch drag smoothly!)
    if (this.playerMode === 'foot') {
      const dist = 6.2;
      const yaw = this.camYawOffset;
      const pitch = THREE.MathUtils.clamp(this.camPitchOffset, -0.15, 0.72);
      const desX = this.charX + Math.sin(yaw) * Math.cos(pitch) * dist;
      const desZ = this.charZ + Math.cos(yaw) * Math.cos(pitch) * dist;
      const groundAtCam = Math.max(WATER_LEVEL + 0.4, this.sampleWalkY(desX, desZ, this.charY));
      const camTunnelRoof = this.getTunnelCamCeiling(desX, desZ, this.charY);
      const rawDesY = Math.max(groundAtCam + 1.1, this.charY + 2.55 + Math.sin(pitch) * 3.8);
      const desY =
        camTunnelRoof !== null
          ? Math.min(camTunnelRoof - 0.85, Math.max(this.charY + 1.4, rawDesY))
          : rawDesY;
      _camDesired.set(desX, desY, desZ);
      _lookTarget.set(this.charX, this.charY + 1.38, this.charZ);
      const lambda = this.isSoftwareGl ? 14 : 10.5;
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camDesired.x, lambda, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camDesired.y, lambda, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camDesired.z, lambda, dt);
      this.camera.lookAt(_lookTarget);
      this.sky.mesh.position.copy(this.camera.position);
      return;
    }

    // Smooth airborne/runway camera for player aircraft
    if (this.playerMode === 'plane') {
      const pViewHeading = this.planeHeading + this.camYawOffset;
      const pFx = -Math.sin(pViewHeading);
      const pFz = -Math.cos(pViewHeading);
      if (this.cameraMode === 'hood') {
        const noseFx = -Math.sin(this.planeHeading);
        const noseFz = -Math.cos(this.planeHeading);
        _camDesired.set(
          this.planeX + noseFx * 0.45,
          this.planeY + 1.88,
          this.planeZ + noseFz * 0.45
        );
        _lookTarget.set(
          _camDesired.x + pFx * 45,
          _camDesired.y + Math.sin(this.planePitch) * 28 - Math.sin(this.camPitchOffset) * 16,
          _camDesired.z + pFz * 45
        );
        this.camera.position.copy(_camDesired);
        this.camera.lookAt(_lookTarget);
      } else if (this.cameraMode === 'cinema') {
        this.cinemaOrbit += dt * 0.24;
        const r = 24;
        const orbitAngle = this.planeHeading + this.cinemaOrbit + this.camYawOffset;
        const desX = this.planeX + Math.sin(orbitAngle) * r;
        const desZ = this.planeZ + Math.cos(orbitAngle) * r;
        const groundAtCam = this.world.island.terrainHeightAt(desX, desZ);
        _camDesired.set(
          desX,
          Math.max(groundAtCam + 3.0, this.planeY + 6.5 + Math.sin(this.camPitchOffset) * 10),
          desZ
        );
        _lookTarget.set(this.planeX, this.planeY + 1.4, this.planeZ);
        this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camDesired.x, 5.5, dt);
        this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camDesired.y, 5.5, dt);
        this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camDesired.z, 5.5, dt);
        this.camera.lookAt(_lookTarget);
      } else {
        const dist = 13.8 + THREE.MathUtils.clamp(this.planeSpeed * 0.08, 0, 3.6);
        const pitchCos = Math.cos(this.camPitchOffset);
        const pitchSin = Math.sin(this.camPitchOffset);
        const desX = this.planeX - pFx * dist * pitchCos;
        const desZ = this.planeZ - pFz * dist * pitchCos;
        const groundAtCam = this.world.island.terrainHeightAt(desX, desZ);
        const desY = Math.max(
          groundAtCam + 2.0,
          this.planeY + 4.0 - Math.sin(this.planePitch) * 3.5 + pitchSin * dist * 0.75
        );
        _camDesired.set(desX, desY, desZ);
        const aheadMix = Math.max(0, 1 - Math.abs(this.camYawOffset) / 0.8);
        const pNoseFx = -Math.sin(this.planeHeading);
        const pNoseFz = -Math.cos(this.planeHeading);
        _lookTarget.set(
          this.planeX + pNoseFx * 8.0 * aheadMix,
          this.planeY + 1.65 + Math.sin(this.planePitch) * 4.0 * aheadMix,
          this.planeZ + pNoseFz * 8.0 * aheadMix
        );
        const lambda = this.isSoftwareGl ? 14 : 7.8;
        this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camDesired.x, lambda, dt);
        this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camDesired.y, lambda, dt);
        this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camDesired.z, lambda, dt);
        this.camera.lookAt(_lookTarget);
      }
      this.sky.mesh.position.copy(this.camera.position);
      return;
    }

    if (this.cameraMode === 'chase') {
      const dist = 9.4 + THREE.MathUtils.clamp(displaySpeed * 0.065, 0, 2.4);
      const pitchCos = Math.cos(this.camPitchOffset);
      const pitchSin = Math.sin(this.camPitchOffset);
      const desX = this.carX - fx * dist * pitchCos;
      const desZ = this.carZ - fz * dist * pitchCos;
      const camTunnelRoof = this.getTunnelCamCeiling(desX, desZ, this.carY);
      const effectiveTunnelRoof = this.inTunnelNow
        ? camTunnelRoof !== null
          ? Math.min(this.tunnelRoofY, camTunnelRoof)
          : this.tunnelRoofY
        : camTunnelRoof;
      const desiredHeight = 3.9 + THREE.MathUtils.clamp(displaySpeed * 0.018, 0, 0.7) + pitchSin * dist * 0.85;
      const desY =
        effectiveTunnelRoof !== null
          ? Math.min(
              effectiveTunnelRoof - 1.25,
              Math.max(this.carY + 1.8, this.carY + Math.min(desiredHeight, 3.6))
            )
          : Math.max(
              this.world.island.terrainHeightAt(desX, desZ) + 1.6,
              this.carY + Math.max(1.2, desiredHeight)
            );
      _camDesired.set(desX, desY, desZ);
      const carFx = -Math.sin(this.carHeading);
      const carFz = -Math.cos(this.carHeading);
      // Look slightly ahead along car when centered, or straight through car when orbiting
      const aheadMix = Math.max(0, 1 - Math.abs(this.camYawOffset) / 0.8);
      _lookTarget.set(
        this.carX + carFx * 5.5 * aheadMix,
        this.carY + 1.55,
        this.carZ + carFz * 5.5 * aheadMix
      );
      const lambda = this.isSoftwareGl ? 14 : 9.0;
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camDesired.x, lambda, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camDesired.y, lambda, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camDesired.z, lambda, dt);
      this.camera.lookAt(_lookTarget);
    } else if (this.cameraMode === 'hood') {
      const carFx = -Math.sin(this.carHeading);
      const carFz = -Math.cos(this.carHeading);
      _camDesired.set(this.carX + carFx * 0.35, this.carY + 1.58, this.carZ + carFz * 0.35);
      _lookTarget.set(
        _camDesired.x + fx * 28,
        _camDesired.y - Math.sin(this.camPitchOffset) * 14 - 0.15,
        _camDesired.z + fz * 28
      );
      this.camera.position.copy(_camDesired);
      this.camera.lookAt(_lookTarget);
    } else {
      // Smooth curve-trailing cinema camera: stays wide outdoors (r=28, h=14.5),
      // swings gently behind turns, settles straight on straightaways, and pulls closer inside tunnels.
      const quickDiff = (a: number, b: number) => {
        let d = a - b;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        return d;
      };

      const tunnelProbeRoof = this.getTunnelCamCeiling(
        this.carX + Math.sin(this.cinemaFollowHeading + this.camYawOffset) * 11,
        this.carZ + Math.cos(this.cinemaFollowHeading + this.camYawOffset) * 11,
        this.carY
      );
      const wantTunnel = this.inTunnelNow || tunnelProbeRoof !== null;
      this.cinemaTunnelBlend = THREE.MathUtils.damp(
        this.cinemaTunnelBlend,
        wantTunnel ? 1 : 0,
        wantTunnel ? 5.0 : 3.2,
        dt
      );

      const maxLag = THREE.MathUtils.lerp(0.62, 0.28, this.cinemaTunnelBlend);
      let diff = quickDiff(this.carHeading, this.cinemaFollowHeading);
      if (diff > maxLag) this.cinemaFollowHeading = this.carHeading - maxLag;
      else if (diff < -maxLag) this.cinemaFollowHeading = this.carHeading + maxLag;
      diff = quickDiff(this.carHeading, this.cinemaFollowHeading);
      const followRate = THREE.MathUtils.lerp(1.75, 3.8, this.cinemaTunnelBlend);
      this.cinemaFollowHeading += diff * (1 - Math.exp(-followRate * Math.max(0.001, dt)));

      const followAngle = this.cinemaFollowHeading + this.camYawOffset;
      const r = THREE.MathUtils.lerp(28, 10.5, this.cinemaTunnelBlend);
      const desX = this.carX + Math.sin(followAngle) * r;
      const desZ = this.carZ + Math.cos(followAngle) * r;

      const camTunnelRoof = this.getTunnelCamCeiling(desX, desZ, this.carY);
      const effectiveTunnelRoof = this.inTunnelNow
        ? camTunnelRoof !== null
          ? Math.min(this.tunnelRoofY, camTunnelRoof)
          : tunnelProbeRoof !== null
            ? Math.min(this.tunnelRoofY, tunnelProbeRoof)
            : this.tunnelRoofY
        : camTunnelRoof !== null
          ? camTunnelRoof
          : tunnelProbeRoof;

      const outdoorY = Math.max(
        this.world.island.terrainHeightAt(desX, desZ) + 3.5,
        this.carY + 14.5 + Math.sin(this.camPitchOffset) * 12
      );
      const tunnelY =
        effectiveTunnelRoof !== null
          ? Math.min(effectiveTunnelRoof - 1.25, Math.max(this.carY + 2.1, this.carY + 3.6))
          : this.carY + 3.6;
      const cinemaDesY =
        effectiveTunnelRoof !== null
          ? tunnelY
          : THREE.MathUtils.lerp(outdoorY, tunnelY, this.cinemaTunnelBlend);

      const carFx = -Math.sin(this.carHeading);
      const carFz = -Math.cos(this.carHeading);
      const lookAhead = THREE.MathUtils.lerp(2.6, 5.2, this.cinemaTunnelBlend);
      _camDesired.set(desX, cinemaDesY, desZ);
      _camTarget.set(this.carX + carFx * lookAhead, this.carY + THREE.MathUtils.lerp(2.2, 1.55, this.cinemaTunnelBlend), this.carZ + carFz * lookAhead);
      const camLambda = THREE.MathUtils.lerp(4.5, 8.0, this.cinemaTunnelBlend);
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camDesired.x, camLambda, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camDesired.y, camLambda, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camDesired.z, camLambda, dt);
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

  private readonly perfBufSize = new THREE.Vector2();

  private tick = () => {
    if (this.disposed) return;
    const now = performance.now();

    // Optional frame-rate cap (smooth -1.2ms margin avoids halving on 60/120Hz displays)
    if (!this.isSoftwareGl && this.maxFps > 0 && this.lastRenderTickMs > 0) {
      const targetMs = 1000 / this.maxFps;
      if (now - this.lastRenderTickMs < targetMs - 1.2) {
        this.frameId = requestAnimationFrame(this.tick);
        return;
      }
    }
    this.lastRenderTickMs = now;

    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    if (!this.paused) {
      this.elapsed += dt;
    }

    const profiling = this.perfEnabled;
    if (profiling) {
      const frameDeltaMs = this.perfPrevTickStart > 0 ? now - this.perfPrevTickStart : dt * 1000;
      this.perfPrevTickStart = now;
      this.perfFrames += 1;
      this.perfAccumMs += frameDeltaMs;
      if (frameDeltaMs > this.perfPeakMs) this.perfPeakMs = frameDeltaMs;
    }

    const tPhys0 = profiling ? performance.now() : 0;
    if (!this.paused && !this.titleScreenMode) {
      if (this.playerMode === 'car') {
        this.stepPhysics(dt);
      } else if (this.playerMode === 'plane') {
        this.stepFlight(dt);
      } else {
        this.stepOnFoot(dt);
      }
    }
    // Keep parked aircraft strobe & ground shadow updated smoothly when out on foot / driving!
    if (!this.paused && this.playerMode !== 'plane') {
      this.propRpm = THREE.MathUtils.damp(this.propRpm, 0, 4.0, dt);
      if (this.propRpm > 0.01) {
        this.propAngle += dt * this.propRpm * 28;
      }
      this.plane.updateVisuals(this.propAngle, this.propRpm, this.elapsed, 0);
    }
    if (profiling) this.perfPhysicsMs += performance.now() - tPhys0;

    // Smooth continuous automatic day-night cycle (throttled uniform updates for crisp FPS)
    const tMood0 = profiling ? performance.now() : 0;
    if (!this.paused && this.dayCycleMode !== 'paused') {
      const speedMult = this.dayCycleMode === 'auto4x' ? 4.0 : 1.0;
      this.dayTimeHours = (this.dayTimeHours + (dt * 24 * speedMult) / DAY_CYCLE_SECONDS) % 24;
      if (now - this.lastDayApplyTime > 120) {
        this.lastDayApplyTime = now;
        const sampled = sampleDayMood(this.dayTimeHours, this.liveMood);
        this.applyContinuousMood(sampled);
      }
    }
    if (profiling) this.perfMoodMs += performance.now() - tMood0;

    if (this.titleScreenMode) {
      this.updateCamera(this.paused ? 0 : dt);
    }

    const px = this.titleScreenMode
      ? _titleFocus.x
      : this.playerMode === 'car'
        ? this.carX
        : this.playerMode === 'plane'
          ? this.planeX
          : this.charX;
    const py = this.titleScreenMode
      ? _titleFocus.y
      : this.playerMode === 'car'
        ? this.carY
        : this.playerMode === 'plane'
          ? this.planeY
          : this.charY;
    const pz = this.titleScreenMode
      ? _titleFocus.z
      : this.playerMode === 'car'
        ? this.carZ
        : this.playerMode === 'plane'
          ? this.planeZ
          : this.charZ;
    const pvx = this.playerMode === 'car' && !this.titleScreenMode && !this.paused ? this.carVx : 0;
    const pvz = this.playerMode === 'car' && !this.titleScreenMode && !this.paused ? this.carVz : 0;

    const tTraffic0 = profiling ? performance.now() : 0;
    if (!this.paused) {
      this.traffic.update(dt, this.elapsed, px, py, pz, pvx, pvz);
    }
    if (profiling) this.perfTrafficMs += performance.now() - tTraffic0;

    const tWorld0 = profiling ? performance.now() : 0;
    if (!this.paused) {
      this.world.updateAnimation(this.elapsed, dt, px, pz);
      this.sky.uniforms.uTime.value = this.elapsed;
      if (!this.titleScreenMode) {
        this.updateCamera(dt);
      }
    }
    this.updateSunPosition();
    if (profiling) this.perfWorldMs += performance.now() - tWorld0;

    const tRender0 = profiling ? performance.now() : 0;
    if (profiling) {
      this.renderer.info.reset();
    }
    if (this.composer && !this.isSoftwareGl) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    if (profiling) {
      this.perfRenderMs += performance.now() - tRender0;
      const sincePush = now - this.perfLastPush;
      if (sincePush >= 300 && this.perfFrames > 0) {
        const inv = 1 / this.perfFrames;
        const avgFrameMs = this.perfAccumMs * inv;
        const sizeVec = this.renderer.getDrawingBufferSize(this.perfBufSize);
        this.callbacks.onPerfUpdate?.({
          fps: avgFrameMs > 0.01 ? Math.round(1000 / avgFrameMs) : 0,
          frameMs: avgFrameMs,
          peakFrameMs: this.perfPeakMs,
          physicsMs: this.perfPhysicsMs * inv,
          trafficMs: this.perfTrafficMs * inv,
          worldMs: this.perfWorldMs * inv,
          moodMs: this.perfMoodMs * inv,
          renderMs: this.perfRenderMs * inv,
          drawCalls: this.renderer.info.render.calls,
          triangles: this.renderer.info.render.triangles,
          geometries: this.renderer.info.memory.geometries,
          textures: this.renderer.info.memory.textures,
          pixelRatio: this.renderer.getPixelRatio(),
          renderW: sizeVec.x,
          renderH: sizeVec.y,
          bloomEnabled: this.bloomEnabled && !this.isSoftwareGl,
          shadowsEnabled: this.shadowsEnabled && !this.isSoftwareGl,
          lowDpr: this.lowDpr,
          isSoftwareGl: this.isSoftwareGl,
        });
        this.perfFrames = 0;
        this.perfAccumMs = 0;
        this.perfPeakMs = 0;
        this.perfPhysicsMs = 0;
        this.perfTrafficMs = 0;
        this.perfWorldMs = 0;
        this.perfMoodMs = 0;
        this.perfRenderMs = 0;
        this.perfLastPush = now;
      }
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
    window.removeEventListener('pointerdown', this.onWindowPointerDownBound);
    window.removeEventListener('pointermove', this.onWindowPointerMoveBound);
    window.removeEventListener('pointerup', this.onWindowPointerUpBound);
    window.removeEventListener('pointercancel', this.onWindowPointerUpBound);
    window.removeEventListener('touchstart', this.onFirstGestureBound);
    this.renderer.domElement.removeEventListener('pointerdown', this.onCanvasPointerDownBound);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLostBound);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestoredBound);

    for (const p of this.puffs) {
      p.sprite.material.dispose();
    }
    this.puffTex.dispose();

    this.world.dispose();
    this.traffic.dispose();
    this.car.dispose();
    this.plane.dispose();
    for (const d of this.charDisposables) d.dispose();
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
