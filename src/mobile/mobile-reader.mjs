export function clampFontSize(value, min = 16, max = 34, fallback = 20) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.round(Math.min(max, Math.max(min, number)));
}

export function clampMobileSpeed(value, min = 60, max = 450, fallback = 180) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.round(Math.min(max, Math.max(min, number)));
}

export function speedStep(current, delta, min = 60, max = 450, step = 15) {
  return clampMobileSpeed(clampMobileSpeed(current, min, max) + delta * step, min, max);
}

// scrollWidth includes the element's right padding for a single column, so
// rounding is more reliable than ceil here: it keeps a one-column document at
// one page while still counting every additionally used column.
export function pageCountFromMeasures(scrollWidth, columnWidth, gap) {
  const scroll = Math.max(0, Number(scrollWidth) || 0);
  const column = Math.max(1, Number(columnWidth) || 1);
  const spacing = Math.max(0, Number(gap) || 0);
  if (scroll <= column) return 1;
  return Math.max(1, Math.round((scroll + spacing) / (column + spacing)));
}

const WORD_RE = /\S+/gu;

export function countWords(text) {
  if (!text) return 0;
  const matches = String(text).match(WORD_RE);
  return matches ? matches.length : 0;
}

export function wordsInRange(text, start, end) {
  const value = String(text || '');
  const from = Math.max(0, Math.min(value.length, start | 0));
  const to = Math.max(from, Math.min(value.length, end | 0));
  if (to <= from) return 0;
  return countWords(value.slice(from, to));
}

export function pageTurnDelayMs(wordsOnCurrentPage, wpm) {
  const words = Math.max(1, Number(wordsOnCurrentPage) || 0);
  const speed = clampMobileSpeed(wpm);
  return (words / speed) * 60_000;
}

// Continuous scroll is the default reading mode: progress follows the scroll
// distance, and auto-turn moves the content at the selected words per minute.
export function scrollProgress(scrollTop, scrollHeight, clientHeight) {
  const max = Math.max(0, (Number(scrollHeight) || 0) - (Number(clientHeight) || 0));
  if (max <= 0) return 0;
  return Math.min(1, Math.max(0, (Number(scrollTop) || 0) / max));
}

export function clampScrollTop(value, scrollHeight, clientHeight) {
  const max = Math.max(0, (Number(scrollHeight) || 0) - (Number(clientHeight) || 0));
  return Math.min(max, Math.max(0, Number(value) || 0));
}

export function autoScrollPxPerSecond(contentHeight, wordCount, wpm) {
  const height = Math.max(0, Number(contentHeight) || 0);
  const words = Math.max(1, Number(wordCount) || 0);
  const speed = clampMobileSpeed(wpm);
  return (speed / 60) * (height / words);
}

function isHeading(line) {
  return /^#{1,6}\s+/.test(line);
}

function cleanHeading(line) {
  return line.replace(/^#{1,6}\s+/, '').trim();
}

function pushParagraphBlocks(blocks, paragraph, start, isMarkdown) {
  const raw = String(paragraph || '');
  if (!raw.trim()) return;
  const lines = raw.split('\n');
  let cursor = 0;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const lineStart = start + cursor;
    const lineEnd = lineStart + line.length;
    const trimmed = line.trim();
    if (trimmed) {
      const heading = isMarkdown && isHeading(trimmed);
      blocks.push({
        type: heading ? 'heading' : 'paragraph',
        text: heading ? cleanHeading(trimmed) : line,
        start: lineStart,
        end: lineEnd,
      });
    }
    cursor += line.length;
    if (index < lines.length - 1) cursor += 1; // newline
  }
}

export function buildBlocks(text, options = {}) {
  const source = String(text || '').replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '');
  const markdown = Boolean(options.markdown);
  const blocks = [];
  const paragraphRe = /\n\s*\n+/g;
  let last = 0;
  let match;
  while ((match = paragraphRe.exec(source))) {
    pushParagraphBlocks(blocks, source.slice(last, match.index), last, markdown);
    last = match.index + match[0].length;
  }
  pushParagraphBlocks(blocks, source.slice(last), last, markdown);
  if (!blocks.length && source.trim()) {
    blocks.push({ type: 'paragraph', text: source.trim(), start: 0, end: source.length });
  }
  return blocks;
}

export function findBlockAtOffset(blocks, offset) {
  const value = Math.max(0, Number(offset) || 0);
  if (!Array.isArray(blocks) || !blocks.length) return 0;
  for (let index = 0; index < blocks.length; index += 1) {
    const block = blocks[index];
    if (value >= block.start && value <= block.end) return index;
    if (value < block.start) return Math.max(0, index - 1);
  }
  return blocks.length - 1;
}

export function clampOffset(offset, totalLength) {
  const max = Math.max(0, Number(totalLength) || 0);
  return Math.max(0, Math.min(max, Number(offset) || 0));
}

export function progressFromOffset(offset, totalLength) {
  const max = Math.max(1, Number(totalLength) || 0);
  return clampOffset(offset, max) / max;
}

export function offsetFromProgress(progress, totalLength) {
  const max = Math.max(0, Number(totalLength) || 0);
  const ratio = Math.min(1, Math.max(0, Number(progress) || 0));
  return Math.round(ratio * max);
}
