import * as THREE from 'three';

/** @typedef {readonly [number, number, number]} Triple */
/** @typedef {readonly [Triple, Triple, Triple, Triple]} Quad */
/** @typedef {{ size: number, ox?: number, oy?: number, oz?: number, rotY?: number, group?: number, ao?: number }} FlushOptions */

// Face order: +X, -X, +Y, -Y, +Z, -Z
/** @type {readonly { n: Triple, v: Quad, tint: number }[]} */
export const FACE_DEFS = [
  { n: [1, 0, 0], v: [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]], tint: 0.93 },
  { n: [-1, 0, 0], v: [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]], tint: 0.77 },
  { n: [0, 1, 0], v: [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]], tint: 1.0 },
  { n: [0, -1, 0], v: [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]], tint: 0.54 },
  { n: [0, 0, 1], v: [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]], tint: 0.87 },
  { n: [0, 0, -1], v: [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]], tint: 0.71 },
];

/** @type {Map<number, Triple>} */
const colorCache = new Map();
/** @param {number} c */
function s2l(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** @param {number} hex */
export function rgb(hex) {
  let v = colorCache.get(hex);
  if (!v) {
    v = [s2l(((hex >> 16) & 255) / 255), s2l(((hex >> 8) & 255) / 255), s2l((hex & 255) / 255)];
    colorCache.set(hex, v);
  }
  return v;
}

/** @param {number} hexA @param {number} hexB @param {number} t @returns {Triple} */
export function mix(hexA, hexB, t) {
  const a = rgb(hexA);
  const b = rgb(hexB);
  const k = t < 0 ? 0 : t > 1 ? 1 : t;
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

/** @param {Triple} col @param {number} f @returns {Triple} */
export function shade(col, f) {
  return [col[0] * f, col[1] * f, col[2] * f];
}

/** @param {number} v */
export function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** @param {number} a @param {number} b @param {number} x */
export function smoothstep(a, b, x) {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

// ---------------------------------------------------------------------------
// Deterministic value noise
// ---------------------------------------------------------------------------
/** @param {number} x @param {number} y */
export function hash2(x, y) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** @param {number} x @param {number} y */
export function noise2(x, y) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi);
  const b = hash2(xi + 1, yi);
  const c = hash2(xi, yi + 1);
  const d = hash2(xi + 1, yi + 1);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

/** @param {number} x @param {number} y @param {number} [oct] */
export function fbm2(x, y, oct) {
  const n = oct || 3;
  let sum = 0;
  let amp = 0.5;
  let f = 1;
  for (let i = 0; i < n; i++) {
    sum += amp * noise2(x * f, y * f);
    f *= 2;
    amp *= 0.5;
  }
  return sum;
}

// ---------------------------------------------------------------------------
// Geometry accumulator: emits triangles straight into flat arrays.
// ---------------------------------------------------------------------------
export class GeoBuilder {
  /** @type {number[]} */
  #positions = [];
  /** @type {number[]} */
  #normals = [];
  /** @type {number[]} */
  #colors = [];

  /** @param {Quad} points @param {Triple} nrm @param {Triple} col */
  quad([a, b, c, d], nrm, col) {
    this.#positions.push(
      a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2],
      a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2]
    );
    for (let i = 0; i < 6; i++) {
      this.#normals.push(nrm[0], nrm[1], nrm[2]);
      this.#colors.push(col[0], col[1], col[2]);
    }
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.#positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.#normals, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.#colors, 3));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

// ---------------------------------------------------------------------------
// Sparse voxel volume with face culling and baked neighbour occlusion
// ---------------------------------------------------------------------------
export class VoxelSet {
  /** @type {Map<number, { x: number, y: number, z: number, c: Triple, g: number }>} */
  #voxels = new Map();

  /** @param {number} x @param {number} y @param {number} z */
  static #key(x, y, z) {
    return ((x + 512) * 1024 + (y + 512)) * 1024 + (z + 512);
  }

  /** @param {number} x @param {number} y @param {number} z @param {Triple} col */
  set(x, y, z, col, group = 0) {
    this.#voxels.set(VoxelSet.#key(x, y, z), { x, y, z, c: col, g: group });
  }

  /** @param {number} x @param {number} y @param {number} z */
  has(x, y, z) {
    return this.#voxels.has(VoxelSet.#key(x, y, z));
  }

  /** @returns {Triple[]} A snapshot for passes that write back into the set. */
  positions() {
    return Array.from(this.#voxels.values(), ({ x, y, z }) => [x, y, z]);
  }

  /** @param {GeoBuilder} builder @param {FlushOptions} options */
  flush(builder, { size, ox = 0, oy = 0, oz = 0, rotY = 0, group, ao = 0.065 }) {
    if (!Number.isFinite(size) || size <= 0) throw new RangeError('Voxel size must be a positive finite number.');
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    const hs = size * 0.5;

    const near = FACE_DEFS.map(() => false);
    for (const v of this.#voxels.values()) {
      if (group !== undefined && v.g !== group) continue;
      let occ = 0;
      for (let d = 0; d < FACE_DEFS.length; d++) {
        const n = FACE_DEFS[d].n;
        const s = this.has(v.x + n[0], v.y + n[1], v.z + n[2]);
        near[d] = s;
        if (s) occ++;
      }
      const k = Math.max(0.46, 1 - ao * occ);
      const lx = v.x * size;
      const lz = v.z * size;
      const px = ox + lx * cos - lz * sin;
      const py = oy + v.y * size;
      const pz = oz + lx * sin + lz * cos;
      for (let f = 0; f < FACE_DEFS.length; f++) {
        if (near[f]) continue;
        const def = FACE_DEFS[f];
        const col = shade(v.c, def.tint * k);
        /** @type {[Triple, Triple, Triple, Triple]} */
        const pts = [...def.v];
        for (let i = 0; i < pts.length; i++) {
          const u = def.v[i];
          const ax = u[0] * hs;
          const az = u[2] * hs;
          pts[i] = [
            px + ax * cos - az * sin,
            py + u[1] * hs,
            pz + ax * sin + az * cos,
          ];
        }
        let nrm = def.n;
        if (rotY !== 0) {
          nrm = [
            def.n[0] * cos - def.n[2] * sin,
            def.n[1],
            def.n[0] * sin + def.n[2] * cos,
          ];
        }
        builder.quad(pts, nrm, col);
      }
    }
  }
}
