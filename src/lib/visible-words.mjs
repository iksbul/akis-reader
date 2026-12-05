const DEFAULT_RATIO = 1.414;
export const PAGE_GAP = 30;

/**
 * Count visible PDF words without touching the DOM for every page.
 * Pages are uniform-width boxes stacked with a fixed gap, so vertical offsets
 * can be derived from the stored aspect ratios. All vertical values are in the
 * same coordinate space (viewport-relative pixels).
 */
export function visiblePdfWords({
  pageRatios,
  pageWords,
  pageWidth,
  stackTop,
  viewportTop,
  viewportBottom,
  gap = PAGE_GAP,
} = {}) {
  if (!Array.isArray(pageRatios) || !pageRatios.length) return 0;
  const width = Number(pageWidth);
  const top = Number(stackTop);
  const visibleTop = Number(viewportTop);
  const visibleBottom = Number(viewportBottom);
  if (!Number.isFinite(width) || width <= 0
    || !Number.isFinite(top) || !Number.isFinite(visibleTop) || !Number.isFinite(visibleBottom)) {
    return 0;
  }
  const words = Array.isArray(pageWords) ? pageWords : [];
  let offset = top;
  let visible = 0;
  for (let index = 0; index < pageRatios.length; index += 1) {
    if (offset > visibleBottom) break;
    const ratio = Number(pageRatios[index]);
    const height = width * (Number.isFinite(ratio) && ratio > 0 ? ratio : DEFAULT_RATIO);
    if (offset + height >= visibleTop) {
      const overlap = Math.min(offset + height, visibleBottom) - Math.max(offset, visibleTop);
      if (overlap > 0) visible += (Number(words[index]) || 0) * (overlap / height);
    }
    offset += height + gap;
  }
  return visible;
}
