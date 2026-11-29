import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import './style.css';
import { initCommandPalette } from './palette.js';

/* ===========================================================================
   Nexora — expérience 3D temps réel
   Un prisme de verre volumétrique entouré d'un champ d'éclats qui fuient le
   curseur (force field), des bulles qui montent, puis 4 scènes distinctes
   reliées par une chorégraphie : implosion, rotation, explosion, flash.
   =========================================================================== */

const html = document.documentElement;
const canvas = document.querySelector('#scene');
const loaderEl = document.querySelector('#loader');

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const isTouch = window.matchMedia('(hover: none)').matches;
const narrow = () => window.innerWidth < 820;
const damp = (current, target, lambda, dt) => current + (target - current) * (1 - Math.exp(-lambda * dt));
const clamp = (v, min, max) => Math.min(Math.max(v, min), max);
const DEG = Math.PI / 180;

/* --- Rendu ---------------------------------------------------------------- */

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  alpha: false,
  stencil: false,
  powerPreference: 'high-performance',
});

renderer.setPixelRatio(1); // la qualité réelle est appliquée par applyQuality()
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.02;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 220);
camera.position.set(0, 0, 7);

/* --- Environnement (réflexions PBR) --------------------------------------- */

const pmrem = new THREE.PMREMGenerator(renderer);
const room = new RoomEnvironment();
scene.environment = pmrem.fromScene(room, 0.04).texture;
scene.environmentIntensity = 0.55;
room.dispose?.();
pmrem.dispose();

/* --- Fond peint (opaque, pour un bloom propre) ---------------------------- */

function makeBackground() {
  const size = 1024;
  const surface = document.createElement('canvas');
  surface.width = surface.height = size;
  const ctx = surface.getContext('2d');

  ctx.fillStyle = '#05040a';
  ctx.fillRect(0, 0, size, size);

  const violet = ctx.createRadialGradient(size * 0.72, size * 0.14, 0, size * 0.72, size * 0.14, size * 0.82);
  violet.addColorStop(0, 'rgba(96, 46, 184, 0.78)');
  violet.addColorStop(0.4, 'rgba(52, 24, 104, 0.38)');
  violet.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = violet;
  ctx.fillRect(0, 0, size, size);

  const teal = ctx.createRadialGradient(size * 0.16, size * 0.92, 0, size * 0.16, size * 0.92, size * 0.68);
  teal.addColorStop(0, 'rgba(12, 122, 148, 0.5)');
  teal.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = teal;
  ctx.fillRect(0, 0, size, size);

  const depth = ctx.createRadialGradient(size * 0.46, size * 0.54, 0, size * 0.46, size * 0.54, size * 0.5);
  depth.addColorStop(0, 'rgba(58, 18, 92, 0.36)');
  depth.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = depth;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(surface);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

scene.background = makeBackground();

/* --- Textures utilitaires ------------------------------------------------- */

function makeDiscTexture(inner = 1, mid = 0.62) {
  const size = 128;
  const surface = document.createElement('canvas');
  surface.width = surface.height = size;
  const ctx = surface.getContext('2d');
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, `rgba(255,255,255,${inner})`);
  gradient.addColorStop(0.32, `rgba(255,255,255,${mid})`);
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(surface);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeGlowTexture() {
  const size = 256;
  const surface = document.createElement('canvas');
  surface.width = surface.height = size;
  const ctx = surface.getContext('2d');
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(190, 168, 255, 0.9)');
  gradient.addColorStop(0.26, 'rgba(120, 100, 255, 0.36)');
  gradient.addColorStop(0.58, 'rgba(30, 150, 220, 0.12)');
  gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(surface);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const discTexture = makeDiscTexture();
const glowTexture = makeGlowTexture();

function halo(color, scale, opacity = 0.8) {
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture,
      color,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      opacity,
    })
  );
  sprite.scale.setScalar(scale);
  return sprite;
}

/* --- Lumières ------------------------------------------------------------- */

scene.add(new THREE.AmbientLight(0x9a86ff, 0.7));

const keyLight = new THREE.PointLight(0xffffff, 150, 80, 2);
keyLight.position.set(5, 7, 7);
scene.add(keyLight);

const rimLight = new THREE.PointLight(0x22d3ee, 130, 80, 2);
rimLight.position.set(-7, -4, 4);
scene.add(rimLight);

const fillLight = new THREE.PointLight(0xa855f7, 100, 70, 2);
fillLight.position.set(0, -6, -6);
scene.add(fillLight);

/* --- Fondu des groupes de scène ------------------------------------------- */

const fadeGroups = [];

function materialsOf(object) {
  if (!object.material) return [];
  return Array.isArray(object.material) ? object.material : [object.material];
}

function prepare(group, key) {
  /* On met les matériaux en cache : plus aucun parcours d'arbre par frame. */
  const materials = new Set();

  group.traverse((object) => {
    materialsOf(object).forEach((material) => {
      if (material.userData.baseOpacity === undefined) {
        material.userData.baseOpacity = material.opacity ?? 1;
      }
      material.transparent = true;
      materials.add(material);
    });
  });

  group.userData = { key, fade: 0, kick: 0, materials: Array.from(materials), appliedFade: -1 };
  fadeGroups.push(group);
  return group;
}

function applyFade(group, alpha) {
  const state = group.userData;

  /* Rien à faire si l'alpha n'a pas bougé : évite des écritures par frame. */
  if (Math.abs(state.appliedFade - alpha) < 0.002) return;
  state.appliedFade = alpha;

  group.visible = alpha > 0.004;
  if (!group.visible) return;

  for (const material of state.materials) {
    if (material.uniforms && material.uniforms.uAlpha) {
      material.uniforms.uAlpha.value = alpha;
    } else {
      material.opacity = material.userData.baseOpacity * alpha;
    }
  }
}

/* --- Particules (shader partagé) ------------------------------------------ */

const particleVertex = /* glsl */ `
  uniform float uTime;
  uniform float uAlpha;
  uniform float uPixelRatio;

  attribute vec3 aColor;
  attribute float aSize;
  attribute float aSpeed;
  attribute float aPhase;

  varying vec3 vColor;
  varying float vFade;

  void main() {
    vec3 p = position;
    float radius = length(p.xz);
    float angle = uTime * (0.1 + aSpeed) + aPhase;
    float c = cos(angle);
    float s = sin(angle);

    p.xz = mat2(c, -s, s, c) * p.xz;
    p.y += sin(uTime * 0.9 + aPhase + radius * 1.6) * 0.12;

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;

    float size = aSize * uPixelRatio * (230.0 / max(-mv.z, 0.1));
    gl_PointSize = clamp(size, 1.0, 46.0);

    vColor = aColor;
    vFade = uAlpha;
  }
`;

const particleFragment = /* glsl */ `
  varying vec3 vColor;
  varying float vFade;

  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    float alpha = smoothstep(0.5, 0.0, d);
    alpha = pow(alpha, 2.1);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(vColor, alpha * vFade);
  }
`;

function makeParticleMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uAlpha: { value: 1 },
      uPixelRatio: { value: renderer.getPixelRatio() },
    },
    vertexShader: particleVertex,
    fragmentShader: particleFragment,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

function buildPoints(count, fill, material) {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const speeds = new Float32Array(count);
  const phases = new Float32Array(count);
  const temp = new THREE.Vector3();
  const color = new THREE.Color();

  for (let i = 0; i < count; i++) {
    fill(i, count, temp, color);
    positions[i * 3] = temp.x;
    positions[i * 3 + 1] = temp.y;
    positions[i * 3 + 2] = temp.z;
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
    sizes[i] = 0.6 + Math.random() * 1.9;
    speeds[i] = Math.random() * 0.22;
    phases[i] = Math.random() * Math.PI * 2;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
  geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 40);

  return new THREE.Points(geometry, material);
}

/* ===========================================================================
   Scène 1 — Prisme de verre + champ d'éclats (pages 1 et 5)
   =========================================================================== */

const prismGroup = new THREE.Group();

const prismUniforms = {
  uTime: { value: 0 },
  uAlpha: { value: 0 },
  uEnergy: { value: 0 },
  uColorA: { value: new THREE.Color('#3d1789') },
  uColorB: { value: new THREE.Color('#0d809f') },
  uColorRim: { value: new THREE.Color('#bda8ff') },
};

const prismMaterial = new THREE.ShaderMaterial({
  uniforms: prismUniforms,
  transparent: true,
  depthWrite: false,
  side: THREE.FrontSide,
  vertexShader: /* glsl */ `
    uniform float uTime;
    uniform float uEnergy;

    varying vec3 vNormal;
    varying vec3 vView;
    varying float vDisp;
    varying vec3 vPos;

    float wave(vec3 p) {
      return sin(p.x * 1.7 + uTime * 0.7) * 0.11
           + sin(p.y * 2.4 - uTime * 0.9) * 0.085
           + sin(p.z * 3.1 + uTime * 0.55) * 0.06
           + sin((p.x + p.y + p.z) * 1.3 + uTime * 0.6) * 0.045;
    }

    void main() {
      vec3 p = position;
      vec3 n = normalize(normal);
      float d = wave(p);

      p += n * (d * 1.15 + uEnergy * 0.07 * sin(uTime * 2.0));

      vDisp = d;
      vPos = p;

      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      vNormal = normalize(normalMatrix * n);
      vView = -mv.xyz;
      gl_Position = projectionMatrix * mv;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 uColorA;
    uniform vec3 uColorB;
    uniform vec3 uColorRim;
    uniform float uAlpha;
    uniform float uTime;

    varying vec3 vNormal;
    varying vec3 vView;
    varying float vDisp;
    varying vec3 vPos;

    void main() {
      vec3 n = normalize(vNormal);
      vec3 v = normalize(vView);

      float facing = clamp(dot(n, v), 0.0, 1.0);
      float fres = pow(1.0 - facing, 2.0);
      float band = 0.5 + 0.5 * sin(vDisp * 30.0 + uTime * 1.2);
      float sweep = 0.5 + 0.5 * sin(vPos.y * 3.2 - uTime * 1.5);

      vec3 col = mix(uColorA, uColorB, smoothstep(-0.2, 0.2, vDisp));
      col = mix(col, uColorRim, sweep * 0.24);
      col *= 0.72 + band * 0.42;
      col += uColorRim * fres * 1.15;
      col += vec3(0.55, 0.85, 1.0) * pow(facing, 10.0) * 0.22;

      vec3 lightDir = normalize(vec3(0.45, 0.75, 0.55));
      vec3 halfV = normalize(lightDir + v);
      float spec = pow(clamp(dot(n, halfV), 0.0, 1.0), 48.0);
      col += vec3(0.95, 0.92, 1.0) * spec * 1.1;

      float alpha = uAlpha * clamp(0.16 + fres * 0.66 + band * 0.06, 0.0, 0.92);
      gl_FragColor = vec4(col, alpha);
    }
  `,
});

const prismShell = new THREE.Mesh(
  new THREE.IcosahedronGeometry(1.86, narrow() ? 3 : 4),
  prismMaterial
);
prismShell.renderOrder = 2;
prismGroup.add(prismShell);

const prismCore = new THREE.Mesh(
  new THREE.IcosahedronGeometry(0.96, 1),
  new THREE.MeshStandardMaterial({
    color: 0x150a2e,
    emissive: 0x7c3aed,
    emissiveIntensity: 0.95,
    metalness: 1,
    roughness: 0.16,
    envMapIntensity: 2.2,
    flatShading: true,
    transparent: true,
  })
);
prismCore.renderOrder = 1;
prismGroup.add(prismCore);

const prismGlow = new THREE.Mesh(
  new THREE.SphereGeometry(1.16, 32, 32),
  new THREE.MeshBasicMaterial({
          color: new THREE.Color().setRGB(0.42, 0.2, 1.05),
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
);
prismGroup.add(prismGlow);

const prismCage = new THREE.LineSegments(
  new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(2.08, 2)),
  new THREE.LineBasicMaterial({
    color: 0xa78bfa,
    transparent: true,
    opacity: 0.18,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
);
prismGroup.add(prismCage);

const prismHalo = halo(new THREE.Color().setRGB(0.42, 0.26, 0.92), 3.5, 0.28);
prismHalo.position.z = -2.4;
prismGroup.add(prismHalo);

/* Anneaux orbitaux --------------------------------------------------------- */

const prismRings = [];
[
  { r: 2.45, tube: 0.0075, tilt: [1.15, 0, 0.35], color: 0xc4b5fd, speed: 0.26 },
  { r: 2.82, tube: 0.006, tilt: [0.4, 0.9, 0.1], color: 0x5eead4, speed: -0.19 },
  { r: 3.25, tube: 0.005, tilt: [1.6, 0.3, 0.8], color: 0x93c5fd, speed: 0.15 },
].forEach((ring) => {
  const mesh = new THREE.Mesh(
    new THREE.TorusGeometry(ring.r, ring.tube, 6, 220),
    new THREE.MeshBasicMaterial({
      color: ring.color,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  mesh.rotation.set(...ring.tilt);
  mesh.userData.speed = ring.speed;
  prismGroup.add(mesh);
  prismRings.push(mesh);
});

/* Étincelles en orbite ----------------------------------------------------- */

const prismSparks = [];
for (let i = 0; i < 4; i++) {
  const spark = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: discTexture,
      color: i % 2 ? 0x5eead4 : 0xe2d7ff,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  spark.scale.setScalar(0.3);
  spark.userData = {
    radius: 2.3 + i * 0.36,
    speed: 0.3 + i * 0.1,
    offset: i * 1.9,
    height: 0.7 + i * 0.16,
  };
  prismGroup.add(spark);
  prismSparks.push(spark);
}

/* --- Champ d'éclats (repoussés par le curseur) ---------------------------- */

const shardGroup = new THREE.Group();
prismGroup.add(shardGroup);

const shardGeometry = new THREE.OctahedronGeometry(0.13, 0);
const shardPalette = [0xc4b5fd, 0xf0abfc, 0x5eead4, 0xa5b4fc];
const shardMaterials = shardPalette.map(
  (color) =>
    new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.42,
      metalness: 0.85,
      roughness: 0.18,
      envMapIntensity: 1.9,
      flatShading: true,
      transparent: true,
    })
);

const SHARDS = narrow() ? 14 : 22;
const shards = [];

function reseedShard(shard) {
  const radius = 2.25 + Math.random() * 1.35;
  const theta = Math.random() * Math.PI * 2;
  const phi = Math.acos(2 * Math.random() - 1);

  shard.base.set(
    radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi) * 0.84,
    radius * Math.sin(phi) * Math.sin(theta)
  );
  shard.phase = Math.random() * Math.PI * 2;
}

for (let i = 0; i < SHARDS; i++) {
  const mesh = new THREE.Mesh(shardGeometry, shardMaterials[i % shardMaterials.length]);
  const size = 0.55 + Math.random() * 1.15;
  mesh.scale.setScalar(size);

  const shard = {
    mesh,
    base: new THREE.Vector3(),
    repel: new THREE.Vector2(),
    repelTarget: new THREE.Vector2(),
    phase: Math.random() * Math.PI * 2,
    speed: 0.5 + Math.random() * 0.9,
    size,
    spinA: (Math.random() - 0.5) * 0.9,
    spinB: (Math.random() - 0.5) * 1.1,
  };

  reseedShard(shard);
  mesh.position.copy(shard.base);
  shardGroup.add(mesh);
  shards.push(shard);
}

scene.add(prismGroup);
prepare(prismGroup, 'prism');

/* ===========================================================================
   Scène 2 — grille réactive
   =========================================================================== */

const gridGroup = prepare(new THREE.Group(), 'grid');
gridGroup.rotation.set(-0.42, 0.24, 0);
gridGroup.position.z = -0.4;

const cellGeometry = new THREE.BoxGeometry(0.3, 0.3, 0.3);
const cellMaterials = [
  new THREE.MeshStandardMaterial({
    color: 0x2a1758,
    emissive: 0x7c3aed,
    emissiveIntensity: 1.05,
    metalness: 0.7,
    roughness: 0.24,
    envMapIntensity: 1.4,
  }),
  new THREE.MeshStandardMaterial({
    color: 0x0a3a48,
    emissive: 0x0891b2,
    emissiveIntensity: 1,
    metalness: 0.7,
    roughness: 0.24,
    envMapIntensity: 1.4,
  }),
];

const cells = [];
const GRID = 8;
const SPACING = 0.48;

for (let x = 0; x < GRID; x++) {
  for (let z = 0; z < GRID; z++) {
    const cell = new THREE.Mesh(cellGeometry, cellMaterials[(x + z) % 2]);
    const px = (x - (GRID - 1) / 2) * SPACING;
    const pz = (z - (GRID - 1) / 2) * SPACING;
    cell.position.set(px, 0, pz);
    cell.userData.base = { x: px, z: pz };
    gridGroup.add(cell);
    cells.push(cell);
  }
}

const gridFrame = new THREE.LineSegments(
  new THREE.EdgesGeometry(new THREE.PlaneGeometry(GRID * SPACING + 1, GRID * SPACING + 1)),
  new THREE.LineBasicMaterial({ color: 0x8b7cf5, transparent: true, opacity: 0.3, depthWrite: false })
);
gridFrame.rotation.x = -Math.PI / 2;
gridFrame.position.y = -1.1;
gridGroup.add(gridFrame);

const gridHalo = halo(new THREE.Color().setRGB(0.45, 0.3, 1), 8, 0.5);
gridHalo.position.set(0, -0.6, -1.5);
gridGroup.add(gridHalo);

scene.add(gridGroup);

/* ===========================================================================
   Scène 3 — nœud métallique
   =========================================================================== */

const knotGroup = prepare(new THREE.Group(), 'knot');

const knot = new THREE.Mesh(
  new THREE.TorusKnotGeometry(1.02, 0.3, 260, 30),
  new THREE.MeshStandardMaterial({
    color: 0x3d1a7d,
    emissive: 0x5b21b6,
    emissiveIntensity: 0.55,
    metalness: 1,
    roughness: 0.14,
    envMapIntensity: 1.8,
  })
);
knot.rotation.x = 0.5;
knotGroup.add(knot);

const knotWire = new THREE.LineSegments(
  new THREE.WireframeGeometry(new THREE.TorusKnotGeometry(1.36, 0.4, 80, 10)),
  new THREE.LineBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 0.16, depthWrite: false })
);
knotWire.rotation.x = 0.5;
knotGroup.add(knotWire);

const knotHalo = halo(new THREE.Color().setRGB(0.5, 0.32, 1), 7.5, 0.45);
knotHalo.position.z = -2;
knotGroup.add(knotHalo);

const knotRings = [];
for (let i = 0; i < 2; i++) {
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(2.05 + i * 0.42, 0.006, 6, 200),
    new THREE.MeshBasicMaterial({
      color: i === 0 ? 0x5eead4 : 0xc4b5fd,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  ring.rotation.set(Math.PI / 2 + i * 0.4, i * 0.5, 0);
  ring.userData.speed = 0.16 + i * 0.1;
  knotGroup.add(ring);
  knotRings.push(ring);
}

const orbitBeads = [];
for (let i = 0; i < 3; i++) {
  const bead = new THREE.Mesh(
    new THREE.SphereGeometry(0.045, 14, 14),
    new THREE.MeshBasicMaterial({ color: i === 1 ? 0x5eead4 : 0xe9d5ff })
  );
  bead.userData = { radius: 2.35 + i * 0.38, speed: 0.3 + i * 0.14, offset: i * 2.4 };
  knotGroup.add(bead);
  orbitBeads.push(bead);
}

scene.add(knotGroup);

/* ===========================================================================
   Scène 4 — vortex de particules
   =========================================================================== */

const vortexGroup = prepare(new THREE.Group(), 'vortex');
const vortexMaterial = makeParticleMaterial();

const violet = new THREE.Color().setRGB(0.52, 0.36, 1);
const cyan = new THREE.Color().setRGB(0.2, 0.85, 0.95);
const ice = new THREE.Color().setRGB(0.92, 0.9, 1);

const vortexPoints = buildPoints(
  narrow() ? 900 : 1600,
  (i, count, position, color) => {
    const t = i / count;
    const angle = t * Math.PI * 16 + Math.random() * 0.4;
    const radius = 0.45 + t * 3.3;
    const spread = (Math.random() - 0.5) * 0.32;

    position.set(
      Math.cos(angle) * radius + spread,
      Math.sin(angle * 0.55) * 0.8 + (Math.random() - 0.5) * 0.5,
      Math.sin(angle) * radius * 0.74 + spread
    );

    const source = i % 11 === 0 ? ice : i % 3 === 0 ? cyan : violet;
    color.copy(source).multiplyScalar(0.45 + Math.random() * 0.7);
  },
  vortexMaterial
);
vortexGroup.add(vortexPoints);

const vortexCore = new THREE.Mesh(
  new THREE.SphereGeometry(0.17, 24, 24),
  new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(1.4, 1.3, 1.6) })
);
vortexGroup.add(vortexCore);

const vortexGlow = halo(new THREE.Color().setRGB(0.55, 0.45, 1), 5, 0.8);
vortexGroup.add(vortexGlow);

const vortexRing = new THREE.Mesh(
  new THREE.TorusGeometry(2.1, 0.008, 6, 220),
  new THREE.MeshBasicMaterial({
    color: 0x7dd3fc,
    transparent: true,
    opacity: 0.38,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  })
);
vortexRing.rotation.x = Math.PI / 2.2;
vortexGroup.add(vortexRing);

scene.add(vortexGroup);

/* ===========================================================================
   Poussière ambiante
   =========================================================================== */

const dustMaterial = makeParticleMaterial();
const dust = buildPoints(
  narrow() ? 320 : 520,
  (i, count, position, color) => {
    const radius = 6 + Math.random() * 9;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    position.set(
      radius * Math.sin(phi) * Math.cos(theta),
      radius * Math.cos(phi) * 0.75,
      radius * Math.sin(phi) * Math.sin(theta) - 3
    );
    color.copy(violet).lerp(new THREE.Color().setRGB(0.5, 0.9, 1), Math.random() * 0.6).multiplyScalar(0.8);
  },
  dustMaterial
);
dustMaterial.uniforms.uAlpha.value = 0.7;
scene.add(dust);

/* ===========================================================================
   Bulles qui montent (GPU, sans allocation)
   =========================================================================== */

const bubbleMaterial = new THREE.ShaderMaterial({
  uniforms: {
    uTime: { value: 0 },
    uAlpha: { value: 0.85 },
    uPixelRatio: { value: renderer.getPixelRatio() },
  },
  vertexShader: /* glsl */ `
    uniform float uTime;
    uniform float uAlpha;
    uniform float uPixelRatio;

    attribute float aSize;
    attribute float aSpeed;
    attribute float aPhase;

    varying float vFade;

    void main() {
      vec3 p = position;
      float span = 13.0;

      p.y = mod(p.y + uTime * aSpeed + aPhase * span, span) - span * 0.5;
      p.x += sin(uTime * 0.5 + aPhase * 8.0) * 0.22;
      p.z += cos(uTime * 0.42 + aPhase * 6.0) * 0.18;

      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mv;
      gl_PointSize = clamp(aSize * uPixelRatio * (300.0 / max(-mv.z, 0.1)), 1.0, 70.0);

      vFade = uAlpha * (0.22 + 0.78 * smoothstep(6.0, -2.0, p.y));
    }
  `,
  fragmentShader: /* glsl */ `
    varying float vFade;

    void main() {
      float d = length(gl_PointCoord - 0.5);
      float ring = (1.0 - smoothstep(0.44, 0.5, d)) * smoothstep(0.3, 0.4, d);
      float body = (1.0 - smoothstep(0.0, 0.46, d)) * 0.16;
      float alpha = (ring * 0.9 + body) * vFade;
      if (alpha < 0.004) discard;
      gl_FragColor = vec4(vec3(0.72, 0.85, 1.0), alpha);
    }
  `,
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
});

const BUBBLES = narrow() ? 70 : 120;
const bubbleGeometry = new THREE.BufferGeometry();
{
  const positions = new Float32Array(BUBBLES * 3);
  const sizes = new Float32Array(BUBBLES);
  const speeds = new Float32Array(BUBBLES);
  const phases = new Float32Array(BUBBLES);

  for (let i = 0; i < BUBBLES; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 13;
    positions[i * 3 + 1] = (Math.random() - 0.5) * 13;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 8 - 1.5;
    sizes[i] = 0.1 + Math.random() * 0.32;
    speeds[i] = 0.22 + Math.random() * 0.5;
    phases[i] = Math.random();
  }

  bubbleGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  bubbleGeometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  bubbleGeometry.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
  bubbleGeometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  bubbleGeometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 40);
}

const bubbles = new THREE.Points(bubbleGeometry, bubbleMaterial);
bubbles.frustumCulled = false;
scene.add(bubbles);

/* ===========================================================================
   Post-processing
   =========================================================================== */

const composer = new EffectComposer(renderer);
composer.setSize(window.innerWidth, window.innerHeight);
composer.addPass(new RenderPass(scene, camera));

/* Trois profils de rendu. Le bloom est calculé à résolution réduite : c'est
   ce qui coûte le plus cher en fill rate, et l'écart visuel est minime.
   `pixels` plafonne le nombre de pixels réellement dessinés : un écran 4K
   n'a pas besoin de 8 millions de pixels pour une scène qui bouge. */
const qualityTiers = [
  { id: 'perf', label: 'Performance', pixelRatio: 1, bloom: 0.55, bloomScale: 0.34, pixels: 2.1e6 },
  { id: 'balanced', label: 'Équilibré', pixelRatio: 1.4, bloom: 0.7, bloomScale: 0.48, pixels: 3.7e6 },
  { id: 'high', label: 'Haute', pixelRatio: 2, bloom: 0.82, bloomScale: 0.6, pixels: 6e6 },
];

/* --- Détection de la machine --------------------------------------------
   Le profil de départ est choisi d'après le matériel, puis la boucle de
   rendu le corrige dans les deux sens. Ce n'est donc qu'un point de départ.
   `deviceMemory` manque sur Safari et Firefox : on ne conclut jamais d'une
   information absente, on reste alors sur le profil du milieu. */

const gpuName = (() => {
  try {
    const gl = renderer.getContext();
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    return String(debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : '').toLowerCase();
  } catch {
    return '';
  }
})();

const softwareGpu = /swiftshader|llvmpipe|softpipe|software rasterizer|microsoft basic|mesa offscreen/.test(gpuName);
const memoryGb = Number(navigator.deviceMemory) || 0;
const cores = Number(navigator.hardwareConcurrency) || 0;

function initialQuality() {
  if (softwareGpu || reduceMotion) return 0;
  if (narrow() || window.innerWidth < window.innerHeight) return 0;
  if ((memoryGb > 0 && memoryGb <= 4) || (cores > 0 && cores <= 4)) return 0;
  if (memoryGb >= 8 && cores >= 8) return 2;
  return 1;
}

let qualityIndex = initialQuality();
let bloomBase = qualityTiers[qualityIndex].bloom;
let autoQuality = true;
let qualityCeiling = qualityTiers.length - 1;
let smoothWindows = 0;

const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  bloomBase,
  0.7,
  0.68
);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

function applyQuality() {
  const tier = qualityTiers[qualityIndex];
  const width = window.innerWidth;
  const height = window.innerHeight;
  const budget = Math.sqrt(tier.pixels / Math.max(width * height, 1));
  const ratio = Math.min(window.devicePixelRatio || 1, tier.pixelRatio, Math.max(budget, 0.72));

  html.dataset.quality = tier.id;

  renderer.setPixelRatio(ratio);
  renderer.setSize(width, height, false);

  composer.setPixelRatio(ratio);
  composer.setSize(width, height);
  bloomPass.setSize(width * tier.bloomScale, height * tier.bloomScale);

  bloomBase = tier.bloom;

  particleMaterials.forEach((material) => {
    material.uniforms.uPixelRatio.value = ratio;
  });
  bubbleMaterial.uniforms.uPixelRatio.value = ratio;
}

function setQuality(index) {
  const next = Math.min(Math.max(index, 0), qualityTiers.length - 1);
  if (next === qualityIndex) return;
  qualityIndex = next;
  autoQuality = false;
  applyQuality();
}

/* ===========================================================================
   Mise en scène : un « plan » 3D par page
   =========================================================================== */

const isPortrait = () => window.innerWidth / window.innerHeight < 1.05;

const acts = [
  { key: 'prism', pos: [2.3, 0.05, 0.15], scale: 0.88, cam: [0, 0, 7.05], fov: 42 },
  { key: 'grid', pos: [0, -1.05, -0.7], scale: 1.08, cam: [0, 0.35, 8.1], fov: 48 },
  { key: 'knot', pos: [1.9, 0.04, 0], scale: 1, cam: [-0.1, 0, 6.9], fov: 45 },
  { key: 'vortex', pos: [0, 0, -0.9], scale: 1.3, cam: [0, 0, 8.4], fov: 47 },
  { key: 'grid', pos: [0, -2.15, -1.4], scale: 0.9, cam: [0, 0.15, 8.9], fov: 50 },
  { key: 'prism', pos: [0, 0, -0.4], scale: 1.12, cam: [0, 0, 6.5], fov: 42 },
];

function actTransform(act) {
  if (isPortrait()) {
    const centered = act.key === 'vortex' || act.key === 'grid' || act.pos[0] === 0;
    const height = act.key === 'grid' ? -0.4 : centered ? 0.55 : 1.35;
    return {
      pos: new THREE.Vector3(0, height, act.pos[2]),
      scale: act.scale * (centered ? 0.9 : 0.7),
      cam: new THREE.Vector3(act.cam[0], act.cam[1], act.cam[2] + 1.8),
      fov: 54,
    };
  }
  /* Garde-fou : sur un écran étroit, on rapproche la pièce du centre pour
     qu'elle reste entièrement cadrée à droite du texte. */
  const halfWidth = Math.tan((act.fov * DEG) / 2) * act.cam[2] * camera.aspect;
  const maxX = Math.max(0.9, halfWidth - 1.92 * act.scale);

  return {
    pos: new THREE.Vector3(Math.min(act.pos[0], maxX), act.pos[1], act.pos[2]),
    scale: act.scale,
    cam: new THREE.Vector3(...act.cam),
    fov: act.fov,
  };
}

/* ===========================================================================
   Chorégraphie : implosion → rotation 720° → explosion
   =========================================================================== */

const BURST_IN = 0.3;
const BURST_OUT = 0.85;

const easeInQuad = (t) => t * t;
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeOutBack = (t) => {
  const c1 = 2.2;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};

const burst = { active: true, t: BURST_IN + 0.001, v: 1, spin: 360, reseeded: false };

function triggerBurst() {
  if (reduceMotion) return;
  burst.active = true;
  burst.t = 0;
  burst.reseeded = false;
}

/* ===========================================================================
   Interface : navigation entre les pages
   =========================================================================== */

const panels = Array.from(document.querySelectorAll('.panel'));
const dots = Array.from(document.querySelectorAll('.dot'));
const sceneChips = Array.from(document.querySelectorAll('.scene-chip'));
const currentEl = document.querySelector('#current');
const labelEl = document.querySelector('#hud-label');
const progressEl = document.querySelector('#progress');
const yearEl = document.querySelector('#year');

if (yearEl) yearEl.textContent = String(new Date().getFullYear());

let activeIndex = 0;
let lastSceneKey = 'prism';

const countFormat = (decimals) =>
  new Intl.NumberFormat('fr-FR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

function animateStats(panel) {
  panel.querySelectorAll('[data-count]').forEach((el) => {
    if (el.dataset.done) return;
    el.dataset.done = '1';

    const target = Number(el.dataset.count);
    const decimals = Number(el.dataset.decimals || 0);
    const suffix = el.dataset.suffix || '';
    const format = countFormat(decimals);
    const start = performance.now();
    const duration = 1500;

    const step = (now) => {
      const progress = Math.min((now - start) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      el.textContent = format.format(target * eased) + suffix;
      if (progress < 1) requestAnimationFrame(step);
    };

    requestAnimationFrame(step);
  });
}

function setActive(index) {
  const clamped = Math.min(Math.max(index, 0), panels.length - 1);
  if (clamped === activeIndex && panels[clamped].classList.contains('is-active')) return;

  activeIndex = clamped;
  panels.forEach((panel, i) => panel.classList.toggle('is-active', i === clamped));
  dots.forEach((dot, i) => {
    dot.classList.toggle('is-active', i === clamped);
    if (i === clamped) dot.setAttribute('aria-current', 'true');
    else dot.removeAttribute('aria-current');
  });
  sceneChips.forEach((chip, i) => {
    const on = i === clamped && clamped < sceneChips.length;
    chip.classList.toggle('is-active', on);
    chip.setAttribute('aria-pressed', String(on));
  });

  if (currentEl) currentEl.textContent = String(clamped + 1).padStart(2, '0');
  if (labelEl) labelEl.textContent = panels[clamped].dataset.label || '';

  const key = acts[clamped].key;
  fadeGroups.forEach((group) => {
    if (group.userData.key === key) group.userData.kick = 1;
  });

  if (key !== lastSceneKey) {
    lastSceneKey = key;
    triggerBurst();
  }

  animateStats(panels[clamped]);
}

/* Les positions des panneaux sont mesurées une seule fois : lire offsetTop
   à chaque événement de scroll force un recalcul de mise en page. */
let panelTops = [];
let pageScrollMax = 1;

function measurePanels() {
  panelTops = panels.map((panel) => panel.offsetTop + panel.offsetHeight / 2);
  pageScrollMax = Math.max(document.documentElement.scrollHeight - window.innerHeight, 1);
}

function readScroll() {
  const scrollTop = window.scrollY;

  if (progressEl) {
    progressEl.style.transform = `scaleX(${Math.min(scrollTop / pageScrollMax, 1)})`;
  }

  const center = scrollTop + window.innerHeight / 2;
  let closest = 0;
  let best = Infinity;

  for (let i = 0; i < panelTops.length; i++) {
    const distance = Math.abs(panelTops[i] - center);
    if (distance < best) {
      best = distance;
      closest = i;
    }
  }

  setActive(closest);
}

function goTo(index, smooth = true) {
  const clamped = Math.min(Math.max(index, 0), panels.length - 1);
  const behavior = smooth && !reduceMotion ? 'smooth' : 'auto';
  panels[clamped].scrollIntoView({ behavior, block: 'start' });
}

dots.forEach((dot) => {
  dot.addEventListener('click', () => goTo(Number(dot.dataset.index)));
});

sceneChips.forEach((chip) => {
  chip.addEventListener('click', () => {
    const index = Number(chip.dataset.scene);
    triggerBurst();
    goTo(index);
  });
});

/* --- Palette de commandes (⌘K / Ctrl+K) ---------------------------------- */

const palette = initCommandPalette({
  getCheckedId: () => `q-${qualityTiers[qualityIndex].id}`,
  commands: [
    { id: 'go-0', label: 'Introduction', hint: 'Page 01', group: 'Sections', keywords: 'accueil hero début haut', run: () => goTo(0) },
    { id: 'go-1', label: 'Fonctionnalités', hint: 'Page 02', group: 'Sections', keywords: 'features cartes modules', run: () => goTo(1) },
    { id: 'go-2', label: 'Le studio', hint: 'Page 03', group: 'Sections', keywords: 'scène rendu matière', run: () => goTo(2) },
    { id: 'go-3', label: 'Avis clients', hint: 'Page 04', group: 'Sections', keywords: 'témoignage chiffres', run: () => goTo(3) },
    { id: 'go-4', label: 'Tarifs', hint: 'Page 05', group: 'Sections', keywords: 'prix offres abonnement plans tarif', run: () => goTo(4) },
    { id: 'go-5', label: 'Commencer', hint: 'Page 06', group: 'Sections', keywords: 'essayer compte cta', run: () => goTo(5) },
    { id: 'q-perf', label: 'Qualité : performance', hint: 'Rendu léger', group: 'Rendu 3D', keywords: 'batterie mobile faible lent', run: () => setQuality(0) },
    { id: 'q-balanced', label: 'Qualité : équilibré', hint: 'Selon la machine', group: 'Rendu 3D', keywords: 'normal auto', run: () => setQuality(1) },
    { id: 'q-high', label: 'Qualité : haute', hint: 'Écrans rapides', group: 'Rendu 3D', keywords: 'maximum netteté bloom', run: () => setQuality(2) },
  ],
});

/* --- Tarifs : bascule mensuel / annuel ----------------------------------- */

const billingOptions = Array.from(document.querySelectorAll('[data-billing]'));
const priceAmounts = Array.from(document.querySelectorAll('.plan__amount'));

billingOptions.forEach((option) => {
  option.addEventListener('click', () => {
    const period = option.dataset.billing === 'year' ? 'year' : 'month';

    billingOptions.forEach((other) => {
      const isActive = other === option;
      other.classList.toggle('is-active', isActive);
      other.setAttribute('aria-pressed', String(isActive));
    });

    priceAmounts.forEach((amount) => {
      amount.textContent = `${amount.dataset[period]} €`;
      amount.classList.remove('is-bump');
      void amount.offsetWidth;
      amount.classList.add('is-bump');
    });
  });
});

window.addEventListener(
  'keydown',
  (event) => {
    if (palette.isOpen()) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;

    /* Ne pas detourner les touches des contrôles natifs (boutons, liens). */
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('button, a, input, textarea, select, [contenteditable="true"]')) return;

    const next = ['ArrowDown', 'PageDown', 'ArrowRight', ' '].includes(event.key);
    const prev = ['ArrowUp', 'PageUp', 'ArrowLeft'].includes(event.key);
    const jumpEnd = event.key === 'End';
    const jumpStart = event.key === 'Home';

    if (!next && !prev && !jumpEnd && !jumpStart) return;

    event.preventDefault();
    if (jumpEnd) return goTo(panels.length - 1);
    if (jumpStart) return goTo(0);
    goTo(activeIndex + (next ? 1 : -1));
  },
  { passive: false }
);

let lastScrollY = window.scrollY;
let scrollEnergy = 0;

window.addEventListener(
  'scroll',
  () => {
    const y = window.scrollY;
    scrollEnergy = Math.min(Math.abs(y - lastScrollY) / 55, 1);
    lastScrollY = y;
    readScroll();
  },
  { passive: true }
);

measurePanels();
readScroll();
setActive(0);
animateStats(panels[0]);

/* Les polices web peuvent décaler la mise en page une fois chargées. */
document.fonts?.ready.then(() => {
  measurePanels();
  readScroll();
});
window.addEventListener('load', () => {
  measurePanels();
  readScroll();
});

/* --- Micro-interactions --------------------------------------------------- */

const cursorGlow = document.querySelector('#cursor-glow');
const pointerPx = { x: window.innerWidth / 2, y: window.innerHeight / 2 };

if (cursorGlow && !isTouch) {
  window.addEventListener(
    'pointermove',
    (event) => {
      cursorGlow.style.transform = `translate3d(${event.clientX}px, ${event.clientY}px, 0)`;
    },
    { passive: true }
  );
}

if (!isTouch && !reduceMotion) {
  document.querySelectorAll('.card').forEach((card) => {
    card.addEventListener('pointermove', (event) => {
      const rect = card.getBoundingClientRect();
      const px = (event.clientX - rect.left) / rect.width - 0.5;
      const py = (event.clientY - rect.top) / rect.height - 0.5;
      card.style.transform = `perspective(760px) rotateX(${(-py * 6).toFixed(2)}deg) rotateY(${(px * 7).toFixed(2)}deg) translateY(-4px)`;
      card.style.setProperty('--gx', `${((px + 0.5) * 100).toFixed(1)}%`);
      card.style.setProperty('--gy', `${((py + 0.5) * 100).toFixed(1)}%`);
    });
    card.addEventListener('pointerleave', () => {
      card.style.transform = '';
    });
  });
}

/* ===========================================================================
   Loader
   =========================================================================== */

const loaderBar = document.querySelector('#loader-bar');
const loaderPct = document.querySelector('#loader-pct');
let loadProgress = 0;
let sceneReady = false;
let loadDone = false;

function reveal() {
  if (loadDone) return;
  loadDone = true;
  html.classList.remove('is-loading');
  html.classList.add('is-ready');
  document.body.classList.add('is-ready');
  window.setTimeout(() => loaderEl?.remove(), 1100);
}

function paintLoader() {
  if (loaderBar) loaderBar.style.width = `${loadProgress.toFixed(1)}%`;
  if (loaderPct) loaderPct.textContent = String(Math.round(loadProgress));
}

const loaderStart = performance.now();
const loaderTick = window.setInterval(() => {
  if (loadDone) return;

  const seconds = (performance.now() - loaderStart) / 1000;
  const target = sceneReady ? 100 : Math.min(92, seconds * 65);
  loadProgress = Math.max(loadProgress, target);
  paintLoader();

  if (loadProgress >= 100) {
    window.clearInterval(loaderTick);
    window.setTimeout(reveal, 180);
  }
}, 40);

setTimeout(reveal, 6000);

/* ===========================================================================
   Pointeur + boucle d'animation
   =========================================================================== */

const pointer = { x: 0, y: 0 };
const smooth = { x: 0, y: 0 };

window.addEventListener(
  'pointermove',
  (event) => {
    pointer.x = (event.clientX / window.innerWidth) * 2 - 1;
    pointer.y = (event.clientY / window.innerHeight) * 2 - 1;
    pointerPx.x = event.clientX;
    pointerPx.y = event.clientY;
  },
  { passive: true }
);

const cameraTarget = new THREE.Vector3(0, 0, 7);
const groupTarget = new THREE.Vector3();
const worldPos = new THREE.Vector3();
const projected = new THREE.Vector3();
let desiredFov = 42;
let elapsed = 0;
let last = performance.now();
let started = false;
let lastRepel = 0;
let lastFov = camera.fov;
let fpsFrames = 0;
let fpsTime = 0;

const particleMaterials = [vortexMaterial, dustMaterial];

let resizeRaf = 0;

function resize() {
  const width = window.innerWidth;
  const height = window.innerHeight;

  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  lastFov = camera.fov;

  applyQuality();
  measurePanels();
  readScroll();
}

/* Le redimensionnement d'un mobile déclenche des rafales d'événements :
   on les regroupe sur une seule frame. */
function requestResize() {
  if (resizeRaf) return;
  resizeRaf = window.requestAnimationFrame(() => {
    resizeRaf = 0;
    resize();
  });
}

resize();
window.addEventListener('resize', requestResize);

function frame(now) {
  requestAnimationFrame(frame);

  const rawDt = Math.max((now - last) / 1000, 0);
  const dt = Math.min(rawDt, 0.05);
  last = now;

  if (!started) {
    started = true;
    sceneReady = true;
    measurePanels();
  }

  /* Qualité automatique : le profil suit la machine dans les deux sens.
     Mesure par fenêtres de ~2,2 s : on descend dès que ça rame, on remonte
     après deux fenêtres franchement fluides (≈ 4,4 s). */
  if (sceneReady && autoQuality && elapsed > 2.5) {
    if (rawDt > 0.25) {
      /* Reprise d'onglet ou micro-blocage : on jette la mesure au lieu de
         la prendre pour une machine lente. */
      fpsFrames = 0;
      fpsTime = 0;
      smoothWindows = 0;
    } else {
      fpsFrames += 1;
      fpsTime += rawDt;

      if (fpsTime > 2.2) {
        const fps = fpsFrames / fpsTime;
        fpsFrames = 0;
        fpsTime = 0;

        if (fps < 46) {
          smoothWindows = 0;
          if (qualityIndex > 0) {
            /* Une montée qui ne tient pas abaisse le plafond : plus de
               va-et-vient entre deux profils sur une machine limite. */
            if (qualityCeiling === qualityIndex) qualityCeiling = qualityIndex - 1;
            qualityIndex -= 1;
            applyQuality();
          }
        } else if (fps > 57 && qualityIndex < qualityCeiling) {
          smoothWindows += 1;
          if (smoothWindows >= 2) {
            smoothWindows = 0;
            qualityIndex += 1;
            applyQuality();
          }
        } else {
          smoothWindows = 0;
        }
      }
    }
  }

  elapsed += reduceMotion ? dt * 0.25 : dt;
  const time = elapsed;

  scrollEnergy = damp(scrollEnergy, 0, 3.2, dt);
  smooth.x = damp(smooth.x, pointer.x, 3.4, dt);
  smooth.y = damp(smooth.y, pointer.y, 3.4, dt);

  const act = acts[activeIndex];
  const transform = actTransform(act);

  cameraTarget.copy(transform.cam);
  desiredFov = transform.fov;

  /* Chorégraphie */
  if (burst.active) {
    burst.t += dt;

    if (burst.t < BURST_IN) {
      burst.v = easeInQuad(burst.t / BURST_IN);
      burst.spin = 360 * burst.v;
    } else {
      if (!burst.reseeded) {
        shards.forEach(reseedShard);
        burst.reseeded = true;
      }

      const p = clamp((burst.t - BURST_IN) / BURST_OUT, 0, 1);
      burst.v = 1 - easeOutBack(p);
      burst.spin = 360 + 360 * easeOutCubic(p);

      if (p >= 1) {
        burst.active = false;
        burst.v = 0;
        burst.spin = 0;
      }
    }
  }

  fadeGroups.forEach((group) => {
    const isActive = group.userData.key === act.key;
    const target = isActive ? 1 : 0;
    group.userData.fade = damp(group.userData.fade, target, isActive ? 4.2 : 3, dt);
    group.userData.kick = Math.max(0, group.userData.kick - dt * 1.6);
    applyFade(group, group.userData.fade);

    if (!isActive) return;

    const kick = group.userData.kick;
    groupTarget.copy(transform.pos);
    groupTarget.x += smooth.x * 0.28;
    groupTarget.y += Math.sin(time * 0.8) * 0.06 + smooth.y * -0.16;

    group.position.lerp(groupTarget, 1 - Math.exp(-3.4 * dt));
    group.scale.setScalar(damp(group.scale.x, transform.scale * (1 + kick * 0.14), 3.6, dt));
  });

  /* Prisme + éclats — animés seulement quand cette scène est visible */
  if (prismGroup.visible) {
    prismUniforms.uTime.value = time;
    prismUniforms.uEnergy.value = scrollEnergy + Math.max(burst.v, 0) * 0.9;

    prismGroup.rotation.y = smooth.x * 0.3 + burst.spin * 0.5 * DEG;
    prismGroup.rotation.z = smooth.y * -0.1 + Math.max(burst.v, 0) * 0.12;

    prismShell.rotation.y = time * 0.14;
    prismShell.rotation.x = Math.sin(time * 0.2) * 0.12;

    prismCore.rotation.y = -time * 0.42;
    prismCore.rotation.x = time * 0.22;
    prismCore.scale.setScalar(1 + Math.sin(time * 1.6) * 0.06 + Math.max(burst.v, 0) * 0.12);

    prismGlow.material.opacity = 0.13 + Math.sin(time * 1.2) * 0.04 + Math.max(burst.v, 0) * 0.2;
    prismCage.rotation.y = -time * 0.1;
    prismCage.rotation.z = Math.sin(time * 0.3) * 0.2;

    prismRings.forEach((ring, i) => {
      ring.rotation.z += ring.userData.speed * dt * (1 + scrollEnergy * 2.5);
      ring.rotation.x = 1.15 + Math.sin(time * 0.24 + i) * 0.18;
    });

    prismSparks.forEach((spark) => {
      const { radius, speed, offset, height } = spark.userData;
      const angle = time * (speed + scrollEnergy * 0.8) + offset;
      spark.position.set(
        Math.cos(angle) * radius,
        Math.sin(angle * 1.3) * height,
        Math.sin(angle) * radius
      );
    });

    /* Éclats : flottement + répulsion du curseur + chorégraphie */
    const burstFill = Math.max(0, 1 - burst.v);

    /* La projection écran de chaque éclat est coûteuse : on la rafraîchit
       à ~30 Hz au lieu de 60, et jamais au repos du pointeur. */
    const repelDue = !isTouch && time - lastRepel > 0.033;
    if (repelDue) lastRepel = time;

    shards.forEach((shard) => {
      const mesh = shard.mesh;

      if (repelDue) {
        mesh.getWorldPosition(worldPos);
        projected.copy(worldPos).project(camera);

        const sx = (projected.x * 0.5 + 0.5) * window.innerWidth;
        const sy = (-projected.y * 0.5 + 0.5) * window.innerHeight;
        const dx = pointerPx.x - sx;
        const dy = pointerPx.y - sy;
        const dist = Math.hypot(dx, dy) || 1;
        const force = dist < 340 ? (340 - dist) / 340 : 0;
        const strength = force * force * 1.5;

        shard.repelTarget.set((-dx / dist) * strength, (dy / dist) * strength);
      }

      shard.repel.lerp(shard.repelTarget, 1 - Math.exp(-7 * dt));

      const bob = Math.sin(time * shard.speed + shard.phase);
      const sway = Math.cos(time * shard.speed * 0.6 + shard.phase);

      mesh.position.set(
        (shard.base.x + shard.repel.x + sway * 0.16) * burstFill,
        (shard.base.y + shard.repel.y + bob * 0.22) * burstFill,
        shard.base.z * burstFill
      );

      mesh.scale.setScalar(shard.size * (0.05 + burstFill * 0.95) * (1 - Math.min(burst.v, 0.5) * 0.6));
      mesh.rotation.x += dt * shard.spinA;
      mesh.rotation.y += dt * shard.spinB;
    });

    prismHalo.material.opacity =
      prismGroup.userData.fade * (0.26 + Math.sin(time * 0.6) * 0.04 + Math.max(burst.v, 0) * 0.14);
  }

  /* Grille */
  if (gridGroup.visible) {
    cells.forEach((cell) => {
      const { x, z } = cell.userData.base;
      cell.position.y =
        Math.sin(x * 0.9 + time * 0.9) * 0.34 +
        Math.cos(z * 0.8 + time * 0.7) * 0.28 +
        scrollEnergy * 0.25;
      cell.rotation.x = time * 0.2 + x * 0.1;
      cell.rotation.y = time * 0.25 + z * 0.1;
    });
    gridGroup.rotation.y = 0.24 + smooth.x * 0.24;
    gridGroup.rotation.x = -0.42 + smooth.y * 0.1;
    gridHalo.material.opacity = gridGroup.userData.fade * (0.42 + Math.sin(time * 0.9) * 0.08);
  }

  /* Nœud */
  if (knotGroup.visible) {
    knot.rotation.y = time * 0.32 + smooth.x * 0.35 + scrollEnergy * 0.5;
    knot.rotation.z = time * 0.12;
    knotWire.rotation.y = -time * 0.2;
    knotWire.rotation.z = time * 0.08;
    knotWire.material.opacity = 0.14 + scrollEnergy * 0.16;
    knotGroup.rotation.y = smooth.x * 0.12;
    knotGroup.rotation.x = smooth.y * -0.06;
    knotRings.forEach((ring) => {
      ring.rotation.z += ring.userData.speed * dt;
    });

    orbitBeads.forEach((bead) => {
      const { radius, speed, offset } = bead.userData;
      const angle = time * speed + offset;
      bead.position.set(Math.cos(angle) * radius, Math.sin(angle * 0.8) * 0.9, Math.sin(angle) * radius);
    });
  }

  /* Vortex */
  if (vortexGroup.visible) {
    vortexMaterial.uniforms.uTime.value = time * 1.15;
    vortexGroup.rotation.y = time * 0.12 + smooth.x * 0.14;
    vortexGroup.rotation.x = smooth.y * 0.08;
    vortexRing.rotation.z = time * 0.4;
    vortexCore.scale.setScalar(1 + Math.sin(time * 1.7) * 0.1 + scrollEnergy * 0.25);
    vortexGlow.material.opacity = vortexGroup.userData.fade * (0.62 + Math.sin(time * 1.1) * 0.1);
  }

  /* Poussière + bulles */
  dustMaterial.uniforms.uTime.value = time * 0.5;
  dust.rotation.y = time * 0.02;
  bubbleMaterial.uniforms.uTime.value = time;
  bubbles.rotation.y = smooth.x * 0.05;

  /* Flash de bloom synchronisé à la chorégraphie */
  bloomPass.strength = bloomBase + Math.max(burst.v, -0.2) * 0.6;

  /* Caméra */
  cameraTarget.z += Math.sin(time * 0.5) * 0.06 + scrollEnergy * 0.22 + Math.max(burst.v, 0) * 0.3;

  const targetX = cameraTarget.x + smooth.x * 0.45;
  const targetY = cameraTarget.y - smooth.y * 0.32;

  camera.position.x = damp(camera.position.x, targetX, 3.2, dt);
  camera.position.y = damp(camera.position.y, targetY, 3.2, dt);
  camera.position.z = damp(camera.position.z, cameraTarget.z, 3.2, dt);
  camera.fov = damp(camera.fov, desiredFov, 3, dt);
  if (Math.abs(camera.fov - lastFov) > 0.02) {
    camera.updateProjectionMatrix();
    lastFov = camera.fov;
  }
  camera.lookAt(smooth.x * 0.12, -smooth.y * 0.1, 0);

  composer.render();
}

requestAnimationFrame(frame);
