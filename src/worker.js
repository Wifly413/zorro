// Off-thread procedural scene builder (terrain, fox rig, forest props).
// Transfers compact typed arrays back to the main thread with zero copy.

import { buildFox } from './fox.js';
import { buildTerrain, buildForestProps } from './forest.js';

/** @typedef {import('./voxel.js').MeshData} MeshData */

/** @param {MeshData} m @param {Transferable[]} list */
function collectBuffers(m, list) {
  list.push(m.positions.buffer, m.normals.buffer, m.colors.buffer, m.indices.buffer);
}

self.onmessage = () => {
  const terrain = buildTerrain();
  const groundY = terrain.heightAt(0, 0);
  const fox = buildFox(0.04);
  const props = buildForestProps(terrain, { x: 0, z: 0 });

  /** @type {Transferable[]} */
  const transfer = [];
  collectBuffers(terrain.geometry, transfer);
  collectBuffers(props, transfer);
  collectBuffers(fox.body, transfer);
  collectBuffers(fox.head.geometry, transfer);
  collectBuffers(fox.tail.geometry, transfer);
  collectBuffers(fox.earL.geometry, transfer);
  collectBuffers(fox.earR.geometry, transfer);

  const send = /** @type {(msg: unknown, transfer: Transferable[]) => void} */ (
    /** @type {unknown} */ (self.postMessage)
  );
  send({
    groundY,
    terrain: terrain.geometry,
    props,
    fox,
  }, transfer);
};
