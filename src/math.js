// Minimal column-major 4x4 matrix and 3D vector math for WebGL2.

/** @typedef {Float32Array} Mat4 */
/** @typedef {readonly [number, number, number]} Vec3 */

/** @returns {Mat4} */
export function mat4Create() {
  const m = new Float32Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
}

/** @param {Mat4} out @param {Mat4} a @param {Mat4} b */
export function mat4Multiply(out, a, b) {
  const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
  const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
  const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
  const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
  for (let i = 0; i < 4; i++) {
    const o = i * 4;
    const b0 = b[o], b1 = b[o + 1], b2 = b[o + 2], b3 = b[o + 3];
    out[o]     = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
    out[o + 1] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
    out[o + 2] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
    out[o + 3] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
  }
  return out;
}

/** @param {Mat4} out @param {number} fovDeg @param {number} aspect @param {number} near @param {number} far */
export function mat4Perspective(out, fovDeg, aspect, near, far) {
  const f = 1 / Math.tan((fovDeg * Math.PI) / 360);
  const nf = 1 / (near - far);
  out.fill(0);
  out[0] = f / aspect;
  out[5] = f;
  out[10] = (far + near) * nf;
  out[11] = -1;
  out[14] = 2 * far * near * nf;
  return out;
}

/** @param {Mat4} out @param {number} l @param {number} r @param {number} b @param {number} t @param {number} n @param {number} f */
export function mat4Ortho(out, l, r, b, t, n, f) {
  const lr = 1 / (l - r), bt = 1 / (b - t), nf = 1 / (n - f);
  out.fill(0);
  out[0] = -2 * lr; out[5] = -2 * bt; out[10] = 2 * nf;
  out[12] = (l + r) * lr; out[13] = (t + b) * bt; out[14] = (f + n) * nf; out[15] = 1;
  return out;
}

/** @param {Mat4} out @param {Vec3} eye @param {Vec3} target @param {Vec3} [up] */
export function mat4LookAt(out, eye, target, up = [0, 1, 0]) {
  let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
  let len = Math.hypot(zx, zy, zz) || 1;
  zx /= len; zy /= len; zz /= len;

  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  len = Math.hypot(xx, xy, xz) || 1;
  xx /= len; xy /= len; xz /= len;

  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;

  out[0] = xx; out[4] = xy; out[8]  = xz; out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  out[1] = yx; out[5] = yy; out[9]  = yz; out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  out[2] = zx; out[6] = zy; out[10] = zz; out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  out[3] = 0;  out[7] = 0;  out[11] = 0;  out[15] = 1;
  return out;
}

/**
 * Compose M = T * Rx * Ry * Rz * S (matches Three.js default Euler 'XYZ' order).
 * @param {Mat4} out
 * @param {number} tx @param {number} ty @param {number} tz
 * @param {number} rx @param {number} ry @param {number} rz
 * @param {number} sx @param {number} sy @param {number} sz
 */
export function mat4FromTRS(out, tx, ty, tz, rx, ry, rz, sx, sy, sz) {
  const cx = Math.cos(rx), sxr = Math.sin(rx);
  const cy = Math.cos(ry), syr = Math.sin(ry);
  const cz = Math.cos(rz), szr = Math.sin(rz);
  const ae = cx * cz, af = cx * szr, be = sxr * cz, bf = sxr * szr;

  out[0] = cy * cz * sx;        out[1] = (af + be * syr) * sx; out[2] = (bf - ae * syr) * sx; out[3] = 0;
  out[4] = -cy * szr * sy;      out[5] = (ae - bf * syr) * sy; out[6] = (be + af * syr) * sy; out[7] = 0;
  out[8] = syr * sz;            out[9] = -sxr * cy * sz;       out[10] = cx * cy * sz;        out[11] = 0;
  out[12] = tx;                 out[13] = ty;                  out[14] = tz;                  out[15] = 1;
  return out;
}

/** @param {Mat4} out @param {Mat4} m @param {number} x @param {number} y @param {number} z */
export function mat4Translate(out, m, x, y, z) {
  if (out !== m) out.set(m);
  out[12] = m[0] * x + m[4] * y + m[8]  * z + m[12];
  out[13] = m[1] * x + m[5] * y + m[9]  * z + m[13];
  out[14] = m[2] * x + m[6] * y + m[10] * z + m[14];
  out[15] = m[3] * x + m[7] * y + m[11] * z + m[15];
  return out;
}

/** @param {number} x @param {number} y @param {number} z @returns {[number, number, number]} */
export function vec3Normalize(x, y, z) {
  const len = Math.hypot(x, y, z) || 1;
  return [x / len, y / len, z / len];
}

/** @param {number} x @param {number} y @param {number} z @param {Mat4} vp @returns {[number, number, number]} */
export function vec3Project(x, y, z, vp) {
  const w = vp[3] * x + vp[7] * y + vp[11] * z + vp[15] || 1;
  return [
    (vp[0] * x + vp[4] * y + vp[8]  * z + vp[12]) / w,
    (vp[1] * x + vp[5] * y + vp[9]  * z + vp[13]) / w,
    (vp[2] * x + vp[6] * y + vp[10] * z + vp[14]) / w,
  ];
}
