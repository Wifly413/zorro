// Self-contained WebGL2 cinematic finish:
// MSAA scene target, bright-pass, dual-radius blur, crepuscular rays, static grain and sRGB.

import { createProgram } from './gl.js';

const QUAD_VS = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID == 1) ? 3.0 : -1.0, (gl_VertexID == 2) ? 3.0 : -1.0);
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const BRIGHT_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D tSrc;
out vec4 fragColor;
void main() {
  vec3 c = texture(tSrc, vUv).rgb;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  fragColor = vec4(c * (max(l - 0.62, 0.0) / max(l, 0.0001)), 1.0);
}`;

const BLUR_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D tSrc;
uniform vec2 uStep;
out vec4 fragColor;
void main() {
  const float w[5] = float[5](0.2270, 0.1946, 0.1216, 0.0540, 0.0162);
  vec3 s = texture(tSrc, vUv).rgb * w[0];
  for (int i = 1; i < 5; i++) {
    vec2 o = uStep * float(i);
    s += (texture(tSrc, vUv - o).rgb + texture(tSrc, vUv + o).rgb) * w[i];
  }
  fragColor = vec4(s, 1.0);
}`;

const COMPOSITE_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D tScene, tTight, tWide;
uniform vec2 uRes, uSun;
out vec4 fragColor;

vec3 toSRGB(vec3 c) {
  c = max(c, vec3(0.0));
  return mix(1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, c * 12.92, step(c, vec3(0.0031308)));
}

void main() {
  vec3 base = texture(tScene, vUv).rgb;
  vec3 bloom = texture(tTight, vUv).rgb * 0.62 + texture(tWide, vUv).rgb * 0.48;
  vec3 c = base + bloom * 0.40;

  vec2 delta = (vUv - uSun) * (0.28 / 24.0), p = vUv;
  float decay = 1.0;
  vec3 rays = vec3(0.0);
  for (int i = 0; i < 24; i++) {
    p -= delta;
    rays += texture(tTight, clamp(p, 0.0, 1.0)).rgb * decay;
    decay *= 0.955;
  }
  c += (rays / 24.0) * 0.85;

  // static grain: no time term so a paused plate stays byte-stable
  c += (fract(sin(dot(vUv * uRes, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.006;
  fragColor = vec4(toSRGB(max(c, vec3(0.0))), 1.0);
}`;

/** @typedef {{ fbo: WebGLFramebuffer, tex: WebGLTexture, depth: WebGLRenderbuffer | null }} RT */

/** @param {WebGL2RenderingContext} gl */
export function createGrade(gl) {
  const brightProg = createProgram(gl, QUAD_VS, BRIGHT_FS, ['tSrc']);
  const blurProg = createProgram(gl, QUAD_VS, BLUR_FS, ['tSrc', 'uStep']);
  const compProg = createProgram(gl, QUAD_VS, COMPOSITE_FS, ['tScene', 'tTight', 'tWide', 'uRes', 'uSun']);
  const emptyVao = gl.createVertexArray();
  if (!emptyVao) throw new Error('WebGL2 failed to create fullscreen VAO.');

  /** @param {boolean} withDepth @returns {RT} */
  function makeRT(withDepth) {
    const fbo = gl.createFramebuffer(), tex = gl.createTexture();
    if (!fbo || !tex) throw new Error('WebGL2 failed to create render target.');
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);

    let depth = null;
    if (withDepth) {
      depth = gl.createRenderbuffer();
      if (!depth) throw new Error('WebGL2 failed to create depth renderbuffer.');
      gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, 1, 1);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    }
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error('Render target framebuffer incomplete.');
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fbo, tex, depth };
  }

  // Optional 4x MSAA scene FBO resolved into sceneRT
  const samples = Math.min(4, /** @type {number} */ (gl.getParameter(gl.MAX_SAMPLES)) || 0);
  /** @type {{ fbo: WebGLFramebuffer, colorRb: WebGLRenderbuffer, depthRb: WebGLRenderbuffer } | null} */
  let msaa = null;
  if (samples >= 2) {
    const fbo = gl.createFramebuffer(), colorRb = gl.createRenderbuffer(), depthRb = gl.createRenderbuffer();
    if (fbo && colorRb && depthRb) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.bindRenderbuffer(gl.RENDERBUFFER, colorRb);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA8, 1, 1);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, colorRb);
      gl.bindRenderbuffer(gl.RENDERBUFFER, depthRb);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, 1, 1);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthRb);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) msaa = { fbo, colorRb, depthRb };
      else { gl.deleteFramebuffer(fbo); gl.deleteRenderbuffer(colorRb); gl.deleteRenderbuffer(depthRb); }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
  }

  const sceneRT = makeRT(!msaa);
  const [brightRT, tmp1, tightRT, tmp2, wideRT] = Array.from({ length: 5 }, () => makeRT(false));
  const quarterRTs = [brightRT, tmp1, tightRT, tmp2, wideRT];

  let W = 1, H = 1, bw = 1, bh = 1, sunX = 0.5, sunY = 0.85;

  /** @param {RT} rt @param {number} w @param {number} h */
  function resizeRT(rt, w, h) {
    gl.bindTexture(gl.TEXTURE_2D, rt.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    if (rt.depth) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, rt.depth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    }
  }

  return {
    /** @param {number} w @param {number} h */
    setSize(w, h) {
      W = Math.max(1, Math.floor(w)); H = Math.max(1, Math.floor(h));
      bw = Math.max(1, Math.floor(W / 4)); bh = Math.max(1, Math.floor(H / 4));
      if (msaa) {
        gl.bindRenderbuffer(gl.RENDERBUFFER, msaa.colorRb);
        gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA8, W, H);
        gl.bindRenderbuffer(gl.RENDERBUFFER, msaa.depthRb);
        gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, W, H);
      }
      resizeRT(sceneRT, W, H);
      for (const rt of quarterRTs) resizeRT(rt, bw, bh);
    },
    /** @param {number} x @param {number} y */
    setSun(x, y) { sunX = x; sunY = y; },
    beginScene() {
      gl.bindFramebuffer(gl.FRAMEBUFFER, msaa ? msaa.fbo : sceneRT.fbo);
      gl.viewport(0, 0, W, H);
    },
    endSceneAndComposite() {
      if (msaa) {
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, msaa.fbo);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, sceneRT.fbo);
        gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      }
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.depthMask(false);
      gl.bindVertexArray(emptyVao);

      // 1. Bright-pass
      gl.bindFramebuffer(gl.FRAMEBUFFER, brightRT.fbo);
      gl.viewport(0, 0, bw, bh);
      gl.useProgram(brightProg.program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, sceneRT.tex);
      gl.uniform1i(brightProg.u.tSrc, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // 2. Tight + wide separable blurs
      gl.useProgram(blurProg.program);
      gl.uniform1i(blurProg.u.tSrc, 0);
      /** @type {[RT, RT, number, number][]} */
      const passes = [
        [brightRT, tmp1, 1 / (W / 4), 0], [tmp1, tightRT, 0, 1 / (H / 4)],
        [brightRT, tmp2, 3 / (W / 4), 0], [tmp2, wideRT,  0, 3 / (H / 4)],
      ];
      for (const [src, dst, sx, sy] of passes) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
        gl.bindTexture(gl.TEXTURE_2D, src.tex);
        gl.uniform2f(blurProg.u.uStep, sx, sy);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }

      // 3. Composite to screen
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, W, H);
      gl.useProgram(compProg.program);
      const texs = [sceneRT.tex, tightRT.tex, wideRT.tex];
      const unis = [compProg.u.tScene, compProg.u.tTight, compProg.u.tWide];
      for (let i = 0; i < 3; i++) {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, texs[i]);
        gl.uniform1i(unis[i], i);
      }
      gl.uniform2f(compProg.u.uRes, W, H);
      gl.uniform2f(compProg.u.uSun, sunX, sunY);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.bindVertexArray(null);
      gl.depthMask(true);
    },
  };
}
