import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampFontSize,
  clampMobileSpeed,
  speedStep,
  pageCountFromMeasures,
  countWords,
  wordsInRange,
  pageTurnDelayMs,
  buildBlocks,
  pdfPageStarts,
  findBlockAtOffset,
  clampOffset,
  progressFromOffset,
  offsetFromProgress,
  scrollProgress,
  clampScrollTop,
  autoScrollPxPerSecond,
} from '../src/mobile/mobile-reader.mjs';

test('clampFontSize clamps to mobile range and rounds', () => {
  assert.equal(clampFontSize(10), 16);
  assert.equal(clampFontSize(40), 34);
  assert.equal(clampFontSize(21.6), 22);
  assert.equal(clampFontSize(undefined), 20);
});

test('clampMobileSpeed and speedStep use 15 wpm increments', () => {
  assert.equal(clampMobileSpeed(30), 60);
  assert.equal(clampMobileSpeed(999), 450);
  assert.equal(speedStep(180, 1), 195);
  assert.equal(speedStep(180, -1), 165);
  assert.equal(speedStep(450, 1), 450);
  assert.equal(speedStep(60, -1), 60);
});

test('pageCountFromMeasures counts used columns without an empty page', () => {
  // A single column reports clientWidth (column + right padding) as scrollWidth.
  assert.equal(pageCountFromMeasures(350, 286, 104), 1);
  assert.equal(pageCountFromMeasures(286, 286, 104), 1);
  assert.equal(pageCountFromMeasures(676, 286, 104), 2);
  assert.equal(pageCountFromMeasures(1066, 286, 104), 3);
  assert.equal(pageCountFromMeasures(0, 286, 104), 1);
  assert.equal(pageCountFromMeasures(Number.NaN, 0, -5), 1);
});

test('countWords and wordsInRange count visible words', () => {
  assert.equal(countWords('Merhaba dünya  güzel   kitap'), 4);
  assert.equal(countWords(''), 0);
  const text = 'Bir iki üç dört beş';
  assert.equal(wordsInRange(text, 0, 7), 2); // "Bir iki"
  assert.equal(wordsInRange(text, 8, text.length), 3);
});

test('pageTurnDelayMs derives delay from words and WPM', () => {
  assert.equal(pageTurnDelayMs(180, 180), 60000);
  assert.equal(pageTurnDelayMs(90, 180), 30000);
  assert.equal(pageTurnDelayMs(0, 180), (1 / 180) * 60000);
});

test('buildBlocks preserves source lines inside paragraphs and recognizes markdown headings', () => {
  const source = 'Başlık\n\nBirinci paragraf.\nİkinci satır.\n\n## Bölüm\n\nSon.';
  const blocks = buildBlocks(source, { markdown: true });
  assert.deepEqual(blocks.map((b) => ({ type: b.type, text: b.text })), [
    { type: 'paragraph', text: 'Başlık' },
    { type: 'paragraph', text: 'Birinci paragraf.\nİkinci satır.' },
    { type: 'heading', text: 'Bölüm' },
    { type: 'paragraph', text: 'Son.' },
  ]);
  assert.ok(blocks.every((b) => source.slice(b.start, b.end) === b.text || b.type === 'heading'));
  assert.equal(blocks[0].start, 0);
});

test('buildBlocks keeps PDF pages and their lines faithful without re-chunking', () => {
  const page1 = 'İlk cümle. İkinci cümle. Üçüncü cümle.\nDevam eden satır.';
  const page2 = 'İkinci sayfa ilk satır.\nİkinci sayfa son satır.';
  const source = `${page1}\n\n${page2}`;
  const pageStarts = pdfPageStarts([page1, page2]);
  assert.deepEqual(pageStarts, [0, page1.length + 2]);
  const blocks = buildBlocks(source, { pageStarts });
  assert.deepEqual(blocks.map((b) => ({ type: b.type, text: b.text, page: b.page })), [
    { type: 'paragraph', text: page1, page: 1 },
    { type: 'paragraph', text: page2, page: 2 },
  ]);
  assert.equal(source.slice(blocks[0].start, blocks[0].end), page1);
  assert.equal(source.slice(blocks[1].start, blocks[1].end), page2);
});

test('offset helpers map offsets and progress safely', () => {
  const blocks = buildBlocks('abc\n\ndefg\n\nhij');
  const total = 'abc\n\ndefg\n\nhij'.length;
  assert.equal(findBlockAtOffset(blocks, 0), 0);
  assert.equal(findBlockAtOffset(blocks, 6), 1);
  assert.equal(clampOffset(-5, total), 0);
  assert.equal(clampOffset(999, total), total);
  assert.equal(progressFromOffset(0, 100), 0);
  assert.equal(progressFromOffset(50, 100), 0.5);
  assert.equal(offsetFromProgress(0.5, 100), 50);
});

test('scrollProgress and clampScrollTop follow scroll distance safely', () => {
  assert.equal(scrollProgress(0, 2000, 800), 0);
  assert.equal(scrollProgress(600, 2000, 800), 0.5);
  assert.equal(scrollProgress(1200, 2000, 800), 1);
  assert.equal(scrollProgress(5000, 2000, 800), 1);
  assert.equal(scrollProgress(-50, 2000, 800), 0);
  // Content shorter than the viewport has no scroll range.
  assert.equal(scrollProgress(100, 500, 800), 0);
  assert.equal(clampScrollTop(-10, 2000, 800), 0);
  assert.equal(clampScrollTop(500, 2000, 800), 500);
  assert.equal(clampScrollTop(5000, 2000, 800), 1200);
  assert.equal(clampScrollTop(1000, 2000, 500), 1000);
  assert.equal(clampScrollTop(2000, 2000, 500), 1500);
});

test('autoScrollPxPerSecond converts reading speed using rendered height', () => {
  // 180 wpm = 3 words/s; 1000 words over 4000px => 4px per word => 12px/s.
  assert.equal(autoScrollPxPerSecond(4000, 1000, 180), 12);
  // Doubling the font size doubles the pixel speed for the same WPM.
  assert.equal(autoScrollPxPerSecond(8000, 1000, 180), 24);
  assert.equal(autoScrollPxPerSecond(4000, 1000, 360), 24);
  // Speed is clamped to the supported range and empty docs stay safe.
  assert.equal(autoScrollPxPerSecond(4000, 1000, 10), (60 / 60) * 4);
  assert.equal(autoScrollPxPerSecond(0, 0, 180), 0);
});
