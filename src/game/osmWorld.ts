import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CityCollisionResult } from './cityWorld';
import {
  createAnimeBuildingMaterial,
  createAsphaltTexture,
  createBuildingFacadeTexture,
  createInkEdgeLineMaterial,
} from './materials';
import { createOsmLabelSystem } from './osmLabels';
import { OsmBuildingPoly, ParsedOsmMap } from './osmParser';
import { WeatherPreset } from './types';

export interface OsmRoadSeg {
  name: string;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  dx: number;
  dz: number;
  len: number;
  yaw: number;
  halfWidth: number;
}

export interface OsmWorld {
  root: THREE.Group;
  parsed: ParsedOsmMap;
  checkpointPos: THREE.Vector3;
  checkpointYaw: number;
  roadSegments: OsmRoadSeg[];
  setVisible: (visible: boolean) => void;
  setWeather: (weather: WeatherPreset) => void;
  isOnSidewalk: (x: number, z: number) => boolean;
  getStreetNameAt: (x: number, z: number) => string | null;
  getClosestRoadPoint: (x: number, z: number) => { x: number; z: number; halfWidth: number } | null;
  resolveCarCollision: (x: number, z: number, bodyYaw: number) => CityCollisionResult;
  resolvePointSafe: (x: number, z: number, radius?: number) => { x: number; z: number };
  advanceCheckpoint: (playerX: number, playerZ: number) => void;
  update: (
    playerWorldPos: THREE.Vector3,
    playerYaw: number,
    time: number,
    isBraking: boolean
  ) => void;
  updateLabels: (camera: THREE.Camera, playerPos: THREE.Vector3) => void;
  dispose: () => void;
}

const CELL_SIZE = 24;

function cellKey(gx: number, gz: number): string {
  return `${gx},${gz}`;
}

function pointInPolygonXZ(x: number, z: number, poly: Array<{ x: number; z: number }>): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const zi = poly[i].z;
    const xj = poly[j].x;
    const zj = poly[j].z;
    const intersect =
      zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function buildRoadNetworkGeometry(roads: ParsedOsmMap['roads']): {
  geo: THREE.BufferGeometry;
  segments: OsmRoadSeg[];
} {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const segments: OsmRoadSeg[] = [];
  let vOffset = 0;

  for (let rIdx = 0; rIdx < roads.length; rIdx++) {
    const road = roads[rIdx];
    const hw = road.halfWidth;
    let distAccum = 0;

    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 0.2) continue;

      const yaw = Math.atan2(-dx, -dz);
      segments.push({
        name: road.name,
        ax: a.x,
        az: a.z,
        bx: b.x,
        bz: b.z,
        dx,
        dz,
        len,
        yaw,
        halfWidth: hw,
      });

      const nx = -dz / len;
      const nz = dx / len;
      const y = 0.03;

      const axL = a.x - nx * hw;
      const azL = a.z - nz * hw;
      const axR = a.x + nx * hw;
      const azR = a.z + nz * hw;
      const bxL = b.x - nx * hw;
      const bzL = b.z - nz * hw;
      const bxR = b.x + nx * hw;
      const bzR = b.z + nz * hw;

      const v0 = distAccum;
      const v1 = distAccum + len;
      distAccum = v1;

      positions.push(axL, y, azL, axR, y, azR, bxR, y, bzR, bxL, y, bzL);
      normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
      // Encode wide expressway in uv.x >= 2.0 so shader draws extra lane dividers
      const centerTag = hw >= 9.5 ? 2.0 : 0.0;
      uvs.push(centerTag + 0, v0, centerTag + 1, v0, centerTag + 1, v1, centerTag + 0, v1);
      indices.push(vOffset, vOffset + 1, vOffset + 2, vOffset, vOffset + 2, vOffset + 3);
      vOffset += 4;
    }

    // Add rounded vertex caps at every polyline node so angled street corners join seamlessly
    const capSegs = 8;
    for (let i = 0; i < road.points.length; i++) {
      const p = road.points[i];
      const centerIdx = vOffset;
      positions.push(p.x, 0.029, p.z);
      normals.push(0, 1, 0);
      uvs.push(-1.0, 0);
      vOffset++;

      for (let s = 0; s <= capSegs; s++) {
        const ang = (s / capSegs) * Math.PI * 2;
        positions.push(p.x + Math.cos(ang) * hw, 0.029, p.z + Math.sin(ang) * hw);
        normals.push(0, 1, 0);
        uvs.push(-1.0, 0);
        vOffset++;
      }
      for (let s = 0; s < capSegs; s++) {
        indices.push(centerIdx, centerIdx + 1 + s, centerIdx + 2 + s);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return { geo, segments };
}

export function createOsmWorld(
  scene: THREE.Scene,
  parsed: ParsedOsmMap,
  maxAniso: number
): OsmWorld {
  const root = new THREE.Group();
  root.visible = false;
  scene.add(root);

  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];
  const disposableTexs: THREE.Texture[] = [];

  const asphaltTex = createAsphaltTexture(maxAniso);
  disposableTexs.push(asphaltTex);

  const span = Math.max(parsed.maxX - parsed.minX, parsed.maxZ - parsed.minZ, 400);
  const centerMapX = (parsed.minX + parsed.maxX) * 0.5;
  const centerMapZ = (parsed.minZ + parsed.maxZ) * 0.5;

  // 1. Matte Ground Plane beneath the OSM district
  const groundGeo = new THREE.PlaneGeometry(span + 500, span + 500, 1, 1);
  groundGeo.rotateX(-Math.PI / 2);
  disposableGeos.push(groundGeo);

  const groundMat = new THREE.ShaderMaterial({
    uniforms: {
      uPlayerPos: { value: new THREE.Vector3(0, 0, 0) },
      uPlayerYaw: { value: 0 },
      uBrake: { value: 0 },
      uFogColor: { value: new THREE.Color('#090e1d') },
      uFogDensity: { value: 0.0026 },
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
        float grid = noise(p * 0.14);
        float grain = noise(p * 1.6);
        vec3 baseCol = mix(vec3(0.032, 0.042, 0.072), vec3(0.048, 0.058, 0.095), grid) + grain * 0.012;

        vec2 deltaXZ = vWorldPos.xz - uPlayerPos.xz;
        float cy = cos(uPlayerYaw);
        float sy = sin(uPlayerYaw);
        float carLocalX = deltaXZ.x * cy - deltaXZ.y * sy;
        float carLocalBack = deltaXZ.x * sy + deltaXZ.y * cy;
        float behindCar = smoothstep(-0.5, 2.2, carLocalBack) * exp(-max(0.0, carLocalBack) * 0.14);
        float tailSpread = exp(-abs(carLocalX) * 1.2);
        baseCol += vec3(0.95, 0.14, 0.25) * (0.35 + 0.4 * uBrake) * behindCar * tailSpread;

        float dist = length(cameraPosition - vWorldPos);
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
        vec3 col = mix(baseCol, uFogColor, clamp(fogFactor, 0.0, 1.0));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  disposableMats.push(groundMat);

  const groundMesh = new THREE.Mesh(groundGeo, groundMat);
  groundMesh.position.set(centerMapX, 0, centerMapZ);
  groundMesh.receiveShadow = true;
  root.add(groundMesh);

  // 2. Merged OSM Road Ribbons (matte midnight asphalt + center lane lines + curb borders)
  const { geo: roadGeo, segments: roadSegments } = buildRoadNetworkGeometry(parsed.roads);
  disposableGeos.push(roadGeo);

  const roadMat = new THREE.ShaderMaterial({
    uniforms: {
      uAsphaltMap: { value: asphaltTex },
      uPlayerPos: { value: new THREE.Vector3(0, 0, 0) },
      uPlayerYaw: { value: 0 },
      uBrake: { value: 0 },
      uFogColor: { value: new THREE.Color('#090e1d') },
      uFogDensity: { value: 0.0026 },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      varying vec2 vRoadUv;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vRoadUv = uv;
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
      varying vec3 vWorldPos;
      varying vec2 vRoadUv;

      void main() {
        float isWide = step(1.5, vRoadUv.x);
        float u = mod(vRoadUv.x, 2.0);
        float v = vRoadUv.y;

        // Clean matte asphalt surface (no reflections)
        vec4 texCol = texture2D(uAsphaltMap, vWorldPos.xz * 0.035);
        vec3 col = texCol.rgb * 0.85;

        // Draw dashed multi-lane dividers & curbs only along road segments (skip intersection caps tagged u < 0)
        if (vRoadUv.x >= -0.1) {
          float dash = step(0.45, fract(v * 0.075));
          float centerDist = abs(u - 0.5);
          float centerLine = smoothstep(0.020, 0.006, centerDist) * dash;
          vec3 centerCol = mix(vec3(0.92, 0.72, 0.25), vec3(0.22, 0.85, 0.98), isWide);
          col = mix(col, centerCol, centerLine * 0.82);

          // Additional lane dividers for the widened streets
          float sub1 = smoothstep(0.014, 0.004, abs(u - 0.25)) * dash;
          float sub2 = smoothstep(0.014, 0.004, abs(u - 0.75)) * dash;
          float wide1 = smoothstep(0.012, 0.004, abs(u - 0.17)) * dash * isWide;
          float wide2 = smoothstep(0.012, 0.004, abs(u - 0.34)) * dash * isWide;
          float wide3 = smoothstep(0.012, 0.004, abs(u - 0.66)) * dash * isWide;
          float wide4 = smoothstep(0.012, 0.004, abs(u - 0.83)) * dash * isWide;
          float extraLanes = clamp(mix(sub1 + sub2, wide1 + wide2 + wide3 + wide4, isWide), 0.0, 1.0);
          col = mix(col, vec3(0.86, 0.92, 1.0), extraLanes * 0.75);

          float edgeMask = smoothstep(0.045, 0.010, min(u, 1.0 - u));
          vec3 curbCol = vec3(0.32, 0.36, 0.45);
          col = mix(col, curbCol, edgeMask * 0.75);
        }

        // Direct car headlights & taillights illumination pool on matte asphalt
        vec2 deltaXZ = vWorldPos.xz - uPlayerPos.xz;
        float cy = cos(uPlayerYaw);
        float sy = sin(uPlayerYaw);
        float carLocalX = deltaXZ.x * cy - deltaXZ.y * sy;
        float carLocalBack = deltaXZ.x * sy + deltaXZ.y * cy;
        float behindCar = smoothstep(-0.5, 2.2, carLocalBack) * exp(-max(0.0, carLocalBack) * 0.14);
        float tailSpread = exp(-abs(carLocalX) * 1.2);
        col += vec3(1.0, 0.12, 0.22) * (0.45 + 0.55 * uBrake) * behindCar * tailSpread * 0.42;
        float aheadCar = smoothstep(0.5, -3.0, carLocalBack) * exp(-max(0.0, -carLocalBack) * 0.055);
        float headSpread = exp(-abs(carLocalX) * 0.42);
        col += vec3(0.55, 0.84, 1.0) * aheadCar * headSpread * 0.28;

        float dist = length(cameraPosition - vWorldPos);
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  disposableMats.push(roadMat);
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  root.add(roadMesh);

  // 3. Water & Park Features from OSM
  const waterGeos: THREE.BufferGeometry[] = [];
  const parkGeos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < parsed.areas.length; i++) {
    const area = parsed.areas[i];
    try {
      const shape = new THREE.Shape();
      area.points.forEach((p, idx) => {
        if (idx === 0) shape.moveTo(p.x, -p.z);
        else shape.lineTo(p.x, -p.z);
      });
      shape.closePath();
      const g = new THREE.ShapeGeometry(shape);
      g.rotateX(-Math.PI / 2);
      g.translate(0, area.kind === 'water' ? 0.012 : 0.015, 0);
      if (area.kind === 'water') waterGeos.push(g);
      else parkGeos.push(g);
    } catch {
      // Skip degenerate polygon
    }
  }
  if (waterGeos.length > 0) {
    const mergedWater = mergeGeometries(waterGeos, false);
    waterGeos.forEach((g) => g.dispose());
    if (mergedWater) {
      const waterMat = new THREE.MeshStandardMaterial({
        color: '#071d36',
        roughness: 0.12,
        metalness: 0.65,
      });
      disposableGeos.push(mergedWater);
      disposableMats.push(waterMat);
      root.add(new THREE.Mesh(mergedWater, waterMat));
    }
  }
  if (parkGeos.length > 0) {
    const mergedParks = mergeGeometries(parkGeos, false);
    parkGeos.forEach((g) => g.dispose());
    if (mergedParks) {
      const parkMat = new THREE.MeshStandardMaterial({
        color: '#09211d',
        roughness: 0.9,
        metalness: 0.05,
      });
      disposableGeos.push(mergedParks);
      disposableMats.push(parkMat);
      root.add(new THREE.Mesh(mergedParks, parkMat));
    }
  }

  // 4. Merged OSM Buildings (4 cel-shaded anime facade materials + architectural ink edges)
  const buildingAccents = ['#f472b6', '#22d3ee', '#c084fc', '#fb7185'];
  const edgeLineMat = createInkEdgeLineMaterial('#03050d', 0.68);
  disposableMats.push(edgeLineMat);
  const buildingMats = buildingAccents.map((hex, idx) => {
    const tex = createBuildingFacadeTexture(hex, idx + 71, maxAniso);
    disposableTexs.push(tex);
    const m = createAnimeBuildingMaterial(tex, hex);
    disposableMats.push(m);
    return m;
  });

  const bucketGeos: THREE.BufferGeometry[][] = [[], [], [], []];
  const crownGeosCyan: THREE.BufferGeometry[] = [];
  const crownGeosMagenta: THREE.BufferGeometry[] = [];

  const safeMerge = (list: THREE.BufferGeometry[]): THREE.BufferGeometry | null => {
    const valid = list.filter((g) => {
      const pos = g.getAttribute('position');
      return pos && pos.count >= 3 && g.getAttribute('normal') && g.getAttribute('uv');
    });
    if (valid.length === 0) return null;
    // Normalize all to non-indexed so indexed/non-indexed differences can never break mergeGeometries
    const normalized = valid.map((g) => {
      const nonIdx = g.index ? g.toNonIndexed() : g;
      if (nonIdx !== g) g.dispose();
      return nonIdx;
    });
    const merged = mergeGeometries(normalized, false);
    normalized.forEach((g) => g.dispose());
    return merged;
  };

  for (let i = 0; i < parsed.buildings.length; i++) {
    const b = parsed.buildings[i];
    if (b.points.length < 3) continue;
    try {
      const shape = new THREE.Shape();
      for (let p = 0; p < b.points.length; p++) {
        const pt = b.points[p];
        if (p === 0) shape.moveTo(pt.x, -pt.z);
        else shape.lineTo(pt.x, -pt.z);
      }
      shape.closePath();

      const extrudeGeo = new THREE.ExtrudeGeometry(shape, {
        depth: b.height,
        bevelEnabled: false,
        steps: 1,
      });
      const posAttr = extrudeGeo.getAttribute('position');
      if (!posAttr || posAttr.count < 3) {
        extrudeGeo.dispose();
        continue;
      }
      extrudeGeo.rotateX(-Math.PI / 2);
      const uvAttr = extrudeGeo.getAttribute('uv');
      if (uvAttr) {
        for (let k = 0; k < uvAttr.count; k++) {
          uvAttr.setXY(k, uvAttr.getX(k) * 0.06, uvAttr.getY(k) * 0.05);
        }
      }
      bucketGeos[b.matIdx].push(extrudeGeo);

      const capGeo = new THREE.ShapeGeometry(shape);
      const capPos = capGeo.getAttribute('position');
      if (!capPos || capPos.count < 3 || (capGeo.index && capGeo.index.count < 3)) {
        capGeo.dispose();
        continue;
      }
      capGeo.rotateX(-Math.PI / 2);
      capGeo.translate(0, b.height + 0.05, 0);
      if (i % 2 === 0) crownGeosCyan.push(capGeo);
      else crownGeosMagenta.push(capGeo);
    } catch {
      // Skip invalid polygon triangulation
    }
  }

  bucketGeos.forEach((list, idx) => {
    if (list.length === 0) return;
    const merged = safeMerge(list);
    if (merged) {
      disposableGeos.push(merged);
      root.add(new THREE.Mesh(merged, buildingMats[idx]));
      const edges = new THREE.EdgesGeometry(merged, 32);
      disposableGeos.push(edges);
      root.add(new THREE.LineSegments(edges, edgeLineMat));
    }
  });

  const roofMat1 = new THREE.MeshStandardMaterial({ color: '#1b2236', roughness: 0.78, metalness: 0.2 });
  const roofMat2 = new THREE.MeshStandardMaterial({ color: '#151b2c', roughness: 0.78, metalness: 0.2 });
  disposableMats.push(roofMat1, roofMat2);

  if (crownGeosCyan.length > 0) {
    const merged = safeMerge(crownGeosCyan);
    if (merged) {
      disposableGeos.push(merged);
      root.add(new THREE.Mesh(merged, roofMat1));
    }
  }
  if (crownGeosMagenta.length > 0) {
    const merged = safeMerge(crownGeosMagenta);
    if (merged) {
      disposableGeos.push(merged);
      root.add(new THREE.Mesh(merged, roofMat2));
    }
  }

  // 5. Map Perimeter Guardrails
  const mapW = parsed.maxX - parsed.minX;
  const mapD = parsed.maxZ - parsed.minZ;
  const railMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.4, metalness: 0.7 });
  const railGeoNS = new THREE.BoxGeometry(0.6, 1.1, mapD + 2);
  const railGeoEW = new THREE.BoxGeometry(mapW + 2, 1.1, 0.6);
  disposableGeos.push(railGeoNS, railGeoEW);
  disposableMats.push(railMat);

  const railW = new THREE.Mesh(railGeoNS, railMat);
  railW.position.set(parsed.minX - 0.3, 0.55, centerMapZ);
  const railE = new THREE.Mesh(railGeoNS, railMat);
  railE.position.set(parsed.maxX + 0.3, 0.55, centerMapZ);
  const railN = new THREE.Mesh(railGeoEW, railMat);
  railN.position.set(centerMapX, 0.55, parsed.minZ - 0.3);
  const railS = new THREE.Mesh(railGeoEW, railMat);
  railS.position.set(centerMapX, 0.55, parsed.maxZ + 0.3);
  root.add(railW, railE, railN, railS);

  // 6. Holographic Drift Checkpoint Gate placed along parsed OSM streets
  const checkpointGroup = new THREE.Group();
  const cpPillarGeo = new THREE.BoxGeometry(0.42, 6.2, 0.42);
  const cpTopGeo = new THREE.BoxGeometry(13.0, 0.65, 0.55);
  const cpRingGeo = new THREE.TorusGeometry(2.1, 0.14, 10, 28);
  const cpMatCyan = new THREE.MeshBasicMaterial({ color: '#22d3ee' });
  const cpMatMagenta = new THREE.MeshBasicMaterial({ color: '#ec4899' });
  disposableGeos.push(cpPillarGeo, cpTopGeo, cpRingGeo);
  disposableMats.push(cpMatCyan, cpMatMagenta);

  const cpPostL = new THREE.Mesh(cpPillarGeo, cpMatCyan);
  cpPostL.position.set(-6.3, 3.1, 0);
  const cpPostR = new THREE.Mesh(cpPillarGeo, cpMatCyan);
  cpPostR.position.set(6.3, 3.1, 0);
  const cpTop = new THREE.Mesh(cpTopGeo, cpMatMagenta);
  cpTop.position.set(0, 6.2, 0);
  const cpBeacon = new THREE.Mesh(cpRingGeo, cpMatCyan);
  cpBeacon.position.set(0, 8.6, 0);
  checkpointGroup.add(cpPostL, cpPostR, cpTop, cpBeacon);
  root.add(checkpointGroup);

  const checkpointPos = new THREE.Vector3(parsed.spawn.x, 0, parsed.spawn.z);
  let checkpointYaw = parsed.spawn.yaw;

  // 7. Build Spatial Hash Grid for Building Polygons & Road Segments (O(1) collision & road checks)
  const buildingGrid = new Map<string, OsmBuildingPoly[]>();
  for (let i = 0; i < parsed.buildings.length; i++) {
    const b = parsed.buildings[i];
    const gx0 = Math.floor((b.minX - 2) / CELL_SIZE);
    const gx1 = Math.floor((b.maxX + 2) / CELL_SIZE);
    const gz0 = Math.floor((b.minZ - 2) / CELL_SIZE);
    const gz1 = Math.floor((b.maxZ + 2) / CELL_SIZE);
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const key = cellKey(gx, gz);
        let arr = buildingGrid.get(key);
        if (!arr) {
          arr = [];
          buildingGrid.set(key, arr);
        }
        arr.push(b);
      }
    }
  }

  const roadGrid = new Map<string, OsmRoadSeg[]>();
  for (let i = 0; i < roadSegments.length; i++) {
    const s = roadSegments[i];
    const minX = Math.min(s.ax, s.bx) - s.halfWidth - 2;
    const maxX = Math.max(s.ax, s.bx) + s.halfWidth + 2;
    const minZ = Math.min(s.az, s.bz) - s.halfWidth - 2;
    const maxZ = Math.max(s.az, s.bz) + s.halfWidth + 2;
    const gx0 = Math.floor(minX / CELL_SIZE);
    const gx1 = Math.floor(maxX / CELL_SIZE);
    const gz0 = Math.floor(minZ / CELL_SIZE);
    const gz1 = Math.floor(maxZ / CELL_SIZE);
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const key = cellKey(gx, gz);
        let arr = roadGrid.get(key);
        if (!arr) {
          arr = [];
          roadGrid.set(key, arr);
        }
        arr.push(s);
      }
    }
  }

  function pickCheckpointSpot(px: number, pz: number) {
    if (roadSegments.length === 0) return;
    let bestSeg = roadSegments[0];
    for (let attempt = 0; attempt < 28; attempt++) {
      const seg = roadSegments[Math.floor(Math.random() * roadSegments.length)];
      if (seg.len < 6) continue;
      const mx = (seg.ax + seg.bx) * 0.5;
      const mz = (seg.az + seg.bz) * 0.5;
      const d = Math.hypot(mx - px, mz - pz);
      if (d > 85 && d < 520) {
        bestSeg = seg;
        break;
      }
    }
    checkpointPos.set((bestSeg.ax + bestSeg.bx) * 0.5, 0, (bestSeg.az + bestSeg.bz) * 0.5);
    checkpointYaw = bestSeg.yaw;
    checkpointGroup.position.copy(checkpointPos);
    checkpointGroup.rotation.y = checkpointYaw;
  }

  pickCheckpointSpot(parsed.spawn.x, parsed.spawn.z);

  const testedSet = new Set<OsmBuildingPoly>();

  function resolveSphereAgainstWorld(
    sx: number,
    sz: number,
    radius: number
  ): { pushX: number; pushZ: number; nX: number; nZ: number; pen: number } {
    let pushX = 0;
    let pushZ = 0;
    let nX = 0;
    let nZ = 0;
    let pen = 0;

    const minBX = parsed.minX + radius;
    const maxBX = parsed.maxX - radius;
    const minBZ = parsed.minZ + radius;
    const maxBZ = parsed.maxZ - radius;

    if (sx < minBX) {
      pushX = minBX - sx;
      nX = 1;
      pen = pushX;
    } else if (sx > maxBX) {
      pushX = maxBX - sx;
      nX = -1;
      pen = -pushX;
    }

    if (sz < minBZ) {
      const p = minBZ - sz;
      pushZ = p;
      if (p > pen) {
        nX = 0;
        nZ = 1;
        pen = p;
      }
    } else if (sz > maxBZ) {
      const p = sz - maxBZ;
      pushZ = -p;
      if (p > pen) {
        nX = 0;
        nZ = -1;
        pen = p;
      }
    }

    const cxCheck = sx + pushX;
    const czCheck = sz + pushZ;
    const gx = Math.floor(cxCheck / CELL_SIZE);
    const gz = Math.floor(czCheck / CELL_SIZE);

    testedSet.clear();
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const list = buildingGrid.get(cellKey(gx + ox, gz + oz));
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const b = list[i];
          if (testedSet.has(b)) continue;
          testedSet.add(b);

          if (
            cxCheck + radius < b.minX ||
            cxCheck - radius > b.maxX ||
            czCheck + radius < b.minZ ||
            czCheck - radius > b.maxZ
          ) {
            continue;
          }

          const pts = b.points;
          let bestDistSq = Infinity;
          let closestX = cxCheck;
          let closestZ = czCheck;
          let edgeNx = 0;
          let edgeNz = 1;

          for (let e = 0; e < pts.length; e++) {
            const p0 = pts[e];
            const p1 = pts[(e + 1) % pts.length];
            const ex = p1.x - p0.x;
            const ez = p1.z - p0.z;
            const lenSq = ex * ex + ez * ez;
            if (lenSq < 1e-6) continue;
            const t = THREE.MathUtils.clamp(
              ((cxCheck - p0.x) * ex + (czCheck - p0.z) * ez) / lenSq,
              0,
              1
            );
            const qx = p0.x + t * ex;
            const qz = p0.z + t * ez;
            const dx = cxCheck - qx;
            const dz = czCheck - qz;
            const dSq = dx * dx + dz * dz;
            if (dSq < bestDistSq) {
              bestDistSq = dSq;
              closestX = qx;
              closestZ = qz;
              const eLen = Math.sqrt(lenSq);
              // Outward normal for CCW polygon in XZ (x right, z down): (ez, -ex) or (-ez, ex)
              // Verify outward direction with center or point test below
              edgeNx = ez / eLen;
              edgeNz = -ex / eLen;
            }
          }

          const inside = pointInPolygonXZ(cxCheck, czCheck, pts);
          const dist = Math.sqrt(bestDistSq);

          if (inside) {
            const p = radius + dist;
            let bnx = cxCheck - closestX;
            let bnz = czCheck - closestZ;
            const bl = Math.hypot(bnx, bnz);
            if (bl > 1e-4) {
              bnx = -bnx / bl;
              bnz = -bnz / bl;
            } else {
              bnx = edgeNx;
              bnz = edgeNz;
            }
            pushX += bnx * p;
            pushZ += bnz * p;
            if (p > pen) {
              nX = bnx;
              nZ = bnz;
              pen = p;
            }
          } else if (dist < radius) {
            const p = radius - dist;
            let bnx = cxCheck - closestX;
            let bnz = czCheck - closestZ;
            if (dist > 1e-4) {
              bnx /= dist;
              bnz /= dist;
            } else {
              bnx = edgeNx;
              bnz = edgeNz;
            }
            pushX += bnx * p;
            pushZ += bnz * p;
            if (p > pen) {
              nX = bnx;
              nZ = bnz;
              pen = p;
            }
          }
        }
      }
    }

    return { pushX, pushZ, nX, nZ, pen };
  }

  const labelSystem = createOsmLabelSystem(parsed, maxAniso);
  root.add(labelSystem.group);

  return {
    root,
    parsed,
    checkpointPos,
    get checkpointYaw() {
      return checkpointYaw;
    },
    roadSegments,
    setVisible(visible: boolean) {
      root.visible = visible;
    },
    setWeather(weather: WeatherPreset) {
      const fog = weather === 'dawn_horizon' ? '#1e1433' : weather === 'clear_neon' ? '#070b18' : '#090e1d';
      groundMat.uniforms.uFogColor.value.set(fog);
      roadMat.uniforms.uFogColor.value.set(fog);
    },
    isOnSidewalk(x: number, z: number): boolean {
      const gx = Math.floor(x / CELL_SIZE);
      const gz = Math.floor(z / CELL_SIZE);
      const list = roadGrid.get(cellKey(gx, gz));
      if (!list || list.length === 0) return true;
      for (let i = 0; i < list.length; i++) {
        const s = list[i];
        const lenSq = s.len * s.len;
        const t = THREE.MathUtils.clamp(((x - s.ax) * s.dx + (z - s.az) * s.dz) / lenSq, 0, 1);
        const qx = s.ax + t * s.dx;
        const qz = s.az + t * s.dz;
        if (Math.hypot(x - qx, z - qz) <= s.halfWidth + 0.35) {
          return false;
        }
      }
      return true;
    },
    getStreetNameAt(x: number, z: number): string | null {
      const gx = Math.floor(x / CELL_SIZE);
      const gz = Math.floor(z / CELL_SIZE);
      let bestName: string | null = null;
      let bestScore = Infinity;
      for (let ox = -1; ox <= 1; ox++) {
        for (let oz = -1; oz <= 1; oz++) {
          const list = roadGrid.get(cellKey(gx + ox, gz + oz));
          if (!list) continue;
          for (let i = 0; i < list.length; i++) {
            const s = list[i];
            if (!s.name) continue;
            const lenSq = s.len * s.len;
            const t = THREE.MathUtils.clamp(((x - s.ax) * s.dx + (z - s.az) * s.dz) / lenSq, 0, 1);
            const qx = s.ax + t * s.dx;
            const qz = s.az + t * s.dz;
            const d = Math.hypot(x - qx, z - qz);
            if (d <= s.halfWidth + 6.5 && d < bestScore) {
              bestScore = d;
              bestName = s.name;
            }
          }
        }
      }
      return bestName;
    },
    getClosestRoadPoint(x: number, z: number): { x: number; z: number; halfWidth: number } | null {
      const gx = Math.floor(x / CELL_SIZE);
      const gz = Math.floor(z / CELL_SIZE);
      let bestDistSq = Infinity;
      let bestX = x;
      let bestZ = z;
      let bestHw = 4.5;
      for (let ox = -1; ox <= 1; ox++) {
        for (let oz = -1; oz <= 1; oz++) {
          const list = roadGrid.get(cellKey(gx + ox, gz + oz));
          if (!list) continue;
          for (let i = 0; i < list.length; i++) {
            const s = list[i];
            const lenSq = s.len * s.len;
            const t = THREE.MathUtils.clamp(((x - s.ax) * s.dx + (z - s.az) * s.dz) / lenSq, 0, 1);
            const qx = s.ax + t * s.dx;
            const qz = s.az + t * s.dz;
            const dSq = (x - qx) * (x - qx) + (z - qz) * (z - qz);
            if (dSq < bestDistSq) {
              bestDistSq = dSq;
              bestX = qx;
              bestZ = qz;
              bestHw = s.halfWidth;
            }
          }
        }
      }
      if (!Number.isFinite(bestDistSq)) return null;
      return { x: bestX, z: bestZ, halfWidth: bestHw };
    },
    resolvePointSafe(x: number, z: number, radius = 0.55): { x: number; z: number } {
      const res = resolveSphereAgainstWorld(x, z, radius);
      return { x: x + res.pushX, z: z + res.pushZ };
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
      const offsets = [1, 0, -1];

      for (let pass = 0; pass < 2; pass++) {
        for (let k = 0; k < offsets.length; k++) {
          const sign = offsets[k];
          const rx = fx * halfBase * sign;
          const rz = fz * halfBase * sign;
          const res = resolveSphereAgainstWorld(cx + rx, cz + rz, radius);
          if (res.pen > 0.0005) {
            cx += res.pushX;
            cz += res.pushZ;
            hit = true;
            if (res.pen > maxPen) {
              maxPen = res.pen;
              normalX = res.nX;
              normalZ = res.nZ;
            }
            if (pass === 0 && sign !== 0) {
              leverTorque += -(rx * res.nZ - rz * res.nX);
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

      roadMat.uniforms.uPlayerPos.value.copy(playerWorldPos);
      roadMat.uniforms.uPlayerYaw.value = playerYaw;
      roadMat.uniforms.uBrake.value = isBraking ? 1.0 : 0.0;

      cpBeacon.rotation.y = time * 2.4;
      cpBeacon.position.y = 8.6 + Math.sin(time * 3.5) * 0.35;
    },
    updateLabels(camera: THREE.Camera, playerPos: THREE.Vector3) {
      if (root.visible) {
        labelSystem.update(camera, playerPos);
      }
    },
    dispose() {
      labelSystem.dispose();
      disposableGeos.forEach((g) => g.dispose());
      disposableMats.forEach((m) => m.dispose());
      disposableTexs.forEach((t) => t.dispose());
      scene.remove(root);
    },
  };
}
