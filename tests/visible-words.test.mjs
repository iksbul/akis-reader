import test from 'node:test';
import assert from 'node:assert/strict';
import { PAGE_GAP, visiblePdfWords } from '../src/lib/visible-words.mjs';

const base = {
  pageRatios: [1, 1, 1],
  pageWords: [100, 200, 300],
  pageWidth: 100,
  stackTop: 0,
};
// Page 0: 0..100, page 1: 130..230, page 2: 260..360 with the default 30px gap.

test('a page fully inside the viewport counts all of its words', () => {
  assert.equal(visiblePdfWords({ ...base, viewportTop: 0, viewportBottom: 100 }), 100);
});

test('adjacent pages and the gap are handled exactly', () => {
  assert.equal(visiblePdfWords({ ...base, viewportTop: 0, viewportBottom: 260 }), 300);
  assert.equal(visiblePdfWords({ ...base, viewportTop: 100, viewportBottom: 130 }), 0);
  assert.equal(visiblePdfWords({ ...base, viewportTop: 140, viewportBottom: 140 }), 0);
});

test('a partially visible page counts only the overlapping fraction', () => {
  assert.equal(visiblePdfWords({ ...base, viewportTop: 50, viewportBottom: 100 }), 50);
  assert.equal(visiblePdfWords({ ...base, viewportTop: 155, viewportBottom: 205 }), 100);
});

test('the stack offset moves the whole page range', () => {
  assert.equal(visiblePdfWords({ ...base, stackTop: 1000, viewportTop: 1000, viewportBottom: 1100 }), 100);
  assert.equal(visiblePdfWords({ ...base, stackTop: 1000, viewportTop: 0, viewportBottom: 100 }), 0);
});

test('malformed input falls back safely to zero', () => {
  assert.equal(visiblePdfWords(), 0);
  assert.equal(visiblePdfWords({ ...base, pageRatios: [] }), 0);
  assert.equal(visiblePdfWords({ ...base, pageRatios: 'x', viewportTop: 0, viewportBottom: 100 }), 0);
  assert.equal(visiblePdfWords({ ...base, pageWidth: 0, viewportTop: 0, viewportBottom: 100 }), 0);
  assert.equal(visiblePdfWords({ ...base, pageWidth: NaN, viewportTop: 0, viewportBottom: 100 }), 0);
  assert.equal(visiblePdfWords({ ...base, stackTop: NaN, viewportTop: 0, viewportBottom: 100 }), 0);
  assert.equal(visiblePdfWords({ ...base, pageWords: null, viewportTop: 0, viewportBottom: 100 }), 0);
});

test('a different gap value is respected', () => {
  // With no gap, page 1 starts at 100 and is fully visible by 200.
  assert.equal(visiblePdfWords({ ...base, gap: 0, viewportTop: 0, viewportBottom: 200 }), 300);
  assert.equal(PAGE_GAP, 30);
});
