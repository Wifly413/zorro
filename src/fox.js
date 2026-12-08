import { GeoBuilder, VoxelSet, rgb, mix, clamp01 } from './voxel.js';

const G_BODY = 0;
const G_HEAD = 1;
const G_TAIL = 2;
const G_EAR_L = 3;
const G_EAR_R = 4;

/** @typedef {import('./voxel.js').Triple} Triple */
/** @typedef {0 | 1 | 2 | 3 | 4} FoxGroup */

const C = {
  fur: 0xc74e16,
  furLit: 0xeb8330,
  furDeep: 0x9c360f,
  cream: 0xffe3b4,
  creamDim: 0xd8c6b0,
  black: 0x1d1417,
  blackSoft: 0x33232a,
  nose: 0x150d11,
  socket: 0x1a1113,
};

// x, top, bottom, halfWidth
const BODY = [
  [-21, 19.2, 13.6, 3.0],
  [-17, 21.6, 12.8, 4.4],
  [-10, 22.0, 13.8, 4.7],
  [-4, 21.4, 13.4, 4.3],
  [2, 21.0, 12.4, 4.5],
  [8, 22.6, 10.8, 5.0],
  [13, 24.2, 12.4, 4.4],
  [17, 25.4, 16.0, 3.3],
];

/** @param {number[][]} keys @param {number} x */
function profile(keys, x) {
  if (x <= keys[0][0]) return keys[0].slice(1);
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (x <= b[0]) {
      const t = (x - a[0]) / (b[0] - a[0]);
      return [
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
        a[3] + (b[3] - a[3]) * t,
      ];
    }
  }
  return keys[keys.length - 1].slice(1);
}

/** @param {number} y */
function bodyFur(y) {
  return mix(C.fur, C.furLit, clamp01((y - 15) / 7));
}

export function buildFox(S = 0.04) {
  const set = new VoxelSet();

  // ---------------- torso ----------------
  for (let x = -21; x <= 17; x++) {
    const p = profile(BODY, x);
    const top = p[0];
    const bot = p[1];
    const half = p[2];
    const mid = (top + bot) * 0.5;
    const ry = (top - bot) * 0.5;
    for (let y = Math.ceil(bot); y <= Math.floor(top); y++) {
      const ny = (y - mid) / ry;
      for (let z = -Math.ceil(half); z <= Math.ceil(half); z++) {
        const nz = z / half;
        if (ny * ny + nz * nz > 1.04) continue;
        const az = Math.abs(z);
        let col;
        if (y < 13.2 && az <= 2.0) col = rgb(C.cream);
        else if (y < 14.4 && az <= 1.7) col = mix(C.cream, C.fur, (y - 13.2) / 1.2);
        else if (x > 13 && y < 21.6 && az <= 2.3) col = mix(C.cream, C.creamDim, clamp01((21 - y) / 8));
        else col = bodyFur(y);
        set.set(x, y, z, col, G_BODY);
      }
    }
  }

  // ---------------- shoulder + haunch masses ----------------
  /**
   * @param {number} cx @param {number} cy @param {number} cz
   * @param {number} rx @param {number} ry @param {number} rz
   * @param {FoxGroup} group @param {((x: number, y: number, z: number) => Triple | null) | null} colFn
   */
  function blob(cx, cy, cz, rx, ry, rz, group, colFn) {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
        for (let z = Math.floor(cz - rz); z <= Math.ceil(cz + rz); z++) {
          const dx = (x - cx) / rx;
          const dy = (y - cy) / ry;
          const dz = (z - cz) / rz;
          if (dx * dx + dy * dy + dz * dz > 1.0) continue;
          if (colFn) {
            const c = colFn(x, y, z);
            if (!c) continue;
            set.set(x, y, z, c, group);
          } else {
            set.set(x, y, z, bodyFur(y), group);
          }
        }
      }
    }
  }

  for (const s of [-1, 1]) {
    blob(9.0, 16.0, s * 3.6, 4.6, 5.4, 2.6, G_BODY, null);
    blob(-12.5, 15.5, s * 3.6, 5.0, 6.4, 2.7, G_BODY, null);
  }

  // ---------------- neck ----------------
  for (let x = 14; x <= 20; x++) {
    const t = (x - 14) / 6;
    const cy = 20.8 + t * 5.0;
    const ry = 4.5 - t * 1.0;
    const rz = 3.9 - t * 0.8;
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let z = -Math.ceil(rz); z <= Math.ceil(rz); z++) {
        const dy = (y - cy) / ry;
        const dz = z / rz;
        if (dy * dy + dz * dz > 1.0) continue;
        const az = Math.abs(z);
        let col;
        if (y < 20.4 && az <= 2.0) col = rgb(C.cream);
        else col = bodyFur(y);
        set.set(x, y, z, col, G_BODY);
      }
    }
  }

  // ---------------- skull ----------------
  // blob() already iterates an ellipsoid with the same bounds and test; the
  // colour rule just says where the cream mask ends
  blob(24.6, 27.4, 0, 4.6, 4.6, 4.2, G_HEAD, (x, y) => {
    if (y < 25.8 && x > 22.6) return rgb(C.cream);
    if (y < 25.0 && x > 20.5) return mix(C.cream, C.creamDim, 0.6);
    return bodyFur(y + 2);
  });

  // ---------------- muzzle ----------------
  for (let x = 27; x <= 33; x++) {
    const t = (x - 27) / 6;
    const cy = 26.0 - t * 1.5;
    const ry = 3.0 - t * 1.5;
    const rz = 3.1 - t * 1.55;
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let z = -Math.ceil(rz); z <= Math.ceil(rz); z++) {
        const dy = (y - cy) / ry;
        const dz = z / rz;
        if (dy * dy + dz * dz > 1.0) continue;
        let col;
        if (x >= 32) col = rgb(C.nose);
        else if (y < cy - 0.5) col = rgb(C.cream);
        else if (y > cy + 0.6) col = mix(C.fur, C.furDeep, 0.35);
        else col = mix(C.fur, C.furLit, 0.55);
        set.set(x, y, z, col, G_HEAD);
      }
    }
  }

  // ---------------- ears ----------------
  for (const side of [-1, 1]) {
    const group = side < 0 ? G_EAR_L : G_EAR_R;
    const BASE_Y = 30.2;
    const TIP_Y = 38.2;
    for (let y = Math.floor(BASE_Y); y <= TIP_Y; y++) {
      const t = clamp01((y - BASE_Y) / (TIP_Y - BASE_Y));
      const x0 = 19.4 + t * 2.4;
      const x1 = 25.8 - t * 2.4;
      const zIn = 1.3 + t * 2.5;
      const zOut = 6.4 - t * 1.5;
      const zLo = Math.ceil(zIn);
      const zHi = Math.floor(zOut);
      for (let x = Math.ceil(x0); x <= Math.floor(x1); x++) {
        for (let zi = zLo; zi <= zHi; zi++) {
          const z = side < 0 ? -zi : zi;
          const inner = zi <= zLo + 1;
          let col;
          if (y >= TIP_Y - 3.0) col = rgb(C.black);
          else if (inner) col = rgb(C.creamDim);
          else col = mix(C.fur, C.furLit, clamp01((y - BASE_Y) / 7));
          set.set(x, y, z, col, group);
        }
      }
    }
  }

  // ---------------- tail ----------------
  const TAIL = [
    [-19.0, 16.6, 3.2],
    [-23.0, 14.2, 5.0],
    [-27.5, 12.6, 5.9],
    [-32.0, 11.8, 5.4],
    [-36.0, 11.4, 3.4],
    [-38.5, 11.2, 1.6],
  ];
  for (let i = 0; i < TAIL.length - 1; i++) {
    const a = TAIL[i];
    const b = TAIL[i + 1];
    const steps = Math.max(1, Math.ceil(Math.abs(b[0] - a[0])));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const cx = a[0] + (b[0] - a[0]) * t;
      const cy = a[1] + (b[1] - a[1]) * t;
      const r = a[2] + (b[2] - a[2]) * t;
      for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
        for (let z = -Math.ceil(r); z <= Math.ceil(r); z++) {
          const dy = (y - cy) / r;
          const dz = z / r;
          if (dy * dy + dz * dz > 1.0) continue;
          let col;
          if (cx < -33.4) col = rgb(C.cream);
          else if (cx < -31.0) col = mix(C.cream, C.fur, (cx + 33.4) / 2.4);
          else col = mix(C.furDeep, C.furLit, clamp01((y - cy + r) / (2 * r)));
          set.set(Math.round(cx), y, z, col, G_TAIL);
        }
      }
    }
  }

  // ---------------- legs ----------------
  /** @param {number} x0 @param {number} x1 @param {number} z0 @param {number} z1 @param {number} yTop */
  function leg(x0, x1, z0, z1, yTop) {
    for (let x = x0; x <= x1; x++) {
      for (let z = z0; z <= z1; z++) {
        for (let y = 0; y <= yTop; y++) {
          let col;
          if (y < 3) col = rgb(C.black);
          else if (y < 6) col = mix(C.black, C.blackSoft, (y - 3) / 3);
          else if (y < 9) col = mix(C.blackSoft, C.furDeep, (y - 6) / 3);
          else col = bodyFur(y);
          set.set(x, y, z, col, G_BODY);
        }
      }
    }
  }
  for (const s of [-1, 1]) {
    const zf = s < 0 ? [-4, -2] : [2, 4];
    leg(7, 10, zf[0], zf[1], 13);
    leg(-14, -10, zf[0], zf[1], 14);
    // paws: black shoes reaching one voxel past each leg
    for (const p of [[8, 11], [-15, -11]]) {
      for (let x = p[0]; x <= p[1]; x++) {
        for (let z = zf[0]; z <= zf[1]; z++) {
          for (let y = 0; y <= 2; y++) set.set(x, y, z, rgb(C.black), G_BODY);
        }
      }
    }
  }

  // ---------------- eyes ----------------
  // place the eye on the actual outer surface rather than at a guessed depth
  /** @param {number} x @param {number} y */
  function eyeAt(x, y) {
    for (const s of [-1, 1]) {
      for (let az = 6; az >= 2; az--) {
        const z = s * az;
        if (!set.has(x, y, z)) continue;
        set.set(x, y, z, rgb(C.socket), G_HEAD);
        break;
      }
    }
  }
  // two rows so the eye reads as an eye at poster distance, not as a stray dark voxel
  eyeAt(24, 29);
  eyeAt(25, 29);
  eyeAt(24, 28);
  eyeAt(25, 28);

  // ---------------- flush per group ----------------
  /** @param {FoxGroup} group */
  function buildPart(group) {
    const b = new GeoBuilder();
    set.flush(b, { size: S, group });
    return b.build();
  }

  /** @param {FoxGroup} group @param {number} x @param {number} y @param {number} z */
  function joint(group, x, y, z) {
    /** @type {Triple} */
    const pivot = [x * S, y * S, z * S];
    return { geometry: buildPart(group), pivot };
  }

  return {
    body: buildPart(G_BODY),
    head: joint(G_HEAD, 19.5, 21.5, 0),
    tail: joint(G_TAIL, -19.0, 16.6, 0),
    earL: joint(G_EAR_L, 22.6, 30.2, -3.8),
    earR: joint(G_EAR_R, 22.6, 30.2, 3.8),
  };
}
