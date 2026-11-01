const clamp = (value, minimum, maximum, fallback = minimum) => {
  const number = Number(value);
  return Number.isFinite(number)
    ? Math.min(maximum, Math.max(minimum, number))
    : fallback;
};

export function scrollProgress(scrollTop, scrollHeight, clientHeight) {
  const maximum = Math.max(0, Number(scrollHeight) - Number(clientHeight));
  if (!Number.isFinite(maximum) || maximum <= 0) return 0;
  return clamp(Number(scrollTop) / maximum, 0, 1, 0);
}

export function scrollTopFromProgress(progress, scrollHeight, clientHeight) {
  const maximum = Math.max(0, Number(scrollHeight) - Number(clientHeight));
  if (!Number.isFinite(maximum) || maximum <= 0) return 0;
  return clamp(progress, 0, 1, 0) * maximum;
}

export function itemOffsetRatio(anchorY, itemTop, itemHeight) {
  const height = Number(itemHeight);
  if (!Number.isFinite(height) || height <= 0) return 0;
  return clamp((Number(anchorY) - Number(itemTop)) / height, 0, 1, 0);
}

export function anchoredScrollTop({
  currentScrollTop,
  viewportTop,
  viewportHeight,
  itemTop,
  itemHeight,
  itemOffset = 0,
  maximumScroll,
  anchor = 0.3,
}) {
  const desired = Number(currentScrollTop)
    + Number(itemTop) - Number(viewportTop)
    + clamp(itemOffset, 0, 1, 0) * Number(itemHeight)
    - clamp(anchor, 0, 1, 0.3) * Number(viewportHeight);
  return clamp(desired, 0, Math.max(0, Number(maximumScroll)), 0);
}

export function normalizeReadingPosition(value) {
  if (!value || typeof value !== 'object') return null;
  const position = {
    type: value.type === 'pdf' ? 'pdf' : 'text',
    progress: clamp(value.progress, 0, 1, 0),
    zoom: clamp(value.zoom, 60, 200, 100),
  };
  if (Number.isInteger(value.page) && value.page > 0 && value.page <= 1000) {
    position.page = value.page;
    position.pageOffset = clamp(value.pageOffset, 0, 1, 0);
  }
  if (Number.isInteger(value.block) && value.block >= 0 && value.block <= 100000) {
    position.block = value.block;
    position.blockOffset = clamp(value.blockOffset, 0, 1, 0);
  }
  return position;
}
