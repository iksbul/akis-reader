import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, FolderOpen, Settings2, X, Play, Pause, ChevronLeft, ChevronRight, Minus, Plus, Check, Share2 } from 'lucide-react';
import { openPdf } from '../lib/pdf.js';
import { closePdf } from '../lib/pdf-lifecycle.mjs';
import {
  buildBlocks,
  pdfPageStarts,
  clampFontSize,
  clampMobileSpeed,
  speedStep,
  pageCountFromMeasures,
  countWords,
  wordsInRange,
  pageTurnDelayMs,
  clampOffset,
  progressFromOffset,
  offsetFromProgress,
  findBlockAtOffset,
  scrollProgress,
  clampScrollTop,
  autoScrollPxPerSecond,
  autoScrollDelta,
  pdfPageFromOffset,
} from './mobile-reader.mjs';
import {
  loadStoredDocument,
  saveStoredDocument,
  loadStoredPosition,
  saveStoredPosition,
} from './mobile-persistence.mjs';

const FONTS = [
  { id: 'lora', name: 'Kitap', stack: "Lora, Georgia, serif" },
  { id: 'inter', name: 'Sade', stack: "Inter, -apple-system, sans-serif" },
  { id: 'atkinson', name: 'Berrak', stack: "'Atkinson Hyperlegible', Inter, sans-serif" },
];
const THEMES = [
  { id: 'light', name: 'Aydınlık' },
  { id: 'sepia', name: 'Kağıt' },
  { id: 'dark', name: 'Gece' },
];

const SETTINGS_KEY = 'akis.mobile.settings.v1';
const DEFAULT_SETTINGS = { theme: 'light', font: 'lora', fontSize: 20, speed: 180, mode: 'scroll' };

function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    return {
      theme: THEMES.some((t) => t.id === parsed.theme) ? parsed.theme : DEFAULT_SETTINGS.theme,
      font: FONTS.some((f) => f.id === parsed.font) ? parsed.font : DEFAULT_SETTINGS.font,
      fontSize: clampFontSize(parsed.fontSize, 16, 34, DEFAULT_SETTINGS.fontSize),
      speed: clampMobileSpeed(parsed.speed, 60, 450, DEFAULT_SETTINGS.speed),
      // Scroll is the default; page-by-page is opt-in and older settings fall
      // back to scrolling because they have no mode field.
      mode: parsed.mode === 'pages' ? 'pages' : 'scroll',
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(settings) {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* ignore */ }
}

function decodeText(bytes) {
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error('Bu metin UTF-8 biçiminde değil. Dosyayı UTF-8 olarak kaydedip tekrar aç.');
  }
  return text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

function fileNameBase(name) {
  return String(name || 'Belge').replace(/\.[^.]+$/, '') || 'Belge';
}

function isMarkdownName(name) {
  return /\.(md|markdown)$/i.test(String(name || ''));
}
function offsetFromRect(pagesEl, pageWindowRect, paddingX, sampleY) {
  const x = pageWindowRect.left + paddingX + 4;
  const y = sampleY;
  const doc = pagesEl.ownerDocument;
  let range = null;
  if (doc.caretRangeFromPoint) range = doc.caretRangeFromPoint(x, y);
  else if (doc.caretPositionFromPoint) {
    const pos = doc.caretPositionFromPoint(x, y);
    if (pos) { range = doc.createRange(); range.setStart(pos.offsetNode, pos.offset); range.collapse(true); }
  }
  if (!range) return null;
  // Chromium's caret hit-testing can return a stale first-column fragment at
  // its original layout position when a multi-column page window is translated
  // far to the right. Reject only carets farther than one whole window away.
  const caretRect = range.getBoundingClientRect();
  if (caretRect && caretRect.left < pageWindowRect.left - (pageWindowRect.width || 1)) return null;
  let node = range.startContainer;
  const el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
  const blockEl = el?.closest?.('[data-block-index]');
  if (!blockEl || !pagesEl.contains(blockEl)) return null;
  let offsetInNode = range.startOffset;
  let targetNode = node;
  if (targetNode.nodeType === Node.ELEMENT_NODE) {
    const walker = doc.createTreeWalker(blockEl, NodeFilter.SHOW_TEXT);
    let t = walker.nextNode();
    let last = null;
    let rem = offsetInNode;
    while (t) { const len = t.textContent.length; if (rem <= len) { targetNode = t; offsetInNode = rem; break; } rem -= len; last = t; t = walker.nextNode(); }
    if (targetNode.nodeType !== Node.TEXT_NODE && last) { targetNode = last; offsetInNode = last.textContent.length; }
  }
  if (targetNode.nodeType !== Node.TEXT_NODE) return Number(blockEl.dataset.start || 0);
  let local = 0;
  const walker = doc.createTreeWalker(blockEl, NodeFilter.SHOW_TEXT);
  let cur = walker.nextNode();
  while (cur && cur !== targetNode) { local += cur.textContent.length; cur = walker.nextNode(); }
  if (cur === targetNode) local += offsetInNode;
  const start = Number(blockEl.dataset.start || 0);
  const end = Number(blockEl.dataset.end || start);
  return clampOffset(start + local, end);
}

// Glyph rect for the character at a text offset inside a block. The expanded
// character range is used first: a collapsed range at the start of a wrapped
// line reports the end of the previous line instead of the new line.
function rangeRectAt(blockEl, localOffset) {
  const doc = blockEl.ownerDocument;
  const walker = doc.createTreeWalker(blockEl, NodeFilter.SHOW_TEXT);
  let remaining = Math.max(0, Number(localOffset) || 0);
  let node = walker.nextNode();
  let last = null;
  while (node) {
    const length = node.textContent.length;
    if (remaining < length) {
      const range = doc.createRange();
      range.setStart(node, remaining);
      range.setEnd(node, Math.min(length, remaining + 1));
      const rect = range.getBoundingClientRect();
      if (rect && (rect.height > 0 || rect.width > 0)) return rect;
      const collapsed = doc.createRange();
      collapsed.setStart(node, remaining);
      collapsed.collapse(true);
      const collapsedRect = collapsed.getBoundingClientRect();
      if (collapsedRect && (collapsedRect.height > 0 || collapsedRect.width > 0)) return collapsedRect;
      return null;
    }
    remaining -= length;
    last = node;
    node = walker.nextNode();
  }
  if (last) {
    const end = last.textContent.length;
    const range = doc.createRange();
    range.setStart(last, Math.max(0, end - 1));
    range.setEnd(last, end);
    const rect = range.getBoundingClientRect();
    if (rect && (rect.height > 0 || rect.width > 0)) return rect;
  }
  return null;
}

export function MobileApp() {
  const [settings] = useState(loadSettings);
  const [doc, setDoc] = useState({ name: '', type: 'empty', text: '', bytes: null, pdf: null, markdown: false });
  const [blocks, setBlocks] = useState([]);
  const [pageIndex, setPageIndex] = useState(0);
  const [pageCount, setPageCount] = useState(1);
  const [scrollRatio, setScrollRatio] = useState(0);
  const [running, setRunning] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [restoreTick, setRestoreTick] = useState(0);
  const [pdfPage, setPdfPage] = useState(null);
  const [fontSize, setFontSize] = useState(settings.fontSize);
  const [speed, setSpeed] = useState(settings.speed);
  const [theme, setTheme] = useState(settings.theme);
  const [font, setFont] = useState(settings.font);
  const [mode, setMode] = useState(settings.mode);

  const windowRef = useRef(null);
  const pagesRef = useRef(null);
  const scrollRef = useRef(null);
  const contentRef = useRef(null);
  const inputRef = useRef(null);
  const docRef = useRef(doc);
  const blocksRef = useRef([]);
  const pageIndexRef = useRef(0);
  const pageCountRef = useRef(1);
  const modeRef = useRef(mode);
  const runningRef = useRef(false);
  const scrollRatioRef = useRef(0);
  const scrollRafRef = useRef(0);
  const tokenRef = useRef(null);
  const restoreOffsetRef = useRef(null);
  const restoreAppliedRef = useRef(false);
  const pendingAnchorRef = useRef(null);
  const saveTimerRef = useRef(null);
  const toastTimerRef = useRef(null);
  const turnTimerRef = useRef(null);
  const pinchRef = useRef(null);
  const pinchAnchorRef = useRef(null);
  const swipeRef = useRef(null);
  const busyRef = useRef(false);
  const totalLengthRef = useRef(0);
  const fontsBusyRef = useRef(false);

  docRef.current = doc;
  blocksRef.current = blocks;
  pageIndexRef.current = pageIndex;
  pageCountRef.current = pageCount;
  modeRef.current = mode;
  runningRef.current = running;
  totalLengthRef.current = doc.text.length;

  const notify = useCallback((message) => {
    setToast(message);
    clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(''), 3200);
  }, []);

  useEffect(() => { saveSettings({ theme, font, fontSize, speed, mode }); }, [theme, font, fontSize, speed, mode]);
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => () => { clearTimeout(saveTimerRef.current); clearTimeout(toastTimerRef.current); clearTimeout(turnTimerRef.current); }, []);

  const totalWords = useMemo(() => countWords(doc.text), [doc.text]);
  const pdfStarts = useMemo(() => (doc.type === 'pdf' ? pdfPageStarts(doc.pdf?.pageTexts) : null), [doc.type, doc.pdf]);
  const pdfTotalPages = doc.type === 'pdf' ? (doc.pdf?.pageTexts?.length || null) : null;
  const pageProgress = pageCount > 1 ? pageIndex / (pageCount - 1) : (doc.type === 'empty' ? 0 : 1);
  const progress = doc.type === 'empty' ? 0 : (mode === 'scroll' ? scrollRatio : pageProgress);
  const fontStack = (FONTS.find((f) => f.id === font) || FONTS[0]).stack;

  // While a web font is still loading, pagination uses fallback metrics. Keep
  // the restore/pending anchor authoritative until the font settles so a late
  // font swap cannot pull the reader back to the previous page.
  useLayoutEffect(() => {
    if (doc.type === 'empty' || !document.fonts) {
      fontsBusyRef.current = false;
      return;
    }
    try {
      fontsBusyRef.current = !document.fonts.check(fontSize + 'px ' + fontStack, 'AaĞğİıÖöŞşÇç');
    } catch {
      fontsBusyRef.current = false;
    }
  }, [doc.type, doc.name, font, fontSize, fontStack]);

  const getLayoutMetrics = useCallback(() => {
    const windowEl = windowRef.current;
    const pagesEl = pagesRef.current;
    if (!windowEl || !pagesEl) return null;
    const pageWidth = windowEl.clientWidth || 1;
    const styles = windowEl.ownerDocument.defaultView?.getComputedStyle(pagesEl);
    const pad = parseFloat(styles?.marginLeft || '20') || 20;
    const gap = parseFloat(styles?.columnGap || '') || ((pad * 2) + 64);
    const colWidth = parseFloat(styles?.columnWidth || '') || Math.max(1, pageWidth - (pad * 2) - 64);
    return { windowEl, pagesEl, pageWidth, pad, gap, colWidth };
  }, []);

  const measurePageCount = useCallback(() => {
    const m = getLayoutMetrics();
    if (!m) return 1;
    return pageCountFromMeasures(m.pagesEl.scrollWidth, m.colWidth, m.gap);
  }, [getLayoutMetrics]);

  const sampleOffsetAtPage = useCallback((pageIdx) => {
    const m = getLayoutMetrics();
    if (!m) return null;
    const { windowEl, pagesEl, pageWidth, pad } = m;
    const windowRect = windowEl.getBoundingClientRect();
    const pagesRect = pagesEl.getBoundingClientRect();
    const styles = windowEl.ownerDocument.defaultView?.getComputedStyle(pagesEl);
    const lineHeight = parseFloat(styles?.lineHeight || '') || ((parseFloat(styles?.fontSize || '20') * 1.75) || 28);
    // Hit-test the top of the requested page. A collapsed Range inside CSS
    // columns reports an unreliable client rect, so the page must actually be
    // shown before asking the browser what text is at its top-left corner.
    // Overlays (settings sheet, busy curtain) also block hit-testing, so hide
    // them for the duration of this synchronous measurement.
    const doc = pagesEl.ownerDocument;
    const overlays = Array.from(doc.querySelectorAll('.m-sheet-backdrop, .m-busy'));
    const hidden = overlays.map((el) => el.style.visibility);
    overlays.forEach((el) => { el.style.visibility = 'hidden'; });
    const sampleTop = pagesRect.top + 2;
    const sampleLimit = Math.min(pagesRect.height - 2, lineHeight * 3);
    const previous = pagesEl.style.transform;
    let off = null;
    try {
      pagesEl.style.transform = `translateX(${-pageIdx * pageWidth}px)`;
      pagesEl.getBoundingClientRect();
      for (let step = 0; step <= 8 && off == null; step += 1) {
        const y = sampleTop + Math.min(sampleLimit - 2, step * (lineHeight * 0.5));
        if (y >= pagesRect.top + pagesRect.height) break;
        off = offsetFromRect(pagesEl, windowRect, pad, y);
      }
    } finally {
      pagesEl.style.transform = previous;
      overlays.forEach((el, index) => { el.style.visibility = hidden[index]; });
    }
    return off;
  }, [getLayoutMetrics]);

  const sampleOffsetAtScroll = useCallback(() => {
    const scrollEl = scrollRef.current;
    const contentEl = contentRef.current;
    if (!scrollEl || !contentEl) return null;
    const doc = scrollEl.ownerDocument;
    // Overlays (settings sheet, busy curtain) block hit-testing, so hide them
    // for the duration of this synchronous measurement.
    const overlays = Array.from(doc.querySelectorAll('.m-sheet-backdrop, .m-busy'));
    const hidden = overlays.map((el) => el.style.visibility);
    overlays.forEach((el) => { el.style.visibility = 'hidden'; });
    const scrollRect = scrollEl.getBoundingClientRect();
    const contentRect = contentEl.getBoundingClientRect();
    const styles = doc.defaultView?.getComputedStyle(contentEl);
    const lineHeight = parseFloat(styles?.lineHeight || '') || ((parseFloat(styles?.fontSize || '20') * 1.75) || 28);
    const padX = contentRect.left - scrollRect.left;
    let off = null;
    try {
      const anchorY = scrollRect.top + lineHeight * 0.6;
      const offsets = [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2];
      for (let step = 0; step < offsets.length && off == null; step += 1) {
        const y = anchorY + offsets[step] * lineHeight;
        if (y <= scrollRect.top + 1 || y >= scrollRect.bottom - 1) continue;
        off = offsetFromRect(contentEl, scrollRect, padX, y);
      }
    } finally {
      overlays.forEach((el, index) => { el.style.visibility = hidden[index]; });
    }
    return off;
  }, []);

  const syncScrollRatio = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setScrollRatio(scrollProgress(el.scrollTop, el.scrollHeight, el.clientHeight));
  }, []);

  // Scroll the continuous reader so the text offset sits just below the top
  // edge (the same place sampling reads it back from).
  const scrollToOffset = useCallback((offset) => {
    const el = scrollRef.current;
    const content = contentRef.current;
    if (!el || !content) return;
    const total = totalLengthRef.current;
    const target = clampOffset(offset, total);
    if (target <= 0) {
      el.scrollTop = 0;
      return;
    }
    const idx = findBlockAtOffset(blocksRef.current, target);
    const blockEl = content.querySelector(`[data-block-index="${idx}"]`);
    const styles = el.ownerDocument.defaultView?.getComputedStyle(content);
    const lineHeight = parseFloat(styles?.lineHeight || '') || 28;
    let topInContent;
    let rectHeight = lineHeight;
    if (blockEl) {
      const rect = rangeRectAt(blockEl, target - Number(blockEl.dataset.start || 0));
      if (rect) {
        topInContent = rect.top - content.getBoundingClientRect().top;
        rectHeight = rect.height || lineHeight;
      } else {
        topInContent = blockEl.offsetTop;
      }
    } else {
      const ratio = total > 0 ? target / total : 0;
      topInContent = ratio * (el.scrollHeight - el.clientHeight);
    }
    // Center the target character on the sampling line (0.6 line-height below
    // the top edge) so reading the offset back yields the same character.
    const wanted = topInContent - Math.max(0, lineHeight * 0.6 - rectHeight / 2);
    el.scrollTop = clampScrollTop(wanted, el.scrollHeight, el.clientHeight);
  }, []);

  const currentOffset = useCallback(() => {
    if (pinchAnchorRef.current != null) return pinchAnchorRef.current;
    if (restoreOffsetRef.current != null) return restoreOffsetRef.current;
    if (modeRef.current === 'scroll') {
      const sampled = sampleOffsetAtScroll();
      if (sampled != null) return sampled;
      const el = scrollRef.current;
      if (!el) return 0;
      return offsetFromProgress(scrollProgress(el.scrollTop, el.scrollHeight, el.clientHeight), totalLengthRef.current);
    }
    const m = getLayoutMetrics();
    if (!m) return 0;
    const count = pageCountRef.current;
    const idx = pageIndexRef.current;
    const off = sampleOffsetAtPage(idx);
    if (off != null && off > 0) return off;
    if (off === 0 && idx === 0) return 0;
    const ratio = count > 1 ? idx / (count - 1) : 0;
    return offsetFromProgress(ratio, totalLengthRef.current);
  }, [getLayoutMetrics, sampleOffsetAtPage, sampleOffsetAtScroll]);

  const updatePdfPage = useCallback((offset) => {
    if (!pdfStarts) { setPdfPage((prev) => (prev === null ? prev : null)); return; }
    const value = pdfPageFromOffset(pdfStarts, offset != null ? offset : currentOffset());
    setPdfPage((prev) => (prev === value ? prev : value));
  }, [currentOffset, pdfStarts]);

  const applyLayout = useCallback((options = {}) => {
    const anchor = options.anchorOffset != null
      ? options.anchorOffset
      : (pinchAnchorRef.current != null
        ? pinchAnchorRef.current
        : (pendingAnchorRef.current != null ? pendingAnchorRef.current : currentOffset()));
    pendingAnchorRef.current = anchor;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (modeRef.current === 'scroll') {
          const scrollEl = scrollRef.current;
          if (!scrollEl) return;
          const fontsBusy = fontsBusyRef.current;
          const restoring = restoreOffsetRef.current != null;
          const target = pendingAnchorRef.current;
          if (!fontsBusy) pendingAnchorRef.current = null;
          const total = totalLengthRef.current;
          if (target != null && total > 0) scrollToOffset(target);
          else if (target === 0) scrollToOffset(0);
          syncScrollRatio();
          if (restoring && !fontsBusy && restoreOffsetRef.current != null) {
            restoreAppliedRef.current = true;
            setRestoreTick((tick) => tick + 1);
          }
          return;
        }
        const m = getLayoutMetrics();
        if (!m) return;
        const count = pageCountFromMeasures(m.pagesEl.scrollWidth, m.colWidth, m.gap);
        pageCountRef.current = count;
        setPageCount(count);
        const fontsBusy = fontsBusyRef.current;
        const restoring = restoreOffsetRef.current != null;
        const doneRestoring = () => {
          if (!restoring || fontsBusyRef.current || restoreOffsetRef.current == null) return;
          restoreAppliedRef.current = true;
          setRestoreTick((tick) => tick + 1);
        };
        const target = pendingAnchorRef.current;
        if (!fontsBusy) pendingAnchorRef.current = null;
        if (target == null) {
          doneRestoring();
          setPageIndex((idx) => Math.max(0, Math.min(count - 1, idx)));
          return;
        }
        const total = totalLengthRef.current;
        if (total <= 0) { doneRestoring(); setPageIndex(0); return; }
        // Find the page whose top-of-page text offset is the last one <= the
        // anchor. Sampling the page top is exact even with CSS columns, unlike
        // mapping a Range rect across columns.
        const targetOffset = Math.max(0, Math.min(total, target));
        if (targetOffset <= 0) { doneRestoring(); setPageIndex(0); return; }
        let lo = 0;
        let hi = count - 1;
        let newPage = 0;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          const top = sampleOffsetAtPage(mid);
          const value = top == null ? Number.POSITIVE_INFINITY : top;
          if (value <= targetOffset) { newPage = mid; lo = mid + 1; }
          else { hi = mid - 1; }
        }
        newPage = Math.max(0, Math.min(count - 1, newPage));
        setPageIndex(newPage);
        doneRestoring();
      });
    });
  }, [currentOffset, getLayoutMetrics, sampleOffsetAtPage, scrollToOffset, syncScrollRatio]);

  useLayoutEffect(() => {
    if (doc.type === 'empty') return;
    applyLayout({ anchorOffset: restoreOffsetRef.current != null ? restoreOffsetRef.current : pendingAnchorRef.current });
  }, [blocks, fontSize, font, doc.name, doc.type, mode, applyLayout]);

  useEffect(() => {
    if (doc.type === 'empty') return;
    let cancelled = false;
    const remeasure = () => {
      if (cancelled) return;
      applyLayout({ anchorOffset: pendingAnchorRef.current ?? currentOffset() });
    };
    const settle = () => {
      if (cancelled) return;
      fontsBusyRef.current = false;
      remeasure();
      requestAnimationFrame(() => {
        if (cancelled) return;
        fontsBusyRef.current = false;
        remeasure();
      });
    };
    const fontSpec = fontSize + 'px ' + fontStack;
    let loaded = null;
    try { loaded = document.fonts?.load?.(fontSpec, 'AaĞğİıÖöŞşÇç') ?? null; } catch { /* ignore */ }
    document.fonts?.addEventListener?.('loadingdone', settle);
    Promise.resolve(loaded)
      .then(() => document.fonts?.ready)
      .then(settle)
      .catch(settle);
    return () => { cancelled = true; document.fonts?.removeEventListener?.('loadingdone', settle); };
  }, [doc.name, doc.type, font, fontSize, fontStack, applyLayout, currentOffset]);

  useEffect(() => {
    const targets = [windowRef.current, scrollRef.current, contentRef.current].filter(Boolean);
    if (!targets.length) return;
    let raf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      // While a restore or zoom anchor is still pending, the freshly rendered
      // DOM has not settled on it yet, so prefer that anchor over sampling.
      const anchor = pendingAnchorRef.current ?? currentOffset();
      raf = requestAnimationFrame(() => applyLayout({ anchorOffset: anchor }));
    });
    targets.forEach((el) => ro.observe(el));
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, [applyLayout, currentOffset, doc.type, mode]);

  useEffect(() => {
    if (restoreOffsetRef.current == null || doc.type === 'empty' || !blocks.length) return;
    const offset = restoreOffsetRef.current;
    let f1 = 0, f2 = 0;
    f1 = requestAnimationFrame(() => {
      f2 = requestAnimationFrame(() => {
        applyLayout({ anchorOffset: offset });
      });
    });
    return () => { cancelAnimationFrame(f1); cancelAnimationFrame(f2); };
  }, [blocks, doc.type, applyLayout]);

  useLayoutEffect(() => {
    if (restoreAppliedRef.current) {
      restoreAppliedRef.current = false;
      restoreOffsetRef.current = null;
    }
  }, [pageIndex, pageCount, restoreTick]);

  const persistPosition = useCallback((reason) => {
    const current = docRef.current;
    if (current.type === 'empty') return;
    let offset = currentOffset();
    const count = pageCountRef.current;
    const idx = pageIndexRef.current;
    let progress;
    if (modeRef.current === 'scroll') {
      const el = scrollRef.current;
      const ratio = el ? scrollProgress(el.scrollTop, el.scrollHeight, el.clientHeight) : 0;
      progress = ratio;
      if (offset === 0 && ratio > 0) offset = offsetFromProgress(ratio, current.text.length);
    } else {
      progress = count > 1 ? idx / (count - 1) : progressFromOffset(offset, current.text.length);
      if (offset === 0 && idx > 0) {
        offset = offsetFromProgress(progress, current.text.length);
      }
    }
    const position = {
      offset,
      pageIndex: modeRef.current === 'scroll' ? 0 : idx,
      pageCount: modeRef.current === 'scroll' ? 1 : count,
      progress,
      mode: modeRef.current,
      fontSize,
      speed,
      totalLength: current.text.length,
      savedAt: Date.now(),
    };
    if (tokenRef.current && window.desktop?.updateDocumentPosition) {
      const fn = reason === 'flush' && window.desktop.flushDocumentPosition
        ? window.desktop.flushDocumentPosition
        : window.desktop.updateDocumentPosition;
      try { fn(tokenRef.current, position); } catch { /* ignore */ }
    } else {
      saveStoredPosition(position);
    }
  }, [currentOffset, fontSize, speed]);

  // Throttle instead of debounce: continuous scrolling must still persist
  // periodically instead of resetting the timer on every scroll event.
  const schedulePersist = useCallback((delay = 400) => {
    if (saveTimerRef.current) return;
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      persistPosition('debounce');
    }, delay);
  }, [persistPosition]);

  const onScroll = useCallback(() => {
    if (scrollRafRef.current) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = 0;
      const el = scrollRef.current;
      if (!el) return;
      const next = scrollProgress(el.scrollTop, el.scrollHeight, el.clientHeight);
      const previous = scrollRatioRef.current;
      if (next === 0 || next === 1 || Math.abs(next - previous) >= 0.002) {
        scrollRatioRef.current = next;
        setScrollRatio(next);
      }
      if (next >= 1) setRunning(false);
      updatePdfPage();
      schedulePersist(1500);
    });
  }, [schedulePersist, updatePdfPage]);

  useEffect(() => {
    if (!pdfStarts || doc.type === 'empty') return;
    let f1 = 0;
    let f2 = 0;
    f1 = requestAnimationFrame(() => {
      f2 = requestAnimationFrame(() => updatePdfPage());
    });
    return () => { cancelAnimationFrame(f1); cancelAnimationFrame(f2); };
  }, [pdfStarts, doc.type, doc.name, mode, pageIndex, pageCount, fontSize, font, updatePdfPage]);

  useEffect(() => {
    if (doc.type !== 'empty') schedulePersist();
  }, [pageIndex, pageCount, doc.type, schedulePersist]);

  useEffect(() => {
    const onVisibility = () => { if (document.hidden) persistPosition('flush'); };
    const onPageHide = () => persistPosition('flush');
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [persistPosition]);

  useEffect(() => {
    clearTimeout(turnTimerRef.current);
    if (mode !== 'pages' || !running || doc.type === 'empty') return;
    const pagesEl = pagesRef.current;
    const windowEl = windowRef.current;
    if (!pagesEl || !windowEl) return;
    const count = pageCountRef.current;
    const idx = pageIndexRef.current;
    if (idx >= count - 1) { setRunning(false); return; }
    const total = doc.text.length;
    const startOffset = currentOffset();
    const approxWords = Math.max(1, Math.round(totalWords / Math.max(1, count)));
    const approxChars = Math.max(1, Math.round(total / Math.max(1, count)));
    const endOffset = Math.min(total, startOffset + approxChars);
    const w = Math.max(1, wordsInRange(doc.text, startOffset, endOffset) || approxWords);
    const delay = pageTurnDelayMs(w, speed);
    turnTimerRef.current = setTimeout(() => {
      setPageIndex((i) => {
        const max = pageCountRef.current - 1;
        if (i >= max) { setRunning(false); return i; }
        return i + 1;
      });
    }, delay);
    return () => clearTimeout(turnTimerRef.current);
  }, [mode, running, pageIndex, pageCount, speed, doc.type, doc.text, totalWords, currentOffset]);

  // Continuous mode: move the content down at the selected words per minute.
  // Pixel speed is derived from the rendered height and the word count so it
  // stays correct across font sizes and screen widths.
  useEffect(() => {
    if (mode !== 'scroll' || !running || doc.type === 'empty') return;
    const el = scrollRef.current;
    const content = contentRef.current;
    if (!el) return;
    const limit = el.scrollHeight - el.clientHeight;
    if (limit <= 1) { setRunning(false); return; }
    let raf = 0;
    let last = 0;
    let carry = 0;
    const pxPerSecond = autoScrollPxPerSecond(el.scrollHeight, totalWords, speed);
    const step = (now) => {
      if (!last) last = now;
      const dt = Math.min(120, now - last);
      last = now;
      const max = el.scrollHeight - el.clientHeight;
      if (el.scrollTop + carry >= max - 0.5) {
        el.scrollTop = max;
        if (content) content.style.transform = '';
        setRunning(false);
        return;
      }
      const next = autoScrollDelta(carry, pxPerSecond, dt);
      carry = next.carry;
      const whole = Math.min(max, el.scrollTop + next.whole);
      if (whole !== el.scrollTop) el.scrollTop = whole;
      // WebViews round scrollTop to whole pixels; a sub-pixel GPU transform
      // carries the remainder so text glides instead of stepping 1px at a time.
      if (content) content.style.transform = carry > 0.05 ? `translate3d(0, ${-carry.toFixed(2)}px, 0)` : '';
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      if (content) content.style.transform = '';
    };
  }, [mode, running, speed, doc.type, doc.text, totalWords]);

  useEffect(() => {
    if (mode === 'pages' && running && pageIndex >= pageCount - 1 && pageCount > 0) setRunning(false);
  }, [mode, running, pageIndex, pageCount]);
  const cancelPendingRestore = useCallback(() => {
    if (restoreOffsetRef.current == null) return;
    restoreOffsetRef.current = null;
    restoreAppliedRef.current = false;
    pendingAnchorRef.current = null;
  }, []);
  const goToPage = useCallback((next) => {
    cancelPendingRestore();
    setPageIndex(() => {
      const max = pageCountRef.current - 1;
      return Math.max(0, Math.min(max, next));
    });
  }, [cancelPendingRestore]);
  const scrollByScreen = useCallback((direction) => {
    const el = scrollRef.current;
    if (!el) return;
    cancelPendingRestore();
    const amount = Math.max(120, el.clientHeight * 0.85);
    el.scrollTop = clampScrollTop(el.scrollTop + direction * amount, el.scrollHeight, el.clientHeight);
  }, [cancelPendingRestore]);
  const switchMode = useCallback((next) => {
    if (next === modeRef.current) return;
    const anchor = currentOffset();
    setRunning(false);
    pinchAnchorRef.current = null;
    pendingAnchorRef.current = anchor;
    // Flip the ref immediately so layout work queued from this click already
    // restores the reading position in the new mode.
    modeRef.current = next;
    setMode(next);
  }, [currentOffset]);

  const openFromBytes = useCallback(async (name, bytes, sourceToken, restoredPosition) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setRunning(false);
    let nextPdf = null;
    try {
      const ext = String(name || '').split('.').pop().toLowerCase();
      if (!['pdf', 'txt', 'md', 'text', 'markdown'].includes(ext)) throw new Error('PDF, TXT veya Markdown dosyası seç.');
      if (bytes.length > 100 * 1024 * 1024) throw new Error('En fazla 100 MB büyüklüğünde belge açabilirsin.');

      let text = '';
      let pdf = null;
      let type = 'text';
      if (ext === 'pdf') {
        const opened = await openPdf(bytes);
        nextPdf = opened.pdf;
        pdf = opened;
        text = String(opened.text || '');
        type = 'pdf';
        if (!text.trim()) {
          text = 'Bu PDF’den metin çıkarılamadı. Görsel/tabanlı PDF’ler için metin katmanı gerekebilir.';
          notify('Bu PDF taranmış olabilir. Metin çıkarma sınırlı.');
        }
      } else {
        text = decodeText(bytes);
        type = 'text';
      }

      const markdown = ext === 'md' || ext === 'markdown';
      const nextBlocks = buildBlocks(text, {
        markdown,
        pageStarts: type === 'pdf' ? pdfPageStarts(pdf?.pageTexts) : null,
      });
      let activeToken = sourceToken || null;
      if (window.desktop?.confirmDocument && sourceToken) {
        await window.desktop.confirmDocument(sourceToken);
      } else if (!window.desktop) {
        try { await saveStoredDocument({ name, bytes }); } catch { /* ignore */ }
      }

      const old = docRef.current;
      if (old?.pdf?.pdf) { try { await closePdf(old.pdf.pdf); } catch { /* ignore */ } }

      tokenRef.current = activeToken;
      totalLengthRef.current = text.length;
      const storedTotal = Number(restoredPosition?.totalLength) || 0;
      const totalChanged = storedTotal > 0 && Math.abs(storedTotal - text.length) > Math.max(200, storedTotal * 0.05);
      const storedOffset = restoredPosition?.offset != null ? clampOffset(restoredPosition.offset, text.length) : null;
      const storedProgress = typeof restoredPosition?.progress === 'number'
        ? restoredPosition.progress
        : (restoredPosition?.pageIndex != null && restoredPosition?.pageCount > 1 ? restoredPosition.pageIndex / (restoredPosition.pageCount - 1) : null);
      if (!totalChanged && storedOffset != null && storedOffset > 0) {
        restoreOffsetRef.current = storedOffset;
      } else if (storedProgress != null) {
        restoreOffsetRef.current = offsetFromProgress(storedProgress, text.length);
      } else if (storedOffset != null) {
        restoreOffsetRef.current = storedOffset;
      } else {
        restoreOffsetRef.current = null;
      }
      pendingAnchorRef.current = restoreOffsetRef.current ?? 0;
      pinchAnchorRef.current = null;
      setPageIndex(0);
      setPageCount(1);
      setDoc({ name, type, text, bytes, pdf, markdown });
      setBlocks(nextBlocks);
      setSheetOpen(false);
    } catch (error) {
      if (nextPdf) { try { await closePdf(nextPdf); } catch { /* ignore */ } }
      console.error(error);
      notify(error.message || 'Dosya açılamadı.');
      if (sourceToken && window.desktop?.discardDocument) {
        try { await window.desktop.discardDocument(sourceToken, { forget: false }); } catch { /* ignore */ }
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [notify]);
  const handleOpen = useCallback(async () => {
    if (busyRef.current) return;
    if (window.desktop?.openDocument) {
      try {
        const picked = await window.desktop.openDocument();
        if (!picked) return;
        const bytes = picked.bytes instanceof Uint8Array ? picked.bytes : new Uint8Array(picked.bytes);
        await openFromBytes(picked.name, bytes, picked.token, null);
      } catch (error) {
        console.error(error);
        notify(error.message || 'Dosya açılamadı.');
      }
      return;
    }
    inputRef.current?.click();
  }, [openFromBytes, notify]);

  const onFileInput = useCallback(async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      await openFromBytes(file.name, bytes, null, null);
    } catch (error) {
      console.error(error);
      notify(error.message || 'Dosya açılamadı.');
    }
  }, [openFromBytes, notify]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (window.desktop?.restoreDocument) {
          const restored = await window.desktop.restoreDocument();
          if (cancelled || !restored) return;
          const bytes = restored.bytes instanceof Uint8Array ? restored.bytes : new Uint8Array(restored.bytes);
          await openFromBytes(restored.name, bytes, restored.token, restored.position || null);
          if (!cancelled) notify('Kaldığın yerden devam ediyorsun.');
          return;
        }
        const record = await loadStoredDocument();
        if (cancelled || !record?.bytes?.length) return;
        const pos = await loadStoredPosition();
        const bytes = record.bytes instanceof Uint8Array ? record.bytes : new Uint8Array(record.bytes);
        await openFromBytes(record.name, bytes, null, pos);
        if (!cancelled) notify('Kaldığın yerden devam ediyorsun.');
      } catch (error) {
        console.warn('Restore failed', error);
      }
    })();
    return () => { cancelled = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSave = useCallback(async () => {
    const current = docRef.current;
    if (current.type === 'empty') return;
    try {
      const base = fileNameBase(current.name);
      const isPdf = /\.pdf$/i.test(current.name);
      const bytes = isPdf && current.bytes ? (current.bytes instanceof Uint8Array ? current.bytes : new Uint8Array(current.bytes)) : new TextEncoder().encode(current.text || '');
      const extension = isPdf ? 'pdf' : (isMarkdownName(current.name) ? 'md' : 'txt');
      const name = isPdf ? current.name : `${base}.${extension}`;
      if (window.desktop?.saveDocument) {
        const result = await window.desktop.saveDocument({ bytes, name, extension });
        if (result) notify('Belge kaydedildi.');
      } else {
        const blob = new Blob([bytes], { type: isPdf ? 'application/pdf' : 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        notify('Belge indirildi.');
      }
    } catch (error) {
      console.error(error);
      notify(error.message || 'Belge kaydedilemedi.');
    }
  }, [notify]);

  useEffect(() => {
    const onBack = () => {
      if (sheetOpen) { setSheetOpen(false); return; }
      if (running) { setRunning(false); return; }
      persistPosition('flush');
      if (window.desktop?.exitApp) window.desktop.exitApp();
    };
    window.addEventListener('akis:back', onBack);
    return () => window.removeEventListener('akis:back', onBack);
  }, [sheetOpen, running, persistPosition]);
  const onPointerDown = useCallback((event) => {
    if (modeRef.current === 'scroll') return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (event.target.closest('button, input, select, a, .m-sheet, .m-speed-rail')) return;
    swipeRef.current = { x: event.clientX, y: event.clientY, t: Date.now(), id: event.pointerId };
  }, []);
  const onPointerCancel = useCallback((event) => {
    if (swipeRef.current && swipeRef.current.id === event.pointerId) swipeRef.current = null;
  }, []);
  const onPointerUp = useCallback((event) => {
    const s = swipeRef.current;
    swipeRef.current = null;
    if (!s || s.id !== event.pointerId || modeRef.current === 'scroll') return;
    const dx = event.clientX - s.x;
    const dy = event.clientY - s.y;
    const dt = Date.now() - s.t;
    if (dt > 700) return;
    if (Math.abs(dx) < 45 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
    if (dx < 0) goToPage(pageIndexRef.current + 1);
    else goToPage(pageIndexRef.current - 1);
  }, [goToPage]);

  const onTouchStart = useCallback((event) => {
    // Touching the text while it auto-scrolls pauses playback, like a reader
    // picking up the page.
    if (modeRef.current === 'scroll' && runningRef.current && event.touches.length === 1
      && !event.target.closest('button, .m-speed-rail')) {
      setRunning(false);
    }
    if (event.touches.length === 2) {
      const [a, b] = event.touches;
      const dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      const anchor = currentOffset();
      pinchAnchorRef.current = anchor;
      pendingAnchorRef.current = anchor;
      pinchRef.current = { dist, startSize: fontSize, lastSize: fontSize, anchor };
    }
  }, [fontSize, currentOffset]);
  const onTouchMove = useCallback((event) => {
    if (event.touches.length === 2 && pinchRef.current) {
      const [a, b] = event.touches;
      const dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      const ratio = dist / (pinchRef.current.dist || dist || 1);
      const next = clampFontSize(pinchRef.current.startSize * ratio, 16, 34, pinchRef.current.startSize);
      if (next !== pinchRef.current.lastSize) {
        pinchRef.current.lastSize = next;
        pendingAnchorRef.current = pinchRef.current.anchor;
        setFontSize(next);
      }
    }
  }, []);
  const endPinch = useCallback(() => {
    pinchRef.current = null;
    const anchor = pinchAnchorRef.current;
    if (anchor == null) return;
    pendingAnchorRef.current = anchor;
    // Keep the anchor authoritative until the queued pagination frames for the
    // final font size have run, then release it so normal turns sample again.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (pinchAnchorRef.current === anchor) pinchAnchorRef.current = null;
        if (pendingAnchorRef.current === anchor) pendingAnchorRef.current = null;
      });
    });
  }, []);
  const onTouchEnd = useCallback((event) => {
    if (event.touches.length < 2) endPinch();
  }, [endPinch]);
  const onTouchCancel = useCallback(() => {
    endPinch();
    swipeRef.current = null;
  }, [endPinch]);

  useEffect(() => {
    const el = windowRef.current || scrollRef.current;
    if (!el) return;
    const handler = (e) => { if (e.touches.length === 2 && pinchRef.current) e.preventDefault(); };
    el.addEventListener('touchmove', handler, { passive: false });
    return () => el.removeEventListener('touchmove', handler);
  }, [doc.type, mode]);

  const adjustFontSize = useCallback((delta) => {
    const anchor = currentOffset();
    pendingAnchorRef.current = anchor;
    setFontSize((s) => clampFontSize(s + delta, 16, 34, s));
  }, [currentOffset]);

  const adjustSpeed = useCallback((delta) => {
    setSpeed((s) => speedStep(s, delta, 60, 450, 15));
  }, []);

  const togglePlay = useCallback(() => {
    if (docRef.current.type === 'empty') { notify('Önce bir belge aç.'); return; }
    if (modeRef.current === 'scroll') {
      const el = scrollRef.current;
      if (!el) return;
      const max = el.scrollHeight - el.clientHeight;
      if (max <= 1) { notify('Belge tek ekrana sığıyor.'); return; }
      if (el.scrollTop >= max - 1) el.scrollTop = 0;
      setRunning((r) => !r);
      return;
    }
    if (pageIndexRef.current >= pageCountRef.current - 1) {
      cancelPendingRestore();
      setPageIndex(0);
    }
    setRunning((r) => !r);
  }, [notify, cancelPendingRestore]);

  const pageLabel = doc.type === 'empty' ? '0 / 0' : `${Math.min(pageIndex + 1, pageCount)} / ${pageCount}`;
  const percent = doc.type === 'empty' ? 0 : Math.round(progress * 100);
  const positionLabel = mode === 'scroll' ? `%${percent} okundu` : `Sayfa ${pageLabel}`;
  const renderBlock = (block, index) => (
    block.type === 'heading' ? (
      <h2 key={index} className="m-block m-heading" data-block-index={index} data-start={block.start} data-end={block.end} data-text={block.text}>{block.text}</h2>
    ) : (
      <p key={index} className="m-block m-para" data-block-index={index} data-start={block.start} data-end={block.end} data-text={block.text}>{block.text}</p>
    )
  );
  const blockNodes = [];
  if (blocks.some((block) => block.page != null)) {
    let currentPage = null;
    let group = [];
    blocks.forEach((block, index) => {
      if (currentPage !== null && block.page !== currentPage) {
        blockNodes.push(
          <section className="m-pdf-page" data-page={currentPage} key={`pdf-page-${currentPage}`}>
            <div className="m-pdf-page-head">Sayfa {currentPage}</div>
            {group}
          </section>,
        );
        group = [];
      }
      currentPage = block.page;
      group.push(renderBlock(block, index));
    });
    if (group.length) {
      blockNodes.push(
        <section className="m-pdf-page" data-page={currentPage} key={`pdf-page-${currentPage}`}>
          <div className="m-pdf-page-head">Sayfa {currentPage}</div>
          {group}
        </section>,
      );
    }
  } else {
    blocks.forEach((block, index) => blockNodes.push(renderBlock(block, index)));
  }

  return (
    <div className={`m-app m-theme-${theme}`} style={{ '--m-font-size': `${fontSize}px`, '--m-font': fontStack }}>
      <header className="m-topbar">
        <button className="m-icon-btn" aria-label="Belge aç" onClick={handleOpen} disabled={busy}>
          <FolderOpen size={20} />
        </button>
        <div className="m-title" title={doc.name || 'Akış'}>
          <span className="m-title-name">{doc.type === 'empty' ? 'Akış' : fileNameBase(doc.name)}</span>
        </div>
        <button className="m-icon-btn" aria-label="Ayarlar" onClick={() => setSheetOpen(true)}>
          <Settings2 size={20} />
        </button>
      </header>

      <main className="m-reader" onPointerDown={onPointerDown} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel} onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} onTouchCancel={onTouchCancel}>
        {doc.type === 'empty' ? (
          <div className="m-empty">
            <div className="m-empty-icon"><BookOpen size={34} strokeWidth={1.6} /></div>
            <h1>Okumaya başla</h1>
            <p>PDF, TXT veya Markdown dosyanı aç. Kaldığın yer kaydedilir.</p>
            <button className="m-primary-btn" onClick={handleOpen} disabled={busy}>
              <FolderOpen size={18} />
              <span>Belge aç</span>
            </button>
          </div>
        ) : mode === 'scroll' ? (
          <div className="m-scroll" ref={scrollRef} onScroll={onScroll}>
            <div className="m-scroll-content" ref={contentRef}>
              {blockNodes}
            </div>
          </div>
        ) : (
          <div className="m-page-window" ref={windowRef}>
            <div
              className="m-pages"
              ref={pagesRef}
              style={{ transform: `translateX(${-pageIndex * (windowRef.current?.clientWidth || 0)}px)` }}
            >
              {blockNodes}
            </div>
          </div>
        )}

        {doc.type !== 'empty' && (
          <aside className="m-speed-rail" aria-label="Okuma hızı">
            <button className="m-speed-btn" aria-label="Hızı artır" onClick={() => adjustSpeed(1)}>
              <ChevronUpIcon />
            </button>
            <div className="m-speed-value">
              <strong>{speed}</strong>
              <span>kelime/dk</span>
            </div>
            <button className="m-speed-btn" aria-label="Hızı azalt" onClick={() => adjustSpeed(-1)}>
              <ChevronDownIcon />
            </button>
          </aside>
        )}
      </main>

      <footer className="m-footer">
        <button className="m-icon-btn" aria-label={running ? 'Duraklat' : 'Oynat'} onClick={togglePlay} disabled={doc.type === 'empty'}>
          {running ? <Pause size={20} /> : <Play size={20} />}
        </button>
        <button
          className="m-icon-btn"
          aria-label={mode === 'scroll' ? 'Yukarı kaydır' : 'Önceki sayfa'}
          onClick={() => (mode === 'scroll' ? scrollByScreen(-1) : goToPage(pageIndex - 1))}
          disabled={doc.type === 'empty' || (mode === 'scroll' ? scrollRatio <= 0.001 : pageIndex <= 0)}
        >
          <ChevronLeft size={20} />
        </button>
        <div className="m-page-info">
          {pdfTotalPages && (
            <span className="m-pdf-indicator" aria-label="PDF sayfası" data-pdf-page={pdfPage ?? 1}>
              PDF Sayfa {pdfPage ?? 1} / {pdfTotalPages}
            </span>
          )}
          <span className="m-page-label">{positionLabel}</span>
          <div className="m-progress"><span className="m-progress-bar" style={{ width: `${percent}%` }} /></div>
        </div>
        <button
          className="m-icon-btn"
          aria-label={mode === 'scroll' ? 'Aşağı kaydır' : 'Sonraki sayfa'}
          onClick={() => (mode === 'scroll' ? scrollByScreen(1) : goToPage(pageIndex + 1))}
          disabled={doc.type === 'empty' || (mode === 'scroll' ? scrollRatio >= 0.999 : pageIndex >= pageCount - 1)}
        >
          <ChevronRight size={20} />
        </button>
        {mode === 'pages' && <div className="m-percent">{percent}%</div>}
      </footer>

      {sheetOpen && (
        <div className="m-sheet-backdrop" onClick={(e) => { if (e.target === e.currentTarget) setSheetOpen(false); }}>
          <div className="m-sheet" role="dialog" aria-modal="true" aria-label="Ayarlar">
            <div className="m-sheet-handle" />
            <div className="m-sheet-header">
              <h2>Ayarlar</h2>
              <button className="m-icon-btn" aria-label="Kapat" onClick={() => setSheetOpen(false)}><X size={20} /></button>
            </div>

            <section className="m-setting">
              <label className="m-setting-label">Okuma biçimi</label>
              <div className="m-segmented">
                <button className={`m-seg ${mode === 'scroll' ? 'active' : ''}`} onClick={() => switchMode('scroll')}>
                  {mode === 'scroll' && <Check size={14} />}<span>Kaydırma</span>
                </button>
                <button className={`m-seg ${mode === 'pages' ? 'active' : ''}`} onClick={() => switchMode('pages')}>
                  {mode === 'pages' && <Check size={14} />}<span>Sayfa sayfa</span>
                </button>
              </div>
            </section>

            <section className="m-setting">
              <label className="m-setting-label">Tema</label>
              <div className="m-segmented">
                {THEMES.map((t) => (
                  <button key={t.id} className={`m-seg ${theme === t.id ? 'active' : ''}`} onClick={() => setTheme(t.id)}>
                    {theme === t.id && <Check size={14} />}<span>{t.name}</span>
                  </button>
                ))}
              </div>
            </section>

            <section className="m-setting">
              <label className="m-setting-label">Yazı tipi</label>
              <div className="m-segmented">
                {FONTS.map((f) => (
                  <button key={f.id} className={`m-seg ${font === f.id ? 'active' : ''}`} onClick={() => { pendingAnchorRef.current = currentOffset(); setFont(f.id); }}>
                    {font === f.id && <Check size={14} />}<span>{f.name}</span>
                  </button>
                ))}
              </div>
            </section>

            <section className="m-setting">
              <label className="m-setting-label">Yazı boyutu <span className="m-setting-val">{fontSize} px</span></label>
              <div className="m-size-row">
                <button className="m-size-btn" aria-label="Küçült" onClick={() => adjustFontSize(-1)}><Minus size={18} /></button>
                <div className="m-size-preview" style={{ fontSize: `${fontSize}px`, fontFamily: fontStack }}>Aa</div>
                <button className="m-size-btn" aria-label="Büyüt" onClick={() => adjustFontSize(1)}><Plus size={18} /></button>
              </div>
            </section>

            <section className="m-setting m-sheet-actions">
              <button className="m-action-btn" onClick={() => { setSheetOpen(false); handleOpen(); }} disabled={busy}>
                <FolderOpen size={18} /><span>Başka belge aç</span>
              </button>
              <button className="m-action-btn" onClick={handleSave} disabled={doc.type === 'empty' || busy}>
                <Share2 size={18} /><span>Kaydet / Paylaş</span>
              </button>
            </section>
          </div>
        </div>
      )}

      {busy && <div className="m-busy" role="status" aria-live="polite"><span className="m-busy-dot" />Açılıyor…</div>}
      {toast && <div className="m-toast" role="status" aria-live="polite">{toast}</div>}

      <input ref={inputRef} type="file" accept=".pdf,.txt,.md,.text,.markdown" onChange={onFileInput} hidden />
    </div>
  );
}

function ChevronUpIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polyline points="18 15 12 9 6 15" />
    </svg>
  );
}
function ChevronDownIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polyline points="6 9 12 15 18 9" />
    </svg>
  );
}



