import * as THREE from 'three';
import {
  createAnimeCarPaintMaterial,
  createAnimeGlassMaterial,
  createContactShadowTexture,
  createInkOutlineMaterial,
  createJapanesePlateTexture,
  createToonGradientMap,
  createUnderglowTexture,
  drawJapanesePlate,
} from './materials';
import {
  AeroKitId,
  CarModelId,
  CarPaintPreset,
  WheelPreset,
  WHEEL_PRESETS,
} from './types';

export interface HeroCarRig {
  modelId: CarModelId;
  root: THREE.Group;
  bodyTiltGroup: THREE.Group;
  paintMaterial: THREE.ShaderMaterial;
  taillightMaterial: THREE.MeshBasicMaterial;
  brakeGlowMaterial: THREE.MeshBasicMaterial;
  flameLeft: THREE.Mesh;
  flameRight: THREE.Mesh;
  frontLeftSteer: THREE.Group;
  frontRightSteer: THREE.Group;
  wheels: THREE.Group[];
  rearLeftTirePos: THREE.Vector3;
  rearRightTirePos: THREE.Vector3;
  setPaintPreset: (preset: CarPaintPreset) => void;
  setUnderglow: (hex: string | null) => void;
  setWheelPreset: (preset: WheelPreset) => void;
  setAeroKit: (kit: AeroKitId) => void;
  setPlateText: (text: string) => void;
  setBrakeHeat: (heat: number) => void;
  dispose: () => void;
}

function addWithOutline(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  outlineMaterial: THREE.Material | null,
  pos?: [number, number, number],
  rot?: [number, number, number]
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  if (pos) mesh.position.set(pos[0], pos[1], pos[2]);
  if (rot) mesh.rotation.set(rot[0], rot[1], rot[2]);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);

  if (outlineMaterial) {
    const outline = new THREE.Mesh(geometry, outlineMaterial);
    mesh.add(outline);
  }
  return mesh;
}

interface WheelMaterials {
  tireMat: THREE.MeshStandardMaterial;
  stripeMat: THREE.MeshBasicMaterial;
  rimMat: THREE.MeshStandardMaterial;
  spokeMat: THREE.MeshStandardMaterial;
  hubMat: THREE.MeshStandardMaterial;
  brakeGlowMat: THREE.MeshBasicMaterial;
}

function buildWheelGroup(
  radius: number,
  width: number,
  outlineMat: THREE.Material,
  mats: WheelMaterials,
  disposableGeos: THREE.BufferGeometry[]
): THREE.Group {
  const wheelGroup = new THREE.Group();

  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 24);
  tireGeo.rotateZ(Math.PI / 2);
  disposableGeos.push(tireGeo);
  const tireMesh = new THREE.Mesh(tireGeo, mats.tireMat);
  tireMesh.castShadow = true;
  wheelGroup.add(tireMesh);
  tireMesh.add(new THREE.Mesh(tireGeo, outlineMat));

  const stripeGeo = new THREE.TorusGeometry(radius * 0.82, 0.018, 8, 28);
  stripeGeo.rotateY(Math.PI / 2);
  disposableGeos.push(stripeGeo);
  const outerStripe = new THREE.Mesh(stripeGeo, mats.stripeMat);
  outerStripe.position.x = width * 0.5 + 0.005;
  wheelGroup.add(outerStripe);
  const innerStripe = new THREE.Mesh(stripeGeo, mats.stripeMat);
  innerStripe.position.x = -(width * 0.5 + 0.005);
  wheelGroup.add(innerStripe);

  const rimGeo = new THREE.CylinderGeometry(radius * 0.66, radius * 0.66, width * 0.92, 20);
  rimGeo.rotateZ(Math.PI / 2);
  disposableGeos.push(rimGeo);
  wheelGroup.add(new THREE.Mesh(rimGeo, mats.rimMat));

  // Glowing hot brake rotor disc tucked behind the spokes
  const rotorGeo = new THREE.CylinderGeometry(radius * 0.52, radius * 0.52, width * 0.78, 18);
  rotorGeo.rotateZ(Math.PI / 2);
  disposableGeos.push(rotorGeo);
  wheelGroup.add(new THREE.Mesh(rotorGeo, mats.brakeGlowMat));

  const spokeGeo = new THREE.BoxGeometry(0.05, radius * 1.24, 0.065);
  disposableGeos.push(spokeGeo);
  for (let i = 0; i < 5; i++) {
    const spoke = new THREE.Mesh(spokeGeo, mats.spokeMat);
    spoke.rotation.x = (i * Math.PI) / 5;
    spoke.position.x = width * 0.36;
    wheelGroup.add(spoke);
    const spokeFlip = new THREE.Mesh(spokeGeo, mats.spokeMat);
    spokeFlip.rotation.x = (i * Math.PI) / 5;
    spokeFlip.position.x = -width * 0.36;
    wheelGroup.add(spokeFlip);
  }

  const hubGeo = new THREE.CylinderGeometry(0.075, 0.075, width * 0.96, 12);
  hubGeo.rotateZ(Math.PI / 2);
  disposableGeos.push(hubGeo);
  wheelGroup.add(new THREE.Mesh(hubGeo, mats.hubMat));

  return wheelGroup;
}

function getBodyShape(modelId: CarModelId): THREE.Shape {
  const s = new THREE.Shape();
  if (modelId === 'rx7_apex') {
    // Low-nose FD3S rotary fastback silhouette
    s.moveTo(-2.14, 0.19);
    s.lineTo(-2.16, 0.32);
    s.quadraticCurveTo(-1.85, 0.56, -1.05, 0.64);
    s.lineTo(-0.72, 0.70);
    s.quadraticCurveTo(-0.34, 1.12, 0.08, 1.16);
    s.quadraticCurveTo(0.68, 1.16, 1.48, 0.80);
    s.lineTo(1.94, 0.76);
    s.lineTo(2.04, 0.64);
    s.lineTo(2.00, 0.23);
    s.lineTo(-1.55, 0.19);
    s.closePath();
    return s;
  }
  if (modelId === 'ae86_trueno') {
    // 80s wedge hatchback AE86 Trueno silhouette
    s.moveTo(-2.08, 0.20);
    s.lineTo(-2.12, 0.40);
    s.lineTo(-1.82, 0.58);
    s.lineTo(-0.84, 0.72);
    s.lineTo(-0.42, 1.22);
    s.lineTo(0.42, 1.23);
    s.lineTo(1.66, 0.80);
    s.lineTo(1.96, 0.72);
    s.lineTo(1.96, 0.24);
    s.lineTo(-1.50, 0.20);
    s.closePath();
    return s;
  }
  if (modelId === 'silvia_s15') {
    // Sleek low-slung S15 Spec-R drift notchback
    s.moveTo(-2.15, 0.19);
    s.lineTo(-2.18, 0.34);
    s.quadraticCurveTo(-1.84, 0.60, -0.95, 0.68);
    s.lineTo(-0.74, 0.71);
    s.quadraticCurveTo(-0.34, 1.15, 0.14, 1.17);
    s.lineTo(0.76, 1.06);
    s.lineTo(1.36, 0.78);
    s.lineTo(1.98, 0.75);
    s.lineTo(2.04, 0.62);
    s.lineTo(2.00, 0.23);
    s.lineTo(-1.55, 0.19);
    s.closePath();
    return s;
  }
  if (modelId === 'evo_street') {
    // Aggressive boxy 4-door Evo IX street rally silhouette
    s.moveTo(-2.14, 0.21);
    s.lineTo(-2.16, 0.44);
    s.lineTo(-1.90, 0.68);
    s.lineTo(-0.88, 0.76);
    s.lineTo(-0.46, 1.26);
    s.lineTo(0.56, 1.26);
    s.lineTo(1.22, 0.86);
    s.lineTo(1.96, 0.84);
    s.lineTo(2.04, 0.70);
    s.lineTo(2.00, 0.24);
    s.lineTo(-1.55, 0.20);
    s.closePath();
    return s;
  }
  if (modelId === 'nsx_cyber') {
    // Razor-sharp mid-engine NSX Type-R supercar wedge
    s.moveTo(-2.22, 0.17);
    s.lineTo(-2.24, 0.30);
    s.quadraticCurveTo(-1.82, 0.52, -0.95, 0.60);
    s.lineTo(-0.72, 0.64);
    s.quadraticCurveTo(-0.28, 1.07, 0.22, 1.08);
    s.lineTo(0.95, 0.82);
    s.lineTo(1.98, 0.72);
    s.lineTo(2.08, 0.58);
    s.lineTo(2.04, 0.21);
    s.lineTo(-1.58, 0.17);
    s.closePath();
    return s;
  }
  if (modelId === 'gtr_midnight') {
    // Muscular boxy R34 Skyline coupe silhouette
    s.moveTo(-2.16, 0.21);
    s.lineTo(-2.18, 0.42);
    s.lineTo(-1.98, 0.64);
    s.lineTo(-0.88, 0.74);
    s.lineTo(-0.48, 1.22);
    s.lineTo(0.45, 1.24);
    s.lineTo(1.12, 0.84);
    s.lineTo(1.96, 0.82);
    s.lineTo(2.04, 0.72);
    s.lineTo(2.02, 0.24);
    s.lineTo(-1.55, 0.20);
    s.closePath();
    return s;
  }
  if (modelId === 'supra_turbo') {
    // Long-hood curvy A80 Supra coupe silhouette
    s.moveTo(-2.18, 0.20);
    s.lineTo(-2.20, 0.36);
    s.quadraticCurveTo(-1.82, 0.62, -0.92, 0.70);
    s.lineTo(-0.68, 0.73);
    s.quadraticCurveTo(-0.26, 1.16, 0.22, 1.18);
    s.quadraticCurveTo(0.76, 1.16, 1.44, 0.84);
    s.lineTo(1.96, 0.80);
    s.lineTo(2.06, 0.66);
    s.lineTo(2.00, 0.24);
    s.lineTo(-1.55, 0.20);
    s.closePath();
    return s;
  }

  // Default: 911 GT3 Wangan widebody coupe
  s.moveTo(-2.12, 0.22);
  s.lineTo(-2.15, 0.36);
  s.quadraticCurveTo(-1.95, 0.62, -1.45, 0.68);
  s.lineTo(-0.85, 0.76);
  s.quadraticCurveTo(-0.42, 1.18, -0.05, 1.24);
  s.quadraticCurveTo(0.55, 1.26, 1.38, 0.88);
  s.lineTo(1.88, 0.84);
  s.lineTo(2.02, 0.72);
  s.lineTo(1.98, 0.26);
  s.lineTo(1.48, 0.20);
  s.lineTo(-1.55, 0.20);
  s.closePath();
  return s;
}

export function buildHeroCar(
  modelId: CarModelId,
  initialPreset: CarPaintPreset,
  wheelPreset: WheelPreset = WHEEL_PRESETS[0],
  underglowHex: string | null = null,
  plateText = 'せ 149',
  maxAniso = 4,
  aeroKitId: AeroKitId = 'gt_wing'
): HeroCarRig {
  const root = new THREE.Group();
  const bodyTiltGroup = new THREE.Group();
  root.add(bodyTiltGroup);

  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];
  const disposableTexs: THREE.Texture[] = [];

  const paintMaterial = createAnimeCarPaintMaterial(initialPreset);
  const glassMaterial = createAnimeGlassMaterial();
  const outlineMat = createInkOutlineMaterial(0.022);
  const glassOutlineMat = createInkOutlineMaterial(0.011);
  const carbonMat = new THREE.MeshStandardMaterial({
    color: '#0e1322',
    roughness: 0.42,
    metalness: 0.45,
  });
  disposableMats.push(paintMaterial, glassMaterial, outlineMat, glassOutlineMat, carbonMat);

  // 1. Contact shadow & selectable Underglow Neon (raised above OSM 0.03m road plane)
  const shadowTex = createContactShadowTexture();
  disposableTexs.push(shadowTex);
  const shadowGeo = new THREE.PlaneGeometry(2.65, 4.95);
  shadowGeo.rotateX(-Math.PI / 2);
  disposableGeos.push(shadowGeo);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.78,
  });
  disposableMats.push(shadowMat);
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.position.y = 0.044;
  root.add(contactShadow);

  const underglowTex = createUnderglowTexture();
  disposableTexs.push(underglowTex);
  const underglowGeo = new THREE.PlaneGeometry(3.2, 5.4);
  underglowGeo.rotateX(-Math.PI / 2);
  disposableGeos.push(underglowGeo);
  const underglowMat = new THREE.MeshBasicMaterial({
    map: underglowTex,
    color: underglowHex || '#22d3ee',
    transparent: true,
    opacity: underglowHex ? 0.65 : 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  disposableMats.push(underglowMat);
  const underglowMesh = new THREE.Mesh(underglowGeo, underglowMat);
  underglowMesh.position.y = 0.049;
  underglowMesh.visible = Boolean(underglowHex);
  root.add(underglowMesh);

  // 2. Sculpted Main Body
  const bodyShape = getBodyShape(modelId);
  const mainBodyGeo = new THREE.ExtrudeGeometry(bodyShape, {
    steps: 1,
    depth: 1.56,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.09,
    bevelSegments: 4,
  });
  mainBodyGeo.translate(0, 0, -0.78);
  mainBodyGeo.rotateY(-Math.PI / 2);
  disposableGeos.push(mainBodyGeo);
  addWithOutline(bodyTiltGroup, mainBodyGeo, paintMaterial, outlineMat);

  // 3. Flared Widebody Rear Fenders
  const rearFenderShape = new THREE.Shape();
  rearFenderShape.moveTo(0.75, 0.22);
  rearFenderShape.quadraticCurveTo(1.05, 0.82, 1.48, 0.86);
  rearFenderShape.quadraticCurveTo(1.88, 0.84, 1.96, 0.36);
  rearFenderShape.lineTo(1.75, 0.22);
  rearFenderShape.closePath();

  const rearFenderGeo = new THREE.ExtrudeGeometry(rearFenderShape, {
    steps: 1,
    depth: 0.26,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.05,
    bevelSegments: 3,
  });
  rearFenderGeo.translate(0, 0, -0.13);
  rearFenderGeo.rotateY(-Math.PI / 2);
  disposableGeos.push(rearFenderGeo);
  addWithOutline(bodyTiltGroup, rearFenderGeo, paintMaterial, outlineMat, [-0.88, 0, 0]);
  addWithOutline(bodyTiltGroup, rearFenderGeo, paintMaterial, outlineMat, [0.88, 0, 0]);

  // 4. Flared Widebody Front Fenders
  const frontFenderShape = new THREE.Shape();
  frontFenderShape.moveTo(-1.92, 0.23);
  frontFenderShape.quadraticCurveTo(-1.62, 0.70, -1.20, 0.72);
  frontFenderShape.quadraticCurveTo(-0.88, 0.70, -0.82, 0.24);
  frontFenderShape.closePath();

  const frontFenderGeo = new THREE.ExtrudeGeometry(frontFenderShape, {
    steps: 1,
    depth: 0.2,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.04,
    bevelSegments: 3,
  });
  frontFenderGeo.translate(0, 0, -0.1);
  frontFenderGeo.rotateY(-Math.PI / 2);
  disposableGeos.push(frontFenderGeo);
  addWithOutline(bodyTiltGroup, frontFenderGeo, paintMaterial, outlineMat, [-0.84, 0, 0]);
  addWithOutline(bodyTiltGroup, frontFenderGeo, paintMaterial, outlineMat, [0.84, 0, 0]);

  // 5. Cabin Glass Greenhouse (tailored subtly to boxy vs fastback vs mid-engine roofline)
  const glassShape = new THREE.Shape();
  if (modelId === 'gtr_midnight' || modelId === 'evo_street') {
    glassShape.moveTo(-0.86, 0.78);
    glassShape.lineTo(-0.46, 1.22);
    glassShape.lineTo(0.48, 1.23);
    glassShape.lineTo(1.14, 0.86);
    glassShape.lineTo(0.95, 0.78);
  } else if (modelId === 'ae86_trueno') {
    glassShape.moveTo(-0.82, 0.74);
    glassShape.lineTo(-0.42, 1.20);
    glassShape.lineTo(0.40, 1.21);
    glassShape.lineTo(1.48, 0.82);
    glassShape.lineTo(1.22, 0.74);
  } else if (modelId === 'nsx_cyber') {
    glassShape.moveTo(-0.74, 0.67);
    glassShape.quadraticCurveTo(-0.28, 1.05, 0.22, 1.06);
    glassShape.lineTo(0.96, 0.81);
    glassShape.lineTo(0.84, 0.67);
  } else {
    glassShape.moveTo(-0.82, 0.77);
    glassShape.quadraticCurveTo(-0.36, 1.15, 0.04, 1.20);
    glassShape.quadraticCurveTo(0.56, 1.20, 1.36, 0.87);
    glassShape.lineTo(1.14, 0.77);
  }
  glassShape.closePath();

  const glassGeo = new THREE.ExtrudeGeometry(glassShape, {
    steps: 1,
    depth: 1.48,
    bevelEnabled: true,
    bevelThickness: 0.09,
    bevelSize: 0.04,
    bevelSegments: 2,
  });
  glassGeo.translate(0, 0, -0.74);
  glassGeo.rotateY(-Math.PI / 2);
  disposableGeos.push(glassGeo);
  addWithOutline(bodyTiltGroup, glassGeo, glassMaterial, glassOutlineMat, [0, 0.045, 0]);

  const sideWinShape = new THREE.Shape();
  sideWinShape.moveTo(-0.48, 0.78);
  sideWinShape.quadraticCurveTo(-0.12, 1.11, 0.18, 1.13);
  sideWinShape.quadraticCurveTo(0.56, 1.11, 0.92, 0.88);
  sideWinShape.lineTo(0.84, 0.78);
  sideWinShape.closePath();
  const sideWinGeo = new THREE.ExtrudeGeometry(sideWinShape, {
    steps: 1,
    depth: 1.8,
    bevelEnabled: false,
  });
  sideWinGeo.translate(0, 0, -0.9);
  sideWinGeo.rotateY(-Math.PI / 2);
  disposableGeos.push(sideWinGeo);
  addWithOutline(bodyTiltGroup, sideWinGeo, glassMaterial, null, [0, 0, 0]);

  // 6. Side Skirts & Front Chin Splitter + Intercooler for R34/Supra
  const splitterGeo = new THREE.BoxGeometry(1.94, 0.07, 0.34);
  disposableGeos.push(splitterGeo);
  addWithOutline(bodyTiltGroup, splitterGeo, carbonMat, outlineMat, [0, 0.19, -2.14]);

  if (
    modelId === 'gtr_midnight' ||
    modelId === 'supra_turbo' ||
    modelId === 'silvia_s15' ||
    modelId === 'evo_street'
  ) {
    const icGeo = new THREE.BoxGeometry(1.05, 0.22, 0.1);
    const icMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.28, metalness: 0.88 });
    disposableGeos.push(icGeo);
    disposableMats.push(icMat);
    addWithOutline(bodyTiltGroup, icGeo, icMat, null, [0, 0.31, -2.18]);
  }

  // Model-specific signature details (hood scoop, vortex fins, roof snorkel, pop-ups)
  if (modelId === 'evo_street') {
    const scoopGeo = new THREE.BoxGeometry(0.68, 0.08, 0.56);
    const finGeo = new THREE.BoxGeometry(0.05, 0.065, 0.14);
    disposableGeos.push(scoopGeo, finGeo);
    addWithOutline(bodyTiltGroup, scoopGeo, carbonMat, outlineMat, [0, 0.74, -1.36]);
    for (let f = -2; f <= 2; f++) {
      addWithOutline(bodyTiltGroup, finGeo, carbonMat, null, [f * 0.26, 1.30, 0.56]);
    }
  } else if (modelId === 'nsx_cyber') {
    const snorkelGeo = new THREE.BoxGeometry(0.24, 0.11, 0.62);
    const engineDeckGeo = new THREE.BoxGeometry(1.12, 0.04, 0.74);
    disposableGeos.push(snorkelGeo, engineDeckGeo);
    addWithOutline(bodyTiltGroup, snorkelGeo, carbonMat, outlineMat, [0, 1.11, 0.34]);
    addWithOutline(bodyTiltGroup, engineDeckGeo, glassMaterial, null, [0, 0.84, 1.34], [-0.14, 0, 0]);
  } else if (modelId === 'ae86_trueno') {
    const trimGeo = new THREE.BoxGeometry(1.78, 0.13, 3.85);
    disposableGeos.push(trimGeo);
    addWithOutline(bodyTiltGroup, trimGeo, carbonMat, null, [0, 0.25, -0.05]);
  }

  const skirtGeo = new THREE.BoxGeometry(0.14, 0.09, 2.2);
  disposableGeos.push(skirtGeo);
  addWithOutline(bodyTiltGroup, skirtGeo, carbonMat, outlineMat, [-0.96, 0.21, -0.04]);
  addWithOutline(bodyTiltGroup, skirtGeo, carbonMat, outlineMat, [0.96, 0.21, -0.04]);

  // 7. Selectable Aero Kit Wings & Front Canards
  const endplateShape = new THREE.Shape();
  endplateShape.moveTo(-0.22, -0.14);
  endplateShape.lineTo(0.24, -0.1);
  endplateShape.lineTo(0.2, 0.15);
  endplateShape.lineTo(-0.22, 0.1);
  endplateShape.closePath();
  const endplateGeo = new THREE.ExtrudeGeometry(endplateShape, {
    steps: 1,
    depth: 0.035,
    bevelEnabled: false,
  });
  endplateGeo.translate(0, 0, -0.017);
  endplateGeo.rotateY(-Math.PI / 2);
  disposableGeos.push(endplateGeo);

  const gtWingGroup = new THREE.Group();
  bodyTiltGroup.add(gtWingGroup);

  if (modelId === 'supra_turbo') {
    const archGeo = new THREE.BoxGeometry(1.78, 0.065, 0.28);
    const legGeo = new THREE.BoxGeometry(0.14, 0.42, 0.28);
    disposableGeos.push(archGeo, legGeo);
    addWithOutline(gtWingGroup, archGeo, paintMaterial, outlineMat, [0, 1.24, 1.88], [0.06, 0, 0]);
    addWithOutline(gtWingGroup, legGeo, paintMaterial, outlineMat, [-0.84, 1.03, 1.88], [0, 0, -0.18]);
    addWithOutline(gtWingGroup, legGeo, paintMaterial, outlineMat, [0.84, 1.03, 1.88], [0, 0, 0.18]);
  } else if (modelId === 'gtr_midnight') {
    const wingTopGeo = new THREE.BoxGeometry(1.94, 0.05, 0.30);
    const wingLowGeo = new THREE.BoxGeometry(1.86, 0.04, 0.20);
    const pylonGeo = new THREE.BoxGeometry(0.06, 0.46, 0.22);
    disposableGeos.push(wingTopGeo, wingLowGeo, pylonGeo);
    const wingTop = addWithOutline(gtWingGroup, wingTopGeo, paintMaterial, outlineMat, [0, 1.28, 1.88], [0.09, 0, 0]);
    addWithOutline(gtWingGroup, wingLowGeo, carbonMat, outlineMat, [0, 1.12, 1.88], [0.04, 0, 0]);
    addWithOutline(wingTop, endplateGeo, paintMaterial, outlineMat, [-0.97, -0.04, 0]);
    addWithOutline(wingTop, endplateGeo, paintMaterial, outlineMat, [0.97, -0.04, 0]);
    addWithOutline(gtWingGroup, pylonGeo, paintMaterial, outlineMat, [-0.55, 1.05, 1.86]);
    addWithOutline(gtWingGroup, pylonGeo, paintMaterial, outlineMat, [0.55, 1.05, 1.86]);
  } else {
    const wingHeight = modelId === 'rx7_apex' ? 1.26 : 1.38;
    const wingBladeGeo = new THREE.BoxGeometry(2.08, 0.055, 0.36);
    const pylonGeo = new THREE.BoxGeometry(0.05, 0.52, 0.16);
    disposableGeos.push(wingBladeGeo, pylonGeo);
    const wingBlade = addWithOutline(
      gtWingGroup,
      wingBladeGeo,
      carbonMat,
      outlineMat,
      [0, wingHeight, 1.88],
      [0.14, 0, 0]
    );
    addWithOutline(wingBlade, endplateGeo, paintMaterial, outlineMat, [-1.04, 0.01, 0]);
    addWithOutline(wingBlade, endplateGeo, paintMaterial, outlineMat, [1.04, 0.01, 0]);
    addWithOutline(gtWingGroup, pylonGeo, carbonMat, outlineMat, [-0.46, wingHeight - 0.26, 1.8], [0.16, 0, 0]);
    addWithOutline(gtWingGroup, pylonGeo, carbonMat, outlineMat, [0.46, wingHeight - 0.26, 1.8], [0.16, 0, 0]);
  }

  // Stock low lip spoiler
  const stockWingGroup = new THREE.Group();
  bodyTiltGroup.add(stockWingGroup);
  const stockLipGeo = new THREE.BoxGeometry(1.66, 0.06, 0.18);
  disposableGeos.push(stockLipGeo);
  addWithOutline(stockWingGroup, stockLipGeo, paintMaterial, outlineMat, [0, 0.90, 1.92], [0.12, 0, 0]);

  // Street Ducktail + front bumper dive planes
  const ducktailGroup = new THREE.Group();
  bodyTiltGroup.add(ducktailGroup);
  const duckGeo = new THREE.BoxGeometry(1.88, 0.16, 0.28);
  const canardGeo = new THREE.BoxGeometry(0.24, 0.035, 0.22);
  disposableGeos.push(duckGeo, canardGeo);
  addWithOutline(ducktailGroup, duckGeo, paintMaterial, outlineMat, [0, 0.96, 1.94], [-0.42, 0, 0]);
  addWithOutline(ducktailGroup, canardGeo, carbonMat, outlineMat, [-0.94, 0.36, -1.96], [0.12, 0, -0.22]);
  addWithOutline(ducktailGroup, canardGeo, carbonMat, outlineMat, [0.94, 0.36, -1.96], [0.12, 0, 0.22]);

  // Time Attack chassis-mounted endurance wing + aggressive front aero splitter
  const timeAttackGroup = new THREE.Group();
  bodyTiltGroup.add(timeAttackGroup);
  const taMainGeo = new THREE.BoxGeometry(2.26, 0.06, 0.42);
  const taUpperGeo = new THREE.BoxGeometry(2.18, 0.04, 0.22);
  const taStrutGeo = new THREE.BoxGeometry(0.05, 1.02, 0.18);
  const taSplitGeo = new THREE.BoxGeometry(2.12, 0.06, 0.46);
  disposableGeos.push(taMainGeo, taUpperGeo, taStrutGeo, taSplitGeo);
  const taBlade = addWithOutline(timeAttackGroup, taMainGeo, carbonMat, outlineMat, [0, 1.46, 2.02], [0.16, 0, 0]);
  addWithOutline(taBlade, endplateGeo, carbonMat, outlineMat, [-1.13, 0.02, 0]);
  addWithOutline(taBlade, endplateGeo, carbonMat, outlineMat, [1.13, 0.02, 0]);
  addWithOutline(timeAttackGroup, taUpperGeo, paintMaterial, outlineMat, [0, 1.60, 2.10], [0.22, 0, 0]);
  addWithOutline(timeAttackGroup, taStrutGeo, carbonMat, outlineMat, [-0.52, 0.94, 2.08], [0.06, 0, 0]);
  addWithOutline(timeAttackGroup, taStrutGeo, carbonMat, outlineMat, [0.52, 0.94, 2.08], [0.06, 0, 0]);
  addWithOutline(timeAttackGroup, taSplitGeo, carbonMat, outlineMat, [0, 0.17, -2.22]);
  addWithOutline(timeAttackGroup, canardGeo, carbonMat, outlineMat, [-0.96, 0.36, -1.96], [0.12, 0, -0.22]);
  addWithOutline(timeAttackGroup, canardGeo, carbonMat, outlineMat, [0.96, 0.36, -1.96], [0.12, 0, 0.22]);

  const applyAeroKit = (kit: AeroKitId) => {
    stockWingGroup.visible = kit === 'stock';
    gtWingGroup.visible = kit === 'gt_wing';
    ducktailGroup.visible = kit === 'ducktail';
    timeAttackGroup.visible = kit === 'time_attack';
  };
  applyAeroKit(aeroKitId);

  // 8. Rear Diffuser, Exhausts & Animated Nitro Flames
  const diffuserGeo = new THREE.BoxGeometry(1.52, 0.18, 0.2);
  disposableGeos.push(diffuserGeo);
  addWithOutline(bodyTiltGroup, diffuserGeo, carbonMat, outlineMat, [0, 0.24, 2.04]);

  const exhaustMat = new THREE.MeshStandardMaterial({
    color: '#94a3b8',
    roughness: 0.2,
    metalness: 0.92,
  });
  const flameMat = new THREE.MeshBasicMaterial({
    color: '#22d3ee',
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  disposableMats.push(exhaustMat, flameMat);

  const isWideDual = modelId === 'gtr_midnight';
  const isSingleCannon = modelId === 'rx7_apex' || modelId === 'supra_turbo';
  const exhaustGeo = new THREE.CylinderGeometry(
    isSingleCannon ? 0.095 : 0.062,
    isSingleCannon ? 0.105 : 0.068,
    0.20,
    14
  );
  exhaustGeo.rotateX(Math.PI / 2);
  const flameGeo = new THREE.ConeGeometry(isSingleCannon ? 0.12 : 0.085, 0.76, 10);
  flameGeo.rotateX(Math.PI / 2);
  flameGeo.translate(0, 0, 0.38);
  disposableGeos.push(exhaustGeo, flameGeo);

  const exX = isWideDual ? 0.56 : isSingleCannon ? 0.44 : 0.085;
  let flameLeft: THREE.Mesh;
  let flameRight: THREE.Mesh;

  if (isSingleCannon) {
    addWithOutline(bodyTiltGroup, exhaustGeo, exhaustMat, outlineMat, [exX, 0.24, 2.15], [0, 0.12, 0]);
    flameLeft = new THREE.Mesh(flameGeo, flameMat);
    flameLeft.position.set(exX, 0.24, 2.22);
    flameLeft.visible = false;
    bodyTiltGroup.add(flameLeft);

    flameRight = new THREE.Mesh(flameGeo, flameMat);
    flameRight.position.set(exX, 0.24, 2.22);
    flameRight.visible = false;
    bodyTiltGroup.add(flameRight);
  } else {
    addWithOutline(bodyTiltGroup, exhaustGeo, exhaustMat, outlineMat, [-exX, 0.25, 2.15]);
    addWithOutline(bodyTiltGroup, exhaustGeo, exhaustMat, outlineMat, [exX, 0.25, 2.15]);
    flameLeft = new THREE.Mesh(flameGeo, flameMat);
    flameLeft.position.set(-exX, 0.25, 2.2);
    flameLeft.visible = false;
    bodyTiltGroup.add(flameLeft);

    flameRight = new THREE.Mesh(flameGeo, flameMat);
    flameRight.position.set(exX, 0.25, 2.2);
    flameRight.visible = false;
    bodyTiltGroup.add(flameRight);
  }

  // 9. Editable White Japanese Rear License Plate
  const plateBackGeo = new THREE.BoxGeometry(0.4, 0.21, 0.03);
  const plateGeo = new THREE.PlaneGeometry(0.37, 0.185);
  disposableGeos.push(plateBackGeo, plateGeo);
  addWithOutline(bodyTiltGroup, plateBackGeo, carbonMat, null, [0, 0.44, 2.11]);
  const plateTexture = createJapanesePlateTexture(maxAniso, plateText);
  disposableTexs.push(plateTexture);
  const plateMat = new THREE.MeshBasicMaterial({ map: plateTexture });
  disposableMats.push(plateMat);
  const plateMesh = new THREE.Mesh(plateGeo, plateMat);
  plateMesh.position.set(0, 0.44, 2.128);
  bodyTiltGroup.add(plateMesh);

  // 10. Signature Glowing Red Taillights per Model
  const taillightMaterial = new THREE.MeshBasicMaterial({ color: '#ff2a3a' });
  disposableMats.push(taillightMaterial);

  if (modelId === 'gtr_midnight') {
    // Iconic R34 Quad Round Afterburner Taillights
    const ringGeo = new THREE.CylinderGeometry(0.095, 0.095, 0.06, 16);
    ringGeo.rotateX(Math.PI / 2);
    disposableGeos.push(ringGeo);
    [-0.72, -0.46, 0.46, 0.72].forEach((tx, idx) => {
      const m = new THREE.Mesh(ringGeo, taillightMaterial);
      const scale = idx === 1 || idx === 2 ? 0.82 : 1.0;
      m.scale.set(scale, scale, 1);
      m.position.set(tx, 0.67, 2.125);
      bodyTiltGroup.add(m);
    });
  } else if (modelId === 'rx7_apex') {
    // FD3S Full-Width Smoked Bar + Quad Circles
    const barGeo = new THREE.BoxGeometry(1.62, 0.12, 0.05);
    const circleGeo = new THREE.CylinderGeometry(0.065, 0.065, 0.06, 14);
    circleGeo.rotateX(Math.PI / 2);
    disposableGeos.push(barGeo, circleGeo);
    const smoked = new THREE.Mesh(barGeo, carbonMat);
    smoked.position.set(0, 0.64, 2.115);
    bodyTiltGroup.add(smoked);
    [-0.66, -0.44, 0.44, 0.66].forEach((tx) => {
      const c = new THREE.Mesh(circleGeo, taillightMaterial);
      c.position.set(tx, 0.64, 2.13);
      bodyTiltGroup.add(c);
    });
  } else if (modelId === 'supra_turbo') {
    // A80 Supra Quad-Bubble Cluster Taillight Bars
    const clusterGeo = new THREE.BoxGeometry(0.50, 0.11, 0.065);
    disposableGeos.push(clusterGeo);
    const lt = new THREE.Mesh(clusterGeo, taillightMaterial);
    lt.position.set(-0.58, 0.64, 2.125);
    bodyTiltGroup.add(lt);
    const rt = new THREE.Mesh(clusterGeo, taillightMaterial);
    rt.position.set(0.58, 0.64, 2.125);
    bodyTiltGroup.add(rt);
  } else if (modelId === 'ae86_trueno') {
    // AE86 Retro Two-Tone Wide Twin-Block Taillights
    const tailBlockGeo = new THREE.BoxGeometry(0.56, 0.12, 0.06);
    const amberGeo = new THREE.BoxGeometry(0.18, 0.12, 0.065);
    const amberMat = new THREE.MeshBasicMaterial({ color: '#f59e0b' });
    disposableGeos.push(tailBlockGeo, amberGeo);
    disposableMats.push(amberMat);
    const lt = new THREE.Mesh(tailBlockGeo, taillightMaterial);
    lt.position.set(-0.56, 0.60, 2.02);
    bodyTiltGroup.add(lt);
    const rt = new THREE.Mesh(tailBlockGeo, taillightMaterial);
    rt.position.set(0.56, 0.60, 2.02);
    bodyTiltGroup.add(rt);
    [-0.86, 0.86].forEach((ax) => {
      const am = new THREE.Mesh(amberGeo, amberMat);
      am.position.set(ax, 0.60, 2.02);
      bodyTiltGroup.add(am);
    });
  } else if (modelId === 'silvia_s15') {
    // S15 Spec-R Swept Crystal Taillight Clusters
    const wingTailGeo = new THREE.BoxGeometry(0.56, 0.11, 0.065);
    disposableGeos.push(wingTailGeo);
    const lt = new THREE.Mesh(wingTailGeo, taillightMaterial);
    lt.position.set(-0.58, 0.65, 2.12);
    lt.rotation.z = 0.08;
    bodyTiltGroup.add(lt);
    const rt = new THREE.Mesh(wingTailGeo, taillightMaterial);
    rt.position.set(0.58, 0.65, 2.12);
    rt.rotation.z = -0.08;
    bodyTiltGroup.add(rt);
  } else if (modelId === 'evo_street') {
    // Evo IX Corner Triangle Taillights
    const evoTailGeo = new THREE.BoxGeometry(0.46, 0.14, 0.07);
    disposableGeos.push(evoTailGeo);
    [-0.64, 0.64].forEach((tx) => {
      const m = new THREE.Mesh(evoTailGeo, taillightMaterial);
      m.position.set(tx, 0.72, 2.10);
      bodyTiltGroup.add(m);
    });
  } else if (modelId === 'nsx_cyber') {
    // NSX Full-Width Signature Cyber Lightbar
    const nsxBarGeo = new THREE.BoxGeometry(1.74, 0.11, 0.065);
    disposableGeos.push(nsxBarGeo);
    const bar = new THREE.Mesh(nsxBarGeo, taillightMaterial);
    bar.position.set(0, 0.62, 2.135);
    bodyTiltGroup.add(bar);
  } else {
    // 911 GT3 Continuous LED Lightbar + Corner Slits
    const lightbarGeo = new THREE.BoxGeometry(1.58, 0.052, 0.06);
    const sideTailGeo = new THREE.BoxGeometry(0.34, 0.082, 0.075);
    disposableGeos.push(lightbarGeo, sideTailGeo);
    const lightbar = new THREE.Mesh(lightbarGeo, taillightMaterial);
    lightbar.position.set(0, 0.68, 2.125);
    bodyTiltGroup.add(lightbar);

    const leftTail = new THREE.Mesh(sideTailGeo, taillightMaterial);
    leftTail.position.set(-0.68, 0.67, 2.118);
    bodyTiltGroup.add(leftTail);
    const rightTail = new THREE.Mesh(sideTailGeo, taillightMaterial);
    rightTail.position.set(0.68, 0.67, 2.118);
    bodyTiltGroup.add(rightTail);
  }

  // 11. Front Headlights & Crisp Projector Bezels
  const headMat = new THREE.MeshBasicMaterial({ color: '#e0f2fe' });
  const headBezelMat = new THREE.MeshStandardMaterial({ color: '#090e1c', roughness: 0.35, metalness: 0.75 });
  const headGeo =
    modelId === 'gtr_midnight' ||
    modelId === 'rx7_apex' ||
    modelId === 'ae86_trueno' ||
    modelId === 'silvia_s15' ||
    modelId === 'evo_street' ||
    modelId === 'nsx_cyber'
      ? new THREE.BoxGeometry(0.34, 0.095, 0.12)
      : new THREE.SphereGeometry(0.12, 14, 10);
  const headBezelGeo = new THREE.BoxGeometry(0.40, 0.14, 0.08);
  disposableMats.push(headMat, headBezelMat);
  disposableGeos.push(headGeo, headBezelGeo);

  [-0.68, 0.68].forEach((hx) => {
    const bezel = new THREE.Mesh(headBezelGeo, headBezelMat);
    bezel.position.set(hx, 0.56, -1.98);
    bodyTiltGroup.add(bezel);
    const lens = new THREE.Mesh(headGeo, headMat);
    lens.position.set(hx, 0.56, -2.02);
    bodyTiltGroup.add(lens);
  });

  // 12. Four Wide Wheels with Dynamic Style Materials & Heat-Glow Brake Rotors
  const brakeGlowMaterial = new THREE.MeshBasicMaterial({ color: '#1e2436' });
  const wheelMats: WheelMaterials = {
    tireMat: new THREE.MeshStandardMaterial({ color: '#111420', roughness: 0.78, metalness: 0.1 }),
    stripeMat: new THREE.MeshBasicMaterial({ color: wheelPreset.stripeHex }),
    rimMat: new THREE.MeshStandardMaterial({ color: wheelPreset.rimHex, roughness: 0.25, metalness: 0.85 }),
    spokeMat: new THREE.MeshStandardMaterial({ color: wheelPreset.spokeHex, roughness: 0.22, metalness: 0.9 }),
    hubMat: new THREE.MeshStandardMaterial({ color: '#ef4444', roughness: 0.3, metalness: 0.7 }),
    brakeGlowMat: brakeGlowMaterial,
  };
  disposableMats.push(
    wheelMats.tireMat,
    wheelMats.stripeMat,
    wheelMats.rimMat,
    wheelMats.spokeMat,
    wheelMats.hubMat,
    brakeGlowMaterial
  );

  const wheelRadiusFront = 0.34;
  const wheelRadiusRear = 0.36;

  const frontLeftSteer = new THREE.Group();
  frontLeftSteer.position.set(-0.89, wheelRadiusFront, -1.32);
  root.add(frontLeftSteer);
  const flWheel = buildWheelGroup(wheelRadiusFront, 0.28, outlineMat, wheelMats, disposableGeos);
  frontLeftSteer.add(flWheel);

  const frontRightSteer = new THREE.Group();
  frontRightSteer.position.set(0.89, wheelRadiusFront, -1.32);
  root.add(frontRightSteer);
  const frWheel = buildWheelGroup(wheelRadiusFront, 0.28, outlineMat, wheelMats, disposableGeos);
  frontRightSteer.add(frWheel);

  const rlWheel = buildWheelGroup(wheelRadiusRear, 0.34, outlineMat, wheelMats, disposableGeos);
  rlWheel.position.set(-0.92, wheelRadiusRear, 1.24);
  root.add(rlWheel);

  const rrWheel = buildWheelGroup(wheelRadiusRear, 0.34, outlineMat, wheelMats, disposableGeos);
  rrWheel.position.set(0.92, wheelRadiusRear, 1.24);
  root.add(rrWheel);

  const wheels = [flWheel, frWheel, rlWheel, rrWheel];
  const coolRotor = new THREE.Color('#1e2436');
  const hotRotor = new THREE.Color('#ff5511');

  return {
    modelId,
    root,
    bodyTiltGroup,
    paintMaterial,
    taillightMaterial,
    brakeGlowMaterial,
    flameLeft,
    flameRight,
    frontLeftSteer,
    frontRightSteer,
    wheels,
    rearLeftTirePos: new THREE.Vector3(-0.92, 0.08, 1.38),
    rearRightTirePos: new THREE.Vector3(0.92, 0.08, 1.38),
    setPaintPreset(preset: CarPaintPreset) {
      paintMaterial.uniforms.uBaseColor.value.set(preset.baseHex);
      paintMaterial.uniforms.uShadowColor.value.set(preset.shadowHex);
      paintMaterial.uniforms.uRimCyan.value.set(preset.rimCyanHex);
      paintMaterial.uniforms.uRimMagenta.value.set(preset.rimMagentaHex);
    },
    setUnderglow(hex: string | null) {
      if (hex) {
        underglowMat.color.set(hex);
        underglowMat.opacity = 0.68;
        underglowMesh.visible = true;
      } else {
        underglowMesh.visible = false;
      }
    },
    setWheelPreset(preset: WheelPreset) {
      wheelMats.rimMat.color.set(preset.rimHex);
      wheelMats.spokeMat.color.set(preset.spokeHex);
      wheelMats.stripeMat.color.set(preset.stripeHex);
    },
    setAeroKit(kit: AeroKitId) {
      applyAeroKit(kit);
    },
    setPlateText(text: string) {
      drawJapanesePlate(plateTexture.image as HTMLCanvasElement, text);
      plateTexture.needsUpdate = true;
    },
    setBrakeHeat(heat: number) {
      brakeGlowMaterial.color.lerpColors(coolRotor, hotRotor, THREE.MathUtils.clamp(heat, 0, 1));
    },
    dispose() {
      disposableGeos.forEach((g) => g.dispose());
      disposableMats.forEach((m) => m.dispose());
      disposableTexs.forEach((t) => t.dispose());
    },
  };
}


let sharedTrafficToonGrad: THREE.DataTexture | null = null;

/**
 * Stylized cel-shaded night expressway traffic vehicle.
 */
export function buildTrafficCar(
  colorHex: string,
  variant: 'coupe' | 'sedan' | 'kei' | 'van' | 'sports'
): THREE.Group {
  const group = new THREE.Group();
  const outlineMat = createInkOutlineMaterial(0.02);
  if (!sharedTrafficToonGrad) {
    sharedTrafficToonGrad = createToonGradientMap(3);
  }

  const bodyMat = new THREE.MeshToonMaterial({
    color: colorHex,
    gradientMap: sharedTrafficToonGrad,
  });
  const cabinMat = new THREE.MeshBasicMaterial({ color: '#0b1226' });
  const wheelMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.7 });

  const width = variant === 'kei' ? 1.65 : variant === 'van' ? 1.94 : variant === 'sports' ? 1.92 : 1.88;
  const height = variant === 'kei' ? 0.96 : variant === 'van' ? 1.24 : variant === 'sports' ? 0.54 : 0.64;
  const length = variant === 'kei' ? 3.4 : variant === 'van' ? 4.55 : variant === 'sports' ? 4.35 : 4.25;

  const shadowGeo = new THREE.PlaneGeometry(width + 0.5, length + 0.6);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadow = new THREE.Mesh(
    shadowGeo,
    new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    })
  );
  shadow.position.y = 0.042;
  group.add(shadow);

  const lowerGeo = new THREE.BoxGeometry(width, height, length);
  addWithOutline(group, lowerGeo, bodyMat, outlineMat, [0, 0.25 + height / 2, 0]);

  const cabinW = width * (variant === 'van' ? 0.92 : 0.84);
  const cabinH = variant === 'kei' ? 0.55 : variant === 'van' ? 0.62 : variant === 'sports' ? 0.38 : 0.44;
  const cabinL = variant === 'kei' ? length * 0.78 : variant === 'van' ? length * 0.86 : length * 0.52;
  const cabinGeo = new THREE.BoxGeometry(cabinW, cabinH, cabinL);
  addWithOutline(
    group,
    cabinGeo,
    cabinMat,
    outlineMat,
    [0, 0.25 + height + cabinH / 2 - 0.04, variant === 'van' ? 0.04 : variant === 'kei' ? 0.1 : 0.18]
  );

  if (variant === 'sports') {
    const wingGeo = new THREE.BoxGeometry(width * 0.96, 0.06, 0.26);
    addWithOutline(group, wingGeo, bodyMat, outlineMat, [0, 0.25 + height + 0.22, length * 0.44]);
  }

  const tailGeo = new THREE.BoxGeometry(0.42, 0.12, 0.06);
  const tailMat = new THREE.MeshBasicMaterial({ color: '#ff2b4e' });
  const leftTail = new THREE.Mesh(tailGeo, tailMat);
  leftTail.position.set(-width * 0.32, 0.58, length / 2 + 0.01);
  group.add(leftTail);
  const rightTail = new THREE.Mesh(tailGeo, tailMat);
  rightTail.position.set(width * 0.32, 0.58, length / 2 + 0.01);
  group.add(rightTail);

  const headGeo = new THREE.BoxGeometry(0.36, 0.1, 0.06);
  const headMat = new THREE.MeshBasicMaterial({ color: '#e0f2fe' });
  const lh = new THREE.Mesh(headGeo, headMat);
  lh.position.set(-width * 0.32, 0.52, -length / 2 - 0.01);
  group.add(lh);
  const rh = new THREE.Mesh(headGeo, headMat);
  rh.position.set(width * 0.32, 0.52, -length / 2 - 0.01);
  group.add(rh);

  const wGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.24, 14);
  wGeo.rotateZ(Math.PI / 2);
  const wx = width * 0.48;
  const wz = length * 0.32;
  [
    [-wx, 0.32, -wz],
    [wx, 0.32, -wz],
    [-wx, 0.32, wz],
    [wx, 0.32, wz],
  ].forEach(([x, y, z]) => {
    const wm = new THREE.Mesh(wGeo, wheelMat);
    wm.position.set(x, y, z);
    group.add(wm);
  });

  return group;
}
