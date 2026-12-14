import * as THREE from 'three';
import {
  createAnimeBuildingMaterial,
  createBuildingFacadeTexture,
  createInkEdgeLineMaterial,
  createNeonSignTexture,
  createSidewalkTexture,
} from './materials';
import { WeatherPreset } from './types';

export const CITY_STREET_CENTERS = [-275, -165, -55, 55, 165, 275];
export const CITY_BLOCK_CENTERS = [-220, -110, 0, 110, 220];
export const CITY_PITCH = 110;
// 7 lanes x 3.8m = 26.6m wide Tokyo boulevards (half-width 13.3m)
export const CITY_ROAD_HALF_WIDTH = 13.3;
export const CITY_BLOCK_HALF = 41.7;
export const CITY_CORNER_RADIUS = 4.6;
export const CITY_BUILDING_HALF = 36.2;
export const CITY_BUILDING_CORNER = 3.8;
export const CITY_OUTER_BOUND = 289.6;
export const CITY_SEVEN_LANES = [-11.4, -7.6, -3.8, 0, 3.8, 7.6, 11.4];

function createRoundedSquareGeo(size: number, radius: number, height: number): THREE.ExtrudeGeometry {
  const h = size / 2;
  const r = Math.min(radius, h - 0.1);
  const shape = new THREE.Shape();
  shape.moveTo(-h + r, -h);
  shape.lineTo(h - r, -h);
  shape.absarc(h - r, -h + r, r, -Math.PI / 2, 0, false);
  shape.lineTo(h, h - r);
  shape.absarc(h - r, h - r, r, 0, Math.PI / 2, false);
  shape.lineTo(-h + r, h);
  shape.absarc(-h + r, h - r, r, Math.PI / 2, Math.PI, false);
  shape.lineTo(-h, -h + r);
  shape.absarc(-h + r, -h + r, r, Math.PI, Math.PI * 1.5, false);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.08,
    bevelSegments: 2,
    curveSegments: 8,
  });
  geo.rotateX(-Math.PI / 2);
  return geo;
}

export interface CityCollisionResult {
  x: number;
  z: number;
  hit: boolean;
  normalX: number;
  normalZ: number;
  penetration: number;
  leverTorque: number; // + turns left (+yaw), - turns right (-yaw)
}

export interface CityWorld {
  root: THREE.Group;
  checkpointPos: THREE.Vector3;
  checkpointAxis: 'ns' | 'ew';
  setVisible: (visible: boolean) => void;
  setWeather: (weather: WeatherPreset) => void;
  isOnSidewalk: (x: number, z: number) => boolean;
  resolveCarCollision: (x: number, z: number, bodyYaw: number) => CityCollisionResult;
  resolvePointSafe: (x: number, z: number, radius?: number) => { x: number; z: number };
  advanceCheckpoint: (playerX: number, playerZ: number) => void;
  update: (
    playerWorldPos: THREE.Vector3,
    playerYaw: number,
    time: number,
    isBraking: boolean
  ) => void;
  dispose: () => void;
}

export function createCityWorld(scene: THREE.Scene, maxAniso: number): CityWorld {
  const root = new THREE.Group();
  root.visible = false;
  scene.add(root);

  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];
  const disposableTexs: THREE.Texture[] = [];
  const instancedMeshes: THREE.InstancedMesh[] = [];

  // 1. 5-Lane Tokyo Metropolis Asphalt & Shibuya Scramble Shader Ground Plane
  const groundGeo = new THREE.PlaneGeometry(920, 920, 1, 1);
  groundGeo.rotateX(-Math.PI / 2);
  disposableGeos.push(groundGeo);

  const groundMat = new THREE.ShaderMaterial({
    uniforms: {
      uPlayerPos: { value: new THREE.Vector3(0, 0, 0) },
      uPlayerYaw: { value: 0 },
      uBrake: { value: 0 },
      uFogColor: { value: new THREE.Color('#090e1d') },
      uFogDensity: { value: 0.0024 },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uPlayerPos;
      uniform float uPlayerYaw;
      uniform float uBrake;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec3 vWorldPos;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        vec2 p = vWorldPos.xz;

        // Nearest 7-lane boulevard centerline (at +/-55, +/-165, +/-275)
        float distX = abs(mod(p.x + 1100.0, 110.0) - 55.0);
        float distZ = abs(mod(p.y + 1100.0, 110.0) - 55.0);

        float inBound = step(max(abs(p.x), abs(p.y)), 291.3);
        float onRoadX = step(distZ, 13.35) * inBound;
        float onRoadZ = step(distX, 13.35) * inBound;
        float onAsphalt = max(onRoadX, onRoadZ);

        float grain = noise(p * 1.9);
        float wear = noise(p * 0.22);
        vec3 roadCol = vec3(0.025, 0.032, 0.056) + grain * 0.011 + wear * 0.008;
        vec3 sidewalkCol = vec3(0.055, 0.068, 0.105) + grain * 0.014;
        vec3 col = mix(sidewalkCol, roadCol, onAsphalt);

        float inInterX = step(distX, 13.5);
        float inInterZ = step(distZ, 13.5);
        float inIntersection = inInterX * inInterZ;
        float notIntersection = 1.0 - inIntersection;

        // 7-Lane Markings: 6 lane dividers at +/-1.9m, +/-5.7m, +/-9.5m create 7 distinct 3.8m lanes!
        if (onAsphalt > 0.5) {
          if (onRoadZ > 0.5 && distZ > 17.5) {
            float dash = step(0.42, fract(p.y * 0.075));
            float innerDiv = smoothstep(0.11, 0.04, abs(distX - 1.9)) * dash;
            float midDiv = smoothstep(0.11, 0.04, abs(distX - 5.7)) * dash;
            float outerDiv = smoothstep(0.11, 0.04, abs(distX - 9.5)) * dash;
            float edgeLine = smoothstep(0.14, 0.05, abs(distX - 12.95));
            float centerLaneMask = 1.0 - smoothstep(1.6, 1.9, distX);
            col += vec3(0.004, 0.008, 0.014) * centerLaneMask * notIntersection;
            col = mix(col, vec3(0.96, 0.72, 0.22), innerDiv * 0.85 * notIntersection);
            col = mix(col, vec3(0.86, 0.92, 1.0), clamp(midDiv + outerDiv, 0.0, 1.0) * 0.84 * notIntersection);
            col = mix(col, vec3(0.92, 0.95, 1.0), edgeLine * 0.78 * notIntersection);

            float stopBar = step(17.6, distZ) * step(distZ, 18.15) * step(distX, 12.9);
            col = mix(col, vec3(0.92, 0.95, 1.0), stopBar * 0.85);
          }

          if (onRoadX > 0.5 && distX > 17.5) {
            float dash = step(0.42, fract(p.x * 0.075));
            float innerDiv = smoothstep(0.11, 0.04, abs(distZ - 1.9)) * dash;
            float midDiv = smoothstep(0.11, 0.04, abs(distZ - 5.7)) * dash;
            float outerDiv = smoothstep(0.11, 0.04, abs(distZ - 9.5)) * dash;
            float edgeLine = smoothstep(0.14, 0.05, abs(distZ - 12.95));
            float centerLaneMask = 1.0 - smoothstep(1.6, 1.9, distZ);
            col += vec3(0.004, 0.008, 0.014) * centerLaneMask * notIntersection;
            col = mix(col, vec3(0.96, 0.72, 0.22), innerDiv * 0.85 * notIntersection);
            col = mix(col, vec3(0.86, 0.92, 1.0), clamp(midDiv + outerDiv, 0.0, 1.0) * 0.84 * notIntersection);
            col = mix(col, vec3(0.92, 0.95, 1.0), edgeLine * 0.78 * notIntersection);

            float stopBar = step(17.6, distX) * step(distX, 18.15) * step(distZ, 12.9);
            col = mix(col, vec3(0.92, 0.95, 1.0), stopBar * 0.85);
          }

          // Wide 7-lane Zebra crosswalks at every intersection entrance
          float cwBandZ = step(13.7, distZ) * step(distZ, 17.2) * step(distX, 12.9);
          float cwStripesZ = step(0.42, fract(p.x * 0.55));
          float cwBandX = step(13.7, distX) * step(distX, 17.2) * step(distZ, 12.9);
          float cwStripesX = step(0.42, fract(p.y * 0.55));
          float zebra = clamp(cwBandZ * cwStripesZ + cwBandX * cwStripesX, 0.0, 1.0);
          col = mix(col, vec3(0.88, 0.93, 1.0), zebra * 0.84);

          // Shibuya diagonal scramble stripes inside central 4 intersections (+/-55, +/-55)
          float isCentral = step(abs(p.x), 80.0) * step(abs(p.y), 80.0);
          if (inIntersection > 0.5 && isCentral > 0.5) {
            float diagA = smoothstep(1.8, 1.4, abs(distX - distZ)) * step(0.44, fract((p.x + p.y) * 0.45));
            col = mix(col, vec3(0.82, 0.89, 0.98), diagA * 0.65);
          }
        }

        // Direct car headlights & taillights illumination pool on matte asphalt
        vec2 deltaXZ = vWorldPos.xz - uPlayerPos.xz;
        float cy = cos(uPlayerYaw);
        float sy = sin(uPlayerYaw);
        float carLocalX = deltaXZ.x * cy - deltaXZ.y * sy;
        float carLocalBack = deltaXZ.x * sy + deltaXZ.y * cy;

        float behindCar = smoothstep(-0.5, 2.2, carLocalBack) * exp(-max(0.0, carLocalBack) * 0.14);
        float tailSpread = exp(-abs(carLocalX) * 1.2);
        vec3 tailGlow = vec3(1.0, 0.12, 0.22) * (0.45 + 0.55 * uBrake);
        col += tailGlow * behindCar * tailSpread * 0.42 * onAsphalt;

        float aheadCar = smoothstep(0.5, -3.0, carLocalBack) * exp(-max(0.0, -carLocalBack) * 0.055);
        float headSpread = exp(-abs(carLocalX) * 0.42);
        col += vec3(0.52, 0.82, 1.0) * aheadCar * headSpread * 0.28 * onAsphalt;

        float dist = length(cameraPosition - vWorldPos);
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  disposableMats.push(groundMat);

  const groundMesh = new THREE.Mesh(groundGeo, groundMat);
  groundMesh.receiveShadow = true;
  root.add(groundMesh);

  // 2. Raised City Block Sidewalks & Illuminated Commercial Podiums
  const blockCoords: Array<{ x: number; z: number; inner: boolean }> = [];
  for (let gx = -330; gx <= 330; gx += 110) {
    for (let gz = -330; gz <= 330; gz += 110) {
      const inner = Math.abs(gx) <= 220 && Math.abs(gz) <= 220;
      blockCoords.push({ x: gx, z: gz, inner });
    }
  }

  const sidewalkTex = createSidewalkTexture(maxAniso);
  disposableTexs.push(sidewalkTex);
  const sidewalkGeo = createRoundedSquareGeo(CITY_BLOCK_HALF * 2, CITY_CORNER_RADIUS, 0.14);
  const sidewalkMat = new THREE.MeshStandardMaterial({
    color: '#94a3b8',
    map: sidewalkTex,
    roughness: 0.82,
    metalness: 0.12,
  });
  disposableGeos.push(sidewalkGeo);
  disposableMats.push(sidewalkMat);
  const sidewalkInst = new THREE.InstancedMesh(sidewalkGeo, sidewalkMat, blockCoords.length);
  sidewalkInst.receiveShadow = true;

  const curbAccentGeo = createRoundedSquareGeo(CITY_BLOCK_HALF * 2 + 0.25, CITY_CORNER_RADIUS + 0.1, 0.05);
  const curbAccentMat = new THREE.MeshBasicMaterial({ color: '#334155' });
  disposableGeos.push(curbAccentGeo);
  disposableMats.push(curbAccentMat);
  const curbInst = new THREE.InstancedMesh(curbAccentGeo, curbAccentMat, blockCoords.length);

  // Solid Tokyo commercial ground podium matching CITY_BUILDING_HALF (39.5m)
  const podiumGeo = createRoundedSquareGeo(CITY_BUILDING_HALF * 2, CITY_BUILDING_CORNER, 5.2);
  const podiumMat = new THREE.MeshStandardMaterial({
    color: '#0e1428',
    roughness: 0.42,
    metalness: 0.52,
  });
  disposableGeos.push(podiumGeo);
  disposableMats.push(podiumMat);
  const podiumInst = new THREE.InstancedMesh(podiumGeo, podiumMat, blockCoords.length);
  podiumInst.receiveShadow = true;

  const podiumTrimGeo = createRoundedSquareGeo(CITY_BUILDING_HALF * 2 + 0.18, CITY_BUILDING_CORNER + 0.08, 0.28);
  const podiumTrimMat = new THREE.MeshBasicMaterial({ color: '#0ea5e9' });
  const storefrontBandGeo = createRoundedSquareGeo(CITY_BUILDING_HALF * 2 + 0.14, CITY_BUILDING_CORNER + 0.06, 0.55);
  const storefrontBandMat = new THREE.MeshBasicMaterial({ color: '#ec4899' });
  disposableGeos.push(podiumTrimGeo, storefrontBandGeo);
  disposableMats.push(podiumTrimMat, storefrontBandMat);
  const podiumTrimInst = new THREE.InstancedMesh(podiumTrimGeo, podiumTrimMat, blockCoords.length);
  const storefrontBandInst = new THREE.InstancedMesh(storefrontBandGeo, storefrontBandMat, blockCoords.length);

  const dummy = new THREE.Object3D();
  blockCoords.forEach((b, i) => {
    dummy.position.set(b.x, 0.01, b.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    sidewalkInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(b.x, 0.13, b.z);
    dummy.updateMatrix();
    curbInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(b.x, 0.14, b.z);
    dummy.updateMatrix();
    podiumInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(b.x, 5.22, b.z);
    dummy.updateMatrix();
    podiumTrimInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(b.x, 3.05, b.z);
    dummy.updateMatrix();
    storefrontBandInst.setMatrixAt(i, dummy.matrix);
  });
  [sidewalkInst, curbInst, podiumInst, podiumTrimInst, storefrontBandInst].forEach((m) => {
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
    root.add(m);
  });

  // 3. Varied Multi-Tier Tokyo Skyscrapers, Stepped Setbacks, Spires & Aviation Beacons
  const buildingAccents = ['#f472b6', '#22d3ee', '#c084fc', '#fb7185'];
  const buildingTextures = buildingAccents.map((hex, idx) =>
    createBuildingFacadeTexture(hex, idx + 31, maxAniso)
  );
  const buildingMats = buildingAccents.map((hex, idx) =>
    createAnimeBuildingMaterial(buildingTextures[idx], hex)
  );
  buildingTextures.forEach((t) => disposableTexs.push(t));
  buildingMats.forEach((m) => disposableMats.push(m));

  const edgeLineMat = createInkEdgeLineMaterial('#03050d', 0.72);
  const unitTowerGeo = new THREE.BoxGeometry(1, 1, 1);
  const unitCrownGeo = new THREE.BoxGeometry(1, 1, 1);
  const spireGeo = new THREE.CylinderGeometry(0.14, 0.45, 1, 6);
  const beaconGeo = new THREE.SphereGeometry(0.45, 8, 6);
  const crownMatCyan = new THREE.MeshBasicMaterial({ color: '#22d3ee' });
  const crownMatMagenta = new THREE.MeshBasicMaterial({ color: '#e879f9' });
  const crownMatAmber = new THREE.MeshBasicMaterial({ color: '#f59e0b' });
  const beaconMat = new THREE.MeshBasicMaterial({ color: '#ef4444' });
  const penthouseMat = new THREE.MeshStandardMaterial({
    color: '#0f172a',
    roughness: 0.65,
    metalness: 0.35,
  });
  disposableGeos.push(unitTowerGeo, unitCrownGeo, spireGeo, beaconGeo);
  disposableMats.push(edgeLineMat, crownMatCyan, crownMatMagenta, crownMatAmber, beaconMat, penthouseMat);

  interface TowerPlacement {
    x: number;
    z: number;
    w: number;
    d: number;
    h: number;
    matIdx: number;
    crownType: 0 | 1 | 2;
    hasSetback: boolean;
    hasSpire: boolean;
  }
  const towers: TowerPlacement[] = [];

  blockCoords.forEach((blk, bIdx) => {
    // Varied layout: some blocks have 4 towers, some have 1 massive central Shinjuku twin-tier flagship + corner arcades
    const style = (bIdx * 7 + (blk.inner ? 1 : 3)) % 3;
    if (style === 0 && blk.inner) {
      const hMain = 48 + ((bIdx * 13) % 9) * 5.2;
      towers.push({
        x: blk.x,
        z: blk.z,
        w: 38,
        d: 38,
        h: hMain,
        matIdx: bIdx % buildingMats.length,
        crownType: (bIdx % 3) as 0 | 1 | 2,
        hasSetback: true,
        hasSpire: true,
      });
      const cornerOffs = [
        [-20.5, -20.5],
        [20.5, -20.5],
        [-20.5, 20.5],
        [20.5, 20.5],
      ];
      cornerOffs.forEach(([ox, oz], cIdx) => {
        towers.push({
          x: blk.x + ox,
          z: blk.z + oz,
          w: 19,
          d: 19,
          h: 16 + ((bIdx + cIdx) % 4) * 3.5,
          matIdx: (bIdx + cIdx + 1) % buildingMats.length,
          crownType: ((bIdx + cIdx) % 3) as 0 | 1 | 2,
          hasSetback: false,
          hasSpire: false,
        });
      });
    } else {
      const subOffsets = [
        [-16.5, -16.5],
        [16.5, -16.5],
        [-16.5, 16.5],
        [16.5, 16.5],
      ];
      subOffsets.forEach(([ox, oz], subIdx) => {
        const seed = bIdx * 17 + subIdx * 31 + 7;
        const w = 20 + (seed % 5) * 2.1;
        const d = 20 + ((seed * 3) % 5) * 2.1;
        const h = (blk.inner ? 24 : 42) + ((seed * 11) % 14) * 4.5;
        towers.push({
          x: blk.x + ox,
          z: blk.z + oz,
          w,
          d,
          h,
          matIdx: (bIdx + subIdx) % buildingMats.length,
          crownType: ((bIdx + subIdx) % 3) as 0 | 1 | 2,
          hasSetback: h > 44,
          hasSpire: h > 64,
        });
      });
    }
  });

  const towerBuckets: TowerPlacement[][] = [[], [], [], []];
  const crownBuckets: TowerPlacement[][] = [[], [], []];
  const setbackTowers: TowerPlacement[] = [];
  const spireTowers: TowerPlacement[] = [];
  towers.forEach((t) => {
    towerBuckets[t.matIdx].push(t);
    crownBuckets[t.crownType].push(t);
    if (t.hasSetback) setbackTowers.push(t);
    if (t.hasSpire) spireTowers.push(t);
  });

  towerBuckets.forEach((bucket, matIdx) => {
    if (bucket.length === 0) return;
    const inst = new THREE.InstancedMesh(unitTowerGeo, buildingMats[matIdx], bucket.length);
    bucket.forEach((t, i) => {
      dummy.position.set(t.x, t.h / 2 + 0.34, t.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(t.w, t.h, t.d);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    root.add(inst);
    instancedMeshes.push(inst);
  });

  // Upper setback tiers for tiered Tokyo skyline silhouettes
  if (setbackTowers.length > 0) {
    const setbackInst = new THREE.InstancedMesh(unitTowerGeo, buildingMats[1], setbackTowers.length);
    setbackTowers.forEach((t, i) => {
      const sh = t.h * 0.26;
      dummy.position.set(t.x, t.h + 0.34 + sh * 0.5, t.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(t.w * 0.64, sh, t.d * 0.64);
      dummy.updateMatrix();
      setbackInst.setMatrixAt(i, dummy.matrix);
    });
    setbackInst.instanceMatrix.needsUpdate = true;
    setbackInst.computeBoundingSphere();
    root.add(setbackInst);
    instancedMeshes.push(setbackInst);
  }

  // Rooftop penthouses & spires + blinking aircraft beacons
  const penthouseInst = new THREE.InstancedMesh(unitTowerGeo, penthouseMat, towers.length);
  towers.forEach((t, i) => {
    const topY = t.hasSetback ? t.h * 1.26 + 0.34 : t.h + 0.34;
    const phH = 3.2 + (i % 3) * 1.4;
    dummy.position.set(t.x, topY + phH / 2, t.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(t.w * 0.38, phH, t.d * 0.38);
    dummy.updateMatrix();
    penthouseInst.setMatrixAt(i, dummy.matrix);
  });
  penthouseInst.instanceMatrix.needsUpdate = true;
  penthouseInst.computeBoundingSphere();
  root.add(penthouseInst);

  if (spireTowers.length > 0) {
    const spireInst = new THREE.InstancedMesh(spireGeo, penthouseMat, spireTowers.length);
    const beaconInst = new THREE.InstancedMesh(beaconGeo, beaconMat, spireTowers.length);
    spireTowers.forEach((t, i) => {
      const topY = (t.hasSetback ? t.h * 1.26 : t.h) + 4.0;
      const spH = 14 + (i % 4) * 4;
      dummy.position.set(t.x, topY + spH * 0.5, t.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, spH, 1);
      dummy.updateMatrix();
      spireInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(t.x, topY + spH + 0.4, t.z);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      beaconInst.setMatrixAt(i, dummy.matrix);
    });
    spireInst.instanceMatrix.needsUpdate = true;
    spireInst.computeBoundingSphere();
    beaconInst.instanceMatrix.needsUpdate = true;
    beaconInst.computeBoundingSphere();
    root.add(spireInst, beaconInst);
    instancedMeshes.push(spireInst, beaconInst);
  }

  // Manga ink edge lines for skyscraper silhouettes
  const edgePositions = new Float32Array(towers.length * 24 * 3);
  let ep = 0;
  const pushEdge = (x1: number, y1: number, z1: number, x2: number, y2: number, z2: number) => {
    edgePositions[ep++] = x1;
    edgePositions[ep++] = y1;
    edgePositions[ep++] = z1;
    edgePositions[ep++] = x2;
    edgePositions[ep++] = y2;
    edgePositions[ep++] = z2;
  };
  towers.forEach((t) => {
    const hw = t.w * 0.5 + 0.04;
    const hd = t.d * 0.5 + 0.04;
    const y0 = 0.34;
    const y1 = t.h + 0.34;
    const x0 = t.x - hw;
    const x1 = t.x + hw;
    const z0 = t.z - hd;
    const z1 = t.z + hd;
    pushEdge(x0, y0, z0, x0, y1, z0);
    pushEdge(x1, y0, z0, x1, y1, z0);
    pushEdge(x1, y0, z1, x1, y1, z1);
    pushEdge(x0, y0, z1, x0, y1, z1);
    pushEdge(x0, y1, z0, x1, y1, z0);
    pushEdge(x1, y1, z0, x1, y1, z1);
    pushEdge(x1, y1, z1, x0, y1, z1);
    pushEdge(x0, y1, z1, x0, y1, z0);
    const ym = y0 + t.h * 0.5;
    pushEdge(x0, ym, z0, x1, ym, z0);
    pushEdge(x1, ym, z0, x1, ym, z1);
    pushEdge(x1, ym, z1, x0, ym, z1);
    pushEdge(x0, ym, z1, x0, ym, z0);
  });
  const towerEdgesGeo = new THREE.BufferGeometry();
  towerEdgesGeo.setAttribute('position', new THREE.BufferAttribute(edgePositions.subarray(0, ep), 3));
  towerEdgesGeo.computeBoundingSphere();
  disposableGeos.push(towerEdgesGeo);
  root.add(new THREE.LineSegments(towerEdgesGeo, edgeLineMat));

  const crownMaterials = [crownMatCyan, crownMatMagenta, crownMatAmber];
  crownBuckets.forEach((list, cIdx) => {
    if (list.length === 0) return;
    const inst = new THREE.InstancedMesh(unitCrownGeo, crownMaterials[cIdx], list.length);
    list.forEach((t, i) => {
      dummy.position.set(t.x, t.h + 0.34, t.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(t.w + 0.45, 0.62, t.d + 0.45);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    root.add(inst);
    instancedMeshes.push(inst);
  });

  // 4. Elevated Shuto Expressway Viaduct Overpass (running along x = -55 at y = 13.5m)
  const viaductMat = new THREE.MeshStandardMaterial({
    color: '#131a30',
    roughness: 0.6,
    metalness: 0.45,
  });
  const viaductGlowMat = new THREE.MeshBasicMaterial({ color: '#38bdf8' });
  const viaductPinkMat = new THREE.MeshBasicMaterial({ color: '#f472b6' });
  disposableMats.push(viaductMat, viaductGlowMat, viaductPinkMat);

  const viaductDeckGeo = new THREE.BoxGeometry(16.5, 1.4, 596);
  const viaductRailGeo = new THREE.BoxGeometry(0.45, 1.1, 596);
  const viaductStripGeo = new THREE.BoxGeometry(0.24, 0.26, 596);
  const pierGeo = new THREE.BoxGeometry(2.2, 13.2, 2.8);
  const pierCapGeo = new THREE.BoxGeometry(29.8, 1.1, 2.4);
  disposableGeos.push(viaductDeckGeo, viaductRailGeo, viaductStripGeo, pierGeo, pierCapGeo);

  const viaductDeck = new THREE.Mesh(viaductDeckGeo, viaductMat);
  viaductDeck.position.set(-55, 13.8, 0);
  const vRailL = new THREE.Mesh(viaductRailGeo, viaductMat);
  vRailL.position.set(-55 - 8.0, 15.0, 0);
  const vRailR = new THREE.Mesh(viaductRailGeo, viaductMat);
  vRailR.position.set(-55 + 8.0, 15.0, 0);
  const vStripL = new THREE.Mesh(viaductStripGeo, viaductGlowMat);
  vStripL.position.set(-55 - 8.3, 13.8, 0);
  const vStripR = new THREE.Mesh(viaductStripGeo, viaductPinkMat);
  vStripR.position.set(-55 + 8.3, 13.8, 0);
  root.add(viaductDeck, vRailL, vRailR, vStripL, vStripR);

  // Viaduct support piers placed outside the 26.6m (half 13.3m) 7-lane road on sidewalk margins
  const pierPositionsZ = [-255, -205, -145, -95, -35, 15, 75, 125, 185, 235];
  const pierInst = new THREE.InstancedMesh(pierGeo, viaductMat, pierPositionsZ.length * 2);
  const pierCapInst = new THREE.InstancedMesh(pierCapGeo, viaductMat, pierPositionsZ.length);
  pierPositionsZ.forEach((pz, idx) => {
    dummy.position.set(-55 - 14.6, 6.6, pz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    pierInst.setMatrixAt(idx * 2, dummy.matrix);

    dummy.position.set(-55 + 14.6, 6.6, pz);
    dummy.updateMatrix();
    pierInst.setMatrixAt(idx * 2 + 1, dummy.matrix);

    dummy.position.set(-55, 12.6, pz);
    dummy.updateMatrix();
    pierCapInst.setMatrixAt(idx, dummy.matrix);
  });
  pierInst.instanceMatrix.needsUpdate = true;
  pierCapInst.instanceMatrix.needsUpdate = true;
  root.add(pierInst, pierCapInst);
  instancedMeshes.push(pierInst, pierCapInst);

  // 5. Japanese Neon Billboards & Kabukicho / Akihabara 5-Lane Boulevard Archways
  const neonWords = [
    { text: '湾岸高速', p: '#ff2ea6', s: '#7e22ce', vert: true },
    { text: '渋谷区', p: '#06b6d4', s: '#2563eb', vert: true },
    { text: '深夜疾走', p: '#d946ef', s: '#ec4899', vert: true },
    { text: 'ドリフト', p: '#22d3ee', s: '#9333ea', vert: false },
    { text: '東京極限', p: '#f43f5e', s: '#a855f7', vert: true },
    { text: '首都高', p: '#38bdf8', s: '#4f46e5', vert: false },
    { text: '新宿一番街', p: '#fb7185', s: '#be123c', vert: false },
    { text: '秋葉原', p: '#22d3ee', s: '#0284c7', vert: false },
  ];
  const signMats = neonWords.map((w) => {
    const tex = createNeonSignTexture(w.text, w.p, w.s, w.vert, maxAniso);
    disposableTexs.push(tex);
    const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide });
    disposableMats.push(mat);
    return mat;
  });
  const vertSignGeo = new THREE.PlaneGeometry(3.4, 10.6);
  const horizSignGeo = new THREE.PlaneGeometry(8.8, 3.8);
  disposableGeos.push(vertSignGeo, horizSignGeo);

  const signBuckets: Array<Array<{ x: number; y: number; z: number; ry: number }>> = neonWords.map(() => []);
  blockCoords.forEach((blk, bIdx) => {
    if (!blk.inner) return;
    const s1 = (bIdx * 3) % neonWords.length;
    const s2 = (bIdx * 3 + 2) % neonWords.length;
    const s3 = (bIdx * 5 + 1) % neonWords.length;
    // Flush against building podium / lower faces facing the 5-lane avenues
    signBuckets[s1].push({
      x: blk.x - CITY_BUILDING_HALF - 0.16,
      y: 11.4,
      z: blk.z - 12,
      ry: -Math.PI / 2,
    });
    signBuckets[s2].push({
      x: blk.x + 12,
      y: 10.6,
      z: blk.z + CITY_BUILDING_HALF + 0.16,
      ry: 0,
    });
    signBuckets[s3].push({
      x: blk.x + CITY_BUILDING_HALF + 0.16,
      y: 9.8,
      z: blk.z + 10,
      ry: Math.PI / 2,
    });
  });

  signBuckets.forEach((bucket, wIdx) => {
    if (bucket.length === 0) return;
    const geo = neonWords[wIdx].vert ? vertSignGeo : horizSignGeo;
    const inst = new THREE.InstancedMesh(geo, signMats[wIdx], bucket.length);
    bucket.forEach((s, i) => {
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(0, s.ry, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    root.add(inst);
    instancedMeshes.push(inst);
  });

  // Glowing 7-lane Tokyo District Archways (spanning +/-14.3m outside the 26.6m road)
  const archSpots: Array<{ x: number; z: number; ry: number; signIdx: number; color: string }> = [
    { x: 55, z: 126, ry: 0, signIdx: 6, color: '#f43f5e' },
    { x: 55, z: -90, ry: 0, signIdx: 7, color: '#22d3ee' },
    { x: 165, z: 19, ry: 0, signIdx: 3, color: '#e879f9' },
    { x: 19, z: 55, ry: Math.PI / 2, signIdx: 5, color: '#38bdf8' },
    { x: 126, z: -55, ry: Math.PI / 2, signIdx: 6, color: '#ec4899' },
  ];
  const archPostGeo = new THREE.BoxGeometry(0.75, 8.8, 0.75);
  const archBeamGeo = new THREE.BoxGeometry(29.6, 1.35, 0.9);
  const archBoardGeo = new THREE.PlaneGeometry(13.2, 2.8);
  disposableGeos.push(archPostGeo, archBeamGeo, archBoardGeo);

  archSpots.forEach((a) => {
    const ag = new THREE.Group();
    ag.position.set(a.x, 0, a.z);
    ag.rotation.y = a.ry;
    const glowMat = new THREE.MeshBasicMaterial({ color: a.color });
    disposableMats.push(glowMat);

    const pL = new THREE.Mesh(archPostGeo, viaductMat);
    pL.position.set(-14.3, 4.4, 0);
    const pR = new THREE.Mesh(archPostGeo, viaductMat);
    pR.position.set(14.3, 4.4, 0);
    const beam = new THREE.Mesh(archBeamGeo, glowMat);
    beam.position.set(0, 8.5, 0);
    const boardF = new THREE.Mesh(archBoardGeo, signMats[a.signIdx]);
    boardF.position.set(0, 8.5, 0.48);
    const boardB = new THREE.Mesh(archBoardGeo, signMats[a.signIdx]);
    boardB.position.set(0, 8.5, -0.48);
    boardB.rotation.y = Math.PI;
    ag.add(pL, pR, beam, boardF, boardB);
    root.add(ag);
  });

  // 6. Intersection Traffic Signal Gantries & Sidewalk Streetlamps / Trees / Vending Machines
  const lampPositions: Array<{ x: number; z: number; ry: number }> = [];
  const treePositions: Array<{ x: number; z: number }> = [];
  const vendPositions: Array<{ x: number; z: number; ry: number }> = [];
  blockCoords.forEach((blk) => {
    if (!blk.inner) return;
    [-25, 25].forEach((off) => {
      lampPositions.push({ x: blk.x - (CITY_BUILDING_HALF + 0.35), z: blk.z + off, ry: 0 });
      lampPositions.push({ x: blk.x + (CITY_BUILDING_HALF + 0.35), z: blk.z + off, ry: Math.PI });
      lampPositions.push({ x: blk.x + off, z: blk.z - (CITY_BUILDING_HALF + 0.35), ry: -Math.PI / 2 });
      lampPositions.push({ x: blk.x + off, z: blk.z + (CITY_BUILDING_HALF + 0.35), ry: Math.PI / 2 });
    });
    // Flush against building wall so cars driving sidewalks can never pass through props
    treePositions.push(
      { x: blk.x - (CITY_BUILDING_HALF + 0.45), z: blk.z },
      { x: blk.x + (CITY_BUILDING_HALF + 0.45), z: blk.z },
      { x: blk.x, z: blk.z - (CITY_BUILDING_HALF + 0.45) },
      { x: blk.x, z: blk.z + (CITY_BUILDING_HALF + 0.45) }
    );
    vendPositions.push(
      { x: blk.x - (CITY_BUILDING_HALF + 0.35), z: blk.z - 8, ry: -Math.PI / 2 },
      { x: blk.x + 8, z: blk.z + (CITY_BUILDING_HALF + 0.35), ry: 0 }
    );
  });

  const poleGeo = new THREE.CylinderGeometry(0.1, 0.14, 7.8, 8);
  const armGeo = new THREE.BoxGeometry(2.9, 0.14, 0.16);
  const headGeo = new THREE.BoxGeometry(0.95, 0.18, 0.38);
  const poleMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.45, metalness: 0.65 });
  const headMat = new THREE.MeshBasicMaterial({ color: '#f0abfc' });
  disposableGeos.push(poleGeo, armGeo, headGeo);
  disposableMats.push(poleMat, headMat);

  const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, lampPositions.length);
  const armInst = new THREE.InstancedMesh(armGeo, poleMat, lampPositions.length);
  const headInst = new THREE.InstancedMesh(headGeo, headMat, lampPositions.length);

  lampPositions.forEach((lp, i) => {
    dummy.position.set(lp.x, 3.9, lp.z);
    dummy.rotation.set(0, lp.ry, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poleInst.setMatrixAt(i, dummy.matrix);

    const dx = -Math.cos(lp.ry) * 1.25;
    const dz = Math.sin(lp.ry) * 1.25;
    dummy.position.set(lp.x + dx, 7.8, lp.z + dz);
    dummy.updateMatrix();
    armInst.setMatrixAt(i, dummy.matrix);

    const hdx = -Math.cos(lp.ry) * 2.4;
    const hdz = Math.sin(lp.ry) * 2.4;
    dummy.position.set(lp.x + hdx, 7.66, lp.z + hdz);
    dummy.updateMatrix();
    headInst.setMatrixAt(i, dummy.matrix);
  });
  [poleInst, armInst, headInst].forEach((m) => {
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
    root.add(m);
  });

  // Sakura / Ginkgo street trees along building frontages
  const trunkGeo = new THREE.CylinderGeometry(0.14, 0.22, 2.8, 7);
  const canopyGeo = new THREE.IcosahedronGeometry(1.55, 1);
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#2b1d19', roughness: 0.9 });
  const sakuraMat = new THREE.MeshToonMaterial({ color: '#f472b6', emissive: '#4c0519', emissiveIntensity: 0.35 });
  disposableGeos.push(trunkGeo, canopyGeo);
  disposableMats.push(trunkMat, sakuraMat);
  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treePositions.length);
  const canopyInst = new THREE.InstancedMesh(canopyGeo, sakuraMat, treePositions.length);
  treePositions.forEach((tp, i) => {
    dummy.position.set(tp.x, 1.5, tp.z);
    dummy.rotation.set(0, i * 0.7, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(tp.x, 3.6, tp.z);
    dummy.scale.set(1.05, 0.85, 1.05);
    dummy.updateMatrix();
    canopyInst.setMatrixAt(i, dummy.matrix);
  });
  trunkInst.instanceMatrix.needsUpdate = true;
  canopyInst.instanceMatrix.needsUpdate = true;
  root.add(trunkInst, canopyInst);

  // Glowing Japanese vending machines flush with building walls
  const vendGeo = new THREE.BoxGeometry(1.1, 1.95, 0.72);
  const vendGlowGeo = new THREE.PlaneGeometry(0.9, 1.1);
  const vendBodyMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.4, metalness: 0.5 });
  const vendGlowMat = new THREE.MeshBasicMaterial({ color: '#67e8f9' });
  disposableGeos.push(vendGeo, vendGlowGeo);
  disposableMats.push(vendBodyMat, vendGlowMat);
  const vendInst = new THREE.InstancedMesh(vendGeo, vendBodyMat, vendPositions.length);
  const vendFaceInst = new THREE.InstancedMesh(vendGlowGeo, vendGlowMat, vendPositions.length);
  vendPositions.forEach((vp, i) => {
    dummy.position.set(vp.x, 1.12, vp.z);
    dummy.rotation.set(0, vp.ry, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    vendInst.setMatrixAt(i, dummy.matrix);

    const fx = Math.sin(vp.ry) * 0.37;
    const fz = Math.cos(vp.ry) * 0.37;
    dummy.position.set(vp.x + fx, 1.28, vp.z + fz);
    dummy.updateMatrix();
    vendFaceInst.setMatrixAt(i, dummy.matrix);
  });
  vendInst.instanceMatrix.needsUpdate = true;
  vendFaceInst.instanceMatrix.needsUpdate = true;
  root.add(vendInst, vendFaceInst);

  // 7. Tokyo Skyline Landmarks (Tokyo Tower, Skytree Spire & Odaiba Neon Ferris Wheel)
  const tokyoTowerGroup = new THREE.Group();
  const ttOrangeMat = new THREE.MeshBasicMaterial({ color: '#fb7185' });
  const ttWhiteMat = new THREE.MeshBasicMaterial({ color: '#f8fafc' });
  const ttBaseGeo = new THREE.CylinderGeometry(8, 22, 95, 4, 1, true);
  const ttMidGeo = new THREE.CylinderGeometry(4, 8, 75, 4, 1, true);
  const ttTopGeo = new THREE.CylinderGeometry(0.4, 3.5, 58, 4);
  const ttDeckGeo = new THREE.BoxGeometry(18, 5, 18);
  disposableMats.push(ttOrangeMat, ttWhiteMat);
  disposableGeos.push(ttBaseGeo, ttMidGeo, ttTopGeo, ttDeckGeo);

  const ttBase = new THREE.Mesh(ttBaseGeo, ttOrangeMat);
  ttBase.position.y = 47.5;
  const ttDeck1 = new THREE.Mesh(ttDeckGeo, ttWhiteMat);
  ttDeck1.position.y = 95;
  const ttMid = new THREE.Mesh(ttMidGeo, ttOrangeMat);
  ttMid.position.y = 132.5;
  const ttDeck2 = new THREE.Mesh(ttDeckGeo, ttWhiteMat);
  ttDeck2.scale.set(0.65, 0.8, 0.65);
  ttDeck2.position.y = 170;
  const ttTop = new THREE.Mesh(ttTopGeo, ttWhiteMat);
  ttTop.position.y = 199;
  tokyoTowerGroup.add(ttBase, ttDeck1, ttMid, ttDeck2, ttTop);
  tokyoTowerGroup.position.set(-345, 0, -345);
  root.add(tokyoTowerGroup);

  // Odaiba Giant Neon Ferris Wheel on skyline
  const wheelGroup = new THREE.Group();
  const fwRingGeo = new THREE.TorusGeometry(48, 1.4, 8, 36);
  const fwInnerGeo = new THREE.TorusGeometry(32, 0.8, 8, 28);
  const fwLegGeo = new THREE.BoxGeometry(3.2, 62, 3.2);
  const fwMatCyan = new THREE.MeshBasicMaterial({ color: '#22d3ee' });
  const fwMatPink = new THREE.MeshBasicMaterial({ color: '#ec4899' });
  disposableGeos.push(fwRingGeo, fwInnerGeo, fwLegGeo);
  disposableMats.push(fwMatCyan, fwMatPink);

  const fwRim = new THREE.Mesh(fwRingGeo, fwMatPink);
  const fwInner = new THREE.Mesh(fwInnerGeo, fwMatCyan);
  const fwSpin = new THREE.Group();
  fwSpin.position.y = 58;
  fwSpin.add(fwRim, fwInner);
  const fwLegL = new THREE.Mesh(fwLegGeo, viaductMat);
  fwLegL.position.set(-16, 30, 0);
  fwLegL.rotation.z = -0.26;
  const fwLegR = new THREE.Mesh(fwLegGeo, viaductMat);
  fwLegR.position.set(16, 30, 0);
  fwLegR.rotation.z = 0.26;
  wheelGroup.add(fwSpin, fwLegL, fwLegR);
  wheelGroup.position.set(345, 0, -230);
  wheelGroup.rotation.y = -Math.PI / 4;
  root.add(wheelGroup);

  // 8. Outer City Perimeter Guardrails around +/- 290.7m
  const perimeterRailGeoNS = new THREE.BoxGeometry(0.55, 1.0, 582.0);
  const perimeterRailGeoEW = new THREE.BoxGeometry(582.0, 1.0, 0.55);
  const railMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.4, metalness: 0.7 });
  disposableGeos.push(perimeterRailGeoNS, perimeterRailGeoEW);
  disposableMats.push(railMat);
  const railW = new THREE.Mesh(perimeterRailGeoNS, railMat);
  railW.position.set(-290.7, 0.5, 0);
  const railE = new THREE.Mesh(perimeterRailGeoNS, railMat);
  railE.position.set(290.7, 0.5, 0);
  const railN = new THREE.Mesh(perimeterRailGeoEW, railMat);
  railN.position.set(0, 0.5, -290.7);
  const railS = new THREE.Mesh(perimeterRailGeoEW, railMat);
  railS.position.set(0, 0.5, 290.7);
  root.add(railW, railE, railN, railS);

  // 9. Holographic 7-Lane City Drift Checkpoint Gate & Beacon
  const checkpointGroup = new THREE.Group();
  const cpPillarGeo = new THREE.BoxGeometry(0.46, 6.4, 0.46);
  const cpTopGeo = new THREE.BoxGeometry(27.6, 0.7, 0.58);
  const cpRingGeo = new THREE.TorusGeometry(2.5, 0.16, 10, 28);
  const cpMatCyan = new THREE.MeshBasicMaterial({ color: '#22d3ee' });
  const cpMatMagenta = new THREE.MeshBasicMaterial({ color: '#ec4899' });
  disposableGeos.push(cpPillarGeo, cpTopGeo, cpRingGeo);
  disposableMats.push(cpMatCyan, cpMatMagenta);

  const cpPostL = new THREE.Mesh(cpPillarGeo, cpMatCyan);
  cpPostL.position.set(-13.6, 3.2, 0);
  const cpPostR = new THREE.Mesh(cpPillarGeo, cpMatCyan);
  cpPostR.position.set(13.6, 3.2, 0);
  const cpTop = new THREE.Mesh(cpTopGeo, cpMatMagenta);
  cpTop.position.set(0, 6.4, 0);
  const cpBeacon = new THREE.Mesh(cpRingGeo, cpMatCyan);
  cpBeacon.position.set(0, 9.0, 0);
  checkpointGroup.add(cpPostL, cpPostR, cpTop, cpBeacon);
  root.add(checkpointGroup);

  const checkpointPos = new THREE.Vector3(55, 0, -55);
  let checkpointAxis: 'ns' | 'ew' = 'ns';

  function pickCheckpointSpot(px: number, pz: number) {
    for (let attempt = 0; attempt < 24; attempt++) {
      const axis: 'ns' | 'ew' = Math.random() < 0.5 ? 'ns' : 'ew';
      const street = CITY_STREET_CENTERS[Math.floor(Math.random() * CITY_STREET_CENTERS.length)];
      const block = CITY_BLOCK_CENTERS[Math.floor(Math.random() * CITY_BLOCK_CENTERS.length)];
      const cx = axis === 'ns' ? street : block;
      const cz = axis === 'ns' ? block : street;
      const dist = Math.hypot(cx - px, cz - pz);
      if (dist > 140 && dist < 420) {
        checkpointAxis = axis;
        checkpointPos.set(cx, 0, cz);
        checkpointGroup.position.copy(checkpointPos);
        checkpointGroup.rotation.y = axis === 'ns' ? 0 : Math.PI / 2;
        return;
      }
    }
    checkpointAxis = 'ns';
    checkpointPos.set(55, 0, -110);
    checkpointGroup.position.copy(checkpointPos);
    checkpointGroup.rotation.y = 0;
  }

  pickCheckpointSpot(55, 165);

  return {
    root,
    checkpointPos,
    get checkpointAxis() {
      return checkpointAxis;
    },
    setVisible(visible: boolean) {
      root.visible = visible;
    },
    setWeather(weather: WeatherPreset) {
      if (weather === 'dawn_horizon') {
        groundMat.uniforms.uFogColor.value.set('#1e1433');
      } else if (weather === 'clear_neon') {
        groundMat.uniforms.uFogColor.value.set('#070b18');
      } else {
        groundMat.uniforms.uFogColor.value.set('#090e1d');
      }
    },
    isOnSidewalk(x: number, z: number): boolean {
      const bx = THREE.MathUtils.clamp(Math.round(x / CITY_PITCH) * CITY_PITCH, -220, 220);
      const bz = THREE.MathUtils.clamp(Math.round(z / CITY_PITCH) * CITY_PITCH, -220, 220);
      const core = CITY_BLOCK_HALF - CITY_CORNER_RADIUS;
      const dx = Math.max(0, Math.abs(x - bx) - core);
      const dz = Math.max(0, Math.abs(z - bz) - core);
      return Math.hypot(dx, dz) < CITY_CORNER_RADIUS;
    },
    resolvePointSafe(x: number, z: number, radius = 0.5): { x: number; z: number } {
      let sx = x;
      let sz = z;
      const limit = CITY_OUTER_BOUND - radius;
      sx = THREE.MathUtils.clamp(sx, -limit, limit);
      sz = THREE.MathUtils.clamp(sz, -limit, limit);

      const bx = THREE.MathUtils.clamp(Math.round(sx / CITY_PITCH) * CITY_PITCH, -220, 220);
      const bz = THREE.MathUtils.clamp(Math.round(sz / CITY_PITCH) * CITY_PITCH, -220, 220);
      const core = CITY_BUILDING_HALF - CITY_BUILDING_CORNER;
      const dx = sx - bx;
      const dz = sz - bz;
      const qx = THREE.MathUtils.clamp(dx, -core, core);
      const qz = THREE.MathUtils.clamp(dz, -core, core);
      const vx = dx - qx;
      const vz = dz - qz;
      const d = Math.hypot(vx, vz);
      const minD = CITY_BUILDING_CORNER + radius;

      if (d > 1e-4 && d < minD) {
        const inv = (minD - d) / d;
        sx += vx * inv;
        sz += vz * inv;
      } else if (d <= 1e-4) {
        const px = core - Math.abs(dx);
        const pz = core - Math.abs(dz);
        if (px < pz) sx = bx + (dx >= 0 ? 1 : -1) * (core + minD);
        else sz = bz + (dz >= 0 ? 1 : -1) * (core + minD);
      }
      return { x: sx, z: sz };
    },
    resolveCarCollision(x: number, z: number, bodyYaw: number): CityCollisionResult {
      let cx = x;
      let cz = z;
      let hit = false;
      let normalX = 0;
      let normalZ = 0;
      let maxPen = 0;
      let leverTorque = 0;

      const fx = -Math.sin(bodyYaw);
      const fz = -Math.cos(bodyYaw);
      const halfBase = 1.24;
      const radius = 1.0;
      const limit = CITY_OUTER_BOUND - radius;
      const core = CITY_BUILDING_HALF - CITY_BUILDING_CORNER;
      const minD = CITY_BUILDING_CORNER + radius;

      // Test front (+1), center (0), and rear (-1) hull spheres against outer rails & rounded building podiums
      const offsets = [1, 0, -1];
      for (let pass = 0; pass < 2; pass++) {
        for (let k = 0; k < offsets.length; k++) {
          const sign = offsets[k];
          const rx = fx * halfBase * sign;
          const rz = fz * halfBase * sign;
          const sx = cx + rx;
          const sz = cz + rz;

          let pushX = 0;
          let pushZ = 0;
          let nX = 0;
          let nZ = 0;
          let pen = 0;

          if (sx < -limit) {
            pushX = -limit - sx;
            nX = 1;
            pen = pushX;
          } else if (sx > limit) {
            pushX = limit - sx;
            nX = -1;
            pen = -pushX;
          }

          if (sz < -limit) {
            const p = -limit - sz;
            pushZ = p;
            if (p > pen) {
              nX = 0;
              nZ = 1;
              pen = p;
            }
          } else if (sz > limit) {
            const p = sz - limit;
            pushZ = -p;
            if (p > pen) {
              nX = 0;
              nZ = -1;
              pen = p;
            }
          }

          const nxCheck = sx + pushX;
          const nzCheck = sz + pushZ;
          const bx = THREE.MathUtils.clamp(Math.round(nxCheck / CITY_PITCH) * CITY_PITCH, -220, 220);
          const bz = THREE.MathUtils.clamp(Math.round(nzCheck / CITY_PITCH) * CITY_PITCH, -220, 220);
          const dx = nxCheck - bx;
          const dz = nzCheck - bz;
          const qx = THREE.MathUtils.clamp(dx, -core, core);
          const qz = THREE.MathUtils.clamp(dz, -core, core);
          const vx = dx - qx;
          const vz = dz - qz;
          const d = Math.hypot(vx, vz);

          if (d > 1e-4 && d < minD) {
            const p = minD - d;
            const bnx = vx / d;
            const bnz = vz / d;
            pushX += bnx * p;
            pushZ += bnz * p;
            if (p > pen) {
              nX = bnx;
              nZ = bnz;
              pen = p;
            }
          } else if (d <= 1e-4) {
            const px = core - Math.abs(dx);
            const pz = core - Math.abs(dz);
            if (px < pz) {
              const sgn = dx >= 0 ? 1 : -1;
              const p = px + minD;
              pushX += sgn * p;
              nX = sgn;
              nZ = 0;
              pen = p;
            } else {
              const sgn = dz >= 0 ? 1 : -1;
              const p = pz + minD;
              pushZ += sgn * p;
              nX = 0;
              nZ = sgn;
              pen = p;
            }
          }

          if (pen > 0.0005) {
            cx += pushX;
            cz += pushZ;
            hit = true;
            if (pen > maxPen) {
              maxPen = pen;
              normalX = nX;
              normalZ = nZ;
            }
            if (pass === 0 && sign !== 0) {
              leverTorque += -(rx * nZ - rz * nX);
            }
          }
        }
      }

      return { x: cx, z: cz, hit, normalX, normalZ, penetration: maxPen, leverTorque };
    },
    advanceCheckpoint(playerX: number, playerZ: number) {
      pickCheckpointSpot(playerX, playerZ);
    },
    update(playerWorldPos: THREE.Vector3, playerYaw: number, time: number, isBraking: boolean) {
      groundMat.uniforms.uPlayerPos.value.copy(playerWorldPos);
      groundMat.uniforms.uPlayerYaw.value = playerYaw;
      groundMat.uniforms.uBrake.value = isBraking ? 1.0 : 0.0;

      cpBeacon.rotation.y = time * 2.4;
      cpBeacon.position.y = 9.0 + Math.sin(time * 3.5) * 0.35;
      fwSpin.rotation.z = time * 0.14;
    },
    dispose() {
      disposableGeos.forEach((g) => g.dispose());
      disposableMats.forEach((m) => m.dispose());
      disposableTexs.forEach((t) => t.dispose());
      instancedMeshes.forEach((m) => m.dispose());
      scene.remove(root);
    },
  };
}
