import * as THREE from 'three';

// A small, self-contained cinematic finish: bright-pass, two blur radii and a
// composite with a cool/warm grade and static grain. No external assets.
const VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const BRIGHT = `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D tSrc;
  uniform float uThreshold;
  void main() {
    vec3 c = texture2D(tSrc, vUv).rgb;
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float k = max(l - uThreshold, 0.0) / max(l, 0.0001);
    gl_FragColor = vec4(c * k, 1.0);
  }
`;

const BLUR = `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D tSrc;
  uniform vec2 uStep;
  void main() {
    vec3 s = vec3(0.0);
    s += texture2D(tSrc, vUv - uStep * 4.0).rgb * 0.0162;
    s += texture2D(tSrc, vUv - uStep * 3.0).rgb * 0.0540;
    s += texture2D(tSrc, vUv - uStep * 2.0).rgb * 0.1216;
    s += texture2D(tSrc, vUv - uStep).rgb * 0.1946;
    s += texture2D(tSrc, vUv).rgb * 0.2270;
    s += texture2D(tSrc, vUv + uStep).rgb * 0.1946;
    s += texture2D(tSrc, vUv + uStep * 2.0).rgb * 0.1216;
    s += texture2D(tSrc, vUv + uStep * 3.0).rgb * 0.0540;
    s += texture2D(tSrc, vUv + uStep * 4.0).rgb * 0.0162;
    gl_FragColor = vec4(s, 1.0);
  }
`;

const COMPOSITE = `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D tScene, tTight, tWide;
  uniform vec2 uRes;
  uniform vec2 uSun;
  uniform float uBloom;
  uniform float uRays;
  vec3 toSRGB(vec3 c) {
    c = max(c, vec3(0.0));
    return mix(1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, c * 12.92, step(c, vec3(0.0031308)));
  }
  void main() {
    vec3 base = texture2D(tScene, vUv).rgb;
    vec3 bloom = texture2D(tTight, vUv).rgb * 0.62 + texture2D(tWide, vUv).rgb * 0.48;
    vec3 c = base + bloom * uBloom;

    // crepuscular rays: walk from this pixel toward the sun through the
    // bright-pass, so the light streaks only where the sky is actually open
    vec2 delta = (vUv - uSun) * (0.28 / 24.0);
    vec2 p = vUv;
    float decay = 1.0;
    vec3 rays = vec3(0.0);
    for (int i = 0; i < 24; i++) {
      p -= delta;
      rays += texture2D(tTight, clamp(p, 0.0, 1.0)).rgb * decay;
      decay *= 0.955;
    }
    c += (rays / 24.0) * uRays;

    // static on purpose: no time term, so a paused plate stays byte-stable
    float g = fract(sin(dot(vUv * uRes, vec2(12.9898, 78.233))) * 43758.5453);
    c += (g - 0.5) * 0.006;

    gl_FragColor = vec4(toSRGB(max(c, vec3(0.0))), 1.0);
  }
`;

export function createGrade(renderer) {
  const opts = {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    depthBuffer: false,
    stencilBuffer: false,
  };
  const mk = (depth) => new THREE.WebGLRenderTarget(1, 1, { ...opts, depthBuffer: !!depth });
  const sceneRT = mk(true);
  const brightRT = mk(false);
  const tmp1 = mk(false);
  const tightRT = mk(false);
  const tmp2 = mk(false);
  const wideRT = mk(false);

  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial());
  const quadScene = new THREE.Scene();
  quadScene.add(quad);
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const material = (fragmentShader, uniforms) => new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader,
    uniforms,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const brightMat = material(BRIGHT, {
    tSrc: { value: null },
    uThreshold: { value: 0.62 },
  });
  const blurMat = material(BLUR, {
    tSrc: { value: null },
    uStep: { value: new THREE.Vector2() },
  });
  const compMat = material(COMPOSITE, {
    tScene: { value: sceneRT.texture },
    tTight: { value: tightRT.texture },
    tWide: { value: wideRT.texture },
    uRes: { value: new THREE.Vector2(1, 1) },
    uBloom: { value: 0.40 },
    uSun: { value: new THREE.Vector2(0.5, 0.85) },
    uRays: { value: 0.85 },
  });

  let W = 1;
  let H = 1;

  function pass(mat, target) {
    quad.material = mat;
    renderer.setRenderTarget(target);
    renderer.render(quadScene, quadCam);
  }

  function setSize(w, h) {
    W = Math.max(1, Math.floor(w));
    H = Math.max(1, Math.floor(h));
    const bw = Math.max(1, Math.floor(W / 4));
    const bh = Math.max(1, Math.floor(H / 4));
    sceneRT.setSize(W, H);
    for (const rt of [brightRT, tmp1, tightRT, tmp2, wideRT]) rt.setSize(bw, bh);
    compMat.uniforms.uRes.value.set(W, H);
  }

  function render(scene, camera) {
    renderer.setRenderTarget(sceneRT);
    renderer.render(scene, camera);

    brightMat.uniforms.tSrc.value = sceneRT.texture;
    pass(brightMat, brightRT);

    blurMat.uniforms.tSrc.value = brightRT.texture;
    blurMat.uniforms.uStep.value.set(1 / (W / 4), 0);
    pass(blurMat, tmp1);
    blurMat.uniforms.tSrc.value = tmp1.texture;
    blurMat.uniforms.uStep.value.set(0, 1 / (H / 4));
    pass(blurMat, tightRT);

    blurMat.uniforms.tSrc.value = brightRT.texture;
    blurMat.uniforms.uStep.value.set(3 / (W / 4), 0);
    pass(blurMat, tmp2);
    blurMat.uniforms.tSrc.value = tmp2.texture;
    blurMat.uniforms.uStep.value.set(0, 3 / (H / 4));
    pass(blurMat, wideRT);

    pass(compMat, null);
  }

  function setSun(x, y) {
    compMat.uniforms.uSun.value.set(x, y);
  }

  return { setSize, setSun, render };
}
