import test from 'node:test';
import assert from 'node:assert/strict';
import { getGateRect, resolveCircleRectCollision, type BallState } from './levels';

test('resolveCircleRectCollision pushes ball out and reflects inward velocity', () => {
  const ball: BallState = { x: 92, y: 50, vx: 100, vy: 0 };
  const wall = { x: 100, y: 0, w: 20, h: 100 };

  const collided = resolveCircleRectCollision(ball, wall, 16, 0.5);
  assert.equal(collided, true);
  assert.ok(ball.x <= 84.01);
  assert.ok(ball.vx < 0);
});

test('getGateRect oscillates along specified axis', () => {
  const gate = { x: 100, y: 200, w: 20, h: 60, axis: 'y' as const, range: 50, speed: 1, phase: 0 };
  const r0 = getGateRect(gate, 0);
  const r1 = getGateRect(gate, Math.PI / 2);
  assert.equal(r0.y, 200);
  assert.ok(Math.abs(r1.y - 250) < 0.01);
});
