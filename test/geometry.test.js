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
    assert.equal(builder.build().getAttribute('position').count, exposedFaces * 6, `voxel mask ${mask}`);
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
    assert.equal(builder.build().getAttribute('position').count, 30);
  }

  for (const size of [0, -1, NaN, Infinity]) {
    assert.throws(() => volume.flush(new GeoBuilder(), { size }), RangeError);
  }
});

function assertSurface(geometry) {
  const position = geometry.getAttribute('position');
  assert.ok(position.count > 0);
  assert.equal(position.count % 6, 0);
  for (const name of ['position', 'normal', 'color']) {
    const attribute = geometry.getAttribute(name);
    assert.equal(attribute.itemSize, 3, name);
    assert.equal(attribute.count, position.count, name);
    assert.ok(attribute.array.every(Number.isFinite), name);
  }
  assert.ok(!geometry.boundingBox.isEmpty());
  assert.ok(Number.isFinite(geometry.boundingSphere.radius) && geometry.boundingSphere.radius > 0);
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
