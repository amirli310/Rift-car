import * as THREE from 'three';
import { CarPaintPreset } from './types';

/**
 * Shared global uniforms updated live from engine settings & weather state
 * so every cel-shaded building, vehicle, and ink outline reacts instantaneously.
 */
export const GLOBAL_ANIME_UNIFORMS = {
  uOutlineScale: { value: 1.0 },
  uFogColor: { value: new THREE.Color('#090e1d') },
  uFogDensity: { value: 0.0028 },
  uDawnMix: { value: 0.0 },
  uLightDir: { value: new THREE.Vector3(0.35, 0.85, -0.4).normalize() },
};

export function setGlobalOutlineStyle(enabled: boolean, intensity: number): void {
  GLOBAL_ANIME_UNIFORMS.uOutlineScale.value = enabled
    ? THREE.MathUtils.clamp(intensity, 0.0, 2.0)
    : 0.0;
}

export function setGlobalAnimeAtmosphere(
  fogColorHex: string,
  fogDensity: number,
  dawnMix: number
): void {
  GLOBAL_ANIME_UNIFORMS.uFogColor.value.set(fogColorHex);
  GLOBAL_ANIME_UNIFORMS.uFogDensity.value = fogDensity;
  GLOBAL_ANIME_UNIFORMS.uDawnMix.value = dawnMix;
}

/**
 * Custom Anime Cel-Shaded Metallic Car Paint ShaderMaterial.
 * Produces crisp stepped cel-shading, overhead sky specular highlights,
 * and clean anime cyan/magenta rim reflections.
 */
export function createAnimeCarPaintMaterial(preset: CarPaintPreset): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uBaseColor: { value: new THREE.Color(preset.baseHex) },
      uShadowColor: { value: new THREE.Color(preset.shadowHex) },
      uRimCyan: { value: new THREE.Color(preset.rimCyanHex) },
      uRimMagenta: { value: new THREE.Color(preset.rimMagentaHex) },
      uLightDir: GLOBAL_ANIME_UNIFORMS.uLightDir,
      uDawnMix: GLOBAL_ANIME_UNIFORMS.uDawnMix,
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      varying vec3 vLocalPos;

      void main() {
        vLocalPos = position;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uBaseColor;
      uniform vec3 uShadowColor;
      uniform vec3 uRimCyan;
      uniform vec3 uRimMagenta;
      uniform vec3 uLightDir;
      uniform float uDawnMix;
      uniform float uTime;

      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      varying vec3 vLocalPos;

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndl = dot(N, uLightDir);

        // Crisp 3-band anime cel shading
        float celBand = smoothstep(-0.16, -0.09, ndl) * 0.56 + smoothstep(0.30, 0.37, ndl) * 0.44;
        vec3 litShadow = mix(uShadowColor, uShadowColor * 1.25 + vec3(0.08, 0.04, 0.10), uDawnMix);
        vec3 color = mix(litShadow, uBaseColor, celBand);

        // Crisp anime specular highlight ribbon
        vec3 H = normalize(uLightDir + V);
        float spec = pow(max(dot(N, H), 0.0), 46.0);
        float crispSpec = smoothstep(0.24, 0.31, spec);
        vec3 specCol = mix(vec3(0.90, 0.96, 1.0), vec3(1.0, 0.85, 0.72), uDawnMix * 0.65);
        color = mix(color, mix(uBaseColor * 1.35, specCol, 0.78), crispSpec * 0.88);

        // Clean Fresnel rim highlight
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.5);
        float rimMask = smoothstep(0.32, 0.46, fresnel);

        float neonWave = sin(vWorldPos.z * 0.12 + uTime * 2.2) * 0.5 + 0.5;
        float sideFactor = clamp(abs(N.x) * 0.8 + max(0.0, -N.y) * 0.4, 0.0, 1.0);
        vec3 sideNeon = mix(uRimMagenta, uRimCyan, smoothstep(0.35, 0.85, N.y + neonWave * 0.3));

        color += sideNeon * rimMask * (0.35 + 0.48 * sideFactor) * (1.0 - uDawnMix * 0.35);

        // Subtle wet-road underbody bounce light
        float underBounce = smoothstep(0.12, -0.55, N.y);
        color += uRimMagenta * underBounce * (0.20 + 0.12 * neonWave) * (1.0 - uDawnMix * 0.4);

        // Crisp roof/hood horizon reflection line
        float horizonLine = smoothstep(0.46, 0.54, N.y) * smoothstep(0.80, 0.60, N.y);
        color += uRimCyan * horizonLine * 0.20;

        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Inverted-hull dark ink outline material for anime/cel-shaded silhouettes.
 * Scales cleanly with GLOBAL_ANIME_UNIFORMS.uOutlineScale.
 */
export function createInkOutlineMaterial(thickness = 0.018): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uThickness: { value: thickness },
      uGlobalScale: GLOBAL_ANIME_UNIFORMS.uOutlineScale,
      uInkColor: { value: new THREE.Color('#04060f') },
      uFogColor: GLOBAL_ANIME_UNIFORMS.uFogColor,
      uFogDensity: GLOBAL_ANIME_UNIFORMS.uFogDensity,
    },
    vertexShader: `
      uniform float uThickness;
      uniform float uGlobalScale;
      varying vec3 vWorldPos;

      void main() {
        float eff = uThickness * uGlobalScale;
        if (eff <= 0.0002) {
          vWorldPos = vec3(0.0);
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
        vec4 localPos = vec4(position + normalize(normal) * eff, 1.0);
        #ifdef USE_INSTANCING
          localPos = instanceMatrix * localPos;
        #endif
        vec4 wp = modelMatrix * localPos;
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uInkColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec3 vWorldPos;

      void main() {
        float dist = length(cameraPosition - vWorldPos);
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
        vec3 col = mix(uInkColor, uFogColor, clamp(fogFactor, 0.0, 1.0));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    side: THREE.BackSide,
  });
}

/**
 * Manga / anime architectural ink edge line material (supports fog & live outline intensity).
 */
export function createInkEdgeLineMaterial(
  colorHex = '#03050d',
  baseOpacity = 0.72
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uBaseOpacity: { value: baseOpacity },
      uGlobalScale: GLOBAL_ANIME_UNIFORMS.uOutlineScale,
      uFogColor: GLOBAL_ANIME_UNIFORMS.uFogColor,
      uFogDensity: GLOBAL_ANIME_UNIFORMS.uFogDensity,
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 localPos = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          localPos = instanceMatrix * localPos;
        #endif
        vec4 wp = modelMatrix * localPos;
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uBaseOpacity;
      uniform float uGlobalScale;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec3 vWorldPos;

      void main() {
        if (uGlobalScale <= 0.01) discard;
        float dist = length(cameraPosition - vWorldPos);
        float distFade = 1.0 - smoothstep(140.0, 320.0, dist);
        float alpha = clamp(uBaseOpacity * min(uGlobalScale, 1.35) * distFade, 0.0, 0.95);
        if (alpha <= 0.02) discard;
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
        vec3 col = mix(uColor, uFogColor, clamp(fogFactor, 0.0, 1.0));
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
  });
}

/**
 * Cel-shaded dark tinted automotive glass with crisp cyan diagonal reflection stripe.
 */
export function createAnimeGlassMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uDarkGlass: { value: new THREE.Color('#091126') },
      uReflection: { value: new THREE.Color('#67e8f9') },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uDarkGlass;
      uniform vec3 uReflection;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vec3 N = normalize(vNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.1);
        float stripe = smoothstep(0.54, 0.60, fresnel) + smoothstep(0.68, 0.72, dot(N, vec3(0.3, 0.9, -0.2)));
        vec3 col = mix(uDarkGlass, uReflection, clamp(stripe * 0.52, 0.0, 0.72));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Anime Cel-Shaded Night/Dawn Building Material (supports both Mesh & InstancedMesh + Exp2 Fog).
 * Preserves dark architectural silhouettes while giving facades stepped moonlight cel shading,
 * lower-street neon bounce, and glowing window accents.
 */
export function createAnimeBuildingMaterial(
  facadeMap: THREE.Texture,
  accentHex: string
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: facadeMap },
      uAccent: { value: new THREE.Color(accentHex) },
      uLightDir: GLOBAL_ANIME_UNIFORMS.uLightDir,
      uFogColor: GLOBAL_ANIME_UNIFORMS.uFogColor,
      uFogDensity: GLOBAL_ANIME_UNIFORMS.uFogDensity,
      uDawnMix: GLOBAL_ANIME_UNIFORMS.uDawnMix,
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      void main() {
        vUv = uv;
        vec4 localPos = vec4(position, 1.0);
        vec3 localNormal = normal;
        #ifdef USE_INSTANCING
          localPos = instanceMatrix * localPos;
          localNormal = mat3(instanceMatrix) * localNormal;
        #endif
        vec4 wp = modelMatrix * localPos;
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * localNormal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform vec3 uAccent;
      uniform vec3 uLightDir;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uDawnMix;

      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      void main() {
        vec4 tex = texture2D(uMap, vUv);
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);

        // Stepped 2-band anime cel shading on building faces
        float ndl = dot(N, uLightDir);
        float cel = 0.56 + 0.44 * smoothstep(-0.08, 0.04, ndl);
        vec3 shadowTint = mix(vec3(0.48, 0.56, 0.85), vec3(0.75, 0.58, 0.78), uDawnMix);
        vec3 litTint = mix(vec3(0.92, 0.96, 1.05), vec3(1.18, 0.96, 0.92), uDawnMix);
        vec3 shadeMul = mix(shadowTint, litTint, cel);

        // Preserve self-luminous lit windows (bright texels) above cel shading
        float luma = dot(tex.rgb, vec3(0.299, 0.587, 0.114));
        float litWindowMask = smoothstep(0.32, 0.52, luma);
        vec3 col = mix(tex.rgb * shadeMul, tex.rgb * 1.15, litWindowMask);

        // Subtle street-level neon bounce light on lower 18m of facades
        float streetBounce = exp(-max(0.0, vWorldPos.y) * 0.085) * (1.0 - abs(N.y));
        col += uAccent * streetBounce * 0.11 * (1.0 - uDawnMix * 0.5);

        // Subtle moonlight/dawn anime rim edge on silhouette corners
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);
        float rim = smoothstep(0.45, 0.65, fresnel) * (1.0 - abs(N.y));
        col += mix(vec3(0.18, 0.34, 0.58), vec3(0.75, 0.42, 0.45), uDawnMix) * rim * 0.22;

        // Exponential distance fog matching scene.fog
        float dist = length(cameraPosition - vWorldPos);
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * 2-tone cel-shaded toon gradient texture for MeshToonMaterial props & smoke.
 */
export function createToonGradientMap(steps = 3): THREE.DataTexture {
  const data = new Uint8Array(steps * 4);
  for (let i = 0; i < steps; i++) {
    const val = Math.round(((i + 1) / steps) * 255);
    data[i * 4] = val;
    data[i * 4 + 1] = val;
    data[i * 4 + 2] = val;
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, steps, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Draws custom Japanese license plate text onto an existing 256x128 canvas.
 */
export function drawJapanesePlate(canvas: HTMLCanvasElement, plateCode: string): void {
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 256, 128);

  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 248, 120);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 26px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('新宿 300', 128, 40);

  const clean = (plateCode.trim() || 'せ 149').slice(0, 8);
  ctx.font = clean.length > 5 ? 'bold 46px monospace' : 'bold 58px monospace';
  ctx.fillText(clean, 128, 102);
}

/**
 * Procedural Japanese license plate texture matching the white rear plate.
 */
export function createJapanesePlateTexture(maxAniso = 4, plateCode = 'せ 149'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  drawJapanesePlate(canvas, plateCode);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

/**
 * Soft radial underglow neon halo texture for chassis ground lighting.
 */
export function createUnderglowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(64, 128, 10, 64, 128, 62);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
  grad.addColorStop(0.55, 'rgba(255, 255, 255, 0.50)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Procedural Stylized Anime Night Architectural Facade Texture.
 * Combines cool midnight stone/concrete/curtain-wall palettes with varied dark glass windows,
 * subtle diagonal anime glass glints, and selective warm/cool interior window illumination.
 */
export function createBuildingFacadeTexture(
  accentHex: string,
  seed: number,
  maxAniso = 4
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  let rng = seed * 9301 + 49297;
  const rand = () => {
    rng = (rng * 16807) % 2147483647;
    return (rng - 1) / 2147483646;
  };

  const palettes = [
    { bg: '#182136', trim: '#101626', win: '#0b1020', glint: '#2a3b61', litA: '#fde68a', litB: '#7dd3fc' },
    { bg: '#212236', trim: '#131424', win: '#0b0e1c', glint: '#363b64', litA: '#fed7aa', litB: accentHex },
    { bg: '#1b2633', trim: '#0f1620', win: '#09101a', glint: '#2c4259', litA: '#e0f2fe', litB: '#fef08a' },
    { bg: '#252030', trim: '#15121e', win: '#0d0b16', glint: '#3b3252', litA: '#fde047', litB: '#a5f3fc' },
  ];
  const pal = palettes[Math.abs(seed) % palettes.length];

  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, 256, 512);

  // Subtle architectural floor slabs & vertical structural columns
  const cols = 6;
  const rows = 18;
  const cellW = 256 / cols;
  const cellH = 512 / rows;

  ctx.fillStyle = pal.trim;
  for (let r = 0; r < rows; r++) {
    ctx.fillRect(0, r * cellH, 256, 3);
  }
  for (let c = 0; c < cols; c++) {
    ctx.fillRect(c * cellW, 0, 3, 512);
  }

  for (let r = 1; r < rows - 1; r++) {
    const floorLitProb = 0.08 + rand() * 0.24;
    const isMechanicalFloor = r === Math.floor(rows / 2) && seed % 2 === 0;
    if (isMechanicalFloor) {
      ctx.fillStyle = pal.trim;
      ctx.fillRect(0, r * cellH + 2, 256, cellH - 4);
      continue;
    }
    for (let c = 0; c < cols; c++) {
      const x = c * cellW + 7;
      const y = r * cellH + 5;
      const w = cellW - 13;
      const h = cellH - 10;

      const isLit = rand() < floorLitProb;
      if (isLit) {
        ctx.fillStyle = rand() < 0.72 ? pal.litA : pal.litB;
        ctx.fillRect(x, y, w, h);
        // Subtle blind/curtain divider on lit windows
        if (rand() < 0.45) {
          ctx.fillStyle = 'rgba(10, 15, 30, 0.45)';
          ctx.fillRect(x, y, w, h * 0.4);
        }
      } else {
        ctx.fillStyle = pal.win;
        ctx.fillRect(x, y, w, h);
        // Anime diagonal sky glint on dark glass
        ctx.fillStyle = pal.glint;
        ctx.beginPath();
        ctx.moveTo(x + 2, y + 2);
        ctx.lineTo(x + w * 0.55, y + 2);
        ctx.lineTo(x + 2, y + h * 0.62);
        ctx.closePath();
        ctx.fill();
      }

      ctx.strokeStyle = '#070a14';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x, y, w, h);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

/**
 * Procedural glowing Japanese neon billboard texture.
 */
export function createNeonSignTexture(
  text: string,
  primaryHex: string,
  secondaryHex: string,
  vertical = true,
  maxAniso = 4
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = vertical ? 128 : 256;
  canvas.height = vertical ? 384 : 128;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  grad.addColorStop(0, primaryHex);
  grad.addColorStop(1, secondaryHex);

  ctx.fillStyle = '#090617';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = grad;
  ctx.globalAlpha = 0.88;
  ctx.fillRect(6, 6, canvas.width - 12, canvas.height - 12);
  ctx.globalAlpha = 1;

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);

  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = '#ffffff';
  ctx.shadowBlur = 12;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (vertical) {
    const chars = Array.from(text);
    const step = (canvas.height - 40) / Math.max(chars.length, 1);
    ctx.font = `bold ${Math.min(64, Math.floor(step * 0.8))}px sans-serif`;
    chars.forEach((ch, idx) => {
      ctx.fillText(ch, canvas.width / 2, 24 + step * (idx + 0.5));
    });
  } else {
    ctx.font = 'bold 56px sans-serif';
    ctx.fillText(text, canvas.width / 2, canvas.height / 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

/**
 * Soft radial ground contact shadow texture.
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(64, 128, 12, 64, 128, 62);
  grad.addColorStop(0, 'rgba(3, 5, 12, 0.92)');
  grad.addColorStop(0.55, 'rgba(3, 5, 12, 0.58)');
  grad.addColorStop(1, 'rgba(3, 5, 12, 0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Procedural asphalt texture with micro-aggregate grain and subtle cracks.
 */
export function createAsphaltTexture(maxAniso = 4): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#22262e';
  ctx.fillRect(0, 0, 512, 512);

  const imgData = ctx.getImageData(0, 0, 512, 512);
  const data = imgData.data;
  for (let i = 0; i < data.length; i += 4) {
    const noise = (Math.random() - 0.5) * 28;
    data[i] = Math.min(255, Math.max(0, data[i] + noise));
    data[i + 1] = Math.min(255, Math.max(0, data[i + 1] + noise));
    data[i + 2] = Math.min(255, Math.max(0, data[i + 2] + noise));
  }
  ctx.putImageData(imgData, 0, 0);

  ctx.strokeStyle = '#181b22';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 12; i++) {
    ctx.beginPath();
    let x = Math.random() * 512;
    let y = Math.random() * 512;
    ctx.moveTo(x, y);
    for (let j = 0; j < 4; j++) {
      x += (Math.random() - 0.5) * 60;
      y += (Math.random() - 0.5) * 60;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.anisotropy = maxAniso;
  return tex;
}

/**
 * Procedural interlocking paving stone / concrete tile sidewalk texture.
 */
export function createSidewalkTexture(maxAniso = 4): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#161f36';
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = '#0c1222';
  ctx.lineWidth = 3;
  for (let x = 0; x <= 256; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 256);
    ctx.stroke();
  }
  for (let y = 0; y <= 256; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 14);
  tex.anisotropy = maxAniso;
  return tex;
}
