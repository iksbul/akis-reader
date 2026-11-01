import test from 'node:test';
import assert from 'node:assert/strict';
import {
  anchoredScrollTop,
  itemOffsetRatio,
  normalizeReadingPosition,
  scrollProgress,
  scrollTopFromProgress,
} from '../src/lib/reading-position.mjs';

test('scroll progress survives a resized reading viewport', () => {
  const progress = scrollProgress(600, 2000, 800);
  assert.equal(progress, 0.5);
  assert.equal(scrollTopFromProgress(progress, 2600, 800), 900);
  assert.equal(scrollProgress(20, 500, 500), 0);
});

test('a page anchor restores the same point inside the page', () => {
  const offset = itemOffsetRatio(430, 250, 600);
  assert.equal(offset, 0.3);
  assert.equal(anchoredScrollTop({
    currentScrollTop: 900,
    viewportTop: 100,
    viewportHeight: 800,
    itemTop: 250,
    itemHeight: 600,
    itemOffset: offset,
    maximumScroll: 3000,
  }), 990);
});

test('stored positions are clamped and corrupt optional anchors are ignored', () => {
  assert.deepEqual(normalizeReadingPosition({
    type: 'pdf',
    progress: 2,
    zoom: 500,
    page: 4,
    pageOffset: -1,
    block: 8,
    blockOffset: 0.4,
  }), { type: 'pdf', progress: 1, zoom: 200, page: 4, pageOffset: 0, block: 8, blockOffset: 0.4 });
  assert.deepEqual(normalizeReadingPosition({ progress: 'bad', zoom: null, page: -2, block: 2.5 }), {
    type: 'text',
    progress: 0,
    zoom: 60,
  });
  assert.equal(normalizeReadingPosition(null), null);
});
