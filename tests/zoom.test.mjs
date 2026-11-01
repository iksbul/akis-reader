import test from 'node:test';
import assert from 'node:assert/strict';
import { clampZoom, zoomFromWheel, recognizeZoomKey } from '../src/lib/zoom.mjs';

test('zoom remains within supported bounds and preserves fractional input', () => {
  assert.equal(clampZoom(20), 60);
  assert.equal(clampZoom(300), 200);
  assert.equal(clampZoom(123.45), 123.45);
  assert.equal(clampZoom('140'), 140);
  for (const malformed of [undefined, NaN, Infinity, -Infinity, 'invalid']) {
    assert.equal(clampZoom(malformed), 100);
  }
});

test('pinching in and out changes document zoom smoothly in opposite directions', () => {
  assert.ok(zoomFromWheel(100, -5) > 100);
  assert.ok(zoomFromWheel(100, 5) < 100);
  assert.ok(zoomFromWheel(100, -10) > zoomFromWheel(100, -5));
  assert.ok(zoomFromWheel(100, 10) < zoomFromWheel(100, 5));
  const enlarged = zoomFromWheel(100, -5);
  assert.ok(Math.abs(zoomFromWheel(enlarged, 5) - 100) < 1e-10);
  assert.ok(Math.abs(zoomFromWheel(100, -100 * Math.log(1.5)) - 150) < 1e-10);
  assert.ok(zoomFromWheel(100, -0.01) > 100);
  assert.equal(zoomFromWheel(100, 0), 100);
});

test('wheel gestures respect limits without resetting when a large delta overflows', () => {
  assert.equal(zoomFromWheel(190, -1e300), 200);
  assert.equal(zoomFromWheel(70, 1e300), 60);
  assert.equal(zoomFromWheel(200, -10), 200);
  assert.equal(zoomFromWheel(60, 10), 60);
  assert.ok(zoomFromWheel(200, 5) < 200);
  assert.ok(zoomFromWheel(60, -5) > 60);
  for (const invalidDelta of [undefined, NaN, Infinity]) {
    assert.equal(zoomFromWheel(130, invalidDelta), 130);
  }
});

test('line and page wheel deltas normalize to the same pixel movement', () => {
  assert.equal(zoomFromWheel(100, -1, 1), zoomFromWheel(100, -16, 0));
  assert.equal(zoomFromWheel(100, 0.1, 2), zoomFromWheel(100, 80, 0));
});

test('plain plus, equals, minus, and numpad keys work across keyboard layouts', () => {
  for (const event of [
    { key: '+' }, { key: '=', shiftKey: true },
    { key: '+', code: 'NumpadAdd' }, { key: 'Unidentified', code: 'NumpadAdd' },
    { key: '+', repeat: true },
  ]) assert.equal(recognizeZoomKey(event), 1);
  for (const event of [
    { key: '-' }, { key: '−' },
    { key: '-', code: 'NumpadSubtract' }, { key: 'Unidentified', code: 'NumpadSubtract' },
  ]) assert.equal(recognizeZoomKey(event), -1);
  assert.equal(recognizeZoomKey({ key: 'f' }), 0);
  assert.equal(recognizeZoomKey(undefined), 0);
});

test('modified keys stay available for operating-system and application shortcuts', () => {
  for (const modifier of ['ctrlKey', 'metaKey', 'altKey']) {
    assert.equal(recognizeZoomKey({ key: '+', [modifier]: true }), 0);
    assert.equal(recognizeZoomKey({ code: 'NumpadSubtract', [modifier]: true }), 0);
  }
});
