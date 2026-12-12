// Minimal WebGL2 engine and 5 unified GLSL ES 3.00 shaders for Zorro.

/** @typedef {import('./voxel.js').MeshData} MeshData */
/** @typedef {{ program: WebGLProgram, u: Record<string, WebGLUniformLocation | null> }} ProgramInfo */
/** @typedef {{ vao: WebGLVertexArrayObject, indexCount: number, indexType: number }} GpuMesh */

/** @param {WebGL2RenderingContext} gl @param {number} type @param {string} src */
function compileShader(gl, type, src) {
  const sh = gl.createShader(type);
  if (!sh) throw new Error('WebGL2 failed to create shader.');
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error(`Shader compile error: ${log}`);
  }
  return sh;
}

/**
 * @param {WebGL2RenderingContext} gl @param {string} vsSrc @param {string} fsSrc
 * @param {readonly string[]} uniforms @returns {ProgramInfo}
 */
export function createProgram(gl, vsSrc, fsSrc, uniforms) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const program = gl.createProgram();
  if (!program) throw new Error('WebGL2 failed to create program.');
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw new Error(`Program link error: ${log}`);
  }
  /** @type {Record<string, WebGLUniformLocation | null>} */
  const u = {};
  for (const name of uniforms) u[name] = gl.getUniformLocation(program, name);
  return { program, u };
}

/**
 * Upload compact indexed voxel geometry to a VAO (Float32 pos, Int8 nrm, Uint16 col).
 * @param {WebGL2RenderingContext} gl @param {MeshData} data @returns {GpuMesh}
 */
export function createVoxelMesh(gl, data) {
  const vao = gl.createVertexArray();
  if (!vao) throw new Error('WebGL2 failed to create VAO.');
  gl.bindVertexArray(vao);

  /** @type {[ArrayBufferView, number, boolean][]} */
  const attribs = [
    [data.positions, gl.FLOAT, false],
    [data.normals, gl.BYTE, true],
    [data.colors, gl.UNSIGNED_SHORT, true],
  ];
  for (let i = 0; i < attribs.length; i++) {
    const [arr, type, norm] = attribs[i];
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, 3, type, norm, 0, 0);
  }

  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data.indices, gl.STATIC_DRAW);
  gl.bindVertexArray(null);

  return {
    vao,
    indexCount: data.indexCount,
    indexType: data.indices instanceof Uint16Array ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT,
  };
}

/**
 * Create a VAO from one or more Float32Array vec3 attributes.
 * @param {WebGL2RenderingContext} gl @param {...Float32Array} arrays
 */
export function createPointVao(gl, ...arrays) {
  const vao = gl.createVertexArray();
  if (!vao) throw new Error('WebGL2 failed to create point VAO.');
  gl.bindVertexArray(vao);
  for (let i = 0; i < arrays.length; i++) {
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, arrays[i], gl.STATIC_DRAW);
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 0, 0);
  }
  gl.bindVertexArray(null);
  return vao;
}

/**
 * Dual-layer shadow map: static forest depth (baked once) + dynamic depth (blitted + fox) with HW PCF.
 * @param {WebGL2RenderingContext} gl @param {number} size
 */
export function createShadowMap(gl, size) {
  /** @param {boolean} compare */
  function makeDepth(compare) {
    const tex = gl.createTexture(), fbo = gl.createFramebuffer();
    if (!tex || !fbo) throw new Error('WebGL2 failed to create shadow map.');
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, currentSize, currentSize);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, compare ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, compare ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (compare) {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tex, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex, fbo };
  }

  let currentSize = size;
  let stat = makeDepth(false);
  let dyn = makeDepth(true);

  return {
    get size() { return currentSize; },
    get staticFbo() { return stat.fbo; },
    get dynamicFbo() { return dyn.fbo; },
    get texture() { return dyn.tex; },
    blitStaticToDynamic() {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, stat.fbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, dyn.fbo);
      gl.blitFramebuffer(0, 0, currentSize, currentSize, 0, 0, currentSize, currentSize, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    },
    /** @param {number} nextSize */
    resize(nextSize) {
      if (nextSize === currentSize) return false;
      gl.deleteTexture(stat.tex); gl.deleteFramebuffer(stat.fbo);
      gl.deleteTexture(dyn.tex);  gl.deleteFramebuffer(dyn.fbo);
      currentSize = nextSize;
      stat = makeDepth(false);
      dyn = makeDepth(true);
      return true;
    },
  };
}

// ---------------------------------------------------------------------------
// 5 Unified GLSL ES 3.00 Shaders
// ---------------------------------------------------------------------------

export const SHADOW_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
uniform mat4 uLightVP, uModel;
void main() { gl_Position = uLightVP * (uModel * vec4(aPos, 1.0)); }`;

export const SHADOW_FS = `#version 300 es
precision highp float;
precision highp int;
void main() {}`;

export const VOXEL_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
uniform mat4 uVP, uModel, uLightVP;
out vec3 vWorldPos, vNormal, vColor;
out vec4 vShadowCoord;
void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize(mat3(uModel) * aNormal);
  vColor = aColor;
  vShadowCoord = uLightVP * vec4(wp.xyz + vNormal * 0.055, 1.0);
  gl_Position = uVP * wp;
}`;

export const VOXEL_FS = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 vWorldPos, vNormal, vColor;
in vec4 vShadowCoord;
uniform vec3 uCamPos, uCamFillDir;
uniform vec2 uShadowTexel;
uniform sampler2DShadow uShadowMap;
uniform int uToneMap, uSubject;
out vec4 fragColor;

const float INV_PI = 0.31830988618;
const vec3 HEMI_SKY    = vec3(0.223228, 0.313989, 0.745404);
const vec3 HEMI_GROUND = vec3(0.158961, 0.149960, 0.238398);
const vec3 SUN_DIR     = normalize(vec3(-0.20, 0.40, 0.89));
const vec3 SUN_COL     = vec3(1.000000, 0.391573, 0.090842) * 4.2;
const vec3 FILL_DIR    = normalize(vec3(3.4, 5.0, -9.4));
const vec3 FILL_COL    = vec3(0.391573, 0.552011, 1.000000) * 0.34;
const vec3 BOUNCE_DIR  = normalize(vec3(3.0, 1.1, -8.0));
const vec3 BOUNCE_COL  = vec3(1.000000, 0.571125, 0.323143) * 0.95;
const vec3 CAM_COL     = vec3(1.000000, 0.672443, 0.456411) * 0.50;
const vec3 RIM_DIR     = normalize(vec3(-7.0, 3.2, -6.0));
const vec3 RIM_COL     = vec3(0.254152, 0.391573, 1.000000) * 0.70;

float sampleShadow(vec4 sc) {
  vec3 p = sc.xyz / sc.w * 0.5 + 0.5;
  if (any(lessThan(p.xy, vec2(0.0))) || any(greaterThan(p.xy, vec2(1.0))) || p.z > 1.0) return 1.0;
  float z = p.z - 0.0006, s = 0.0;
  for (int x = -1; x <= 1; x++)
    for (int y = -1; y <= 1; y++)
      s += texture(uShadowMap, vec3(p.xy + vec2(x, y) * uShadowTexel, z));
  return s * (1.0 / 9.0);
}

vec3 acesSRGB(vec3 c) {
  const mat3 mIn = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
  const mat3 mOut = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
  c = mIn * (c * (1.16 / 0.6));
  c = clamp(mOut * ((c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081)), 0.0, 1.0);
  return mix(1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, c * 12.92, step(c, vec3(0.0031308)));
}

void main() {
  vec3 n = normalize(vNormal);
  vec3 irr = mix(HEMI_GROUND, HEMI_SKY, 0.5 * n.y + 0.5);
  irr += max(dot(n, SUN_DIR), 0.0) * SUN_COL * sampleShadow(vShadowCoord);
  irr += max(dot(n, FILL_DIR), 0.0) * FILL_COL;
  irr += max(dot(n, BOUNCE_DIR), 0.0) * BOUNCE_COL;
  irr += max(dot(n, uCamFillDir), 0.0) * CAM_COL;
  irr += max(dot(n, RIM_DIR), 0.0) * RIM_COL;

  vec3 dv = vWorldPos - uCamPos;
  vec3 col = vColor * irr * INV_PI;
  if (uSubject == 1) {
    // Broad portrait fill and a grazing amber edge on the raised fur.
    float edge = pow(1.0 - abs(dot(n, normalize(dv))), 3.0);
    col += vColor * (vec3(0.65, 0.34, 0.18) + edge * vec3(0.95, 0.47, 0.21));
  } else {
    float depth = max(0.0, length(dv) - length(uCamPos) + 0.6);
    float haze = 1.0 - exp(-0.012 * depth * depth);
    float glow = pow(max(dot(normalize(dv), normalize(vec3(-0.76, 0.14, 0.65))), 0.0), 14.0);
    vec3 mist = mix(vec3(0.115, 0.205, 0.35), vec3(0.92, 0.39, 0.18), glow);
    col = mix(col * vec3(0.68, 0.84, 1.06), mist, haze);
    vec2 underbody = vec2(vWorldPos.x, (vWorldPos.z + 0.22*vWorldPos.x)*2.8);
    col *= 1.0 - 0.42*exp(-dot(underbody,underbody)*1.8);
  }
  fragColor = vec4(uToneMap == 1 ? acesSRGB(col) : col, 1.0);
}`;

// Procedural sky dome via fullscreen triangle + camera basis (zero mat4Invert, 3 verts)
export const SKY_VS = `#version 300 es
out vec2 vNdc;
void main() {
  vec2 p = vec2((gl_VertexID == 1) ? 3.0 : -1.0, (gl_VertexID == 2) ? 3.0 : -1.0);
  vNdc = p;
  gl_Position = vec4(p, 1.0, 1.0);
}`;

export const SKY_FS = `#version 300 es
precision highp float;
in vec2 vNdc;
uniform vec3 uSunDir, uCamForward, uCamRight, uCamUp;
uniform vec2 uFovAspect;
uniform int uToneMap;
out vec4 fragColor;

void main() {
  vec3 dir = normalize(uCamForward + uCamRight * (vNdc.x * uFovAspect.x) + uCamUp * (vNdc.y * uFovAspect.y));
  float az = atan(-dir.x, dir.z);
  float x = floor(az * 470.0) / 470.0;
  float y = dir.y;
  float sun = distance(dir, uSunDir);
  float warmth = exp(-sun * 3.7);
  vec3 col = mix(vec3(0.99,0.42,0.21), vec3(0.064,0.105,0.27), smoothstep(0.02,0.30,y));
  col += vec3(0.65,0.31,0.095) * warmth;
  col += vec3(0.65,0.34,0.16)*exp(-sun*14.0);
  float disc = min(0.050, uFovAspect.x * 0.205);
  col = mix(col, vec3(1.0,0.92,0.58), 1.0-smoothstep(disc,disc+0.0015,sun));
  // Stepped distant ridges, with a second layer of tiny spruce silhouettes.
  float ridge = (uFovAspect.x < 0.35 ? 0.013 : 0.077) + 0.037*sin(x*18.0) + 0.013*sin(x*49.0) + 0.005*sin(x*147.0);
  if (y < ridge) col = mix(vec3(0.18,0.19,0.37), vec3(1.0,0.46,0.24), warmth);
  float tree = fract(sin(floor(x*105.0)*43.7)*4375.5);
  float hill = (uFovAspect.x < 0.35 ? -0.03 : 0.023) + 0.028*sin(x*13.0+1.5) + 0.01*cos(x*36.0);
  hill += (0.009+0.026*tree)*(1.0-abs(fract(x*105.0)*2.0-1.0));
  if (y < hill) col = mix(vec3(0.057,0.105,0.21), vec3(0.84,0.30,0.18), warmth);
  if (uToneMap == 1) col = mix(1.055 * pow(max(col, 0.0), vec3(1.0 / 2.4)) - 0.055, col * 12.92, step(col, vec3(0.0031308)));
  fragColor = vec4(col, 1.0);
}`;

// Unified GPU particles: uKind 0 = stars, 1 = falling snow, 2 = frost sparks
export const POINTS_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aVel;
uniform mat4 uVP;
uniform vec3 uCamPos;
uniform float uTime, uSize;
uniform int uKind;
out float vFog;
void main() {
  vec3 p = aPos;
  vFog = 0.0;
  if (uKind == 1) {
    const vec3 BOX = vec3(24.0, 13.0, 24.0);
    p = aPos + aVel * uTime;
    p.x = mod(p.x + 12.0, BOX.x) - 12.0;
    p.y = mod(p.y + 1.4,  BOX.y) - 1.4;
    p.z = mod(p.z + 12.0, BOX.z) - 12.0;
    vec3 dv = p - uCamPos;
    vFog = 1.0 - exp(-(0.054 * 0.054) * dot(dv, dv));
  } else if (uKind == 2) {
    float a = uTime * 0.004, c = cos(a), s = sin(a);
    p = vec3(aPos.x * c + aPos.z * s, aPos.y, -aPos.x * s + aPos.z * c);
  }
  gl_Position = uVP * vec4(p, 1.0);
  gl_PointSize = uSize * (uKind == 1 ? clamp(7.0 / max(gl_Position.w, 0.1), 0.65, 4.5) : 1.0);
}`;

export const POINTS_FS = `#version 300 es
precision highp float;
precision highp int;
in float vFog;
uniform int uKind;
uniform float uOpacity;
out vec4 fragColor;
void main() {
  if (uKind == 0) {
    fragColor = vec4(0.520996, 0.630757, 1.0, 0.5);
    return;
  }
  float r = length(gl_PointCoord - 0.5) * 2.0;
  if (r > 1.0) discard;
  float a = (r < 0.35) ? mix(1.0, 0.85, r / 0.35) : mix(0.85, 0.0, (r - 0.35) / 0.65);
  vec3 col = (uKind == 1)
    ? mix(vec3(1.0), vec3(0.539479, 0.376262, 0.381326), clamp(vFog, 0.0, 1.0))
    : vec3(1.0, 0.693872, 0.391573);
  fragColor = vec4(col, a * uOpacity);
}`;

// Unified procedural billboards: uMode 1 = light shaft, 2 = ground mist
export const SPRITE_VS = `#version 300 es
uniform mat4 uVP;
uniform vec3 uCamRight, uCamUp, uCamPos, uCenter;
uniform vec2 uScale;
uniform float uRot;
uniform int uMode;
out vec2 vUv;
void main() {
  const vec2 corners[4] = vec2[4](vec2(-0.5, -0.5), vec2(0.5, -0.5), vec2(-0.5, 0.5), vec2(0.5, 0.5));
  vec2 c = corners[gl_VertexID];
  vUv = c + 0.5;
  vec3 wp;
  if (uMode == 2) {
    vec2 toCam = normalize(vec2(uCamPos.x - uCenter.x, uCamPos.z - uCenter.z));
    wp = uCenter + vec3(toCam.y, 0.0, -toCam.x) * (c.x * uScale.x) + vec3(0.0, c.y * uScale.y, 0.0);
  } else {
    float cs = cos(uRot), sn = sin(uRot);
    vec2 p = vec2(c.x * cs - c.y * sn, c.x * sn + c.y * cs) * uScale;
    wp = uCenter + uCamRight * p.x + uCamUp * p.y;
  }
  gl_Position = uVP * vec4(wp, 1.0);
}`;

export const SPRITE_FS = `#version 300 es
precision highp float;
precision highp int;
in vec2 vUv;
uniform int uMode;
uniform vec4 uInner, uMid, uOuter;
uniform float uMidStop, uOpacity;
out vec4 fragColor;
void main() {
  if (uMode == 1) {
    float y = 1.0 - vUv.y;
    vec4 v = (y < 0.22) ? mix(vec4(1.0, 0.672, 0.305, 0.0),  vec4(1.0, 0.672, 0.305, 0.62), y / 0.22)
           : (y < 0.62) ? mix(vec4(1.0, 0.672, 0.305, 0.62), vec4(1.0, 0.552, 0.223, 0.24), (y - 0.22) / 0.40)
                        : mix(vec4(1.0, 0.552, 0.223, 0.24), vec4(1.0, 0.456, 0.188, 0.0),  (y - 0.62) / 0.38);
    float h = max(0.0, 1.0 - abs(vUv.x - 0.5) * 2.0);
    fragColor = vec4(v.rgb * vec3(1.0, 0.584078, 0.262251), v.a * h * uOpacity);
    return;
  }
  float r = length(vUv - 0.5) * 2.0;
  if (r > 1.0) discard;
  vec4 g = (r < uMidStop) ? mix(uInner, uMid, r / uMidStop) : mix(uMid, uOuter, (r - uMidStop) / (1.0 - uMidStop));
  g.rgb *= vec3(0.806952, 0.854993, 0.964686);
  fragColor = vec4(g.rgb, g.a * uOpacity);
}`;
