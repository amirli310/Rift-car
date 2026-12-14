import * as THREE from 'three';
import { createToonGradientMap } from './materials';
import { DRIFT_SMOKE_PRESETS, DriftSmokePresetId } from './types';

interface SmokeParticle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  baseScale: number;
  rot: THREE.Euler;
}

interface SparkParticle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
}

interface SkidMark {
  active: boolean;
  pos: THREE.Vector3;
  yaw: number;
  age: number;
  maxAge: number;
}

interface DriftTrail {
  active: boolean;
  pos: THREE.Vector3;
  yaw: number;
  age: number;
  maxAge: number;
  scaleZ: number;
}

interface ShockRing {
  active: boolean;
  pos: THREE.Vector3;
  age: number;
  maxAge: number;
  maxRadius: number;
}

interface RainDrop {
  x: number;
  y: number;
  z: number;
  speed: number;
}

export interface DriftParticleSystem {
  setSmokePreset: (presetId: DriftSmokePresetId) => void;
  emitTireSmoke: (worldPos: THREE.Vector3, carVel: THREE.Vector3, intensity: number) => void;
  emitDriftTrail: (worldPos: THREE.Vector3, yaw: number, intensity: number) => void;
  emitShockRing: (worldPos: THREE.Vector3, maxRadius?: number, colorHex?: string) => void;
  emitSparks: (
    worldPos: THREE.Vector3,
    carVel: THREE.Vector3,
    count?: number,
    colorHex?: string
  ) => void;
  emitSkidMark: (worldPos: THREE.Vector3, yaw: number) => void;
  setQuality: (scale: number) => void;
  update: (dt: number, playerWorldPos: THREE.Vector3, showRain: boolean) => void;
  dispose: () => void;
}

/**
 * Stylized 2-tone anime cel-shaded drift smoke clouds (with selectable & rainbow colors),
 * glowing neon drift ribbons, expanding shockwave rings, sparks, skid marks, and rain.
 */
export function createDriftParticleSystem(scene: THREE.Scene): DriftParticleSystem {
  const MAX_SMOKE = 180;
  const MAX_SPARKS = 110;
  const MAX_SKIDS = 280;
  const MAX_TRAILS = 200;
  const MAX_RINGS = 10;
  const MAX_RAIN = 150;

  let currentPresetId: DriftSmokePresetId = 'classic';
  let currentSmokeColor = new THREE.Color('#e2e8f0');
  let currentSparkColor = new THREE.Color('#67e8f9');
  let rainbowPhase = 0;

  const _tempColor = new THREE.Color();

  // 1. Colored Cel-Shaded Drift Smoke Clouds
  const smokeGeo = new THREE.IcosahedronGeometry(0.46, 1);
  const toonGrad = createToonGradientMap(2);
  const smokeMat = new THREE.MeshToonMaterial({
    color: '#ffffff',
    gradientMap: toonGrad,
    emissive: '#3b2d5e',
    emissiveIntensity: 0.45,
  });

  const smokeInstanced = new THREE.InstancedMesh(smokeGeo, smokeMat, MAX_SMOKE);
  smokeInstanced.frustumCulled = false;
  scene.add(smokeInstanced);

  const smokePool: SmokeParticle[] = Array.from({ length: MAX_SMOKE }, () => ({
    active: false,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    age: 0,
    maxAge: 0.9,
    baseScale: 1,
    rot: new THREE.Euler(),
  }));

  // 2. Sparks (with per-instance color support)
  const sparkGeo = new THREE.BoxGeometry(0.06, 0.06, 0.54);
  const sparkMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const sparkInstanced = new THREE.InstancedMesh(sparkGeo, sparkMat, MAX_SPARKS);
  sparkInstanced.frustumCulled = false;
  scene.add(sparkInstanced);

  const sparkPool: SparkParticle[] = Array.from({ length: MAX_SPARKS }, () => ({
    active: false,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    age: 0,
    maxAge: 0.35,
  }));

  // 3. Persistent Drift Tire Skid Marks on Asphalt
  const skidGeo = new THREE.PlaneGeometry(0.32, 1.4);
  skidGeo.rotateX(-Math.PI / 2);
  const skidMat = new THREE.MeshBasicMaterial({
    color: '#03050c',
    transparent: true,
    opacity: 0.68,
    depthWrite: false,
  });
  const skidInstanced = new THREE.InstancedMesh(skidGeo, skidMat, MAX_SKIDS);
  skidInstanced.frustumCulled = false;
  skidInstanced.renderOrder = 2;
  scene.add(skidInstanced);

  const skidPool: SkidMark[] = Array.from({ length: MAX_SKIDS }, () => ({
    active: false,
    pos: new THREE.Vector3(),
    yaw: 0,
    age: 0,
    maxAge: 5.5,
  }));

  // 4. Glowing Neon Drift Tire Energy Ribbons
  const trailGeo = new THREE.PlaneGeometry(0.38, 1.85);
  trailGeo.rotateX(-Math.PI / 2);
  const trailMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const trailInstanced = new THREE.InstancedMesh(trailGeo, trailMat, MAX_TRAILS);
  trailInstanced.frustumCulled = false;
  trailInstanced.renderOrder = 3;
  scene.add(trailInstanced);

  const trailPool: DriftTrail[] = Array.from({ length: MAX_TRAILS }, () => ({
    active: false,
    pos: new THREE.Vector3(),
    yaw: 0,
    age: 0,
    maxAge: 0.55,
    scaleZ: 1,
  }));

  // 5. Anime Drift Pulse Shockwave Rings
  const ringGeo = new THREE.TorusGeometry(1.0, 0.06, 6, 32);
  ringGeo.rotateX(Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const ringInstanced = new THREE.InstancedMesh(ringGeo, ringMat, MAX_RINGS);
  ringInstanced.frustumCulled = false;
  ringInstanced.renderOrder = 4;
  scene.add(ringInstanced);

  const ringPool: ShockRing[] = Array.from({ length: MAX_RINGS }, () => ({
    active: false,
    pos: new THREE.Vector3(),
    age: 0,
    maxAge: 0.45,
    maxRadius: 4.5,
  }));

  // 6. Falling Midnight Rain Streaks
  const rainGeo = new THREE.BoxGeometry(0.018, 0.95, 0.018);
  const rainMat = new THREE.MeshBasicMaterial({
    color: '#bae6fd',
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  const rainInstanced = new THREE.InstancedMesh(rainGeo, rainMat, MAX_RAIN);
  rainInstanced.frustumCulled = false;
  scene.add(rainInstanced);

  const rainPool: RainDrop[] = Array.from({ length: MAX_RAIN }, () => ({
    x: (Math.random() - 0.5) * 34,
    y: Math.random() * 16,
    z: (Math.random() - 0.5) * 38 - 10,
    speed: 24 + Math.random() * 10,
  }));

  const _dummy = new THREE.Object3D();
  let smokeCursor = 0;
  let sparkCursor = 0;
  let skidCursor = 0;
  let trailCursor = 0;
  let ringCursor = 0;
  let smokeCap = MAX_SMOKE;
  let sparkCap = MAX_SPARKS;
  let skidCap = MAX_SKIDS;
  let trailCap = MAX_TRAILS;
  let rainCap = MAX_RAIN;

  // Initialize hidden matrices & per-instance color buffers
  _dummy.scale.set(0, 0, 0);
  _dummy.updateMatrix();
  for (let i = 0; i < MAX_SMOKE; i++) {
    smokeInstanced.setMatrixAt(i, _dummy.matrix);
    smokeInstanced.setColorAt(i, currentSmokeColor);
  }
  for (let i = 0; i < MAX_SPARKS; i++) {
    sparkInstanced.setMatrixAt(i, _dummy.matrix);
    sparkInstanced.setColorAt(i, currentSparkColor);
  }
  for (let i = 0; i < MAX_SKIDS; i++) skidInstanced.setMatrixAt(i, _dummy.matrix);
  for (let i = 0; i < MAX_TRAILS; i++) {
    trailInstanced.setMatrixAt(i, _dummy.matrix);
    trailInstanced.setColorAt(i, currentSparkColor);
  }
  for (let i = 0; i < MAX_RINGS; i++) {
    ringInstanced.setMatrixAt(i, _dummy.matrix);
    ringInstanced.setColorAt(i, currentSparkColor);
  }

  smokeInstanced.instanceMatrix.needsUpdate = true;
  if (smokeInstanced.instanceColor) smokeInstanced.instanceColor.needsUpdate = true;
  sparkInstanced.instanceMatrix.needsUpdate = true;
  if (sparkInstanced.instanceColor) sparkInstanced.instanceColor.needsUpdate = true;
  skidInstanced.instanceMatrix.needsUpdate = true;
  trailInstanced.instanceMatrix.needsUpdate = true;
  if (trailInstanced.instanceColor) trailInstanced.instanceColor.needsUpdate = true;
  ringInstanced.instanceMatrix.needsUpdate = true;
  if (ringInstanced.instanceColor) ringInstanced.instanceColor.needsUpdate = true;

  function resolveLiveSmokeColor(out: THREE.Color, jitter = 0.08): THREE.Color {
    if (currentPresetId === 'rainbow') {
      out.setHSL((rainbowPhase + Math.random() * 0.05) % 1, 0.92, 0.62);
      return out;
    }
    out.copy(currentSmokeColor);
    const lShift = (Math.random() - 0.5) * jitter;
    out.offsetHSL(0, 0, lShift);
    return out;
  }

  return {
    setSmokePreset(presetId: DriftSmokePresetId) {
      currentPresetId = presetId;
      const preset = DRIFT_SMOKE_PRESETS.find((p) => p.id === presetId) ?? DRIFT_SMOKE_PRESETS[0];
      currentSmokeColor.set(preset.smokeHex);
      currentSparkColor.set(preset.sparkHex);
      if (presetId === 'classic') {
        smokeMat.emissive.set('#2c2548');
        smokeMat.emissiveIntensity = 0.36;
      } else {
        smokeMat.emissive.copy(currentSmokeColor).multiplyScalar(0.38);
        smokeMat.emissiveIntensity = 0.52;
      }
    },

    setQuality(scale: number) {
      const clamped = THREE.MathUtils.clamp(scale, 0.25, 1.0);
      smokeCap = Math.max(30, Math.round(MAX_SMOKE * clamped));
      sparkCap = Math.max(20, Math.round(MAX_SPARKS * clamped));
      skidCap = Math.max(60, Math.round(MAX_SKIDS * clamped));
      trailCap = Math.max(40, Math.round(MAX_TRAILS * clamped));
      rainCap = Math.max(30, Math.round(MAX_RAIN * clamped));
      smokeInstanced.count = smokeCap;
      sparkInstanced.count = sparkCap;
      skidInstanced.count = skidCap;
      trailInstanced.count = trailCap;
      rainInstanced.count = rainCap;
      smokeCursor %= smokeCap;
      sparkCursor %= sparkCap;
      skidCursor %= skidCap;
      trailCursor %= trailCap;
    },

    emitTireSmoke(worldPos: THREE.Vector3, carVel: THREE.Vector3, intensity: number) {
      const idx = smokeCursor;
      const p = smokePool[idx];
      smokeCursor = (smokeCursor + 1) % smokeCap;
      p.active = true;
      p.age = 0;
      p.maxAge = 0.58 + Math.random() * 0.45;
      p.baseScale = 0.72 + intensity * 1.05 + Math.random() * 0.35;
      p.pos.copy(worldPos);
      p.pos.x += (Math.random() - 0.5) * 0.38;
      p.pos.y += 0.16 + Math.random() * 0.22;
      p.pos.z += (Math.random() - 0.5) * 0.38;

      p.vel.set(
        carVel.x * 0.16 + (Math.random() - 0.5) * 2.8,
        1.15 + Math.random() * 1.45,
        carVel.z * 0.16 + (Math.random() - 0.5) * 2.8
      );
      p.rot.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);

      resolveLiveSmokeColor(_tempColor);
      smokeInstanced.setColorAt(idx, _tempColor);
      if (smokeInstanced.instanceColor) smokeInstanced.instanceColor.needsUpdate = true;
    },

    emitDriftTrail(worldPos: THREE.Vector3, yaw: number, intensity: number) {
      const idx = trailCursor;
      const tr = trailPool[idx];
      trailCursor = (trailCursor + 1) % trailCap;
      tr.active = true;
      tr.age = 0;
      tr.maxAge = 0.42 + intensity * 0.26;
      tr.pos.set(worldPos.x, Math.max(0.052, worldPos.y - 0.025), worldPos.z);
      tr.yaw = yaw;
      tr.scaleZ = 0.8 + intensity * 0.7;

      if (currentPresetId === 'rainbow') {
        _tempColor.setHSL(rainbowPhase % 1, 0.95, 0.6);
      } else if (currentPresetId === 'classic') {
        _tempColor.set('#38bdf8');
      } else {
        _tempColor.copy(currentSmokeColor);
      }
      trailInstanced.setColorAt(idx, _tempColor);
      if (trailInstanced.instanceColor) trailInstanced.instanceColor.needsUpdate = true;
    },

    emitShockRing(worldPos: THREE.Vector3, maxRadius = 4.6, colorHex?: string) {
      const idx = ringCursor;
      const rg = ringPool[idx];
      ringCursor = (ringCursor + 1) % MAX_RINGS;
      rg.active = true;
      rg.age = 0;
      rg.maxAge = 0.46;
      rg.maxRadius = maxRadius;
      rg.pos.set(worldPos.x, Math.max(0.14, worldPos.y + 0.12), worldPos.z);

      if (colorHex) {
        _tempColor.set(colorHex);
      } else if (currentPresetId === 'rainbow') {
        _tempColor.setHSL(rainbowPhase % 1, 0.95, 0.62);
      } else if (currentPresetId === 'classic') {
        _tempColor.set('#22d3ee');
      } else {
        _tempColor.copy(currentSmokeColor);
      }
      ringInstanced.setColorAt(idx, _tempColor);
      if (ringInstanced.instanceColor) ringInstanced.instanceColor.needsUpdate = true;
    },

    emitSparks(worldPos: THREE.Vector3, carVel: THREE.Vector3, count = 2, colorHex?: string) {
      if (colorHex) {
        _tempColor.set(colorHex);
      } else if (currentPresetId === 'rainbow') {
        _tempColor.setHSL(rainbowPhase % 1, 0.95, 0.64);
      } else {
        _tempColor.copy(currentSparkColor);
      }
      for (let i = 0; i < count; i++) {
        const idx = sparkCursor;
        const s = sparkPool[idx];
        sparkCursor = (sparkCursor + 1) % sparkCap;
        s.active = true;
        s.age = 0;
        s.maxAge = 0.24 + Math.random() * 0.24;
        s.pos.copy(worldPos);
        s.pos.y += 0.15;
        s.vel.set(
          carVel.x * 0.25 + (Math.random() - 0.5) * 6.5,
          1.6 + Math.random() * 3.0,
          carVel.z * 0.25 + (Math.random() - 0.5) * 6.5
        );
        sparkInstanced.setColorAt(idx, _tempColor);
      }
      if (sparkInstanced.instanceColor) sparkInstanced.instanceColor.needsUpdate = true;
    },

    emitSkidMark(worldPos: THREE.Vector3, yaw: number) {
      const sk = skidPool[skidCursor];
      skidCursor = (skidCursor + 1) % skidCap;
      sk.active = true;
      sk.age = 0;
      sk.maxAge = 5.5;
      sk.pos.set(worldPos.x, Math.max(0.038, worldPos.y - 0.042), worldPos.z);
      sk.yaw = yaw;
    },

    update(dt: number, playerWorldPos: THREE.Vector3, showRain: boolean) {
      rainbowPhase = (rainbowPhase + dt * 0.65) % 1;
      if (currentPresetId === 'rainbow') {
        smokeMat.emissive.setHSL(rainbowPhase, 0.85, 0.24);
      }

      for (let i = 0; i < smokeCap; i++) {
        const p = smokePool[i];
        if (!p.active) {
          _dummy.scale.set(0, 0, 0);
          _dummy.updateMatrix();
          smokeInstanced.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        p.age += dt;
        if (p.age >= p.maxAge) {
          p.active = false;
          _dummy.scale.set(0, 0, 0);
          _dummy.updateMatrix();
          smokeInstanced.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        const t = p.age / p.maxAge;
        p.pos.addScaledVector(p.vel, dt);
        p.vel.multiplyScalar(1 - dt * 1.4);
        p.rot.x += dt * 1.2;
        p.rot.y += dt * 0.9;

        const envelope = t < 0.16 ? t / 0.16 : 1 - Math.pow((t - 0.16) / 0.84, 1.5);
        const s = p.baseScale * (0.68 + t * 1.22) * Math.max(0.001, envelope);

        _dummy.position.copy(p.pos);
        _dummy.rotation.copy(p.rot);
        _dummy.scale.set(s * 1.18, s * 0.88, s * 1.18);
        _dummy.updateMatrix();
        smokeInstanced.setMatrixAt(i, _dummy.matrix);
      }
      smokeInstanced.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < sparkCap; i++) {
        const s = sparkPool[i];
        if (!s.active) {
          _dummy.scale.set(0, 0, 0);
          _dummy.updateMatrix();
          sparkInstanced.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        s.age += dt;
        if (s.age >= s.maxAge) {
          s.active = false;
          _dummy.scale.set(0, 0, 0);
          _dummy.updateMatrix();
          sparkInstanced.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        s.vel.y -= 9.5 * dt;
        s.pos.addScaledVector(s.vel, dt);
        const fade = 1 - s.age / s.maxAge;
        _dummy.position.copy(s.pos);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.set(fade, fade, 0.7 + fade);
        _dummy.updateMatrix();
        sparkInstanced.setMatrixAt(i, _dummy.matrix);
      }
      sparkInstanced.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < skidCap; i++) {
        const sk = skidPool[i];
        if (!sk.active) {
          _dummy.scale.set(0, 0, 0);
          _dummy.updateMatrix();
          skidInstanced.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        sk.age += dt;
        if (sk.age >= sk.maxAge) {
          sk.active = false;
          _dummy.scale.set(0, 0, 0);
          _dummy.updateMatrix();
          skidInstanced.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        const fade = sk.age > sk.maxAge * 0.65 ? 1 - (sk.age - sk.maxAge * 0.65) / (sk.maxAge * 0.35) : 1;
        _dummy.position.copy(sk.pos);
        _dummy.rotation.set(0, sk.yaw, 0);
        _dummy.scale.set(Math.max(0.01, fade), 1, 1);
        _dummy.updateMatrix();
        skidInstanced.setMatrixAt(i, _dummy.matrix);
      }
      skidInstanced.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < trailCap; i++) {
        const tr = trailPool[i];
        if (!tr.active) {
          _dummy.scale.set(0, 0, 0);
          _dummy.updateMatrix();
          trailInstanced.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        tr.age += dt;
        if (tr.age >= tr.maxAge) {
          tr.active = false;
          _dummy.scale.set(0, 0, 0);
          _dummy.updateMatrix();
          trailInstanced.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        const fade = 1 - tr.age / tr.maxAge;
        _dummy.position.copy(tr.pos);
        _dummy.rotation.set(0, tr.yaw, 0);
        _dummy.scale.set(0.35 + fade * 0.9, 1, tr.scaleZ);
        _dummy.updateMatrix();
        trailInstanced.setMatrixAt(i, _dummy.matrix);
      }
      trailInstanced.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < MAX_RINGS; i++) {
        const rg = ringPool[i];
        if (!rg.active) {
          _dummy.scale.set(0, 0, 0);
          _dummy.updateMatrix();
          ringInstanced.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        rg.age += dt;
        if (rg.age >= rg.maxAge) {
          rg.active = false;
          _dummy.scale.set(0, 0, 0);
          _dummy.updateMatrix();
          ringInstanced.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        const t = rg.age / rg.maxAge;
        const r = THREE.MathUtils.lerp(0.9, rg.maxRadius, 1 - Math.pow(1 - t, 2));
        const thick = Math.max(0.05, (1 - t) * 1.4);
        _dummy.position.copy(rg.pos);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.set(r, thick, r);
        _dummy.updateMatrix();
        ringInstanced.setMatrixAt(i, _dummy.matrix);
      }
      ringInstanced.instanceMatrix.needsUpdate = true;

      rainInstanced.visible = showRain;
      if (showRain) {
        for (let i = 0; i < rainCap; i++) {
          const r = rainPool[i];
          r.y -= r.speed * dt;
          if (r.y < 0) {
            r.y += 16;
            r.x = (Math.random() - 0.5) * 34;
            r.z = (Math.random() - 0.5) * 38 - 10;
          }
          _dummy.position.set(playerWorldPos.x + r.x, r.y, playerWorldPos.z + r.z);
          _dummy.rotation.set(0.18, 0, 0.08);
          _dummy.scale.set(1, 1, 1);
          _dummy.updateMatrix();
          rainInstanced.setMatrixAt(i, _dummy.matrix);
        }
        rainInstanced.instanceMatrix.needsUpdate = true;
      }
    },

    dispose() {
      smokeGeo.dispose();
      smokeMat.dispose();
      toonGrad.dispose();
      sparkGeo.dispose();
      sparkMat.dispose();
      skidGeo.dispose();
      skidMat.dispose();
      trailGeo.dispose();
      trailMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      rainGeo.dispose();
      rainMat.dispose();
    },
  };
}
