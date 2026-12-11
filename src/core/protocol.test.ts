import test from 'node:test';
import assert from 'node:assert/strict';
import { parseControllerMessage, parseHostMessage } from './protocol';

test('parseControllerMessage accepts valid v1 messages', () => {
  const hello = parseControllerMessage({ v: 1, type: 'hello', screenAngle: 90 });
  assert.deepEqual(hello, { v: 1, type: 'hello', screenAngle: 90 });

  const input = parseControllerMessage({
    v: 1,
    type: 'input',
    seq: 42,
    alpha: 120.5,
    beta: 35,
    gamma: -12,
    roll: 0.4,
    pitch: -0.25,
    primary: true,
    secondary: false,
    screenAngle: 0,
  });
  assert.ok(input && input.type === 'input');
  assert.equal(input.seq, 42);
  assert.equal(input.primary, true);

  const ping = parseControllerMessage({ v: 1, type: 'ping', t: 1234.5, latencyMs: 28 });
  assert.deepEqual(ping, { v: 1, type: 'ping', t: 1234.5, latencyMs: 28 });

  const recalibrate = parseControllerMessage({ v: 1, type: 'recalibrate' });
  assert.deepEqual(recalibrate, { v: 1, type: 'recalibrate' });
});

test('parseControllerMessage rejects invalid versions, types, and out-of-range numbers', () => {
  assert.equal(parseControllerMessage(null), null);
  assert.equal(parseControllerMessage({ v: 2, type: 'recalibrate' }), null);
  assert.equal(parseControllerMessage({ v: 1, type: 'unknown' }), null);
  assert.equal(
    parseControllerMessage({
      v: 1,
      type: 'input',
      seq: 1,
      alpha: 0,
      beta: 250, // out of [-180, 180]
      gamma: 0,
      roll: 0,
      pitch: 0,
      primary: false,
      secondary: false,
      screenAngle: 0,
    }),
    null,
  );
  assert.equal(
    parseControllerMessage({
      v: 1,
      type: 'input',
      seq: 1,
      alpha: 0,
      beta: 0,
      gamma: 0,
      roll: Number.NaN,
      pitch: 0,
      primary: false,
      secondary: false,
      screenAngle: 0,
    }),
    null,
  );
  assert.equal(
    parseControllerMessage({
      v: 1,
      type: 'input',
      seq: 1,
      alpha: 0,
      beta: 0,
      gamma: 0,
      roll: 1.5, // out of [-1, 1]
      pitch: 0,
      primary: 'yes',
      secondary: false,
      screenAngle: 0,
    }),
    null,
  );
});

test('parseHostMessage accepts valid v1 messages and rejects invalid payloads', () => {
  const haptic = parseHostMessage({ v: 1, type: 'haptic', pattern: [20, 40, 20] });
  assert.deepEqual(haptic, { v: 1, type: 'haptic', pattern: [20, 40, 20] });

  const ui = parseHostMessage({
    v: 1,
    type: 'ui',
    profile: 'aim',
    gameTitle: 'Target Range',
    sensitivity: 1.2,
  });
  assert.ok(ui && ui.type === 'ui');

  assert.equal(parseHostMessage({ v: 1, type: 'haptic', pattern: [] }), null);
  assert.equal(parseHostMessage({ v: 1, type: 'haptic', pattern: [99999] }), null);
  assert.equal(
    parseHostMessage({ v: 1, type: 'ui', profile: 'invalid', gameTitle: null, sensitivity: 1 }),
    null,
  );
  assert.equal(parseHostMessage({ v: 1, type: 'pause', paused: 'true' }), null);
});
