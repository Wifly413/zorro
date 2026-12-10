// Compact, zero-dependency procedural voxel core:
// indexed quads, Int8 normals, Uint16 linear colours, flat-array VoxelSet.

/** @typedef {readonly [number, number, number]} Triple */
/** @typedef {readonly [Triple, Triple, Triple, Triple]} Quad */
/** @typedef {{ size: number, ox?: number, oy?: number, oz?: number, rotY?: number, group?: number, ao?: number }} FlushOptions */
/**
 * @typedef {{
 *   positions: Float32Array,
 *   normals: Int8Array,
 *   colors: Uint16Array,
 *   indices: Uint16Array | Uint32Array,
 *   vertexCount: number,
 *   indexCount: number,
 *   bounds: { min: Triple, max: Triple, radius: number },
 * }} MeshData
 */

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
const s2l = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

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
  const a = rgb(hexA), b = rgb(hexB), k = clamp01(t);
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

/** @param {Triple} col @param {number} f @returns {Triple} */
export const shade = (col, f) => [col[0] * f, col[1] * f, col[2] * f];

/** @param {number} v */
export const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** @param {number} a @param {number} b @param {number} x */
export function smoothstep(a, b, x) {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

/** @param {number} x @param {number} y */
export function hash2(x, y) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** @param {number} x @param {number} y */
export function noise2(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

/** @param {number} x @param {number} y @param {number} [oct] */
export function fbm2(x, y, oct = 3) {
  let sum = 0, amp = 0.5, f = 1;
  for (let i = 0; i < oct; i++) {
    sum += amp * noise2(x * f, y * f);
    f *= 2;
    amp *= 0.5;
  }
  return sum;
}

/**
 * @template {Float32Array | Int16Array | Int8Array | Uint16Array | Uint32Array | Uint8Array} T
 * @param {T} arr @param {number} nextLen @returns {T}
 */
function grow(arr, nextLen) {
  const Ctor = /** @type {new (n: number) => T} */ (arr.constructor);
  const next = new Ctor(nextLen);
  next.set(arr);
  return next;
}

// Compact indexed geometry accumulator: 4 verts + 6 indices/quad, Int8 normals, Uint16 linear colours.
export class GeoBuilder {
  #vCap = 1024;
  #iCap = 1536;
  #vCount = 0;
  #iCount = 0;
  #pos = new Float32Array(this.#vCap * 3);
  #nrm = new Int8Array(this.#vCap * 3);
  #col = new Uint16Array(this.#vCap * 3);
  #idx = new Uint32Array(this.#iCap);
  #min = [Infinity, Infinity, Infinity];
  #max = [-Infinity, -Infinity, -Infinity];

  /**
   * @param {number} ax @param {number} ay @param {number} az
   * @param {number} bx @param {number} by @param {number} bz
   * @param {number} cx @param {number} cy @param {number} cz
   * @param {number} dx @param {number} dy @param {number} dz
   * @param {number} nx @param {number} ny @param {number} nz
   * @param {number} r @param {number} g @param {number} b
   */
  quadRaw(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, nx, ny, nz, r, g, b) {
    if (this.#vCount + 4 > this.#vCap) {
      this.#vCap *= 2;
      this.#pos = grow(this.#pos, this.#vCap * 3);
      this.#nrm = grow(this.#nrm, this.#vCap * 3);
      this.#col = grow(this.#col, this.#vCap * 3);
    }
    if (this.#iCount + 6 > this.#iCap) {
      this.#iCap *= 2;
      this.#idx = grow(this.#idx, this.#iCap);
    }

    const base = this.#vCount;
    const vo = base * 3;
    const pos = this.#pos, nrm = this.#nrm, col = this.#col, idx = this.#idx;
    pos[vo] = ax; pos[vo + 1] = ay; pos[vo + 2] = az;
    pos[vo + 3] = bx; pos[vo + 4] = by; pos[vo + 5] = bz;
    pos[vo + 6] = cx; pos[vo + 7] = cy; pos[vo + 8] = cz;
    pos[vo + 9] = dx; pos[vo + 10] = dy; pos[vo + 11] = dz;

    const qnx = Math.round(nx * 127), qny = Math.round(ny * 127), qnz = Math.round(nz * 127);
    const qr = Math.round(clamp01(r) * 65535), qg = Math.round(clamp01(g) * 65535), qb = Math.round(clamp01(b) * 65535);
    for (let k = 0; k < 12; k += 3) {
      nrm[vo + k] = qnx; nrm[vo + k + 1] = qny; nrm[vo + k + 2] = qnz;
      col[vo + k] = qr;  col[vo + k + 1] = qg;  col[vo + k + 2] = qb;
    }

    const io = this.#iCount;
    idx[io] = base; idx[io + 1] = base + 1; idx[io + 2] = base + 2;
    idx[io + 3] = base; idx[io + 4] = base + 2; idx[io + 5] = base + 3;
    this.#vCount += 4;
    this.#iCount += 6;

    const min = this.#min, max = this.#max;
    for (let k = 0; k < 12; k += 3) {
      const x = pos[vo + k], y = pos[vo + k + 1], z = pos[vo + k + 2];
      if (x < min[0]) min[0] = x; if (x > max[0]) max[0] = x;
      if (y < min[1]) min[1] = y; if (y > max[1]) max[1] = y;
      if (z < min[2]) min[2] = z; if (z > max[2]) max[2] = z;
    }
  }

  /** @param {Quad} points @param {Triple} nrm @param {Triple} col */
  quad([a, b, c, d], nrm, col) {
    this.quadRaw(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2], nrm[0], nrm[1], nrm[2], col[0], col[1], col[2]);
  }

  /** @returns {MeshData} */
  build() {
    const vCount = this.#vCount, iCount = this.#iCount;
    const min = this.#min, max = this.#max;
    return {
      positions: this.#pos.slice(0, vCount * 3),
      normals: this.#nrm.slice(0, vCount * 3),
      colors: this.#col.slice(0, vCount * 3),
      indices: vCount <= 65535 ? new Uint16Array(this.#idx.subarray(0, iCount)) : this.#idx.slice(0, iCount),
      vertexCount: vCount,
      indexCount: iCount,
      bounds: {
        min: [min[0], min[1], min[2]],
        max: [max[0], max[1], max[2]],
        radius: vCount > 0 ? Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) * 0.5 : 0,
      },
    };
  }
}

// Sparse voxel volume backed by flat typed arrays (zero per-voxel JS objects)
export class VoxelSet {
  /** @type {Map<number, number>} */
  #index = new Map();
  #cap = 256;
  #count = 0;
  #xs = new Int16Array(this.#cap);
  #ys = new Int16Array(this.#cap);
  #zs = new Int16Array(this.#cap);
  #cr = new Float32Array(this.#cap);
  #cg = new Float32Array(this.#cap);
  #cb = new Float32Array(this.#cap);
  #gr = new Uint8Array(this.#cap);

  /** @param {number} x @param {number} y @param {number} z */
  static #key(x, y, z) {
    return ((x + 512) * 1024 + (y + 512)) * 1024 + (z + 512);
  }

  /** @param {number} x @param {number} y @param {number} z @param {Triple} col */
  set(x, y, z, col, group = 0) {
    const key = VoxelSet.#key(x, y, z);
    let slot = this.#index.get(key);
    if (slot === undefined) {
      if (this.#count >= this.#cap) {
        this.#cap *= 2;
        this.#xs = grow(this.#xs, this.#cap);
        this.#ys = grow(this.#ys, this.#cap);
        this.#zs = grow(this.#zs, this.#cap);
        this.#cr = grow(this.#cr, this.#cap);
        this.#cg = grow(this.#cg, this.#cap);
        this.#cb = grow(this.#cb, this.#cap);
        this.#gr = grow(this.#gr, this.#cap);
      }
      slot = this.#count++;
      this.#index.set(key, slot);
      this.#xs[slot] = x; this.#ys[slot] = y; this.#zs[slot] = z;
    }
    this.#cr[slot] = col[0]; this.#cg[slot] = col[1]; this.#cb[slot] = col[2]; this.#gr[slot] = group;
  }

  /** @param {number} x @param {number} y @param {number} z */
  has(x, y, z) {
    return this.#index.has(VoxelSet.#key(x, y, z));
  }

  /** @returns {Triple[]} */
  positions() {
    return Array.from({ length: this.#count }, (_, i) => [this.#xs[i], this.#ys[i], this.#zs[i]]);
  }

  /** @param {GeoBuilder} builder @param {FlushOptions} options */
  flush(builder, { size, ox = 0, oy = 0, oz = 0, rotY = 0, group, ao = 0.065 }) {
    if (!Number.isFinite(size) || size <= 0) throw new RangeError('Voxel size must be a positive finite number.');
    const cos = Math.cos(rotY), sin = Math.sin(rotY), hs = size * 0.5;
    const fVerts = new Float32Array(72), fNorms = new Float32Array(18), fTint = new Float32Array(6);

    for (let f = 0; f < 6; f++) {
      const def = FACE_DEFS[f];
      fTint[f] = def.tint;
      fNorms[f * 3] = rotY ? def.n[0] * cos - def.n[2] * sin : def.n[0];
      fNorms[f * 3 + 1] = def.n[1];
      fNorms[f * 3 + 2] = rotY ? def.n[0] * sin + def.n[2] * cos : def.n[2];
      for (let i = 0; i < 4; i++) {
        const u = def.v[i], ax = u[0] * hs, az = u[2] * hs, o = f * 12 + i * 3;
        fVerts[o] = ax * cos - az * sin; fVerts[o + 1] = u[1] * hs; fVerts[o + 2] = ax * sin + az * cos;
      }
    }

    const xs = this.#xs, ys = this.#ys, zs = this.#zs;
    const cr = this.#cr, cg = this.#cg, cb = this.#cb, gr = this.#gr;
    const near = new Uint8Array(6);

    for (let i = 0; i < this.#count; i++) {
      if (group !== undefined && gr[i] !== group) continue;
      const vx = xs[i], vy = ys[i], vz = zs[i];
      let occ = 0;
      for (let d = 0; d < 6; d++) {
        const n = FACE_DEFS[d].n;
        const s = this.has(vx + n[0], vy + n[1], vz + n[2]) ? 1 : 0;
        near[d] = s;
        occ += s;
      }
      if (occ === 6) continue;

      const k = Math.max(0.46, 1 - ao * occ);
      const lx = vx * size, lz = vz * size;
      const px = ox + lx * cos - lz * sin, py = oy + vy * size, pz = oz + lx * sin + lz * cos;
      const vr = cr[i], vg = cg[i], vb = cb[i];

      for (let f = 0; f < 6; f++) {
        if (near[f]) continue;
        const mul = fTint[f] * k, vo = f * 12, no = f * 3;
        builder.quadRaw(
          px + fVerts[vo],     py + fVerts[vo + 1],  pz + fVerts[vo + 2],
          px + fVerts[vo + 3], py + fVerts[vo + 4],  pz + fVerts[vo + 5],
          px + fVerts[vo + 6], py + fVerts[vo + 7],  pz + fVerts[vo + 8],
          px + fVerts[vo + 9], py + fVerts[vo + 10], pz + fVerts[vo + 11],
          fNorms[no], fNorms[no + 1], fNorms[no + 2],
          vr * mul, vg * mul, vb * mul,
        );
      }
    }
  }
}
