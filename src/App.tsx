import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Aperture,
  Camera,
  ChevronDown,
  ChevronUp,
  CloudRain,
  CornerUpLeft,
  CornerUpRight,
  Cpu,
  Download,
  EyeOff,
  Lock,
  MapPin,
  Music,
  Pause,
  Play,
  Radio,
  RotateCcw,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { DriftGameEngine } from './game/engine';
import { PWAInstallButton, OfflineIndicator } from './components/PWAInstallButton';
import {
  AERO_KITS,
  AeroKitId,
  CameraView,
  CAR_MODELS,
  CAR_PAINT_PRESETS,
  CarModelId,
  CarPaintPreset,
  CustomTrackInfo,
  DRIFT_SMOKE_PRESETS,
  DriftSmokePreset,
  DriftSmokePresetId,
  GameMode,
  GRAPHICS_PRESETS,
  GraphicsSettings,
  HudSnapshot,
  OsmMapSummary,
  RADIO_CHANNELS,
  RadioChannel,
  SceneryZone,
  TouchControlsMode,
  TouchSteerMode,
  UNDERGLOW_PRESETS,
  UnderglowPreset,
  UPGRADE_COSTS,
  UpgradeLevels,
  WEATHER_PRESETS,
  WeatherPreset,
  WHEEL_PRESETS,
  WheelPreset,
} from './game/types';

const INITIAL_HUD: HudSnapshot = {
  status: 'menu',
  mode: 'drift_attack',
  zone: 'city',
  routeLabel: 'Shuto Main',
  speedKmh: 122,
  rpmRatio: 0.6,
  gear: 3,
  score: 0,
  careerPoints: 0,
  activeDriftPoints: 0,
  combo: 1,
  inDriftZone: false,
  isDrifting: false,
  driftAngleDeg: 0,
  nitro: 100,
  isBoosting: false,
  timeLeft: 90,
  distanceKm: 0,
  nearMissCount: 0,
  bestScores: {
    drift_attack: 0,
    endless: 0,
    highway: 0,
    drift_circuit: 0,
    city_map: 0,
    osm_map: 0,
  },
  upgrades: { turbo: 0, suspension: 0, nitro: 0 },
  photoMode: false,
  eventBanner: null,
  eventBannerTone: 'cyan',
  minimapCurve: [],
  minimapSegments: [],
  minimapBlips: [],
  upcomingTurnDir: 'straight',
  webglFallback: false,
};

const CAMERA_LABELS: Record<CameraView, string> = {
  dynamic_hero: 'Dynamic Hero Cam',
  hero_chase: 'Hero 3/4 Cam',
  wide_drift: 'Wide Drift Cam',
  hood: 'Hood Cam',
};

const ZONE_LABELS: Record<SceneryZone, string> = {
  city: 'Shinjuku Neon',
  tunnel: 'Chiyoda Tunnel',
  bridge: 'Odaiba Bridge',
};

const MODE_OPTIONS: Array<{ id: GameMode; label: string; desc: string }> = [
  { id: 'drift_attack', label: 'Drift Attack 90s', desc: '90s drift, near-miss & combo attack' },
  { id: 'endless', label: 'Endless Cruise', desc: 'Traffic, forks, tunnels & bridges' },
  { id: 'highway', label: 'Highway Drag', desc: 'Straight drag strip, dense traffic' },
  { id: 'drift_circuit', label: 'Drift Touge', desc: 'Traffic-free tight touge turns' },
  { id: 'city_map', label: 'Tokyo City', desc: '7-lane Tokyo streets & landmarks' },
  { id: 'osm_map', label: 'OSM Map', desc: 'Import any OpenStreetMap .osm file' },
];

function readInitialCustomization() {
  try {
    const raw = localStorage.getItem('wangan_cel_custom_v1');
    if (raw) return JSON.parse(raw);
  } catch {
    // Ignore
  }
  return {};
}

interface DriftGradeInfo {
  rank: 'B' | 'A' | 'S' | 'SS' | 'SSS';
  label: string;
  sfx: string;
  accentClass: string;
  borderClass: string;
  rankBgClass: string;
}

function getDriftGrade(effectivePoints: number): DriftGradeInfo {
  if (effectivePoints >= 5500) {
    return {
      rank: 'SSS',
      label: 'Wangan Legend!',
      sfx: 'ドドドド!!',
      accentClass: 'text-amber-300',
      borderClass: 'border-amber-400/75',
      rankBgClass: 'bg-amber-400 text-slate-950',
    };
  }
  if (effectivePoints >= 2800) {
    return {
      rank: 'SS',
      label: 'Kansei Drift!',
      sfx: 'ギュルルッ!',
      accentClass: 'text-fuchsia-300',
      borderClass: 'border-fuchsia-400/75',
      rankBgClass: 'bg-fuchsia-400 text-slate-950',
    };
  }
  if (effectivePoints >= 1200) {
    return {
      rank: 'S',
      label: 'S-Rank',
      sfx: 'ゴゴゴゴ',
      accentClass: 'text-cyan-300',
      borderClass: 'border-cyan-400/70',
      rankBgClass: 'bg-cyan-400 text-slate-950',
    };
  }
  if (effectivePoints >= 400) {
    return {
      rank: 'A',
      label: 'Tight Line',
      sfx: 'ズザザッ!',
      accentClass: 'text-sky-300',
      borderClass: 'border-sky-400/60',
      rankBgClass: 'bg-sky-400 text-slate-950',
    };
  }
  return {
    rank: 'B',
    label: 'Clean Slide',
    sfx: 'キィィッ!',
    accentClass: 'text-slate-200',
    borderClass: 'border-white/25',
    rankBgClass: 'bg-slate-200 text-slate-950',
  };
}

interface BankedDriftCallout {
  id: number;
  points: number;
  grade: DriftGradeInfo;
}

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<DriftGameEngine | null>(null);
  const initialCustom = useMemo(() => readInitialCustomization(), []);

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [selectedMode, setSelectedMode] = useState<GameMode>('drift_attack');
  const [selectedModelId, setSelectedModelId] = useState<CarModelId>(
    (initialCustom.modelId as CarModelId) || 'gt3_wangan'
  );
  const [selectedPaint, setSelectedPaint] = useState<CarPaintPreset>(
    CAR_PAINT_PRESETS.find((p) => p.id === initialCustom.paintId) || CAR_PAINT_PRESETS[0]
  );
  const [selectedWheel, setSelectedWheel] = useState<WheelPreset>(
    WHEEL_PRESETS.find((w) => w.id === initialCustom.wheelId) || WHEEL_PRESETS[0]
  );
  const [selectedUnderglow, setSelectedUnderglow] = useState<UnderglowPreset>(
    UNDERGLOW_PRESETS.find((u) => u.id === initialCustom.underglowId) || UNDERGLOW_PRESETS[0]
  );
  const [selectedAeroKit, setSelectedAeroKit] = useState<AeroKitId>(
    (initialCustom.aeroKitId as AeroKitId) || 'gt_wing'
  );
  const [selectedSmoke, setSelectedSmoke] = useState<DriftSmokePreset>(
    DRIFT_SMOKE_PRESETS.find((s) => s.id === (initialCustom.smokeId as DriftSmokePresetId)) ||
      DRIFT_SMOKE_PRESETS[0]
  );
  const [selectedWeather, setSelectedWeather] = useState<WeatherPreset>(
    (initialCustom.weather as WeatherPreset) || 'midnight_rain'
  );
  const [selectedRadio, setSelectedRadio] = useState<RadioChannel>(
    initialCustom.radio && initialCustom.radio !== 'custom'
      ? (initialCustom.radio as RadioChannel)
      : 'throwback'
  );
  const [plateText, setPlateText] = useState<string>(initialCustom.plate || 'せ 149');
  const [musicVol, setMusicVol] = useState<number>(
    typeof initialCustom.musicVol === 'number' ? initialCustom.musicVol : 0.55
  );
  const [sfxVol, setSfxVol] = useState<number>(
    typeof initialCustom.sfxVol === 'number' ? initialCustom.sfxVol : 0.45
  );
  const [speedLinesEnabled, setSpeedLinesEnabled] = useState<boolean>(
    typeof initialCustom.speedLinesEnabled === 'boolean' ? initialCustom.speedLinesEnabled : true
  );
  const [speedLinesIntensity, setSpeedLinesIntensity] = useState<number>(
    typeof initialCustom.speedLinesIntensity === 'number' ? initialCustom.speedLinesIntensity : 0.7
  );
  const [outlinesEnabled, setOutlinesEnabled] = useState<boolean>(
    typeof initialCustom.outlinesEnabled === 'boolean' ? initialCustom.outlinesEnabled : true
  );
  const [outlinesIntensity, setOutlinesIntensity] = useState<number>(
    typeof initialCustom.outlinesIntensity === 'number' ? initialCustom.outlinesIntensity : 1.0
  );

  const [cameraView, setCameraView] = useState<CameraView>('dynamic_hero');
  const [muted, setMuted] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [garageOpen, setGarageOpen] = useState(false);
  const [garageTab, setGarageTab] = useState<'visuals' | 'tuning'>('visuals');
  const [mixerOpen, setMixerOpen] = useState(false);

  // Graphics & Mobile Touch settings
  const [graphics, setGraphics] = useState<GraphicsSettings>({ ...GRAPHICS_PRESETS.high });
  const [isTouchDevice, setIsTouchDevice] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia?.('(pointer: coarse)').matches ||
      'ontouchstart' in window ||
      navigator.maxTouchPoints > 0
    );
  });
  const [touchControlsMode, setTouchControlsMode] = useState<TouchControlsMode>(
    (initialCustom.touchControlsMode as TouchControlsMode) || 'auto'
  );
  const [touchSteerMode, setTouchSteerMode] = useState<TouchSteerMode>(
    (initialCustom.touchSteerMode as TouchSteerMode) || 'arrows'
  );
  const [autoGas, setAutoGas] = useState<boolean>(
    typeof initialCustom.autoGas === 'boolean' ? initialCustom.autoGas : false
  );
  const [touchSteerState, setTouchSteerState] = useState<number>(0); // -1..1 visual indicator
  const [touchGasActive, setTouchGasActive] = useState(false);
  const [touchBrakeActive, setTouchBrakeActive] = useState(false);
  const [touchDriftActive, setTouchDriftActive] = useState(false);
  const [touchNitroActive, setTouchNitroActive] = useState(false);
  const steerPointerIdRef = useRef<number | null>(null);

  // Custom music upload + OpenStreetMap .osm map import
  const [customTracks, setCustomTracks] = useState<CustomTrackInfo[]>([]);
  const [activeCustomIdx, setActiveCustomIdx] = useState<number>(-1);
  const [musicError, setMusicError] = useState<string | null>(null);
  const musicInputRef = useRef<HTMLInputElement | null>(null);

  const [osmSummary, setOsmSummary] = useState<OsmMapSummary | null>(null);
  const [osmError, setOsmError] = useState<string | null>(null);
  const [osmLoading, setOsmLoading] = useState(false);
  const osmInputRef = useRef<HTMLInputElement | null>(null);

  // Photo mode controls
  const [photoZoom, setPhotoZoom] = useState(5.4);
  const [photoRoll, setPhotoRoll] = useState(0);
  const [photoFov, setPhotoFov] = useState(54);
  const [photoHideUi, setPhotoHideUi] = useState(false);
  const photoDraggingRef = useRef(false);
  const photoLastPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const selectedModeRef = useRef<GameMode>(selectedMode);
  selectedModeRef.current = selectedMode;
  const garageOpenRef = useRef<boolean>(garageOpen);
  garageOpenRef.current = garageOpen;
  const photoModeRef = useRef<boolean>(hud.photoMode);
  photoModeRef.current = hud.photoMode;

  const [bankedCallout, setBankedCallout] = useState<BankedDriftCallout | null>(null);
  const driftTrackerRef = useRef<{
    peakRaw: number;
    peakCombo: number;
    peakEffective: number;
    calloutSeq: number;
  }>({ peakRaw: 0, peakCombo: 1, peakEffective: 0, calloutSeq: 0 });

  useEffect(() => {
    if (hud.status !== 'playing') {
      driftTrackerRef.current.peakRaw = 0;
      driftTrackerRef.current.peakCombo = 1;
      driftTrackerRef.current.peakEffective = 0;
      setBankedCallout(null);
      return;
    }

    const effective = Math.round(hud.activeDriftPoints * hud.combo);
    if (hud.activeDriftPoints > 0) {
      if (effective >= driftTrackerRef.current.peakEffective) {
        driftTrackerRef.current.peakRaw = hud.activeDriftPoints;
        driftTrackerRef.current.peakCombo = hud.combo;
        driftTrackerRef.current.peakEffective = effective;
      }
      return;
    }

    if (driftTrackerRef.current.peakEffective >= 350) {
      const bankedPts = driftTrackerRef.current.peakEffective;
      const grade = getDriftGrade(bankedPts);
      const id = ++driftTrackerRef.current.calloutSeq;
      driftTrackerRef.current.peakRaw = 0;
      driftTrackerRef.current.peakCombo = 1;
      driftTrackerRef.current.peakEffective = 0;
      setBankedCallout({ id, points: bankedPts, grade });
    } else {
      driftTrackerRef.current.peakRaw = 0;
      driftTrackerRef.current.peakCombo = 1;
      driftTrackerRef.current.peakEffective = 0;
    }
  }, [hud.status, hud.activeDriftPoints, hud.combo]);

  useEffect(() => {
    if (!bankedCallout) return;
    const timer = window.setTimeout(() => {
      setBankedCallout((curr) => (curr?.id === bankedCallout.id ? null : curr));
    }, 1450);
    return () => window.clearTimeout(timer);
  }, [bankedCallout]);

  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    void document.fonts?.load('700 48px "Vazirmatn"').catch(() => {});

    const engine = new DriftGameEngine(mount, (snapshot) => {
      setHud(snapshot);
    });
    engineRef.current = engine;
    setGraphics(engine.getGraphicsSettings());

    const mq = window.matchMedia?.('(pointer: coarse)');
    const handlePointerMedia = () => {
      setIsTouchDevice(
        Boolean(mq?.matches || 'ontouchstart' in window || navigator.maxTouchPoints > 0)
      );
    };
    mq?.addEventListener?.('change', handlePointerMedia);

    const handleFirstGesture = () => {
      engine.unlockAudio();
      window.removeEventListener('pointerdown', handleFirstGesture);
      window.removeEventListener('keydown', handleFirstGesture);
    };
    window.addEventListener('pointerdown', handleFirstGesture, { passive: true });
    window.addEventListener('keydown', handleFirstGesture, { passive: true });

    return () => {
      mq?.removeEventListener?.('change', handlePointerMedia);
      window.removeEventListener('pointerdown', handleFirstGesture);
      window.removeEventListener('keydown', handleFirstGesture);
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    const updateKey = (code: string, down: boolean) => {
      const engine = engineRef.current;
      if (!engine) return;

      switch (code) {
        case 'KeyW':
        case 'ArrowUp':
          engine.controls.throttle = down;
          break;
        case 'KeyS':
        case 'ArrowDown':
          engine.controls.brake = down;
          break;
        case 'KeyA':
        case 'ArrowLeft':
          engine.controls.left = down;
          break;
        case 'KeyD':
        case 'ArrowRight':
          engine.controls.right = down;
          break;
        case 'Space':
          engine.controls.handbrake = down;
          break;
        case 'ShiftLeft':
        case 'ShiftRight':
          engine.controls.nitro = down;
          break;
        case 'KeyC':
          if (down) setCameraView(engine.cycleCameraView());
          break;
        case 'KeyM':
          if (down) setMuted(engine.toggleMute());
          break;
        case 'KeyH':
          if (down) setDockCollapsed((v) => !v);
          break;
        case 'KeyF':
          if (down && !garageOpenRef.current) {
            const next = !photoModeRef.current;
            setPhotoHideUi(false);
            engine.setPhotoMode(next);
          }
          break;
        case 'Enter':
          if (down && !garageOpenRef.current && !photoModeRef.current) {
            const st = engine.getStatus();
            if (st === 'menu' || st === 'gameover') {
              if (selectedModeRef.current === 'osm_map' && !engine.getOsmSummary()) {
                osmInputRef.current?.click();
              } else {
                engine.startGame(selectedModeRef.current);
              }
            }
          }
          break;
        case 'Escape':
        case 'KeyP':
          if (down) {
            if (photoModeRef.current) {
              setPhotoHideUi(false);
              engine.setPhotoMode(false);
            } else if (garageOpenRef.current) {
              setGarageOpen(false);
            } else {
              engine.togglePause();
            }
          }
          break;
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const activeTag = document.activeElement?.tagName;
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
      }
      if (!e.repeat) updateKey(e.code, true);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const activeTag = document.activeElement?.tagName;
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') return;
      updateKey(e.code, false);
    };
    const onBlur = () => {
      const engine = engineRef.current;
      if (!engine) return;
      engine.controls = {
        throttle: false,
        brake: false,
        left: false,
        right: false,
        handbrake: false,
        nitro: false,
      };
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  useEffect(() => {
    if (!mixerOpen || selectedRadio !== 'custom') return;
    const timer = window.setInterval(() => {
      const state = engineRef.current?.getCustomTracksState();
      if (state) {
        setCustomTracks(state.tracks);
        setActiveCustomIdx(state.activeIndex);
      }
    }, 800);
    return () => window.clearInterval(timer);
  }, [mixerOpen, selectedRadio]);

  const handleSelectModePreview = (mode: GameMode) => {
    setSelectedMode(mode);
    if (mode !== 'osm_map' || engineRef.current?.getOsmSummary()) {
      engineRef.current?.previewModeOnMenu(mode);
    }
  };

  const handleStart = (mode: GameMode) => {
    if (mode === 'osm_map' && !engineRef.current?.getOsmSummary()) {
      setOsmError('Select a .osm OpenStreetMap file first to drive it.');
      osmInputRef.current?.click();
      return;
    }
    setGarageOpen(false);
    setMixerOpen(false);
    setSelectedMode(mode);
    engineRef.current?.startGame(mode);
  };

  const handleSelectModel = (modelId: CarModelId) => {
    const spec = CAR_MODELS.find((m) => m.id === modelId);
    if (!spec || hud.careerPoints < spec.unlockPoints) return;
    setSelectedModelId(modelId);
    engineRef.current?.setCarModel(modelId);
  };

  const handleSelectPaint = (preset: CarPaintPreset) => {
    setSelectedPaint(preset);
    engineRef.current?.setPaintPreset(preset);
  };

  const handleSelectWheel = (preset: WheelPreset) => {
    setSelectedWheel(preset);
    engineRef.current?.setWheelPreset(preset);
  };

  const handleSelectUnderglow = (preset: UnderglowPreset) => {
    setSelectedUnderglow(preset);
    engineRef.current?.setUnderglowPreset(preset);
  };

  const handleSelectAeroKit = (kit: AeroKitId) => {
    setSelectedAeroKit(kit);
    engineRef.current?.setAeroKit(kit);
  };

  const handleSelectSmoke = (preset: DriftSmokePreset) => {
    setSelectedSmoke(preset);
    engineRef.current?.setSmokePreset(preset.id);
  };

  const handleSelectWeather = (weather: WeatherPreset) => {
    setSelectedWeather(weather);
    engineRef.current?.setWeather(weather);
  };

  const handleSelectRadio = (channel: RadioChannel) => {
    setSelectedRadio(channel);
    engineRef.current?.setRadioChannel(channel);
  };

  const handleMusicFilesChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0 || !engineRef.current) return;
    const valid = Array.from(files).filter(
      (f) => f.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac|aac|opus|webm)$/i.test(f.name)
    );
    if (valid.length === 0) {
      setMusicError('Please choose MP3, WAV, OGG, M4A, or FLAC audio files.');
      e.target.value = '';
      return;
    }
    setMusicError(null);
    const state = engineRef.current.addCustomMusicFiles(valid);
    setCustomTracks(state.tracks);
    setActiveCustomIdx(state.activeIndex);
    setSelectedRadio('custom');
    e.target.value = '';
  };

  const handleSelectCustomTrack = (index: number) => {
    if (!engineRef.current) return;
    const state = engineRef.current.selectCustomTrack(index);
    setCustomTracks(state.tracks);
    setActiveCustomIdx(state.activeIndex);
    setSelectedRadio('custom');
  };

  const handleNextCustomTrack = () => {
    if (!engineRef.current) return;
    const state = engineRef.current.nextCustomTrack();
    setCustomTracks(state.tracks);
    setActiveCustomIdx(state.activeIndex);
  };

  const handlePrevCustomTrack = () => {
    if (!engineRef.current) return;
    const state = engineRef.current.prevCustomTrack();
    setCustomTracks(state.tracks);
    setActiveCustomIdx(state.activeIndex);
  };

  const handleRemoveCustomTrack = (id: string) => {
    if (!engineRef.current) return;
    const state = engineRef.current.removeCustomTrack(id);
    setCustomTracks(state.tracks);
    setActiveCustomIdx(state.activeIndex);
    if (state.tracks.length === 0 && selectedRadio === 'custom') {
      setSelectedRadio('throwback');
    }
  };

  const handleOsmFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !engineRef.current) return;
    setOsmLoading(true);
    setOsmError(null);
    try {
      const xmlText = await file.text();
      const summary = engineRef.current.loadOsmMap(xmlText, file.name);
      setOsmSummary(summary);
      setSelectedMode('osm_map');
      if (hud.status === 'menu') {
        engineRef.current.previewModeOnMenu('osm_map');
      }
    } catch (err) {
      setOsmError(err instanceof Error ? err.message : 'Could not parse OpenStreetMap file.');
    } finally {
      setOsmLoading(false);
      e.target.value = '';
    }
  };

  const handleBuyUpgrade = (key: keyof UpgradeLevels) => {
    engineRef.current?.buyUpgrade(key);
  };

  const handlePlateChange = (val: string) => {
    const trimmed = val.slice(0, 8);
    setPlateText(trimmed);
    engineRef.current?.setPlateText(trimmed);
  };

  const handleMusicVol = (v: number) => {
    setMusicVol(v);
    engineRef.current?.saveAudioVolumes(v, sfxVol);
  };

  const handleSfxVol = (v: number) => {
    setSfxVol(v);
    engineRef.current?.saveAudioVolumes(musicVol, v);
  };

  const handleToggleSpeedLines = () => {
    const next = !speedLinesEnabled;
    setSpeedLinesEnabled(next);
    engineRef.current?.setVisualSettings({ speedLinesEnabled: next });
  };

  const handleSpeedLinesIntensity = (v: number) => {
    setSpeedLinesIntensity(v);
    engineRef.current?.setVisualSettings({ speedLinesIntensity: v });
  };

  const handleToggleOutlines = () => {
    const next = !outlinesEnabled;
    setOutlinesEnabled(next);
    engineRef.current?.setVisualSettings({ outlinesEnabled: next });
  };

  const handleOutlinesIntensity = (v: number) => {
    setOutlinesIntensity(v);
    engineRef.current?.setVisualSettings({ outlinesIntensity: v });
  };

  const handleCycleCamera = () => {
    if (!engineRef.current) return;
    setCameraView(engineRef.current.cycleCameraView());
  };

  const handleToggleMute = () => {
    if (!engineRef.current) return;
    setMuted(engineRef.current.toggleMute());
  };

  const handleEnterPhotoMode = () => {
    setGarageOpen(false);
    setMixerOpen(false);
    setPhotoZoom(5.4);
    setPhotoRoll(0);
    setPhotoFov(54);
    setPhotoHideUi(false);
    engineRef.current?.setPhotoMode(true);
  };

  const handleSaveSnapshot = () => {
    const url = engineRef.current?.captureSnapshotDataUrl();
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = `wangan-cel-drift-${Date.now()}.png`;
    a.click();
  };

  const saveTouchPref = (patch: Record<string, unknown>) => {
    try {
      const prev = JSON.parse(localStorage.getItem('wangan_cel_custom_v1') || '{}');
      localStorage.setItem('wangan_cel_custom_v1', JSON.stringify({ ...prev, ...patch }));
    } catch {
      // Ignore storage errors
    }
  };

  const handleSelectGraphicsPreset = (preset: 'low' | 'medium' | 'high') => {
    const next = { ...GRAPHICS_PRESETS[preset] };
    setGraphics(next);
    engineRef.current?.setGraphicsSettings(next);
  };

  const handleUpdateGraphics = (partial: Partial<GraphicsSettings>) => {
    setGraphics((prev) => {
      const next: GraphicsSettings = {
        ...prev,
        ...partial,
        preset: 'custom',
      };
      engineRef.current?.setGraphicsSettings(next);
      return next;
    });
  };

  const handleTouchControlsMode = (mode: TouchControlsMode) => {
    setTouchControlsMode(mode);
    saveTouchPref({ touchControlsMode: mode });
  };

  const handleTouchSteerMode = (mode: TouchSteerMode) => {
    setTouchSteerMode(mode);
    setTouchSteerState(0);
    if (engineRef.current) {
      engineRef.current.controls.left = false;
      engineRef.current.controls.right = false;
      engineRef.current.controls.steerAnalog = null;
    }
    saveTouchPref({ touchSteerMode: mode });
  };

  const handleToggleAutoGas = () => {
    const next = !autoGas;
    setAutoGas(next);
    if (!next && engineRef.current && !touchGasActive && !touchDriftActive && !touchNitroActive) {
      engineRef.current.controls.throttle = false;
    }
    saveTouchPref({ autoGas: next });
  };

  const showTouchHud =
    touchControlsMode === 'on' || (touchControlsMode === 'auto' && isTouchDevice);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (hud.status !== 'playing' || hud.photoMode) {
      engine.controls.steerAnalog = null;
      engine.controls.left = false;
      engine.controls.right = false;
      engine.controls.handbrake = false;
      engine.controls.nitro = false;
      engine.controls.brake = false;
      if (autoGas) engine.controls.throttle = false;
      setTouchSteerState(0);
      setTouchGasActive(false);
      setTouchBrakeActive(false);
      setTouchDriftActive(false);
      setTouchNitroActive(false);
      return;
    }
    if (showTouchHud && autoGas) {
      engine.controls.throttle = !touchBrakeActive || touchGasActive || touchDriftActive || touchNitroActive;
    }
  }, [
    hud.status,
    hud.photoMode,
    showTouchHud,
    autoGas,
    touchBrakeActive,
    touchGasActive,
    touchDriftActive,
    touchNitroActive,
  ]);

  const setTouchControl = (
    key: Exclude<keyof DriftGameEngine['controls'], 'steerAnalog'>,
    active: boolean
  ) => {
    if (engineRef.current) {
      engineRef.current.controls[key] = active;
    }
  };

  const updateSteerFromPointer = (clientX: number, rect: DOMRect) => {
    const engine = engineRef.current;
    if (!engine || rect.width <= 0) return;
    const norm = Math.max(-1, Math.min(1, ((clientX - rect.left) / rect.width) * 2 - 1));
    if (touchSteerMode === 'slider') {
      const deadzoned = Math.abs(norm) < 0.08 ? 0 : norm;
      engine.controls.steerAnalog = deadzoned;
      engine.controls.left = false;
      engine.controls.right = false;
      setTouchSteerState(deadzoned);
    } else {
      engine.controls.steerAnalog = null;
      const goLeft = norm < -0.06;
      const goRight = norm > 0.06;
      engine.controls.left = goLeft;
      engine.controls.right = goRight;
      setTouchSteerState(goLeft ? -1 : goRight ? 1 : 0);
    }
  };

  const releaseTouchSteer = () => {
    steerPointerIdRef.current = null;
    setTouchSteerState(0);
    if (engineRef.current) {
      engineRef.current.controls.left = false;
      engineRef.current.controls.right = false;
      engineRef.current.controls.steerAnalog = null;
    }
  };

  const activeMode = hud.status === 'menu' ? selectedMode : hud.mode;
  const activeBest = hud.bestScores[activeMode] ?? 0;

  const speedlineRays = useMemo(() => {
    return Array.from({ length: 44 }, (_, i) => {
      const deg = (i * 360) / 44 + ((i % 3) - 1) * 1.4;
      const rad = (deg * Math.PI) / 180;
      const inner = 35 + (i % 4) * 3.5;
      const outer = 75;
      const halfSpread = (0.011 + (i % 3) * 0.0055);
      const tipX = 50 + Math.cos(rad) * inner;
      const tipY = 50 + Math.sin(rad) * inner;
      const baseX1 = 50 + Math.cos(rad - halfSpread) * outer;
      const baseY1 = 50 + Math.sin(rad - halfSpread) * outer;
      const baseX2 = 50 + Math.cos(rad + halfSpread) * outer;
      const baseY2 = 50 + Math.sin(rad + halfSpread) * outer;
      const color = i % 5 === 0 ? '#f8fafc' : i % 2 === 0 ? '#38bdf8' : '#e879f9';
      return {
        points: `${tipX.toFixed(2)},${tipY.toFixed(2)} ${baseX1.toFixed(2)},${baseY1.toFixed(2)} ${baseX2.toFixed(2)},${baseY2.toFixed(2)}`,
        color,
      };
    });
  }, []);

  const showSpeedlines =
    speedLinesEnabled &&
    !hud.photoMode &&
    hud.status === 'playing' &&
    (hud.isBoosting || hud.isDrifting || hud.speedKmh >= 165);

  const speedlineOpacity = useMemo(() => {
    if (!showSpeedlines) return 0;
    const speedDrive = Math.max(0, Math.min(1, (hud.speedKmh - 155) / 140)) * 0.45;
    const boostDrive = hud.isBoosting ? 0.52 : 0;
    const driftDrive = hud.isDrifting ? 0.34 : 0;
    return Math.min(0.92, Math.max(0.1, (speedDrive + boostDrive + driftDrive) * speedLinesIntensity));
  }, [showSpeedlines, hud.speedKmh, hud.isBoosting, hud.isDrifting, speedLinesIntensity]);

  const edgeVignetteStreaks = useMemo(() => {
    return Array.from({ length: 32 }, (_, i) => {
      const deg = (i * 360) / 32 + ((i % 2) - 0.5) * 3.1;
      const rad = (deg * Math.PI) / 180;
      const inner = 47 + (i % 3) * 2.2;
      const outer = 74;
      const halfSpread = 0.0055 + (i % 4) * 0.0022;
      const tipX = 50 + Math.cos(rad) * inner;
      const tipY = 50 + Math.sin(rad) * inner;
      const baseX1 = 50 + Math.cos(rad - halfSpread) * outer;
      const baseY1 = 50 + Math.sin(rad - halfSpread) * outer;
      const baseX2 = 50 + Math.cos(rad + halfSpread) * outer;
      const baseY2 = 50 + Math.sin(rad + halfSpread) * outer;
      const color = i % 4 === 0 ? '#f8fafc' : i % 2 === 0 ? '#22d3ee' : '#e879f9';
      return {
        points: `${tipX.toFixed(2)},${tipY.toFixed(2)} ${baseX1.toFixed(2)},${baseY1.toFixed(2)} ${baseX2.toFixed(2)},${baseY2.toFixed(2)}`,
        color,
      };
    });
  }, []);

  const showEdgeVignette = !hud.photoMode && hud.status === 'playing';

  const edgeStreakOpacity = useMemo(() => {
    if (!showEdgeVignette) return 0;
    const speedFactor = Math.max(0, Math.min(1, (hud.speedKmh - 70) / 170));
    const actionBoost = (hud.isBoosting ? 0.16 : 0) + (hud.isDrifting ? 0.14 : 0);
    const base = 0.08 + speedFactor * 0.16 + actionBoost;
    const scale = speedLinesEnabled ? 0.45 + speedLinesIntensity * 0.55 : 0.25;
    return Math.min(0.42, base * scale);
  }, [showEdgeVignette, hud.speedKmh, hud.isBoosting, hud.isDrifting, speedLinesEnabled, speedLinesIntensity]);

  const liveDriftEffective = Math.round(hud.activeDriftPoints * hud.combo);
  const liveDriftGrade = useMemo(() => getDriftGrade(liveDriftEffective), [liveDriftEffective]);

  const activeMangaSfx = useMemo(() => {
    if (hud.photoMode || hud.status !== 'playing') return null;
    if (hud.isBoosting) {
      return { jp: 'ブォォン!!', sub: 'NITRO SURGE', color: 'text-cyan-300', border: 'border-cyan-400/60' };
    }
    if (hud.isDrifting && hud.driftAngleDeg >= 16) {
      return {
        jp: liveDriftGrade.sfx,
        sub: liveDriftGrade.label.toUpperCase(),
        color: liveDriftGrade.accentClass,
        border: liveDriftGrade.borderClass,
      };
    }
    return null;
  }, [hud.photoMode, hud.status, hud.isBoosting, hud.isDrifting, hud.driftAngleDeg, liveDriftGrade]);

  const minimapPath = useMemo(() => {
    if (hud.minimapCurve.length < 2) return '';
    return hud.minimapCurve
      .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x} ${-pt.z}`)
      .join(' ');
  }, [hud.minimapCurve]);

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#070a14] text-slate-100">
      {/* Offline Status Banner */}
      <OfflineIndicator />

      {/* Dedicated WebGL Mount Container */}
      <div ref={canvasMountRef} className="absolute inset-0 w-full h-full" />

      {/* Photo Mode Drag-to-Orbit Layer */}
      {hud.photoMode && (
        <div
          className="absolute inset-0 z-[15] cursor-grab active:cursor-grabbing touch-none"
          onPointerDown={(e) => {
            photoDraggingRef.current = true;
            photoLastPosRef.current = { x: e.clientX, y: e.clientY };
          }}
          onPointerMove={(e) => {
            if (!photoDraggingRef.current) return;
            const dx = e.clientX - photoLastPosRef.current.x;
            const dy = e.clientY - photoLastPosRef.current.y;
            photoLastPosRef.current = { x: e.clientX, y: e.clientY };
            engineRef.current?.orbitPhotoCamera(-dx * 0.007, dy * 0.005);
          }}
          onPointerUp={() => {
            photoDraggingRef.current = false;
          }}
          onPointerCancel={() => {
            photoDraggingRef.current = false;
          }}
          onWheel={(e) => {
            const next = Math.max(3.2, Math.min(11, photoZoom + e.deltaY * 0.004));
            setPhotoZoom(next);
            engineRef.current?.adjustPhotoSettings(next, undefined, undefined);
          }}
          onClick={() => {
            if (photoHideUi) setPhotoHideUi(false);
          }}
        />
      )}

      {/* Subtle Edge Vignette & Perimeter Anime Streaks */}
      {showEdgeVignette && (
        <div className="pointer-events-none absolute inset-0 z-[4]">
          <div
            className="absolute inset-0 transition-opacity duration-200"
            style={{
              opacity: hud.isBoosting || hud.isDrifting ? 0.92 : 0.72,
              background:
                'radial-gradient(ellipse at center, transparent 60%, rgba(5, 8, 22, 0.34) 84%, rgba(2, 4, 14, 0.72) 100%)',
            }}
          />
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            style={{ opacity: edgeStreakOpacity }}
            className={`absolute inset-0 w-full h-full ${hud.isBoosting || hud.isDrifting ? 'edge-vignette-streaks' : ''}`}
          >
            {edgeVignetteStreaks.map((r, idx) => (
              <polygon key={idx} points={r.points} fill={r.color} />
            ))}
          </svg>
        </div>
      )}

      {/* Anime Nitro / Drift / High-Speed Manga Speedlines */}
      {showSpeedlines && (
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          style={{ opacity: speedlineOpacity }}
          className="pointer-events-none absolute inset-0 w-full h-full z-[5] speedlines-active"
        >
          {speedlineRays.map((r, idx) => (
            <polygon key={idx} points={r.points} fill={r.color} />
          ))}
        </svg>
      )}

      {/* Graceful Fallback if WebGL unavailable */}
      {hud.webglFallback && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#070a14] p-6 text-center">
          <img
            src="/assets/aistudio/image-mPQm-lz2GBG6rlWkhXvsE-slot-0_ca3ff528.webp"
            alt="Midnight highway drift preview"
            className="max-w-xl w-full rounded-lg border border-slate-700/60 mb-6 object-cover"
          />
          <h1 className="font-display text-2xl font-bold text-white mb-2">
            WebGL Graphics Context Unavailable
          </h1>
          <p className="text-sm text-slate-300 max-w-md mb-5">
            Hardware or software WebGL rendering could not be initialized in this browser session.
          </p>
          <button
            onClick={() => window.location.reload()}
            className="px-5 py-2.5 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-sm hover:bg-cyan-400 transition-colors"
          >
            Reload Game
          </button>
        </div>
      )}

      {/* Top HUD Bar */}
      {!hud.photoMode && (
        <header className="pointer-events-none absolute top-0 left-0 right-0 z-10 flex items-center justify-between gap-2 sm:gap-4 px-3 py-2.5 sm:px-5 sm:py-4">
          <div className="pointer-events-auto flex items-center gap-2 sm:gap-3.5 bg-[#070b18]/88 border border-white/10 rounded-lg px-2.5 py-1.5 sm:px-4 sm:py-2 min-w-0">
            <span className="font-display text-sm sm:text-lg font-bold tracking-wide text-white whitespace-nowrap shrink-0">
              <span className="sm:hidden">Wangan</span>
              <span className="hidden sm:inline">Wangan Cel-Drift</span>
            </span>
            {hud.status !== 'menu' && (
              <>
                <span className="text-slate-600" aria-hidden="true">/</span>
                <div className="flex items-baseline gap-1 sm:gap-1.5">
                  <span className="hidden sm:inline text-xs text-slate-400">Score</span>
                  <span className="font-mono-tabular text-sm sm:text-base font-bold text-cyan-300">
                    {hud.score.toLocaleString()}
                  </span>
                </div>
                <span className="text-slate-600" aria-hidden="true">·</span>
                {hud.mode === 'drift_attack' ? (
                  <div className="flex items-baseline gap-1 sm:gap-1.5">
                    <span className="hidden sm:inline text-xs text-slate-400">Time</span>
                    <span
                      className={`font-mono-tabular text-sm sm:text-base font-bold ${
                        hud.timeLeft <= 15 ? 'text-rose-400' : 'text-white'
                      }`}
                    >
                      {hud.timeLeft}s
                    </span>
                  </div>
                ) : (
                  <div className="flex items-baseline gap-1 sm:gap-1.5">
                    <span className="hidden sm:inline text-xs text-slate-400">Distance</span>
                    <span className="font-mono-tabular text-sm sm:text-base font-bold text-white">
                      {hud.distanceKm.toFixed(2)} km
                    </span>
                  </div>
                )}
                <span className="hidden md:inline text-slate-600" aria-hidden="true">·</span>
                <span
                  dir="auto"
                  className="hidden md:inline text-xs font-medium text-fuchsia-300 whitespace-nowrap"
                >
                  {hud.mode === 'osm_map'
                    ? hud.routeLabel
                    : `${hud.routeLabel} · ${ZONE_LABELS[hud.zone]}`}
                </span>
              </>
            )}
          </div>

          <div className="pointer-events-auto relative flex items-center gap-1.5 sm:gap-2 shrink-0">
            <PWAInstallButton />
            {hud.status === 'playing' && (
              <button
                onClick={() => engineRef.current?.togglePause()}
                className="flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-lg bg-[#070b18]/88 border border-white/10 text-xs font-semibold text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                aria-label="Pause game"
              >
                <Pause className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Pause</span>
              </button>
            )}
            <button
              onClick={handleEnterPhotoMode}
              className="hidden sm:flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#070b18]/88 border border-white/10 text-xs font-semibold text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="Photo Mode (F)"
            >
              <Aperture className="w-3.5 h-3.5 text-fuchsia-400" />
              <span className="hidden md:inline">Photo</span>
            </button>
            <button
              onClick={handleCycleCamera}
              className="flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-lg bg-[#070b18]/88 border border-white/10 text-xs font-semibold text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              aria-label={`Camera: ${CAMERA_LABELS[cameraView]}`}
              title={CAMERA_LABELS[cameraView]}
            >
              <Camera className="w-3.5 h-3.5 text-cyan-400" />
              <span className="hidden sm:inline">{CAMERA_LABELS[cameraView]}</span>
            </button>
            <button
              onClick={() => setMixerOpen((v) => !v)}
              className="flex items-center justify-center w-9 h-9 rounded-lg bg-[#070b18]/88 border border-white/10 text-slate-200 hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
              aria-label="Game settings"
              title="Settings"
            >
              <SlidersHorizontal className="w-4 h-4 text-cyan-400" />
            </button>
            <button
              onClick={handleToggleMute}
              className="flex items-center justify-center w-9 h-9 rounded-lg bg-[#070b18]/88 border border-white/10 text-slate-200 hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            >
              {muted ? <VolumeX className="w-4 h-4 text-slate-400" /> : <Volume2 className="w-4 h-4 text-fuchsia-400" />}
            </button>

            {/* Settings Popover: Graphics, Mobile Controls, Anime Style, Weather, Radio & Audio */}
            {mixerOpen && (
              <div className="absolute right-0 top-11 w-[min(21rem,calc(100vw-1.5rem))] max-h-[78dvh] overflow-y-auto bg-[#090e1f] border border-white/15 rounded-xl p-4 z-30 space-y-4">
                <div className="flex items-center justify-between">
                  <span className="font-display text-xs font-bold uppercase tracking-wider text-white">
                    Settings
                  </span>
                  <button
                    onClick={() => setMixerOpen(false)}
                    className="text-slate-400 hover:text-white cursor-pointer"
                    aria-label="Close settings"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Wangan Radio Channels + Add Your Music */}
                <div>
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-300 mb-1.5">
                    <div className="flex items-center gap-1.5">
                      <Radio className="w-3.5 h-3.5 text-fuchsia-400" />
                      <span>Wangan Radio</span>
                    </div>
                    <button
                      onClick={() => musicInputRef.current?.click()}
                      className="flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/50 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/25 cursor-pointer"
                    >
                      <Upload className="w-3 h-3" />
                      <span>Add Music</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    {RADIO_CHANNELS.map((ch) => (
                      <button
                        key={ch.id}
                        onClick={() => handleSelectRadio(ch.id)}
                        className={`px-2 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer ${
                          selectedRadio === ch.id
                            ? 'border-fuchsia-400 bg-fuchsia-500/20 text-white'
                            : 'border-white/10 bg-slate-900 text-slate-300 hover:border-white/25'
                        }`}
                      >
                        {ch.name}
                      </button>
                    ))}
                  </div>

                  {musicError && (
                    <p className="mt-1.5 text-[11px] text-rose-400">{musicError}</p>
                  )}

                  {customTracks.length > 0 ? (
                    <div className="mt-2.5 rounded-lg bg-slate-950/90 border border-white/10 p-2 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Music className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                          <span className="text-[11px] font-medium text-white truncate">
                            {customTracks[activeCustomIdx]?.name || 'Select track'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={handlePrevCustomTrack}
                            className="p-1 rounded bg-slate-900 text-slate-300 hover:text-white cursor-pointer"
                            aria-label="Previous track"
                          >
                            <SkipBack className="w-3 h-3" />
                          </button>
                          <button
                            onClick={handleNextCustomTrack}
                            className="p-1 rounded bg-slate-900 text-slate-300 hover:text-white cursor-pointer"
                            aria-label="Next track"
                          >
                            <SkipForward className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                      <div className="max-h-24 overflow-y-auto space-y-1 pr-0.5">
                        {customTracks.map((track, idx) => (
                          <div
                            key={track.id}
                            className={`flex items-center justify-between gap-1.5 px-2 py-1 rounded text-[11px] ${
                              idx === activeCustomIdx && selectedRadio === 'custom'
                                ? 'bg-fuchsia-500/20 text-white'
                                : 'bg-slate-900/70 text-slate-300 hover:bg-slate-800/80'
                            }`}
                          >
                            <button
                              onClick={() => handleSelectCustomTrack(idx)}
                              className="flex-1 text-left truncate cursor-pointer"
                            >
                              {idx + 1}. {track.name}
                            </button>
                            <button
                              onClick={() => handleRemoveCustomTrack(track.id)}
                              className="text-slate-500 hover:text-rose-400 cursor-pointer shrink-0"
                              aria-label={`Remove ${track.name}`}
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    selectedRadio === 'custom' && (
                      <button
                        onClick={() => musicInputRef.current?.click()}
                        className="mt-2 w-full py-2 px-2.5 rounded-lg border border-dashed border-cyan-400/45 bg-cyan-500/10 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/20 cursor-pointer"
                      >
                        Upload MP3, WAV, or OGG songs to play here
                      </button>
                    )
                  )}
                </div>

                {/* Weather & Sky Presets */}
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-300 mb-1.5">
                    <CloudRain className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Sky &amp; Weather</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {WEATHER_PRESETS.map((w) => (
                      <button
                        key={w.id}
                        onClick={() => handleSelectWeather(w.id)}
                        className={`px-1.5 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer ${
                          selectedWeather === w.id
                            ? 'border-cyan-400 bg-cyan-500/20 text-white'
                            : 'border-white/10 bg-slate-900 text-slate-300 hover:border-white/25'
                        }`}
                      >
                        {w.name.split(' ')[0]}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Anime Style: Speed Lines & Cel Outlines */}
                <div className="space-y-3 border-t border-white/10 pt-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                    <Sparkles className="w-3.5 h-3.5 text-fuchsia-400" />
                    <span>Anime Style</span>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-slate-300">Speed Lines</span>
                      <button
                        onClick={handleToggleSpeedLines}
                        className={`px-2.5 py-0.5 rounded-md border text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                          speedLinesEnabled
                            ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                            : 'border-white/15 bg-slate-900 text-slate-400'
                        }`}
                      >
                        {speedLinesEnabled ? 'On' : 'Off'}
                      </button>
                    </div>
                    <div className={speedLinesEnabled ? '' : 'opacity-45 pointer-events-none'}>
                      <div className="flex justify-between text-[11px] text-slate-400 mb-0.5">
                        <span>Intensity</span>
                        <span className="font-mono-tabular text-cyan-300">
                          {Math.round(speedLinesIntensity * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.1}
                        max={1.0}
                        step={0.05}
                        value={speedLinesIntensity}
                        onChange={(e) => handleSpeedLinesIntensity(Number(e.target.value))}
                        className="w-full accent-cyan-400 cursor-pointer"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-slate-300">Cel Outlines</span>
                      <button
                        onClick={handleToggleOutlines}
                        className={`px-2.5 py-0.5 rounded-md border text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                          outlinesEnabled
                            ? 'border-fuchsia-400 bg-fuchsia-500/20 text-fuchsia-200'
                            : 'border-white/15 bg-slate-900 text-slate-400'
                        }`}
                      >
                        {outlinesEnabled ? 'On' : 'Off'}
                      </button>
                    </div>
                    <div className={outlinesEnabled ? '' : 'opacity-45 pointer-events-none'}>
                      <div className="flex justify-between text-[11px] text-slate-400 mb-0.5">
                        <span>Thickness</span>
                        <span className="font-mono-tabular text-fuchsia-300">
                          {Math.round(outlinesIntensity * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.25}
                        max={1.75}
                        step={0.05}
                        value={outlinesIntensity}
                        onChange={(e) => handleOutlinesIntensity(Number(e.target.value))}
                        className="w-full accent-fuchsia-400 cursor-pointer"
                      />
                    </div>
                  </div>
                </div>

                {/* Graphics & Weak Device Optimization */}
                <div className="space-y-2.5 border-t border-white/10 pt-3">
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-300">
                    <div className="flex items-center gap-1.5">
                      <Cpu className="w-3.5 h-3.5 text-cyan-400" />
                      <span>Graphics Quality</span>
                    </div>
                    {graphics.preset === 'custom' && (
                      <span className="text-[10px] font-mono-tabular text-fuchsia-300 uppercase">Custom</span>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'low', label: 'Low (Fast)' },
                        { id: 'medium', label: 'Medium' },
                        { id: 'high', label: 'High' },
                      ] as const
                    ).map((p) => (
                      <button
                        key={p.id}
                        onClick={() => handleSelectGraphicsPreset(p.id)}
                        className={`px-1.5 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                          graphics.preset === p.id
                            ? 'border-cyan-400 bg-cyan-500/20 text-white'
                            : 'border-white/10 bg-slate-900 text-slate-300 hover:border-white/25'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] text-slate-400 mb-0.5">
                      <span>Resolution Scale</span>
                      <span className="font-mono-tabular text-cyan-300">
                        {Math.round(graphics.resolutionScale * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.6}
                      max={1.0}
                      step={0.05}
                      value={graphics.resolutionScale}
                      onChange={(e) => handleUpdateGraphics({ resolutionScale: Number(e.target.value) })}
                      className="w-full accent-cyan-400 cursor-pointer"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      onClick={() => handleUpdateGraphics({ bloomEnabled: !graphics.bloomEnabled })}
                      className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer ${
                        graphics.bloomEnabled
                          ? 'border-fuchsia-400 bg-fuchsia-500/20 text-white'
                          : 'border-white/10 bg-slate-900 text-slate-400'
                      }`}
                    >
                      <span>Bloom</span>
                      <span className="font-mono-tabular">{graphics.bloomEnabled ? 'On' : 'Off'}</span>
                    </button>
                    <button
                      onClick={() => handleUpdateGraphics({ shadowsEnabled: !graphics.shadowsEnabled })}
                      className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer ${
                        graphics.shadowsEnabled
                          ? 'border-cyan-400 bg-cyan-500/20 text-white'
                          : 'border-white/10 bg-slate-900 text-slate-400'
                      }`}
                    >
                      <span>Shadows</span>
                      <span className="font-mono-tabular">{graphics.shadowsEnabled ? 'On' : 'Off'}</span>
                    </button>
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                      <span>Draw Distance</span>
                      <span className="font-mono-tabular text-slate-300">{graphics.drawDistance}m</span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {[
                        { dist: 420, label: 'Near' },
                        { dist: 560, label: 'Med' },
                        { dist: 750, label: 'Far' },
                      ].map((d) => (
                        <button
                          key={d.dist}
                          onClick={() =>
                            handleUpdateGraphics({
                              drawDistance: d.dist,
                              particleScale: d.dist === 420 ? 0.35 : d.dist === 560 ? 0.65 : 1.0,
                            })
                          }
                          className={`px-1.5 py-1 rounded-md border text-[11px] font-medium cursor-pointer ${
                            graphics.drawDistance === d.dist
                              ? 'border-cyan-400 bg-cyan-500/20 text-white'
                              : 'border-white/10 bg-slate-900 text-slate-400 hover:border-white/25'
                          }`}
                        >
                          {d.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Mobile & Touch Controls */}
                <div className="space-y-2.5 border-t border-white/10 pt-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                    <Smartphone className="w-3.5 h-3.5 text-fuchsia-400" />
                    <span>Touch Controls</span>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'auto', label: 'Auto' },
                        { id: 'on', label: 'Always On' },
                        { id: 'off', label: 'Off' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        onClick={() => handleTouchControlsMode(m.id)}
                        className={`px-1.5 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer ${
                          touchControlsMode === m.id
                            ? 'border-cyan-400 bg-cyan-500/20 text-white'
                            : 'border-white/10 bg-slate-900 text-slate-300 hover:border-white/25'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: 'arrows', label: 'Slide Pad' },
                        { id: 'slider', label: 'Analog Steer' },
                      ] as const
                    ).map((s) => (
                      <button
                        key={s.id}
                        onClick={() => handleTouchSteerMode(s.id)}
                        className={`px-2 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer ${
                          touchSteerMode === s.id
                            ? 'border-fuchsia-400 bg-fuchsia-500/20 text-white'
                            : 'border-white/10 bg-slate-900 text-slate-300 hover:border-white/25'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-slate-300">Auto-Accelerate (Mobile)</span>
                    <button
                      onClick={handleToggleAutoGas}
                      className={`px-2.5 py-0.5 rounded-md border text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                        autoGas
                          ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                          : 'border-white/15 bg-slate-900 text-slate-400'
                      }`}
                    >
                      {autoGas ? 'On' : 'Off'}
                    </button>
                  </div>
                </div>

                <div className="space-y-2.5 border-t border-white/10 pt-3">
                  <div>
                    <div className="flex justify-between text-xs text-slate-300 mb-1">
                      <span>Music</span>
                      <span className="font-mono-tabular text-fuchsia-300">{Math.round(musicVol * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={musicVol}
                      onChange={(e) => handleMusicVol(Number(e.target.value))}
                      className="w-full accent-fuchsia-400 cursor-pointer"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-xs text-slate-300 mb-1">
                      <span>Engine &amp; Drift SFX</span>
                      <span className="font-mono-tabular text-cyan-300">{Math.round(sfxVol * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={sfxVol}
                      onChange={(e) => handleSfxVol(Number(e.target.value))}
                      className="w-full accent-cyan-400 cursor-pointer"
                    />
                  </div>
                </div>

                {/* Install App / PWA */}
                <div className="border-t border-white/10 pt-3 flex flex-col gap-1.5">
                  <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                    Progressive Web App
                  </span>
                  <PWAInstallButton className="w-full justify-center" />
                </div>
              </div>
            )}
          </div>
        </header>
      )}

      {/* Photo Mode HUD Overlay */}
      {hud.photoMode && !photoHideUi && (
        <div className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-between p-5">
          <div className="pointer-events-auto flex items-center justify-between">
            <div className="bg-[#070b18]/90 border border-white/12 rounded-lg px-4 py-2 text-xs text-slate-200">
              <span className="font-display font-bold text-white mr-2">Photo Mode</span>
              <span className="text-slate-400">Drag to orbit · Scroll to zoom</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setPhotoHideUi(true)}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#070b18]/90 border border-white/12 text-xs font-semibold text-slate-200 hover:bg-slate-800 cursor-pointer"
              >
                <EyeOff className="w-3.5 h-3.5" />
                <span>Hide UI</span>
              </button>
              <button
                onClick={handleSaveSnapshot}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-400 text-slate-950 text-xs font-bold hover:bg-cyan-300 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Save PNG</span>
              </button>
              <button
                onClick={() => engineRef.current?.setPhotoMode(false)}
                className="flex items-center gap-1 px-3 py-2 rounded-lg bg-[#070b18]/90 border border-white/12 text-xs font-semibold text-slate-200 hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Exit</span>
              </button>
            </div>
          </div>

          <div className="pointer-events-auto mx-auto bg-[#070b18]/90 border border-white/12 rounded-xl px-5 py-3 flex flex-wrap items-center gap-6">
            <label className="flex items-center gap-2.5 text-xs text-slate-300">
              <span>Zoom</span>
              <input
                type="range"
                min={3.2}
                max={11}
                step={0.1}
                value={photoZoom}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setPhotoZoom(v);
                  engineRef.current?.adjustPhotoSettings(v, undefined, undefined);
                }}
                className="w-24 accent-cyan-400 cursor-pointer"
              />
            </label>
            <label className="flex items-center gap-2.5 text-xs text-slate-300">
              <span>Tilt</span>
              <input
                type="range"
                min={-0.35}
                max={0.35}
                step={0.02}
                value={photoRoll}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setPhotoRoll(v);
                  engineRef.current?.adjustPhotoSettings(undefined, v, undefined);
                }}
                className="w-24 accent-fuchsia-400 cursor-pointer"
              />
            </label>
            <label className="flex items-center gap-2.5 text-xs text-slate-300">
              <span>FOV</span>
              <input
                type="range"
                min={32}
                max={90}
                step={1}
                value={photoFov}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setPhotoFov(v);
                  engineRef.current?.adjustPhotoSettings(undefined, undefined, v);
                }}
                className="w-24 accent-cyan-400 cursor-pointer"
              />
            </label>
          </div>
        </div>
      )}

      {/* Top-Left Upcoming Curve Radar Minimap & Active Rival Duel (Gameplay) */}
      {!hud.photoMode && hud.status === 'playing' && (
        <div className="pointer-events-none absolute top-14 sm:top-20 left-3 sm:left-5 z-10 flex flex-col gap-2">
          <div className="bg-[#070b18]/86 border border-white/12 rounded-xl p-2 sm:p-2.5 w-24 sm:w-28">
            <div className="flex items-center justify-between text-[10px] sm:text-[11px] font-semibold text-slate-300 mb-1">
              <span>Route</span>
              {hud.upcomingTurnDir === 'left' && (
                <span className="flex items-center gap-0.5 text-cyan-300">
                  <CornerUpLeft className="w-3 h-3" /> Left
                </span>
              )}
              {hud.upcomingTurnDir === 'right' && (
                <span className="flex items-center gap-0.5 text-fuchsia-300">
                  Right <CornerUpRight className="w-3 h-3" />
                </span>
              )}
              {hud.upcomingTurnDir === 'straight' && (
                <span className="text-slate-400">Clear</span>
              )}
            </div>
            <svg
              viewBox={
                hud.mode === 'city_map' || hud.mode === 'osm_map'
                  ? '-64 -64 128 128'
                  : '-52 -225 104 240'
              }
              className={`w-full h-18 sm:h-24 ${
                hud.mode === 'city_map' || hud.mode === 'osm_map'
                  ? 'overflow-hidden rounded-lg bg-[#050814]'
                  : 'overflow-visible'
              }`}
            >
              {(hud.mode === 'city_map' || hud.mode === 'osm_map') &&
                hud.minimapSegments.map((seg, idx) => (
                  <g key={`seg-${idx}`}>
                    <line
                      x1={seg.x1}
                      y1={-seg.z1}
                      x2={seg.x2}
                      y2={-seg.z2}
                      stroke="#1e293b"
                      strokeWidth="9"
                      strokeLinecap="round"
                    />
                    <line
                      x1={seg.x1}
                      y1={-seg.z1}
                      x2={seg.x2}
                      y2={-seg.z2}
                      stroke="#38bdf8"
                      strokeWidth="1.1"
                      strokeOpacity="0.35"
                    />
                  </g>
                ))}
              {minimapPath && (
                <>
                  <path
                    d={minimapPath}
                    fill="none"
                    stroke="#1e293b"
                    strokeWidth="15"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d={minimapPath}
                    fill="none"
                    stroke={hud.inDriftZone ? '#ec4899' : '#38bdf8'}
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeOpacity="0.85"
                  />
                </>
              )}
              {hud.minimapBlips.map((b, idx) => {
                if (b.kind === 'checkpoint') {
                  return (
                    <circle
                      key={`cp-${idx}`}
                      cx={b.x}
                      cy={-b.z}
                      r="5.2"
                      fill="#ec4899"
                      stroke="#22d3ee"
                      strokeWidth="2"
                    />
                  );
                }
                if (b.kind === 'zone') {
                  return (
                    <circle
                      key={`z-${idx}`}
                      cx={b.x}
                      cy={-b.z}
                      r="5.5"
                      fill="none"
                      stroke="#ec4899"
                      strokeWidth="2.4"
                    />
                  );
                }
                if (b.kind === 'toll') {
                  return (
                    <rect
                      key={`toll-${idx}`}
                      x={b.x - 8}
                      y={-b.z - 2}
                      width="16"
                      height="4"
                      fill="#10b981"
                    />
                  );
                }
                if (b.kind === 'fork') {
                  return (
                    <polygon
                      key={`fork-${idx}`}
                      points={`${b.x},${-b.z - 6} ${b.x - 6},${-b.z} ${b.x},${-b.z + 6} ${b.x + 6},${-b.z}`}
                      fill="#22d3ee"
                      stroke="#ec4899"
                      strokeWidth="1.5"
                    />
                  );
                }
                return (
                  <rect
                    key={`t-${idx}`}
                    x={b.x - 2.3}
                    y={-b.z - 3.2}
                    width="4.6"
                    height="6.4"
                    rx="1"
                    fill="#94a3b8"
                  />
                );
              })}
              <polygon
                points="0,-8 -5,4 0,1.5 5,4"
                fill="#22d3ee"
                stroke="#070b18"
                strokeWidth="1.2"
              />
            </svg>
          </div>
        </div>
      )}

      {/* Flanking Manga Onomatopoeia SFX Stamp (Upper-Left Flank, Clear of Center Car) */}
      {activeMangaSfx && (
        <div
          className={`pointer-events-none hidden sm:flex flex-col items-start absolute top-20 left-5 z-10 px-3 py-1.5 rounded bg-[#070b18]/85 border ${activeMangaSfx.border} -skew-x-6 anime-callout-pop`}
        >
          <span
            className={`font-display text-lg font-extrabold tracking-wider leading-none ${activeMangaSfx.color}`}
            style={{ textShadow: '2px 2px 0 #050814' }}
          >
            {activeMangaSfx.jp}
          </span>
          <span className="font-display text-[10px] font-bold tracking-widest text-slate-300 mt-0.5">
            {activeMangaSfx.sub}
          </span>
        </div>
      )}

      {/* Active Drift, Manga Rank Callouts & Event Banner (Top-Center, Clear of Mobile Minimap & Speedo) */}
      {!hud.photoMode &&
        hud.status === 'playing' &&
        (hud.isDrifting ||
          hud.activeDriftPoints > 0 ||
          hud.inDriftZone ||
          hud.eventBanner ||
          bankedCallout) && (
          <div
            className={`pointer-events-none absolute left-1/2 -translate-x-1/2 z-10 flex flex-col items-center gap-1.5 text-center ${
              showTouchHud ? 'top-36 sm:top-20' : 'top-20'
            }`}
          >
            {(hud.isDrifting || hud.activeDriftPoints > 0 || hud.inDriftZone) && (
              <div
                className={`bg-[#070b18]/90 border rounded-lg px-5 py-2 ${
                  hud.inDriftZone ? 'border-pink-400/75' : liveDriftGrade.borderClass
                }`}
              >
                <div className="flex items-center justify-center gap-2 text-xs font-semibold">
                  <span
                    className={`font-display font-extrabold px-1.5 py-0.5 rounded-sm text-[11px] leading-none -skew-x-6 ${liveDriftGrade.rankBgClass}`}
                  >
                    {liveDriftGrade.rank}
                  </span>
                  <span className={`font-display font-bold tracking-wide ${liveDriftGrade.accentClass}`}>
                    {hud.inDriftZone ? `2x Zone · ${liveDriftGrade.label}` : liveDriftGrade.label}
                  </span>
                  <span className="text-slate-500" aria-hidden="true">·</span>
                  <span className="font-mono-tabular text-slate-200">{hud.driftAngleDeg}°</span>
                  <span className="text-slate-500" aria-hidden="true">·</span>
                  <span className="font-mono-tabular text-cyan-300">x{hud.combo}</span>
                </div>
                <div className="flex items-baseline justify-center gap-2.5 mt-0.5">
                  <span className="font-mono-tabular text-2xl font-bold text-white">
                    +{hud.activeDriftPoints.toLocaleString()}
                  </span>
                  <span className={`font-display text-xs font-bold tracking-wider ${liveDriftGrade.accentClass}`}>
                    {liveDriftGrade.sfx}
                  </span>
                </div>
              </div>
            )}

            {bankedCallout && !(hud.isDrifting || hud.activeDriftPoints > 0) && (
              <div
                key={bankedCallout.id}
                className={`anime-callout-pop bg-[#070b18]/92 border ${bankedCallout.grade.borderClass} rounded-lg px-5 py-2`}
              >
                <div className="flex items-center justify-center gap-2.5">
                  <span
                    className={`font-display text-sm font-black px-2 py-0.5 rounded-sm ${bankedCallout.grade.rankBgClass}`}
                  >
                    {bankedCallout.grade.rank}-RANK
                  </span>
                  <span
                    className={`font-display text-base font-extrabold tracking-wide uppercase ${bankedCallout.grade.accentClass}`}
                  >
                    {bankedCallout.grade.label}
                  </span>
                  <span className="font-display text-sm font-bold text-white/90">
                    {bankedCallout.grade.sfx}
                  </span>
                </div>
                <div className="font-mono-tabular text-xs font-bold text-cyan-300 mt-0.5">
                  +{bankedCallout.points.toLocaleString()} BANKED
                </div>
              </div>
            )}

            {hud.eventBanner && (
              <div
                className={`font-display text-sm font-bold tracking-wider px-4 py-1 rounded bg-[#070b18]/88 border ${
                  hud.eventBannerTone === 'magenta'
                    ? 'border-fuchsia-400/50 text-fuchsia-300'
                    : hud.eventBannerTone === 'amber'
                      ? 'border-amber-400/50 text-amber-300'
                      : 'border-cyan-400/50 text-cyan-300'
                }`}
              >
                {hud.eventBanner}
              </div>
            )}
          </div>
        )}

      {/* Title Menu Overlay (Responsive on Mobile & Desktop) */}
      {!hud.photoMode && hud.status === 'menu' && !garageOpen && (
        <div className="pointer-events-auto absolute top-14 sm:top-20 left-3 right-3 sm:right-auto sm:left-5 z-10 sm:w-full sm:max-w-sm max-h-[calc(100dvh-4.5rem)] overflow-y-auto bg-[#070b18]/90 border border-white/12 rounded-xl p-4 sm:p-5">
          <h1 className="font-display text-2xl font-bold text-white tracking-tight leading-tight mb-1.5">
            Midnight Expressway Drift
          </h1>
          <p className="text-xs text-slate-300 leading-relaxed mb-4">
            Pick your run: weave straight Wangan highway traffic, carve technical drift touge bends, or explore city free-roam.
          </p>

          <div className="grid grid-cols-2 gap-1.5 mb-3">
            {MODE_OPTIONS.map((m) => {
              const active = selectedMode === m.id;
              return (
                <button
                  key={m.id}
                  onClick={() => handleSelectModePreview(m.id)}
                  className={`text-left px-3 py-2 rounded-lg border transition-colors cursor-pointer ${
                    active
                      ? 'bg-cyan-500/20 border-cyan-400 text-white'
                      : 'bg-slate-900/80 border-white/10 text-slate-300 hover:border-white/25'
                  }`}
                >
                  <div className="font-display text-xs font-bold leading-tight">{m.label}</div>
                  <div className="text-[11px] text-slate-400 leading-tight mt-0.5">{m.desc}</div>
                </button>
              );
            })}
          </div>

          {selectedMode === 'osm_map' && (
            <div className="mb-3 rounded-lg border border-cyan-400/30 bg-slate-900/90 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-cyan-200 min-w-0">
                  <MapPin className="w-3.5 h-3.5 text-fuchsia-400 shrink-0" />
                  <span className="truncate">
                    {osmSummary ? osmSummary.name : 'OpenStreetMap XML (.osm)'}
                  </span>
                </div>
                <button
                  onClick={() => osmInputRef.current?.click()}
                  disabled={osmLoading}
                  className="flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-500/20 border border-cyan-400/60 text-[11px] font-semibold text-cyan-100 hover:bg-cyan-500/30 cursor-pointer shrink-0 disabled:opacity-50"
                >
                  <Upload className="w-3 h-3" />
                  <span>{osmLoading ? 'Loading...' : osmSummary ? 'Replace .osm' : 'Load .osm'}</span>
                </button>
              </div>
              {osmSummary ? (
                <div className="text-[11px] font-mono-tabular text-slate-300">
                  {osmSummary.roadCount} roads · {osmSummary.buildingCount} buildings
                  {osmSummary.autoBuildingCount > 0
                    ? ` (${osmSummary.realBuildingCount} OSM + ${osmSummary.autoBuildingCount} city blocks)`
                    : ''}{' '}
                  · {osmSummary.spanMeters}m span
                </div>
              ) : (
                <div className="text-[11px] text-slate-400">
                  Export an area from OpenStreetMap as a <span className="font-mono-tabular text-slate-200">.osm</span> file and drive its streets.
                </div>
              )}
              {osmError && <div className="text-[11px] text-rose-400">{osmError}</div>}
            </div>
          )}

          <div className="flex gap-2 mb-4">
            <button
              onClick={() => handleStart(selectedMode)}
              className="flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-gradient-to-r from-cyan-400 to-fuchsia-500 text-slate-950 font-display text-base font-bold tracking-wide hover:brightness-110 transition-all cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>Start Run</span>
            </button>
            <button
              onClick={() => setGarageOpen(true)}
              className="flex items-center justify-center gap-1.5 py-2.5 px-3.5 rounded-lg bg-slate-800 border border-white/12 text-slate-100 text-xs font-semibold hover:bg-slate-700 transition-colors cursor-pointer"
            >
              <Wrench className="w-4 h-4 text-cyan-300" />
              <span>Garage</span>
            </button>
          </div>

          <div className="flex items-center justify-between text-xs text-slate-400 border-t border-white/10 pt-3">
            <span>Best ({MODE_OPTIONS.find((x) => x.id === selectedMode)?.label})</span>
            <span className="font-mono-tabular font-semibold text-slate-200">
              {activeBest.toLocaleString()}
            </span>
          </div>
          <div className="flex items-center justify-between text-xs text-slate-400 mt-1.5">
            <span>Career Points</span>
            <span className="font-mono-tabular font-semibold text-cyan-300">
              {hud.careerPoints.toLocaleString()}
            </span>
          </div>
        </div>
      )}

      {/* Garage Modal: Visuals (Cars, Paint, Aero Kits, Wheels, Underglow, Plate) + Performance Tuning */}
      {garageOpen && (
        <div className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-[#04060e]/75 p-4">
          <div className="w-full max-w-2xl max-h-[88vh] overflow-y-auto bg-[#090e1f] border border-white/15 rounded-xl p-6">
            <div className="flex items-center justify-between border-b border-white/10 pb-3 mb-4">
              <div>
                <h2 className="font-display text-xl font-bold text-white">Midnight Garage</h2>
                <p className="text-xs text-slate-400">
                  Career Points:{' '}
                  <span className="font-mono-tabular font-semibold text-cyan-300">
                    {hud.careerPoints.toLocaleString()}
                  </span>
                </p>
              </div>
              <div className="flex items-center gap-2">
                <div className="flex bg-slate-900 border border-white/10 rounded-lg p-0.5">
                  <button
                    onClick={() => setGarageTab('visuals')}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                      garageTab === 'visuals'
                        ? 'bg-cyan-500 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Cars &amp; Aero
                  </button>
                  <button
                    onClick={() => setGarageTab('tuning')}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                      garageTab === 'tuning'
                        ? 'bg-fuchsia-500 text-white'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Tuning
                  </button>
                </div>
                <button
                  onClick={() => setGarageOpen(false)}
                  className="p-2 rounded-lg bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
                  aria-label="Close garage"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {garageTab === 'visuals' ? (
              <>
                <div className="mb-5">
                  <div className="text-xs font-semibold text-slate-300 mb-2">Select Machine</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {CAR_MODELS.map((spec) => {
                      const unlocked = hud.careerPoints >= spec.unlockPoints;
                      const active = selectedModelId === spec.id;
                      return (
                        <button
                          key={spec.id}
                          disabled={!unlocked}
                          onClick={() => handleSelectModel(spec.id)}
                          className={`text-left px-3 py-2.5 rounded-lg border transition-colors ${
                            active
                              ? 'bg-cyan-500/15 border-cyan-400 text-white'
                              : unlocked
                                ? 'bg-slate-900/80 border-white/10 text-slate-200 hover:border-white/30 cursor-pointer'
                                : 'bg-slate-950/60 border-white/5 text-slate-500 cursor-not-allowed'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-0.5">
                            <span className="font-display text-sm font-bold truncate">{spec.name}</span>
                            {!unlocked ? (
                              <span className="flex items-center gap-1 text-[11px] font-mono-tabular text-amber-300 shrink-0">
                                <Lock className="w-3 h-3" />
                                {spec.unlockPoints.toLocaleString()}
                              </span>
                            ) : (
                              <span className="text-[11px] font-mono-tabular text-cyan-300/80 shrink-0">
                                {Math.round(spec.topSpeedMs * 3.6)} km/h
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-400 truncate">{spec.subtitle}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 mb-5">
                  <div>
                    <div className="text-xs font-semibold text-slate-300 mb-2">Aero Kit &amp; Wing</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {AERO_KITS.map((kit) => (
                        <button
                          key={kit.id}
                          onClick={() => handleSelectAeroKit(kit.id)}
                          className={`text-left px-2.5 py-2 rounded-lg border text-xs cursor-pointer ${
                            selectedAeroKit === kit.id
                              ? 'border-cyan-400 bg-cyan-500/20 text-white'
                              : 'border-white/15 bg-slate-900 text-slate-300 hover:border-white/30'
                          }`}
                        >
                          <div className="font-semibold">{kit.name}</div>
                          <div className="text-[10px] text-slate-400">{kit.desc}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="text-xs font-semibold text-slate-300 mb-2">Paint Finish</div>
                    <div className="flex flex-wrap gap-2 mb-4">
                      {CAR_PAINT_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          onClick={() => handleSelectPaint(preset)}
                          title={preset.name}
                          className={`w-8 h-8 rounded-lg border-2 cursor-pointer transition-transform ${
                            selectedPaint.id === preset.id
                              ? 'border-white scale-110'
                              : 'border-white/20 hover:scale-105'
                          }`}
                          style={{ backgroundColor: preset.swatchColor }}
                        />
                      ))}
                    </div>

                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                      License Plate Tag
                    </label>
                    <input
                      type="text"
                      maxLength={8}
                      value={plateText}
                      onChange={(e) => handlePlateChange(e.target.value)}
                      placeholder="せ 149"
                      className="w-full px-3 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-sm font-mono-tabular text-white focus:outline-none focus:border-cyan-400"
                    />
                  </div>

                  <div>
                    <div className="text-xs font-semibold text-slate-300 mb-2">Underglow Neon</div>
                    <div className="flex flex-wrap gap-1.5">
                      {UNDERGLOW_PRESETS.map((glow) => (
                        <button
                          key={glow.id}
                          onClick={() => handleSelectUnderglow(glow)}
                          className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                            selectedUnderglow.id === glow.id
                              ? 'border-cyan-400 bg-cyan-500/20 text-white'
                              : 'border-white/15 bg-slate-900 text-slate-300 hover:border-white/30'
                          }`}
                        >
                          {glow.name}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="text-xs font-semibold text-slate-300 mb-2">Wheels</div>
                    <div className="flex flex-wrap gap-1.5">
                      {WHEEL_PRESETS.map((w) => (
                        <button
                          key={w.id}
                          onClick={() => handleSelectWheel(w)}
                          className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                            selectedWheel.id === w.id
                              ? 'border-fuchsia-400 bg-fuchsia-500/20 text-white'
                              : 'border-white/15 bg-slate-900 text-slate-300 hover:border-white/30'
                          }`}
                        >
                          {w.name}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="mb-5">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-slate-300">Drift Smoke &amp; Trail Color</span>
                    <span className="text-xs text-cyan-300 font-medium">{selectedSmoke.name}</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {DRIFT_SMOKE_PRESETS.map((preset) => {
                      const active = selectedSmoke.id === preset.id;
                      return (
                        <button
                          key={preset.id}
                          onClick={() => handleSelectSmoke(preset)}
                          className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                            active
                              ? 'border-cyan-400 bg-cyan-500/20 text-white'
                              : 'border-white/15 bg-slate-900 text-slate-300 hover:border-white/30'
                          }`}
                        >
                          <span
                            className="w-4 h-4 rounded-sm border border-white/30 shrink-0"
                            style={{ background: preset.swatch }}
                          />
                          <span className="truncate">{preset.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            ) : (
              <div className="space-y-3 mb-5">
                {(
                  [
                    {
                      key: 'turbo',
                      name: 'Twin-Turbo Upgrade',
                      desc: '+16 km/h top speed & +8% acceleration per stage',
                    },
                    {
                      key: 'suspension',
                      name: 'Drift Coilovers',
                      desc: '+8% cornering agility & drift control per stage',
                    },
                    {
                      key: 'nitro',
                      name: 'Nitrous Bottle',
                      desc: '+22% faster drift Nitro recharge & longer boost',
                    },
                  ] as const
                ).map((item) => {
                  const lvl = hud.upgrades[item.key];
                  const maxed = lvl >= 3;
                  const cost = maxed ? 0 : UPGRADE_COSTS[lvl];
                  const affordable = !maxed && hud.careerPoints >= cost;
                  return (
                    <div
                      key={item.key}
                      className="flex items-center justify-between gap-4 p-4 rounded-xl bg-slate-900/90 border border-white/10"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <Zap className="w-4 h-4 text-cyan-400" />
                          <span className="font-display text-sm font-bold text-white">{item.name}</span>
                          <span className="font-mono-tabular text-xs text-fuchsia-300">
                            Stage {lvl}/3
                          </span>
                        </div>
                        <p className="text-xs text-slate-400 mt-0.5">{item.desc}</p>
                        <div className="flex gap-1.5 mt-2">
                          {[0, 1, 2].map((i) => (
                            <div
                              key={i}
                              className={`h-1.5 w-10 rounded-sm ${
                                i < lvl ? 'bg-cyan-400' : 'bg-slate-700'
                              }`}
                            />
                          ))}
                        </div>
                      </div>
                      <button
                        disabled={!affordable}
                        onClick={() => handleBuyUpgrade(item.key)}
                        className={`px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap ${
                          maxed
                            ? 'bg-slate-800 text-slate-400 cursor-default'
                            : affordable
                              ? 'bg-cyan-400 text-slate-950 hover:bg-cyan-300 cursor-pointer'
                              : 'bg-slate-800/70 text-slate-500 cursor-not-allowed'
                        }`}
                      >
                        {maxed ? 'Maxed' : `Install · ${cost.toLocaleString()}`}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex justify-end gap-2.5 border-t border-white/10 pt-4">
              <button
                onClick={() => setGarageOpen(false)}
                className="px-4 py-2 rounded-lg border border-white/15 text-sm font-semibold text-slate-200 hover:bg-slate-800 cursor-pointer"
              >
                Done
              </button>
              {hud.status === 'menu' && (
                <button
                  onClick={() => handleStart(selectedMode)}
                  className="flex items-center gap-2 px-5 py-2 rounded-lg bg-cyan-400 text-slate-950 font-display text-sm font-bold hover:bg-cyan-300 cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>Start Run</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Pause Modal */}
      {!hud.photoMode && hud.status === 'paused' && !garageOpen && (
        <div className="pointer-events-auto absolute inset-0 z-20 flex items-center justify-center bg-[#04060e]/75 p-4">
          <div className="w-full max-w-xs bg-[#090e1f] border border-white/15 rounded-xl p-6 text-center">
            <h2 className="font-display text-2xl font-bold text-white mb-1">Run Paused</h2>
            <p className="text-xs text-slate-400 mb-5">
              Score {hud.score.toLocaleString()} · {hud.nearMissCount} Near Misses
            </p>
            <div className="flex flex-col gap-2.5">
              <button
                onClick={() => engineRef.current?.togglePause()}
                className="w-full py-2.5 px-4 rounded-lg bg-cyan-400 text-slate-950 font-semibold text-sm hover:bg-cyan-300 transition-colors cursor-pointer"
              >
                Resume
              </button>
              <button
                onClick={handleEnterPhotoMode}
                className="w-full flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-lg bg-fuchsia-500/20 border border-fuchsia-400/50 text-fuchsia-200 font-semibold text-sm hover:bg-fuchsia-500/30 transition-colors cursor-pointer"
              >
                <Aperture className="w-4 h-4" />
                <span>Photo Mode</span>
              </button>
              <button
                onClick={() => handleStart(hud.mode)}
                className="w-full py-2.5 px-4 rounded-lg bg-slate-800 text-slate-100 font-semibold text-sm hover:bg-slate-700 transition-colors cursor-pointer"
              >
                Restart
              </button>
              <button
                onClick={() => engineRef.current?.returnToMenu()}
                className="w-full py-2.5 px-4 rounded-lg border border-white/10 text-slate-300 font-semibold text-sm hover:bg-slate-800/60 transition-colors cursor-pointer"
              >
                Return to Menu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Game Over Summary */}
      {!hud.photoMode && hud.status === 'gameover' && (
        <div className="pointer-events-auto absolute inset-0 z-20 flex items-center justify-center bg-[#04060e]/78 p-4">
          <div className="w-full max-w-sm bg-[#090e1f] border border-fuchsia-500/35 rounded-xl p-6">
            <div className="text-xs text-fuchsia-300 font-semibold mb-1">Midnight Run Complete</div>
            <h2 className="font-display text-3xl font-bold text-white mb-4">
              {hud.score.toLocaleString()} pts
            </h2>

            <div className="grid grid-cols-3 gap-3 border-y border-white/10 py-3 mb-5 text-center">
              <div>
                <div className="text-xs text-slate-400">Distance</div>
                <div className="font-mono-tabular text-sm font-bold text-white">
                  {hud.distanceKm.toFixed(2)} km
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Near Misses</div>
                <div className="font-mono-tabular text-sm font-bold text-amber-300">
                  {hud.nearMissCount}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Best</div>
                <div className="font-mono-tabular text-sm font-bold text-fuchsia-300">
                  {activeBest.toLocaleString()}
                </div>
              </div>
            </div>

            <div className="flex gap-2.5">
              <button
                onClick={() => handleStart(hud.mode)}
                className="flex-1 flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-lg bg-cyan-400 text-slate-950 font-semibold text-sm hover:bg-cyan-300 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Play Again</span>
              </button>
              <button
                onClick={() => engineRef.current?.returnToMenu()}
                className="py-2.5 px-4 rounded-lg border border-white/15 text-slate-200 font-semibold text-sm hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Menu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Speedometer & Nitro Cluster: Top-Right when Touch HUD is active, Bottom-Right on Desktop */}
      {!hud.photoMode && hud.status === 'playing' && (
        <div
          className={`pointer-events-none absolute z-10 bg-[#070b18]/88 border border-white/12 rounded-xl ${
            showTouchHud
              ? 'top-14 right-3 sm:top-20 sm:right-5 px-3 py-2 min-w-[136px] sm:min-w-[172px]'
              : 'bottom-5 right-5 px-4 py-3 min-w-[196px]'
          }`}
        >
          <div className="flex items-baseline justify-between gap-3 mb-1">
            <div className="flex items-baseline gap-1">
              <span
                className={`font-mono-tabular font-bold text-white leading-none ${
                  showTouchHud ? 'text-2xl sm:text-3xl' : 'text-3xl'
                }`}
              >
                {hud.speedKmh}
              </span>
              <span className="text-[10px] sm:text-xs font-semibold text-slate-400">KM/H</span>
            </div>
            <span className="font-mono-tabular text-xs sm:text-sm font-bold text-cyan-300">
              {hud.gear === 0 ? 'R' : `G${hud.gear}`}
            </span>
          </div>

          <div className="w-full h-1.5 bg-slate-800 rounded-sm overflow-hidden mb-1.5">
            <div
              className="h-full bg-gradient-to-r from-cyan-400 via-fuchsia-400 to-rose-500 transition-transform duration-75 origin-left"
              style={{ transform: `scaleX(${hud.rpmRatio})` }}
            />
          </div>

          <div className="flex items-center justify-between text-[10px] sm:text-[11px] text-slate-400 mb-0.5">
            <span>{showTouchHud ? 'Nitro' : 'Nitro (Shift)'}</span>
            <span className="font-mono-tabular text-cyan-300">{hud.nitro}%</span>
          </div>
          <div className="w-full h-1.5 bg-slate-800 rounded-sm overflow-hidden">
            <div
              className={`h-full transition-transform duration-75 origin-left ${
                hud.isBoosting ? 'bg-fuchsia-400' : 'bg-cyan-400'
              }`}
              style={{ transform: `scaleX(${hud.nitro / 100})` }}
            />
          </div>
        </div>
      )}

      {/* Two-Thumb Ergonomic Mobile / Touch Arcade Controls */}
      {showTouchHud && !hud.photoMode && hud.status === 'playing' && (
        <>
          {/* Left Thumb: Slideable Dual Steer Pad OR Analog Steer Slider */}
          <div className="pointer-events-auto absolute bottom-4 left-3 sm:left-5 pb-[env(safe-area-inset-bottom)] z-10 touch-none select-none">
            {touchSteerMode === 'slider' ? (
              <div
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  steerPointerIdRef.current = e.pointerId;
                  updateSteerFromPointer(e.clientX, e.currentTarget.getBoundingClientRect());
                }}
                onPointerMove={(e) => {
                  if (steerPointerIdRef.current !== e.pointerId) return;
                  updateSteerFromPointer(e.clientX, e.currentTarget.getBoundingClientRect());
                }}
                onPointerUp={(e) => {
                  if (steerPointerIdRef.current === e.pointerId) releaseTouchSteer();
                }}
                onPointerCancel={(e) => {
                  if (steerPointerIdRef.current === e.pointerId) releaseTouchSteer();
                }}
                className="relative w-48 h-20 rounded-xl bg-[#070b18]/86 border border-white/15 flex items-center justify-between px-4 overflow-hidden cursor-ew-resize"
              >
                <span className="font-display text-sm font-bold text-slate-400 pointer-events-none">◀</span>
                <div className="absolute left-1/2 top-3 bottom-3 w-px bg-white/15 -translate-x-1/2 pointer-events-none" />
                <div
                  className="absolute top-1/2 left-1/2 w-12 h-12 -mt-6 -ml-6 rounded-lg bg-cyan-400/25 border-2 border-cyan-400 flex items-center justify-center pointer-events-none"
                  style={{ transform: `translateX(${touchSteerState * 64}px)` }}
                >
                  <div className="w-1.5 h-5 rounded-full bg-cyan-300" />
                </div>
                <span className="font-display text-sm font-bold text-slate-400 pointer-events-none">▶</span>
              </div>
            ) : (
              <div
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  steerPointerIdRef.current = e.pointerId;
                  updateSteerFromPointer(e.clientX, e.currentTarget.getBoundingClientRect());
                }}
                onPointerMove={(e) => {
                  if (steerPointerIdRef.current !== e.pointerId) return;
                  updateSteerFromPointer(e.clientX, e.currentTarget.getBoundingClientRect());
                }}
                onPointerUp={(e) => {
                  if (steerPointerIdRef.current === e.pointerId) releaseTouchSteer();
                }}
                onPointerCancel={(e) => {
                  if (steerPointerIdRef.current === e.pointerId) releaseTouchSteer();
                }}
                className="w-44 h-20 rounded-xl bg-[#070b18]/86 border border-white/15 grid grid-cols-2 overflow-hidden"
              >
                <div
                  className={`flex items-center justify-center border-r border-white/12 text-xl font-bold transition-colors ${
                    touchSteerState < 0 ? 'bg-cyan-400 text-slate-950' : 'text-white'
                  }`}
                >
                  ◀
                </div>
                <div
                  className={`flex items-center justify-center text-xl font-bold transition-colors ${
                    touchSteerState > 0 ? 'bg-cyan-400 text-slate-950' : 'text-white'
                  }`}
                >
                  ▶
                </div>
              </div>
            )}
          </div>

          {/* Right Thumb: Staggered Nitro / Drift / Brake / Gas Pedals */}
          <div className="pointer-events-auto absolute bottom-4 right-3 sm:right-5 pb-[env(safe-area-inset-bottom)] z-10 grid grid-cols-2 gap-2 touch-none select-none">
            <button
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                setTouchNitroActive(true);
                setTouchControl('throttle', true);
                setTouchControl('nitro', true);
              }}
              onPointerUp={() => {
                setTouchNitroActive(false);
                setTouchControl('nitro', false);
                if (!autoGas && !touchGasActive && !touchDriftActive) {
                  setTouchControl('throttle', false);
                }
              }}
              onPointerCancel={() => {
                setTouchNitroActive(false);
                setTouchControl('nitro', false);
                if (!autoGas && !touchGasActive && !touchDriftActive) {
                  setTouchControl('throttle', false);
                }
              }}
              className={`w-16 h-12 rounded-xl border font-display text-xs font-bold tracking-wider transition-colors ${
                touchNitroActive || hud.isBoosting
                  ? 'bg-cyan-400 border-cyan-300 text-slate-950'
                  : 'bg-[#070b18]/88 border-cyan-400/50 text-cyan-300'
              }`}
            >
              NITRO
            </button>
            <button
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                setTouchDriftActive(true);
                setTouchControl('throttle', true);
                setTouchControl('handbrake', true);
              }}
              onPointerUp={() => {
                setTouchDriftActive(false);
                setTouchControl('handbrake', false);
                if (!autoGas && !touchGasActive && !touchNitroActive) {
                  setTouchControl('throttle', false);
                }
              }}
              onPointerCancel={() => {
                setTouchDriftActive(false);
                setTouchControl('handbrake', false);
                if (!autoGas && !touchGasActive && !touchNitroActive) {
                  setTouchControl('throttle', false);
                }
              }}
              className={`w-20 h-12 rounded-xl border font-display text-xs font-bold tracking-wider transition-colors ${
                touchDriftActive
                  ? 'bg-fuchsia-500 border-fuchsia-300 text-white'
                  : 'bg-[#070b18]/88 border-fuchsia-400/50 text-fuchsia-300'
              }`}
            >
              DRIFT
            </button>
            <button
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                setTouchBrakeActive(true);
                setTouchControl('brake', true);
                if (autoGas && !touchGasActive && !touchDriftActive && !touchNitroActive) {
                  setTouchControl('throttle', false);
                }
              }}
              onPointerUp={() => {
                setTouchBrakeActive(false);
                setTouchControl('brake', false);
              }}
              onPointerCancel={() => {
                setTouchBrakeActive(false);
                setTouchControl('brake', false);
              }}
              className={`w-16 h-16 rounded-xl border font-display text-xs font-bold tracking-wider transition-colors ${
                touchBrakeActive
                  ? 'bg-rose-500 border-rose-300 text-white'
                  : 'bg-[#070b18]/88 border-rose-400/45 text-rose-300'
              }`}
            >
              BRAKE
            </button>
            <button
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                setTouchGasActive(true);
                setTouchControl('throttle', true);
              }}
              onPointerUp={() => {
                setTouchGasActive(false);
                if (!autoGas && !touchDriftActive && !touchNitroActive) {
                  setTouchControl('throttle', false);
                }
              }}
              onPointerCancel={() => {
                setTouchGasActive(false);
                if (!autoGas && !touchDriftActive && !touchNitroActive) {
                  setTouchControl('throttle', false);
                }
              }}
              className={`w-20 h-16 rounded-xl border font-display text-sm font-extrabold tracking-wider transition-colors ${
                touchGasActive || (autoGas && !touchBrakeActive)
                  ? 'bg-white border-white text-slate-950'
                  : 'bg-[#070b18]/88 border-white/25 text-white'
              }`}
            >
              {autoGas && !touchGasActive ? 'AUTO' : 'GAS'}
            </button>
          </div>
        </>
      )}

      {/* Collapsible Bottom Control Dock */}
      {!hud.photoMode && (
        <div
          className={`pointer-events-auto fixed bottom-4 z-10 hidden md:flex flex-col transition-transform duration-200 ${
            hud.status === 'playing'
              ? 'left-5 items-start'
              : 'left-1/2 -translate-x-1/2 items-center'
          } ${dockCollapsed ? 'translate-y-[calc(100%-34px)]' : 'translate-y-0'}`}
        >
          <button
            onClick={() => setDockCollapsed((v) => !v)}
            className="flex items-center gap-1.5 px-3 py-1 rounded-t-lg bg-[#070b18]/90 border border-b-0 border-white/12 text-[11px] font-medium text-slate-300 hover:text-white cursor-pointer"
          >
            {dockCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            <span>{dockCollapsed ? 'Show Garage Bar' : 'Hide Controls'}</span>
          </button>

          <div className="flex items-center gap-4 bg-[#070b18]/90 border border-white/12 rounded-xl px-4 py-2.5">
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-400 whitespace-nowrap">Paint</span>
              <div className="flex items-center gap-1.5">
                {CAR_PAINT_PRESETS.map((preset) => {
                  const active = preset.id === selectedPaint.id;
                  return (
                    <button
                      key={preset.id}
                      onClick={() => handleSelectPaint(preset)}
                      title={preset.name}
                      aria-label={preset.name}
                      className={`w-5 h-5 rounded-md border transition-transform cursor-pointer ${
                        active ? 'border-white scale-110' : 'border-white/25 hover:scale-105'
                      }`}
                      style={{ backgroundColor: preset.swatchColor }}
                    />
                  );
                })}
              </div>
            </div>

            <div className="h-4 w-px bg-white/10" aria-hidden="true" />

            <button
              onClick={() => setGarageOpen(true)}
              className="flex items-center gap-1.5 text-xs font-semibold text-cyan-300 hover:text-cyan-200 whitespace-nowrap cursor-pointer"
            >
              <Wrench className="w-3.5 h-3.5" />
              <span>Garage &amp; Tuning</span>
            </button>

            <div className="h-4 w-px bg-white/10" aria-hidden="true" />

            <div className="flex items-center gap-2 text-xs text-slate-300 whitespace-nowrap">
              <span className="font-mono-tabular text-slate-100">WASD</span>
              <span className="text-slate-500">·</span>
              <span className="font-mono-tabular text-fuchsia-300">Space Drift</span>
              <span className="text-slate-500">·</span>
              <span className="font-mono-tabular text-cyan-300">Shift Nitro</span>
              <span className="text-slate-500">·</span>
              <span className="font-mono-tabular text-slate-200">F Photo</span>
            </div>
          </div>
        </div>
      )}

      {/* Hidden File Pickers for Custom Music & OpenStreetMap (.osm) Import */}
      <input
        ref={musicInputRef}
        type="file"
        accept="audio/*"
        multiple
        onChange={handleMusicFilesChange}
        className="hidden"
      />
      <input
        ref={osmInputRef}
        type="file"
        accept=".osm,.xml,application/xml,text/xml"
        onChange={handleOsmFileChange}
        className="hidden"
      />
    </div>
  );
}
