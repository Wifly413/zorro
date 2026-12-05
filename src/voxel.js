import * as THREE from 'three';

// Face order: +X, -X, +Y, -Y, +Z, -Z
export const FACE_DEFS = [
  { n: [1, 0, 0], v: [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]] },
  { n: [-1, 0, 0], v: [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]] },
  { n: [0, 1, 0], v: [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]] },
  { n: [0, -1, 0], v: [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]] },
  { n: [0, 0, 1], v: [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]] },
  { n: [0, 0, -1], v: [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]] },
];

const FACE_TINT = [0.93, 0.77, 1.0, 0.54, 0.87, 0.71];

const _cache = new Map();
function s2l(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function rgb(hex) {
  let v = _cache.get(hex);
  if (!v) {
    v = [s2l(((hex >> 16) & 255) / 255), s2l(((hex >> 8) & 255) / 255), s2l((hex & 255) / 255)];
    _cache.set(hex, v);
  }
  return v;
}

export function mix(hexA, hexB, t) {
  const a = rgb(hexA);
  const b = rgb(hexB);
  const k = t < 0 ? 0 : t > 1 ? 1 : t;
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

export function shade(col, f) {
  return [col[0] * f, col[1] * f, col[2] * f];
}

export function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function smoothstep(a, b, x) {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

// ---------------------------------------------------------------------------
// Deterministic value noise
// ---------------------------------------------------------------------------
export function hash2(x, y) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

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
  constructor() {
    this.p = [];
    this.n = [];
    this.c = [];
  }

  quad(pts, nrm, col) {
    const a = pts[0];
    const b = pts[1];
    const c = pts[2];
    const d = pts[3];
    this.p.push(
      a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2],
      a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2]
    );
    for (let i = 0; i < 6; i++) {
      this.n.push(nrm[0], nrm[1], nrm[2]);
      this.c.push(col[0], col[1], col[2]);
    }
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

// ---------------------------------------------------------------------------
// Sparse voxel volume with face culling and baked neighbour occlusion
// ---------------------------------------------------------------------------
export class VoxelSet {
  constructor() {
    this.m = new Map();
  }

  static key(x, y, z) {
    return ((x + 512) * 1024 + (y + 512)) * 1024 + (z + 512);
  }

  set(x, y, z, col, group) {
    this.m.set(VoxelSet.key(x, y, z), { x: x, y: y, z: z, c: col, g: group || 0 });
  }

  has(x, y, z) {
    return this.m.has(VoxelSet.key(x, y, z));
  }

  get size() {
    return this.m.size;
  }

  flush(builder, opts) {
    const o = opts || {};
    const size = o.size;
    const ox = o.ox || 0;
    const oy = o.oy || 0;
    const oz = o.oz || 0;
    const rotY = o.rotY || 0;
    const group = o.group === undefined ? -1 : o.group;
    const aoK = o.ao === undefined ? 0.065 : o.ao;
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    const hs = size * 0.5;

    const near = [0, 0, 0, 0, 0, 0];
    for (const v of this.m.values()) {
      if (group >= 0 && v.g !== group) continue;
      let occ = 0;
      for (let d = 0; d < 6; d++) {
        const n = FACE_DEFS[d].n;
        const s = this.has(v.x + n[0], v.y + n[1], v.z + n[2]);
        near[d] = s;
        if (s) occ++;
      }
      const k = Math.max(0.46, 1 - aoK * occ);
      const lx = v.x * size;
      const lz = v.z * size;
      const px = ox + lx * cos - lz * sin;
      const py = oy + v.y * size;
      const pz = oz + lx * sin + lz * cos;
      for (let f = 0; f < 6; f++) {
        if (near[f]) continue;
        const def = FACE_DEFS[f];
        const t = FACE_TINT[f] * k;
        const col = [v.c[0] * t, v.c[1] * t, v.c[2] * t];
        const pts = [];
        for (let i = 0; i < 4; i++) {
          const u = def.v[i];
          const ax = u[0] * hs;
          const az = u[2] * hs;
          pts.push([
            px + ax * cos - az * sin,
            py + u[1] * hs,
            pz + ax * sin + az * cos,
          ]);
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
