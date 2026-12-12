import { GeoBuilder, VoxelSet, rgb, clamp01, smoothstep, hash2, noise2 } from './voxel.js';

// The fox is sculpted as soft capsules in "fox units" (S world units each), then
// sampled on a grid twice as fine. Every rig part is its own closed, overlapping
// volume, so turning the head, tail or ears never opens a hole at the joint.

/** @typedef {import('./voxel.js').Triple} Triple */
/** @typedef {readonly [x: number, y: number, z: number, r: number]} Knot */
/** @typedef {{ a: Knot, b: Knot, flat: number, k: number }} Limb */
/** @typedef {readonly [min: Triple, max: Triple]} Box */
/** @typedef {(x: number, y: number, z: number) => number} Field */
/** @typedef {(x: number, y: number, z: number) => Triple} Paint */

const CELL = 0.5;

const C = {
  ember: 0x7f260b,
  rust: 0xa93a0f,
  copper: 0xd2571a,
  amber: 0xf0842e,
  gold: 0xffb964,
  cream: 0xfff0d6,
  creamWarm: 0xf3cf9f,
  creamShade: 0xc9a88c,
  sock: 0x1b1216,
  sockSoft: 0x3d2420,
  nose: 0x120c10,
  noseLit: 0x80747c,
  liner: 0x140b0c,
  irisDeep: 0xb4550a,
  iris: 0xffb01f,
  glint: 0xffffff,
};

/** @param {Triple} a @param {Triple} b @param {number} t @returns {Triple} */
function blend(a, b, t) {
  const k = clamp01(t);
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

// ---------------- sculpting ----------------

/** A chain of tapered capsules. `flat` squashes it across z; `k` is the blend radius.
 * @param {readonly Knot[]} knots @param {number} [flat] @param {number} [k] @returns {Limb[]} */
function chain(knots, flat = 1, k = 1.4) {
  return knots.slice(1).map((b, i) => ({ a: knots[i], b, flat, k }));
}

/** @param {readonly Limb[]} limbs @returns {Field} */
function fieldOf(limbs) {
  return (x, y, z) => {
    let d = 99;
    for (const { a, b, flat, k } of limbs) {
      const bx = b[0] - a[0], by = b[1] - a[1], bz = (b[2] - a[2]) / flat;
      const px = x - a[0], py = y - a[1], pz = (z - a[2]) / flat;
      const t = clamp01((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz));
      const e = Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (a[3] + (b[3] - a[3]) * t);
      const h = Math.max(0, k - Math.abs(d - e)) / k;
      d = Math.min(d, e) - h * h * k * 0.25;
    }
    return d;
  };
}

/** Overlapping locks of fur: 0 at the root, 1 at the lifted, tapering tip.
 * @param {number} along @param {number} across @param {number} length @param {number} width */
function lock(along, across, length, width) {
  const v = across / width, col = Math.floor(v);
  const s = along / length + hash2(col, 17);
  const f = s - Math.floor(s);
  return Math.abs(v - col - 0.5) * 2 < 1.1 - f * 0.75 ? f : f * 0.3;
}

/** @param {Triple} base @param {number} tip @param {number} [strength] */
function groom(base, tip, strength = 1) {
  const rooted = blend(base, rgb(C.ember), (1 - tip) * 0.3 * strength);
  return blend(rooted, rgb(C.gold), tip * tip * tip * 0.34 * strength);
}

/** @param {Box} box @param {Field} field @param {Paint} paint @param {number} S */
function sculpt([min, max], field, paint, S) {
  const set = new VoxelSet();
  const buried = rgb(C.rust);
  const lo = min.map((v) => Math.floor(v / CELL)), hi = max.map((v) => Math.ceil(v / CELL));
  for (let i = lo[0]; i <= hi[0]; i++) {
    for (let j = lo[1]; j <= hi[1]; j++) {
      for (let k = lo[2]; k <= hi[2]; k++) {
        const x = i * CELL, y = j * CELL, z = k * CELL;
        const d = field(x, y, z);
        if (d <= 0) set.set(i, j, k, d > -1.6 ? paint(x, y, z) : buried);
      }
    }
  }
  const builder = new GeoBuilder();
  set.flush(builder, { size: S * CELL });
  return builder.build();
}

// ---------------- body ----------------

/** @param {number} S */
function buildBody(S) {
  /** @type {Limb[]} */
  const limbs = [
    // deep chest, tucked waist, rounded rump
    ...chain([[11.5, 17.6, 0, 5.7], [4.5, 17.5, 0, 5.4], [-4, 18.5, 0, 4.3], [-10, 18.3, 0, 4.6], [-16.2, 17.7, 0, 4.6]], 0.86, 2),
    ...chain([[11.5, 20, 0, 5], [16, 23.6, 0, 4.3], [19.6, 26, 0, 3.3]], 0.9, 2.4),
    // the gorget: a full bib that breaks into hanging points
    ...chain([[17.2, 22.4, 0, 3.7], [15.4, 17.2, 0, 3.7], [13.2, 13, 0, 1.1]], 0.95, 1.8),
  ];
  for (const s of [-1, 1]) {
    const step = s < 0 ? 1.4 : -0.4;
    const push = s < 0 ? -1.6 : 0.4;
    limbs.push(
      ...chain([[16.6, 22, s * 2.6, 2.3], [14.2, 16.4, s * 3.7, 0.5]], 1, 1),
      ...chain([[15.6, 24, s * 2.4, 2.4], [10.8, 20, s * 4.8, 0.6]], 1, 1),
      // shoulder, straight slender foreleg, neat paw
      ...chain([[8.6, 18, s * 2.5, 3.5], [8.6 + step * 0.5, 12.4, s * 3, 2.3], [8.4 + step, 6.8, s * 3, 1.45], [8.8 + step, 1.6, s * 2.9, 1.3]], 0.9, 1.2),
      ...chain([[8.9 + step, 0.7, s * 2.9, 1.5], [10.7 + step, 0.4, s * 2.9, 1.35]], 1.05, 0.6),
      // thigh, knee, hock
      ...chain([[-14.2, 17, s * 2.5, 4.3], [-11.6 + push * 0.4, 11.2, s * 3.3, 2.7], [-16 + push, 6.8, s * 3.1, 1.4], [-14.8 + push, 1.5, s * 3, 1.3]], 0.88, 1.2),
      ...chain([[-14.7 + push, 0.7, s * 3, 1.5], [-12.9 + push, 0.4, s * 3, 1.35]], 1.05, 0.6),
    );
  }
  const form = fieldOf(limbs);

  /** Positive inside the bib. @param {number} x @param {number} y @param {number} z */
  const bib = (x, y, z) => Math.min(x - (y - 16) * 0.55 - 12.6 - Math.abs(z) * 0.5, (y - 11) * 0.7);

  /** @param {number} x @param {number} y @param {number} z */
  function coat(x, y, z) {
    if (bib(x, y, z) > -0.6) return lock(-y + Math.abs(z) * 0.3, z + 20, 4.2, 1.6);
    return lock(-x + (22 - y) * 0.45, Math.atan2(z, y - 17.5) * 5.2 + 40, 8.5, 1.5);
  }

  /** @type {Field} */
  const field = (x, y, z) => {
    const d = form(x, y, z);
    if (d > 1.3 || d < -1.8) return d;
    const shag = smoothstep(8, 13, y) * (bib(x, y, z) > -0.6 ? 1.05 : 0.6);
    return d - (coat(x, y, z) - 0.35) * shag;
  };

  /** @type {Paint} */
  const paint = (x, y, z) => {
    const az = Math.abs(z), tip = coat(x, y, z);
    const drift = noise2(x * 0.22 + 31, y * 0.3 + z * 0.22 + 9) - 0.5;

    let col = blend(rgb(C.amber), rgb(C.copper), smoothstep(12.5, 18, y + drift * 4));
    col = blend(col, rgb(C.rust), smoothstep(18.5, 23, y + drift * 3) * 0.85 * (1 - smoothstep(13, 18, x) * 0.5));
    col = groom(col, tip, 0.7);

    // pale underside, following the tuck of the waist
    const belly = 13.4 + smoothstep(8, -4, x) * 2.2 - az * 0.35 + tip * 0.9;
    if (az < 3.2) col = blend(col, rgb(C.creamWarm), smoothstep(-0.5, 0.7, belly - y) * smoothstep(-11, -7.5, x));

    const b = bib(x, y, z) + tip * 1.3 - 0.4;
    if (b > 0) {
      const snow = blend(rgb(C.creamShade), rgb(C.cream), 0.45 + tip * 0.6);
      col = blend(col, blend(snow, rgb(C.creamWarm), smoothstep(16, 12, y) * 0.5), 0.5 + b * 0.8);
    }

    // dark stockings with a feathered hem
    const hem = y + (noise2(x * 1.4 + 70, z * 1.4 + 70) - 0.5) * 3.4;
    if (y < 11.5) {
      col = blend(col, rgb(C.rust), smoothstep(11.5, 8.5, hem));
      col = blend(col, rgb(C.sockSoft), smoothstep(9, 6.8, hem));
      col = blend(col, rgb(C.sock), smoothstep(7, 4, hem));
    }
    return col;
  };

  return sculpt([[-23, -0.5, -9], [23, 31, 9]], field, paint, S);
}

// ---------------- head ----------------

/** Paint the near eye, or return null outside it.
 * @param {number} x @param {number} y @param {number} az @returns {Triple | null} */
function eye(x, y, az) {
  const dx = x - 26.5, dz = az - 3.5;
  if (Math.abs(dx * 0.62 + dz * 0.78) > 2.6) return null;
  const u = dx * 0.78 - dz * 0.62; // towards the nose
  const v = y - 28.6 + u * 0.22;   // almond, outer corner lifted
  const r = (u * u) / 5.2 + (v * v) / 2.5;
  if (r > 1) return null;
  if (r > 0.46 || v > 0.95) return rgb(C.liner);
  if (u > -0.88 && u < 0.02 && v > 0.18) return rgb(C.glint);
  if (Math.abs(u - 0.1) < 0.42) return rgb(C.liner);
  return blend(rgb(C.iris), rgb(C.irisDeep), v * 0.7 + 0.15);
}

/** @param {number} S */
function buildHead(S) {
  /** @type {Limb[]} */
  const limbs = [
    ...chain([[20, 26.4, 0, 3.7], [23.8, 28, 0, 4.5]], 1.04, 2),
    // long tapering muzzle, chin tucked beneath
    ...chain([[25.6, 26.9, 0, 3.3], [29, 25.8, 0, 2.15], [33, 25.2, 0, 1.3]], 0.92, 1.8),
    ...chain([[26, 24.8, 0, 2], [31.6, 23.9, 0, 0.8]], 0.95, 0.8),
    ...chain([[33.3, 25.7, 0, 1.05], [33.8, 25.6, 0, 0.95]], 1.15, 0.3),
  ];
  for (const s of [-1, 1]) {
    limbs.push(
      // swept cheek ruffs in two points, and a soft brow
      ...chain([[24, 26.2, s * 2.6, 2.7], [20.8, 24.6, s * 6.4, 0.5]], 1, 1.4),
      ...chain([[23, 25.2, s * 2.2, 2.4], [20, 22.2, s * 4.4, 0.5]], 1, 1),
      ...chain([[26.4, 30.5, s * 1.7, 1], [23.8, 31, s * 3.6, 1.1]], 1, 1.2),
    );
  }
  const form = fieldOf(limbs);

  /** @param {number} x @param {number} y @param {number} z */
  const coat = (x, y, z) => lock(-x + Math.abs(z) * 0.4, Math.atan2(z, y - 26.5) * 4 + 40, 3.6, 1.4);

  /** @type {Field} */
  const field = (x, y, z) => {
    const d = form(x, y, z);
    const shag = 0.6 * smoothstep(25, 21.5, x);
    return d - (coat(x, y, z) - 0.35) * shag;
  };

  /** @type {Paint} */
  const paint = (x, y, z) => {
    const az = Math.abs(z), tip = coat(x, y, z);
    if (x > 32.7 && y > 24.6) return y > 26.3 && az < 0.6 && x < 34 ? rgb(C.noseLit) : rgb(C.nose);
    const iris = eye(x, y, az);
    if (iris) return iris;

    // russet crown and bridge melting into amber cheeks
    let col = blend(rgb(C.amber), rgb(C.copper), smoothstep(26, 29, y));
    col = blend(col, rgb(C.rust), smoothstep(29.5, 32, y) * 0.6 + smoothstep(1.6, 0.2, az) * smoothstep(26, 28, x) * 0.4);
    col = groom(col, tip, smoothstep(27, 23, x) * 0.9);
    // pale brow spots sharpen the look
    if (y > 30.2 && x > 25.2 && az > 1.1 && az < 2.9) col = blend(col, rgb(C.gold), 0.22);

    // white mask: lips, chin and cheeks, rising behind the eye
    const line = x > 27.4 ? 25.5 - (x - 27.4) * 0.06 : 26.2 + smoothstep(3, 5, az) * 0.8;
    const edge = line + tip * 0.6 * smoothstep(27, 24, x) - y;
    if (x > 19.6 && edge > 0) {
      col = blend(rgb(C.creamWarm), rgb(C.cream), edge * 0.9);
      col = blend(col, rgb(C.creamShade), smoothstep(23, 20, x) * (1 - tip) * 0.6);
    } else if (x > 27.4 && x < 31.4 && az > 1 && edge > -0.95) {
      col = blend(col, rgb(C.ember), 0.75); // tear mark
    }
    if (x > 29 && y > 24.1 && y < 24.7 && az > 0.4) col = rgb(C.sockSoft); // mouth
    return col;
  };

  return sculpt([[15.5, 20.5, -8], [35.5, 34, 8]], field, paint, S);
}

// ---------------- ears ----------------

/** @param {number} side @param {number} S */
function buildEar(side, S) {
  const BASE = 29, HEIGHT = 10.4;
  /** @param {number} y @param {number} z */
  function shell(y, z) {
    const t = clamp01((y - BASE) / HEIGHT);
    const w = 3 * Math.pow(1 - t, 0.72) + 0.2;
    return { t, w, dz: z * side - (3.7 + t * 1.5) };
  }
  /** @type {Field} */
  const field = (x, y, z) => {
    if (y < BASE - 0.1 || y > BASE + HEIGHT) return 1;
    const { t, w, dz } = shell(y, z);
    const q = dz / w;
    if (Math.abs(q) > 1) return 1;
    const round = Math.sqrt(1 - q * q);
    const back = 22.9 - t * 0.9 - (0.7 + 1.8 * (1 - t)) * round;
    // the cup opens forward between two raised rims
    const front = 23.6 - t * 0.7 - (Math.abs(dz) < w - 0.8 ? 1.3 * (1 - t) * round : 0);
    return Math.max(back - x, x - front) - 0.05;
  };
  /** @type {Paint} */
  const paint = (x, y, z) => {
    const { t, w, dz } = shell(y, z);
    const strand = noise2(z * 1.8 + 50, y * 0.45 + 20);
    const cup = x > 21.9 - t * 0.8 && Math.abs(dz) < w - 0.65;
    if (cup && t < 0.8) {
      const deep = blend(rgb(C.creamShade), rgb(C.sockSoft), t * 0.7 + 0.15);
      return blend(deep, rgb(C.cream), smoothstep(0.35, 0.7, strand) * (1 - t * 0.8));
    }
    const col = groom(blend(rgb(C.copper), rgb(C.rust), t), strand, 0.8);
    return blend(col, rgb(C.sock), smoothstep(0.42, 0.66, t + (strand - 0.5) * 0.25));
  };
  return sculpt([[19, BASE, side < 0 ? -8.5 : 0], [25, BASE + HEIGHT, side < 0 ? 0 : 8.5]], field, paint, S);
}

// ---------------- tail ----------------

/** @param {number} S */
function buildTail(S) {
  // a slow S: off the rump, low over the snow, then a lifted white flame
  /** @type {readonly Knot[]} */
  const keys = [
    [-16.5, 18.6, 0, 2.1], [-20.5, 17.6, -0.2, 2.9], [-25, 14.4, -1.4, 4.5], [-29.5, 11.8, -3.6, 5.8],
    [-34.5, 11.2, -6.2, 6.1], [-39, 13, -8.2, 4.9], [-42.2, 16.4, -9, 3], [-43.6, 20.2, -8.8, 0.5],
  ];
  /** @type {Knot[]} */
  const spine = [];
  const SUB = 4;
  for (let i = 0; i < keys.length - 1; i++) {
    const p = keys[Math.max(0, i - 1)], a = keys[i], b = keys[i + 1], n = keys[Math.min(keys.length - 1, i + 2)];
    for (let s = 0; s < SUB; s++) {
      const t = s / SUB;
      /** @param {0 | 1 | 2 | 3} c */
      const at = (c) => 0.5 * (2 * a[c] + (b[c] - p[c]) * t + (2 * p[c] - 5 * a[c] + 4 * b[c] - n[c]) * t * t + (3 * (a[c] - b[c]) + n[c] - p[c]) * t * t * t);
      spine.push([at(0), at(1), at(2), at(3)]);
    }
  }
  spine.push(keys[keys.length - 1]);
  const last = spine.length - 1;

  /** Distance to the surface plus brush coordinates along and around the spine.
   * @param {number} x @param {number} y @param {number} z */
  function brush(x, y, z) {
    let d = 99, along = 0, angle = 0, up = 0;
    for (let i = 0; i < last; i++) {
      const a = spine[i], b = spine[i + 1];
      const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
      const px = x - a[0], py = y - a[1], pz = z - a[2];
      const t = clamp01((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz));
      const qx = px - bx * t, qy = py - by * t, qz = pz - bz * t;
      const r = a[3] + (b[3] - a[3]) * t;
      const e = Math.hypot(qx, qy, qz) - r;
      if (e < d) {
        d = e;
        along = (i + t) / last;
        // across the bend the vertical radius leans into x; fold both together
        const rise = qy * 0.8 - qx * Math.sign(by) * 0.6 * smoothstep(0.6, 0.9, along);
        angle = Math.atan2(qz, rise);
        up = rise / r;
      }
    }
    const tip = lock(along * 40, angle * 5 + 40, 6.4, 2.3);
    return { d: d - (tip - 0.35) * 1.5 * Math.sin(Math.PI * Math.min(1, along * 0.9 + 0.08)), along, up, tip };
  }

  /** @type {Paint} */
  const paint = (x, y, z) => {
    const { along, up, tip } = brush(x, y, z);
    let col = blend(rgb(C.amber), rgb(C.copper), up * 0.7 + 0.6);
    col = blend(col, rgb(C.rust), smoothstep(0.2, 0.9, up) * 0.7);
    // smoky band before the white, its border torn into locks
    const a = along + (tip - 0.5) * 0.09;
    col = blend(col, rgb(C.ember), smoothstep(0.42, 0.64, a) * 0.65);
    col = groom(col, tip, 1.15);
    const snow = blend(blend(rgb(C.creamShade), rgb(C.cream), 0.35 + tip * 0.75), rgb(C.creamWarm), clamp01(-up) * 0.45);
    return blend(col, snow, smoothstep(0.62, 0.68, a));
  };

  return sculpt([[-46, 2.5, -17], [-13, 22.5, 6]], (x, y, z) => brush(x, y, z).d, paint, S);
}

export function buildFox(S = 0.04) {
  /** @param {import('./voxel.js').MeshData} geometry @param {number} x @param {number} y @param {number} z */
  function joint(geometry, x, y, z) {
    /** @type {Triple} */
    const pivot = [x * S, y * S, z * S];
    return { geometry, pivot };
  }

  return {
    body: buildBody(S),
    head: joint(buildHead(S), 19.5, 21.5, 0),
    tail: joint(buildTail(S), -19.0, 16.6, 0),
    earL: joint(buildEar(-1, S), 22.6, 30.2, -3.8),
    earR: joint(buildEar(1, S), 22.6, 30.2, 3.8),
  };
}
