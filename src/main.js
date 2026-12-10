import { clamp01 } from './voxel.js';
import { createGrade } from './grade.js';
import { Orbit } from './orbit.js';
import {
  mat4Create, mat4Multiply, mat4Perspective, mat4Ortho,
  mat4LookAt, mat4FromTRS, mat4Translate, vec3Normalize, vec3Project,
} from './math.js';
import {
  createProgram, createVoxelMesh, createPointVao, createShadowMap,
  SHADOW_VS, SHADOW_FS, VOXEL_VS, VOXEL_FS,
  SKY_VS, SKY_FS, POINTS_VS, POINTS_FS, SPRITE_VS, SPRITE_FS,
} from './gl.js';

/** @typedef {import('./voxel.js').MeshData} MeshData */
/** @typedef {import('./gl.js').GpuMesh} GpuMesh */

const html = document.documentElement;
const statusEl = document.getElementById('status');
const fallbackEl = document.getElementById('fallback');
const fallbackFix = document.getElementById('fallback-fix');
const driftBtn = document.getElementById('drift');
const resetBtn = document.getElementById('reset');
const datumEl = document.getElementById('datum');
const smallScreen = window.matchMedia('(max-width: 60rem)');

/** @param {'no-context' | 'lost'} reason */
function failScene(reason) {
  html.classList.add('is-failed');
  if (statusEl) statusEl.hidden = true;
  if (fallbackEl) {
    fallbackEl.hidden = false;
    if (reason === 'lost' && fallbackFix) {
      fallbackFix.textContent = 'The graphics context was lost. Reloading the page brings the scene back.';
    }
  }
  if (driftBtn instanceof HTMLButtonElement) driftBtn.disabled = true;
  if (resetBtn instanceof HTMLButtonElement) resetBtn.disabled = true;
}

const sceneElement = document.getElementById('scene');
if (!(sceneElement instanceof HTMLCanvasElement)) {
  failScene('no-context');
  throw new Error('Zorro requires a canvas with id="scene".');
}
const canvas = sceneElement;

const glContext = canvas.getContext('webgl2', {
  antialias: true, alpha: false, depth: true, stencil: false, powerPreference: 'high-performance',
});
if (!glContext) {
  failScene('no-context');
  throw new Error('Zorro requires WebGL2.');
}
const gl = glContext;

/** @type {ReturnType<typeof createGrade> | null} */
let grade = null;
try { grade = createGrade(gl); }
catch (err) { console.warn('Cinematic finish unavailable; drawing the plate directly.', err); }

// ---- 5 unified shaders ----------------------------------------------------
const shadowProg = createProgram(gl, SHADOW_VS, SHADOW_FS, ['uLightVP', 'uModel']);
const voxelProg = createProgram(gl, VOXEL_VS, VOXEL_FS, [
  'uVP', 'uModel', 'uLightVP', 'uCamPos', 'uCamFillDir', 'uShadowTexel', 'uShadowMap', 'uToneMap',
]);
const skyProg = createProgram(gl, SKY_VS, SKY_FS, ['uCamForward', 'uCamRight', 'uCamUp', 'uFovAspect', 'uToneMap']);
const pointsProg = createProgram(gl, POINTS_VS, POINTS_FS, ['uVP', 'uCamPos', 'uTime', 'uSize', 'uKind', 'uOpacity']);
const spriteProg = createProgram(gl, SPRITE_VS, SPRITE_FS, [
  'uVP', 'uCamRight', 'uCamUp', 'uCamPos', 'uCenter', 'uScale', 'uRot',
  'uMode', 'uInner', 'uMid', 'uOuter', 'uMidStop', 'uOpacity',
]);
const emptyVao = gl.createVertexArray();

// ---- sun & dual-layer shadow map ------------------------------------------
const SUN_DIR = vec3Normalize(-0.20, 0.40, 0.89);
const GLOW_DIR = vec3Normalize(-0.34, 0.09, 0.94);
const TAN_HALF_FOV = Math.tan((38 * Math.PI) / 360);

const shadowMap = createShadowMap(gl, smallScreen.matches ? 1024 : 2048);
const lightVP = mat4Multiply(
  mat4Create(),
  mat4Ortho(mat4Create(), -8.5, 8.5, -8.5, 8.5, 0.5, 48),
  mat4LookAt(mat4Create(), [SUN_DIR[0] * 22, SUN_DIR[1] * 22, SUN_DIR[2] * 22], [0, 0, 0]),
);

if (datumEl) {
  const az = ((Math.atan2(SUN_DIR[0], SUN_DIR[2]) * 180) / Math.PI + 360) % 360;
  const el = (Math.asin(SUN_DIR[1]) * 180) / Math.PI;
  datumEl.textContent = `sun ${az.toFixed(0)}° · ${el.toFixed(0)}°`;
}

// ---- GPU particle VAOs (stars, snow, sparks) ------------------------------
const starPos = new Float32Array(260 * 3);
for (let i = 0; i < 260; i++) {
  const a = Math.random() * Math.PI * 2, y = 0.34 + Math.random() * 0.62, r = Math.sqrt(1 - y * y);
  starPos.set([Math.cos(a) * r * 225, y * 225, Math.sin(a) * r * 225], i * 3);
}
const starVao = createPointVao(gl, starPos);

const SNOW_N = 1500;
const snowPos = new Float32Array(SNOW_N * 3), snowVel = new Float32Array(SNOW_N * 3);
for (let i = 0; i < SNOW_N; i++) {
  snowPos.set([(Math.random() - 0.5) * 24, Math.random() * 13 - 1.4, (Math.random() - 0.5) * 24], i * 3);
  snowVel.set([0.16 + Math.random() * 0.22, -(0.28 + Math.random() * 0.42), -0.05 + Math.random() * 0.16], i * 3);
}
const snowVao = createPointVao(gl, snowPos, snowVel);

const SPARK_N = 180;
const sparkPos = new Float32Array(SPARK_N * 3);
for (let i = 0; i < SPARK_N; i++) {
  sparkPos.set([(Math.random() - 0.5) * 18, Math.random() * 3.2, (Math.random() - 0.5) * 18], i * 3);
}
const sparkVao = createPointVao(gl, sparkPos);

// ---- procedural atmosphere tables -----------------------------------------
const SUN_GLOWS = [
  { inner: [1, 0.341914, 0.097587, 0.55], mid: [1, 0.254152, 0.076185, 0.20], outer: [1, 0.187821, 0.061246, 0], midStop: 0.35, scale: 96, base: 0.16, freq: 0.13, phase: 1.2, amp: 0.025 },
  { inner: [1, 0.760525, 0.485150, 0.95], mid: [1, 0.456411, 0.171441, 0.42], outer: [1, 0.351533, 0.127438, 0], midStop: 0.24, scale: 46, base: 0.60, freq: 0.21, phase: 0.0, amp: 0.050 },
  { inner: [1, 0.955973, 0.830770, 1.00], mid: [1, 0.760525, 0.467784, 0.75], outer: [1, 0.577580, 0.262251, 0], midStop: 0.18, scale: 12, base: 0.95, freq: 0.33, phase: 0.0, amp: 0.030 },
];
const MIST_GRAD = {
  inner: [0.775822, 0.838799, 0.973445, 0.85],
  mid:   [0.644480, 0.730461, 0.921582, 0.35],
  outer: [0.577580, 0.672443, 0.887923, 0.00],
};
const SHAFTS = Array.from({ length: 7 }, (_, i) => {
  const a = -0.58 + i * 0.20, dist = 7 + (i % 3) * 3.5;
  return {
    pos: [Math.sin(a) * dist - 2, 4.2 + (i % 2) * 1.4, Math.cos(a) * dist + 2],
    scale: [2.4 + (i % 2) * 1.4, 15 + (i % 3) * 4],
    rot: (i - 3) * 0.045, phase: i * 1.3, base: 0.12 + (i % 3) * 0.04,
  };
});
const MISTS = Array.from({ length: 9 }, (_, i) => {
  const ang = (i / 9) * Math.PI * 2 + 0.45, rad = 4.6 + (i % 3) * 2.4;
  return {
    baseX: Math.cos(ang) * rad, y: 0.62 + (i % 2) * 0.3, z: Math.sin(ang) * rad,
    drift: (i % 3) - 1, phase: i * 1.7, opacity: 0.17 + (i % 4) * 0.032,
  };
});

// ---- scene state & reusable matrices --------------------------------------
/** @typedef {{ mesh: GpuMesh, pivot: readonly [number, number, number] | null, mat: Float32Array }} FoxPart */
/** @typedef {{ groundY: number, ground: GpuMesh, props: GpuMesh, fox: FoxPart[] }} SceneAssets */
/** @type {SceneAssets | null} */
let assets = null;
let staticShadowDirty = true, dynamicShadowDirty = true;

const FOX_X = 0.0, FOX_Z = 0.0, FOX_YAW = 0.42;
const orbit = new Orbit(location.search);
let dpr = 1, cssW = 1, cssH = 1, bufW = 1, bufH = 1, cachedRailPx = 0;

const projMat = mat4Create(), viewMat = mat4Create(), vpMat = mat4Create();
const identityMat = mat4Create(), mFoxRoot = mat4Create(), mTmp = mat4Create();
const camPos = new Float32Array(3), camRight = new Float32Array(3);
const camUp = new Float32Array(3), camForward = new Float32Array(3), camFillDir = new Float32Array(3);

let dragging = false, lastX = 0, lastY = 0, lastInteract = performance.now();
let motionOn = orbit.startsMoving, pointerInside = false;
/** @type {Map<number, { x: number, y: number }>} */
const pointers = new Map();
/** @type {{ dist: number, radius: number } | null} */
let pinch = null;

const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
let reduceMotion = motionQuery.matches;
let dirty = true, rafId = 0, lastFrameTime = performance.now(), tAcc = 0, ready = false;

function wake() {
  dirty = true;
  if (!rafId && assets) {
    lastFrameTime = performance.now();
    rafId = requestAnimationFrame(animate);
  }
}

function resize() {
  cssW = Math.max(1, canvas.clientWidth);
  cssH = Math.max(1, canvas.clientHeight);
  dpr = Math.min(window.devicePixelRatio || 1, smallScreen.matches ? 1.5 : 1.75);
  bufW = Math.max(1, Math.round(cssW * dpr));
  bufH = Math.max(1, Math.round(cssH * dpr));
  if (canvas.width !== bufW || canvas.height !== bufH) { canvas.width = bufW; canvas.height = bufH; }
  cachedRailPx = parseFloat(getComputedStyle(html).getPropertyValue('--rail')) || 0;
  mat4Perspective(projMat, 38, cssW / cssH, 0.1, 600);
  if (grade) grade.setSize(bufW, bufH);
  if (shadowMap.resize(smallScreen.matches ? 1024 : 2048)) { staticShadowDirty = true; dynamicShadowDirty = true; }
  wake();
}
new ResizeObserver(resize).observe(canvas);
window.addEventListener('resize', resize);
smallScreen.addEventListener('change', resize);
resize();

// ---- controls & input -----------------------------------------------------
if (driftBtn) {
  driftBtn.setAttribute('aria-pressed', String(motionOn));
  driftBtn.textContent = motionOn ? 'Pause motion' : 'Resume motion';
  driftBtn.addEventListener('click', () => {
    motionOn = !motionOn;
    driftBtn.setAttribute('aria-pressed', String(motionOn));
    driftBtn.textContent = motionOn ? 'Pause motion' : 'Resume motion';
    lastInteract = performance.now();
    wake();
  });
}

function resetView() { orbit.reset(); lastInteract = performance.now(); wake(); }
if (resetBtn) resetBtn.addEventListener('click', resetView);

canvas.addEventListener('pointerenter', () => { pointerInside = true; });
canvas.addEventListener('pointerleave', () => { pointerInside = false; wake(); });
canvas.addEventListener('focus', () => { pointerInside = true; });
canvas.addEventListener('blur', () => { pointerInside = false; wake(); });

canvas.addEventListener('keydown', (e) => {
  const step = 0.09;
  if (e.key === 'ArrowLeft') orbit.rotate(-step);
  else if (e.key === 'ArrowRight') orbit.rotate(step);
  else if (e.key === 'ArrowUp') orbit.rotate(0, -step);
  else if (e.key === 'ArrowDown') orbit.rotate(0, step);
  else if (e.key === '+' || e.key === '=') orbit.dollyTo(orbit.goalRadius - 0.4);
  else if (e.key === '-' || e.key === '_') orbit.dollyTo(orbit.goalRadius + 0.4);
  else if (e.key === 'Home' || e.key === 'r' || e.key === 'R') { resetView(); e.preventDefault(); return; }
  else return;
  e.preventDefault();
  lastInteract = performance.now();
  wake();
});

const pinchDistance = () => { const [a, b] = [...pointers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };

canvas.addEventListener('pointerdown', (e) => {
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  lastInteract = performance.now();
  if (pointers.size === 2) {
    dragging = false; canvas.classList.remove('grabbing');
    pinch = { dist: pinchDistance(), radius: orbit.goalRadius };
    return;
  }
  dragging = true; lastX = e.clientX; lastY = e.clientY;
  canvas.setPointerCapture(e.pointerId);
  canvas.classList.add('grabbing');
  wake();
});
canvas.addEventListener('pointermove', (e) => {
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch && pointers.size === 2) {
    orbit.dollyTo(pinch.radius * (pinch.dist / Math.max(1, pinchDistance())));
    lastInteract = performance.now(); wake(); return;
  }
  if (!dragging) return;
  orbit.rotate(-(e.clientX - lastX) * 0.006, -(e.clientY - lastY) * 0.005);
  lastX = e.clientX; lastY = e.clientY; lastInteract = performance.now(); wake();
});
/** @param {PointerEvent} e */
const endDrag = (e) => {
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinch = null;
  if (pointers.size > 0) return;
  dragging = false; canvas.classList.remove('grabbing');
  if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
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
  if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
  failScene('lost');
});
canvas.addEventListener('webglcontextrestored', () => location.reload());
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
  orbit.dollyTo(orbit.goalRadius * Math.exp(e.deltaY * unit * 0.0012));
  lastInteract = performance.now(); wake();
}, { passive: false });
motionQuery.addEventListener('change', (e) => { reduceMotion = e.matches; wake(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });

// ---- camera & fox rig -----------------------------------------------------
function fitRadius() {
  const aspect = cssW / Math.max(1, cssH);
  if (aspect >= 1.25) return orbit.radius;
  return orbit.radius * Math.min(smallScreen.matches ? 1.5 : 1.95, Math.pow(1.25 / aspect, 0.72));
}

/** @param {number} groundY */
function placeCamera(groundY) {
  const tx = FOX_X + 0.16, ty = groundY + 0.74, tz = FOX_Z;
  const sp = Math.sin(orbit.phi), r = fitRadius();
  const ex = tx + r * sp * Math.cos(orbit.theta), ey = ty + r * Math.cos(orbit.phi), ez = tz + r * sp * Math.sin(orbit.theta);
  mat4LookAt(viewMat, [ex, ey, ez], [tx, ty, tz]);

  camRight.set([viewMat[0], viewMat[4], viewMat[8]]);
  camUp.set([viewMat[1], viewMat[5], viewMat[9]]);
  camForward.set([-viewMat[2], -viewMat[6], -viewMat[10]]);

  const visibleH = 2 * TAN_HALF_FOV * r;
  const shiftX = smallScreen.matches ? 0 : (Math.min(cachedRailPx, cssW * 0.45) * 0.5 * visibleH) / Math.max(1, cssH);
  const shiftY = smallScreen.matches ? visibleH * 0.045 : 0;
  viewMat[12] += shiftX;
  viewMat[13] += shiftY;

  camPos.set([ex - camRight[0] * shiftX - camUp[0] * shiftY, ey - camRight[1] * shiftX - camUp[1] * shiftY, ez - camRight[2] * shiftX - camUp[2] * shiftY]);
  camFillDir.set(vec3Normalize(camPos[0] - tx, camPos[1] - ty, camPos[2] - tz));
  mat4Multiply(vpMat, projMat, viewMat);
}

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
/** @param {number} cur @param {number} target @param {number} k @param {number} dt */
const damp = (cur, target, k, dt) => cur + (target - cur) * (1 - Math.exp(-k * dt));

/** @param {GpuMesh} mesh */
function drawMesh(mesh) {
  gl.bindVertexArray(mesh.vao);
  gl.drawElements(gl.TRIANGLES, mesh.indexCount, mesh.indexType, 0);
}

/** @param {SceneAssets} sc @param {number} t */
function updateFoxMatrices(sc, t) {
  const breathe = Math.sin(t * 1.4) * 0.5 + 0.5;
  mat4FromTRS(mFoxRoot, FOX_X, sc.groundY + Math.sin(t * 0.31) * 0.006, FOX_Z, 0, FOX_YAW, Math.sin(t * 0.23) * 0.009, 1, 1, 1);
  // [0]=body, [1]=head, [2]=tail, [3]=earL, [4]=earR
  const rots = [
    [0, 0, 0],
    [pose.hp + Math.sin(t * 0.53 + 0.4) * 0.008, pose.hy + Math.sin(t * 0.37) * 0.012, 0],
    [pose.tp, pose.ty, 0],
    [0, 0, pose.el],
    [0, 0, pose.er],
  ];
  for (let i = 0; i < sc.fox.length; i++) {
    const part = sc.fox[i], r = rots[i];
    if (!part.pivot) {
      mat4FromTRS(mTmp, 0, 0, 0, 0, 0, 0, 1, 1 + breathe * 0.018, 1 + breathe * 0.024);
    } else {
      const [px, py, pz] = part.pivot;
      mat4FromTRS(mTmp, px, py, pz, r[0], r[1], r[2], 1, 1, 1);
      mat4Translate(mTmp, mTmp, -px, -py, -pz);
    }
    mat4Multiply(part.mat, mFoxRoot, mTmp);
  }
}

/** @param {SceneAssets} sc @param {number} t */
function renderScene(sc, t) {
  // 0. Dual-layer shadow map (static forest once + dynamic fox via blit)
  if (staticShadowDirty || dynamicShadowDirty) {
    gl.useProgram(shadowProg.program);
    gl.uniformMatrix4fv(shadowProg.u.uLightVP, false, lightVP);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.depthMask(true);
    gl.disable(gl.BLEND); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
    gl.viewport(0, 0, shadowMap.size, shadowMap.size);

    if (staticShadowDirty) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, shadowMap.staticFbo);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.uniformMatrix4fv(shadowProg.u.uModel, false, identityMat);
      drawMesh(sc.props);
      staticShadowDirty = false;
      dynamicShadowDirty = true;
    }
    if (dynamicShadowDirty) {
      shadowMap.blitStaticToDynamic();
      gl.bindFramebuffer(gl.FRAMEBUFFER, shadowMap.dynamicFbo);
      for (const p of sc.fox) { gl.uniformMatrix4fv(shadowProg.u.uModel, false, p.mat); drawMesh(p.mesh); }
      dynamicShadowDirty = false;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  const toneMapDirect = grade ? 0 : 1;
  if (grade) grade.beginScene();
  else { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, bufW, bufH); }

  gl.depthMask(true);
  gl.clearColor(0.05, 0.07, 0.14, 1.0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

  // 1. Sky dome (3 verts, camera-basis ray)
  gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false);
  gl.useProgram(skyProg.program);
  gl.uniform3fv(skyProg.u.uCamForward, camForward);
  gl.uniform3fv(skyProg.u.uCamRight, camRight);
  gl.uniform3fv(skyProg.u.uCamUp, camUp);
  gl.uniform2f(skyProg.u.uFovAspect, TAN_HALF_FOV * (cssW / cssH), TAN_HALF_FOV);
  gl.uniform1i(skyProg.u.uToneMap, toneMapDirect);
  gl.bindVertexArray(emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);

  // 2. Stars (unified points shader, kind 0)
  gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.useProgram(pointsProg.program);
  gl.uniformMatrix4fv(pointsProg.u.uVP, false, vpMat);
  gl.uniform3fv(pointsProg.u.uCamPos, camPos);
  gl.uniform1i(pointsProg.u.uKind, 0);
  gl.uniform1f(pointsProg.u.uSize, 1.7 * dpr);
  gl.bindVertexArray(starVao);
  gl.drawArrays(gl.POINTS, 0, 260);

  // 3. Opaque voxel geometry
  gl.disable(gl.BLEND); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
  gl.depthFunc(gl.LESS); gl.depthMask(true);
  gl.useProgram(voxelProg.program);
  gl.uniformMatrix4fv(voxelProg.u.uVP, false, vpMat);
  gl.uniformMatrix4fv(voxelProg.u.uLightVP, false, lightVP);
  gl.uniform3fv(voxelProg.u.uCamPos, camPos);
  gl.uniform3fv(voxelProg.u.uCamFillDir, camFillDir);
  gl.uniform2f(voxelProg.u.uShadowTexel, 1 / shadowMap.size, 1 / shadowMap.size);
  gl.uniform1i(voxelProg.u.uToneMap, toneMapDirect);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, shadowMap.texture);
  gl.uniform1i(voxelProg.u.uShadowMap, 0);

  gl.uniformMatrix4fv(voxelProg.u.uModel, false, identityMat);
  drawMesh(sc.ground);
  drawMesh(sc.props);
  for (const p of sc.fox) { gl.uniformMatrix4fv(voxelProg.u.uModel, false, p.mat); drawMesh(p.mesh); }

  // 4. Transparent atmosphere (billboards + GPU particles)
  gl.enable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.depthMask(false);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
  gl.useProgram(spriteProg.program);
  gl.uniformMatrix4fv(spriteProg.u.uVP, false, vpMat);
  gl.uniform3fv(spriteProg.u.uCamRight, camRight);
  gl.uniform3fv(spriteProg.u.uCamUp, camUp);
  gl.uniform3fv(spriteProg.u.uCamPos, camPos);
  gl.bindVertexArray(emptyVao);

  // 4a. Sun glows (mode 0)
  gl.uniform1i(spriteProg.u.uMode, 0);
  gl.uniform3f(spriteProg.u.uCenter, GLOW_DIR[0] * 48, GLOW_DIR[1] * 48, GLOW_DIR[2] * 48);
  gl.uniform1f(spriteProg.u.uRot, 0);
  for (const g of SUN_GLOWS) {
    gl.uniform2f(spriteProg.u.uScale, g.scale, g.scale);
    gl.uniform4fv(spriteProg.u.uInner, g.inner);
    gl.uniform4fv(spriteProg.u.uMid, g.mid);
    gl.uniform4fv(spriteProg.u.uOuter, g.outer);
    gl.uniform1f(spriteProg.u.uMidStop, g.midStop);
    gl.uniform1f(spriteProg.u.uOpacity, g.base + Math.sin(t * g.freq + g.phase) * g.amp);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  // 4b. Light shafts (mode 1)
  gl.uniform1i(spriteProg.u.uMode, 1);
  for (const s of SHAFTS) {
    gl.uniform3f(spriteProg.u.uCenter, s.pos[0], s.pos[1], s.pos[2]);
    gl.uniform2f(spriteProg.u.uScale, s.scale[0], s.scale[1]);
    gl.uniform1f(spriteProg.u.uRot, s.rot);
    gl.uniform1f(spriteProg.u.uOpacity, s.base * (0.82 + Math.sin(t * 0.18 + s.phase) * 0.18));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  // 4c. Ground mist (mode 2, alpha blend)
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.uniform1i(spriteProg.u.uMode, 2);
  gl.uniform2f(spriteProg.u.uScale, 13, 2.6);
  gl.uniform4fv(spriteProg.u.uInner, MIST_GRAD.inner);
  gl.uniform4fv(spriteProg.u.uMid, MIST_GRAD.mid);
  gl.uniform4fv(spriteProg.u.uOuter, MIST_GRAD.outer);
  gl.uniform1f(spriteProg.u.uMidStop, 0.35);
  for (const m of MISTS) {
    gl.uniform3f(spriteProg.u.uCenter, m.baseX + Math.sin(t * 0.09 + m.phase) * 0.9 * m.drift, m.y, m.z);
    gl.uniform1f(spriteProg.u.uOpacity, m.opacity);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  // 4d. Falling snow (kind 1) & frost sparks (kind 2)
  gl.useProgram(pointsProg.program);
  gl.uniform1f(pointsProg.u.uTime, t);
  gl.uniform1i(pointsProg.u.uKind, 1);
  gl.uniform1f(pointsProg.u.uSize, 2.6 * dpr);
  gl.uniform1f(pointsProg.u.uOpacity, 0.72);
  gl.bindVertexArray(snowVao);
  gl.drawArrays(gl.POINTS, 0, SNOW_N);

  gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
  gl.uniform1i(pointsProg.u.uKind, 2);
  gl.uniform1f(pointsProg.u.uSize, 5.5 * dpr);
  gl.uniform1f(pointsProg.u.uOpacity, 0.32 + Math.sin(t * 0.8) * 0.1);
  gl.bindVertexArray(sparkVao);
  gl.drawArrays(gl.POINTS, 0, SPARK_N);

  gl.bindVertexArray(null);
  gl.depthMask(true);

  // 5. Post-processing grade
  if (grade) {
    const facing = camForward[0] * GLOW_DIR[0] + camForward[1] * GLOW_DIR[1] + camForward[2] * GLOW_DIR[2];
    if (facing > 0) {
      const p = vec3Project(GLOW_DIR[0] * 48, GLOW_DIR[1] * 48, GLOW_DIR[2] * 48, vpMat);
      grade.setSun(clamp01(p[0] * 0.5 + 0.5), clamp01(p[1] * 0.5 + 0.5));
    } else grade.setSun(0.34, 0.88);
    grade.endSceneAndComposite();
  }
}

// ---- demand-driven loop (0% GPU/CPU when paused & settled) ----------------
/** @param {number} now */
function animate(now) {
  rafId = 0;
  if (document.hidden || !assets) return;
  const dt = Math.min(Math.max(0, (now - lastFrameTime) * 0.001), 0.05);
  lastFrameTime = now;

  const moving = motionOn && !reduceMotion;
  if (moving) {
    tAcc += dt;
    dynamicShadowDirty = true;
    pose.beatT += dt;
    if (pose.beatT > GESTURES[pose.beat].dur) {
      pose.beatT = 0;
      pose.beat = (pose.beat + 1) % GESTURES.length;
      if (Math.random() < 0.3) pose.beat = Math.floor(Math.random() * GESTURES.length);
    }
    const g = GESTURES[pose.beat];
    pose.hy = damp(pose.hy, g.h[0], 9, dt); pose.hp = damp(pose.hp, g.h[1], 9, dt);
    pose.ty = damp(pose.ty, g.t[0], 3.2, dt); pose.tp = damp(pose.tp, g.t[1], 3.2, dt);
    pose.el = damp(pose.el, g.e[0], 22, dt); pose.er = damp(pose.er, g.e[1], 22, dt);
  }

  const drift = moving && !pointerInside && now - lastInteract > 3200 && !dragging;
  orbit.advance(dt, reduceMotion ? 'snap' : drift ? 'drift' : 'settle');

  if (moving || !orbit.isSettled || dirty) {
    dirty = false;
    placeCamera(assets.groundY);
    updateFoxMatrices(assets, tAcc);
    renderScene(assets, tAcc);
    if (!ready) { ready = true; html.classList.remove('is-warming'); html.classList.add('is-ready'); }
  }
  if (moving || !orbit.isSettled || dragging) rafId = requestAnimationFrame(animate);
}

// ---- boot off-thread in Web Worker (with inline fallback) -----------------
/**
 * @param {{
 *   groundY: number, terrain: MeshData, props: MeshData,
 *   fox: { body: MeshData, head: { geometry: MeshData, pivot: readonly [number, number, number] },
 *          tail: { geometry: MeshData, pivot: readonly [number, number, number] },
 *          earL: { geometry: MeshData, pivot: readonly [number, number, number] },
 *          earR: { geometry: MeshData, pivot: readonly [number, number, number] } }
 * }} payload
 */
function mountScene(payload) {
  const { body, head, tail, earL, earR } = payload.fox;
  assets = {
    groundY: payload.groundY,
    ground: createVoxelMesh(gl, payload.terrain),
    props: createVoxelMesh(gl, payload.props),
    fox: [
      { mesh: createVoxelMesh(gl, body), pivot: null, mat: mat4Create() },
      { mesh: createVoxelMesh(gl, head.geometry), pivot: head.pivot, mat: mat4Create() },
      { mesh: createVoxelMesh(gl, tail.geometry), pivot: tail.pivot, mat: mat4Create() },
      { mesh: createVoxelMesh(gl, earL.geometry), pivot: earL.pivot, mat: mat4Create() },
      { mesh: createVoxelMesh(gl, earR.geometry), pivot: earR.pivot, mat: mat4Create() },
    ],
  };
  staticShadowDirty = true;
  dynamicShadowDirty = true;
  wake();
}

async function bootInline() {
  const [{ buildFox }, { buildTerrain, buildForestProps }] = await Promise.all([import('./fox.js'), import('./forest.js')]);
  const terrain = buildTerrain();
  mountScene({ groundY: terrain.heightAt(0, 0), terrain: terrain.geometry, props: buildForestProps(terrain, { x: 0, z: 0 }), fox: buildFox(0.04) });
}

if (typeof Worker !== 'undefined') {
  try {
    const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => { worker.terminate(); mountScene(e.data); };
    worker.onerror = () => { worker.terminate(); void bootInline(); };
    worker.postMessage(null);
  } catch { void bootInline(); }
} else void bootInline();
