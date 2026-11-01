import test from 'node:test';
import assert from 'node:assert/strict';
import {
  adaptSpeed,
  clampSpeed,
  getPixelSpeed,
  shouldAdapt,
} from '../src/lib/adaptive.mjs';

test('backward corrections gradually slow the pace and respect the minimum', () => {
  assert.equal(adaptSpeed(200, 'backward'), 180);
  assert.equal(adaptSpeed(180, 'backward'), 162);
  assert.equal(adaptSpeed(65, 'backward'), 60);
  assert.equal(adaptSpeed(60, 'backward'), 60);
});

test('forward corrections raise pace gently and respect the maximum', () => {
  assert.equal(adaptSpeed(200, 'forward'), 210);
  assert.equal(adaptSpeed(440, 'forward'), 450);
  assert.equal(adaptSpeed(450, 'forward'), 450);
  assert.equal(adaptSpeed(200, 'unsupported'), 200);
});

test('pace input is integer-bounded and malformed settings have a safe fallback', () => {
  assert.equal(clampSpeed(59), 60);
  assert.equal(clampSpeed(451), 450);
  assert.equal(clampSpeed(180.6), 181);
  assert.equal(clampSpeed('215'), 215);
  assert.equal(clampSpeed(undefined), 180);
  assert.equal(clampSpeed(NaN), 180);
  assert.equal(clampSpeed(Infinity), 180);
});

test('rendered density controls scroll speed as font size and wrapping change', () => {
  const normal = { wordCount: 500, contentHeight: 1500, viewportHeight: 700 };
  const largerFont = { ...normal, contentHeight: 2000 };
  assert.equal(getPixelSpeed(180, normal), 9);
  assert.equal(getPixelSpeed(180, largerFont), 12);
  assert.equal(getPixelSpeed(360, normal), 18);
});

test('short documents do not scroll and unavailable density has a modest fallback', () => {
  assert.equal(getPixelSpeed(180, { wordCount: 300, contentHeight: 700, viewportHeight: 700 }), 0);
  for (const geometry of [
    { wordCount: 0, contentHeight: 3000, viewportHeight: 700 },
    undefined,
    { wordCount: NaN, contentHeight: Infinity },
  ]) {
    assert.ok(Math.abs(getPixelSpeed(180, geometry) - 7.2) < 1e-9);
  }
});

test('pathological density cannot make a PDF race or stall', () => {
  assert.equal(getPixelSpeed(450, { wordCount: 1, contentHeight: 100000, viewportHeight: 700 }), 60);
  assert.equal(getPixelSpeed(60, { wordCount: 100000, contentHeight: 1000, viewportHeight: 700 }), 0.5);
});

test('one correction is accepted per cooldown, including the first event at time zero', () => {
  assert.equal(shouldAdapt(0, null), true);
  assert.equal(shouldAdapt(0, undefined), true);
  assert.equal(shouldAdapt(1999, 0), false);
  assert.equal(shouldAdapt(2000, 0), true);
  assert.equal(shouldAdapt(2500, 1000), false);
  assert.equal(shouldAdapt(3000, 1000), true);
  assert.equal(shouldAdapt(500, 1000), false);
  assert.equal(shouldAdapt(NaN, 0), false);
  assert.equal(shouldAdapt(3000, NaN), false);
});
