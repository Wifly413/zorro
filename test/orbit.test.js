import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Orbit } from '../src/orbit.js';

const pose = ({ theta, phi, radius }) => [theta, phi, radius];

test('URL options default and clamp the initial pose', () => {
  const defaults = new Orbit('');
  assert.deepEqual(pose(defaults), [-1.05, 1.38, 4.4]);
  assert.equal(defaults.startsMoving, true);

  const invalid = new Orbit('?theta=NaN&phi=&r=1e309&spin=bogus');
  assert.deepEqual(pose(invalid), pose(defaults));
  assert.equal(invalid.startsMoving, true);

  const custom = new Orbit('?theta=-9&theta=-1&phi=4&r=2&spin=0');
  assert.deepEqual(pose(custom), [-1.85, 1.52, 3.4]);
  assert.equal(custom.startsMoving, false);
});

test('rotation and zoom stay bounded and recentre on the URL pose', () => {
  const orbit = new Orbit('?theta=-1.2&phi=1.1&r=6');
  orbit.rotate(50, -50);
  orbit.dollyTo(Infinity);
  orbit.advance(0.05, 'settle');
  assert.ok(orbit.theta > -1.2 && orbit.theta < -0.75);

  orbit.advance(0.05, 'snap');
  assert.deepEqual(pose(orbit), [-0.75, 0.62, 8.2]);

  orbit.rotate(NaN, NaN);
  orbit.dollyTo(NaN);
  orbit.advance(0.05, 'snap');
  assert.deepEqual(pose(orbit), [-0.75, 0.62, 8.2]);

  orbit.reset();
  for (let frame = 0; frame < 60; frame++) orbit.advance(1 / 60, 'settle');
  assert.ok(orbit.radius > 6 && orbit.radius < 8.2);
  for (let frame = 0; frame < 120; frame++) orbit.advance(1 / 60, 'settle');
  assert.deepEqual(pose(orbit), [-1.2, 1.1, 6]);
});

test('idle drift reverses without overshooting either end of the camera arc', () => {
  const orbit = new Orbit('?theta=-0.75');
  let low = orbit.theta;
  let high = -Infinity;
  for (let frame = 0; frame < 1100; frame++) {
    orbit.advance(0.05, 'drift');
    assert.ok(orbit.theta >= -1.85 && orbit.theta <= -0.75, `frame ${frame}: ${orbit.theta}`);
    if (frame < 500) low = Math.min(low, orbit.theta);
    if (frame >= 500) high = Math.max(high, orbit.theta);
  }
  assert.ok(low < -1.8);
  assert.ok(high > -0.8);
});
