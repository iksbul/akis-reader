import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, FolderOpen, Settings2, X, Play, Pause, ChevronLeft, ChevronRight, Minus, Plus, Check, Share2 } from 'lucide-react';
import { openPdf } from '../lib/pdf.js';
import { closePdf } from '../lib/pdf-lifecycle.mjs';
import {
  buildBlocks,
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
const DEFAULT_SETTINGS = { theme: 'light', font: 'lora', fontSize: 20, speed: 180 };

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

export function MobileApp() {
  const [settings] = useState(loadSettings);
  const [doc, setDoc] = useState({ name: '', type: 'empty', text: '', bytes: null, pdf: null, markdown: false });
  const [blocks, setBlocks] = useState([]);
  const [pageIndex, setPageIndex] = useState(0);
  const [pageCount, setPageCount] = useState(1);
  const [running, setRunning] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [restoreTick, setRestoreTick] = useState(0);
  const [fontSize, setFontSize] = useState(settings.fontSize);
  const [speed, setSpeed] = useState(settings.speed);
  const [theme, setTheme] = useState(settings.theme);
  const [font, setFont] = useState(settings.font);

  const windowRef = useRef(null);
  const pagesRef = useRef(null);
  const inputRef = useRef(null);
  const docRef = useRef(doc);
  const pageIndexRef = useRef(0);
  const pageCountRef = useRef(1);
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
  pageIndexRef.current = pageIndex;
  pageCountRef.current = pageCount;
  totalLengthRef.current = doc.text.length;

  const notify = useCallback((message) => {
    setToast(message);
    clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(''), 3200);
  }, []);

  useEffect(() => { saveSettings({ theme, font, fontSize, speed }); }, [theme, font, fontSize, speed]);
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => () => { clearTimeout(saveTimerRef.current); clearTimeout(toastTimerRef.current); clearTimeout(turnTimerRef.current); }, []);

  const totalWords = useMemo(() => countWords(doc.text), [doc.text]);
  const progress = pageCount > 1 ? pageIndex / (pageCount - 1) : (doc.type === 'empty' ? 0 : 1);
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

  const currentOffset = useCallback(() => {
    if (pinchAnchorRef.current != null) return pinchAnchorRef.current;
    if (restoreOffsetRef.current != null) return restoreOffsetRef.current;
    const m = getLayoutMetrics();
    if (!m) return 0;
    const count = pageCountRef.current;
    const idx = pageIndexRef.current;
    const off = sampleOffsetAtPage(idx);
    if (off != null && off > 0) return off;
    if (off === 0 && idx === 0) return 0;
    const ratio = count > 1 ? idx / (count - 1) : 0;
    return offsetFromProgress(ratio, totalLengthRef.current);
  }, [getLayoutMetrics, sampleOffsetAtPage]);

  const applyPagination = useCallback((options = {}) => {
    const windowEl = windowRef.current;
    const pagesEl = pagesRef.current;
    if (!windowEl || !pagesEl) return;
    const anchor = options.anchorOffset != null
      ? options.anchorOffset
      : (pinchAnchorRef.current != null
        ? pinchAnchorRef.current
        : (pendingAnchorRef.current != null ? pendingAnchorRef.current : currentOffset()));
    pendingAnchorRef.current = anchor;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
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
  }, [blocks, currentOffset, getLayoutMetrics]);
  useLayoutEffect(() => {
    if (doc.type === 'empty') return;
    applyPagination({ anchorOffset: restoreOffsetRef.current != null ? restoreOffsetRef.current : pendingAnchorRef.current });
  }, [blocks, fontSize, font, doc.name, doc.type, applyPagination]);

  useEffect(() => {
    if (doc.type === 'empty') return;
    let cancelled = false;
    const remeasure = () => {
      if (cancelled) return;
      applyPagination({ anchorOffset: pendingAnchorRef.current ?? currentOffset() });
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
  }, [doc.name, doc.type, font, fontSize, fontStack, applyPagination, currentOffset]);

  useEffect(() => {
    const windowEl = windowRef.current;
    if (!windowEl) return;
    let raf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      const anchor = currentOffset();
      raf = requestAnimationFrame(() => applyPagination({ anchorOffset: anchor }));
    });
    ro.observe(windowEl);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, [applyPagination, currentOffset, doc.type]);

  useEffect(() => {
    if (restoreOffsetRef.current == null || doc.type === 'empty' || !blocks.length) return;
    const offset = restoreOffsetRef.current;
    let f1 = 0, f2 = 0;
    f1 = requestAnimationFrame(() => {
      f2 = requestAnimationFrame(() => {
        applyPagination({ anchorOffset: offset });
      });
    });
    return () => { cancelAnimationFrame(f1); cancelAnimationFrame(f2); };
  }, [blocks, doc.type, applyPagination]);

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
    const progress = count > 1 ? idx / (count - 1) : progressFromOffset(offset, current.text.length);
    if (offset === 0 && idx > 0) {
      offset = offsetFromProgress(progress, current.text.length);
    }
    const position = {
      offset,
      pageIndex: idx,
      pageCount: count,
      progress,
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

  const schedulePersist = useCallback(() => {
    clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => { persistPosition('debounce'); }, 400);
  }, [persistPosition]);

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
    if (!running || doc.type === 'empty') return;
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
  }, [running, pageIndex, pageCount, speed, doc.type, doc.text, totalWords, currentOffset]);

  useEffect(() => {
    if (running && pageIndex >= pageCount - 1 && pageCount > 0) setRunning(false);
  }, [running, pageIndex, pageCount]);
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
      const nextBlocks = buildBlocks(text, { markdown });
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
    if (!s || s.id !== event.pointerId) return;
    const dx = event.clientX - s.x;
    const dy = event.clientY - s.y;
    const dt = Date.now() - s.t;
    if (dt > 700) return;
    if (Math.abs(dx) < 45 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
    if (dx < 0) goToPage(pageIndexRef.current + 1);
    else goToPage(pageIndexRef.current - 1);
  }, [goToPage]);

  const onTouchStart = useCallback((event) => {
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
    const el = windowRef.current;
    if (!el) return;
    const handler = (e) => { if (e.touches.length === 2 && pinchRef.current) e.preventDefault(); };
    el.addEventListener('touchmove', handler, { passive: false });
    return () => el.removeEventListener('touchmove', handler);
  }, [doc.type]);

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
    if (pageIndexRef.current >= pageCountRef.current - 1) {
      cancelPendingRestore();
      setPageIndex(0);
    }
    setRunning((r) => !r);
  }, [notify, cancelPendingRestore]);

  const pageLabel = doc.type === 'empty' ? '0 / 0' : `${Math.min(pageIndex + 1, pageCount)} / ${pageCount}`;
  const percent = doc.type === 'empty' ? 0 : Math.round(progress * 100);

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
        ) : (
          <div className="m-page-window" ref={windowRef}>
            <div
              className="m-pages"
              ref={pagesRef}
              style={{ transform: `translateX(${-pageIndex * (windowRef.current?.clientWidth || 0)}px)` }}
            >
              {blocks.map((block, index) => (
                block.type === 'heading' ? (
                  <h2 key={index} className="m-block m-heading" data-block-index={index} data-start={block.start} data-end={block.end} data-text={block.text}>{block.text}</h2>
                ) : (
                  <p key={index} className="m-block m-para" data-block-index={index} data-start={block.start} data-end={block.end} data-text={block.text}>{block.text}</p>
                )
              ))}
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
        <button className="m-icon-btn" aria-label="Önceki sayfa" onClick={() => goToPage(pageIndex - 1)} disabled={doc.type === 'empty' || pageIndex <= 0}>
          <ChevronLeft size={20} />
        </button>
        <div className="m-page-info">
          <span className="m-page-label">Sayfa {pageLabel}</span>
          <div className="m-progress"><span className="m-progress-bar" style={{ width: `${percent}%` }} /></div>
        </div>
        <button className="m-icon-btn" aria-label="Sonraki sayfa" onClick={() => goToPage(pageIndex + 1)} disabled={doc.type === 'empty' || pageIndex >= pageCount - 1}>
          <ChevronRight size={20} />
        </button>
        <div className="m-percent">{percent}%</div>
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



