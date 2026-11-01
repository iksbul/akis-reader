const MIN_WPM = 60;
const MAX_WPM = 450;
const DEFAULT_WPM = 180;
const ADAPTATION_COOLDOWN_MS = 2_000;

/** Keep persisted settings and user input within a readable, predictable range. */
export function clampSpeed(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_WPM;
  return Math.round(Math.min(MAX_WPM, Math.max(MIN_WPM, parsed)));
}

/**
 * Translate reading pace to pixels per second using the rendered document's
 * height and word count. Sparse PDFs and image-only pages use a conservative
 * density instead of allowing a tiny word count to produce a huge scroll jump.
 */
export function getPixelSpeed(wpm, { wordCount, contentHeight, viewportHeight } = {}) {
  const words = Number(wordCount);
  const height = Number(contentHeight);
  const viewport = Number(viewportHeight);
  const hasHeight = Number.isFinite(height) && height > 0;
  const hasViewport = Number.isFinite(viewport) && viewport > 0;

  if (hasHeight && hasViewport && height <= viewport) return 0;

  const hasDensity = hasHeight && Number.isFinite(words) && words > 0;
  const pixelsPerWord = hasDensity
    ? Math.min(8, Math.max(0.5, height / words))
    : 2.4;

  return (clampSpeed(wpm) / 60) * pixelsPerWord;
}

/** One explicit correction changes the pace gently; timing is owned by the UI. */
export function adaptSpeed(current, direction) {
  const speed = clampSpeed(current);
  if (direction === 'backward') return clampSpeed(speed * 0.9);
  if (direction === 'forward') return clampSpeed(speed * 1.05);
  return speed;
}

/** Use the same monotonic clock (performance.now) for both arguments. */
export function shouldAdapt(now, lastChange) {
  if (!Number.isFinite(now) || now < 0) return false;
  if (lastChange === null || lastChange === undefined) return true;
  if (!Number.isFinite(lastChange) || lastChange < 0) return false;
  return now - lastChange >= ADAPTATION_COOLDOWN_MS;
}
