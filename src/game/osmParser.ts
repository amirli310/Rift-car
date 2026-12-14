import { OsmMapSummary } from './types';

export interface OsmPoint {
  x: number;
  z: number;
}

export interface OsmRoadPolyline {
  id: string;
  name: string;
  isPersian: boolean;
  points: OsmPoint[];
  halfWidth: number;
  kind: 'express' | 'arterial' | 'street' | 'service';
}

export interface OsmBuildingPoly {
  id: string;
  points: OsmPoint[];
  height: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  matIdx: number;
}

export interface OsmAreaPoly {
  points: OsmPoint[];
  kind: 'water' | 'park';
}

export type OsmPoiCategory =
  | 'landmark'
  | 'hospital'
  | 'university'
  | 'square'
  | 'park'
  | 'mosque'
  | 'mall'
  | 'transit'
  | 'place'
  | 'building'
  | 'poi';

export interface OsmPoiLabel {
  id: string;
  text: string;
  isPersian: boolean;
  category: OsmPoiCategory;
  x: number;
  y: number;
  z: number;
  priority: number;
}

export interface OsmStreetLabelAnchor {
  id: string;
  text: string;
  isPersian: boolean;
  kind: OsmRoadPolyline['kind'];
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  halfWidth: number;
  maxLength: number;
  priority: number;
}

export interface ParsedOsmMap {
  name: string;
  roads: OsmRoadPolyline[];
  buildings: OsmBuildingPoly[];
  areas: OsmAreaPoly[];
  streetLabels: OsmStreetLabelAnchor[];
  poiLabels: OsmPoiLabel[];
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  spawn: { x: number; z: number; yaw: number };
  summary: OsmMapSummary;
}

const SKIP_HIGHWAY = new Set([
  'footway',
  'steps',
  'path',
  'cycleway',
  'pedestrian',
  'bridleway',
  'corridor',
  'proposed',
  'construction',
  'track',
  'elevator',
  'platform',
]);

const PERSIAN_ARABIC_RE = /[\u0600-\u06FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

export function isPersianText(text: string): boolean {
  return PERSIAN_ARABIC_RE.test(text);
}

function pickOsmLabel(tags: Record<string, string>): { text: string; isPersian: boolean } | null {
  const fa = tags['name:fa']?.trim();
  if (fa) {
    return { text: fa, isPersian: true };
  }
  const base = tags.name?.trim();
  if (base) {
    return { text: base, isPersian: isPersianText(base) };
  }
  return null;
}

function classifyOsmPoi(
  tags: Record<string, string>,
  hasBuildingTag: boolean
): { category: OsmPoiCategory; priority: number } | null {
  const amenity = tags.amenity || '';
  const tourism = tags.tourism || '';
  const historic = tags.historic || '';
  const leisure = tags.leisure || '';
  const place = tags.place || '';
  const shop = tags.shop || '';
  const landuse = tags.landuse || '';
  const railway = tags.railway || '';
  const building = tags.building || '';

  if (tags.junction === 'roundabout' || tags.highway === 'mini_roundabout' || place === 'square') {
    return { category: 'square', priority: 9 };
  }
  if (amenity === 'hospital' || amenity === 'clinic' || tags.healthcare === 'hospital') {
    return { category: 'hospital', priority: 9 };
  }
  if (amenity === 'university' || amenity === 'college') {
    return { category: 'university', priority: 9 };
  }
  if (
    amenity === 'place_of_worship' ||
    building === 'mosque' ||
    building === 'shrine' ||
    historic === 'shrine' ||
    landuse === 'religious'
  ) {
    return { category: 'mosque', priority: 9 };
  }
  if (
    tourism === 'attraction' ||
    tourism === 'museum' ||
    tourism === 'monument' ||
    tourism === 'viewpoint' ||
    tourism === 'artwork' ||
    historic !== ''
  ) {
    return { category: 'landmark', priority: 9 };
  }
  if (leisure === 'park' || leisure === 'garden' || leisure === 'stadium' || leisure === 'sports_centre') {
    return { category: 'park', priority: 8 };
  }
  if (place === 'city' || place === 'town' || place === 'suburb' || place === 'district') {
    return { category: 'place', priority: 8 };
  }
  if (place === 'quarter' || place === 'neighbourhood' || place === 'village' || place === 'locality') {
    return { category: 'place', priority: 7 };
  }
  if (shop === 'mall' || shop === 'department_store' || building === 'mall') {
    return { category: 'mall', priority: 7 };
  }
  if (
    railway === 'station' ||
    amenity === 'bus_station' ||
    tags.public_transport === 'station' ||
    tags.aeroway === 'terminal'
  ) {
    return { category: 'transit', priority: 7 };
  }
  if (amenity === 'school' || amenity === 'library' || amenity === 'townhall' || amenity === 'theatre' || amenity === 'cinema') {
    return { category: amenity === 'school' ? 'university' : 'landmark', priority: 6 };
  }
  if (tourism === 'hotel') {
    return { category: 'landmark', priority: 6 };
  }
  if (tags.natural === 'water' || tags.waterway === 'riverbank' || landuse === 'forest' || landuse === 'recreation_ground') {
    return { category: 'park', priority: 6 };
  }
  if (railway === 'subway_entrance' || railway === 'tram_stop' || tags.highway === 'bus_stop') {
    return { category: 'transit', priority: 4 };
  }
  if (hasBuildingTag) {
    return { category: 'building', priority: 5 };
  }
  if (amenity || shop || leisure || tourism || landuse || tags.natural) {
    return { category: 'poi', priority: 4 };
  }
  return null;
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function polygonSignedArea(pts: OsmPoint[]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area += a.x * b.z - b.x * a.z;
  }
  return area * 0.5;
}

function simplifyPolyline(pts: OsmPoint[], minStepSq = 0.64): OsmPoint[] {
  if (pts.length <= 2) return pts;
  const out: OsmPoint[] = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = out[out.length - 1];
    const dx = pts[i].x - prev.x;
    const dz = pts[i].z - prev.z;
    if (dx * dx + dz * dz >= minStepSq) {
      out.push(pts[i]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

function cleanClosedRing(pts: OsmPoint[]): OsmPoint[] | null {
  if (pts.length < 3) return null;
  const ring = pts.slice();
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (Math.hypot(first.x - last.x, first.z - last.z) < 0.25) {
    ring.pop();
  }
  const simplified = simplifyPolyline(ring, 0.25);
  while (simplified.length >= 3) {
    const a = simplified[0];
    const b = simplified[simplified.length - 1];
    if (Math.hypot(a.x - b.x, a.z - b.z) < 0.25) {
      simplified.pop();
    } else {
      break;
    }
  }
  if (simplified.length < 3) return null;
  const area = polygonSignedArea(simplified);
  if (Math.abs(area) < 2.0) return null;
  if (area < 0) simplified.reverse();
  return simplified;
}

function stitchWayRings(waySegments: OsmPoint[][]): OsmPoint[][] {
  const remaining = waySegments
    .filter((seg) => seg.length >= 2)
    .map((seg) => seg.slice());
  const rings: OsmPoint[][] = [];

  while (remaining.length > 0) {
    const current = remaining.shift()!;
    let closed = false;
    let progress = true;
    while (progress && !closed) {
      progress = false;
      const head = current[0];
      const tail = current[current.length - 1];
      if (current.length >= 4 && Math.hypot(head.x - tail.x, head.z - tail.z) < 0.6) {
        closed = true;
        break;
      }
      for (let i = 0; i < remaining.length; i++) {
        const cand = remaining[i];
        const cHead = cand[0];
        const cTail = cand[cand.length - 1];
        if (Math.hypot(tail.x - cHead.x, tail.z - cHead.z) < 0.8) {
          current.push(...cand.slice(1));
          remaining.splice(i, 1);
          progress = true;
          break;
        }
        if (Math.hypot(tail.x - cTail.x, tail.z - cTail.z) < 0.8) {
          const rev = cand.slice().reverse();
          current.push(...rev.slice(1));
          remaining.splice(i, 1);
          progress = true;
          break;
        }
        if (Math.hypot(head.x - cTail.x, head.z - cTail.z) < 0.8) {
          current.unshift(...cand.slice(0, cand.length - 1));
          remaining.splice(i, 1);
          progress = true;
          break;
        }
        if (Math.hypot(head.x - cHead.x, head.z - cHead.z) < 0.8) {
          const rev = cand.slice().reverse();
          current.unshift(...rev.slice(0, rev.length - 1));
          remaining.splice(i, 1);
          progress = true;
          break;
        }
      }
    }
    if (current.length >= 3) {
      rings.push(current);
    }
  }
  return rings;
}

function pointInPolygon(x: number, z: number, poly: OsmPoint[]): boolean {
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

function distToSegmentSq(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) {
    const ex = px - ax;
    const ez = pz - az;
    return ex * ex + ez * ez;
  }
  let t = ((px - ax) * dx + (pz - az) * dz) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const qx = ax + t * dx;
  const qz = az + t * dz;
  const rx = px - qx;
  const rz = pz - qz;
  return rx * rx + rz * rz;
}

function computePolygonCentroid(pts: OsmPoint[]): { x: number; z: number } {
  let sx = 0;
  let sz = 0;
  for (let i = 0; i < pts.length; i++) {
    sx += pts[i].x;
    sz += pts[i].z;
  }
  return { x: sx / pts.length, z: sz / pts.length };
}

function buildBuildingEntry(
  id: string,
  ring: OsmPoint[],
  tags: Record<string, string>
): (OsmBuildingPoly & { distSq: number; cx: number; cz: number }) | null {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let cx = 0;
  let cz = 0;
  for (let p = 0; p < ring.length; p++) {
    const pt = ring[p];
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.z < minZ) minZ = pt.z;
    if (pt.z > maxZ) maxZ = pt.z;
    cx += pt.x;
    cz += pt.z;
  }
  cx /= ring.length;
  cz /= ring.length;

  const hSeed = hashString(id);
  let height = 14 + (hSeed % 9) * 4.2;
  if (tags.height) {
    const parsedH = parseFloat(tags.height);
    if (Number.isFinite(parsedH) && parsedH > 1) height = parsedH;
  } else if (tags['building:levels']) {
    const lv = parseFloat(tags['building:levels']);
    if (Number.isFinite(lv) && lv > 0) height = lv * 3.8;
  }
  height = Math.min(115, Math.max(5.5, height));

  return {
    id,
    points: ring,
    height,
    minX,
    maxX,
    minZ,
    maxZ,
    matIdx: hSeed % 4,
    distSq: cx * cx + cz * cz,
    cx,
    cz,
  };
}

interface FlatRoadSeg {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  halfWidth: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

function generateStreetBlockInfill(
  roads: OsmRoadPolyline[],
  existingBuildings: OsmBuildingPoly[],
  areas: OsmAreaPoly[],
  spawn: { x: number; z: number },
  maxTotalBuildings: number
): OsmBuildingPoly[] {
  const segs: FlatRoadSeg[] = [];
  const segGrid = new Map<string, FlatRoadSeg[]>();
  const CELL = 32;
  const cKey = (gx: number, gz: number) => `${gx},${gz}`;

  for (let i = 0; i < roads.length; i++) {
    const r = roads[i];
    for (let j = 0; j < r.points.length - 1; j++) {
      const a = r.points[j];
      const b = r.points[j + 1];
      if (Math.hypot(b.x - a.x, b.z - a.z) < 0.5) continue;
      const seg: FlatRoadSeg = {
        ax: a.x,
        az: a.z,
        bx: b.x,
        bz: b.z,
        halfWidth: r.halfWidth,
        minX: Math.min(a.x, b.x) - r.halfWidth - 6,
        maxX: Math.max(a.x, b.x) + r.halfWidth + 6,
        minZ: Math.min(a.z, b.z) - r.halfWidth - 6,
        maxZ: Math.max(a.z, b.z) + r.halfWidth + 6,
      };
      segs.push(seg);
      const gx0 = Math.floor(seg.minX / CELL);
      const gx1 = Math.floor(seg.maxX / CELL);
      const gz0 = Math.floor(seg.minZ / CELL);
      const gz1 = Math.floor(seg.maxZ / CELL);
      for (let gx = gx0; gx <= gx1; gx++) {
        for (let gz = gz0; gz <= gz1; gz++) {
          const k = cKey(gx, gz);
          let arr = segGrid.get(k);
          if (!arr) {
            arr = [];
            segGrid.set(k, arr);
          }
          arr.push(seg);
        }
      }
    }
  }

  const bGrid = new Map<string, OsmBuildingPoly[]>();
  const addToBGrid = (b: OsmBuildingPoly) => {
    const gx0 = Math.floor((b.minX - 4) / CELL);
    const gx1 = Math.floor((b.maxX + 4) / CELL);
    const gz0 = Math.floor((b.minZ - 4) / CELL);
    const gz1 = Math.floor((b.maxZ + 4) / CELL);
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const k = cKey(gx, gz);
        let arr = bGrid.get(k);
        if (!arr) {
          arr = [];
          bGrid.set(k, arr);
        }
        arr.push(b);
      }
    }
  };
  for (let i = 0; i < existingBuildings.length; i++) {
    addToBGrid(existingBuildings[i]);
  }

  const areaBounds = areas.map((a) => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let p = 0; p < a.points.length; p++) {
      const pt = a.points[p];
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.z < minZ) minZ = pt.z;
      if (pt.z > maxZ) maxZ = pt.z;
    }
    return { poly: a.points, minX, maxX, minZ, maxZ };
  });

  const roadOrder = roads
    .map((r, idx) => {
      const mid = r.points[Math.floor(r.points.length * 0.5)];
      const d = Math.hypot(mid.x - spawn.x, mid.z - spawn.z);
      return { r, idx, d };
    })
    .sort((a, b) => a.d - b.d);

  const generated: OsmBuildingPoly[] = [];
  const budget = Math.max(0, maxTotalBuildings - existingBuildings.length);
  const testedSegs = new Set<FlatRoadSeg>();

  const pointClearsRoads = (px: number, pz: number, extraPad: number): boolean => {
    const gx = Math.floor(px / CELL);
    const gz = Math.floor(pz / CELL);
    testedSegs.clear();
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const list = segGrid.get(cKey(gx + ox, gz + oz));
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const s = list[i];
          if (testedSegs.has(s)) continue;
          testedSegs.add(s);
          if (px < s.minX || px > s.maxX || pz < s.minZ || pz > s.maxZ) continue;
          const minAllow = s.halfWidth + extraPad;
          if (distToSegmentSq(px, pz, s.ax, s.az, s.bx, s.bz) < minAllow * minAllow) {
            return false;
          }
        }
      }
    }
    return true;
  };

  const overlapsBuildings = (
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
    cx: number,
    cz: number
  ): boolean => {
    const gx0 = Math.floor((minX - 3) / CELL);
    const gx1 = Math.floor((maxX + 3) / CELL);
    const gz0 = Math.floor((minZ - 3) / CELL);
    const gz1 = Math.floor((maxZ + 3) / CELL);
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const list = bGrid.get(cKey(gx, gz));
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const b = list[i];
          if (maxX + 2.5 < b.minX || minX - 2.5 > b.maxX || maxZ + 2.5 < b.minZ || minZ - 2.5 > b.maxZ) {
            continue;
          }
          return true;
        }
      }
    }
    if (Math.hypot(cx - spawn.x, cz - spawn.z) < 18) return true;
    return false;
  };

  const insideArea = (px: number, pz: number): boolean => {
    for (let i = 0; i < areaBounds.length; i++) {
      const a = areaBounds[i];
      if (px < a.minX || px > a.maxX || pz < a.minZ || pz > a.maxZ) continue;
      if (pointInPolygon(px, pz, a.poly)) return true;
    }
    return false;
  };

  for (let rIdx = 0; rIdx < roadOrder.length && generated.length < budget; rIdx++) {
    const road = roadOrder[rIdx].r;
    if (road.kind === 'service') continue;

    for (let sIdx = 0; sIdx < road.points.length - 1 && generated.length < budget; sIdx++) {
      const a = road.points[sIdx];
      const b = road.points[sIdx + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 16) continue;

      const tx = dx / len;
      const tz = dz / len;
      const nx = -tz;
      const nz = tx;

      const step = 23;
      for (let dist = 12; dist <= len - 12 && generated.length < budget; dist += step) {
        const px = a.x + tx * dist;
        const pz = a.z + tz * dist;

        for (let side = -1; side <= 1 && generated.length < budget; side += 2) {
          const seed = hashString(`${road.id}-${sIdx}-${Math.round(dist)}-${side}`);
          const halfW = 5.5 + (seed % 4) * 1.4;
          const halfD = 5.5 + ((seed >> 3) % 4) * 1.3;
          const setback = road.halfWidth + 4.4 + halfD;
          const cx = px + nx * side * setback;
          const cz = pz + nz * side * setback;

          const rawCorners: OsmPoint[] = [
            { x: cx - tx * halfW - nx * halfD, z: cz - tz * halfW - nz * halfD },
            { x: cx + tx * halfW - nx * halfD, z: cz + tz * halfW - nz * halfD },
            { x: cx + tx * halfW + nx * halfD, z: cz + tz * halfW + nz * halfD },
            { x: cx - tx * halfW + nx * halfD, z: cz - tz * halfW + nz * halfD },
          ];
          if (polygonSignedArea(rawCorners) < 0) rawCorners.reverse();

          let clear = pointClearsRoads(cx, cz, 3.0);
          if (clear) {
            for (let c = 0; c < 4; c++) {
              const p0 = rawCorners[c];
              const p1 = rawCorners[(c + 1) % 4];
              if (
                !pointClearsRoads(p0.x, p0.z, 2.8) ||
                !pointClearsRoads((p0.x + p1.x) * 0.5, (p0.z + p1.z) * 0.5, 2.8)
              ) {
                clear = false;
                break;
              }
            }
          }
          if (!clear) continue;

          if (insideArea(cx, cz) || rawCorners.some((c) => insideArea(c.x, c.z))) {
            continue;
          }

          let minX = Infinity;
          let maxX = -Infinity;
          let minZ = Infinity;
          let maxZ = -Infinity;
          for (let c = 0; c < 4; c++) {
            const pt = rawCorners[c];
            if (pt.x < minX) minX = pt.x;
            if (pt.x > maxX) maxX = pt.x;
            if (pt.z < minZ) minZ = pt.z;
            if (pt.z > maxZ) maxZ = pt.z;
          }

          if (overlapsBuildings(minX, maxX, minZ, maxZ, cx, cz)) continue;

          const distFactor = Math.max(0.45, 1.15 - Math.hypot(cx, cz) / 1800);
          const height = Math.min(
            82,
            Math.max(12, (14 + ((seed >> 6) % 11) * 4.4) * distFactor)
          );

          const bld: OsmBuildingPoly = {
            id: `auto-${seed}`,
            points: rawCorners,
            height,
            minX,
            maxX,
            minZ,
            maxZ,
            matIdx: seed % 4,
          };
          generated.push(bld);
          addToBGrid(bld);
        }
      }
    }
  }

  return generated;
}

function buildStreetLabelAnchors(
  roads: OsmRoadPolyline[],
  spawn: { x: number; z: number }
): OsmStreetLabelAnchor[] {
  const candidates: Array<OsmStreetLabelAnchor & { sortWeight: number }> = [];

  for (let i = 0; i < roads.length; i++) {
    const r = roads[i];
    if (!r.name) continue;
    const priority = r.kind === 'express' ? 4 : r.kind === 'arterial' ? 3 : r.kind === 'street' ? 2 : 1;

    // Collect candidate segments on this named way
    let accumSinceLabel = 999;
    let bestFallback: {
      x: number;
      z: number;
      dx: number;
      dz: number;
      len: number;
    } | null = null;

    for (let j = 0; j < r.points.length - 1; j++) {
      const a = r.points[j];
      const b = r.points[j + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 4) continue;

      const mx = (a.x + b.x) * 0.5;
      const mz = (a.z + b.z) * 0.5;
      if (!bestFallback || len > bestFallback.len) {
        bestFallback = { x: mx, z: mz, dx: dx / len, dz: dz / len, len };
      }

      accumSinceLabel += len;
      if (len >= 12 && accumSinceLabel >= 95) {
        accumSinceLabel = 0;
        const dSpawn = Math.hypot(mx - spawn.x, mz - spawn.z);
        candidates.push({
          id: `st-${r.id}-${j}`,
          text: r.name,
          isPersian: r.isPersian,
          kind: r.kind,
          x: mx,
          z: mz,
          dirX: dx / len,
          dirZ: dz / len,
          halfWidth: r.halfWidth,
          maxLength: Math.min(28, Math.max(12, len * 1.15)),
          priority,
          sortWeight: priority * 1000 - dSpawn * 0.45 + Math.min(40, len),
        });
      }
    }

    if (accumSinceLabel > 0 && bestFallback && bestFallback.len >= 7) {
      // Ensure short named streets still get at least one label if they had no >=12m segs
      const alreadyHas = candidates.some((c) => c.id.startsWith(`st-${r.id}-`));
      if (!alreadyHas) {
        const dSpawn = Math.hypot(bestFallback.x - spawn.x, bestFallback.z - spawn.z);
        candidates.push({
          id: `st-${r.id}-fb`,
          text: r.name,
          isPersian: r.isPersian,
          kind: r.kind,
          x: bestFallback.x,
          z: bestFallback.z,
          dirX: bestFallback.dx,
          dirZ: bestFallback.dz,
          halfWidth: r.halfWidth,
          maxLength: Math.min(24, Math.max(10, bestFallback.len * 1.25)),
          priority,
          sortWeight: priority * 1000 - dSpawn * 0.45 + Math.min(30, bestFallback.len),
        });
      }
    }
  }

  // Deduplicate identical street names (split OSM ways of the same boulevard) within 120m
  candidates.sort((a, b) => b.sortWeight - a.sortWeight);
  const placedByName = new Map<string, Array<{ x: number; z: number }>>();
  const result: OsmStreetLabelAnchor[] = [];
  const minSameNameDistSq = 120 * 120;

  for (let i = 0; i < candidates.length && result.length < 550; i++) {
    const cand = candidates[i];
    const key = cand.text;
    let list = placedByName.get(key);
    let tooClose = false;
    if (list) {
      for (let k = 0; k < list.length; k++) {
        const dx = cand.x - list[k].x;
        const dz = cand.z - list[k].z;
        if (dx * dx + dz * dz < minSameNameDistSq) {
          tooClose = true;
          break;
        }
      }
    }
    if (tooClose) continue;
    if (!list) {
      list = [];
      placedByName.set(key, list);
    }
    list.push({ x: cand.x, z: cand.z });
    const { sortWeight: _, ...anchor } = cand;
    result.push(anchor);
  }

  return result;
}

function deduplicatePois(
  rawPois: OsmPoiLabel[],
  spawn: { x: number; z: number }
): OsmPoiLabel[] {
  const sorted = rawPois.slice().sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    const da = Math.hypot(a.x - spawn.x, a.z - spawn.z);
    const db = Math.hypot(b.x - spawn.x, b.z - spawn.z);
    return da - db;
  });

  const acceptedByName = new Map<string, OsmPoiLabel[]>();
  const out: OsmPoiLabel[] = [];

  for (let i = 0; i < sorted.length && out.length < 450; i++) {
    const p = sorted[i];
    const minDist = p.category === 'place' || p.category === 'square' ? 140 : 90;
    const minDistSq = minDist * minDist;
    const existing = acceptedByName.get(p.text);
    let dup = false;
    if (existing) {
      for (let k = 0; k < existing.length; k++) {
        const dx = p.x - existing[k].x;
        const dz = p.z - existing[k].z;
        if (dx * dx + dz * dz < minDistSq) {
          dup = true;
          break;
        }
      }
    }
    if (dup) continue;
    if (!existing) {
      acceptedByName.set(p.text, [p]);
    } else {
      existing.push(p);
    }
    out.push(p);
  }

  return out;
}

export function parseOsmXml(xmlText: string, fileName: string): ParsedOsmMap {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  if (doc.querySelector('parsererror')) {
    throw new Error('Invalid OpenStreetMap XML (.osm) file.');
  }

  const nodeElements = doc.getElementsByTagName('node');
  const wayElements = doc.getElementsByTagName('way');
  if (nodeElements.length === 0 || wayElements.length === 0) {
    throw new Error('This .osm file does not contain map nodes and ways.');
  }

  const nodes = new Map<string, { lat: number; lon: number }>();
  const taggedNodeEntries: Array<{
    id: string;
    lat: number;
    lon: number;
    tags: Record<string, string>;
  }> = [];

  let latSum = 0;
  let lonSum = 0;
  let validNodeCount = 0;

  for (let i = 0; i < nodeElements.length; i++) {
    const el = nodeElements[i];
    const id = el.getAttribute('id');
    const latStr = el.getAttribute('lat');
    const lonStr = el.getAttribute('lon');
    if (!id || !latStr || !lonStr) continue;
    const lat = Number(latStr);
    const lon = Number(lonStr);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    nodes.set(id, { lat, lon });
    latSum += lat;
    lonSum += lon;
    validNodeCount++;

    if (el.children.length > 0) {
      const tags: Record<string, string> = {};
      for (let c = 0; c < el.children.length; c++) {
        const child = el.children[c];
        if (child.tagName === 'tag') {
          const k = child.getAttribute('k');
          const v = child.getAttribute('v');
          if (k && v) tags[k] = v;
        }
      }
      if (tags['name:fa'] || tags.name) {
        taggedNodeEntries.push({ id, lat, lon, tags });
      }
    }
  }

  if (validNodeCount === 0) {
    throw new Error('No valid coordinate nodes found in .osm file.');
  }

  let centerLat = latSum / validNodeCount;
  let centerLon = lonSum / validNodeCount;

  const boundsEl = doc.getElementsByTagName('bounds')[0];
  if (boundsEl) {
    const minlat = Number(boundsEl.getAttribute('minlat'));
    const maxlat = Number(boundsEl.getAttribute('maxlat'));
    const minlon = Number(boundsEl.getAttribute('minlon'));
    const maxlon = Number(boundsEl.getAttribute('maxlon'));
    if (
      Number.isFinite(minlat) &&
      Number.isFinite(maxlat) &&
      Number.isFinite(minlon) &&
      Number.isFinite(maxlon)
    ) {
      centerLat = (minlat + maxlat) * 0.5;
      centerLon = (minlon + maxlon) * 0.5;
    }
  }

  const metersPerLat = 111320;
  const metersPerLon = 111320 * Math.cos((centerLat * Math.PI) / 180);
  const maxCropRadius = 2200;

  const roads: OsmRoadPolyline[] = [];
  const rawBuildings: Array<OsmBuildingPoly & { distSq: number; cx: number; cz: number }> = [];
  const areas: OsmAreaPoly[] = [];
  const rawPois: OsmPoiLabel[] = [];
  const wayPointsById = new Map<string, OsmPoint[]>();
  const usedBuildingIds = new Set<string>();

  // Extract POI labels from tagged <node> elements
  for (let i = 0; i < taggedNodeEntries.length; i++) {
    const entry = taggedNodeEntries[i];
    const x = (entry.lon - centerLon) * metersPerLon;
    const z = -(entry.lat - centerLat) * metersPerLat;
    if (Math.abs(x) > maxCropRadius || Math.abs(z) > maxCropRadius) continue;
    const label = pickOsmLabel(entry.tags);
    if (!label) continue;
    const cls = classifyOsmPoi(entry.tags, false);
    if (!cls) continue;
    rawPois.push({
      id: `node-${entry.id}`,
      text: label.text,
      isPersian: label.isPersian,
      category: cls.category,
      x,
      y: cls.category === 'place' ? 14 : cls.priority >= 8 ? 9.5 : 7.0,
      z,
      priority: cls.priority,
    });
  }

  for (let i = 0; i < wayElements.length; i++) {
    const wayEl = wayElements[i];
    const id = wayEl.getAttribute('id') || String(i);
    const tags: Record<string, string> = {};
    const pts: OsmPoint[] = [];

    const children = wayEl.children;
    for (let c = 0; c < children.length; c++) {
      const child = children[c];
      if (child.tagName === 'nd') {
        const ref = child.getAttribute('ref');
        if (!ref) continue;
        const n = nodes.get(ref);
        if (!n) continue;
        pts.push({
          x: (n.lon - centerLon) * metersPerLon,
          z: -(n.lat - centerLat) * metersPerLat,
        });
      } else if (child.tagName === 'tag') {
        const k = child.getAttribute('k');
        const v = child.getAttribute('v');
        if (k && v) tags[k] = v;
      }
    }

    if (pts.length < 2) continue;
    wayPointsById.set(id, pts);

    let cx = 0;
    let cz = 0;
    for (let p = 0; p < pts.length; p++) {
      cx += pts[p].x;
      cz += pts[p].z;
    }
    cx /= pts.length;
    cz /= pts.length;
    if (Math.abs(cx) > maxCropRadius || Math.abs(cz) > maxCropRadius) continue;

    const label = pickOsmLabel(tags);
    const isBuilding =
      (tags.building && tags.building !== 'no') ||
      (tags['building:part'] && tags['building:part'] !== 'no');

    if (tags.highway && !SKIP_HIGHWAY.has(tags.highway) && !isBuilding) {
      const hw = tags.highway;
      let halfWidth = 9.2;
      let kind: OsmRoadPolyline['kind'] = 'street';
      if (hw === 'motorway' || hw === 'trunk') {
        halfWidth = 12.2;
        kind = 'express';
      } else if (hw === 'primary' || hw === 'secondary') {
        halfWidth = 10.0;
        kind = 'arterial';
      } else if (hw === 'tertiary' || hw === 'residential') {
        halfWidth = 7.7;
        kind = 'street';
      } else {
        halfWidth = 6.2;
        kind = 'service';
      }

      const lanes = Number(tags.lanes);
      if (Number.isFinite(lanes) && lanes >= 1) {
        halfWidth = Math.max(halfWidth, Math.min(15.5, (lanes + 2) * 1.9));
      }

      const cleanRoad = simplifyPolyline(pts, 0.5);
      if (cleanRoad.length >= 2) {
        roads.push({
          id,
          name: label ? label.text : '',
          isPersian: label ? label.isPersian : false,
          points: cleanRoad,
          halfWidth,
          kind,
        });
      }

      // Named roundabouts (squares like میدان آزادی) also get a floating square landmark label
      if (label && tags.junction === 'roundabout') {
        rawPois.push({
          id: `way-sq-${id}`,
          text: label.text,
          isPersian: label.isPersian,
          category: 'square',
          x: cx,
          y: 8.5,
          z: cz,
          priority: 9,
        });
      }
      continue;
    }

    if (isBuilding && pts.length >= 3) {
      const ring = cleanClosedRing(pts);
      if (!ring) continue;
      const entry = buildBuildingEntry(id, ring, tags);
      if (entry) {
        rawBuildings.push(entry);
        usedBuildingIds.add(id);
        if (label) {
          const cls = classifyOsmPoi(tags, true) ?? { category: 'building' as const, priority: 5 };
          rawPois.push({
            id: `way-bld-${id}`,
            text: label.text,
            isPersian: label.isPersian,
            category: cls.category,
            x: entry.cx,
            y: Math.min(48, entry.height + 5.0),
            z: entry.cz,
            priority: cls.priority,
          });
        }
      }
      continue;
    }

    const isWater = tags.natural === 'water' || tags.waterway === 'riverbank';
    const isPark =
      tags.leisure === 'park' || tags.landuse === 'grass' || tags.landuse === 'forest';
    if ((isWater || isPark) && pts.length >= 3) {
      const ring = cleanClosedRing(pts);
      if (ring && Math.abs(polygonSignedArea(ring)) > 8) {
        areas.push({ points: ring, kind: isWater ? 'water' : 'park' });
      }
    }

    // Named polygons / areas (hospitals, universities, parks, squares, stadiums, malls, etc.)
    if (label) {
      const cls = classifyOsmPoi(tags, false);
      if (cls) {
        const centroid = computePolygonCentroid(pts);
        rawPois.push({
          id: `way-poi-${id}`,
          text: label.text,
          isPersian: label.isPersian,
          category: cls.category,
          x: centroid.x,
          y: cls.category === 'place' ? 14 : cls.priority >= 8 ? 9.5 : 7.5,
          z: centroid.z,
          priority: cls.priority,
        });
      }
    }
  }

  // Parse OSM <relation> multipolygon / building / landmark relations
  const relationElements = doc.getElementsByTagName('relation');
  for (let r = 0; r < relationElements.length; r++) {
    const relEl = relationElements[r];
    const relId = relEl.getAttribute('id') || `rel-${r}`;
    const tags: Record<string, string> = {};
    const outerWayRefs: string[] = [];

    const children = relEl.children;
    for (let c = 0; c < children.length; c++) {
      const child = children[c];
      if (child.tagName === 'tag') {
        const k = child.getAttribute('k');
        const v = child.getAttribute('v');
        if (k && v) tags[k] = v;
      } else if (child.tagName === 'member') {
        const type = child.getAttribute('type');
        const ref = child.getAttribute('ref');
        const role = child.getAttribute('role') || '';
        if (type === 'way' && ref && (role === 'outer' || role === '')) {
          outerWayRefs.push(ref);
        }
      }
    }

    if (outerWayRefs.length === 0) continue;
    const isBuilding = Boolean(
      (tags.building && tags.building !== 'no') ||
        (tags['building:part'] && tags['building:part'] !== 'no')
    );
    const isWater = tags.natural === 'water' || tags.waterway === 'riverbank';
    const isPark =
      tags.leisure === 'park' || tags.landuse === 'grass' || tags.landuse === 'forest';
    const label = pickOsmLabel(tags);
    const poiCls = label ? classifyOsmPoi(tags, isBuilding) : null;
    if (!isBuilding && !isWater && !isPark && !poiCls) continue;

    const segments: OsmPoint[][] = [];
    for (let w = 0; w < outerWayRefs.length; w++) {
      const ref = outerWayRefs[w];
      if (isBuilding && usedBuildingIds.has(ref)) continue;
      const pts = wayPointsById.get(ref);
      if (pts) segments.push(pts);
    }
    if (segments.length === 0) continue;

    const rings = stitchWayRings(segments);
    for (let k = 0; k < rings.length; k++) {
      const cleaned = cleanClosedRing(rings[k]);
      if (!cleaned) continue;
      const centroid = computePolygonCentroid(cleaned);
      if (Math.abs(centroid.x) > maxCropRadius || Math.abs(centroid.z) > maxCropRadius) continue;

      if (isBuilding) {
        const entry = buildBuildingEntry(`${relId}-${k}`, cleaned, tags);
        if (entry) {
          rawBuildings.push(entry);
          if (label && k === 0) {
            const cls = poiCls ?? { category: 'building' as const, priority: 5 };
            rawPois.push({
              id: `rel-bld-${relId}`,
              text: label.text,
              isPersian: label.isPersian,
              category: cls.category,
              x: entry.cx,
              y: Math.min(48, entry.height + 5.5),
              z: entry.cz,
              priority: cls.priority,
            });
          }
        }
      } else {
        if ((isWater || isPark) && Math.abs(polygonSignedArea(cleaned)) > 8) {
          areas.push({ points: cleaned, kind: isWater ? 'water' : 'park' });
        }
        if (label && poiCls && k === 0) {
          rawPois.push({
            id: `rel-poi-${relId}`,
            text: label.text,
            isPersian: label.isPersian,
            category: poiCls.category,
            x: centroid.x,
            y: poiCls.category === 'place' ? 14 : 9.5,
            z: centroid.z,
            priority: poiCls.priority,
          });
        }
      }
    }
  }

  if (roads.length === 0) {
    throw new Error('No drivable roads (highway=*) were found in this .osm file.');
  }

  // Sort & cap real OSM buildings by distance to center for 60 FPS GPU merging
  rawBuildings.sort((a, b) => a.distSq - b.distSq);
  const realBuildings: OsmBuildingPoly[] = rawBuildings
    .slice(0, 2200)
    .map(({ distSq: _, cx: __, cz: ___, ...b }) => b);
  const realBuildingCount = realBuildings.length;

  // Pick central drivable road segment not inside any building as spawn
  let spawn = { x: 0, z: 0, yaw: 0 };
  let bestScore = Infinity;
  for (let i = 0; i < roads.length; i++) {
    const r = roads[i];
    const kindBonus = r.kind === 'express' ? -45 : r.kind === 'arterial' ? -30 : r.kind === 'street' ? -15 : 30;
    for (let j = 0; j < r.points.length - 1; j++) {
      const a = r.points[j];
      const b = r.points[j + 1];
      const segLen = Math.hypot(b.x - a.x, b.z - a.z);
      if (segLen < 8) continue;
      const mx = (a.x + b.x) * 0.5;
      const mz = (a.z + b.z) * 0.5;

      let insideBld = false;
      for (let k = 0; k < realBuildings.length; k++) {
        const bld = realBuildings[k];
        if (mx >= bld.minX && mx <= bld.maxX && mz >= bld.minZ && mz <= bld.maxZ) {
          if (pointInPolygon(mx, mz, bld.points)) {
            insideBld = true;
            break;
          }
        }
      }
      if (insideBld) continue;

      const score = Math.hypot(mx, mz) * 0.4 + kindBonus - Math.min(40, segLen);
      if (score < bestScore) {
        bestScore = score;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        spawn = { x: mx, z: mz, yaw: Math.atan2(-dx, -dz) };
      }
    }
  }

  let autoBuildings: OsmBuildingPoly[] = [];
  if (realBuildingCount < Math.max(90, Math.round(roads.length * 1.25))) {
    const targetCap = Math.min(1150, Math.max(realBuildingCount + 450, roads.length * 2));
    autoBuildings = generateStreetBlockInfill(roads, realBuildings, areas, spawn, targetCap);
  }
  const buildings = realBuildings.concat(autoBuildings);

  const streetLabels = buildStreetLabelAnchors(roads, spawn);
  const poiLabels = deduplicatePois(rawPois, spawn);

  // Compute overall playable map bounds
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < roads.length; i++) {
    const r = roads[i];
    for (let j = 0; j < r.points.length; j++) {
      const pt = r.points[j];
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.z < minZ) minZ = pt.z;
      if (pt.z > maxZ) maxZ = pt.z;
    }
  }
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (b.minX < minX) minX = b.minX;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.minZ < minZ) minZ = b.minZ;
    if (b.maxZ > maxZ) maxZ = b.maxZ;
  }

  const pad = 28;
  minX -= pad;
  maxX += pad;
  minZ -= pad;
  maxZ += pad;

  const cleanName = fileName.replace(/\.(osm|xml)$/i, '') || 'Custom OSM City';
  const spanMeters = Math.round(Math.max(maxX - minX, maxZ - minZ));

  return {
    name: cleanName,
    roads,
    buildings,
    areas,
    streetLabels,
    poiLabels,
    minX,
    maxX,
    minZ,
    maxZ,
    spawn,
    summary: {
      name: cleanName,
      roadCount: roads.length,
      buildingCount: buildings.length,
      realBuildingCount,
      autoBuildingCount: autoBuildings.length,
      spanMeters,
    },
  };
}
