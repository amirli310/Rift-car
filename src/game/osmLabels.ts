import * as THREE from 'three';
import {
  OsmPoiCategory,
  OsmPoiLabel,
  OsmStreetLabelAnchor,
  ParsedOsmMap,
} from './osmParser';

export interface OsmLabelSystem {
  group: THREE.Group;
  update: (camera: THREE.Camera, playerPos: THREE.Vector3, forceUpdate?: boolean) => void;
  dispose: () => void;
}

interface PoiRenderItem {
  data: OsmPoiLabel;
  sprite: THREE.Sprite;
  material: THREE.SpriteMaterial;
  aspect: number;
  priority: number;
  maxDist: number;
  fadeStart: number;
}

interface StreetRenderItem {
  data: OsmStreetLabelAnchor;
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  baseYaw: number;
  flipped: boolean;
  priority: number;
  maxDist: number;
  fadeStart: number;
}

interface ScreenBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

interface CandidateItem {
  index: number;
  distSq: number;
  dist: number;
  priority: number;
  score: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

const CATEGORY_COLORS: Record<OsmPoiCategory, { border: string; badge: string }> = {
  landmark: { border: '#fbbf24', badge: '#f59e0b' },
  mosque: { border: '#fbbf24', badge: '#eab308' },
  square: { border: '#22d3ee', badge: '#06b6d4' },
  hospital: { border: '#fb7185', badge: '#ef4444' },
  university: { border: '#38bdf8', badge: '#0ea5e9' },
  park: { border: '#34d399', badge: '#10b981' },
  mall: { border: '#c084fc', badge: '#a855f7' },
  transit: { border: '#60a5fa', badge: '#3b82f6' },
  place: { border: '#f472b6', badge: '#ec4899' },
  building: { border: '#a78bfa', badge: '#8b5cf6' },
  poi: { border: '#94a3b8', badge: '#64748b' },
};

// Pre-allocated math helpers (zero per-frame GC allocations)
const _camFwd = new THREE.Vector3();
const _proj = new THREE.Vector3();
const _toItem = new THREE.Vector3();

function truncateLabelText(text: string, maxLen = 28): string {
  const clean = text.trim().replace(/\s+/g, ' ');
  if (clean.length <= maxLen) return clean;
  return clean.slice(0, maxLen - 1).trimEnd() + '…';
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawCategoryIcon(
  ctx: CanvasRenderingContext2D,
  category: OsmPoiCategory,
  cx: number,
  cy: number,
  color: string
): void {
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;

  if (category === 'hospital') {
    ctx.fillRect(cx - 11, cy - 3.5, 22, 7);
    ctx.fillRect(cx - 3.5, cy - 11, 7, 22);
  } else if (category === 'square') {
    ctx.beginPath();
    ctx.arc(cx, cy, 9, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (category === 'landmark' || category === 'mosque' || category === 'university') {
    ctx.beginPath();
    ctx.moveTo(cx, cy - 12);
    ctx.lineTo(cx + 9, cy);
    ctx.lineTo(cx, cy + 12);
    ctx.lineTo(cx - 9, cy);
    ctx.closePath();
    ctx.fill();
  } else if (category === 'park') {
    ctx.beginPath();
    ctx.arc(cx, cy - 2, 8.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(cx - 2, cy + 5, 4, 7);
  } else {
    ctx.beginPath();
    ctx.arc(cx, cy, 6.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function createPoiCanvasTexture(
  text: string,
  isPersian: boolean,
  category: OsmPoiCategory,
  maxAniso: number
): { texture: THREE.CanvasTexture; aspect: number } {
  const display = truncateLabelText(text, 26);
  const palette = CATEGORY_COLORS[category];

  const probe = document.createElement('canvas');
  const pCtx = probe.getContext('2d')!;
  const font = '700 40px "Vazirmatn", "Tahoma", "Segoe UI", system-ui, sans-serif';
  pCtx.font = font;
  const textWidth = Math.ceil(pCtx.measureText(display).width);

  const badgeSpace = 44;
  const padX = 26;
  const width = Math.min(960, Math.max(190, textWidth + badgeSpace + padX * 2));
  const height = 108;
  const pillH = 80;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  drawRoundedRect(ctx, 4, 4, width - 8, pillH, 18);
  ctx.fillStyle = 'rgba(7, 11, 24, 0.94)';
  ctx.fill();
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = palette.border;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(width * 0.5 - 10, pillH + 2);
  ctx.lineTo(width * 0.5 + 10, pillH + 2);
  ctx.lineTo(width * 0.5, height - 3);
  ctx.closePath();
  ctx.fillStyle = palette.border;
  ctx.fill();

  const iconX = isPersian ? width - 32 : 32;
  drawCategoryIcon(ctx, category, iconX, 4 + pillH * 0.5, palette.badge);

  ctx.font = font;
  ctx.fillStyle = '#f8fafc';
  ctx.textBaseline = 'middle';
  ctx.direction = isPersian ? 'rtl' : 'ltr';
  ctx.textAlign = 'center';
  const textCenterX = isPersian
    ? (width - badgeSpace) * 0.5 + 4
    : badgeSpace + (width - badgeSpace) * 0.5 - 4;
  const maxTextW = width - badgeSpace - padX * 1.3;
  ctx.fillText(display, textCenterX, 4 + pillH * 0.5 + 2, maxTextW);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAniso;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;

  return { texture, aspect: width / height };
}

function createStreetCanvasTexture(
  text: string,
  isPersian: boolean,
  kind: OsmStreetLabelAnchor['kind'],
  maxAniso: number
): { texture: THREE.CanvasTexture; aspect: number } {
  const display = truncateLabelText(text, 28);

  const probe = document.createElement('canvas');
  const pCtx = probe.getContext('2d')!;
  const font = '800 54px "Vazirmatn", "Tahoma", "Segoe UI", system-ui, sans-serif';
  pCtx.font = font;
  const textWidth = Math.ceil(pCtx.measureText(display).width);

  const padX = 36;
  const width = Math.min(960, Math.max(260, textWidth + padX * 2));
  const height = 120;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  const accent =
    kind === 'express'
      ? '#38bdf8'
      : kind === 'arterial'
        ? '#e879f9'
        : '#94a3b8';

  drawRoundedRect(ctx, 4, 6, width - 8, height - 12, 20);
  ctx.fillStyle = 'rgba(7, 11, 24, 0.88)';
  ctx.fill();
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = accent;
  ctx.stroke();

  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.direction = isPersian ? 'rtl' : 'ltr';

  ctx.lineWidth = 5;
  ctx.strokeStyle = '#020617';
  ctx.strokeText(display, width * 0.5, height * 0.5 + 2, width - padX * 1.3);

  ctx.fillStyle = '#f8fafc';
  ctx.fillText(display, width * 0.5, height * 0.5 + 2, width - padX * 1.3);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAniso;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;

  return { texture, aspect: width / height };
}

export function createOsmLabelSystem(
  parsed: ParsedOsmMap,
  maxAniso: number
): OsmLabelSystem {
  const group = new THREE.Group();
  const disposableTextures: THREE.Texture[] = [];
  const disposableMats: THREE.Material[] = [];

  const streetPlaneGeo = new THREE.PlaneGeometry(1, 1);
  streetPlaneGeo.rotateX(-Math.PI / 2);

  const poiCache = new Map<
    string,
    { texture: THREE.CanvasTexture; material: THREE.SpriteMaterial; aspect: number }
  >();
  const streetCache = new Map<
    string,
    { texture: THREE.CanvasTexture; aspect: number }
  >();

  const poiItems: PoiRenderItem[] = [];
  for (let i = 0; i < parsed.poiLabels.length; i++) {
    const p = parsed.poiLabels[i];
    const cacheKey = `${p.category}::${p.text}`;
    let cached = poiCache.get(cacheKey);
    if (!cached) {
      const { texture, aspect } = createPoiCanvasTexture(
        p.text,
        p.isPersian,
        p.category,
        maxAniso
      );
      const material = new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        opacity: 1,
        depthTest: true,
        depthWrite: false,
        toneMapped: false,
      });
      disposableTextures.push(texture);
      disposableMats.push(material);
      cached = { texture, material, aspect };
      poiCache.set(cacheKey, cached);
    }

    const itemMat = cached.material.clone();
    disposableMats.push(itemMat);

    const sprite = new THREE.Sprite(itemMat);
    sprite.position.set(p.x, p.y, p.z);
    sprite.center.set(0.5, 0.08);
    sprite.renderOrder = 6;
    sprite.visible = false;
    group.add(sprite);

    // Smart LOD maxDist per Priority Tier (matching osmParser 4..9 scale)
    const maxDist = p.priority >= 9 ? 450 : p.priority >= 7 ? 300 : p.priority >= 6 ? 200 : 130;
    const fadeStart = maxDist * 0.72;

    poiItems.push({
      data: p,
      sprite,
      material: itemMat,
      aspect: cached.aspect,
      priority: p.priority,
      maxDist,
      fadeStart,
    });
  }

  const streetItems: StreetRenderItem[] = [];
  for (let i = 0; i < parsed.streetLabels.length; i++) {
    const s = parsed.streetLabels[i];
    const cacheKey = `${s.kind}::${s.text}`;
    let cached = streetCache.get(cacheKey);
    if (!cached) {
      cached = createStreetCanvasTexture(s.text, s.isPersian, s.kind, maxAniso);
      disposableTextures.push(cached.texture);
      streetCache.set(cacheKey, cached);
    }

    const material = new THREE.MeshBasicMaterial({
      map: cached.texture,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      toneMapped: false,
    });
    disposableMats.push(material);

    const labelH = THREE.MathUtils.clamp(s.halfWidth * 1.12, 4.0, 7.2);
    const labelW = Math.min(s.maxLength, labelH * cached.aspect);
    const actualH = labelW / cached.aspect;

    const mesh = new THREE.Mesh(streetPlaneGeo, material);
    mesh.position.set(s.x, 0.13, s.z);
    mesh.scale.set(labelW, 1, actualH);
    const baseYaw = Math.atan2(-s.dirZ, s.dirX);
    mesh.rotation.y = baseYaw;
    mesh.renderOrder = 4;
    mesh.visible = false;
    group.add(mesh);

    // Smart LOD maxDist per Street Priority Tier
    // Priority 4 (Express/Highway): 350m
    // Priority 3 (Arterial/Boulevard): 260m
    // Priority 2 (Street): 170m
    // Priority 1 (Service): 110m
    const maxDist = s.priority === 4 ? 350 : s.priority === 3 ? 260 : s.priority === 2 ? 170 : 110;
    const fadeStart = maxDist * 0.72;

    streetItems.push({
      data: s,
      mesh,
      material,
      baseYaw,
      flipped: false,
      priority: s.priority,
      maxDist,
      fadeStart,
    });
  }

  const poiCandidates: CandidateItem[] = [];
  const streetCandidates: CandidateItem[] = [];
  const acceptedBoxes: ScreenBox[] = [];

  const boxesOverlap = (a: ScreenBox, b: ScreenBox, pad = 0.025): boolean => {
    return !(
      a.maxX + pad < b.minX ||
      a.minX - pad > b.maxX ||
      a.maxY + pad < b.minY ||
      a.minY - pad > b.maxY
    );
  };

  let lastUpdateTime = 0;
  const updateIntervalMs = 90; // Throttled update interval for performance and zero flicker

  return {
    group,
    update(camera: THREE.Camera, playerPos: THREE.Vector3, forceUpdate = false) {
      if (!group.visible) return;

      const now = performance.now();
      if (!forceUpdate && now - lastUpdateTime < updateIntervalMs) {
        return;
      }
      lastUpdateTime = now;

      camera.getWorldDirection(_camFwd);
      const camFwdXZLen = Math.hypot(_camFwd.x, _camFwd.z) || 1;
      const camFwdX = _camFwd.x / camFwdXZLen;
      const camFwdZ = _camFwd.z / camFwdXZLen;

      // 1. POI / Landmark / Park / Hospital / University / Square Filtering (Priority + LOD + Screen Collision)
      poiCandidates.length = 0;
      for (let i = 0; i < poiItems.length; i++) {
        const item = poiItems[i];
        item.sprite.visible = false;

        _toItem.set(
          item.data.x - camera.position.x,
          item.data.y - camera.position.y,
          item.data.z - camera.position.z
        );
        const distSq = _toItem.lengthSq();
        if (distSq > item.maxDist * item.maxDist) continue;
        if (_toItem.dot(_camFwd) < 1.8) continue; // Skip items behind camera

        _proj.set(item.data.x, item.data.y, item.data.z).project(camera);
        if (_proj.z > 1 || _proj.x < -1.15 || _proj.x > 1.15 || _proj.y < -1.02 || _proj.y > 1.05) {
          continue;
        }

        const dist = Math.sqrt(distSq);
        const worldH = THREE.MathUtils.clamp(4.8 + dist * 0.048, 5.0, 19.0);
        const worldW = worldH * item.aspect;
        item.sprite.scale.set(worldW, worldH, 1);

        const ndcHalfH = THREE.MathUtils.clamp((worldH / Math.max(14, dist)) * 0.85, 0.03, 0.13);
        const ndcHalfW = ndcHalfH * item.aspect * 0.58;

        // Dynamic slot quotas based on distance (far view shows only high priority, close view shows more)
        let distTierBonus = 0;
        if (dist < 120) distTierBonus = 3000;
        else if (dist < 240) distTierBonus = 1500;

        poiCandidates.push({
          index: i,
          distSq,
          dist,
          priority: item.priority,
          score: item.priority * 2000 + distTierBonus - dist,
          minX: _proj.x - ndcHalfW,
          maxX: _proj.x + ndcHalfW,
          minY: _proj.y,
          maxY: _proj.y + ndcHalfH * 1.8,
        });
      }

      poiCandidates.sort((a, b) => b.score - a.score);
      acceptedBoxes.length = 0;
      let shownPois = 0;
      const maxPoisThisFrame = 9;

      for (let c = 0; c < poiCandidates.length && shownPois < maxPoisThisFrame; c++) {
        const cand = poiCandidates[c];
        let overlaps = false;
        for (let b = 0; b < acceptedBoxes.length; b++) {
          if (boxesOverlap(cand, acceptedBoxes[b], 0.03)) {
            overlaps = true;
            break;
          }
        }
        if (overlaps) continue;

        acceptedBoxes.push({
          minX: cand.minX,
          maxX: cand.maxX,
          minY: cand.minY,
          maxY: cand.maxY,
        });

        const item = poiItems[cand.index];
        const fade =
          cand.dist <= item.fadeStart
            ? 1.0
            : THREE.MathUtils.clamp(
                1 - (cand.dist - item.fadeStart) / (item.maxDist - item.fadeStart),
                0,
                1
              );
        item.material.opacity = fade;
        item.sprite.visible = fade > 0.03;
        if (item.sprite.visible) shownPois++;
      }

      // 2. Road-Aligned Street Labels (Priority + LOD + Screen Collision)
      streetCandidates.length = 0;
      for (let i = 0; i < streetItems.length; i++) {
        const item = streetItems[i];
        item.mesh.visible = false;

        const dx = item.data.x - playerPos.x;
        const dz = item.data.z - playerPos.z;
        const distSq = dx * dx + dz * dz;
        if (distSq > item.maxDist * item.maxDist) continue;

        _toItem.set(
          item.data.x - camera.position.x,
          0.13 - camera.position.y,
          item.data.z - camera.position.z
        );
        if (distSq > 350 && _toItem.dot(_camFwd) < 1.2) continue;

        _proj.set(item.data.x, 0.13, item.data.z).project(camera);
        if (_proj.z > 1 || _proj.x < -1.18 || _proj.x > 1.18 || _proj.y < -1.08 || _proj.y > 0.98) {
          continue;
        }

        const dist = Math.sqrt(distSq);
        const ndcHalfW = THREE.MathUtils.clamp(0.13 - dist * 0.00028, 0.05, 0.13);
        const ndcHalfH = THREE.MathUtils.clamp(0.06 - dist * 0.00014, 0.022, 0.06);

        let distTierBonus = 0;
        if (dist < 100) distTierBonus = 3000;
        else if (dist < 200) distTierBonus = 1500;

        streetCandidates.push({
          index: i,
          distSq,
          dist,
          priority: item.priority,
          score: item.priority * 2000 + distTierBonus - dist,
          minX: _proj.x - ndcHalfW,
          maxX: _proj.x + ndcHalfW,
          minY: _proj.y - ndcHalfH,
          maxY: _proj.y + ndcHalfH,
        });
      }

      streetCandidates.sort((a, b) => b.score - a.score);
      acceptedBoxes.length = 0;
      let shownStreets = 0;
      const maxStreetsThisFrame = 8;

      for (let c = 0; c < streetCandidates.length && shownStreets < maxStreetsThisFrame; c++) {
        const cand = streetCandidates[c];
        let overlaps = false;
        for (let b = 0; b < acceptedBoxes.length; b++) {
          if (boxesOverlap(cand, acceptedBoxes[b], 0.035)) {
            overlaps = true;
            break;
          }
        }
        if (overlaps) continue;

        acceptedBoxes.push({
          minX: cand.minX,
          maxX: cand.maxX,
          minY: cand.minY,
          maxY: cand.maxY,
        });

        const item = streetItems[cand.index];
        const curYaw = item.flipped ? item.baseYaw + Math.PI : item.baseYaw;
        const topX = -Math.sin(curYaw);
        const topZ = -Math.cos(curYaw);
        const dotTop = topX * camFwdX + topZ * camFwdZ;
        if (dotTop < -0.06) {
          item.flipped = !item.flipped;
        }
        item.mesh.rotation.y = item.flipped ? item.baseYaw + Math.PI : item.baseYaw;

        const fade =
          cand.dist <= item.fadeStart
            ? 1.0
            : THREE.MathUtils.clamp(
                1 - (cand.dist - item.fadeStart) / (item.maxDist - item.fadeStart),
                0,
                1
              );
        item.material.opacity = fade;
        item.mesh.visible = fade > 0.03;
        if (item.mesh.visible) shownStreets++;
      }
    },
    dispose() {
      streetPlaneGeo.dispose();
      disposableTextures.forEach((t) => t.dispose());
      disposableMats.forEach((m) => m.dispose());
    },
  };
}
