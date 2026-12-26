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

// Mobile WebViews quantize scrollTop to whole CSS pixels, so sub-pixel per
// frame increments are silently dropped at low WPM. Carry the remainder
// between frames to keep the average speed accurate from 60 to 450 WPM.
export function autoScrollDelta(carry, pxPerSecond, dtMs) {
  const total = (Math.max(0, Number(carry)) || 0)
    + ((Math.max(0, Number(pxPerSecond)) || 0) * (Math.max(0, Number(dtMs)) || 0)) / 1000;
  const whole = Math.floor(total);
  return { whole, carry: total - whole };
}

function isHeading(line) {
  return /^#{1,6}\s+/.test(line);
}

function cleanHeading(line) {
  return line.replace(/^#{1,6}\s+/, '').trim();
}

export function pdfPageStarts(pageTexts) {
  const pages = Array.isArray(pageTexts) ? pageTexts : [];
  const starts = [];
  let offset = 0;
  for (let index = 0; index < pages.length; index += 1) {
    starts.push(offset);
    offset += String(pages[index] || '').length + (index < pages.length - 1 ? 2 : 0);
  }
  return starts;
}

function pageNumberAt(starts, position) {
  if (!Array.isArray(starts) || !starts.length) return null;
  let page = 1;
  for (let index = 1; index < starts.length; index += 1) {
    if (position >= starts[index]) page = index + 1;
    else break;
  }
  return page;
}

export function pdfPageFromOffset(pageStarts, offset) {
  return pageNumberAt(pageStarts, Math.max(0, Number(offset) || 0));
}

// Keep the source's line breaks inside a single block: splitting every line
// into its own paragraph would invent breaks the PDF/text never had.
function pushParagraphBlocks(blocks, paragraph, start, isMarkdown, pageStarts) {
  const raw = String(paragraph || '');
  const leading = raw.length - raw.trimStart().length;
  const trailing = raw.length - raw.trimEnd().length;
  if (leading + trailing >= raw.length) return;
  const text = raw.slice(leading, raw.length - trailing);
  const blockStart = start + leading;
  const page = pageNumberAt(pageStarts, blockStart);
  if (isMarkdown) {
    const firstLine = text.split('\n', 1)[0];
    if (isHeading(firstLine)) {
      blocks.push({
        type: 'heading',
        text: cleanHeading(firstLine),
        start: blockStart,
        end: blockStart + firstLine.length,
        page,
      });
      const restStart = firstLine.length;
      const rest = text.slice(restStart);
      const restLeading = rest.length - rest.trimStart().length;
      const restTrailing = rest.length - rest.trimEnd().length;
      if (restLeading + restTrailing < rest.length) {
        const bodyText = rest.slice(restLeading, rest.length - restTrailing);
        const bodyStart = blockStart + restStart + restLeading;
        blocks.push({
          type: 'paragraph',
          text: bodyText,
          start: bodyStart,
          end: bodyStart + bodyText.length,
          page: pageNumberAt(pageStarts, bodyStart),
        });
      }
      return;
    }
  }
  blocks.push({
    type: 'paragraph',
    text,
    start: blockStart,
    end: blockStart + text.length,
    page,
  });
}

export function buildBlocks(text, options = {}) {
  const source = String(text || '').replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '');
  const markdown = Boolean(options.markdown);
  const pageStarts = options.pageStarts;
  const blocks = [];
  const paragraphRe = /\n[ \t]*\n+/g;
  let last = 0;
  let match;
  while ((match = paragraphRe.exec(source))) {
    pushParagraphBlocks(blocks, source.slice(last, match.index), last, markdown, pageStarts);
    last = match.index + match[0].length;
  }
  pushParagraphBlocks(blocks, source.slice(last), last, markdown, pageStarts);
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
