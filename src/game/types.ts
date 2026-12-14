export type GameMode =
  | 'drift_attack'
  | 'endless'
  | 'highway'
  | 'drift_circuit'
  | 'city_map'
  | 'osm_map';

export type GameStatus = 'menu' | 'playing' | 'paused' | 'gameover';

export type CameraView = 'dynamic_hero' | 'hero_chase' | 'wide_drift' | 'hood';

export type SceneryZone = 'city' | 'tunnel' | 'bridge';

export type RoadProfile = 'mixed' | 'straight' | 'drift_turns' | 'wangan_fork' | 'c1_fork';

export type CarModelId =
  | 'gt3_wangan'
  | 'rx7_apex'
  | 'ae86_trueno'
  | 'silvia_s15'
  | 'gtr_midnight'
  | 'evo_street'
  | 'supra_turbo'
  | 'nsx_cyber';

export type AeroKitId = 'stock' | 'gt_wing' | 'ducktail' | 'time_attack';

export type WeatherPreset = 'midnight_rain' | 'clear_neon' | 'dawn_horizon';

export type RadioChannel = 'throwback' | 'synthwave' | 'chill' | 'custom' | 'off';

export interface CustomTrackInfo {
  id: string;
  name: string;
}

export interface OsmMapSummary {
  name: string;
  roadCount: number;
  buildingCount: number;
  realBuildingCount: number;
  autoBuildingCount: number;
  spanMeters: number;
}

export interface UpgradeLevels {
  turbo: number; // 0..3
  suspension: number; // 0..3
  nitro: number; // 0..3
}

export const UPGRADE_COSTS = [2500, 7500, 18000];

export interface AeroKitPreset {
  id: AeroKitId;
  name: string;
  desc: string;
}

export const AERO_KITS: AeroKitPreset[] = [
  { id: 'gt_wing', name: 'Swan-Neck GT', desc: 'Signature tall GT wing' },
  { id: 'time_attack', name: 'Time Attack', desc: 'Max carbon wing + splitter' },
  { id: 'ducktail', name: 'Street Ducktail', desc: 'Clean molded aero lip' },
  { id: 'stock', name: 'Factory Spec', desc: 'Sleeper low-profile wing' },
];

export interface WeatherSpec {
  id: WeatherPreset;
  name: string;
}

export const WEATHER_PRESETS: WeatherSpec[] = [
  { id: 'midnight_rain', name: 'Midnight Rain' },
  { id: 'clear_neon', name: 'Clear Neon' },
  { id: 'dawn_horizon', name: 'Dawn Horizon' },
];

export interface RadioSpec {
  id: RadioChannel;
  name: string;
}

export const RADIO_CHANNELS: RadioSpec[] = [
  { id: 'throwback', name: 'Throwback FM' },
  { id: 'synthwave', name: 'Shuto Synth' },
  { id: 'chill', name: 'Bayshore Chill' },
  { id: 'custom', name: 'My Music' },
  { id: 'off', name: 'Radio Off' },
];

export interface CarModelSpec {
  id: CarModelId;
  name: string;
  subtitle: string;
  unlockPoints: number;
  topSpeedMs: number;
  accelBonus: number;
  driftGrip: number;
}

export const CAR_MODELS: CarModelSpec[] = [
  {
    id: 'gt3_wangan',
    name: '911 GT3 Wangan',
    subtitle: 'Balanced Widebody Flagship',
    unlockPoints: 0,
    topSpeedMs: 68,
    accelBonus: 1.0,
    driftGrip: 1.0,
  },
  {
    id: 'rx7_apex',
    name: 'FD3S Apex',
    subtitle: 'Featherweight Rotary Drift',
    unlockPoints: 0,
    topSpeedMs: 66,
    accelBonus: 1.05,
    driftGrip: 1.15,
  },
  {
    id: 'ae86_trueno',
    name: 'AE86 Sprinter',
    subtitle: 'Touge Pop-Up Drift Legend',
    unlockPoints: 0,
    topSpeedMs: 63,
    accelBonus: 1.02,
    driftGrip: 1.2,
  },
  {
    id: 'silvia_s15',
    name: 'S15 Spec-R',
    subtitle: 'Razor-Sharp Drift Missile',
    unlockPoints: 5000,
    topSpeedMs: 67,
    accelBonus: 1.07,
    driftGrip: 1.22,
  },
  {
    id: 'gtr_midnight',
    name: 'R34 Midnight',
    subtitle: 'AWD Expressway Interceptor',
    unlockPoints: 10000,
    topSpeedMs: 71,
    accelBonus: 1.1,
    driftGrip: 0.96,
  },
  {
    id: 'evo_street',
    name: 'Evo IX Street',
    subtitle: 'Turbo AWD Corner Carver',
    unlockPoints: 16000,
    topSpeedMs: 70,
    accelBonus: 1.13,
    driftGrip: 1.08,
  },
  {
    id: 'supra_turbo',
    name: 'A80 Twin-Turbo',
    subtitle: '320 KM/H Top-Speed Legend',
    unlockPoints: 25000,
    topSpeedMs: 74,
    accelBonus: 1.14,
    driftGrip: 1.04,
  },
  {
    id: 'nsx_cyber',
    name: 'NSX Type-R Midnight',
    subtitle: 'Mid-Engine Aero Hyper-Coupe',
    unlockPoints: 40000,
    topSpeedMs: 76,
    accelBonus: 1.18,
    driftGrip: 1.12,
  },
];

export interface CarPaintPreset {
  id: string;
  name: string;
  baseHex: string;
  shadowHex: string;
  rimCyanHex: string;
  rimMagentaHex: string;
  swatchColor: string;
}

export const CAR_PAINT_PRESETS: CarPaintPreset[] = [
  {
    id: 'cobalt_gt',
    name: 'Cobalt GT',
    baseHex: '#1d4ed8',
    shadowHex: '#0b163d',
    rimCyanHex: '#38bdf8',
    rimMagentaHex: '#e879f9',
    swatchColor: '#2563eb',
  },
  {
    id: 'sakura_magenta',
    name: 'Sakura Neon',
    baseHex: '#db2777',
    shadowHex: '#3b0724',
    rimCyanHex: '#22d3ee',
    rimMagentaHex: '#f472b6',
    swatchColor: '#ec4899',
  },
  {
    id: 'midnight_violet',
    name: 'Midnight Violet',
    baseHex: '#7c3aed',
    shadowHex: '#1e1042',
    rimCyanHex: '#67e8f9',
    rimMagentaHex: '#f0abfc',
    swatchColor: '#8b5cf6',
  },
  {
    id: 'pearl_white',
    name: 'Akagi Pearl',
    baseHex: '#e2e8f0',
    shadowHex: '#334155',
    rimCyanHex: '#38bdf8',
    rimMagentaHex: '#f472b6',
    swatchColor: '#f1f5f9',
  },
  {
    id: 'solar_gold',
    name: 'Top Secret Gold',
    baseHex: '#eab308',
    shadowHex: '#422006',
    rimCyanHex: '#38bdf8',
    rimMagentaHex: '#fb7185',
    swatchColor: '#facc15',
  },
  {
    id: 'emerald_cyber',
    name: 'Shuto Emerald',
    baseHex: '#10b981',
    shadowHex: '#062c22',
    rimCyanHex: '#67e8f9',
    rimMagentaHex: '#c084fc',
    swatchColor: '#34d399',
  },
];

export interface UnderglowPreset {
  id: string;
  name: string;
  hex: string | null;
  swatch: string;
}

export const UNDERGLOW_PRESETS: UnderglowPreset[] = [
  { id: 'off', name: 'Off', hex: null, swatch: '#1e293b' },
  { id: 'cyan', name: 'Cyber Cyan', hex: '#22d3ee', swatch: '#22d3ee' },
  { id: 'magenta', name: 'Tokyo Pink', hex: '#e879f9', swatch: '#e879f9' },
  { id: 'violet', name: 'Neon Violet', hex: '#8b5cf6', swatch: '#8b5cf6' },
  { id: 'crimson', name: 'Redline', hex: '#f43f5e', swatch: '#f43f5e' },
];

export interface WheelPreset {
  id: string;
  name: string;
  rimHex: string;
  spokeHex: string;
  stripeHex: string;
  swatch: string;
}

export const WHEEL_PRESETS: WheelPreset[] = [
  { id: 'bronze', name: 'Track Bronze', rimHex: '#2a2623', spokeHex: '#6b5b4b', stripeHex: '#e2e8f0', swatch: '#78624c' },
  { id: 'te37_white', name: 'Racing White', rimHex: '#cbd5e1', spokeHex: '#f8fafc', stripeHex: '#38bdf8', swatch: '#f1f5f9' },
  { id: 'gold', name: 'BBS Gold', rimHex: '#713f12', spokeHex: '#eab308', stripeHex: '#fef08a', swatch: '#eab308' },
  { id: 'stealth', name: 'Stealth Carbon', rimHex: '#0f172a', spokeHex: '#334155', stripeHex: '#f43f5e', swatch: '#1e293b' },
];

export type DriftSmokePresetId =
  | 'classic'
  | 'cyan'
  | 'sakura'
  | 'crimson'
  | 'solar'
  | 'lime'
  | 'violet'
  | 'rainbow';

export interface DriftSmokePreset {
  id: DriftSmokePresetId;
  name: string;
  smokeHex: string;
  sparkHex: string;
  swatch: string;
}

export const DRIFT_SMOKE_PRESETS: DriftSmokePreset[] = [
  { id: 'classic', name: 'Tire White', smokeHex: '#e2e8f0', sparkHex: '#67e8f9', swatch: '#e2e8f0' },
  { id: 'cyan', name: 'Cyber Cyan', smokeHex: '#22d3ee', sparkHex: '#67e8f9', swatch: '#22d3ee' },
  { id: 'sakura', name: 'Sakura Pink', smokeHex: '#f472b6', sparkHex: '#f9a8d4', swatch: '#ec4899' },
  { id: 'crimson', name: 'Inferno Red', smokeHex: '#fb7185', sparkHex: '#fda4af', swatch: '#f43f5e' },
  { id: 'solar', name: 'Solar Gold', smokeHex: '#facc15', sparkHex: '#fef08a', swatch: '#eab308' },
  { id: 'lime', name: 'Acid Lime', smokeHex: '#a3e635', sparkHex: '#d9f99d', swatch: '#84cc16' },
  { id: 'violet', name: 'Neon Violet', smokeHex: '#c084fc', sparkHex: '#e9d5ff', swatch: '#a855f7' },
  {
    id: 'rainbow',
    name: 'Prism Shift',
    smokeHex: '#f472b6',
    sparkHex: '#22d3ee',
    swatch: 'linear-gradient(135deg, #22d3ee, #ec4899, #facc15, #a3e635)',
  },
];

export interface MinimapSample {
  x: number;
  z: number;
}

export interface MinimapSegment {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
}

export interface MinimapBlip {
  x: number;
  z: number;
  kind: 'traffic' | 'zone' | 'toll' | 'fork' | 'checkpoint';
}

export interface HudSnapshot {
  status: GameStatus;
  mode: GameMode;
  zone: SceneryZone;
  routeLabel: string;
  speedKmh: number;
  rpmRatio: number;
  gear: number;
  score: number;
  careerPoints: number;
  activeDriftPoints: number;
  combo: number;
  inDriftZone: boolean;
  isDrifting: boolean;
  driftAngleDeg: number;
  nitro: number;
  isBoosting: boolean;
  timeLeft: number;
  distanceKm: number;
  nearMissCount: number;
  bestScores: Record<GameMode, number>;
  upgrades: UpgradeLevels;
  photoMode: boolean;
  eventBanner: string | null;
  eventBannerTone: 'cyan' | 'magenta' | 'amber';
  minimapCurve: MinimapSample[];
  minimapSegments: MinimapSegment[];
  minimapBlips: MinimapBlip[];
  upcomingTurnDir: 'left' | 'right' | 'straight';
  webglFallback: boolean;
}

export interface VisualSettings {
  speedLinesEnabled: boolean;
  speedLinesIntensity: number; // 0.1..1.0
  outlinesEnabled: boolean;
  outlinesIntensity: number; // 0.2..1.8
}

export type GraphicsQualityPreset = 'low' | 'medium' | 'high' | 'custom';

export interface GraphicsSettings {
  preset: GraphicsQualityPreset;
  resolutionScale: number; // 0.6..1.0
  bloomEnabled: boolean;
  shadowsEnabled: boolean;
  drawDistance: number; // 420..750
  particleScale: number; // 0.35..1.0
}

export const GRAPHICS_PRESETS: Record<'low' | 'medium' | 'high', GraphicsSettings> = {
  low: {
    preset: 'low',
    resolutionScale: 0.7,
    bloomEnabled: false,
    shadowsEnabled: false,
    drawDistance: 420,
    particleScale: 0.35,
  },
  medium: {
    preset: 'medium',
    resolutionScale: 0.85,
    bloomEnabled: false,
    shadowsEnabled: false,
    drawDistance: 560,
    particleScale: 0.65,
  },
  high: {
    preset: 'high',
    resolutionScale: 1.0,
    bloomEnabled: true,
    shadowsEnabled: true,
    drawDistance: 750,
    particleScale: 1.0,
  },
};

export type TouchSteerMode = 'arrows' | 'slider';
export type TouchControlsMode = 'auto' | 'on' | 'off';

export interface ControlState {
  throttle: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  handbrake: boolean;
  nitro: boolean;
  steerAnalog?: number | null;
}
