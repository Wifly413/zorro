import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildTerrain, buildForestProps } from '../src/forest.js';
import { buildFox } from '../src/fox.js';
import { GeoBuilder, VoxelSet, rgb } from '../src/voxel.js';

test('mesher culls exactly the shared faces of every 2×2×2 voxel arrangement', () => {
  const white = rgb(0xffffff);
  for (let mask = 1; mask < 256; mask++) {
    const volume = new VoxelSet();
    let exposedFaces = 0;
    for (let i = 0; i < 8; i++) {
      if (!(mask & (1 << i))) continue;
      volume.set((i & 1) - 1, (i >> 1) & 1, (i >> 2) & 1, white);
      exposedFaces += 6;
      for (const axis of [1, 2, 4]) {
        // Each occupied pair removes two faces. Count each pair once.
        if (!(i & axis) && (mask & (1 << (i | axis)))) exposedFaces -= 2;
      }
    }
    const builder = new GeoBuilder();
    volume.flush(builder, { size: 1 });
    const mesh = builder.build();
    assert.equal(mesh.vertexCount, exposedFaces * 4, `voxel mask ${mask} vertices`);
    assert.equal(mesh.indexCount, exposedFaces * 6, `voxel mask ${mask} indices`);
  }
});

test('a joint culls faces across voxel groups and requires a valid voxel size', () => {
  const volume = new VoxelSet();
  const color = rgb(0xc74e16);
  volume.set(0, 0, 0, color, 0);
  volume.set(1, 0, 0, color, 1);

  for (const group of [0, 1]) {
    const builder = new GeoBuilder();
    volume.flush(builder, { size: 1, group });
    const mesh = builder.build();
    assert.equal(mesh.vertexCount, 20);
    assert.equal(mesh.indexCount, 30);
  }

  for (const size of [0, -1, NaN, Infinity]) {
    assert.throws(() => volume.flush(new GeoBuilder(), { size }), RangeError);
  }
});

/** @param {import('../src/voxel.js').MeshData} mesh */
function assertSurface(mesh) {
  assert.ok(mesh.vertexCount > 0);
  assert.equal(mesh.vertexCount % 4, 0);
  assert.equal(mesh.indexCount, (mesh.vertexCount / 4) * 6);
  assert.equal(mesh.positions.length, mesh.vertexCount * 3);
  assert.equal(mesh.normals.length, mesh.vertexCount * 3);
  assert.equal(mesh.colors.length, mesh.vertexCount * 3);
  assert.equal(mesh.indices.length, mesh.indexCount);
  assert.ok(mesh.positions.every(Number.isFinite));
  assert.ok(mesh.bounds.min.every(Number.isFinite));
  assert.ok(mesh.bounds.max.every(Number.isFinite));
  assert.ok(Number.isFinite(mesh.bounds.radius) && mesh.bounds.radius > 0);
}

test('the terrain, fox rig and forest props produce renderable geometry', () => {
  const terrain = buildTerrain();
  const fox = buildFox();
  const forest = buildForestProps(terrain, { x: 0, z: 0 });

  assertSurface(terrain.geometry);
  assertSurface(forest);
  assertSurface(fox.body);
  for (const part of [fox.head, fox.tail, fox.earL, fox.earR]) {
    assertSurface(part.geometry);
    assert.equal(part.pivot.length, 3);
    assert.ok(part.pivot.every(Number.isFinite));
  }
  assert.ok(fox.head.pivot[0] > 0 && fox.tail.pivot[0] < 0);
  assert.ok(fox.earL.pivot[2] < 0);
  assert.equal(fox.earL.pivot[2], -fox.earR.pivot[2]);
  assert.equal(terrain.heightAt(0, 0), terrain.heightAt(1, 1));
  assert.equal(terrain.heightAt(100, 100), 0);
});
