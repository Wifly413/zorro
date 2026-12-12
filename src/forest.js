import { GeoBuilder, VoxelSet, FACE_DEFS, rgb, mix, shade, smoothstep, fbm2, noise2, hash2 } from './voxel.js';

/** @typedef {import('./voxel.js').Triple} Triple */

const CELL = 0.16;
const HALF = 11.2;
const N = Math.round((HALF * 2) / CELL);

const SNOW = [
  0xe4ecfd, 0xd5dff7, 0xc6d2ee, 0xfff0d6, 0xccd8f2,
];
const SNOW_WALL = [0xa8b7d8, 0x9aabd0, 0xb6c3e0];
const PINE = [0x2a4c37, 0x203d2c, 0x345840, 0x1b3527];
const PINE_SNOW = 0xe9effc;
const BARK = 0x3a2a24;
const BIRCH = 0xe4ded1;
const BIRCH_DARK = 0x2a2724;

/**
 * @param {GeoBuilder} builder @param {number} f @param {number} x0 @param {number} x1
 * @param {number} y0 @param {number} y1 @param {number} z0 @param {number} z1 @param {Triple} col
 */
function face(builder, f, x0, x1, y0, y1, z0, z1, col) {
  const { n, v } = FACE_DEFS[f];
  /** @param {Triple} u @returns {Triple} */
  const corner = (u) => [u[0] > 0 ? x1 : x0, u[1] > 0 ? y1 : y0, u[2] > 0 ? z1 : z0];
  const [a, b, c, d] = v;
  builder.quad([corner(a), corner(b), corner(c), corner(d)], n, col);
}

/** @param {number} x @param {number} z */
function rawHeight(x, z) {
  const r = Math.hypot(x, z);
  let h = 0.62 * fbm2(x * 0.083 + 3.1, z * 0.083 + 7.7, 3);
  h += 0.20 * fbm2(x * 0.31 + 1.3, z * 0.31 + 9.1, 2);
  h += Math.max(0, (-z - 1.2) * 0.035) + Math.max(0, (-x - 2.4) * 0.05);
  h += Math.max(0, r - 6.2) * (z > 0 ? 0.035 : 0.045);
  h += 0.22 * Math.exp(-(((x - 1.0) * (x - 1.0)) + ((z - 0.15) * (z - 0.15))) / 5.5);
  return h;
}

const TRAIL = [
  [-1.55, 2.1],
  [-0.95, 1.15],
  [-0.35, 0.2],
  [0.35, -0.95],
  [1.1, -2.2],
  [1.9, -3.5],
  [2.7, -4.8],
];

/** @param {number} x @param {number} z */
function trailDepth(x, z) {
  let best = 1e9;
  let bestS = 0;
  let cum = 0;
  for (let i = 0; i < TRAIL.length - 1; i++) {
    const a = TRAIL[i];
    const b = TRAIL[i + 1];
    const vx = b[0] - a[0];
    const vz = b[1] - a[1];
    const wx = x - a[0];
    const wz = z - a[1];
    const len2 = vx * vx + vz * vz;
    const len = Math.sqrt(len2);
    let t = len2 > 0 ? (wx * vx + wz * vz) / len2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dx = wx - vx * t;
    const dz = wz - vz * t;
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d < best) {
      best = d;
      bestS = cum + t * len;
    }
    cum += len;
  }
  if (best > 0.34) return 0;
  const lat = 1 - best / 0.34;
  const phase = ((bestS / 0.44) % 1 + 1) % 1;
  if (phase > 0.45) return 0;
  return lat * (1 - Math.abs(phase - 0.22) / 0.30);
}

export function buildTerrain() {
  const H = new Float32Array(N * N);
  const PAD_X = 0.0;
  const PAD_Z = 0.0;
  const padRaw = rawHeight(PAD_X, PAD_Z);

  for (let i = 0; i < N; i++) {
    const x = -HALF + (i + 0.5) * CELL;
    for (let j = 0; j < N; j++) {
      const z = -HALF + (j + 0.5) * CELL;
      let h = rawHeight(x, z);
      const dPad = Math.hypot(x - PAD_X, z - PAD_Z);
      if (dPad < 3.0) {
        const t = smoothstep(1.6, 3.0, dPad);
        h = padRaw * (1 - t) + h * t;
      }
      H[j * N + i] = Math.round(h / CELL) * CELL;
    }
  }

  const b = new GeoBuilder();
  /** @param {number} i @param {number} j */
  const at = (i, j) => {
    if (i < 0 || j < 0 || i >= N || j >= N) return null;
    return H[j * N + i];
  };

  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const y = H[j * N + i];
      const x0 = -HALF + i * CELL;
      const z0 = -HALF + j * CELL;
      const x1 = x0 + CELL;
      const z1 = z0 + CELL;
      const cx = x0 + CELL * 0.5;
      const cz = z0 + CELL * 0.5;

      const up = at(i, j + 1);
      const dn = at(i, j - 1);
      const lf = at(i - 1, j);
      const rt = at(i + 1, j);
      const higher = [up, dn, lf, rt].filter((v) => v !== null && v > y).length;
      const nv = noise2(cx * 1.7 + 4.5, cz * 1.7 + 2.2);
      const nv2 = noise2(cx * 0.42, cz * 0.42);

      let top = mix(SNOW[0], SNOW[2], nv * 0.75 + nv2 * 0.25);
      if (nv2 > 0.62) top = mix(SNOW[0], SNOW[3], (nv2 - 0.62) / 0.38);
      top = shade(top, 1 - higher * 0.035);

      // paw prints trailing in from the treeline
      const trail = trailDepth(cx, cz);
      if (trail > 0) {
        top = [top[0] * (1 - 0.36 * trail), top[1] * (1 - 0.33 * trail), top[2] * (1 - 0.23 * trail)];
      }

      // Continue the outer snow cells past the widest portrait dolly.
      face(b, 2, x0, x1, y, y, z0, z1, top);
      if (j === 0) face(b, 2, x0, x1, y, y, -70, z0, top);

      const wallBase = SNOW_WALL[Math.floor(nv * 3) % 3];
      if (lf !== null && lf < y) face(b, 1, x0, x0, lf, y, z0, z1, shade(rgb(wallBase), 0.82));
      if (rt !== null && rt < y) face(b, 0, x1, x1, rt, y, z0, z1, shade(rgb(wallBase), 0.95));
      if (dn !== null && dn < y) face(b, 5, x0, x1, dn, y, z0, z0, shade(rgb(wallBase), 0.74));
      if (up !== null && up < y) face(b, 4, x0, x1, up, y, z1, z1, shade(rgb(wallBase), 0.88));
    }
  }

  /** @param {number} x @param {number} z */
  const heightAt = (x, z) => {
    const i = Math.round((x + HALF) / CELL - 0.5);
    const j = Math.round((z + HALF) / CELL - 0.5);
    if (i < 0 || j < 0 || i >= N || j >= N) return 0;
    return H[j * N + i];
  };

  return { geometry: b.build(), heightAt };
}

// ---- trees ---------------------------------------------------------------
/** @param {VoxelSet} set @param {number} height @param {number} seed @param {number} lean */
function addPine(set, height, seed, lean) {
  /** @param {number} i */
  const rn = (i) => hash2(seed * 7 + i, 13);
  const canopyStart = Math.round(height * 0.2);
  const maxR = 3.7 + rn(1) * 1.9;
  const top = height;
  const bend = lean || 0;
  /** @param {number} t */
  const driftAt = (t) => Math.round(bend * Math.pow(t, 1.5) * 5);

  for (let y = 0; y <= top; y++) {
    const t = y / Math.max(1, top);
    set.set(driftAt(t), y, 0, rgb(BARK));
  }

  for (let y = canopyStart; y <= top; y++) {
    const t = (y - canopyStart) / Math.max(1, top - canopyStart);
    let r = maxR * Math.pow(1 - t, 0.82);
    r *= 1.19 - ((y - canopyStart) % 4) * 0.19;
    if (r < 0.62) r = 0.62;
    const ri = Math.ceil(r);
    const ox = driftAt(y / Math.max(1, top));
    for (let dx = -ri; dx <= ri; dx++) {
      for (let dz = -ri; dz <= ri; dz++) {
        const dd = Math.pow(Math.abs(dx), 1.9) + Math.pow(Math.abs(dz), 1.9);
        if (dd > Math.pow(r * (0.79 + 0.33 * rn(dx * 7 + dz)), 1.9)) continue;
        const pick = PINE[Math.floor(hash2(dx * 31 + y, dz * 17 + seed) * 4) % 4];
        set.set(dx + ox, y, dz, rgb(pick));
      }
    }
  }

  // snow load: any canopy cell with open sky above gets capped
  for (const p of set.positions()) {
    if (p[1] < canopyStart) continue;
    if (set.has(p[0], p[1] + 1, p[2])) continue;
    if (hash2(p[0] * 13 + p[1], p[2] * 7 + seed) > 0.18 + 0.24 * hash2(seed, 99)) {
      set.set(p[0], p[1], p[2], rgb(PINE_SNOW));
    }
  }
}

/** @param {VoxelSet} set @param {number} height @param {number} seed */
function addBirch(set, height, seed) {
  const trunkW = hash2(seed, 3) > 0.55 ? 1 : 0;
  for (let y = 0; y <= height; y++) {
    const dark = hash2(y * 7 + seed, seed * 13) > 0.78 ? BIRCH_DARK : BIRCH;
    set.set(0, y, 0, rgb(hash2(y * 3 + seed, 5) > 0.86 ? BIRCH_DARK : dark));
    if (trunkW) set.set(1, y, 0, rgb(hash2(y * 11 + seed, 9) > 0.7 ? BIRCH_DARK : BIRCH));
  }

  const branches = 3 + Math.floor(hash2(seed, 21) * 4);
  for (let bi = 0; bi < branches; bi++) {
    const startY = Math.floor(height * (0.5 + 0.14 * bi)) + Math.floor(hash2(seed + bi, 31) * 3);
    const dir = hash2(seed + bi * 3, 41) > 0.5 ? 1 : -1;
    const ang = hash2(seed + bi * 5, 51) * Math.PI * 2;
    const len = 2 + Math.floor(hash2(seed + bi * 7, 61) * 4);
    let px = 0;
    let py = startY;
    let pz = 0;
    for (let s = 1; s <= len; s++) {
      px = Math.round(Math.cos(ang) * s * dir);
      pz = Math.round(Math.sin(ang) * s * dir);
      py = startY + Math.floor(s * 0.7);
      if (py > height + 4) break;
      set.set(px, py, pz, rgb(s > len - 2 ? BIRCH : BIRCH_DARK));
    }
  }
}

/** @param {VoxelSet} set @param {number} len @param {number} r @param {number} seed */
function addLog(set, len, r, seed) {
  for (let x = -len; x <= len; x++) {
    const k = 1 - 0.35 * Math.pow(Math.abs(x) / len, 1.4);
    const rr = r * k;
    for (let y = 0; y <= rr * 2; y++) {
      for (let z = -Math.ceil(rr); z <= Math.ceil(rr); z++) {
        const dy = (y - rr) / rr;
        const dz = z / rr;
        if (dy * dy + dz * dz > 1.0) continue;
        const tone = hash2(x * 13 + seed, z * 7 + y) > 0.72 ? 0x2d211c : BARK;
        set.set(x, y, z, rgb(tone));
      }
    }
  }
  for (const p of set.positions()) {
    if (set.has(p[0], p[1] + 1, p[2])) continue;
    if (hash2(p[0] * 17 + seed, p[2] * 11) > 0.3) set.set(p[0], p[1] + 1, p[2], rgb(0xe7eefc));
  }
}

/** @param {Pick<ReturnType<typeof buildTerrain>, 'heightAt'>} terrain @param {{ x: number, z: number }} foxSpot */
export function buildForestProps(terrain, foxSpot) {
  const builder = new GeoBuilder();
  const trees = [];
  const rnd = hash2;

  const CAM_AZ = -1.22;
  /** @param {number} a */
  const angDiff = (a) => {
    let d = a - CAM_AZ;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return Math.abs(d);
  };

  for (let i = 0; i < 150; i++) {
    const ang = rnd(i, 101) * Math.PI * 2;
    const rad = 3.4 + Math.pow(rnd(i, 103), 0.55) * 8.0;
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    const dFox = Math.hypot(x - foxSpot.x, z - foxSpot.z);
    // Leave a valley between the two stands, looking into the sunset.
    if (dFox < 3.5 || (z > 0 && x < 0.22 * z && x > -2.05 * z)) continue;
    if (rad > 11.4) continue;
    if (angDiff(ang) < 1.0) continue;
    const y = terrain.heightAt(x, z);
    const isPine = rnd(i, 107) > 0.3;
    const young = rnd(i, 115) > 0.7;
    let h = isPine ? 15 + Math.floor(rnd(i, 109) * 16) : 13 + Math.floor(rnd(i, 111) * 12);
    if (young) h = 6 + Math.floor(rnd(i, 117) * 8);
    if (rad > 9.6) h += 4;
    trees.push({
      x: x,
      z: z,
      y: y,
      h: h,
      pine: isPine,
      young: young,
      seed: i * 37 + 5,
      rot: rnd(i, 113) * Math.PI * 2,
      lean: (rnd(i, 119) - 0.5) * 1.6,
    });
  }

  for (const t of trees) {
    const set = new VoxelSet();
    if (t.pine) addPine(set, t.h, t.seed, t.young ? 0 : t.lean);
    else addBirch(set, t.h, t.seed);
    set.flush(builder, {
      size: CELL,
      ox: t.x,
      oy: t.y - CELL * 1.5,
      oz: t.z,
      rotY: t.rot,
    });
  }

  // A staggered line of smaller firs at the far edge of the clearing.
  for (let i = 0; i < 38; i++) {
    const a = i * 0.036 - 0.15;
    const r = 8.3 + rnd(i, 307) * 2.5;
    const x = -Math.sin(a) * r, z = Math.cos(a) * r;
    const fir = new VoxelSet();
    addPine(fir, 10 + Math.floor(rnd(i, 303) * 18), i + 330, 0);
    fir.flush(builder, { size: 0.067, ox: x, oy: terrain.heightAt(x,z) - 0.1, oz: z, rotY: a });
  }

  // Winter grasses and clusters of rose hips breaking through the snow.
  for (let i = 0; i < 73; i++) {
    const a = rnd(i, 604) * Math.PI * 2;
    const r = 1.45 + rnd(i, 605) * 3.8;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (z < 0 && Math.abs(0.87*x + 0.5*z) < 1.05) continue;
    const tuft = new VoxelSet();
    const berries = rnd(i, 609) > 0.77;
    for (let j = 0; j < 8; j++) {
      const dir = j * 2.4, h = 1 + Math.floor(rnd(i,j) * (berries ? 10 : 5));
      const stalk = rgb(j % 3 ? 0x805642 : 0xc49962);
      for (let y = 0; y <= h; y++) {
        const spread = 1 + y * y / h * 0.54;
        const u = Math.round(Math.cos(dir) * spread), v = Math.round(Math.sin(dir) * spread);
        tuft.set(u,y,v,stalk);
        if (y === h && berries) {
          tuft.set(u,y+1,v,rgb(0xe33312));
          tuft.set(u+1,y+1,v,rgb(0xa41f0c));
          if (j % 2) tuft.set(u,y+2,v,rgb(PINE_SNOW));
        }
      }
    }
    tuft.flush(builder, { size: 0.022, ox: x, oy: terrain.heightAt(x,z) - 0.015, oz: z });
  }

  // fallen trunks in the middle ground
  const LOGS = [
    [-1.7, -2.6, 3.2, 1.15, 0.6],
    [2.9, 2.4, 2.4, 0.95, -1.1],
    [-4.2, 1.1, 3.8, 1.3, 2.2],
  ];
  for (let i = 0; i < LOGS.length; i++) {
    const L = LOGS[i];
    const set = new VoxelSet();
    addLog(set, L[2], L[3], i * 97 + 11);
    set.flush(builder, {
      size: CELL,
      ox: L[0],
      oy: terrain.heightAt(L[0], L[1]) - CELL * 0.9,
      oz: L[1],
      rotY: L[4],
    });
  }


  return builder.build();
}
