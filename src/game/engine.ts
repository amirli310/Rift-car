import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SynthAudioEngine } from './audio';
import { buildHeroCar, buildTrafficCar, HeroCarRig } from './carModel';
import { createDriftParticleSystem, DriftParticleSystem } from './particles';
import { setGlobalAnimeAtmosphere, setGlobalOutlineStyle } from './materials';
import {
  AeroKitId,
  CameraView,
  CAR_MODELS,
  CAR_PAINT_PRESETS,
  CarModelId,
  CarModelSpec,
  CarPaintPreset,
  ControlState,
  CustomTrackInfo,
  DRIFT_SMOKE_PRESETS,
  DriftSmokePresetId,
  GameMode,
  GameStatus,
  GRAPHICS_PRESETS,
  GraphicsSettings,
  HudSnapshot,
  MinimapBlip,
  MinimapSample,
  MinimapSegment,
  OsmMapSummary,
  RadioChannel,
  RoadProfile,
  SceneryZone,
  UNDERGLOW_PRESETS,
  UnderglowPreset,
  UPGRADE_COSTS,
  UpgradeLevels,
  VisualSettings,
  WeatherPreset,
  WHEEL_PRESETS,
  WheelPreset,
} from './types';
import {
  CITY_OUTER_BOUND,
  CITY_SEVEN_LANES,
  CITY_STREET_CENTERS,
  CityWorld,
  createCityWorld,
} from './cityWorld';
import { parseOsmXml } from './osmParser';
import { createOsmWorld, OsmWorld } from './osmWorld';
import {
  createMidnightWorld,
  DRIVABLE_HALF_WIDTH,
  getActiveRoadProfile,
  getDriftZoneInfoAtZ,
  getForkSlotAtZ,
  getNextDriftZoneZ,
  getNextForkZ,
  getNextTollZ,
  getRoadCenterX,
  getRoadSlopeDXDZ,
  getRoadYaw,
  getSceneryZoneAtZ,
  getTollSlotAtZ,
  LANE_OFFSETS,
  MidnightWorld,
  setRoadProfileImmediate,
  startForkTransition,
} from './world';

function wrapAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

interface TrafficVehicle {
  mesh: THREE.Group;
  laneOffset: number;
  z: number;
  speedMs: number;
  baseSpeedMs: number;
  halfWidth: number;
  halfLength: number;
  knockVx: number;
  knockVz: number;
  knockOffX: number;
  knockOffZ: number;
  knockLat: number;
  yawOffset: number;
  yawVel: number;
  passedNearMiss: boolean;
  hitCooldown: number;
  active: boolean;
  cityAxis: 'ns' | 'ew';
  cityStreet: number;
  cityDir: 1 | -1;
  cityPos: number;
  cityLaneOff: number;
  osmSegIdx: number;
  osmT: number;
  osmDir: 1 | -1;
}

const STORAGE_BEST_SCORES = 'wangan_cel_best_scores_v2';
const STORAGE_CAREER_PTS = 'wangan_cel_career_pts_v1';
const STORAGE_CUSTOMIZATION = 'wangan_cel_custom_v1';

const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _vec3C = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class DriftGameEngine {
  private container: HTMLElement;
  private onHudUpdate: (snapshot: HudSnapshot) => void;
  private renderer: THREE.WebGLRenderer | null = null;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private isSoftwareGl: boolean;
  private maxAniso = 4;
  private world: MidnightWorld | null = null;
  private cityWorld: CityWorld | null = null;
  private osmWorld: OsmWorld | null = null;
  private heroCar: HeroCarRig | null = null;
  private particles: DriftParticleSystem | null = null;
  private moonKey: THREE.DirectionalLight | null = null;
  private audio = new SynthAudioEngine();

  private traffic: TrafficVehicle[] = [];
  private clock = new THREE.Clock();
  private frameId = 0;
  private disposed = false;

  // Game state
  private status: GameStatus = 'menu';
  private mode: GameMode = 'drift_attack';
  private cameraView: CameraView = 'dynamic_hero';
  private dynamicCamSide = 0;
  private currentZone: SceneryZone = 'city';
  private currentWeather: WeatherPreset = 'midnight_rain';

  // Garage customization & upgrades
  private currentModelSpec: CarModelSpec = CAR_MODELS[0];
  private currentPaint: CarPaintPreset = CAR_PAINT_PRESETS[0];
  private currentWheel: WheelPreset = WHEEL_PRESETS[0];
  private currentUnderglow: UnderglowPreset = UNDERGLOW_PRESETS[0];
  private currentAeroKit: AeroKitId = 'gt_wing';
  private currentSmokePreset: DriftSmokePresetId = 'classic';
  private currentPlate = 'せ 149';
  private upgrades: UpgradeLevels = { turbo: 0, suspension: 0, nitro: 0 };

  // Photo Mode state
  private photoMode = false;
  private photoYaw = 0.65;
  private photoPitch = 0.22;
  private photoZoom = 5.6;
  private photoRoll = 0;
  private photoFov = 54;

  // Visual / Anime style & Graphics settings
  private visualSettings: VisualSettings = {
    speedLinesEnabled: true,
    speedLinesIntensity: 0.7,
    outlinesEnabled: true,
    outlinesIntensity: 1.0,
  };
  private graphicsSettings: GraphicsSettings = { ...GRAPHICS_PRESETS.high };
  private activeShadowsApplied = false;

  // Vehicle simcade physics & kinematics
  private carZ = 0;
  private cityX = 55;
  private cityZ = 165;
  private cityDemoWaypoint = 0;
  private carYaw = getRoadYaw(0);
  private lateralOffset = -1.8;
  private lateralVel = 0;
  private speedMs = 34;
  private velX = -Math.sin(getRoadYaw(0)) * 34;
  private velZ = -Math.cos(getRoadYaw(0)) * 34;
  private yawRate = 0;
  private longAccel = 0;
  private latAccel = 0;
  private currentGear = 3;
  private currentRpmRatio = 0.6;
  private impactVx = 0;
  private impactVz = 0;
  private wallCoolTimer = 0;
  private cityWallNormalX = 0;
  private cityWallNormalZ = 0;
  private cityWallContactTimer = 0;
  private curbY = 0;
  private wasOnSidewalk = false;
  private crashPitch = 0;
  private crashRoll = 0;
  private driftAngle = 0;
  private steerSmooth = 0;
  private steerVisual = 0;
  private wheelSpin = 0;
  private nitro = 100;
  private isBoosting = false;
  private wasBoosting = false;
  private prevThrottle = false;
  private prevGear = 3;
  private brakeHeat = 0;
  private backfireTimer = 0;
  private driftRingCooldown = 0;
  private skidEmitAccum = 0;

  // Scoring, Zones, Tolls & Forks
  private score = 0;
  private careerPoints = 0;
  private activeDriftPoints = 0;
  private combo = 1;
  private driftGraceTimer = 0;
  private timeLeft = 90;
  private distanceMeters = 0;
  private nearMissCount = 0;
  private bestScores: Record<GameMode, number> = {
    drift_attack: 0,
    endless: 0,
    highway: 0,
    drift_circuit: 0,
    city_map: 0,
    osm_map: 0,
  };
  private eventBanner: string | null = null;
  private eventBannerTone: 'cyan' | 'magenta' | 'amber' = 'cyan';
  private eventBannerTimer = 0;
  private shakeIntensity = 0;
  private hudEmitAccum = 0;

  private activeZoneId = -1;
  private zoneDriftAccum = 0;
  private lastTollId = -1;
  private lastForkId = -1;

  public controls: ControlState = {
    throttle: false,
    brake: false,
    left: false,
    right: false,
    handbrake: false,
    nitro: false,
    steerAnalog: null,
  };

  constructor(container: HTMLElement, onHudUpdate: (snapshot: HudSnapshot) => void) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.isSoftwareGl = detectSoftwareWebGL();
    this.graphicsSettings = this.detectDefaultGraphicsSettings();

    this.loadBestScores();
    this.careerPoints = Number(localStorage.getItem(STORAGE_CAREER_PTS) || '0');
    this.loadSavedCustomization();

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#090e1d');
    this.scene.fog = new THREE.FogExp2('#090e1d', 0.0028);

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(62, width / height, 0.2, this.graphicsSettings.drawDistance);

    this.initScene();
  }

  private detectDefaultGraphicsSettings(): GraphicsSettings {
    if (this.isSoftwareGl) {
      return { ...GRAPHICS_PRESETS.low };
    }
    const isCoarseMobile =
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(pointer: coarse)').matches || navigator.maxTouchPoints > 0);
    return isCoarseMobile ? { ...GRAPHICS_PRESETS.medium } : { ...GRAPHICS_PRESETS.high };
  }

  private loadBestScores(): void {
    try {
      const legacyDrift = Number(localStorage.getItem('wangan_cel_best_drift_v1') || '0');
      const legacyEndless = Number(localStorage.getItem('wangan_cel_best_endless_v1') || '0');
      const raw = localStorage.getItem(STORAGE_BEST_SCORES);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<Record<GameMode, number>>;
        this.bestScores = {
          drift_attack: parsed.drift_attack ?? legacyDrift,
          endless: parsed.endless ?? legacyEndless,
          highway: parsed.highway ?? 0,
          drift_circuit: parsed.drift_circuit ?? 0,
          city_map: parsed.city_map ?? 0,
          osm_map: parsed.osm_map ?? 0,
        };
      } else {
        this.bestScores.drift_attack = legacyDrift;
        this.bestScores.endless = legacyEndless;
      }
    } catch {
      // Ignore
    }
  }

  private loadSavedCustomization(): void {
    try {
      const raw = localStorage.getItem(STORAGE_CUSTOMIZATION);
      if (!raw) return;
      const saved = JSON.parse(raw) as Partial<{
        modelId: CarModelId;
        paintId: string;
        wheelId: string;
        underglowId: string;
        aeroKitId: AeroKitId;
        smokeId: DriftSmokePresetId;
        plate: string;
        weather: WeatherPreset;
        radio: RadioChannel;
        musicVol: number;
        sfxVol: number;
        upgrades: Partial<UpgradeLevels>;
        speedLinesEnabled: boolean;
        speedLinesIntensity: number;
        outlinesEnabled: boolean;
        outlinesIntensity: number;
        graphics: Partial<GraphicsSettings>;
      }>;
      const model = CAR_MODELS.find((m) => m.id === saved.modelId);
      if (model && this.careerPoints >= model.unlockPoints) {
        this.currentModelSpec = model;
      }
      const paint = CAR_PAINT_PRESETS.find((p) => p.id === saved.paintId);
      if (paint) this.currentPaint = paint;
      const wheel = WHEEL_PRESETS.find((w) => w.id === saved.wheelId);
      if (wheel) this.currentWheel = wheel;
      const glow = UNDERGLOW_PRESETS.find((u) => u.id === saved.underglowId);
      if (glow) this.currentUnderglow = glow;
      if (saved.aeroKitId) this.currentAeroKit = saved.aeroKitId;
      if (saved.smokeId && DRIFT_SMOKE_PRESETS.some((s) => s.id === saved.smokeId)) {
        this.currentSmokePreset = saved.smokeId;
      }
      if (typeof saved.plate === 'string' && saved.plate.trim()) {
        this.currentPlate = saved.plate;
      }
      if (saved.weather) this.currentWeather = saved.weather;
      if (saved.radio && saved.radio !== 'custom') this.audio.setRadioChannel(saved.radio);
      if (typeof saved.musicVol === 'number') this.audio.setMusicVolume(saved.musicVol);
      if (typeof saved.sfxVol === 'number') this.audio.setSfxVolume(saved.sfxVol);
      if (saved.upgrades) {
        this.upgrades = {
          turbo: Math.min(3, Math.max(0, saved.upgrades.turbo ?? 0)),
          suspension: Math.min(3, Math.max(0, saved.upgrades.suspension ?? 0)),
          nitro: Math.min(3, Math.max(0, saved.upgrades.nitro ?? 0)),
        };
      }
      if (typeof saved.speedLinesEnabled === 'boolean') {
        this.visualSettings.speedLinesEnabled = saved.speedLinesEnabled;
      }
      if (typeof saved.speedLinesIntensity === 'number') {
        this.visualSettings.speedLinesIntensity = THREE.MathUtils.clamp(saved.speedLinesIntensity, 0.1, 1.0);
      }
      if (typeof saved.outlinesEnabled === 'boolean') {
        this.visualSettings.outlinesEnabled = saved.outlinesEnabled;
      }
      if (typeof saved.outlinesIntensity === 'number') {
        this.visualSettings.outlinesIntensity = THREE.MathUtils.clamp(saved.outlinesIntensity, 0.2, 1.8);
      }
      if (saved.graphics) {
        const g = saved.graphics;
        const base =
          g.preset && g.preset !== 'custom' && GRAPHICS_PRESETS[g.preset]
            ? GRAPHICS_PRESETS[g.preset]
            : this.graphicsSettings;
        this.graphicsSettings = {
          preset: g.preset ?? base.preset,
          resolutionScale: THREE.MathUtils.clamp(g.resolutionScale ?? base.resolutionScale, 0.55, 1.0),
          bloomEnabled: !this.isSoftwareGl && (g.bloomEnabled ?? base.bloomEnabled),
          shadowsEnabled: !this.isSoftwareGl && (g.shadowsEnabled ?? base.shadowsEnabled),
          drawDistance: THREE.MathUtils.clamp(g.drawDistance ?? base.drawDistance, 380, 750),
          particleScale: THREE.MathUtils.clamp(g.particleScale ?? base.particleScale, 0.3, 1.0),
        };
      }
      setGlobalOutlineStyle(this.visualSettings.outlinesEnabled, this.visualSettings.outlinesIntensity);
    } catch {
      // Ignore malformed storage
    }
  }

  public setVisualSettings(partial: Partial<VisualSettings>): void {
    this.visualSettings = {
      ...this.visualSettings,
      ...partial,
    };
    setGlobalOutlineStyle(
      this.visualSettings.outlinesEnabled,
      this.visualSettings.outlinesIntensity
    );
    this.persistCustomization({
      speedLinesEnabled: this.visualSettings.speedLinesEnabled,
      speedLinesIntensity: this.visualSettings.speedLinesIntensity,
      outlinesEnabled: this.visualSettings.outlinesEnabled,
      outlinesIntensity: this.visualSettings.outlinesIntensity,
    });
  }

  public getGraphicsSettings(): GraphicsSettings {
    return { ...this.graphicsSettings };
  }

  public setGraphicsSettings(partial: Partial<GraphicsSettings>): void {
    const next: GraphicsSettings = {
      ...this.graphicsSettings,
      ...partial,
    };
    next.resolutionScale = THREE.MathUtils.clamp(next.resolutionScale, 0.55, 1.0);
    next.drawDistance = THREE.MathUtils.clamp(next.drawDistance, 380, 750);
    next.particleScale = THREE.MathUtils.clamp(next.particleScale, 0.3, 1.0);
    if (this.isSoftwareGl) {
      next.bloomEnabled = false;
      next.shadowsEnabled = false;
    }
    this.graphicsSettings = next;
    this.applyGraphicsSettings();
    this.persistCustomization({ graphics: this.graphicsSettings });
  }

  private applyGraphicsSettings(): void {
    if (!this.renderer) return;
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    const g = this.graphicsSettings;

    const maxDpr = g.preset === 'low' ? 1.1 : g.preset === 'medium' ? 1.5 : 2.0;
    const targetDpr = this.isSoftwareGl
      ? Math.max(0.65, g.resolutionScale)
      : Math.max(0.6, Math.min(window.devicePixelRatio || 1, maxDpr) * g.resolutionScale);

    this.renderer.setPixelRatio(targetDpr);
    this.renderer.setSize(width, height);

    if (g.bloomEnabled && !this.isSoftwareGl && !this.composer) {
      const composer = new EffectComposer(this.renderer);
      composer.addPass(new RenderPass(this.scene, this.camera));
      const bloomPass = new UnrealBloomPass(
        new THREE.Vector2(width, height),
        0.36,
        0.42,
        0.84
      );
      composer.addPass(bloomPass);
      this.composer = composer;
      this.bloomPass = bloomPass;
    }
    if (this.composer) {
      this.composer.setPixelRatio(targetDpr);
      this.composer.setSize(width, height);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(width, height);
    }

    const wantShadows = !this.isSoftwareGl && g.shadowsEnabled;
    if (wantShadows !== this.activeShadowsApplied) {
      this.activeShadowsApplied = wantShadows;
      this.renderer.shadowMap.enabled = wantShadows;
      this.renderer.shadowMap.autoUpdate = wantShadows;
      if (this.moonKey) {
        this.moonKey.castShadow = wantShadows;
      }
      this.scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh || !mesh.material) return;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (let i = 0; i < mats.length; i++) {
          mats[i].needsUpdate = true;
        }
      });
      this.renderer.shadowMap.needsUpdate = true;
    }

    this.camera.far = g.drawDistance;
    this.camera.updateProjectionMatrix();
    this.particles?.setQuality(g.particleScale);
  }

  public saveAudioVolumes(musicVol: number, sfxVol: number): void {
    this.audio.setMusicVolume(musicVol);
    this.audio.setSfxVolume(sfxVol);
    this.persistCustomization({ musicVol, sfxVol });
  }

  public setRadioChannel(channel: RadioChannel): void {
    this.audio.init();
    this.audio.setRadioChannel(channel);
    this.persistCustomization({ radio: channel });
  }

  public addCustomMusicFiles(files: FileList | File[]): { tracks: CustomTrackInfo[]; activeIndex: number } {
    this.audio.init();
    const state = this.audio.addCustomTracks(files);
    this.persistCustomization({ radio: 'custom' });
    return state;
  }

  public selectCustomTrack(index: number): { tracks: CustomTrackInfo[]; activeIndex: number } {
    this.audio.init();
    return this.audio.selectCustomTrack(index);
  }

  public nextCustomTrack(): { tracks: CustomTrackInfo[]; activeIndex: number } {
    this.audio.init();
    return this.audio.nextCustomTrack();
  }

  public prevCustomTrack(): { tracks: CustomTrackInfo[]; activeIndex: number } {
    this.audio.init();
    return this.audio.prevCustomTrack();
  }

  public removeCustomTrack(id: string): { tracks: CustomTrackInfo[]; activeIndex: number } {
    return this.audio.removeCustomTrack(id);
  }

  public getCustomTracksState(): { tracks: CustomTrackInfo[]; activeIndex: number } {
    return this.audio.getCustomTracksState();
  }

  public loadOsmMap(xmlText: string, fileName: string): OsmMapSummary {
    const parsed = parseOsmXml(xmlText, fileName);
    this.osmWorld?.dispose();
    this.osmWorld = createOsmWorld(this.scene, parsed, this.maxAniso);
    this.osmWorld.setWeather(this.currentWeather);
    if (this.status === 'menu') {
      this.previewModeOnMenu('osm_map');
    }
    return parsed.summary;
  }

  public getOsmSummary(): OsmMapSummary | null {
    return this.osmWorld ? this.osmWorld.parsed.summary : null;
  }

  private applyGlobalAtmosphere(weather: WeatherPreset): void {
    if (weather === 'dawn_horizon') {
      setGlobalAnimeAtmosphere('#1e1433', 0.0022, 0.85);
    } else if (weather === 'clear_neon') {
      setGlobalAnimeAtmosphere('#070b18', 0.002, 0.0);
    } else {
      setGlobalAnimeAtmosphere('#090e1d', 0.0028, 0.0);
    }
  }

  public setWeather(weather: WeatherPreset): void {
    this.currentWeather = weather;
    this.applyGlobalAtmosphere(weather);
    this.world?.setWeather(weather);
    this.cityWorld?.setWeather(weather);
    this.osmWorld?.setWeather(weather);
    this.persistCustomization({ weather });
  }

  private persistCustomization(extra?: Record<string, unknown>): void {
    try {
      const prev = JSON.parse(localStorage.getItem(STORAGE_CUSTOMIZATION) || '{}');
      localStorage.setItem(
        STORAGE_CUSTOMIZATION,
        JSON.stringify({
          ...prev,
          modelId: this.currentModelSpec.id,
          paintId: this.currentPaint.id,
          wheelId: this.currentWheel.id,
          underglowId: this.currentUnderglow.id,
          aeroKitId: this.currentAeroKit,
          smokeId: this.currentSmokePreset,
          plate: this.currentPlate,
          weather: this.currentWeather,
          upgrades: this.upgrades,
          speedLinesEnabled: this.visualSettings.speedLinesEnabled,
          speedLinesIntensity: this.visualSettings.speedLinesIntensity,
          outlinesEnabled: this.visualSettings.outlinesEnabled,
          outlinesIntensity: this.visualSettings.outlinesIntensity,
          graphics: this.graphicsSettings,
          ...(extra || {}),
        })
      );
    } catch {
      // Ignore storage error
    }
  }

  private initScene(): void {
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !this.isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      this.emitHud(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    const initShadows = !this.isSoftwareGl && this.graphicsSettings.shadowsEnabled;
    this.activeShadowsApplied = initShadows;
    renderer.shadowMap.enabled = initShadows;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';

    renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.emitHud(true);
    });
    renderer.domElement.addEventListener('webglcontextrestored', () => {
      this.emitHud(false);
    });

    this.container.appendChild(renderer.domElement);
    this.renderer = renderer;

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    this.scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    const hemi = new THREE.HemisphereLight('#7dd3fc', '#2e1065', 0.85);
    this.scene.add(hemi);

    const moonKey = new THREE.DirectionalLight('#dbeafe', 1.45);
    moonKey.position.set(18, 38, -24);
    if (!this.isSoftwareGl) {
      moonKey.castShadow = initShadows;
      moonKey.shadow.mapSize.set(1024, 1024);
      moonKey.shadow.camera.left = -28;
      moonKey.shadow.camera.right = 28;
      moonKey.shadow.camera.top = 28;
      moonKey.shadow.camera.bottom = -28;
      moonKey.shadow.camera.near = 4;
      moonKey.shadow.camera.far = 110;
      moonKey.shadow.camera.updateProjectionMatrix();
      moonKey.shadow.bias = -0.0005;
      moonKey.shadow.normalBias = 0.02;
    }
    this.scene.add(moonKey);
    this.scene.add(moonKey.target);
    this.moonKey = moonKey;

    const neonRim = new THREE.DirectionalLight('#e879f9', 0.9);
    neonRim.position.set(-20, 8, 18);
    this.scene.add(neonRim);

    this.maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    this.applyGlobalAtmosphere(this.currentWeather);
    this.world = createMidnightWorld(this.scene, this.maxAniso);
    this.world.setWeather(this.currentWeather);
    this.cityWorld = createCityWorld(this.scene, this.maxAniso);
    this.cityWorld.setWeather(this.currentWeather);

    this.heroCar = buildHeroCar(
      this.currentModelSpec.id,
      this.currentPaint,
      this.currentWheel,
      this.currentUnderglow.hex,
      this.currentPlate,
      this.maxAniso,
      this.currentAeroKit
    );
    this.scene.add(this.heroCar.root);

    this.particles = createDriftParticleSystem(this.scene);
    this.particles.setSmokePreset(this.currentSmokePreset);

    const trafficColors = [
      '#e2e8f0',
      '#ef4444',
      '#eab308',
      '#38bdf8',
      '#a855f7',
      '#64748b',
      '#10b981',
      '#f97316',
    ];
    const variants: Array<'coupe' | 'sedan' | 'kei' | 'van' | 'sports'> = [
      'coupe',
      'sedan',
      'kei',
      'van',
      'sports',
    ];
    for (let i = 0; i < 28; i++) {
      const variant = variants[i % variants.length];
      const mesh = buildTrafficCar(
        trafficColors[i % trafficColors.length],
        variant
      );
      mesh.visible = false;
      this.scene.add(mesh);
      const cityDir = (i % 4 < 2 ? -1 : 1) as 1 | -1;
      const cityLaneOff =
        cityDir === -1 ? CITY_SEVEN_LANES[3 + (i % 4)] : CITY_SEVEN_LANES[i % 3];
      const baseSpeed = 22 + (i % 4) * 4.5;
      const halfWidth =
        variant === 'kei' ? 0.825 : variant === 'van' ? 0.97 : variant === 'sports' ? 0.96 : 0.94;
      const halfLength =
        variant === 'kei' ? 1.7 : variant === 'van' ? 2.275 : variant === 'sports' ? 2.175 : 2.125;
      this.traffic.push({
        mesh,
        laneOffset: LANE_OFFSETS[i % LANE_OFFSETS.length],
        z: -65 - i * 36,
        speedMs: baseSpeed,
        baseSpeedMs: baseSpeed,
        halfWidth,
        halfLength,
        knockVx: 0,
        knockVz: 0,
        knockOffX: 0,
        knockOffZ: 0,
        knockLat: 0,
        yawOffset: 0,
        yawVel: 0,
        passedNearMiss: false,
        hitCooldown: 0,
        active: false,
        cityAxis: i % 2 === 0 ? 'ns' : 'ew',
        cityStreet: CITY_STREET_CENTERS[i % CITY_STREET_CENTERS.length],
        cityDir,
        cityPos: -240 + ((i * 53) % 480),
        cityLaneOff,
        osmSegIdx: i,
        osmT: 0.2 + ((i * 0.19) % 0.6),
        osmDir: i % 2 === 0 ? 1 : -1,
      });
    }
    this.resetTrafficForMode(this.mode);

    this.applyGraphicsSettings();
    if (this.graphicsSettings.bloomEnabled && !this.isSoftwareGl) {
      renderer.compile(this.scene, this.camera);
    }

    window.addEventListener('resize', this.handleResize);

    this.updateCarTransform(0.016);
    this.updateCamera(1.0);
    this.emitHud(false);
    this.clock.start();
    this.tick();
  }

  private handleResize = (): void => {
    if (!this.renderer || !this.container) return;
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    if (this.composer) this.composer.setSize(width, height);
    if (this.bloomPass) this.bloomPass.resolution.set(width, height);
  };

  private isCityMode(): boolean {
    return this.mode === 'city_map' || this.mode === 'osm_map';
  }

  private getActiveFreeRoamWorld(): CityWorld | OsmWorld | null {
    if (this.mode === 'osm_map') return this.osmWorld;
    if (this.mode === 'city_map') return this.cityWorld;
    return null;
  }

  private profileForMode(mode: GameMode): RoadProfile {
    if (mode === 'highway') return 'straight';
    if (mode === 'drift_circuit') return 'drift_turns';
    return 'mixed';
  }

  private syncWorldVisibility(): void {
    const isCity = this.mode === 'city_map';
    const isOsm = this.mode === 'osm_map' && this.osmWorld !== null;
    const isFreeRoam = isCity || isOsm;
    this.world?.setVisible(!isFreeRoam);
    this.cityWorld?.setVisible(isCity);
    this.osmWorld?.setVisible(isOsm);
    if (!isFreeRoam) {
      setRoadProfileImmediate(this.profileForMode(this.mode));
      this.world?.invalidateSlots();
    }
  }

  private syncVelocityFromSpeedYaw(): void {
    this.velX = -Math.sin(this.carYaw) * this.speedMs;
    this.velZ = -Math.cos(this.carYaw) * this.speedMs;
    this.yawRate = 0;
    this.longAccel = 0;
    this.latAccel = 0;
    this.lateralVel = 0;
    this.driftAngle = 0;
  }

  private resetTrafficForMode(mode: GameMode): void {
    const isCity = mode === 'city_map';
    const isOsm = mode === 'osm_map';
    const osmSegs = this.osmWorld?.roadSegments ?? [];
    const usableOsmIndices: number[] = [];
    if (isOsm && this.osmWorld) {
      const spX = this.osmWorld.parsed.spawn.x;
      const spZ = this.osmWorld.parsed.spawn.z;
      for (let s = 0; s < osmSegs.length; s++) {
        const seg = osmSegs[s];
        if (seg.len < 14) continue;
        const midX = (seg.ax + seg.bx) * 0.5;
        const midZ = (seg.az + seg.bz) * 0.5;
        if (Math.hypot(midX - spX, midZ - spZ) >= 24) {
          usableOsmIndices.push(s);
        }
      }
      if (usableOsmIndices.length === 0) {
        for (let s = 0; s < osmSegs.length; s++) {
          if (osmSegs[s].len >= 12) usableOsmIndices.push(s);
        }
      }
    }

    const activeCount =
      mode === 'drift_circuit'
        ? 0
        : isOsm
          ? Math.min(24, usableOsmIndices.length)
          : mode === 'highway'
            ? 28
            : isCity
              ? 26
              : mode === 'endless'
                ? 22
                : 14; // drift_attack
    const spacing =
      mode === 'highway' ? 19 : mode === 'endless' ? 26 : mode === 'drift_attack' ? 38 : 32;
    this.traffic.forEach((tv, i) => {
      tv.active = i < activeCount;
      tv.mesh.visible = tv.active;
      tv.z = -70 - i * spacing;
      tv.laneOffset = LANE_OFFSETS[(i + (i % 2)) % LANE_OFFSETS.length];
      const baseSpeed = isOsm
        ? 12 + (i % 4) * 2.5
        : isCity
          ? 16 + (i % 4) * 3.5
          : mode === 'highway'
            ? 24 + (i % 5) * 4.5
            : 22 + (i % 4) * 4.5;
      tv.speedMs = baseSpeed;
      tv.baseSpeedMs = baseSpeed;
      tv.knockVx = 0;
      tv.knockVz = 0;
      tv.knockOffX = 0;
      tv.knockOffZ = 0;
      tv.knockLat = 0;
      tv.yawOffset = 0;
      tv.yawVel = 0;
      tv.passedNearMiss = false;
      tv.hitCooldown = 0;
      tv.cityAxis = i % 2 === 0 ? 'ns' : 'ew';
      tv.cityStreet = CITY_STREET_CENTERS[i % CITY_STREET_CENTERS.length];
      tv.cityDir = (i % 3 === 0 ? 1 : -1) as 1 | -1;
      let candidatePos = -245 + ((i * 61) % 490);
      if (isCity && Math.abs(tv.cityStreet - 55) < 12 && Math.abs(candidatePos - 165) < 28) {
        candidatePos -= 45;
      }
      tv.cityPos = candidatePos;
      // Map traffic cleanly onto the 7-lane Tokyo grid (CITY_SEVEN_LANES)
      tv.cityLaneOff =
        tv.cityDir === -1
          ? CITY_SEVEN_LANES[3 + (i % 4)]
          : CITY_SEVEN_LANES[i % 3];
      if (usableOsmIndices.length > 0) {
        tv.osmSegIdx = usableOsmIndices[(i * 7) % usableOsmIndices.length];
        tv.osmT = 0.2 + ((i * 0.23) % 0.6);
        tv.osmDir = i % 2 === 0 ? 1 : -1;
      }
    });
  }

  public previewModeOnMenu(mode: GameMode): void {
    if (this.status !== 'menu') return;
    if (mode === 'osm_map' && !this.osmWorld) return;
    this.mode = mode;
    this.syncWorldVisibility();
    if (mode === 'osm_map' && this.osmWorld) {
      this.cityX = this.osmWorld.parsed.spawn.x;
      this.cityZ = this.osmWorld.parsed.spawn.z;
      this.carYaw = this.osmWorld.parsed.spawn.yaw;
      this.speedMs = 0;
      this.impactVx = 0;
      this.impactVz = 0;
      this.wallCoolTimer = 0;
      this.cityWallContactTimer = 0;
      this.curbY = 0;
      this.crashPitch = 0;
      this.crashRoll = 0;
      this.wasOnSidewalk = false;
      this.syncVelocityFromSpeedYaw();
      this.resetTrafficForMode(mode);
    } else if (mode === 'city_map') {
      this.cityX = 55;
      this.cityZ = 165;
      this.cityDemoWaypoint = 0;
      this.carYaw = 0;
      this.speedMs = 22;
      this.impactVx = 0;
      this.impactVz = 0;
      this.wallCoolTimer = 0;
      this.cityWallContactTimer = 0;
      this.curbY = 0;
      this.crashPitch = 0;
      this.crashRoll = 0;
      this.wasOnSidewalk = false;
      this.syncVelocityFromSpeedYaw();
      this.resetTrafficForMode(mode);
    } else {
      this.carYaw = getRoadYaw(this.carZ);
      this.speedMs = 32;
      this.impactVx = 0;
      this.impactVz = 0;
      this.wallCoolTimer = 0;
      this.cityWallContactTimer = 0;
      this.curbY = 0;
      this.crashPitch = 0;
      this.crashRoll = 0;
      this.wasOnSidewalk = false;
      this.syncVelocityFromSpeedYaw();
      this.resetTrafficForMode(mode);
    }
    this.updateCarTransform(0.016);
    this.updateCamera(1.0);
    if (mode === 'osm_map' && this.osmWorld && this.heroCar) {
      this.camera.updateMatrixWorld();
      this.osmWorld.updateLabels(this.camera, this.heroCar.root.position);
    }
  }

  public startGame(mode: GameMode): void {
    const resolvedMode: GameMode = mode === 'osm_map' && !this.osmWorld ? 'city_map' : mode;
    this.audio.init();
    this.mode = resolvedMode;
    this.status = 'playing';
    this.photoMode = false;
    this.score = 0;
    this.activeDriftPoints = 0;
    this.combo = 1;
    this.driftGraceTimer = 0;
    this.timeLeft = 90;
    this.distanceMeters = 0;
    this.nearMissCount = 0;
    this.nitro = 100;
    this.carZ = 0;
    if (resolvedMode === 'osm_map' && this.osmWorld) {
      this.cityX = this.osmWorld.parsed.spawn.x;
      this.cityZ = this.osmWorld.parsed.spawn.z;
    } else {
      this.cityX = 55;
      this.cityZ = 165;
    }
    this.cityDemoWaypoint = 0;
    this.speedMs = resolvedMode === 'highway' ? 38 : this.isCityMode() ? 22 : 28;
    this.impactVx = 0;
    this.impactVz = 0;
    this.wallCoolTimer = 0;
    this.cityWallContactTimer = 0;
    this.curbY = 0;
    this.crashPitch = 0;
    this.crashRoll = 0;
    this.wasOnSidewalk = false;
    this.lateralOffset = 0;
    this.activeZoneId = -1;
    this.zoneDriftAccum = 0;
    this.lastTollId = -1;
    this.lastForkId = -1;

    this.syncWorldVisibility();
    this.carYaw =
      resolvedMode === 'osm_map' && this.osmWorld
        ? this.osmWorld.parsed.spawn.yaw
        : resolvedMode === 'city_map'
          ? 0
          : getRoadYaw(this.carZ);
    this.steerSmooth = 0;
    this.steerVisual = 0;
    this.syncVelocityFromSpeedYaw();
    if (resolvedMode === 'city_map') {
      this.cityWorld?.advanceCheckpoint(this.cityX, this.cityZ);
    } else if (resolvedMode === 'osm_map') {
      this.osmWorld?.advanceCheckpoint(this.cityX, this.cityZ);
    }

    const bannerMap: Record<GameMode, string> = {
      drift_attack: 'DRIFT ATTACK 90S',
      endless: 'ENDLESS EXPRESSWAY',
      highway: 'WANGAN HIGHWAY DRAG',
      drift_circuit: 'TOUGE DRIFT CIRCUIT',
      city_map: 'TOKYO CITY FREE-ROAM',
      osm_map: this.osmWorld ? `OSM: ${this.osmWorld.parsed.name.toUpperCase()}` : 'CUSTOM OSM MAP',
    };
    this.eventBanner = bannerMap[resolvedMode];
    this.eventBannerTone = resolvedMode === 'highway' ? 'cyan' : 'magenta';
    this.eventBannerTimer = 1.6;

    this.resetTrafficForMode(resolvedMode);

    this.updateCarTransform(0.016);
    this.updateCamera(1.0);
    if (resolvedMode === 'osm_map' && this.osmWorld && this.heroCar) {
      this.camera.updateMatrixWorld();
      this.osmWorld.updateLabels(this.camera, this.heroCar.root.position);
    }
    this.emitHud(false);
  }

  public togglePause(): void {
    if (this.photoMode) {
      this.setPhotoMode(false);
      return;
    }
    if (this.status === 'playing') {
      this.status = 'paused';
    } else if (this.status === 'paused') {
      this.status = 'playing';
      this.clock.getDelta();
    }
    this.emitHud(false);
  }

  public returnToMenu(): void {
    this.photoMode = false;
    this.status = 'menu';
    this.activeDriftPoints = 0;
    this.combo = 1;
    this.eventBanner = null;
    this.carZ = 0;
    if (this.mode === 'osm_map' && this.osmWorld) {
      this.cityX = this.osmWorld.parsed.spawn.x;
      this.cityZ = this.osmWorld.parsed.spawn.z;
    } else {
      this.cityX = 55;
      this.cityZ = 165;
    }
    this.cityDemoWaypoint = 0;
    this.syncWorldVisibility();
    this.carYaw =
      this.mode === 'osm_map' && this.osmWorld
        ? this.osmWorld.parsed.spawn.yaw
        : this.isCityMode()
          ? 0
          : getRoadYaw(0);
    this.steerSmooth = 0;
    this.steerVisual = 0;
    this.speedMs = this.mode === 'osm_map' ? 0 : this.isCityMode() ? 22 : 32;
    this.impactVx = 0;
    this.impactVz = 0;
    this.wallCoolTimer = 0;
    this.cityWallContactTimer = 0;
    this.curbY = 0;
    this.crashPitch = 0;
    this.crashRoll = 0;
    this.wasOnSidewalk = false;
    this.syncVelocityFromSpeedYaw();
    this.resetTrafficForMode(this.mode);
    this.updateCarTransform(0.016);
    this.updateCamera(1.0);
    if (this.mode === 'osm_map' && this.osmWorld && this.heroCar) {
      this.camera.updateMatrixWorld();
      this.osmWorld.updateLabels(this.camera, this.heroCar.root.position);
    }
    this.emitHud(false);
  }

  public getStatus(): GameStatus {
    return this.status;
  }

  public setPhotoMode(enabled: boolean): void {
    this.photoMode = enabled;
    if (enabled) {
      this.photoYaw = this.carYaw + this.driftAngle + Math.PI * 0.82;
      this.photoPitch = 0.18;
      this.photoZoom = 5.4;
      this.photoRoll = 0;
      this.photoFov = 54;
      this.updatePhotoCamera();
    } else {
      this.camera.rotation.z = 0;
      this.clock.getDelta();
    }
    this.emitHud(false);
  }

  public orbitPhotoCamera(deltaYaw: number, deltaPitch: number): void {
    this.photoYaw += deltaYaw;
    this.photoPitch = THREE.MathUtils.clamp(this.photoPitch + deltaPitch, 0.04, 1.15);
  }

  public adjustPhotoSettings(zoom?: number, roll?: number, fov?: number): void {
    if (zoom !== undefined) this.photoZoom = THREE.MathUtils.clamp(zoom, 3.2, 11);
    if (roll !== undefined) this.photoRoll = THREE.MathUtils.clamp(roll, -0.35, 0.35);
    if (fov !== undefined) this.photoFov = THREE.MathUtils.clamp(fov, 32, 90);
  }

  public captureSnapshotDataUrl(): string | null {
    if (!this.renderer) return null;
    if (this.isSoftwareGl || !this.composer) {
      this.renderer.render(this.scene, this.camera);
    } else {
      this.composer.render();
    }
    return this.renderer.domElement.toDataURL('image/png');
  }

  public buyUpgrade(key: keyof UpgradeLevels): boolean {
    const level = this.upgrades[key];
    if (level >= 3) return false;
    const cost = UPGRADE_COSTS[level];
    if (this.careerPoints < cost) return false;
    this.careerPoints -= cost;
    this.upgrades = { ...this.upgrades, [key]: level + 1 };
    localStorage.setItem(STORAGE_CAREER_PTS, String(Math.round(this.careerPoints)));
    this.persistCustomization();
    this.emitHud(false);
    return true;
  }

  public setCarModel(modelId: CarModelId): void {
    const spec = CAR_MODELS.find((m) => m.id === modelId);
    if (!spec || this.careerPoints < spec.unlockPoints) return;
    if (this.currentModelSpec.id === modelId) return;

    this.currentModelSpec = spec;
    if (this.heroCar) {
      const prevPos = this.heroCar.root.position.clone();
      const prevRotY = this.heroCar.root.rotation.y;
      this.scene.remove(this.heroCar.root);
      this.heroCar.dispose();

      this.heroCar = buildHeroCar(
        spec.id,
        this.currentPaint,
        this.currentWheel,
        this.currentUnderglow.hex,
        this.currentPlate,
        this.maxAniso,
        this.currentAeroKit
      );
      this.heroCar.root.position.copy(prevPos);
      this.heroCar.root.rotation.y = prevRotY;
      this.scene.add(this.heroCar.root);
    }
    this.persistCustomization();
  }

  public setPaintPreset(preset: CarPaintPreset): void {
    this.currentPaint = preset;
    this.heroCar?.setPaintPreset(preset);
    this.persistCustomization();
  }

  public setWheelPreset(preset: WheelPreset): void {
    this.currentWheel = preset;
    this.heroCar?.setWheelPreset(preset);
    this.persistCustomization();
  }

  public setUnderglowPreset(preset: UnderglowPreset): void {
    this.currentUnderglow = preset;
    this.heroCar?.setUnderglow(preset.hex);
    this.persistCustomization();
  }

  public setAeroKit(kit: AeroKitId): void {
    this.currentAeroKit = kit;
    this.heroCar?.setAeroKit(kit);
    this.persistCustomization();
  }

  public setSmokePreset(presetId: DriftSmokePresetId): void {
    this.currentSmokePreset = presetId;
    this.particles?.setSmokePreset(presetId);
    this.persistCustomization();
  }

  public setPlateText(text: string): void {
    this.currentPlate = text.slice(0, 8) || 'せ 149';
    this.heroCar?.setPlateText(this.currentPlate);
    this.persistCustomization();
  }

  public cycleCameraView(): CameraView {
    const order: CameraView[] = ['dynamic_hero', 'hero_chase', 'wide_drift', 'hood'];
    const nextIdx = (order.indexOf(this.cameraView) + 1) % order.length;
    this.cameraView = order[nextIdx];
    return this.cameraView;
  }

  public unlockAudio(): void {
    this.audio.init();
  }

  public toggleMute(): boolean {
    this.audio.init();
    const next = !this.audio.isMuted();
    this.audio.setMuted(next);
    return next;
  }

  private triggerBanner(text: string, tone: 'cyan' | 'magenta' | 'amber', duration = 1.4): void {
    this.eventBanner = text;
    this.eventBannerTone = tone;
    this.eventBannerTimer = duration;
  }

  private addScore(points: number): void {
    const rounded = Math.round(points);
    if (rounded <= 0) return;
    this.score += rounded;
    this.careerPoints += rounded;
    localStorage.setItem(STORAGE_CAREER_PTS, String(Math.round(this.careerPoints)));
    this.saveBestScore();
  }

  private bankDriftPoints(): void {
    if (this.activeDriftPoints >= 50) {
      const gained = Math.round(this.activeDriftPoints * this.combo);
      this.addScore(gained);
      if (gained >= 1000 && this.particles && this.heroCar) {
        _vec3A.copy(this.heroCar.root.position);
        _vec3A.y += 0.14;
        this.particles.emitShockRing(_vec3A, gained >= 2800 ? 6.2 : 4.6);
      }
      if (gained >= 1200) {
        this.triggerBanner(`DRIFT +${gained.toLocaleString()}`, 'magenta', 1.3);
      }
      this.audio.playChime('bank');
    }
    this.activeDriftPoints = 0;
    this.combo = 1;
  }

  private saveBestScore(): void {
    if (this.score > this.bestScores[this.mode]) {
      this.bestScores = { ...this.bestScores, [this.mode]: Math.round(this.score) };
      localStorage.setItem(STORAGE_BEST_SCORES, JSON.stringify(this.bestScores));
    }
  }

  private stepSimulation(dt: number, elapsed: number): void {
    if (this.photoMode) {
      this.updatePhotoCamera();
      if (this.mode === 'osm_map' && this.osmWorld && this.heroCar) {
        this.camera.updateMatrixWorld();
        this.osmWorld.updateLabels(this.camera, this.heroCar.root.position);
      }
      this.audio.update(dt, 0, 0, false, false, false);
      return;
    }

    if (this.eventBannerTimer > 0) {
      this.eventBannerTimer -= dt;
      if (this.eventBannerTimer <= 0) this.eventBanner = null;
    }
    this.shakeIntensity = THREE.MathUtils.damp(this.shakeIntensity, 0, 8, dt);

    if (this.status === 'paused' || this.status === 'gameover') {
      this.audio.update(dt, 0, 0, false, false, false);
      return;
    }

    let throttle = this.controls.throttle;
    let brake = this.controls.brake;
    let left = this.controls.left;
    let right = this.controls.right;
    let handbrake = this.controls.handbrake;
    let wantNitro = this.controls.nitro;

    if (this.status === 'menu') {
      throttle = true;
      brake = false;
      wantNitro = false;
      if (this.mode === 'osm_map' && this.osmWorld) {
        throttle = false;
        brake = false;
        left = false;
        right = false;
        handbrake = false;
        this.speedMs = 0;
        this.velX = 0;
        this.velZ = 0;
        this.yawRate = 0;
      } else if (this.mode === 'city_map') {
        const loopWaypoints: Array<[number, number]> = [
          [55, -165],
          [-165, -165],
          [-165, 165],
          [55, 165],
        ];
        const [wx, wz] = loopWaypoints[this.cityDemoWaypoint % loopWaypoints.length];
        const distWp = Math.hypot(wx - this.cityX, wz - this.cityZ);
        if (distWp < 28) {
          this.cityDemoWaypoint = (this.cityDemoWaypoint + 1) % loopWaypoints.length;
        }
        const desiredYaw = Math.atan2(-(wx - this.cityX), -(wz - this.cityZ));
        const yawErr = wrapAngle(desiredYaw - this.carYaw);
        left = yawErr > 0.04;
        right = yawErr < -0.04;
        handbrake = Math.abs(yawErr) > 0.34;
        throttle = distWp > 18 && Math.abs(yawErr) < 1.1;
      } else {
        const targetDemoLat = Math.sin(elapsed * 0.55) * 3.4;
        const lookAheadYaw = getRoadYaw(this.carZ - 18);
        const desiredYaw = lookAheadYaw + (this.lateralOffset - targetDemoLat) * 0.075;
        const yawErr = wrapAngle(desiredYaw - this.carYaw);
        left = yawErr > 0.03;
        right = yawErr < -0.03;
        handbrake = Math.abs(yawErr) > 0.16 && this.mode !== 'highway';
      }
    }

    if (this.status === 'playing' && this.mode === 'drift_attack') {
      this.timeLeft = Math.max(0, this.timeLeft - dt);
      if (this.timeLeft <= 0) {
        this.bankDriftPoints();
        this.status = 'gameover';
        this.saveBestScore();
        this.emitHud(false);
        return;
      }
    }

    if (this.wallCoolTimer > 0) this.wallCoolTimer -= dt;
    if (this.cityWallContactTimer > 0) this.cityWallContactTimer -= dt;
    if (this.backfireTimer > 0) this.backfireTimer = Math.max(0, this.backfireTimer - dt);
    if (this.driftRingCooldown > 0) this.driftRingCooldown = Math.max(0, this.driftRingCooldown - dt);
    this.impactVx = THREE.MathUtils.damp(this.impactVx, 0, 10.5, dt);
    this.impactVz = THREE.MathUtils.damp(this.impactVz, 0, 10.5, dt);

    // Simcade powertrain, tire slip, weight transfer & steering physics
    const fx0 = -Math.sin(this.carYaw);
    const fz0 = -Math.cos(this.carYaw);
    const rx0 = Math.cos(this.carYaw);
    const rz0 = -Math.sin(this.carYaw);

    let fwdSpeed = this.velX * fx0 + this.velZ * fz0;
    let latSpeed = this.velX * rx0 + this.velZ * rz0;
    const absFwd = Math.abs(fwdSpeed);

    const nitroDrainMult = 1 - this.upgrades.nitro * 0.14;
    const nitroGainMult = 1 + this.upgrades.nitro * 0.22;
    this.isBoosting = wantNitro && this.nitro > 2 && fwdSpeed > 10;
    if (this.isBoosting) {
      this.nitro = Math.max(0, this.nitro - 27 * nitroDrainMult * dt);
    }

    const turboTopBonus = this.upgrades.turbo * 4.5 + (this.mode === 'highway' ? 11 : 0);
    const turboAccelMult = 1 + this.upgrades.turbo * 0.08;
    const baseTopSpeed = this.currentModelSpec.topSpeedMs + turboTopBonus;
    const topSpeed = this.isBoosting ? baseTopSpeed + 18 : baseTopSpeed;
    const minReverseMs = this.isCityMode() ? -14 : -8;

    // 6-speed gearbox & torque curve
    const gearBands = [0, 0.18, 0.35, 0.53, 0.71, 0.87, 1.06];
    let gearIdx = 1;
    if (fwdSpeed < -0.5) {
      gearIdx = 0;
      this.currentRpmRatio = THREE.MathUtils.clamp(0.24 + (absFwd / 14) * 0.7, 0.2, 0.96);
    } else {
      const speedNorm = absFwd / Math.max(40, baseTopSpeed);
      for (let g = 1; g <= 6; g++) {
        if (speedNorm <= gearBands[g] || g === 6) {
          gearIdx = g;
          const low = gearBands[g - 1];
          const high = gearBands[g];
          const bandPct = THREE.MathUtils.clamp((speedNorm - low) / Math.max(0.05, high - low), 0, 1);
          this.currentRpmRatio = THREE.MathUtils.clamp(
            0.28 + bandPct * 0.67 + (this.isBoosting ? 0.08 : 0),
            0.16,
            1.0
          );
          break;
        }
      }
    }
    if ((this.isBoosting && !this.wasBoosting) || (gearIdx > this.prevGear && throttle && fwdSpeed > 18)) {
      this.backfireTimer = 0.16;
      this.audio.playBackfire();
    }
    if (this.prevThrottle && !throttle && (this.currentRpmRatio > 0.58 || this.wasBoosting)) {
      this.audio.playBlowOff(this.wasBoosting ? 1.4 : 1.0);
    }
    this.prevThrottle = !!throttle;
    if (this.isBoosting && !this.wasBoosting && this.particles && this.heroCar) {
      this.heroCar.root.updateMatrixWorld();
      _vec3A.set(0, 0.35, 2.25).applyMatrix4(this.heroCar.root.matrixWorld);
      this.particles.emitShockRing(_vec3A, 4.4, '#22d3ee');
    }
    this.wasBoosting = this.isBoosting;
    this.prevGear = gearIdx;
    this.currentGear = gearIdx;

    const targetHeat = brake && absFwd > 4 ? 1 : 0;
    this.brakeHeat = THREE.MathUtils.damp(this.brakeHeat, targetHeat, brake ? 8.5 : 2.6, dt);
    this.heroCar?.setBrakeHeat(this.brakeHeat);

    const gearTorqueTable = [1.35, 1.54, 1.30, 1.14, 1.0, 0.90, 0.82];
    const gearTorque = gearTorqueTable[gearIdx] ?? 0.85;
    const prevFwdSpeed = fwdSpeed;
    const prevLatSpeed = latSpeed;

    let aFwd = 0;
    if (throttle) {
      if (fwdSpeed < -0.5) {
        aFwd = 46;
      } else {
        const peakDrive = (this.isBoosting ? 35 : 20.5) * this.currentModelSpec.accelBonus * turboAccelMult;
        const driveAccel = peakDrive * gearTorque;
        const steadyDrag = (peakDrive * 0.82) / (topSpeed * topSpeed);
        aFwd = driveAccel - steadyDrag * fwdSpeed * absFwd - 0.55;
      }
    } else if (brake) {
      if (fwdSpeed > 0.6) {
        aFwd = -45;
      } else if (fwdSpeed > minReverseMs) {
        aFwd = -17;
      }
    } else {
      if (!this.isCityMode() && fwdSpeed < 12 && fwdSpeed >= 0) {
        aFwd = 6.0;
      } else {
        aFwd =
          (absFwd > 0.2 ? -Math.sign(fwdSpeed) * 2.1 : -fwdSpeed * 5.0) -
          0.0022 * fwdSpeed * absFwd;
      }
    }

    // Weight transfer & weather tire grip
    const surfaceGrip =
      this.currentWeather === 'midnight_rain'
        ? 0.86
        : this.currentWeather === 'dawn_horizon'
          ? 0.96
          : 1.0;
    const grip =
      this.currentModelSpec.driftGrip * (1 + this.upgrades.suspension * 0.08) * surfaceGrip;
    const weightLoadFront = THREE.MathUtils.clamp(1.0 - aFwd * 0.0085, 0.78, 1.28);

    const rawAnalog = this.controls.steerAnalog;
    const steerInput =
      this.status === 'playing' && rawAnalog !== null && rawAnalog !== undefined
        ? THREE.MathUtils.clamp(rawAnalog, -1, 1)
        : (left ? -1 : 0) + (right ? 1 : 0);
    this.steerSmooth = THREE.MathUtils.damp(
      this.steerSmooth,
      steerInput,
      steerInput !== 0 ? 10.5 : 15.0,
      dt
    );

    const revSign = fwdSpeed < -0.5 ? -1 : 1;
    const pinnedSteerBoost = this.cityWallContactTimer > 0 && Math.abs(steerInput) > 0 ? 0.65 : 0.25;
    const speedTurnScale =
      absFwd < 0.8
        ? pinnedSteerBoost * 0.7
        : THREE.MathUtils.clamp(absFwd / 6.5, pinnedSteerBoost, 1.0);

    const speedTotal = Math.hypot(fwdSpeed, latSpeed);
    const rawSlip = speedTotal > 2.2 ? Math.atan2(latSpeed, Math.max(2.0, absFwd)) : 0;
    const handbrakeSlide = handbrake && fwdSpeed > 10;
    const isPowerSlide =
      Math.abs(rawSlip) > 0.14 && fwdSpeed > 15 && (throttle || Math.abs(steerInput) > 0);

    const highSpeedLockScale = 1 / (1 + absFwd * 0.0095);
    const baseSteerYaw =
      -this.steerSmooth *
      revSign *
      (1.36 + Math.min(absFwd, 26) * 0.015) *
      highSpeedLockScale *
      grip *
      weightLoadFront *
      speedTurnScale;

    // Simcade drift yaw authority + natural counter-steer self-alignment
    const driftBoost = handbrakeSlide ? 1.48 : isPowerSlide ? 1.22 : 1.0;
    const selfAlignTorque =
      Math.abs(rawSlip) > 0.12 && !handbrakeSlide
        ? -rawSlip * (Math.abs(steerInput) < 0.1 ? 1.85 : 0.48) * grip
        : 0;
    const targetYawRate = baseSteerYaw * driftBoost + selfAlignTorque;

    this.yawRate = THREE.MathUtils.damp(this.yawRate, targetYawRate, handbrakeSlide ? 9.5 : 13.5, dt);
    this.carYaw = wrapAngle(this.carYaw + this.yawRate * dt);

    // Reproject world velocity into updated car heading (creates real lateral slip on turn-in)
    const fx = -Math.sin(this.carYaw);
    const fz = -Math.cos(this.carYaw);
    const rx = Math.cos(this.carYaw);
    const rz = -Math.sin(this.carYaw);

    const carriedFwd = this.velX * fx + this.velZ * fz;
    const carriedLat = this.velX * rx + this.velZ * rz;

    fwdSpeed = THREE.MathUtils.clamp(carriedFwd + aFwd * dt, minReverseMs, topSpeed + 6);
    latSpeed = carriedLat;

    // Lateral tire grip friction (drops smoothly on handbrake / throttle oversteer, recovers on hookup)
    const activeCornerSlip = Math.abs(Math.atan2(latSpeed, Math.max(2.5, Math.abs(fwdSpeed))));
    const latGripCoeff = handbrakeSlide
      ? 1.75 * grip
      : activeCornerSlip > 0.16 && (throttle || handbrake)
        ? 2.65 * grip
        : 7.4 * grip;

    latSpeed *= Math.exp(-latGripCoeff * dt);
    const maxLat = Math.max(3.2, Math.abs(fwdSpeed) * 1.05);
    latSpeed = THREE.MathUtils.clamp(latSpeed, -maxLat, maxLat);

    // Subtle real tire scrub drag when drifting hard (not during nitro)
    if (activeCornerSlip > 0.18 && fwdSpeed > 8 && !this.isBoosting) {
      fwdSpeed *= Math.exp(-activeCornerSlip * 0.24 * dt);
    }
    if (speedTotal < 0.35 && !throttle && !brake) {
      fwdSpeed = 0;
      latSpeed = 0;
    }

    this.velX = fx * fwdSpeed + rx * latSpeed;
    this.velZ = fz * fwdSpeed + rz * latSpeed;
    this.speedMs = fwdSpeed;

    this.longAccel = THREE.MathUtils.damp(this.longAccel, (fwdSpeed - prevFwdSpeed) / Math.max(0.005, dt), 10, dt);
    this.latAccel = THREE.MathUtils.damp(this.latAccel, (latSpeed - prevLatSpeed) / Math.max(0.005, dt) + this.yawRate * fwdSpeed, 10, dt);

    const velYaw = Math.hypot(this.velX, this.velZ) > 2.5 ? Math.atan2(-this.velX, -this.velZ) : this.carYaw;
    const rawSlipSigned =
      fwdSpeed > 2.5 ? THREE.MathUtils.clamp(wrapAngle(this.carYaw - velYaw), -0.92, 0.92) : 0;
    this.driftAngle = THREE.MathUtils.damp(this.driftAngle, rawSlipSigned, 12, dt);

    this.steerVisual = THREE.MathUtils.damp(this.steerVisual, -steerInput * 0.42, 12, dt);

    const absDrift = Math.abs(this.driftAngle);
    const isDrifting = absDrift > 0.18 && this.speedMs > 16;

    this.crashPitch = THREE.MathUtils.damp(this.crashPitch, 0, 11, dt);
    this.crashRoll = THREE.MathUtils.damp(this.crashRoll, 0, 11, dt);

    const freeRoamWorld = this.getActiveFreeRoamWorld();
    if (this.isCityMode() && freeRoamWorld) {
      const totalVx = this.velX + this.impactVx;
      const totalVz = this.velZ + this.impactVz;

      this.cityX += totalVx * dt;
      this.cityZ += totalVz * dt;
      this.distanceMeters += Math.hypot(this.velX, this.velZ) * dt;

      const res = freeRoamWorld.resolveCarCollision(this.cityX, this.cityZ, this.carYaw);
      this.cityX = res.x;
      this.cityZ = res.z;

      if (res.hit) {
        this.cityWallNormalX = res.normalX;
        this.cityWallNormalZ = res.normalZ;
        this.cityWallContactTimer = 0.16;

        const vn = totalVx * res.normalX + totalVz * res.normalZ;
        if (vn < -0.15) {
          const approach = -vn;
          const totalSpeed = Math.max(Math.hypot(totalVx, totalVz), 0.1);
          const impactRatio = THREE.MathUtils.clamp(approach / totalSpeed, 0, 1);

          const vtX = totalVx - vn * res.normalX;
          const vtZ = totalVz - vn * res.normalZ;
          const tangentSpeed = Math.hypot(vtX, vtZ);
          const tanRetain = 1 - (0.06 + 0.24 * impactRatio);
          const rebound =
            approach > 10 ? Math.min(4.0, approach * 0.22) : Math.min(1.4, approach * 0.08);

          const postVx = vtX * tanRetain + res.normalX * rebound;
          const postVz = vtZ * tanRetain + res.normalZ * rebound;

          // Smooth rotational deflection via yawRate (lever torque + gentle wall-parallel steer)
          let yawTorque = THREE.MathUtils.clamp(res.leverTorque, -1.2, 1.2) * Math.min(2.8, approach * 0.16);
          if (tangentSpeed > 1.2 && impactRatio < 0.85) {
            const slideYaw = Math.atan2(-vtX, -vtZ);
            const yawDiff = wrapAngle(slideYaw - this.carYaw);
            yawTorque += THREE.MathUtils.clamp(yawDiff, -0.7, 0.7) * (1.2 + impactRatio * 1.4);
          }
          this.yawRate = THREE.MathUtils.clamp(this.yawRate * 0.4 + yawTorque, -4.5, 4.5);

          this.velX = postVx;
          this.velZ = postVz;
          this.impactVx = 0;
          this.impactVz = 0;
          this.speedMs = postVx * fx + postVz * fz;
          if (Math.hypot(this.velX, this.velZ) < 0.5 && impactRatio > 0.78) {
            this.speedMs = 0;
            this.velX = 0;
            this.velZ = 0;
          }

          if (this.status === 'playing' && approach > 5.5 && this.wallCoolTimer <= 0) {
            this.wallCoolTimer = 0.26;
            this.shakeIntensity = Math.min(0.52, 0.09 + approach * 0.014);
            const frontHit = fx * res.normalX + fz * res.normalZ;
            const sideHit = rx * res.normalX + rz * res.normalZ;
            this.crashPitch += frontHit * Math.min(0.09, approach * 0.0028);
            this.crashRoll += sideHit * Math.min(0.11, approach * 0.0034);

            if (this.particles && this.heroCar) {
              _vec3A.copy(this.heroCar.root.position);
              _vec3A.x -= res.normalX * 0.95;
              _vec3A.z -= res.normalZ * 0.95;
              _vec3A.y += 0.42;
              this.particles.emitSparks(
                _vec3A,
                _vec3C.set(vtX * 0.35, 0, vtZ * 0.35),
                approach > 16 ? 10 : 5
              );
            }
            if (approach > 10) {
              this.audio.playChime('crash');
            }
            if (this.activeDriftPoints > 0 && approach > 15 && impactRatio > 0.52) {
              this.activeDriftPoints = 0;
              this.combo = 1;
              this.triggerBanner('WALL IMPACT', 'amber', 0.9);
            }
          }
        }
      }

      const onSidewalk = freeRoamWorld.isOnSidewalk(this.cityX, this.cityZ);
      if (onSidewalk !== this.wasOnSidewalk) {
        this.wasOnSidewalk = onSidewalk;
        if (Math.abs(this.speedMs) > 10) {
          this.curbY += onSidewalk ? 0.07 : -0.05;
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.07);
        }
      }
      this.curbY = THREE.MathUtils.damp(this.curbY, onSidewalk ? 0.14 : 0, 18, dt);

      this.currentZone = 'city';

      if (this.status === 'playing') {
        const cpDist = Math.hypot(
          this.cityX - freeRoamWorld.checkpointPos.x,
          this.cityZ - freeRoamWorld.checkpointPos.z
        );
        if (cpDist < 12.0) {
          const cpBonus = isDrifting ? 2500 : 1500;
          this.addScore(cpBonus);
          this.nitro = Math.min(100, this.nitro + 30);
          this.triggerBanner(
            isDrifting ? `DRIFT CHECKPOINT +${cpBonus.toLocaleString()}` : `CHECKPOINT +${cpBonus.toLocaleString()}`,
            isDrifting ? 'magenta' : 'cyan',
            1.4
          );
          this.audio.playCheckpoint();
          freeRoamWorld.advanceCheckpoint(this.cityX, this.cityZ);
        }

        if (isDrifting) {
          this.driftGraceTimer = 0.75;
          const rate = (absDrift * 155 + this.speedMs * 2.5) * dt;
          this.activeDriftPoints += rate;
          const prevCombo = this.combo;
          this.combo = Math.min(5, 1 + Math.floor(this.activeDriftPoints / 420));
          if (this.combo > prevCombo) {
            this.audio.playComboUp(this.combo);
          }
          this.nitro = Math.min(100, this.nitro + absDrift * 14 * nitroGainMult * dt);
        } else if (this.activeDriftPoints > 0) {
          this.driftGraceTimer -= dt;
          if (this.driftGraceTimer <= 0) {
            this.bankDriftPoints();
          }
        }

        const passivePts = Math.max(0, this.speedMs) * dt * 0.65;
        this.score += passivePts;
        this.careerPoints += passivePts;
      }

      this.updateCarTransform(dt, brake, isDrifting, absDrift);
      if (this.mode === 'osm_map') {
        this.updateOsmTraffic(dt);
      } else {
        this.updateCityTraffic(dt);
      }
    } else {
      const roadYaw = getRoadYaw(this.carZ);
      let relHeading = wrapAngle(this.carYaw - roadYaw);
      if (Math.abs(relHeading) > 1.2) {
        relHeading = Math.sign(relHeading) * 1.2;
        this.carYaw = wrapAngle(roadYaw + relHeading);
      }

      const rfx = -Math.sin(roadYaw);
      const rfz = -Math.cos(roadYaw);
      const rrx = Math.cos(roadYaw);
      const rrz = -Math.sin(roadYaw);

      let forwardSpeed = this.velX * rfx + this.velZ * rfz;
      this.lateralVel = this.velX * rrx + this.velZ * rrz;

      const arcScale = Math.hypot(getRoadSlopeDXDZ(this.carZ), 1);
      this.carZ -= (forwardSpeed / arcScale) * dt;
      this.distanceMeters += Math.hypot(this.velX, this.velZ) * dt;
      this.lateralOffset += this.lateralVel * dt;

      const wallHalf = DRIVABLE_HALF_WIDTH - 0.25;
      if (Math.abs(this.lateralOffset) > wallHalf) {
        const wallSign = Math.sign(this.lateralOffset);
        this.lateralOffset = wallSign * wallHalf;
        const wallRoadYaw = getRoadYaw(this.carZ);
        const wallRel = wrapAngle(this.carYaw - wallRoadYaw);
        const intoWall = this.lateralVel * wallSign > 0.15;

        if (intoWall) {
          const approach = Math.abs(this.lateralVel);
          const impactRatio = THREE.MathUtils.clamp(approach / Math.max(8, Math.hypot(forwardSpeed, approach)), 0, 1);

          forwardSpeed *= 1 - THREE.MathUtils.clamp(impactRatio * 0.26, 0.02, 0.26);
          if (Math.abs(forwardSpeed) < 0.8) forwardSpeed = 0;
          const bouncedLat = -wallSign * Math.min(3.4, Math.max(0.6, approach * 0.22));

          // Gentle heading alignment without abrupt snapping + smooth yawRate rebound
          const softenedRel = wallRel * (1 - THREE.MathUtils.clamp(impactRatio * 0.45, 0.08, 0.4));
          this.carYaw = wrapAngle(wallRoadYaw + softenedRel);
          this.yawRate = THREE.MathUtils.clamp(
            this.yawRate * 0.35 - wallSign * Math.min(2.2, approach * 0.16),
            -4.0,
            4.0
          );

          const wFx = -Math.sin(wallRoadYaw);
          const wFz = -Math.cos(wallRoadYaw);
          const wRx = Math.cos(wallRoadYaw);
          const wRz = -Math.sin(wallRoadYaw);
          this.velX = wFx * forwardSpeed + wRx * bouncedLat;
          this.velZ = wFz * forwardSpeed + wRz * bouncedLat;
          this.lateralVel = bouncedLat;
          this.speedMs = forwardSpeed;

          if (this.status === 'playing' && approach > 2.2 && this.wallCoolTimer <= 0) {
            this.wallCoolTimer = 0.24;
            this.shakeIntensity = Math.min(0.42, 0.08 + impactRatio * 0.3);
            this.crashRoll += -wallSign * Math.min(0.09, approach * 0.004);
            if (this.particles && this.heroCar) {
              _vec3A.copy(this.heroCar.root.position);
              _vec3A.x += wRx * wallSign * 0.92;
              _vec3A.z += wRz * wallSign * 0.92;
              _vec3A.y += 0.42;
              this.particles.emitSparks(_vec3A, _vec3C.set(this.velX * 0.5, 0, this.velZ * 0.5), 6);
            }
            if (approach > 10) {
              this.audio.playChime('crash');
            }
            if (this.activeDriftPoints > 0 && approach > 13 && impactRatio > 0.48) {
              this.activeDriftPoints = 0;
              this.combo = 1;
              this.triggerBanner('WALL SCRAPE', 'amber', 0.9);
            }
          }
        }
      }

      this.currentZone = getSceneryZoneAtZ(this.carZ);
      const dzInfo = getDriftZoneInfoAtZ(this.carZ);

      if (this.status === 'playing') {
        const forkId = getForkSlotAtZ(this.carZ);
        if (forkId !== -1 && forkId !== this.lastForkId) {
          this.lastForkId = forkId;
          const chooseWangan = this.lateralOffset < 0;
          const nextProf: RoadProfile = chooseWangan ? 'wangan_fork' : 'c1_fork';
          startForkTransition(nextProf, this.carZ - 6);
          this.world?.invalidateSlots();
          this.addScore(1000);
          if (chooseWangan) {
            this.nitro = Math.min(100, this.nitro + 35);
            this.triggerBanner('WANGAN EXPRESS +1,000', 'cyan', 1.6);
          } else {
            this.triggerBanner('C1 DRIFT LOOP +1,000', 'magenta', 1.6);
          }
          this.audio.playChime('bank');
        }

        const tollId = getTollSlotAtZ(this.carZ);
        if (tollId !== -1 && tollId !== this.lastTollId) {
          this.lastTollId = tollId;
          const kmh = Math.round(this.speedMs * 3.6);
          const bonus = kmh >= 180 ? 1200 : 600;
          this.addScore(bonus);
          this.nitro = Math.min(100, this.nitro + 20);
          this.triggerBanner(`ETC ${kmh} KM/H +${bonus}`, 'cyan', 1.3);
          this.audio.playEtcToll();
        }

        if (dzInfo.active && dzInfo.zoneId !== this.activeZoneId) {
          this.activeZoneId = dzInfo.zoneId;
          this.zoneDriftAccum = 0;
          this.triggerBanner('DRIFT ZONE — 2X SCORE', 'magenta', 1.4);
        } else if (!dzInfo.active && this.activeZoneId !== -1) {
          if (this.zoneDriftAccum >= 350) {
            const zoneBonus = 2000;
            this.addScore(zoneBonus);
            this.nitro = Math.min(100, this.nitro + 30);
            this.triggerBanner(`ZONE CLEARED +${zoneBonus.toLocaleString()}`, 'cyan', 1.5);
            this.audio.playChime('bank');
          }
          this.activeZoneId = -1;
          this.zoneDriftAccum = 0;
        }

        if (isDrifting) {
          this.driftGraceTimer = 0.75;
          const zoneMult = dzInfo.active ? 2.0 : 1.0;
          const modeMult = this.mode === 'drift_circuit' ? 1.25 : 1.0;
          const rate = (absDrift * 145 + this.speedMs * 2.4) * zoneMult * modeMult * dt;
          this.activeDriftPoints += rate;
          if (dzInfo.active) this.zoneDriftAccum += rate;
          const prevCombo = this.combo;
          this.combo = Math.min(5, 1 + Math.floor(this.activeDriftPoints / 420));
          if (this.combo > prevCombo) {
            this.audio.playComboUp(this.combo);
          }
          this.nitro = Math.min(100, this.nitro + absDrift * 14 * nitroGainMult * dt);
        } else if (this.activeDriftPoints > 0) {
          this.driftGraceTimer -= dt;
          if (this.driftGraceTimer <= 0) {
            this.bankDriftPoints();
          }
        }

        const passivePts = Math.max(0, this.speedMs) * dt * (this.mode === 'highway' ? 1.4 : 0.6);
        this.score += passivePts;
        this.careerPoints += passivePts;
      }

      this.updateCarTransform(dt, brake, isDrifting, absDrift);
      this.updateTraffic(dt);
    }

    if (this.particles && this.heroCar) {
      this.heroCar.root.updateMatrixWorld();
      if (isDrifting || this.isBoosting) {
        const carVel = _vec3C.set(this.velX, 0, this.velZ);
        if (isDrifting) {
          const intensity = THREE.MathUtils.clamp(absDrift / 0.52, 0.35, 1.0);
          _vec3A.copy(this.heroCar.rearLeftTirePos).applyMatrix4(this.heroCar.root.matrixWorld);
          this.particles.emitTireSmoke(_vec3A, carVel, intensity);

          _vec3B.copy(this.heroCar.rearRightTirePos).applyMatrix4(this.heroCar.root.matrixWorld);
          this.particles.emitTireSmoke(_vec3B, carVel, intensity);

          if (absDrift > 0.34) {
            this.particles.emitTireSmoke(_vec3A, carVel, intensity);
            this.particles.emitTireSmoke(_vec3B, carVel, intensity);
          }

          this.skidEmitAccum += dt;
          if (this.skidEmitAccum >= 0.025) {
            this.skidEmitAccum = 0;
            const skidYaw = Math.hypot(this.velX, this.velZ) > 1.5
              ? Math.atan2(-this.velX, -this.velZ)
              : this.carYaw;
            this.particles.emitSkidMark(_vec3A, skidYaw);
            this.particles.emitSkidMark(_vec3B, skidYaw);
            this.particles.emitDriftTrail(_vec3A, skidYaw, intensity);
            this.particles.emitDriftTrail(_vec3B, skidYaw, intensity);
          }

          if (absDrift > 0.32 && this.speedMs > 24 && this.driftRingCooldown <= 0) {
            this.driftRingCooldown = 0.95;
            _vec3A.copy(this.heroCar.root.position);
            _vec3A.y += 0.12;
            this.particles.emitShockRing(_vec3A, 3.8);
          }

          if (Math.random() < 0.45) {
            this.particles.emitSparks(_vec3A, carVel, 1);
          }
        }
        if (this.isBoosting && Math.random() < 0.65) {
          _vec3A.set(0, 0.25, 2.2).applyMatrix4(this.heroCar.root.matrixWorld);
          this.particles.emitSparks(_vec3A, carVel, 2, '#22d3ee');
        }
      }
      const showRain = this.currentWeather === 'midnight_rain' && this.currentZone !== 'tunnel';
      this.particles.update(dt, this.heroCar.root.position, showRain);
    }

    const activeFreeRoam = this.getActiveFreeRoamWorld();
    if (this.isCityMode() && activeFreeRoam && this.heroCar) {
      if (this.world) {
        this.world.skyMesh.position.set(this.cityX, 0, this.cityZ);
        const skyMat = this.world.skyMesh.material as THREE.ShaderMaterial;
        if (skyMat.uniforms?.uTime) skyMat.uniforms.uTime.value = elapsed;
      }
      activeFreeRoam.update(
        this.heroCar.root.position,
        this.heroCar.root.rotation.y,
        elapsed,
        brake
      );
    } else if (this.world && this.heroCar) {
      this.world.update(
        this.carZ,
        this.heroCar.root.position,
        this.heroCar.root.rotation.y,
        elapsed,
        brake
      );
    }
    this.updateCamera(dt);
    if (this.mode === 'osm_map' && this.osmWorld && this.heroCar) {
      this.camera.updateMatrixWorld();
      this.osmWorld.updateLabels(this.camera, this.heroCar.root.position);
    }

    this.audio.update(
      dt,
      this.currentRpmRatio,
      isDrifting ? THREE.MathUtils.clamp(absDrift / 0.52, 0, 1) : 0,
      this.isBoosting,
      this.status === 'playing',
      this.currentZone === 'tunnel',
      Math.abs(this.speedMs),
      throttle ? 1 : 0,
      this.currentWeather === 'midnight_rain' && this.currentZone !== 'tunnel'
    );
  }

  private updateCarTransform(
    dt: number,
    isBraking = false,
    isDrifting = false,
    absDrift = 0
  ): void {
    if (!this.heroCar) return;
    let worldX: number;
    let worldZ: number;
    if (this.isCityMode()) {
      worldX = this.cityX;
      worldZ = this.cityZ;
    } else {
      const roadX = getRoadCenterX(this.carZ);
      const roadYaw = getRoadYaw(this.carZ);
      const cosY = Math.cos(roadYaw);
      const sinY = Math.sin(roadYaw);
      worldX = roadX + this.lateralOffset * cosY;
      worldZ = this.carZ - this.lateralOffset * sinY;
    }

    this.heroCar.root.position.set(worldX, this.isCityMode() ? this.curbY : 0, worldZ);
    this.heroCar.root.rotation.y = this.carYaw;

    if (this.moonKey) {
      this.moonKey.position.set(worldX + 18, 38, worldZ - 24);
      this.moonKey.target.position.set(worldX, 0, worldZ);
      this.moonKey.target.updateMatrixWorld();
    }

    const suspStiff = 1 - this.upgrades.suspension * 0.14;
    const targetRoll = THREE.MathUtils.clamp(
      -this.latAccel * 0.0055 * suspStiff - this.driftAngle * 0.06 + this.crashRoll,
      -0.16,
      0.16
    );
    const targetPitch = THREE.MathUtils.clamp(
      this.longAccel * 0.0018 * suspStiff + this.crashPitch,
      -0.065,
      0.065
    );
    this.heroCar.bodyTiltGroup.rotation.z = THREE.MathUtils.damp(
      this.heroCar.bodyTiltGroup.rotation.z,
      targetRoll,
      11,
      dt
    );
    this.heroCar.bodyTiltGroup.rotation.x = THREE.MathUtils.damp(
      this.heroCar.bodyTiltGroup.rotation.x,
      targetPitch,
      11,
      dt
    );

    this.wheelSpin -= (this.speedMs / 0.35) * dt;
    this.heroCar.wheels.forEach((w) => {
      w.rotation.x = this.wheelSpin;
    });
    const counterSteerAngle = isDrifting ? -this.driftAngle * 0.55 : 0;
    const frontSteer = THREE.MathUtils.clamp(this.steerVisual + counterSteerAngle, -0.58, 0.58);
    this.heroCar.frontLeftSteer.rotation.y = frontSteer;
    this.heroCar.frontRightSteer.rotation.y = frontSteer;

    this.heroCar.paintMaterial.uniforms.uTime.value = this.clock.elapsedTime;
    this.heroCar.taillightMaterial.color.setHex(isBraking ? 0xff4d6d : 0xff1e38);

    const showFlames =
      this.isBoosting || this.backfireTimer > 0 || (absDrift > 0.34 && this.speedMs > 42);
    this.heroCar.flameLeft.visible = showFlames;
    this.heroCar.flameRight.visible = showFlames;
    if (showFlames) {
      const flicker = 0.8 + Math.random() * 0.55;
      const flameScale = this.isBoosting ? 1.45 : this.backfireTimer > 0 ? 1.1 : 0.72;
      this.heroCar.flameLeft.scale.set(1, 1, flameScale * flicker);
      this.heroCar.flameRight.scale.set(1, 1, flameScale * flicker);
    }
  }

  private solvePlayerTrafficOBB(
    px: number,
    pz: number,
    pyaw: number,
    tx: number,
    tz: number,
    tyaw: number,
    halfWidth: number,
    halfLength: number
  ): {
    hit: boolean;
    pen: number;
    nx: number;
    nz: number;
    lever: number;
    trafficLever: number;
    contactX: number;
    contactZ: number;
    nearMiss: boolean;
  } {
    const pfx = -Math.sin(pyaw);
    const pfz = -Math.cos(pyaw);
    const tfx = -Math.sin(tyaw);
    const tfz = -Math.cos(tyaw);
    const trx = Math.cos(tyaw);
    const trz = -Math.sin(tyaw);

    const sphereR = 0.92;
    const offsets = [1.18, 0, -1.18];

    let bestPen = 0;
    let bestNx = 0;
    let bestNz = 0;
    let bestOffset = 0;
    let bestContactX = px;
    let bestContactZ = pz;

    for (let k = 0; k < offsets.length; k++) {
      const off = offsets[k];
      const sx = px + pfx * off;
      const sz = pz + pfz * off;
      const dx = sx - tx;
      const dz = sz - tz;
      const relRight = dx * trx + dz * trz;
      const relFwd = dx * tfx + dz * tfz;

      const cRight = THREE.MathUtils.clamp(relRight, -halfWidth, halfWidth);
      const cFwd = THREE.MathUtils.clamp(relFwd, -halfLength, halfLength);
      const dRight = relRight - cRight;
      const dFwd = relFwd - cFwd;
      const distSq = dRight * dRight + dFwd * dFwd;

      if (distSq < sphereR * sphereR) {
        let lnRight: number;
        let lnFwd: number;
        let pen: number;
        if (distSq > 1e-6) {
          const dist = Math.sqrt(distSq);
          lnRight = dRight / dist;
          lnFwd = dFwd / dist;
          pen = sphereR - dist;
        } else {
          const penRight = halfWidth - Math.abs(relRight);
          const penFwd = halfLength - Math.abs(relFwd);
          if (penRight < penFwd) {
            lnRight = relRight >= 0 ? 1 : -1;
            lnFwd = 0;
            pen = penRight + sphereR;
          } else {
            lnRight = 0;
            lnFwd = relFwd >= 0 ? 1 : -1;
            pen = penFwd + sphereR;
          }
        }

        if (pen > bestPen) {
          bestPen = pen;
          bestNx = trx * lnRight + tfx * lnFwd;
          bestNz = trz * lnRight + tfz * lnFwd;
          bestOffset = off;
          bestContactX = tx + trx * cRight + tfx * cFwd;
          bestContactZ = tz + trz * cRight + tfz * cFwd;
        }
      }
    }

    if (bestPen > 0) {
      // 2D cross products r x n give physical rotational lever arms for player & traffic
      const rPx = pfx * bestOffset;
      const rPz = pfz * bestOffset;
      const lever = -(rPx * bestNz - rPz * bestNx);
      const rTx = bestContactX - tx;
      const rTz = bestContactZ - tz;
      const trafficLever = -(rTx * (-bestNz) - rTz * (-bestNx));
      return {
        hit: true,
        pen: bestPen,
        nx: bestNx,
        nz: bestNz,
        lever,
        trafficLever,
        contactX: bestContactX,
        contactZ: bestContactZ,
        nearMiss: false,
      };
    }

    const cdx = px - tx;
    const cdz = pz - tz;
    const cRight = Math.abs(cdx * trx + cdz * trz);
    const cFwd = Math.abs(cdx * tfx + cdz * tfz);
    const nearMiss =
      cFwd < halfLength + 2.35 &&
      cRight >= halfWidth + 0.92 &&
      cRight < halfWidth + 2.65;

    return {
      hit: false,
      pen: 0,
      nx: 0,
      nz: 0,
      lever: 0,
      trafficLever: 0,
      contactX: px,
      contactZ: pz,
      nearMiss,
    };
  }

  private applyTrafficImpulse(
    tv: TrafficVehicle,
    hit: {
      nx: number;
      nz: number;
      lever: number;
      trafficLever: number;
      contactX: number;
      contactZ: number;
    },
    tfx: number,
    tfz: number,
    tVx: number,
    tVz: number
  ): { hardCrash: boolean; approach: number } {
    const pVx = this.velX + this.impactVx;
    const pVz = this.velZ + this.impactVz;
    const relVx = pVx - tVx;
    const relVz = pVz - tVz;
    const vn = relVx * hit.nx + relVz * hit.nz;
    let approach = 0;
    let hardCrash = false;

    const pfx = -Math.sin(this.carYaw);
    const pfz = -Math.cos(this.carYaw);
    const prx = Math.cos(this.carYaw);
    const prz = -Math.sin(this.carYaw);

    if (vn < -0.15) {
      approach = -vn;
      const mPlayer = 1.0;
      const mTraffic = 0.85;
      const invMassSum = 1 / mPlayer + 1 / mTraffic;
      const restitution = approach > 12 ? 0.28 : 0.16;
      const j = (-(1 + restitution) * vn) / invMassSum;

      // Tangential rub friction (gentle glancing, never stops the car cold)
      const vtX = relVx - vn * hit.nx;
      const vtZ = relVz - vn * hit.nz;
      const rub = 0.1;

      const dvPlayerX = (j / mPlayer) * hit.nx - vtX * rub;
      const dvPlayerZ = (j / mPlayer) * hit.nz - vtZ * rub;

      this.velX = pVx + dvPlayerX;
      this.velZ = pVz + dvPlayerZ;
      this.impactVx = 0;
      this.impactVz = 0;
      this.speedMs = this.velX * pfx + this.velZ * pfz;

      // Smooth yawRate lever torque instead of snapping carYaw
      const yawKick = THREE.MathUtils.clamp(hit.lever, -1.3, 1.3) * Math.min(2.6, approach * 0.14);
      this.yawRate = THREE.MathUtils.clamp(this.yawRate * 0.55 + yawKick, -4.5, 4.5);

      // Transfer momentum to traffic vehicle
      const dvTrafficX = -(j / mTraffic) * hit.nx + vtX * (rub * 0.6);
      const dvTrafficZ = -(j / mTraffic) * hit.nz + vtZ * (rub * 0.6);
      tv.speedMs = THREE.MathUtils.clamp(tv.speedMs + dvTrafficX * tfx + dvTrafficZ * tfz, 4, 64);
      tv.knockVx += dvTrafficX;
      tv.knockVz += dvTrafficZ;
      tv.yawVel = THREE.MathUtils.clamp(
        tv.yawVel + hit.trafficLever * Math.min(3.0, approach * 0.16),
        -3.6,
        3.6
      );

      const frontHit = pfx * hit.nx + pfz * hit.nz;
      const sideHit = prx * hit.nx + prz * hit.nz;
      this.crashPitch += frontHit * Math.min(0.095, approach * 0.0032);
      this.crashRoll += sideHit * Math.min(0.11, approach * 0.0036);

      hardCrash = approach > 14 && Math.abs(frontHit) > 0.45;
    }

    if (tv.hitCooldown <= 0) {
      tv.hitCooldown = 0.45;
      this.shakeIntensity = Math.min(0.5, hardCrash ? 0.44 : 0.16 + approach * 0.014);
      this.audio.playChime('crash');
      if (this.particles) {
        this.particles.emitSparks(
          _vec3A.set(hit.contactX, 0.55, hit.contactZ),
          _vec3C.set((this.velX + tVx) * 0.35, 0, (this.velZ + tVz) * 0.35),
          hardCrash ? 12 : 7
        );
      }
      if (hardCrash && this.activeDriftPoints > 0) {
        this.activeDriftPoints = 0;
        this.combo = 1;
        this.triggerBanner('IMPACT — COMBO LOST', 'amber', 1.15);
      }
    }

    return { hardCrash, approach };
  }

  private updateTraffic(dt: number): void {
    const playerX = this.lateralOffset;
    const playerZ = this.carZ;
    const pRoadYaw = getRoadYaw(playerZ);
    const pRoadX = getRoadCenterX(playerZ);
    const playerWorldX = pRoadX + playerX * Math.cos(pRoadYaw);
    const playerWorldZ = playerZ - playerX * Math.sin(pRoadYaw);
    const isHighway = this.mode === 'highway';

    for (let i = 0; i < this.traffic.length; i++) {
      const tv = this.traffic[i];
      if (!tv.active) continue;

      // Damped traffic wobble & recoil recovery
      tv.speedMs = THREE.MathUtils.damp(tv.speedMs, tv.baseSpeedMs, 1.4, dt);
      tv.knockLat = THREE.MathUtils.damp(tv.knockLat, 0, 5.0, dt);
      tv.laneOffset = THREE.MathUtils.clamp(
        tv.laneOffset + tv.knockLat * dt,
        -DRIVABLE_HALF_WIDTH + 0.45,
        DRIVABLE_HALF_WIDTH - 0.45
      );
      tv.yawOffset += tv.yawVel * dt;
      tv.yawVel = THREE.MathUtils.damp(tv.yawVel - tv.yawOffset * 14 * dt, 0, 5.5, dt);
      tv.yawOffset = THREE.MathUtils.clamp(tv.yawOffset, -0.55, 0.55);

      const tArcScale = Math.hypot(getRoadSlopeDXDZ(tv.z), 1);
      tv.z -= (tv.speedMs / tArcScale) * dt;
      if (tv.hitCooldown > 0) tv.hitCooldown -= dt;

      if (tv.z > playerZ + 35) {
        let candidateZ = playerZ - (isHighway ? 360 : 440) - Math.random() * 140;
        const candidateLane = LANE_OFFSETS[Math.floor(Math.random() * LANE_OFFSETS.length)];
        for (let j = 0; j < this.traffic.length; j++) {
          if (j === i || !this.traffic[j].active) continue;
          const other = this.traffic[j];
          if (other.laneOffset === candidateLane && Math.abs(other.z - candidateZ) < 20) {
            candidateZ = other.z - 25;
          }
        }
        tv.z = candidateZ;
        tv.laneOffset = candidateLane;
        const newBase = isHighway ? 22 + Math.random() * 18 : 20 + Math.random() * 14;
        tv.speedMs = newBase;
        tv.baseSpeedMs = newBase;
        tv.knockVx = 0;
        tv.knockVz = 0;
        tv.knockLat = 0;
        tv.yawOffset = 0;
        tv.yawVel = 0;
        tv.passedNearMiss = false;
      }

      const cx = getRoadCenterX(tv.z);
      const yaw = getRoadYaw(tv.z);
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const tx = cx + tv.laneOffset * cosY;
      const tz = tv.z - tv.laneOffset * sinY;
      const tyaw = wrapAngle(yaw + tv.yawOffset);
      tv.mesh.position.set(tx, 0, tz);
      tv.mesh.rotation.y = tyaw;

      if (this.status === 'menu') {
        if (Math.abs(tv.z - playerZ) < 12 && Math.abs(tv.laneOffset - playerX) < 3.0) {
          tv.laneOffset = playerX > 0 ? LANE_OFFSETS[0] : LANE_OFFSETS[LANE_OFFSETS.length - 1];
        }
        continue;
      }

      const hit = this.solvePlayerTrafficOBB(
        playerWorldX,
        playerWorldZ,
        this.carYaw,
        tx,
        tz,
        tyaw,
        tv.halfWidth,
        tv.halfLength
      );

      if (hit.hit) {
        const roadRx = Math.cos(pRoadYaw);
        const roadRz = -Math.sin(pRoadYaw);
        const roadFx = -Math.sin(pRoadYaw);
        const roadFz = -Math.cos(pRoadYaw);

        // Separate 65% player / 35% traffic in road coordinates
        const sepPlayer = hit.pen * 0.65 + 0.02;
        const sepTraffic = hit.pen * 0.35;
        const dPlayerLat = (hit.nx * roadRx + hit.nz * roadRz) * sepPlayer;
        const dPlayerFwd = (hit.nx * roadFx + hit.nz * roadFz) * sepPlayer;
        this.lateralOffset = THREE.MathUtils.clamp(
          this.lateralOffset + dPlayerLat,
          -DRIVABLE_HALF_WIDTH + 0.28,
          DRIVABLE_HALF_WIDTH - 0.28
        );
        this.carZ -= dPlayerFwd;

        const dTrafficLat = -(hit.nx * cosY + hit.nz * -sinY) * sepTraffic;
        const dTrafficFwd = (hit.nx * -sinY + hit.nz * -cosY) * sepTraffic;
        tv.laneOffset = THREE.MathUtils.clamp(
          tv.laneOffset + dTrafficLat,
          -DRIVABLE_HALF_WIDTH + 0.45,
          DRIVABLE_HALF_WIDTH - 0.45
        );
        tv.z += dTrafficFwd;

        const tfx = -Math.sin(tyaw);
        const tfz = -Math.cos(tyaw);
        const tVx = tfx * tv.speedMs + roadRx * tv.knockLat;
        const tVz = tfz * tv.speedMs + roadRz * tv.knockLat;
        const prevKvX = tv.knockVx;
        const prevKvZ = tv.knockVz;
        this.applyTrafficImpulse(tv, hit, tfx, tfz, tVx, tVz);
        const addedKvX = tv.knockVx - prevKvX;
        const addedKvZ = tv.knockVz - prevKvZ;
        tv.knockLat += addedKvX * roadRx + addedKvZ * roadRz;
        tv.knockVx = 0;
        tv.knockVz = 0;
        this.lateralVel = this.velX * roadRx + this.velZ * roadRz;
      } else if (!tv.passedNearMiss && hit.nearMiss && this.speedMs > 30) {
        tv.passedNearMiss = true;
        this.nearMissCount += 1;
        const bonus = (isHighway ? 550 : 350) * this.combo;
        this.addScore(bonus);
        this.combo = Math.min(5, this.combo + 1);
        this.nitro = Math.min(100, this.nitro + 14);
        this.triggerBanner(`NEAR MISS +${bonus}`, 'cyan', 1.1);
        this.audio.playChime('nearmiss');
      }
    }
  }

  private updateCityTraffic(dt: number): void {
    for (let i = 0; i < this.traffic.length; i++) {
      const tv = this.traffic[i];
      if (!tv.active) continue;

      tv.speedMs = THREE.MathUtils.damp(tv.speedMs, tv.baseSpeedMs, 1.4, dt);
      tv.knockVx = THREE.MathUtils.damp(tv.knockVx, 0, 5.0, dt);
      tv.knockVz = THREE.MathUtils.damp(tv.knockVz, 0, 5.0, dt);
      tv.knockOffX = THREE.MathUtils.damp(tv.knockOffX + tv.knockVx * dt, 0, 2.2, dt);
      tv.knockOffZ = THREE.MathUtils.damp(tv.knockOffZ + tv.knockVz * dt, 0, 2.2, dt);
      tv.yawOffset += tv.yawVel * dt;
      tv.yawVel = THREE.MathUtils.damp(tv.yawVel - tv.yawOffset * 14 * dt, 0, 5.5, dt);
      tv.yawOffset = THREE.MathUtils.clamp(tv.yawOffset, -0.55, 0.55);

      tv.cityPos += tv.cityDir * tv.speedMs * dt;
      if (tv.hitCooldown > 0) tv.hitCooldown -= dt;

      const bound = CITY_OUTER_BOUND - 4;
      if (tv.cityPos > bound) {
        tv.cityPos = -bound;
        tv.passedNearMiss = false;
        tv.knockOffX = 0;
        tv.knockOffZ = 0;
        tv.yawOffset = 0;
      } else if (tv.cityPos < -bound) {
        tv.cityPos = bound;
        tv.passedNearMiss = false;
        tv.knockOffX = 0;
        tv.knockOffZ = 0;
        tv.yawOffset = 0;
      }

      let tx: number;
      let tz: number;
      let baseYaw: number;
      if (tv.cityAxis === 'ns') {
        tx = tv.cityStreet + tv.cityLaneOff + tv.knockOffX;
        tz = tv.cityPos + tv.knockOffZ;
        baseYaw = tv.cityDir === -1 ? 0 : Math.PI;
      } else {
        tx = tv.cityPos + tv.knockOffX;
        tz = tv.cityStreet + tv.cityLaneOff + tv.knockOffZ;
        baseYaw = tv.cityDir === -1 ? Math.PI / 2 : -Math.PI / 2;
      }
      const tyaw = wrapAngle(baseYaw + tv.yawOffset);

      tv.mesh.position.set(tx, 0, tz);
      tv.mesh.rotation.y = tyaw;

      if (this.status !== 'playing') continue;

      const hit = this.solvePlayerTrafficOBB(
        this.cityX,
        this.cityZ,
        this.carYaw,
        tx,
        tz,
        tyaw,
        tv.halfWidth,
        tv.halfLength
      );

      if (hit.hit) {
        this.cityX += hit.nx * (hit.pen * 0.65 + 0.02);
        this.cityZ += hit.nz * (hit.pen * 0.65 + 0.02);
        if (this.cityWorld) {
          const safe = this.cityWorld.resolvePointSafe(this.cityX, this.cityZ, 0.96);
          this.cityX = safe.x;
          this.cityZ = safe.z;
        }
        tv.knockOffX -= hit.nx * hit.pen * 0.35;
        tv.knockOffZ -= hit.nz * hit.pen * 0.35;

        const tfx = -Math.sin(tyaw);
        const tfz = -Math.cos(tyaw);
        const tVx = tfx * tv.speedMs + tv.knockVx;
        const tVz = tfz * tv.speedMs + tv.knockVz;
        this.applyTrafficImpulse(tv, hit, tfx, tfz, tVx, tVz);
      } else if (!tv.passedNearMiss && hit.nearMiss && this.speedMs > 28) {
        tv.passedNearMiss = true;
        this.nearMissCount += 1;
        const bonus = 400 * this.combo;
        this.addScore(bonus);
        this.combo = Math.min(5, this.combo + 1);
        this.nitro = Math.min(100, this.nitro + 14);
        this.triggerBanner(`NEAR MISS +${bonus}`, 'cyan', 1.1);
        this.audio.playChime('nearmiss');
      }
    }
  }

  private updateOsmTraffic(dt: number): void {
    if (!this.osmWorld || this.osmWorld.roadSegments.length === 0) return;
    const segs = this.osmWorld.roadSegments;
    for (let i = 0; i < this.traffic.length; i++) {
      const tv = this.traffic[i];
      if (!tv.active) continue;
      const seg = segs[tv.osmSegIdx % segs.length];
      if (!seg || seg.len < 1) continue;

      if (tv.hitCooldown > 0) tv.hitCooldown -= dt;
      tv.speedMs = THREE.MathUtils.damp(tv.speedMs, tv.baseSpeedMs, 1.4, dt);
      tv.knockVx = THREE.MathUtils.damp(tv.knockVx, 0, 5.0, dt);
      tv.knockVz = THREE.MathUtils.damp(tv.knockVz, 0, 5.0, dt);
      tv.knockOffX = THREE.MathUtils.damp(tv.knockOffX + tv.knockVx * dt, 0, 2.2, dt);
      tv.knockOffZ = THREE.MathUtils.damp(tv.knockOffZ + tv.knockVz * dt, 0, 2.2, dt);
      tv.yawOffset += tv.yawVel * dt;
      tv.yawVel = THREE.MathUtils.damp(tv.yawVel - tv.yawOffset * 14 * dt, 0, 5.5, dt);
      tv.yawOffset = THREE.MathUtils.clamp(tv.yawOffset, -0.55, 0.55);

      tv.osmT += (tv.speedMs / seg.len) * tv.osmDir * dt;
      if (tv.osmT > 0.96) {
        tv.osmT = 0.96;
        tv.osmDir = -1;
        tv.passedNearMiss = false;
      } else if (tv.osmT < 0.04) {
        tv.osmT = 0.04;
        tv.osmDir = 1;
        tv.passedNearMiss = false;
      }

      const laneSign = tv.osmDir === 1 ? 1 : -1;
      const laneBand = 0.25 + (i % 3) * 0.25;
      const laneOff = Math.min(seg.halfWidth - 1.35, seg.halfWidth * laneBand) * laneSign;
      const rx = Math.cos(seg.yaw);
      const rz = -Math.sin(seg.yaw);
      const tx = seg.ax + seg.dx * tv.osmT + rx * laneOff + tv.knockOffX;
      const tz = seg.az + seg.dz * tv.osmT + rz * laneOff + tv.knockOffZ;
      const baseYaw = tv.osmDir === 1 ? seg.yaw : wrapAngle(seg.yaw + Math.PI);
      const tyaw = wrapAngle(baseYaw + tv.yawOffset);

      tv.mesh.position.set(tx, 0, tz);
      tv.mesh.rotation.y = tyaw;

      if (this.status !== 'playing') continue;

      const hit = this.solvePlayerTrafficOBB(
        this.cityX,
        this.cityZ,
        this.carYaw,
        tx,
        tz,
        tyaw,
        tv.halfWidth,
        tv.halfLength
      );

      if (hit.hit) {
        this.cityX += hit.nx * (hit.pen * 0.65 + 0.02);
        this.cityZ += hit.nz * (hit.pen * 0.65 + 0.02);
        const safe = this.osmWorld.resolvePointSafe(this.cityX, this.cityZ, 0.96);
        this.cityX = safe.x;
        this.cityZ = safe.z;

        tv.knockOffX -= hit.nx * hit.pen * 0.35;
        tv.knockOffZ -= hit.nz * hit.pen * 0.35;

        const tfx = -Math.sin(tyaw);
        const tfz = -Math.cos(tyaw);
        const tVx = tfx * tv.speedMs + tv.knockVx;
        const tVz = tfz * tv.speedMs + tv.knockVz;
        this.applyTrafficImpulse(tv, hit, tfx, tfz, tVx, tVz);
      } else if (!tv.passedNearMiss && hit.nearMiss && this.speedMs > 28) {
        tv.passedNearMiss = true;
        this.nearMissCount += 1;
        const bonus = 400 * this.combo;
        this.addScore(bonus);
        this.combo = Math.min(5, this.combo + 1);
        this.nitro = Math.min(100, this.nitro + 14);
        this.triggerBanner(`NEAR MISS +${bonus}`, 'cyan', 1.1);
        this.audio.playChime('nearmiss');
      }
    }
  }

  private updatePhotoCamera(): void {
    if (!this.heroCar) return;
    const carPos = this.heroCar.root.position;
    this.camera.fov = this.photoFov;
    this.camera.updateProjectionMatrix();

    const cx = carPos.x + Math.sin(this.photoYaw) * Math.cos(this.photoPitch) * this.photoZoom;
    const cy = Math.max(0.4, carPos.y + 0.65 + Math.sin(this.photoPitch) * this.photoZoom);
    const cz = carPos.z + Math.cos(this.photoYaw) * Math.cos(this.photoPitch) * this.photoZoom;

    this.camera.position.set(cx, cy, cz);
    _vec3B.set(carPos.x, carPos.y + 0.72, carPos.z);
    this.camera.lookAt(_vec3B);
    this.camera.rotateZ(this.photoRoll);
  }

  private getRoadSideNormalized(): number {
    if (!this.isCityMode()) {
      return THREE.MathUtils.clamp(this.lateralOffset / (DRIVABLE_HALF_WIDTH * 0.72), -1, 1);
    }

    const rx = Math.cos(this.carYaw);
    const rz = -Math.sin(this.carYaw);

    if (this.mode === 'osm_map' && this.osmWorld) {
      const closest = this.osmWorld.getClosestRoadPoint(this.cityX, this.cityZ);
      if (!closest) return 0;
      const dx = this.cityX - closest.x;
      const dz = this.cityZ - closest.z;
      const signedLat = dx * rx + dz * rz;
      return THREE.MathUtils.clamp(signedLat / Math.max(2.6, closest.halfWidth * 0.72), -1, 1);
    }

    // Tokyo City grid street centerline detection
    let bestNs = CITY_STREET_CENTERS[0];
    let minNsDist = Infinity;
    let bestEw = CITY_STREET_CENTERS[0];
    let minEwDist = Infinity;
    for (let i = 0; i < CITY_STREET_CENTERS.length; i++) {
      const c = CITY_STREET_CENTERS[i];
      const dNs = Math.abs(this.cityX - c);
      if (dNs < minNsDist) {
        minNsDist = dNs;
        bestNs = c;
      }
      const dEw = Math.abs(this.cityZ - c);
      if (dEw < minEwDist) {
        minEwDist = dEw;
        bestEw = c;
      }
    }

    const useNs =
      minNsDist < 13.0 && minEwDist < 13.0
        ? Math.abs(Math.cos(this.carYaw)) >= Math.abs(Math.sin(this.carYaw))
        : minNsDist <= minEwDist;
    const clX = useNs ? bestNs : this.cityX;
    const clZ = useNs ? this.cityZ : bestEw;
    const signedLat = (this.cityX - clX) * rx + (this.cityZ - clZ) * rz;
    return THREE.MathUtils.clamp(signedLat / 9.2, -1, 1);
  }

  private updateCamera(dt: number): void {
    if (!this.heroCar) return;
    const carPos = this.heroCar.root.position;

    const speedRatio = THREE.MathUtils.clamp((this.speedMs - 20) / 68, 0, 1);
    const targetFov =
      this.cameraView === 'hood'
        ? 72 + speedRatio * 14 + (this.isBoosting ? 7 : 0)
        : 58 + speedRatio * 14 + (this.isBoosting ? 8 : 0);
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 6, dt);
    this.camera.updateProjectionMatrix();

    if (this.cameraView === 'hood') {
      _vec3A.set(0, 1.32, -0.45).applyAxisAngle(_vec3C.set(0, 1, 0), this.carYaw);
      _vec3A.add(carPos);
      this.camera.position.copy(_vec3A);

      _vec3B.set(0, 1.15, -26).applyAxisAngle(_vec3C.set(0, 1, 0), this.carYaw - this.driftAngle * 0.25);
      _vec3B.add(carPos);
      this.camera.lookAt(_vec3B);
      return;
    }

    const isDynamicHero = this.cameraView === 'dynamic_hero';
    const isHero = isDynamicHero || this.cameraView === 'hero_chase';

    let baseSide = 0;
    if (isDynamicHero) {
      const roadSideNorm = this.getRoadSideNormalized();
      const targetSide = -Math.tanh(roadSideNorm * 1.55) * 1.55;
      this.dynamicCamSide =
        dt >= 1 ? targetSide : THREE.MathUtils.damp(this.dynamicCamSide, targetSide, 5.2, dt);
      baseSide = this.dynamicCamSide;
    } else if (this.cameraView === 'hero_chase') {
      baseSide = -1.25;
    }

    const driftSwing = this.driftAngle * (isDynamicHero ? 1.2 : isHero ? 1.5 : 2.3);
    const backDist = isHero ? 5.65 : 6.9;
    const camHeight = isHero ? 1.72 : 2.35;
    const chaseYaw = this.carYaw - this.driftAngle * 0.62;

    _vec3A.set(baseSide + driftSwing, camHeight, backDist);
    _vec3A.applyAxisAngle(_vec3C.set(0, 1, 0), chaseYaw);
    _vec3A.add(carPos);

    const activeFreeRoam = this.getActiveFreeRoamWorld();
    if (this.isCityMode() && activeFreeRoam) {
      const camSafe = activeFreeRoam.resolvePointSafe(_vec3A.x, _vec3A.z, 0.55);
      _vec3A.x = camSafe.x;
      _vec3A.z = camSafe.z;
    } else {
      const camApproxZ = _vec3A.z;
      const camRoadX = getRoadCenterX(camApproxZ);
      const camRoadYaw = getRoadYaw(camApproxZ);
      const camCos = Math.cos(camRoadYaw);
      const camSin = Math.sin(camRoadYaw);
      const camLat = (_vec3A.x - camRoadX) * camCos;
      const clampedCamLat = THREE.MathUtils.clamp(
        camLat,
        -DRIVABLE_HALF_WIDTH + 0.1,
        DRIVABLE_HALF_WIDTH - 0.1
      );
      if (clampedCamLat !== camLat) {
        const diff = clampedCamLat - camLat;
        _vec3A.x += diff * camCos;
        _vec3A.z -= diff * camSin;
      }
    }

    if (this.shakeIntensity > 0.01) {
      _vec3A.x += (Math.random() - 0.5) * this.shakeIntensity;
      _vec3A.y += (Math.random() - 0.5) * this.shakeIntensity * 0.6;
    }

    const dampFactor = dt >= 1 ? 100 : 12;
    this.camera.position.lerp(_vec3A, 1 - Math.exp(-dampFactor * dt));

    const lookYaw = this.carYaw - this.driftAngle * 0.45;
    _vec3B.set(
      carPos.x - Math.sin(lookYaw) * 18,
      1.05,
      carPos.z - Math.cos(lookYaw) * 18
    );
    this.camera.lookAt(_vec3B);
  }

  private buildMinimapTelemetry(): {
    curve: MinimapSample[];
    segments: MinimapSegment[];
    blips: MinimapBlip[];
    turnDir: 'left' | 'right' | 'straight';
  } {
    if (this.isCityMode()) {
      const fx = -Math.sin(this.carYaw);
      const fz = -Math.cos(this.carYaw);
      const rx = Math.cos(this.carYaw);
      const rz = -Math.sin(this.carYaw);
      const scale = 0.38;

      const projectCity = (wx: number, wz: number): MinimapSample => {
        const dx = wx - this.cityX;
        const dz = wz - this.cityZ;
        return {
          x: Number(((dx * rx + dz * rz) * scale).toFixed(1)),
          z: Number(((dx * fx + dz * fz) * scale).toFixed(1)),
        };
      };

      const segments: MinimapSegment[] = [];
      if (this.mode === 'osm_map' && this.osmWorld) {
        const segs = this.osmWorld.roadSegments;
        for (let i = 0; i < segs.length; i++) {
          const s = segs[i];
          const midX = (s.ax + s.bx) * 0.5;
          const midZ = (s.az + s.bz) * 0.5;
          if (Math.hypot(midX - this.cityX, midZ - this.cityZ) < 220) {
            const a = projectCity(s.ax, s.az);
            const b = projectCity(s.bx, s.bz);
            segments.push({ x1: a.x, z1: a.z, x2: b.x, z2: b.z });
          }
        }
      } else {
        for (let i = 0; i < CITY_STREET_CENTERS.length; i++) {
          const s = CITY_STREET_CENTERS[i];
          if (Math.abs(s - this.cityX) < 220) {
            const a = projectCity(s, -CITY_OUTER_BOUND);
            const b = projectCity(s, CITY_OUTER_BOUND);
            segments.push({ x1: a.x, z1: a.z, x2: b.x, z2: b.z });
          }
          if (Math.abs(s - this.cityZ) < 220) {
            const a = projectCity(-CITY_OUTER_BOUND, s);
            const b = projectCity(CITY_OUTER_BOUND, s);
            segments.push({ x1: a.x, z1: a.z, x2: b.x, z2: b.z });
          }
        }
      }

      const blips: MinimapBlip[] = [];
      for (let i = 0; i < this.traffic.length; i++) {
        const tv = this.traffic[i];
        if (!tv.active) continue;
        const dist = Math.hypot(tv.mesh.position.x - this.cityX, tv.mesh.position.z - this.cityZ);
        if (dist <= 165) {
          const pt = projectCity(tv.mesh.position.x, tv.mesh.position.z);
          blips.push({ x: pt.x, z: pt.z, kind: 'traffic' });
        }
      }

      let turnDir: 'left' | 'right' | 'straight' = 'straight';
      const activeFreeRoam = this.getActiveFreeRoamWorld();
      if (activeFreeRoam) {
        const cpPt = projectCity(activeFreeRoam.checkpointPos.x, activeFreeRoam.checkpointPos.z);
        const cpLen = Math.hypot(cpPt.x, cpPt.z);
        const clampedX = cpLen > 54 ? (cpPt.x / cpLen) * 54 : cpPt.x;
        const clampedZ = cpLen > 54 ? (cpPt.z / cpLen) * 54 : cpPt.z;
        blips.push({
          x: Number(clampedX.toFixed(1)),
          z: Number(clampedZ.toFixed(1)),
          kind: 'checkpoint',
        });
        if (cpPt.x < -14) turnDir = 'left';
        else if (cpPt.x > 14) turnDir = 'right';
      }

      return { curve: [], segments, blips, turnDir };
    }

    const cx0 = getRoadCenterX(this.carZ);
    const yaw0 = getRoadYaw(this.carZ);
    const fx = -Math.sin(yaw0);
    const fz = -Math.cos(yaw0);
    const rx = Math.cos(yaw0);
    const rz = -Math.sin(yaw0);

    const project = (wx: number, wz: number): MinimapSample => {
      const dx = wx - cx0;
      const dz = wz - this.carZ;
      return {
        x: Number((dx * rx + dz * rz).toFixed(1)),
        z: Number((dx * fx + dz * fz).toFixed(1)),
      };
    };

    const curve: MinimapSample[] = [];
    for (let d = 0; d <= 216; d += 24) {
      const wz = this.carZ - d;
      curve.push(project(getRoadCenterX(wz), wz));
    }

    const lookTurn = curve[5]?.x ?? 0;
    const turnDir: 'left' | 'right' | 'straight' =
      lookTurn < -12 ? 'left' : lookTurn > 12 ? 'right' : 'straight';

    const blips: MinimapBlip[] = [];
    for (let i = 0; i < this.traffic.length; i++) {
      const tv = this.traffic[i];
      if (!tv.active) continue;
      const dz = this.carZ - tv.z;
      if (dz >= -10 && dz <= 215) {
        const pt = project(tv.mesh.position.x, tv.mesh.position.z);
        blips.push({ x: pt.x, z: pt.z, kind: 'traffic' });
      }
    }

    const nextZoneZ = getNextDriftZoneZ(this.carZ);
    const zoneDist = this.carZ - nextZoneZ;
    if (zoneDist >= 0 && zoneDist <= 215) {
      const pt = project(getRoadCenterX(nextZoneZ), nextZoneZ);
      blips.push({ x: pt.x, z: pt.z, kind: 'zone' });
    }

    const nextTollZ = getNextTollZ(this.carZ);
    const tollDist = this.carZ - nextTollZ;
    if (tollDist >= 0 && tollDist <= 215) {
      const pt = project(getRoadCenterX(nextTollZ), nextTollZ);
      blips.push({ x: pt.x, z: pt.z, kind: 'toll' });
    }

    const nextForkZ = getNextForkZ(this.carZ);
    const forkDist = this.carZ - nextForkZ;
    if (forkDist >= 0 && forkDist <= 215) {
      const pt = project(getRoadCenterX(nextForkZ), nextForkZ);
      blips.push({ x: pt.x, z: pt.z, kind: 'fork' });
    }

    return { curve, segments: [], blips, turnDir };
  }

  private emitHud(webglFallback: boolean): void {
    const speedKmh = Math.abs(Math.round(this.speedMs * 3.6));
    const gear = this.currentGear;
    const rpmRatio = this.currentRpmRatio;

    const isPlaying = this.status === 'playing';
    const minimap = isPlaying
      ? this.buildMinimapTelemetry()
      : { curve: [], segments: [], blips: [], turnDir: 'straight' as const };

    const prof = getActiveRoadProfile();
    const routeLabel =
      this.mode === 'osm_map'
        ? (() => {
            const streetName = this.osmWorld?.getStreetNameAt(this.cityX, this.cityZ);
            const mapName = this.osmWorld?.parsed.name || 'OSM Street Map';
            return streetName ? `${streetName} · ${mapName}` : mapName;
          })()
        : this.mode === 'city_map'
          ? 'Tokyo City Grid'
          : prof === 'straight'
            ? 'Wangan Straight'
            : prof === 'drift_turns'
              ? 'Touge Turns'
              : prof === 'wangan_fork'
                ? 'Wangan Express'
                : prof === 'c1_fork'
                  ? 'C1 Loop'
                  : 'Shuto Main';

    this.onHudUpdate({
      status: this.status,
      mode: this.mode,
      zone: this.currentZone,
      routeLabel,
      speedKmh,
      rpmRatio,
      gear,
      score: Math.round(this.score),
      careerPoints: Math.round(this.careerPoints),
      activeDriftPoints: Math.round(this.activeDriftPoints),
      combo: this.combo,
      inDriftZone: this.activeZoneId !== -1,
      isDrifting: Math.abs(this.driftAngle) > 0.18 && this.speedMs > 16,
      driftAngleDeg: Math.round(THREE.MathUtils.radToDeg(Math.abs(this.driftAngle))),
      nitro: Math.round(this.nitro),
      isBoosting: this.isBoosting,
      timeLeft: Math.ceil(this.timeLeft),
      distanceKm: Number((this.distanceMeters / 1000).toFixed(2)),
      nearMissCount: this.nearMissCount,
      bestScores: this.bestScores,
      upgrades: this.upgrades,
      photoMode: this.photoMode,
      eventBanner: this.eventBanner,
      eventBannerTone: this.eventBannerTone,
      minimapCurve: minimap.curve,
      minimapSegments: minimap.segments,
      minimapBlips: minimap.blips,
      upcomingTurnDir: minimap.turnDir,
      webglFallback,
    });
  }

  private afterDraw(cb: () => void): void {
    if (!this.renderer || this.disposed) return;
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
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

  private tick = (): void => {
    if (this.disposed || !this.renderer) return;

    const rawDt = this.clock.getDelta();
    const dt = Math.min(rawDt, 0.05);
    const elapsed = this.clock.elapsedTime;

    this.stepSimulation(dt, elapsed);

    if (this.graphicsSettings.bloomEnabled && !this.isSoftwareGl && this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    this.hudEmitAccum += rawDt;
    if (this.hudEmitAccum >= 0.06) {
      this.hudEmitAccum = 0;
      this.emitHud(false);
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.handleResize);
    this.audio.dispose();
    this.heroCar?.dispose();
    this.world?.dispose();
    this.cityWorld?.dispose();
    this.osmWorld?.dispose();
    this.particles?.dispose();
    this.composer?.dispose();
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer.domElement.remove();
    }
  }
}
