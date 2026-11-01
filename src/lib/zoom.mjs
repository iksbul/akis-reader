const MIN_ZOOM = 60;
const MAX_ZOOM = 200;

export function clampZoom(value) {
  const number = Number(value);
  return Number.isFinite(number)
    ? Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, number))
    : 100;
}

export function zoomFromWheel(currentZoom, deltaY, deltaMode = 0) {
  const zoom = clampZoom(currentZoom);
  const delta = Number(deltaY);
  if (!Number.isFinite(delta) || delta === 0) return zoom;

  // WheelEvent uses pixels, lines, or pages. Preserve fractional gesture deltas
  // so slow pinches accumulate instead of being rounded away.
  const unit = deltaMode === 1 ? 16 : deltaMode === 2 ? 800 : 1;
  // Chromium maps touchpad scale to deltaY with -100 * log(scale).
  const exponent = Math.max(-1, Math.min(1, -delta * unit / 100));
  return clampZoom(zoom * Math.exp(exponent));
}

export function recognizeZoomKey(event) {
  if (!event || event.altKey || event.metaKey || event.ctrlKey) return 0;
  if (event.key === '+' || event.key === '=' || event.code === 'NumpadAdd') return 1;
  if (event.key === '-' || event.key === '−' || event.code === 'NumpadSubtract') return -1;
  return 0;
}
