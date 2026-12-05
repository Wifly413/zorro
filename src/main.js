import * as THREE from 'three';
import { buildFox } from './fox.js';
import { buildTerrain, buildForestProps } from './forest.js';
import { rgb, clamp01 } from './voxel.js';
import { createGrade } from './grade.js';

const canvas = document.getElementById('scene');
const html = document.documentElement;
const statusEl = document.getElementById('status');
const fallbackEl = document.getElementById('fallback');
const fallbackFix = document.getElementById('fallback-fix');
const driftBtn = document.getElementById('drift');
const resetBtn = document.getElementById('reset');
const datumEl = document.getElementById('datum');
const smallScreen = window.matchMedia('(max-width: 60rem)');

// the plate fails honestly: a WebGL refusal becomes a panel, never a black rectangle
function failScene(reason) {
  html.classList.add('is-failed');
  if (statusEl) statusEl.hidden = true;
  if (fallbackEl) {
    fallbackEl.hidden = false;
    if (reason === 'lost' && fallbackFix) {
      fallbackFix.textContent = 'The graphics context was lost. Reloading the page brings the scene back.';
    }
  }
  if (driftBtn) driftBtn.disabled = true;
  if (resetBtn) resetBtn.disabled = true;
}

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
} catch (err) {
  failScene('no-context');
  throw err;
}
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.16;
renderer.outputColorSpace = THREE.SRGBColorSpace;

// the finish is optional: a refused render target must not cost the scene
let grade = null;
try {
  grade = createGrade(renderer);
} catch (err) {
  console.warn('Cinematic finish unavailable; drawing the plate directly.', err);
}

const scene = new THREE.Scene();

// ---- sky dome -------------------------------------------------------------
const SUN_DIR = new THREE.Vector3(-0.20, 0.40, 0.89).normalize();
// A cinematic last light: indigo overhead, a rose band, a molten horizon.
const SKY_STOPS = [
  { y: -1.00, h: 0x283150 },
  { y: -0.06, h: 0x5c5173 },
  { y:  0.00, h: 0xd9835a },
  { y:  0.05, h: 0xf5b36d },
  { y:  0.12, h: 0xe08a7c },
  { y:  0.24, h: 0x9a6d97 },
  { y:  0.42, h: 0x4b5590 },
  { y:  0.64, h: 0x263571 },
  { y:  0.84, h: 0x151e4c },
  { y:  1.00, h: 0x0a1130 },
];
const HORIZON = rgb(0xc2a5a6);

function skyColor(dy) {
  for (let i = 0; i < SKY_STOPS.length - 1; i++) {
    const a = SKY_STOPS[i];
    const b = SKY_STOPS[i + 1];
    if (dy <= b.y) {
      const t = clamp01((dy - a.y) / (b.y - a.y));
      const ca = rgb(a.h);
      const cb = rgb(b.h);
      return [ca[0] + (cb[0] - ca[0]) * t, ca[1] + (cb[1] - ca[1]) * t, ca[2] + (cb[2] - ca[2]) * t];
    }
  }
  return rgb(SKY_STOPS[SKY_STOPS.length - 1].h);
}

function buildSky() {
  const geo = new THREE.SphereGeometry(240, 96, 64);
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const warm = rgb(0xffb877);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).normalize();
    const base = skyColor(v.y);
    const d = Math.max(0, v.dot(SUN_DIR));
    const glow = Math.pow(d, 80) * 0.85 + Math.pow(d, 12) * 0.32 + Math.pow(d, 3) * 0.14;
    col[i * 3] = base[0] + (warm[0] - base[0]) * glow;
    col[i * 3 + 1] = base[1] + (warm[1] - base[1]) * glow;
    col[i * 3 + 2] = base[2] + (warm[2] - base[2]) * glow;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return mesh;
}
scene.add(buildSky());

// the first stars, only where the sky has already gone dark
const starGeo = new THREE.BufferGeometry();
const starPos = new Float32Array(260 * 3);
for (let i = 0; i < 260; i++) {
  const a = Math.random() * Math.PI * 2;
  const y = 0.34 + Math.random() * 0.62;
  const r = Math.sqrt(1 - y * y);
  starPos[i * 3] = Math.cos(a) * r * 225;
  starPos[i * 3 + 1] = y * 225;
  starPos[i * 3 + 2] = Math.sin(a) * r * 225;
}
starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({
  color: 0xbfd0ff, size: 1.7, sizeAttenuation: false,
  transparent: true, opacity: 0.5, depthWrite: false, fog: false,
}));
stars.frustumCulled = false;
scene.add(stars);

scene.fog = new THREE.FogExp2(new THREE.Color(HORIZON[0], HORIZON[1], HORIZON[2]).getHex(), 0.054);

// ---- lights ---------------------------------------------------------------
const hemi = new THREE.HemisphereLight(0x8298e0, 0x6f6c86, 1.0);
scene.add(hemi);

const sun = new THREE.DirectionalLight(0xffa855, 4.2);
sun.position.copy(SUN_DIR).multiplyScalar(22);
sun.castShadow = true;
const SHADOW_MAP = smallScreen.matches ? 1024 : 2048;
sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
sun.shadow.camera.left = -8.5;
sun.shadow.camera.right = 8.5;
sun.shadow.camera.top = 8.5;
sun.shadow.camera.bottom = -8.5;
sun.shadow.camera.near = 0.5;
sun.shadow.camera.far = 48;
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.055;
scene.add(sun);
scene.add(sun.target);

const fill = new THREE.DirectionalLight(0xa8c4ff, 0.34);
fill.position.set(3.4, 5.0, -9.4);
scene.add(fill);

const bounce = new THREE.DirectionalLight(0xffc79a, 0.95);
bounce.position.set(3.0, 1.1, -8.0);
scene.add(bounce);

// warm camera-side fill so the subject always reads against the backlight
const camFill = new THREE.DirectionalLight(0xffd6b4, 0.5);
scene.add(camFill);
scene.add(camFill.target);

// a cold rim along the far edge pulls the copper off the blue treeline
const rim = new THREE.DirectionalLight(0x8aa8ff, 0.7);
rim.position.set(-7.0, 3.2, -6.0);
scene.add(rim);

// ---- ground ---------------------------------------------------------------
const terrain = buildTerrain();
const groundMat = new THREE.MeshLambertMaterial({ vertexColors: true });
const ground = new THREE.Mesh(terrain.geometry, groundMat);
ground.receiveShadow = true;
ground.castShadow = false;
scene.add(ground);

// ---- fox ------------------------------------------------------------------
const FOX_X = 0.0;
const FOX_Z = 0.0;
const FOX_YAW = 0.42;
const FOX_SCALE = 1.0;
const groundY = terrain.heightAt(FOX_X, FOX_Z);

const foxRoot = new THREE.Group();
foxRoot.position.set(FOX_X, groundY, FOX_Z);
foxRoot.rotation.y = FOX_YAW;
foxRoot.scale.setScalar(FOX_SCALE);
scene.add(foxRoot);

const foxMat = new THREE.MeshLambertMaterial({ vertexColors: true });
const fox = buildFox(0.04);

function partMesh(geo) {
  const m = new THREE.Mesh(geo, foxMat);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

foxRoot.add(partMesh(fox.geos.body));

// head, tail and ears all pivot the same way: a group at the joint, mesh offset
function pivotPart(geoKey, pivotKey) {
  const joint = fox.pivots[pivotKey];
  const p = new THREE.Group();
  p.position.fromArray(joint);
  const m = partMesh(fox.geos[geoKey]);
  m.position.set(-joint[0], -joint[1], -joint[2]);
  p.add(m);
  foxRoot.add(p);
  return p;
}
const headPivot = pivotPart('head', 'neck');
const tailPivot = pivotPart('tail', 'tail');
const earPivots = [pivotPart('earL', 'earL'), pivotPart('earR', 'earR')];

// ---- props (trees, drifts, stones) ---------------------------------------
const props = buildForestProps(terrain, { x: FOX_X, z: FOX_Z });
const propsMesh = new THREE.Mesh(props.geometry, groundMat);
propsMesh.castShadow = true;
propsMesh.receiveShadow = true;
scene.add(propsMesh);

// ---- atmosphere -----------------------------------------------------------
function radialTexture(inner, mid, outer, midStop, size) {
  const n = size || 128;
  const c = document.createElement('canvas');
  c.width = n;
  c.height = n;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  grd.addColorStop(0, inner);
  grd.addColorStop(midStop === undefined ? 0.4 : midStop, mid);
  grd.addColorStop(1, outer);
  g.fillStyle = grd;
  g.fillRect(0, 0, n, n);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// the sun: a hard core, a tight bloom and a wide halation, layered like film
const GLOW_DIR = new THREE.Vector3(-0.34, 0.09, 0.94).normalize();
const sunPoint = new THREE.Vector3();
function glowSprite(inner, mid, outer, midStop, scale, opacity) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({
    map: radialTexture(inner, mid, outer, midStop),
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    opacity: opacity,
    fog: false,
  }));
  s.scale.set(scale, scale, 1);
  s.position.copy(GLOW_DIR).multiplyScalar(48);
  scene.add(s);
  return s;
}
const wideGlow = glowSprite('rgba(255,158,88,0.55)', 'rgba(255,138,78,0.20)', 'rgba(255,120,70,0)', 0.35, 96, 0.16);
const sunGlow = glowSprite('rgba(255,226,185,0.95)', 'rgba(255,180,115,0.42)', 'rgba(255,160,100,0)', 0.24, 46, 0.6);
const coreGlow = glowSprite('rgba(255,250,235,1)', 'rgba(255,226,182,0.75)', 'rgba(255,200,140,0)', 0.18, 12, 0.95);

// low haze drifting across the snowfield
const mistTex = radialTexture('rgba(228,236,252,0.85)', 'rgba(210,222,246,0.35)', 'rgba(200,214,242,0)', 0.35);
const mistGeo = new THREE.PlaneGeometry(13, 2.6);
const mists = [];
for (let i = 0; i < 9; i++) {
  const ang = (i / 9) * Math.PI * 2 + 0.45;
  const rad = 4.6 + (i % 3) * 2.4;
  const mat = new THREE.MeshBasicMaterial({
    map: mistTex,
    transparent: true,
    opacity: 0.17 + (i % 4) * 0.032,
    depthWrite: false,
    fog: false,
    color: 0xe8eefb,
  });
  const m = new THREE.Mesh(mistGeo, mat);
  m.position.set(Math.cos(ang) * rad, 0.62 + (i % 2) * 0.3, Math.sin(ang) * rad);
  m.renderOrder = 2;
  scene.add(m);
  mists.push({ mesh: m, base: m.position.x, drift: (i % 3) - 1, phase: i * 1.7 });
}

// ---- falling snow ---------------------------------------------------------
const SNOW_N = 1500;
const SNOW_BOX = new THREE.Vector3(24, 13, 24);
const snowPos = new Float32Array(SNOW_N * 3);
const snowVel = new Float32Array(SNOW_N * 3);
for (let i = 0; i < SNOW_N; i++) {
  snowPos[i * 3] = (Math.random() - 0.5) * SNOW_BOX.x;
  snowPos[i * 3 + 1] = Math.random() * SNOW_BOX.y;
  snowPos[i * 3 + 2] = (Math.random() - 0.5) * SNOW_BOX.z;
  snowVel[i * 3] = 0.16 + Math.random() * 0.22;
  snowVel[i * 3 + 1] = -(0.28 + Math.random() * 0.42);
  snowVel[i * 3 + 2] = -0.05 + Math.random() * 0.16;
}
const snowGeo = new THREE.BufferGeometry();
snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
const snowMat = new THREE.PointsMaterial({
  size: 2.6,
  map: radialTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0.85)', 'rgba(255,255,255,0)', 0.35, 64),
  transparent: true,
  opacity: 0.72,
  depthWrite: false,
  sizeAttenuation: false,
  color: new THREE.Color(0xffffff),
});
const snow = new THREE.Points(snowGeo, snowMat);
snow.frustumCulled = false;
scene.add(snow);

// shafts of last light between the trunks, soft on every edge
function beamTexture() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 256;
  const g = c.getContext('2d');
  const v = g.createLinearGradient(0, 0, 0, 256);
  v.addColorStop(0, 'rgba(255,214,150,0)');
  v.addColorStop(0.22, 'rgba(255,214,150,0.62)');
  v.addColorStop(0.62, 'rgba(255,196,130,0.24)');
  v.addColorStop(1, 'rgba(255,180,120,0)');
  g.fillStyle = v; g.fillRect(0, 0, 64, 256);
  const h = g.createLinearGradient(0, 0, 64, 0);
  h.addColorStop(0, 'rgba(0,0,0,0)');
  h.addColorStop(0.5, 'rgba(0,0,0,1)');
  h.addColorStop(1, 'rgba(0,0,0,0)');
  g.globalCompositeOperation = 'destination-in';
  g.fillStyle = h; g.fillRect(0, 0, 64, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const beamTex = beamTexture();
const shafts = [];
for (let i = 0; i < 7; i++) {
  const a = -0.58 + i * 0.20;
  const dist = 7 + (i % 3) * 3.5;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({
    map: beamTex,
    color: 0xffc98c,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    opacity: 0.12 + (i % 3) * 0.04,
    fog: false,
    rotation: (i - 3) * 0.045,
  }));
  s.scale.set(2.4 + (i % 2) * 1.4, 15 + (i % 3) * 4, 1);
  s.position.set(Math.sin(a) * dist - 2.0, 4.2 + (i % 2) * 1.4, Math.cos(a) * dist + 2.0);
  scene.add(s);
  shafts.push({ sprite: s, phase: i * 1.3, base: s.material.opacity });
}

// frost in the light: warm specks that catch the low sun
const SPARK_N = 180;
const sparkPos = new Float32Array(SPARK_N * 3);
for (let i = 0; i < SPARK_N; i++) {
  sparkPos[i * 3] = (Math.random() - 0.5) * 18;
  sparkPos[i * 3 + 1] = Math.random() * 3.2;
  sparkPos[i * 3 + 2] = (Math.random() - 0.5) * 18;
}
const sparkGeo = new THREE.BufferGeometry();
sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
const sparkMat = new THREE.PointsMaterial({
  size: 5.5, map: snowMat.map, transparent: true, opacity: 0.38,
  depthWrite: false, sizeAttenuation: false,
  color: new THREE.Color(0xffd9a8), blending: THREE.AdditiveBlending,
});
const sparks = new THREE.Points(sparkGeo, sparkMat);
sparks.frustumCulled = false;
scene.add(sparks);

// ---- camera + orbit -------------------------------------------------------
const camera = new THREE.PerspectiveCamera(38, 16 / 10, 0.1, 600);

function resize() {
  const w = Math.max(1, canvas.clientWidth);
  const h = Math.max(1, canvas.clientHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, smallScreen.matches ? 1.5 : 1.75));
  renderer.setSize(w, h, false);
  if (grade) grade.setSize(w * renderer.getPixelRatio(), h * renderer.getPixelRatio());
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(canvas);
window.addEventListener('resize', resize);
smallScreen.addEventListener('change', resize);
resize();
const target = new THREE.Vector3(FOX_X + 0.16, groundY + 0.74, FOX_Z);

const qs = new URLSearchParams(location.search);
const num = (k, d) => {
  const v = parseFloat(qs.get(k));
  return qs.has(k) && isFinite(v) ? v : d;
};

const orbit = { theta: num('theta', -1.05), phi: num('phi', 1.38), radius: num('r', 4.4) };
const orbitGoal = { theta: orbit.theta, phi: orbit.phi, radius: orbit.radius };

// a hand-edited URL must not be able to leave the composed arc
orbitGoal.theta = Math.max(-1.85, Math.min(-0.75, orbitGoal.theta));
orbitGoal.phi = Math.max(0.62, Math.min(1.52, orbitGoal.phi));
orbitGoal.radius = Math.max(3.4, Math.min(8.2, orbitGoal.radius));
orbit.theta = orbitGoal.theta;
orbit.phi = orbitGoal.phi;
orbit.radius = orbitGoal.radius;

const HOME = { theta: orbit.theta, phi: orbit.phi, radius: orbit.radius };

let dragging = false;
let lastX = 0;
let lastY = 0;
let lastInteract = performance.now();
let autoSpin = num('spin', 1) > 0;
let spinDir = 1;
// one gate for everything that moves: the button promises motion, not just the camera
let motionOn = autoSpin;
let pointerInside = false;
const pointers = new Map();
let pinch = null;

if (driftBtn) {
  driftBtn.setAttribute('aria-pressed', String(motionOn));
  driftBtn.textContent = motionOn ? 'Pause motion' : 'Resume motion';
  driftBtn.addEventListener('click', () => {
    motionOn = !motionOn;
    driftBtn.setAttribute('aria-pressed', String(motionOn));
    driftBtn.textContent = motionOn ? 'Pause motion' : 'Resume motion';
    lastInteract = performance.now();
  });
}

function resetView() {
  orbitGoal.theta = HOME.theta;
  orbitGoal.phi = HOME.phi;
  orbitGoal.radius = HOME.radius;
  spinDir = 1;
  lastInteract = performance.now();
}
if (resetBtn) resetBtn.addEventListener('click', resetView);

canvas.addEventListener('pointerenter', () => { pointerInside = true; });
canvas.addEventListener('pointerleave', () => { pointerInside = false; });
canvas.addEventListener('focus', () => { pointerInside = true; });
canvas.addEventListener('blur', () => { pointerInside = false; });

canvas.addEventListener('keydown', (e) => {
  const step = 0.09;
  let handled = true;
  if (e.key === 'ArrowLeft') orbitGoal.theta -= step;
  else if (e.key === 'ArrowRight') orbitGoal.theta += step;
  else if (e.key === 'ArrowUp') orbitGoal.phi -= step;
  else if (e.key === 'ArrowDown') orbitGoal.phi += step;
  else if (e.key === '+' || e.key === '=') orbitGoal.radius -= 0.4;
  else if (e.key === '-' || e.key === '_') orbitGoal.radius += 0.4;
  else if (e.key === 'Home' || e.key === 'r' || e.key === 'R') { resetView(); e.preventDefault(); return; }
  else handled = false;
  if (!handled) return;
  e.preventDefault();
  orbitGoal.theta = Math.max(-1.85, Math.min(-0.75, orbitGoal.theta));
  orbitGoal.phi = Math.max(0.62, Math.min(1.52, orbitGoal.phi));
  orbitGoal.radius = Math.max(3.4, Math.min(8.2, orbitGoal.radius));
  lastInteract = performance.now();
});

function pinchDistance() {
  const [a, b] = [...pointers.values()];
  return Math.hypot(a.x - b.x, a.y - b.y);
}

canvas.addEventListener('pointerdown', (e) => {
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  lastInteract = performance.now();
  if (pointers.size === 2) {
    dragging = false;
    canvas.classList.remove('grabbing');
    pinch = { dist: pinchDistance(), radius: orbitGoal.radius };
    return;
  }
  dragging = true;
  lastX = e.clientX;
  lastY = e.clientY;
  canvas.setPointerCapture(e.pointerId);
  canvas.classList.add('grabbing');
});
canvas.addEventListener('pointermove', (e) => {
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch && pointers.size === 2) {
    const d = Math.max(1, pinchDistance());
    orbitGoal.radius = Math.max(3.4, Math.min(8.2, pinch.radius * (pinch.dist / d)));
    lastInteract = performance.now();
    return;
  }
  if (!dragging) return;
  const dx = e.clientX - lastX;
  const dy = e.clientY - lastY;
  lastX = e.clientX;
  lastY = e.clientY;
  orbitGoal.theta = Math.max(-1.85, Math.min(-0.75, orbitGoal.theta - dx * 0.006));
  orbitGoal.phi = Math.max(0.62, Math.min(1.52, orbitGoal.phi - dy * 0.005));
  lastInteract = performance.now();
});
const endDrag = (e) => {
  if (e && e.pointerId !== undefined) pointers.delete(e.pointerId);
  if (pointers.size < 2) pinch = null;
  if (pointers.size > 0) return;
  dragging = false;
  canvas.classList.remove('grabbing');
  if (e && e.pointerId !== undefined && canvas.hasPointerCapture(e.pointerId)) {
    canvas.releasePointerCapture(e.pointerId);
  }
};
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('dblclick', resetView);
let lastTap = 0;
canvas.addEventListener('pointerup', (e) => {
  if (e.pointerType !== 'touch') return;
  const now = performance.now();
  if (now - lastTap < 320) resetView();
  lastTap = now;
});
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  failScene('lost');
});
canvas.addEventListener('webglcontextrestored', () => location.reload());
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
  orbitGoal.radius = Math.max(3.4, Math.min(8.2, orbitGoal.radius * Math.exp(e.deltaY * unit * 0.0012)));
  lastInteract = performance.now();
}, { passive: false });

const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
let reduceMotion = motionQuery.matches;
motionQuery.addEventListener('change', (e) => {
  reduceMotion = e.matches;
});

function fitRadius() {
  const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
  if (aspect >= 1.25) return orbit.radius;
  const ceiling = smallScreen.matches ? 1.5 : 1.95;
  const fit = Math.min(ceiling, Math.pow(1.25 / aspect, 0.72));
  return orbit.radius * fit;
}

// the rail takes the left of the frame; the fox is composed into what is left of it
function railShiftWorld() {
  if (smallScreen.matches) return 0;
  const railPx = parseFloat(getComputedStyle(html).getPropertyValue('--rail')) || 0;
  const px = Math.min(railPx, canvas.clientWidth * 0.45) / 2;
  const visibleH = 2 * Math.tan((camera.fov * Math.PI) / 360) * fitRadius();
  return (px * visibleH) / Math.max(1, canvas.clientHeight);
}

function placeCamera() {
  const sp = Math.sin(orbit.phi);
  const r = fitRadius();
  camera.position.set(
    target.x + r * sp * Math.cos(orbit.theta),
    target.y + r * Math.cos(orbit.phi),
    target.z + r * sp * Math.sin(orbit.theta)
  );
  camera.lookAt(target);
  const shift = railShiftWorld();
  if (shift > 0) camera.translateX(-shift);
  if (smallScreen.matches) {
    const visibleH = 2 * Math.tan((camera.fov * Math.PI) / 360) * fitRadius();
    camera.translateY(-visibleH * 0.045);
  }
}

// ---- loop -----------------------------------------------------------------
// idle acting: a small scripted repertoire, blended with damped smoothing
const GESTURES = [
  { h: [0.00, 0.00], t: [0.00, 0.00], e: [0.00, 0.00], dur: 5.0 },
  { h: [-0.26, 0.05], t: [0.10, 0.02], e: [0.00, 0.00], dur: 1.0 },
  { h: [-0.29, 0.02], t: [0.12, 0.02], e: [0.00, 0.00], dur: 2.0 },
  { h: [0.24, 0.04], t: [-0.10, -0.02], e: [0.00, 0.00], dur: 1.2 },
  { h: [0.27, 0.01], t: [-0.13, -0.02], e: [0.00, 0.00], dur: 1.7 },
  { h: [0.04, -0.15], t: [0.03, 0.01], e: [0.00, 0.00], dur: 1.3 },
  { h: [0.01, -0.18], t: [0.05, 0.01], e: [0.00, 0.00], dur: 1.5 },
  { h: [-0.05, 0.02], t: [0.00, 0.00], e: [0.20, -0.14], dur: 0.40 },
  { h: [0.03, 0.01], t: [0.02, 0.00], e: [0.00, 0.00], dur: 2.6 },
  { h: [-0.18, -0.06], t: [0.08, 0.01], e: [0.00, 0.00], dur: 1.4 },
  { h: [0.00, 0.00], t: [0.00, 0.00], e: [0.00, 0.00], dur: 3.0 },
];
const pose = { beat: 0, beatT: 0, hy: 0, hp: 0, ty: 0, tp: 0, el: 0, er: 0 };
function damp(cur, target, k, dt) {
  return cur + (target - cur) * (1 - Math.exp(-k * dt));
}
function ease(cur, goal, k, dt) {
  const next = cur + (goal - cur) * Math.min(1, dt * k);
  return Math.abs(goal - next) < 1e-4 ? goal : next;
}

const clock = new THREE.Clock();
let tAcc = 0;
let ready = false;

if (datumEl) {
  const azimuth = (THREE.MathUtils.radToDeg(Math.atan2(SUN_DIR.x, SUN_DIR.z)) + 360) % 360;
  const elevation = THREE.MathUtils.radToDeg(Math.asin(SUN_DIR.y));
  datumEl.textContent = `sun ${azimuth.toFixed(0)}° · ${elevation.toFixed(0)}°`;
}

function animate() {
  requestAnimationFrame(animate);
  if (document.hidden) return;

  const dt = Math.min(clock.getDelta(), 0.05);
  const moving = motionOn && !reduceMotion;
  if (moving) tAcc += dt;
  const t = tAcc;

  if (moving && !pointerInside && performance.now() - lastInteract > 3200 && !dragging) {
    orbitGoal.theta += dt * 0.05 * spinDir;
    if (orbitGoal.theta < -1.82) spinDir = 1;
    if (orbitGoal.theta > -0.78) spinDir = -1;
  }

  if (reduceMotion) {
    orbit.theta = orbitGoal.theta;
    orbit.phi = orbitGoal.phi;
    orbit.radius = orbitGoal.radius;
  } else {
    // ease and snap: a paused plate has to be genuinely still, not converging forever
    orbit.theta = ease(orbit.theta, orbitGoal.theta, 6, dt);
    orbit.phi = ease(orbit.phi, orbitGoal.phi, 6, dt);
    orbit.radius = ease(orbit.radius, orbitGoal.radius, 6, dt);
  }
  placeCamera();
  camFill.position.copy(camera.position);
  camFill.target.position.copy(target);

  // ---- the fox acts rather than oscillates -------------------------------
  const breathe = Math.sin(t * 1.4) * 0.5 + 0.5;
  const bodyMesh = foxRoot.children[0];
  bodyMesh.scale.set(1, 1 + breathe * 0.018, 1 + breathe * 0.024);
  foxRoot.position.y = groundY + Math.sin(t * 0.31) * 0.006;
  foxRoot.rotation.z = Math.sin(t * 0.23) * 0.009;

  if (moving) {
    pose.beatT += dt;
    if (pose.beatT > GESTURES[pose.beat].dur) {
      pose.beatT = 0;
      pose.beat = (pose.beat + 1) % GESTURES.length;
      if (Math.random() < 0.3) pose.beat = Math.floor(Math.random() * GESTURES.length);
    }
    const g = GESTURES[pose.beat];
    pose.hy = damp(pose.hy, g.h[0], 9, dt);
    pose.hp = damp(pose.hp, g.h[1], 9, dt);
    pose.ty = damp(pose.ty, g.t[0], 3.2, dt);
    pose.tp = damp(pose.tp, g.t[1], 3.2, dt);
    pose.el = damp(pose.el, g.e[0], 22, dt);
    pose.er = damp(pose.er, g.e[1], 22, dt);
  }

  headPivot.rotation.y = pose.hy + Math.sin(t * 0.37) * 0.012;
  headPivot.rotation.x = pose.hp + Math.sin(t * 0.53 + 0.4) * 0.008;
  tailPivot.rotation.y = pose.ty;
  tailPivot.rotation.x = pose.tp;
  earPivots[0].rotation.z = pose.el;
  earPivots[1].rotation.z = pose.er;

  // snow drift
  if (moving) {
  const sp = snowGeo.attributes.position.array;
  for (let i = 0; i < SNOW_N; i++) {
    sp[i * 3] += snowVel[i * 3] * dt;
    sp[i * 3 + 1] += snowVel[i * 3 + 1] * dt;
    sp[i * 3 + 2] += snowVel[i * 3 + 2] * dt;
    if (sp[i * 3 + 1] < -1.4) {
      sp[i * 3 + 1] = SNOW_BOX.y - 1.4;
      sp[i * 3] = (Math.random() - 0.5) * SNOW_BOX.x;
      sp[i * 3 + 2] = (Math.random() - 0.5) * SNOW_BOX.z;
    }
    if (sp[i * 3] > SNOW_BOX.x * 0.5) sp[i * 3] -= SNOW_BOX.x;
    else if (sp[i * 3] < -SNOW_BOX.x * 0.5) sp[i * 3] += SNOW_BOX.x;
    if (sp[i * 3 + 2] > SNOW_BOX.z * 0.5) sp[i * 3 + 2] -= SNOW_BOX.z;
    else if (sp[i * 3 + 2] < -SNOW_BOX.z * 0.5) sp[i * 3 + 2] += SNOW_BOX.z;
  }
  snowGeo.attributes.position.needsUpdate = true;
  }

  for (let i = 0; i < mists.length; i++) {
    const m = mists[i].mesh;
    m.rotation.y = Math.atan2(camera.position.x - m.position.x, camera.position.z - m.position.z);
    if (moving) m.position.x = mists[i].base + Math.sin(t * 0.09 + mists[i].phase) * 0.9 * mists[i].drift;
  }

  // the light breathes. Every value here comes from t, which freezes with the
  // one motion gate, so a paused plate stays byte-stable.
  sunGlow.material.opacity = 0.6 + Math.sin(t * 0.21) * 0.05;
  wideGlow.material.opacity = 0.16 + Math.sin(t * 0.13 + 1.2) * 0.025;
  coreGlow.material.opacity = 0.95 + Math.sin(t * 0.33) * 0.03;
  for (let i = 0; i < shafts.length; i++) {
    const s = shafts[i];
    s.sprite.material.opacity = s.base * (0.82 + Math.sin(t * 0.18 + s.phase) * 0.18);
  }
  sparkMat.opacity = 0.32 + Math.sin(t * 0.8) * 0.1;
  sparks.rotation.y = t * 0.004;

  if (grade) {
    camera.getWorldDirection(sunPoint);
    const facing = sunPoint.dot(GLOW_DIR);
    if (facing > 0) {
      sunPoint.copy(GLOW_DIR).multiplyScalar(48).project(camera);
      grade.setSun(clamp01(sunPoint.x * 0.5 + 0.5), clamp01(sunPoint.y * 0.5 + 0.5));
    } else {
      grade.setSun(0.34, 0.88);
    }
    grade.render(scene, camera);
  } else renderer.render(scene, camera);

  if (!ready) {
    ready = true;
    html.classList.remove('is-warming');
    html.classList.add('is-ready');
  }
}

placeCamera();
animate();
