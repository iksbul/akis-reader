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
  findBlockAtOffset,
  clampOffset,
  progressFromOffset,
  offsetFromProgress,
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

test('buildBlocks splits paragraphs and recognizes markdown headings', () => {
  const blocks = buildBlocks('Başlık\n\nBirinci paragraf.\nİkinci satır.\n\n## Bölüm\n\nSon.', { markdown: true });
  assert.deepEqual(blocks.map((b) => ({ type: b.type, text: b.text })), [
    { type: 'paragraph', text: 'Başlık' },
    { type: 'paragraph', text: 'Birinci paragraf.' },
    { type: 'paragraph', text: 'İkinci satır.' },
    { type: 'heading', text: 'Bölüm' },
    { type: 'paragraph', text: 'Son.' },
  ]);
  assert.ok(blocks.every((b) => b.end >= b.start));
  assert.equal(blocks[0].start, 0);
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
