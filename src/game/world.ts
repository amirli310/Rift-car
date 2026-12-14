import * as THREE from 'three';
import {
  createAnimeBuildingMaterial,
  createAsphaltTexture,
  createBuildingFacadeTexture,
  createInkEdgeLineMaterial,
  createInkOutlineMaterial,
  createNeonSignTexture,
  createToonGradientMap,
} from './materials';
import { RoadProfile, SceneryZone, WeatherPreset } from './types';

export const ROAD_WIDTH = 20.4;
export const DRIVABLE_HALF_WIDTH = 9.4;
export const LANE_OFFSETS = [-7.6, -3.8, 0, 3.8, 7.6];
export const SLOT_STEP = 12;
const SLOT_COUNT = 60; // Divisible by 4 for lamp cadence

// --- Active Highway Spline & Smooth C1 Fork Blending ---
let activeProfile: RoadProfile = 'mixed';
let prevProfile: RoadProfile = 'mixed';
let blendStartZ = 0;
let isBlending = false;
const BLEND_LEN = 120;

export function setRoadProfileImmediate(profile: RoadProfile): void {
  activeProfile = profile;
  prevProfile = profile;
  isBlending = false;
  blendStartZ = 0;
}

export function getActiveRoadProfile(): RoadProfile {
  return activeProfile;
}

export function startForkTransition(nextProfile: RoadProfile, forkZ: number): void {
  if (activeProfile === nextProfile && !isBlending) return;
  prevProfile = activeProfile;
  activeProfile = nextProfile;
  blendStartZ = forkZ;
  isBlending = true;
}

export function finishForkTransitionIfPassed(playerZ: number): void {
  if (isBlending && playerZ < blendStartZ - BLEND_LEN - 65) {
    prevProfile = activeProfile;
    isBlending = false;
  }
}

function evalProfileX(p: RoadProfile, z: number): number {
  if (p === 'straight') return 0;
  if (p === 'wangan_fork') {
    return Math.sin(z * 0.0045) * 14;
  }
  if (p === 'drift_turns') {
    return (
      Math.sin(z * 0.021) * 22 +
      Math.sin(z * 0.0105 + 1.3) * 28 +
      Math.sin(z * 0.036 + 0.5) * 8.5 +
      Math.cos(z * 0.0055) * 14
    );
  }
  if (p === 'c1_fork') {
    return (
      Math.sin(z * 0.0195) * 24 +
      Math.sin(z * 0.010 + 1.2) * 26 +
      Math.sin(z * 0.032 + 0.4) * 8.0
    );
  }
  // Default 'mixed'
  return (
    Math.sin(z * 0.0155) * 24 +
    Math.sin(z * 0.0082 + 0.9) * 26 +
    Math.sin(z * 0.026 + 0.3) * 6.5
  );
}

function evalProfileDXDZ(p: RoadProfile, z: number): number {
  if (p === 'straight') return 0;
  if (p === 'wangan_fork') {
    return Math.cos(z * 0.0045) * 14 * 0.0045;
  }
  if (p === 'drift_turns') {
    return (
      Math.cos(z * 0.021) * 22 * 0.021 +
      Math.cos(z * 0.0105 + 1.3) * 28 * 0.0105 +
      Math.cos(z * 0.036 + 0.5) * 8.5 * 0.036 -
      Math.sin(z * 0.0055) * 14 * 0.0055
    );
  }
  if (p === 'c1_fork') {
    return (
      Math.cos(z * 0.0195) * 24 * 0.0195 +
      Math.cos(z * 0.010 + 1.2) * 26 * 0.010 +
      Math.cos(z * 0.032 + 0.4) * 8.0 * 0.032
    );
  }
  return (
    Math.cos(z * 0.0155) * 24 * 0.0155 +
    Math.cos(z * 0.0082 + 0.9) * 26 * 0.0082 +
    Math.cos(z * 0.026 + 0.3) * 6.5 * 0.026
  );
}

function evalProfileD2XDZ2(p: RoadProfile, z: number): number {
  if (p === 'straight') return 0;
  if (p === 'wangan_fork') {
    return -Math.sin(z * 0.0045) * 14 * 0.0045 * 0.0045;
  }
  if (p === 'drift_turns') {
    return (
      -Math.sin(z * 0.021) * 22 * 0.021 * 0.021 -
      Math.sin(z * 0.0105 + 1.3) * 28 * 0.0105 * 0.0105 -
      Math.sin(z * 0.036 + 0.5) * 8.5 * 0.036 * 0.036 -
      Math.cos(z * 0.0055) * 14 * 0.0055 * 0.0055
    );
  }
  if (p === 'c1_fork') {
    return (
      -Math.sin(z * 0.0195) * 24 * 0.0195 * 0.0195 -
      Math.sin(z * 0.010 + 1.2) * 26 * 0.010 * 0.010 -
      Math.sin(z * 0.032 + 0.4) * 8.0 * 0.032 * 0.032
    );
  }
  return (
    -Math.sin(z * 0.0155) * 24 * 0.0155 * 0.0155 -
    Math.sin(z * 0.0082 + 0.9) * 26 * 0.0082 * 0.0082 -
    Math.sin(z * 0.026 + 0.3) * 6.5 * 0.026 * 0.026
  );
}

export function getRoadCenterX(z: number): number {
  if (!isBlending) return evalProfileX(activeProfile, z);
  const u = THREE.MathUtils.clamp((blendStartZ - z) / BLEND_LEN, 0, 1);
  const s = u * u * (3 - 2 * u);
  return (1 - s) * evalProfileX(prevProfile, z) + s * evalProfileX(activeProfile, z);
}

export function getRoadSlopeDXDZ(z: number): number {
  if (!isBlending) return evalProfileDXDZ(activeProfile, z);
  const u = THREE.MathUtils.clamp((blendStartZ - z) / BLEND_LEN, 0, 1);
  const s = u * u * (3 - 2 * u);
  const ds = u > 0 && u < 1 ? (6 * u - 6 * u * u) * (-1 / BLEND_LEN) : 0;
  const x0 = evalProfileX(prevProfile, z);
  const x1 = evalProfileX(activeProfile, z);
  return (
    (1 - s) * evalProfileDXDZ(prevProfile, z) +
    s * evalProfileDXDZ(activeProfile, z) +
    (x1 - x0) * ds
  );
}

export function getRoadYaw(z: number): number {
  return Math.atan(getRoadSlopeDXDZ(z));
}

export function getRoadCurvature(z: number): number {
  if (!isBlending) return evalProfileD2XDZ2(activeProfile, z);
  const u = THREE.MathUtils.clamp((blendStartZ - z) / BLEND_LEN, 0, 1);
  const s = u * u * (3 - 2 * u);
  const ds = u > 0 && u < 1 ? (6 * u - 6 * u * u) * (-1 / BLEND_LEN) : 0;
  const d2s = u > 0 && u < 1 ? (6 - 12 * u) / (BLEND_LEN * BLEND_LEN) : 0;
  const x0 = evalProfileX(prevProfile, z);
  const x1 = evalProfileX(activeProfile, z);
  const dx0 = evalProfileDXDZ(prevProfile, z);
  const dx1 = evalProfileDXDZ(activeProfile, z);
  return (
    (1 - s) * evalProfileD2XDZ2(prevProfile, z) +
    s * evalProfileD2XDZ2(activeProfile, z) +
    2 * (dx1 - dx0) * ds +
    (x1 - x0) * d2s
  );
}

export function getZoneForSlot(slotIdx: number): SceneryZone {
  if (activeProfile === 'drift_turns') {
    const forwardIdx = -slotIdx;
    const c = ((forwardIdx % 64) + 64) % 64;
    return c >= 44 ? 'bridge' : 'city';
  }
  const forwardIdx = -slotIdx;
  const cycle = ((forwardIdx % 64) + 64) % 64;
  if (cycle >= 28 && cycle <= 43) return 'tunnel';
  if (cycle >= 44) return 'bridge';
  return 'city';
}

export function getSceneryZoneAtZ(z: number): SceneryZone {
  return getZoneForSlot(Math.floor(z / SLOT_STEP));
}

export function getDriftZoneInfoAtZ(z: number): { active: boolean; zoneId: number } {
  if (activeProfile === 'straight') return { active: false, zoneId: -1 };
  const slotIdx = Math.floor(z / SLOT_STEP);
  const forwardIdx = -slotIdx;
  if (forwardIdx < 8) return { active: false, zoneId: -1 };

  if (activeProfile === 'drift_turns') {
    const c24 = ((forwardIdx % 24) + 24) % 24;
    return { active: c24 >= 8 && c24 <= 14, zoneId: Math.floor(forwardIdx / 24) };
  }

  const cycle32 = ((forwardIdx % 32) + 32) % 32;
  return { active: cycle32 >= 12 && cycle32 <= 17, zoneId: Math.floor(forwardIdx / 32) };
}

export function getNextDriftZoneZ(playerZ: number): number {
  if (activeProfile === 'straight') return playerZ + 9999;
  const forwardSlot = Math.floor(-playerZ / SLOT_STEP);
  const step = activeProfile === 'drift_turns' ? 24 : 32;
  const startOff = activeProfile === 'drift_turns' ? 8 : 12;
  const baseBlock = Math.floor(forwardSlot / step);
  let targetSlot = baseBlock * step + startOff;
  if (targetSlot < forwardSlot - 5) targetSlot += step;
  return -targetSlot * SLOT_STEP;
}

export function getTollSlotAtZ(z: number): number {
  const slotIdx = Math.floor(z / SLOT_STEP);
  const forwardIdx = -slotIdx;
  if (forwardIdx < 6) return -1;
  if (activeProfile === 'straight') {
    const c32 = ((forwardIdx % 32) + 32) % 32;
    return c32 === 22 ? Math.floor(forwardIdx / 32) : -1;
  }
  const c64 = ((forwardIdx % 64) + 64) % 64;
  if (c64 === 8 || c64 === 52) return Math.floor(forwardIdx / 32);
  return -1;
}

export function getNextTollZ(playerZ: number): number {
  const forwardSlot = Math.floor(-playerZ / SLOT_STEP);
  if (activeProfile === 'straight') {
    const b = Math.floor(forwardSlot / 32);
    let t = b * 32 + 22;
    if (t < forwardSlot) t += 32;
    return -t * SLOT_STEP;
  }
  const b = Math.floor(forwardSlot / 64);
  const candidates = [b * 64 + 8, b * 64 + 52, (b + 1) * 64 + 8];
  const next = candidates.find((s) => s >= forwardSlot) ?? (b + 1) * 64 + 8;
  return -next * SLOT_STEP;
}

export function getForkSlotAtZ(z: number): number {
  if (activeProfile === 'straight' || activeProfile === 'drift_turns') return -1;
  const slotIdx = Math.floor(z / SLOT_STEP);
  const forwardIdx = -slotIdx;
  if (forwardIdx < 12) return -1;
  const c64 = ((forwardIdx % 64) + 64) % 64;
  return c64 === 24 ? Math.floor(forwardIdx / 64) : -1;
}

export function getNextForkZ(playerZ: number): number {
  if (activeProfile === 'straight' || activeProfile === 'drift_turns') return playerZ + 9999;
  const forwardSlot = Math.floor(-playerZ / SLOT_STEP);
  const b = Math.floor(forwardSlot / 64);
  let target = b * 64 + 24;
  if (target < forwardSlot) target += 64;
  return -target * SLOT_STEP;
}

interface RoadsideSlot {
  zIndex: number;
  group: THREE.Group;
  curvedSegment: THREE.Group;
  cityGroup: THREE.Group;
  tunnelGroup: THREE.Group;
  bridgeGroup: THREE.Group;
  bridgeTowerGroup: THREE.Group;
  driftZoneGroup: THREE.Group;
  driftGateArch: THREE.Group;
  tollGateGroup: THREE.Group;
  forkGateGroup: THREE.Group;
}

export interface MidnightWorld {
  skyMesh: THREE.Mesh;
  roadMesh: THREE.Mesh;
  roadMaterial: THREE.ShaderMaterial;
  setWeather: (weather: WeatherPreset) => void;
  setVisible: (visible: boolean) => void;
  invalidateSlots: () => void;
  update: (
    playerZ: number,
    playerWorldPos: THREE.Vector3,
    playerYaw: number,
    time: number,
    isBraking: boolean
  ) => void;
  dispose: () => void;
}

export function createMidnightWorld(scene: THREE.Scene, maxAniso: number): MidnightWorld {
  // 1. Midnight / Clear / Dawn Horizon Sky Dome
  const skyGeo = new THREE.SphereGeometry(620, 32, 24);
  const skyMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uDawnMix: { value: 0 },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uDawnMix;
      varying vec3 vDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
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
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);

        vec3 nightZenith = vec3(0.025, 0.042, 0.095);
        vec3 nightMid = vec3(0.055, 0.092, 0.175);
        vec3 nightHor = vec3(0.095, 0.135, 0.245);

        vec3 dawnZenith = vec3(0.08, 0.08, 0.24);
        vec3 dawnMid = vec3(0.28, 0.15, 0.36);
        vec3 dawnHor = vec3(0.75, 0.34, 0.38);

        vec3 zenith = mix(nightZenith, dawnZenith, uDawnMix);
        vec3 midSky = mix(nightMid, dawnMid, uDawnMix);
        vec3 horizon = mix(nightHor, dawnHor, uDawnMix);

        vec3 sky = mix(horizon, midSky, smoothstep(0.0, 0.28, h));
        sky = mix(sky, zenith, smoothstep(0.28, 0.85, h));

        float horizonGlow = exp(-abs(d.y) * 9.0);
        vec3 glowCol = mix(vec3(0.14, 0.04, 0.22), vec3(0.85, 0.38, 0.22), uDawnMix);
        sky += glowCol * horizonGlow * 0.45;

        vec3 moonDir = normalize(vec3(0.26, 0.42, -0.87));
        float moonDot = dot(d, moonDir);
        float moonDisc = smoothstep(0.9985, 0.9991, moonDot);
        float moonHalo = pow(max(moonDot, 0.0), 48.0) * 0.55 + pow(max(moonDot, 0.0), 8.0) * 0.16;

        vec2 starUv = vec2(atan(d.x, -d.z) * 18.0, d.y * 28.0);
        float starCell = hash(floor(starUv * 6.0));
        float star = step(0.994, starCell) * smoothstep(0.15, 0.5, h) * (1.0 - uDawnMix * 0.8);
        sky += vec3(0.75, 0.88, 1.0) * star * 0.7;

        sky += vec3(0.55, 0.72, 0.95) * moonHalo * (1.0 - uDawnMix * 0.55);
        sky = mix(sky, vec3(0.96, 0.98, 1.0), moonDisc * (1.0 - uDawnMix * 0.65));

        if (d.y > 0.02) {
          vec2 cloudUv = d.xz / (d.y + 0.22) * 0.85 + vec2(uTime * 0.008, uTime * 0.003);
          float n = fbm(cloudUv * 2.2);
          float cloudMask = smoothstep(0.49, 0.53, n) * smoothstep(0.02, 0.16, d.y);
          float cloudRim = smoothstep(0.47, 0.52, n) - smoothstep(0.53, 0.60, n);
          vec3 cloudDark = mix(vec3(0.032, 0.052, 0.112), vec3(0.18, 0.10, 0.24), uDawnMix);
          vec3 cloudLight = mix(
            mix(vec3(0.18, 0.28, 0.46), vec3(0.72, 0.85, 1.0), pow(max(moonDot, 0.0), 6.0)),
            vec3(1.0, 0.66, 0.50),
            uDawnMix
          );
          sky = mix(sky, cloudDark, cloudMask * 0.88);
          sky += cloudLight * max(cloudRim, 0.0) * (0.48 + 0.55 * max(moonDot, 0.0));
        }

        gl_FragColor = vec4(sky, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.renderOrder = -10;
  scene.add(skyMesh);

  // 2. Curvilinear Wet Reflective Asphalt Highway Ribbon
  const SEGMENTS = 144;
  const SEG_LEN = 5;
  const COLS = 8;

  const roadGeo = new THREE.BufferGeometry();
  const vertexCount = (SEGMENTS + 1) * (COLS + 1);
  const positions = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const indices: number[] = [];

  for (let row = 0; row <= SEGMENTS; row++) {
    for (let col = 0; col <= COLS; col++) {
      const idx = row * (COLS + 1) + col;
      uvs[idx * 2] = col / COLS;
      uvs[idx * 2 + 1] = row / SEGMENTS;
    }
  }

  for (let row = 0; row < SEGMENTS; row++) {
    for (let col = 0; col < COLS; col++) {
      const a = row * (COLS + 1) + col;
      const b = a + 1;
      const c = a + (COLS + 1);
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  roadGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  roadGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  roadGeo.setIndex(indices);

  const worldZAttr = new Float32Array(vertexCount);
  roadGeo.setAttribute('aWorldZ', new THREE.BufferAttribute(worldZAttr, 1));

  const asphaltTex = createAsphaltTexture(maxAniso);

  const roadMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uAsphaltMap: { value: asphaltTex },
      uPlayerPos: { value: new THREE.Vector3(0, 0, 0) },
      uPlayerYaw: { value: 0 },
      uBrake: { value: 0 },
      uFogColor: { value: new THREE.Color('#090e1d') },
      uFogDensity: { value: 0.0028 },
    },
    side: THREE.DoubleSide,
    vertexShader: `
      attribute float aWorldZ;
      varying vec2 vUv;
      varying float vWorldZ;
      varying vec3 vWorldPos;

      void main() {
        vUv = uv;
        vWorldZ = aWorldZ;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform sampler2D uAsphaltMap;
      uniform vec3 uPlayerPos;
      uniform float uPlayerYaw;
      uniform float uBrake;
      uniform vec3 uFogColor;
      uniform float uFogDensity;

      varying vec2 vUv;
      varying float vWorldZ;
      varying vec3 vWorldPos;

      void main() {
        // Accurate real-world 20.4m wide 5-lane metropolitan expressway (3.8m per lane)
        float roadX = (vUv.x - 0.5) * 20.4;

        // Clean matte anime asphalt surface (no reflections)
        vec4 texCol = texture2D(uAsphaltMap, vec2(roadX * 0.12, vWorldZ * 0.08));
        vec3 col = texCol.rgb * 0.68;

        // 5-lane markings: solid edges at +/-9.5m and 4 dashed lane dividers at +/-1.9m & +/-5.7m
        float edgeL = smoothstep(0.13, 0.04, abs(roadX + 9.5));
        float edgeR = smoothstep(0.13, 0.04, abs(roadX - 9.5));
        float dashMask = step(0.45, fract(vWorldZ * 0.065));
        float lane1 = smoothstep(0.10, 0.03, abs(roadX + 5.7)) * dashMask;
        float lane2 = smoothstep(0.10, 0.03, abs(roadX + 1.9)) * dashMask;
        float lane3 = smoothstep(0.10, 0.03, abs(roadX - 1.9)) * dashMask;
        float lane4 = smoothstep(0.10, 0.03, abs(roadX - 5.7)) * dashMask;
        float lines = clamp(edgeL + edgeR + lane1 + lane2 + lane3 + lane4, 0.0, 1.0);
        col = mix(col, vec3(0.88, 0.92, 0.98), lines * 0.88);

        // Direct car headlights & brake light pool on matte road
        vec2 deltaXZ = vWorldPos.xz - uPlayerPos.xz;
        float cy = cos(uPlayerYaw);
        float sy = sin(uPlayerYaw);
        float carLocalX = deltaXZ.x * cy - deltaXZ.y * sy;
        float carLocalBack = deltaXZ.x * sy + deltaXZ.y * cy;
        float aheadCar = smoothstep(0.8, -4.0, carLocalBack) * exp(-max(0.0, -carLocalBack) * 0.055);
        float headLobe = exp(-abs(carLocalX) * 0.42) * aheadCar;
        col += vec3(0.55, 0.78, 0.96) * headLobe * 0.34;

        float behindCar = smoothstep(-0.5, 2.5, carLocalBack) * exp(-max(0.0, carLocalBack) * 0.15);
        float tailLobe = exp(-abs(carLocalX) * 1.1) * behindCar;
        col += vec3(0.95, 0.14, 0.24) * (0.45 + 0.55 * uBrake) * tailLobe * 0.45;

        // Atmospheric distance fog
        float dist = length(cameraPosition - vWorldPos);
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const roadMesh = new THREE.Mesh(roadGeo, roadMaterial);
  roadMesh.receiveShadow = true;
  roadMesh.frustumCulled = false;
  scene.add(roadMesh);

  // 3. Shared Materials & Geometries
  const toonGrad = createToonGradientMap(3);
  const outlineMat = createInkOutlineMaterial(0.03);
  const edgeLineMat = createInkEdgeLineMaterial('#040712', 0.72);
  const barrierMat = new THREE.MeshToonMaterial({ color: '#1b243b', gradientMap: toonGrad });
  const railMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.4, metalness: 0.7 });
  const poleMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.45, metalness: 0.6 });
  const lampGlowMat = new THREE.MeshBasicMaterial({ color: '#f0abfc' });

  const tunnelWallMat = new THREE.MeshStandardMaterial({ color: '#0c1222', roughness: 0.85, metalness: 0.15 });
  const tunnelRibMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.5, metalness: 0.6 });
  const tunnelStripCyan = new THREE.MeshBasicMaterial({ color: '#22d3ee' });
  const tunnelStripAmber = new THREE.MeshBasicMaterial({ color: '#f59e0b' });
  const bridgePylonMat = new THREE.MeshToonMaterial({ color: '#1e293b', gradientMap: toonGrad });
  const bridgeCableMat = new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.55 });
  const bridgeTowerGlow = new THREE.MeshBasicMaterial({ color: '#e879f9' });
  const driftCurbMat = new THREE.MeshBasicMaterial({ color: '#ec4899' });
  const driftArchMat = new THREE.MeshBasicMaterial({ color: '#22d3ee' });
  const etcSignMat = new THREE.MeshBasicMaterial({
    map: createNeonSignTexture('ETC 速度', '#10b981', '#06b6d4', false, maxAniso),
    side: THREE.DoubleSide,
  });
  const forkSignMat = new THREE.MeshBasicMaterial({
    map: createNeonSignTexture('←湾岸 | C1→', '#22d3ee', '#ec4899', false, maxAniso),
    side: THREE.DoubleSide,
  });

  const buildingAccents = ['#f472b6', '#22d3ee', '#c084fc', '#fb7185'];
  const buildingTextures = buildingAccents.map((_, idx) =>
    createBuildingFacadeTexture(buildingAccents[idx], idx + 11, maxAniso)
  );
  const buildingMaterials = buildingAccents.map((hex, idx) =>
    createAnimeBuildingMaterial(buildingTextures[idx], hex)
  );

  const neonWords = [
    { text: '湾岸高速', p: '#ff2ea6', s: '#7e22ce', vert: true },
    { text: '深夜疾走', p: '#06b6d4', s: '#2563eb', vert: true },
    { text: '東京極限', p: '#d946ef', s: '#ec4899', vert: true },
    { text: 'ドリフト', p: '#22d3ee', s: '#9333ea', vert: false },
    { text: '渋谷区', p: '#f43f5e', s: '#a855f7', vert: true },
    { text: '首都高', p: '#38bdf8', s: '#4f46e5', vert: false },
  ];
  const signMaterials = neonWords.map(
    (w) =>
      new THREE.MeshBasicMaterial({
        map: createNeonSignTexture(w.text, w.p, w.s, w.vert, maxAniso),
        side: THREE.DoubleSide,
      })
  );
  const crownMatMagenta = new THREE.MeshBasicMaterial({ color: '#e879f9' });
  const crownMatCyan = new THREE.MeshBasicMaterial({ color: '#22d3ee' });
  const disposableGeometries: THREE.BufferGeometry[] = [];

  const barrierGeo = new THREE.BoxGeometry(0.45, 0.9, SLOT_STEP + 0.04);
  const topRailGeo = new THREE.BoxGeometry(0.18, 0.14, SLOT_STEP + 0.04);
  const seamPostGeo = new THREE.BoxGeometry(0.5, 1.08, 0.36);
  const poleGeo = new THREE.CylinderGeometry(0.09, 0.12, 7.6, 8);
  const armGeo = new THREE.BoxGeometry(4.2, 0.12, 0.14);
  const lampHeadGeo = new THREE.BoxGeometry(0.95, 0.16, 0.36);

  const tunnelWallGeo = new THREE.BoxGeometry(1.1, 8.2, SLOT_STEP + 0.08);
  const tunnelRoofGeo = new THREE.BoxGeometry(ROAD_WIDTH + 2.8, 0.9, SLOT_STEP + 0.08);
  const tunnelStripGeo = new THREE.BoxGeometry(0.14, 0.18, SLOT_STEP - 0.6);
  const tunnelRibLegGeo = new THREE.BoxGeometry(0.42, 7.8, 0.55);
  const tunnelRibTopGeo = new THREE.BoxGeometry(ROAD_WIDTH + 1.4, 0.48, 0.55);

  const bridgePylonGeo = new THREE.BoxGeometry(1.7, 36, 2.2);
  const bridgeCrossGeo = new THREE.BoxGeometry(ROAD_WIDTH + 3.8, 1.4, 1.6);
  const bridgeBeaconGeo = new THREE.BoxGeometry(2.0, 0.65, 2.5);
  const bridgeCableGeo = new THREE.CylinderGeometry(0.055, 0.055, 28, 6);

  const driftCurbGeo = new THREE.BoxGeometry(0.35, 0.14, SLOT_STEP + 0.02);
  const driftArchPostGeo = new THREE.BoxGeometry(0.32, 6.2, 0.32);
  const driftArchBarGeo = new THREE.BoxGeometry(ROAD_WIDTH + 0.8, 0.55, 0.45);
  const gantrySignGeo = new THREE.PlaneGeometry(11.6, 2.5);
  const tollPillarGeo = new THREE.BoxGeometry(0.45, 5.2, 1.6);
  const forkBollardGeo = new THREE.CylinderGeometry(0.16, 0.22, 1.1, 8);

  const slots: RoadsideSlot[] = [];

  for (let i = 0; i < SLOT_COUNT; i++) {
    const group = new THREE.Group();
    const curvedSegment = new THREE.Group();
    group.add(curvedSegment);

    const leftBarrier = new THREE.Mesh(barrierGeo, barrierMat);
    leftBarrier.position.set(-ROAD_WIDTH / 2 - 0.22, 0.45, -SLOT_STEP / 2);
    curvedSegment.add(leftBarrier);
    leftBarrier.add(new THREE.Mesh(barrierGeo, outlineMat));

    const rightBarrier = new THREE.Mesh(barrierGeo, barrierMat);
    rightBarrier.position.set(ROAD_WIDTH / 2 + 0.22, 0.45, -SLOT_STEP / 2);
    curvedSegment.add(rightBarrier);
    rightBarrier.add(new THREE.Mesh(barrierGeo, outlineMat));

    const leftRail = new THREE.Mesh(topRailGeo, railMat);
    leftRail.position.set(-ROAD_WIDTH / 2 - 0.22, 1.05, -SLOT_STEP / 2);
    curvedSegment.add(leftRail);
    const rightRail = new THREE.Mesh(topRailGeo, railMat);
    rightRail.position.set(ROAD_WIDTH / 2 + 0.22, 1.05, -SLOT_STEP / 2);
    curvedSegment.add(rightRail);

    const leftPost = new THREE.Mesh(seamPostGeo, railMat);
    leftPost.position.set(-ROAD_WIDTH / 2 - 0.22, 0.56, 0);
    group.add(leftPost);
    const rightPost = new THREE.Mesh(seamPostGeo, railMat);
    rightPost.position.set(ROAD_WIDTH / 2 + 0.22, 0.56, 0);
    group.add(rightPost);

    // Drift Zone Neon Curbs & Arch
    const driftZoneGroup = new THREE.Group();
    driftZoneGroup.visible = false;
    curvedSegment.add(driftZoneGroup);

    const dCurbL = new THREE.Mesh(driftCurbGeo, driftCurbMat);
    dCurbL.position.set(-ROAD_WIDTH / 2 + 0.35, 0.08, -SLOT_STEP / 2);
    driftZoneGroup.add(dCurbL);
    const dCurbR = new THREE.Mesh(driftCurbGeo, driftCurbMat);
    dCurbR.position.set(ROAD_WIDTH / 2 - 0.35, 0.08, -SLOT_STEP / 2);
    driftZoneGroup.add(dCurbR);

    const driftGateArch = new THREE.Group();
    driftGateArch.visible = false;
    group.add(driftGateArch);
    const archL = new THREE.Mesh(driftArchPostGeo, driftArchMat);
    archL.position.set(-ROAD_WIDTH / 2 - 0.1, 3.1, 0);
    driftGateArch.add(archL);
    const archR = new THREE.Mesh(driftArchPostGeo, driftArchMat);
    archR.position.set(ROAD_WIDTH / 2 + 0.1, 3.1, 0);
    driftGateArch.add(archR);
    const archTop = new THREE.Mesh(driftArchBarGeo, driftCurbMat);
    archTop.position.set(0, 6.2, 0);
    driftGateArch.add(archTop);

    // ETC Toll Gate Gantry
    const tollGateGroup = new THREE.Group();
    tollGateGroup.visible = false;
    group.add(tollGateGroup);
    [-ROAD_WIDTH / 2 + 0.2, -5.7, 5.7, ROAD_WIDTH / 2 - 0.2].forEach((px) => {
      const tp = new THREE.Mesh(tollPillarGeo, tunnelRibMat);
      tp.position.set(px, 2.6, 0);
      tollGateGroup.add(tp);
    });
    const tBar = new THREE.Mesh(driftArchBarGeo, tunnelStripCyan);
    tBar.position.set(0, 5.4, 0);
    tollGateGroup.add(tBar);
    const tSign = new THREE.Mesh(gantrySignGeo, etcSignMat);
    tSign.position.set(0, 6.6, 0.1);
    tollGateGroup.add(tSign);

    // Highway Split Fork Gantry & Center Divider Bollards
    const forkGateGroup = new THREE.Group();
    forkGateGroup.visible = false;
    group.add(forkGateGroup);
    const fPostL = new THREE.Mesh(driftArchPostGeo, driftArchMat);
    fPostL.position.set(-ROAD_WIDTH / 2 - 0.1, 3.1, 0);
    forkGateGroup.add(fPostL);
    const fPostR = new THREE.Mesh(driftArchPostGeo, driftCurbMat);
    fPostR.position.set(ROAD_WIDTH / 2 + 0.1, 3.1, 0);
    forkGateGroup.add(fPostR);
    const fTop = new THREE.Mesh(driftArchBarGeo, railMat);
    fTop.position.set(0, 6.2, 0);
    forkGateGroup.add(fTop);
    const fSign = new THREE.Mesh(gantrySignGeo, forkSignMat);
    fSign.position.set(0, 7.2, 0.1);
    forkGateGroup.add(fSign);
    for (let b = 0; b < 3; b++) {
      const bol = new THREE.Mesh(forkBollardGeo, tunnelStripAmber);
      bol.position.set(0, 0.55, 4 - b * 4);
      forkGateGroup.add(bol);
    }

    // --- ZONE A: Shinjuku Neon City ---
    const cityGroup = new THREE.Group();
    group.add(cityGroup);

    if (i % 2 === 0) {
      const side = i % 4 === 0 ? -1 : 1;
      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.set(side * (ROAD_WIDTH / 2 + 0.45), 3.8, 0);
      cityGroup.add(pole);

      const arm = new THREE.Mesh(armGeo, poleMat);
      arm.position.set(side * (ROAD_WIDTH / 2 - 1.5), 7.55, 0);
      cityGroup.add(arm);

      const lampHead = new THREE.Mesh(lampHeadGeo, lampGlowMat);
      lampHead.position.set(side * (ROAD_WIDTH / 2 - 3.3), 7.45, 0);
      cityGroup.add(lampHead);
    }

    [-1, 1].forEach((side, sideIdx) => {
      const seed = i * 7 + sideIdx * 13;
      const bWidth = 9.5 + (seed % 6) * 2.0;
      const bDepth = 8.4 + ((seed * 3) % 4) * 0.75;
      const bHeight = 28 + ((seed * 11) % 14) * 4.5;
      const setback = ROAD_WIDTH / 2 + 5.8 + bWidth / 2 + (seed % 4) * 2.0;

      const bGeo = new THREE.BoxGeometry(bWidth, bHeight, bDepth);
      const bEdges = new THREE.EdgesGeometry(bGeo, 35);
      disposableGeometries.push(bGeo, bEdges);
      const bMat = buildingMaterials[(i + sideIdx) % buildingMaterials.length];
      const building = new THREE.Mesh(bGeo, bMat);
      building.position.set(side * setback, bHeight / 2 - 12, 0);
      cityGroup.add(building);

      const bInk = new THREE.LineSegments(bEdges, edgeLineMat);
      building.add(bInk);

      const crownGeo = new THREE.BoxGeometry(bWidth + 0.2, 0.45, bDepth + 0.2);
      disposableGeometries.push(crownGeo);
      const crown = new THREE.Mesh(
        crownGeo,
        side === -1 ? crownMatMagenta : crownMatCyan
      );
      crown.position.set(side * setback, bHeight - 12.2, 0);
      cityGroup.add(crown);

      if ((i + sideIdx) % 2 === 0 || i % 3 === 0) {
        const wordIdx = (i + sideIdx * 2) % signMaterials.length;
        const isVert = neonWords[wordIdx].vert;
        const signW = isVert ? 2.6 : 6.4;
        const signH = isVert ? 8.2 : 3.2;
        const signGeo = new THREE.PlaneGeometry(signW, signH);
        disposableGeometries.push(signGeo);
        const sign = new THREE.Mesh(signGeo, signMaterials[wordIdx]);
        const signY = 6.5 + (seed % 5) * 2.6;
        // Mount flush against the building facade so signs never float in mid-air
        const signX = side * (setback - bWidth / 2 - 0.14);
        sign.position.set(signX, signY, 0);
        sign.rotation.y = side === -1 ? Math.PI * 0.5 : -Math.PI * 0.5;
        cityGroup.add(sign);
      }
    });

    // --- ZONE B: Chiyoda Enclosed Neon Tunnel ---
    const tunnelGroup = new THREE.Group();
    tunnelGroup.visible = false;
    curvedSegment.add(tunnelGroup);

    const tWallL = new THREE.Mesh(tunnelWallGeo, tunnelWallMat);
    tWallL.position.set(-ROAD_WIDTH / 2 - 0.85, 4.1, -SLOT_STEP / 2);
    tunnelGroup.add(tWallL);

    const tWallR = new THREE.Mesh(tunnelWallGeo, tunnelWallMat);
    tWallR.position.set(ROAD_WIDTH / 2 + 0.85, 4.1, -SLOT_STEP / 2);
    tunnelGroup.add(tWallR);

    const tRoof = new THREE.Mesh(tunnelRoofGeo, tunnelWallMat);
    tRoof.position.set(0, 8.25, -SLOT_STEP / 2);
    tunnelGroup.add(tRoof);

    const stripMat = i % 2 === 0 ? tunnelStripCyan : tunnelStripAmber;
    const tStripL = new THREE.Mesh(tunnelStripGeo, stripMat);
    tStripL.position.set(-ROAD_WIDTH / 2 - 0.25, 5.2, -SLOT_STEP / 2);
    tunnelGroup.add(tStripL);

    const tStripR = new THREE.Mesh(tunnelStripGeo, stripMat);
    tStripR.position.set(ROAD_WIDTH / 2 + 0.25, 5.2, -SLOT_STEP / 2);
    tunnelGroup.add(tStripR);

    const ribL = new THREE.Mesh(tunnelRibLegGeo, tunnelRibMat);
    ribL.position.set(-ROAD_WIDTH / 2 - 0.35, 3.9, 0);
    tunnelGroup.add(ribL);
    const ribR = new THREE.Mesh(tunnelRibLegGeo, tunnelRibMat);
    ribR.position.set(ROAD_WIDTH / 2 + 0.35, 3.9, 0);
    tunnelGroup.add(ribR);
    const ribTop = new THREE.Mesh(tunnelRibTopGeo, tunnelRibMat);
    ribTop.position.set(0, 7.65, 0);
    tunnelGroup.add(ribTop);

    // --- ZONE C: Odaiba Bay Suspension Bridge ---
    const bridgeGroup = new THREE.Group();
    bridgeGroup.visible = false;
    group.add(bridgeGroup);

    if (i % 2 === 0) {
      [-1, 1].forEach((side) => {
        const bPole = new THREE.Mesh(poleGeo, poleMat);
        bPole.position.set(side * (ROAD_WIDTH / 2 + 0.45), 3.8, 0);
        bridgeGroup.add(bPole);
        const bHead = new THREE.Mesh(lampHeadGeo, tunnelStripCyan);
        bHead.position.set(side * (ROAD_WIDTH / 2 - 0.3), 7.55, 0);
        bridgeGroup.add(bHead);
      });
    }

    const bridgeTowerGroup = new THREE.Group();
    bridgeTowerGroup.visible = false;
    group.add(bridgeTowerGroup);

    [-1, 1].forEach((side) => {
      const pylon = new THREE.Mesh(bridgePylonGeo, bridgePylonMat);
      pylon.position.set(side * (ROAD_WIDTH / 2 + 1.45), 14, 0);
      bridgeTowerGroup.add(pylon);
      pylon.add(new THREE.Mesh(bridgePylonGeo, outlineMat));

      const beacon = new THREE.Mesh(bridgeBeaconGeo, bridgeTowerGlow);
      beacon.position.set(side * (ROAD_WIDTH / 2 + 1.45), 32.2, 0);
      bridgeTowerGroup.add(beacon);

      const cableFwd = new THREE.Mesh(bridgeCableGeo, bridgeCableMat);
      cableFwd.position.set(side * (ROAD_WIDTH / 2 + 0.9), 19.5, -10.5);
      cableFwd.rotation.x = 0.72;
      bridgeTowerGroup.add(cableFwd);

      const cableBack = new THREE.Mesh(bridgeCableGeo, bridgeCableMat);
      cableBack.position.set(side * (ROAD_WIDTH / 2 + 0.9), 19.5, 10.5);
      cableBack.rotation.x = -0.72;
      bridgeTowerGroup.add(cableBack);
    });
    const crossLow = new THREE.Mesh(bridgeCrossGeo, bridgePylonMat);
    crossLow.position.set(0, 14.5, 0);
    bridgeTowerGroup.add(crossLow);
    const crossHigh = new THREE.Mesh(bridgeCrossGeo, bridgePylonMat);
    crossHigh.position.set(0, 29.0, 0);
    bridgeTowerGroup.add(crossHigh);

    scene.add(group);
    slots.push({
      zIndex: -99999,
      group,
      curvedSegment,
      cityGroup,
      tunnelGroup,
      bridgeGroup,
      bridgeTowerGroup,
      driftZoneGroup,
      driftGateArch,
      tollGateGroup,
      forkGateGroup,
    });
  }

  function updateRoadGeometry(baseZ: number) {
    const posAttr = roadGeo.attributes.position as THREE.BufferAttribute;
    const zAttr = roadGeo.attributes.aWorldZ as THREE.BufferAttribute;

    for (let row = 0; row <= SEGMENTS; row++) {
      const worldZ = baseZ + 45 - row * SEG_LEN;
      const cx = getRoadCenterX(worldZ);
      const yaw = getRoadYaw(worldZ);
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);

      for (let col = 0; col <= COLS; col++) {
        const idx = row * (COLS + 1) + col;
        const localX = (col / COLS - 0.5) * ROAD_WIDTH;
        const wx = cx + localX * cosY;
        const wz = worldZ - localX * sinY;
        posAttr.setXYZ(idx, wx, 0, wz);
        zAttr.setX(idx, worldZ);
      }
    }
    posAttr.needsUpdate = true;
    zAttr.needsUpdate = true;
    roadGeo.computeVertexNormals();
  }

  updateRoadGeometry(0);

  return {
    skyMesh,
    roadMesh,
    roadMaterial,
    setWeather(weather: WeatherPreset) {
      if (weather === 'dawn_horizon') {
        skyMat.uniforms.uDawnMix.value = 1.0;
        roadMaterial.uniforms.uFogColor.value.set('#1e1433');
        scene.background = new THREE.Color('#1e1433');
        if (scene.fog instanceof THREE.FogExp2) {
          scene.fog.color.set('#1e1433');
        }
      } else if (weather === 'clear_neon') {
        skyMat.uniforms.uDawnMix.value = 0.0;
        roadMaterial.uniforms.uFogColor.value.set('#070b18');
        scene.background = new THREE.Color('#070b18');
        if (scene.fog instanceof THREE.FogExp2) {
          scene.fog.color.set('#070b18');
        }
      } else {
        skyMat.uniforms.uDawnMix.value = 0.0;
        roadMaterial.uniforms.uFogColor.value.set('#090e1d');
        scene.background = new THREE.Color('#090e1d');
        if (scene.fog instanceof THREE.FogExp2) {
          scene.fog.color.set('#090e1d');
        }
      }
    },
    setVisible(visible: boolean) {
      roadMesh.visible = visible;
      for (let i = 0; i < slots.length; i++) {
        slots[i].group.visible = visible;
        if (visible) slots[i].zIndex = -99999;
      }
    },
    invalidateSlots() {
      for (let i = 0; i < slots.length; i++) {
        slots[i].zIndex = -99999;
      }
    },
    update(
      playerZ: number,
      playerWorldPos: THREE.Vector3,
      playerYaw: number,
      time: number,
      isBraking: boolean
    ) {
      finishForkTransitionIfPassed(playerZ);

      skyMat.uniforms.uTime.value = time;
      skyMesh.position.set(playerWorldPos.x, 0, playerWorldPos.z);

      roadMaterial.uniforms.uPlayerPos.value.copy(playerWorldPos);
      roadMaterial.uniforms.uPlayerYaw.value = playerYaw;
      roadMaterial.uniforms.uBrake.value = isBraking ? 1.0 : 0.0;

      const snappedZ = Math.floor(playerZ / SEG_LEN) * SEG_LEN;
      updateRoadGeometry(snappedZ);

      const playerSlot = Math.floor(playerZ / SLOT_STEP);
      const startSlot = playerSlot + 4;
      for (let i = 0; i < SLOT_COUNT; i++) {
        const targetSlotIdx = startSlot - i;
        const poolIdx = ((targetSlotIdx % SLOT_COUNT) + SLOT_COUNT) % SLOT_COUNT;
        const slot = slots[poolIdx];
        // Re-evaluate slots inside an active fork blend zone ahead of the car
        const wz = targetSlotIdx * SLOT_STEP;
        const inBlendZone = isBlending && wz <= blendStartZ && wz >= blendStartZ - BLEND_LEN - 24;
        if (slot.zIndex !== targetSlotIdx || inBlendZone) {
          slot.zIndex = targetSlotIdx;
          const cx0 = getRoadCenterX(wz);
          const yaw0 = getRoadYaw(wz);
          const cx1 = getRoadCenterX(wz - SLOT_STEP);
          const dx = cx1 - cx0;
          const segLen = Math.hypot(dx, SLOT_STEP);
          const segYaw = Math.atan2(-dx, SLOT_STEP);

          slot.group.position.set(cx0, 0, wz);
          slot.group.rotation.y = yaw0;
          slot.curvedSegment.rotation.y = segYaw - yaw0;
          slot.curvedSegment.scale.set(1, 1, segLen / SLOT_STEP);

          const zone = getZoneForSlot(targetSlotIdx);
          slot.cityGroup.visible = zone === 'city';
          slot.tunnelGroup.visible = zone === 'tunnel';
          slot.bridgeGroup.visible = zone === 'bridge';

          const forwardIdx = -targetSlotIdx;
          const cycle64 = ((forwardIdx % 64) + 64) % 64;
          slot.bridgeTowerGroup.visible =
            zone === 'bridge' && (cycle64 === 48 || cycle64 === 58);

          // Drift Zones
          if (activeProfile === 'straight') {
            slot.driftZoneGroup.visible = false;
            slot.driftGateArch.visible = false;
          } else if (activeProfile === 'drift_turns') {
            const c24 = ((forwardIdx % 24) + 24) % 24;
            slot.driftZoneGroup.visible = forwardIdx >= 8 && c24 >= 8 && c24 <= 14;
            slot.driftGateArch.visible = forwardIdx >= 8 && (c24 === 8 || c24 === 15);
          } else {
            const cycle32 = ((forwardIdx % 32) + 32) % 32;
            slot.driftZoneGroup.visible = forwardIdx >= 8 && cycle32 >= 12 && cycle32 <= 17;
            slot.driftGateArch.visible = forwardIdx >= 8 && (cycle32 === 12 || cycle32 === 18);
          }

          // ETC Toll Gates
          const isToll =
            forwardIdx >= 6 &&
            (activeProfile === 'straight'
              ? ((forwardIdx % 32) + 32) % 32 === 22
              : cycle64 === 8 || cycle64 === 52);
          slot.tollGateGroup.visible = isToll;

          // Highway Forks (only in mixed/forked modes)
          const isFork =
            forwardIdx >= 12 &&
            activeProfile !== 'straight' &&
            activeProfile !== 'drift_turns' &&
            cycle64 === 24;
          slot.forkGateGroup.visible = isFork;
        }
      }
    },
    dispose() {
      skyGeo.dispose();
      skyMat.dispose();
      roadGeo.dispose();
      roadMaterial.dispose();
      asphaltTex.dispose();
      barrierGeo.dispose();
      topRailGeo.dispose();
      seamPostGeo.dispose();
      poleGeo.dispose();
      armGeo.dispose();
      lampHeadGeo.dispose();
      tunnelWallGeo.dispose();
      tunnelRoofGeo.dispose();
      tunnelStripGeo.dispose();
      tunnelRibLegGeo.dispose();
      tunnelRibTopGeo.dispose();
      bridgePylonGeo.dispose();
      bridgeCrossGeo.dispose();
      bridgeBeaconGeo.dispose();
      bridgeCableGeo.dispose();
      driftCurbGeo.dispose();
      driftArchPostGeo.dispose();
      driftArchBarGeo.dispose();
      gantrySignGeo.dispose();
      tollPillarGeo.dispose();
      forkBollardGeo.dispose();
      toonGrad.dispose();
      outlineMat.dispose();
      edgeLineMat.dispose();
      barrierMat.dispose();
      railMat.dispose();
      poleMat.dispose();
      lampGlowMat.dispose();
      tunnelWallMat.dispose();
      tunnelRibMat.dispose();
      tunnelStripCyan.dispose();
      tunnelStripAmber.dispose();
      bridgePylonMat.dispose();
      bridgeCableMat.dispose();
      bridgeTowerGlow.dispose();
      driftCurbMat.dispose();
      driftArchMat.dispose();
      etcSignMat.dispose();
      forkSignMat.dispose();
      crownMatMagenta.dispose();
      crownMatCyan.dispose();
      disposableGeometries.forEach((g) => g.dispose());
      buildingTextures.forEach((t) => t.dispose());
      buildingMaterials.forEach((m) => m.dispose());
      signMaterials.forEach((m) => m.dispose());
    },
  };
}
