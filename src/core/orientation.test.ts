import test from 'node:test';
import assert from 'node:assert/strict';
import { OrientationMapper, shortestAngleDeltaDeg } from './orientation';

test('shortestAngleDeltaDeg wraps properly across 0/360 boundary', () => {
  assert.equal(shortestAngleDeltaDeg(5, 355), 10);
  assert.equal(shortestAngleDeltaDeg(355, 5), -10);
  assert.equal(shortestAngleDeltaDeg(180, 0), 180);
});

test('OrientationMapper centers on calibration and maps yaw/pitch in portrait', () => {
  const mapper = new OrientationMapper({ smoothing: 1, deadZoneDeg: 0.5 });
  const ref = { alpha: 180, beta: 45, gamma: 0, screenAngle: 0 };
  mapper.calibrate(ref);

  // At reference, pointer is centered
  const atCenter = mapper.update(ref, 1);
  assert.ok(Math.abs(atCenter.aim.x - 0.5) < 0.01);
  assert.ok(Math.abs(atCenter.aim.y - 0.5) < 0.01);

  // Small jitter inside dead zone stays centered
  const jitter = mapper.update({ alpha: 180.2, beta: 45.2, gamma: 0, screenAngle: 0 }, 1);
  assert.equal(jitter.aim.x, 0.5);
  assert.equal(jitter.aim.y, 0.5);

  // Turning right (alpha decreases) moves aim right toward 1.0
  const right = mapper.update({ alpha: 155, beta: 45, gamma: 0, screenAngle: 0 }, 1);
  assert.ok(right.aim.x > 0.9);

  // Turning left (alpha increases) moves aim left toward 0.0
  const left = mapper.update({ alpha: 205, beta: 45, gamma: 0, screenAngle: 0 }, 1);
  assert.ok(left.aim.x < 0.1);

  // Pitching up (beta increases) moves aim up toward 0.0
  const up = mapper.update({ alpha: 180, beta: 60, gamma: 0, screenAngle: 0 }, 1);
  assert.ok(up.aim.y < 0.1);
});

test('OrientationMapper maps landscape screenAngle=90 consistently', () => {
  const mapper = new OrientationMapper({ smoothing: 1, deadZoneDeg: 0.2 });
  // Held in landscape (screen rotated 90 deg CCW) tilted 40 deg toward user
  const ref = { alpha: 90, beta: 0, gamma: -40, screenAngle: 90 };
  mapper.calibrate(ref);

  const centered = mapper.update(ref, 1);
  assert.ok(Math.abs(centered.aim.x - 0.5) < 0.02);
  assert.ok(Math.abs(centered.aim.y - 0.5) < 0.02);

  // Yaw right around world Z (alpha decreases by 20 deg) still maps to +X on screen
  const yawRight = mapper.update({ alpha: 70, beta: 0, gamma: -40, screenAngle: 90 }, 1);
  assert.ok(yawRight.aim.x > 0.8);
});
