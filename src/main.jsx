import React, { useEffect, useLayoutEffect, useRef, useState, useMemo, useCallback } from 'react';
import { createRoot } from 'react-dom/client';
import { BookOpen, FolderOpen, Download, SlidersHorizontal, ChevronDown, Play, Pause, Minus, Plus, Check, X, Pencil, FileText, ArrowUp, ArrowDown, Sparkles, StickyNote, Focus, Sun, Moon, Monitor } from 'lucide-react';
import { openPdf, exportTextPdf, exportPdfWithNotes } from './lib/pdf';
import { closePdf } from './lib/pdf-lifecycle.mjs';
import { clampSpeed, adaptSpeed, shouldAdapt } from './lib/adaptive.mjs';
import { clampZoom, zoomFromWheel, recognizeZoomKey } from './lib/zoom.mjs';
import { anchoredScrollTop, itemOffsetRatio, normalizeReadingPosition, scrollProgress, scrollTopFromProgress } from './lib/reading-position.mjs';
import { visiblePdfWords } from './lib/visible-words.mjs';
import { installMobileBridge } from './lib/mobile-bridge.mjs';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/lora/400.css';
import '@fontsource/lora/500.css';
import '@fontsource/atkinson-hyperlegible/400.css';
import '@fontsource/merriweather/400.css';
import './style.css';
import './reading-controls.css';

installMobileBridge();

const themes = [{ id: 'light', name: 'Aydınlık', icon: Sun }, { id: 'sepia', name: 'Kâğıt', icon: BookOpen }, { id: 'dark', name: 'Gece', icon: Moon }];
const initialSettings = (() => { try { return JSON.parse(localStorage.getItem('akis.settings') || '{}'); } catch { return {}; } })();
const FONTS = [
  { id: 'lora', name: 'Lora', label: 'Kitap', stack: 'Lora, Georgia, serif' },
  { id: 'inter', name: 'Inter', label: 'Sade', stack: 'Inter, sans-serif' },
  { id: 'atkinson', name: 'Atkinson Hyperlegible', label: 'Berrak', stack: "'Atkinson Hyperlegible', Inter, sans-serif" },
  { id: 'merriweather', name: 'Merriweather', label: 'Gazete', stack: 'Merriweather, Georgia, serif' },
];
const normalizeFont = (value) => {
  if (value === 'sans') return 'inter';
  if (value === 'serif') return 'lora';
  return FONTS.some((option) => option.id === value) ? value : 'lora';
};
const fontStack = (id) => FONTS.find((option) => option.id === id)?.stack || FONTS[0].stack;
const EMPTY_DOC = { name: '', type: 'empty', text: '', notes: [] };
const words = (text) => text.trim().split(/\s+/u).filter(Boolean).length;
const baseName = (name) => name.replace(/\.[^.]+$/, '');
const isEditable = (target) => target?.closest?.('input, textarea, select, [contenteditable="true"], [role="slider"]');
const isTextEntry = (target) => target?.closest?.('input:not([type="range"]), textarea, select, [contenteditable="true"]');
const iconButton = (icon, props = {}) => <button className="icon-button" {...props}>{icon}</button>;

// Zooming keeps the page still by restoring the element under the same point in
// the viewport instead of a percentage of the scrollbar. The saved anchor also
// covers sub-pixel scroll positions so rapid wheel bursts cannot drift.
function viewportAnchor(el) {
  const viewportRect = el.getBoundingClientRect();
  const anchorY = viewportRect.top + el.clientHeight * 0.3;
  const maximumScroll = el.scrollHeight - el.clientHeight;
  const anchor = { fraction: maximumScroll > 0 ? el.scrollTop / maximumScroll : 0, anchor: null };
  for (const item of el.querySelectorAll('[data-page],[data-reading-block]')) {
    const rect = item.getBoundingClientRect();
    if (rect.bottom > anchorY) {
      anchor.anchor = { el: item, offset: (anchorY - rect.top) / rect.height };
      break;
    }
  }
  return anchor;
}

function applyScrollTop(el, value) {
  const item = el?.firstElementChild;
  const whole = Math.floor(value);
  el.scrollTop = whole;
  if (item) {
    const remainder = value - whole;
    const zoom = parseFloat(getComputedStyle(item).zoom) || 1;
    item.style.transform = remainder > 0.001 ? `translateY(${-remainder / zoom}px)` : '';
  }
}

function clearScrollOffset(el) {
  const item = el?.firstElementChild;
  if (item) item.style.transform = '';
}

function restoreViewportAnchor(el, saved) {
  if (!el || saved == null) return;
  if (saved && typeof saved === 'object') {
    const fraction = saved.fraction || 0;
    if (fraction <= 0) el.scrollTop = 0;
    else if (fraction >= 1) el.scrollTop = el.scrollHeight - el.clientHeight;
    else if (saved.anchor?.el?.isConnected) {
      const viewportRect = el.getBoundingClientRect();
      const itemRect = saved.anchor.el.getBoundingClientRect();
      el.scrollTop += itemRect.top + itemRect.height * saved.anchor.offset - viewportRect.top - el.clientHeight * 0.3;
    } else {
      el.scrollTop = fraction * (el.scrollHeight - el.clientHeight);
    }
  } else {
    el.scrollTop = saved * (el.scrollHeight - el.clientHeight);
  }
}

function PdfPage({ pdf, number, initialRatio = 1.414 }) {
  const holder = useRef(null), canvas = useRef(null);
  const [visible, setVisible] = useState(false), [ratio, setRatio] = useState(initialRatio), [error, setError] = useState(''), [width, setWidth] = useState(0);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => { setVisible(entry.isIntersecting); }, { root: document.querySelector('.reading-viewport'), rootMargin: '650px' });
    observer.observe(holder.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const observer = new ResizeObserver(() => setWidth(holder.current.clientWidth));
    observer.observe(holder.current);
    return () => observer.disconnect();
  }, []);
  // A page that left the viewport can come back with its first render already
  // cancelled. Give each visit a fresh budget so a retry is possible again.
  useEffect(() => { if (!visible) setAttempt(0); }, [visible]);
  useEffect(() => {
    if (!visible || !width) return;
    let canceled = false, task, retryTimer;
    setError('');
    (async () => {
      const page = await pdf.getPage(number);
      if (canceled) return;
      const raw = page.getViewport({ scale: 1 });
      setRatio(raw.height / raw.width);
      const viewport = page.getViewport({ scale: width / raw.width });
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.current.width = Math.ceil(viewport.width * dpr);
      canvas.current.height = Math.ceil(viewport.height * dpr);
      task = page.render({ canvasContext: canvas.current.getContext('2d'), viewport, transform: [dpr, 0, 0, dpr, 0, 0] });
      await task.promise;
    })().catch((err) => {
      if (canceled || err?.name === 'RenderingCancelledException') return;
      // Transient failures are common while scrolling fast. Retrying in place
      // replaces the old workaround of scrolling the page out and back.
      if (attempt < 2) {
        retryTimer = setTimeout(() => { if (!canceled) setAttempt(value => value + 1); }, 150);
        return;
      }
      setError('Bu sayfa görüntülenemedi.');
    });
    return () => { canceled = true; clearTimeout(retryTimer); task?.cancel(); if (canvas.current) { canvas.current.width = 0; canvas.current.height = 0; } };
  }, [pdf, number, visible, width, attempt]);
  return <div ref={holder} className="pdf-page" data-page={number} style={{ aspectRatio: `1 / ${ratio}` }}><canvas ref={canvas}/>{error && <p>{error}</p>}<span className="page-label">{number}</span></div>;
}

// PDF pages are uniform-width boxes stacked with a fixed gap, so their vertical
// offsets can be derived from the stored aspect ratios without reading a layout
// rectangle for every page on each animation frame while auto-scrolling.
function countVisiblePdfWords(stack, current, viewportTop, viewportBottom) {
  if (!stack) return 0;
  if (!current.__akisPageWords) {
    current.__akisPageWords = (current.pageTexts || []).map((text) => words(text || ''));
  }
  return visiblePdfWords({
    pageRatios: current.pageRatios,
    pageWords: current.__akisPageWords,
    pageWidth: stack.clientWidth,
    stackTop: stack.getBoundingClientRect().top,
    viewportTop,
    viewportBottom,
  });
}

function App() {
  const [doc, setDoc] = useState(EMPTY_DOC);
  const [mode, setMode] = useState('read'), [dirty, setDirty] = useState(false);
  const [theme, setTheme] = useState(themes.some(t => t.id === initialSettings.theme) ? initialSettings.theme : 'light');
  const [fontSize, setFontSize] = useState(Math.min(32, Math.max(16, initialSettings.fontSize || 20)));
  const [font, setFont] = useState(normalizeFont(initialSettings.font));
  const [speed, setSpeed] = useState(clampSpeed(initialSettings.speed || 180)), [adaptive, setAdaptive] = useState(initialSettings.adaptive !== false);
  const [running, setRunning] = useState(false), [settings, setSettings] = useState(() => !window.desktop?.isMobile), [focus, setFocus] = useState(false);
  const [playerIdle, setPlayerIdle] = useState(false);
  const [zoom, setZoom] = useState(100), [progress, setProgress] = useState(0), [currentPage, setCurrentPage] = useState(1);
  const [toast, setToast] = useState(''), [busy, setBusy] = useState(false), [saveMenu, setSaveMenu] = useState(false);
  const [pendingFile, setPendingFile] = useState(null), [showUnsaved, setShowUnsaved] = useState(false);
  const [noteDialog, setNoteDialog] = useState(false), [noteText, setNoteText] = useState(''), [notePage, setNotePage] = useState(1);
  const [debugOverlay, setDebugOverlay] = useState(false), [debugStats, setDebugStats] = useState(null);
  const viewport = useRef(null), article = useRef(null), input = useRef(null), lastAdapt = useRef(null), toastTimer = useRef(null), controlsTimer = useRef(null), positionTimer = useRef(null), zoomProgressRef = useRef(null), preZoomWordsRef = useRef(null), preFontWordsRef = useRef(null);
  const actions = useRef({});
  const savedText = useRef(''), savedNotes = useRef('[]');
  const operation = useRef(false), documentToken = useRef(null), pendingRestore = useRef(null), restoringPosition = useRef(false);
  const modeRef = useRef(mode), capturePositionRef = useRef(null), restoreSequence = useRef(0);
  modeRef.current = mode;
  const count = words(doc.text), minutes = Math.max(1, Math.ceil(count / speed));
  const notify = useCallback((message) => { setToast(message); clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setToast(''), 4500); }, []);
  const runningRef = useRef(running);
  runningRef.current = running;
  const wakeControls = useCallback(() => {
    setPlayerIdle(false);
    clearTimeout(controlsTimer.current);
    if (runningRef.current) controlsTimer.current = setTimeout(() => setPlayerIdle(true), 3000);
  }, []);
  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem('akis.settings', JSON.stringify({ theme, fontSize, font, speed, adaptive })); }, [theme, fontSize, font, speed, adaptive]);
  const docRef = useRef(doc);
  docRef.current = doc;
  const countVisibleWords = useCallback(() => {
    const el = viewport.current;
    if (!el) return 0;
    const current = docRef.current;
    const viewportTop = el.getBoundingClientRect().top;
    const viewportBottom = viewportTop + el.clientHeight;
    if (current?.type === 'pdf') return countVisiblePdfWords(article.current, current, viewportTop, viewportBottom);
    let visible = 0;
    for (const item of el.querySelectorAll('[data-reading-block]')) {
      const rect = item.getBoundingClientRect();
      if (rect.top > viewportBottom) break;
      if (rect.bottom < viewportTop) continue;
      const visibleHeight = Math.min(rect.bottom, viewportBottom) - Math.max(rect.top, viewportTop);
      if (visibleHeight <= 0) continue;
      visible += (item.textContent || '').trim().split(/\s+/u).filter(Boolean).length * (visibleHeight / rect.height);
    }
    return visible;
  }, []);
  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el || zoomProgressRef.current === null) return;
    const saved = zoomProgressRef.current;
    zoomProgressRef.current = null;
    const before = preZoomWordsRef.current;
    preZoomWordsRef.current = null;
    restoreViewportAnchor(el, saved);
    if (before !== null) {
      const after = countVisibleWords();
      if (before > 0 && after > 0) {
        setSpeed(s => clampSpeed(Math.round(s * (after / before))));
        lastAdapt.current = null;
      }
    }
  }, [zoom, countVisibleWords]);
  const changeZoom = useCallback((updater) => {
    pendingRestore.current = null;
    setZoom(updater);
  }, []);
  useEffect(() => {
    if (preFontWordsRef.current === null) return;
    const before = preFontWordsRef.current;
    preFontWordsRef.current = null;
    let raf1, raf2;
    raf1 = requestAnimationFrame(() => {
      const saved = zoomProgressRef.current;
      zoomProgressRef.current = null;
      if (saved !== null) restoreViewportAnchor(viewport.current, saved);
      raf2 = requestAnimationFrame(() => {
        const after = countVisibleWords();
        if (before > 0 && after > 0) {
          setSpeed(s => clampSpeed(Math.round(s * (after / before))));
          lastAdapt.current = null;
        }
      });
    });
    return () => { cancelAnimationFrame(raf1); cancelAnimationFrame(raf2); };
  }, [fontSize, countVisibleWords]);
  useEffect(() => {
    if (!debugOverlay) { setDebugStats(null); return; }
    const update = () => {
      const el = viewport.current;
      if (!el) return;
      const contentHeight = el.scrollHeight;
      const viewportHeight = el.clientHeight;
      const visibleWords = countVisibleWords();
      const wordsInViewport = visibleWords > 0 ? Math.round(visibleWords) : Math.round(count * (viewportHeight / contentHeight));
      const pixelsPerSec = (speed / 60) * (viewportHeight / Math.max(1, wordsInViewport));
      setDebugStats({ contentHeight, viewportHeight, wordCount: count, wordsInViewport, pixelsPerSec: pixelsPerSec.toFixed(2), zoom, fontSize });
    };
    update();
    const id = setInterval(update, 200);
    return () => clearInterval(id);
  }, [debugOverlay, speed, count, zoom, fontSize, countVisibleWords]);
  useEffect(() => { window.desktop?.setFullScreen(focus); }, [focus]);
  useEffect(() => { document.title = doc.type === 'empty' ? 'Akış' : `${baseName(doc.name)} · Akış`; }, [doc.name, doc.type]);
  useEffect(() => () => { clearTimeout(toastTimer.current); clearTimeout(positionTimer.current); }, []);
  useEffect(() => { if (mode === 'edit') setRunning(false); }, [mode]);
  useEffect(() => {
    wakeControls();
    return () => clearTimeout(controlsTimer.current);
  }, [running, focus, doc.name, mode, wakeControls]);
  const captureReadingPosition = () => {
    const el = viewport.current;
    if (!el || mode !== 'read' || doc.type === 'empty') return null;
    const position = { type: doc.type, progress: scrollProgress(el.scrollTop, el.scrollHeight, el.clientHeight), zoom };
    const viewportRect = el.getBoundingClientRect();
    const anchorY = viewportRect.top + el.clientHeight * 0.3;
    const selector = doc.type === 'pdf' ? '[data-page]' : '[data-reading-block]';
    const item = [...el.querySelectorAll(selector)].find(element => element.getBoundingClientRect().bottom > anchorY);
    if (item) {
      const rect = item.getBoundingClientRect();
      if (doc.type === 'pdf') {
        position.page = Number(item.dataset.page);
        position.pageOffset = itemOffsetRatio(anchorY, rect.top, rect.height);
      } else {
        position.block = Number(item.dataset.readingBlock);
        position.blockOffset = itemOffsetRatio(anchorY, rect.top, rect.height);
      }
    }
    return normalizeReadingPosition(position);
  };
  capturePositionRef.current = captureReadingPosition;
  const saveReadingPosition = (token = documentToken.current) => {
    const position = capturePositionRef.current?.();
    if (!position || !token || token !== documentToken.current) return;
    if (position.page) setCurrentPage(position.page);
    window.desktop?.updateDocumentPosition(token, position);
  };
  const flushReadingPosition = () => {
    clearTimeout(positionTimer.current);
    positionTimer.current = null;
    const token = documentToken.current;
    const position = capturePositionRef.current?.();
    if (!position || !token || token !== documentToken.current) return;
    if (position.page) setCurrentPage(position.page);
    if (window.desktop?.flushDocumentPosition) window.desktop.flushDocumentPosition(token, position);
    else window.desktop?.updateDocumentPosition(token, position);
  };
  const schedulePositionSave = () => {
    if (restoringPosition.current || positionTimer.current || !documentToken.current || mode !== 'read') return;
    const token = documentToken.current;
    positionTimer.current = setTimeout(() => {
      positionTimer.current = null;
      if (modeRef.current === 'read' && token === documentToken.current) saveReadingPosition(token);
    }, 300);
  };
  const onScroll = () => {
    const el = viewport.current;
    const max = el.scrollHeight - el.clientHeight;
    setProgress(max > 0 ? Math.round(el.scrollTop / max * 100) : 100);
    schedulePositionSave();
  };
  useEffect(() => { const timer = setTimeout(onScroll, 100); return () => clearTimeout(timer); }, [doc, fontSize, font, zoom, mode, settings]);
  useEffect(() => () => {
    clearTimeout(positionTimer.current);
    positionTimer.current = null;
  }, [doc.name, mode]);
  useEffect(() => {
    const sequence = ++restoreSequence.current;
    const saved = pendingRestore.current;
    if (!saved || mode !== 'read') {
      restoringPosition.current = false;
      return;
    }
    restoringPosition.current = true;
    let firstFrame, secondFrame;
    const apply = () => {
      if (sequence !== restoreSequence.current) return;
      const el = viewport.current;
      if (!el) return;
      const maximumScroll = Math.max(0, el.scrollHeight - el.clientHeight);
      const selector = saved.type === 'pdf' && saved.page
        ? `[data-page="${saved.page}"]`
        : saved.type === 'text' && Number.isInteger(saved.block)
          ? `[data-reading-block="${saved.block}"]`
          : null;
      const item = selector ? el.querySelector(selector) : null;
      if (item) {
        const viewportRect = el.getBoundingClientRect();
        const itemRect = item.getBoundingClientRect();
        el.scrollTop = anchoredScrollTop({
          currentScrollTop: el.scrollTop,
          viewportTop: viewportRect.top,
          viewportHeight: el.clientHeight,
          itemTop: itemRect.top,
          itemHeight: itemRect.height,
          itemOffset: saved.type === 'pdf' ? saved.pageOffset : saved.blockOffset,
          maximumScroll,
        });
      } else {
        el.scrollTop = scrollTopFromProgress(saved.progress, el.scrollHeight, el.clientHeight);
      }
      onScroll();
    };
    firstFrame = requestAnimationFrame(() => { secondFrame = requestAnimationFrame(apply); });
    const settleTimer = setTimeout(() => {
      if (sequence !== restoreSequence.current) return;
      apply();
      restoringPosition.current = false;
      pendingRestore.current = null;
      saveReadingPosition();
    }, 450);
    return () => {
      if (sequence === restoreSequence.current) {
        restoreSequence.current += 1;
        restoringPosition.current = false;
      }
      cancelAnimationFrame(firstFrame);
      cancelAnimationFrame(secondFrame);
      clearTimeout(settleTimer);
    };
  }, [doc, mode, zoom, fontSize, font]);
  useEffect(() => {
    window.addEventListener('beforeunload', flushReadingPosition);
    return () => window.removeEventListener('beforeunload', flushReadingPosition);
  }, []);
  useEffect(() => {
    if (!running || mode !== 'read') return;
    let frame, previous = null;
    const targetPosition = { current: viewport.current.scrollTop };
    const displayPosition = { current: viewport.current.scrollTop };
    const tick = (now) => {
      const el = viewport.current;
      if (document.hidden) { previous = null; frame = requestAnimationFrame(tick); return; }
      if (previous !== null) {
        const delta = Math.min((now - previous) / 1000, .05);
        if (Math.abs(el.scrollTop - displayPosition.current) > 1) {
          targetPosition.current = el.scrollTop;
          displayPosition.current = el.scrollTop;
        }
        const viewportHeight = el.clientHeight;
        const contentHeight = el.scrollHeight;
        const visibleWords = countVisibleWords();
        const wordsInViewport = visibleWords > 0 ? visibleWords : count * (viewportHeight / contentHeight);
        const pixelsPerSec = (speed / 60) * (viewportHeight / Math.max(1, wordsInViewport));
        targetPosition.current = Math.min(contentHeight - viewportHeight, targetPosition.current + pixelsPerSec * delta);
        displayPosition.current = displayPosition.current + (targetPosition.current - displayPosition.current) * 0.06;
        applyScrollTop(el, displayPosition.current);
        if (contentHeight <= viewportHeight || targetPosition.current >= contentHeight - viewportHeight - 1) { setRunning(false); notify('Belgenin sonuna geldin.'); return; }
      }
      previous = now; frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(frame); clearScrollOffset(viewport.current); };
  }, [running, speed, count, mode, doc.type, notify, countVisibleWords]);
  const adapt = (direction) => {
    if (!running || !adaptive || !shouldAdapt(performance.now(), lastAdapt.current)) return;
    lastAdapt.current = performance.now();
    setSpeed(value => { const next = adaptSpeed(value, direction); notify(direction === 'backward' ? `Sana yetişmek için hız ${next} kelime/dk oldu.` : `Okuma hızı ${next} kelime/dk oldu.`); return next; });
  };
  const togglePlay = () => {
    if (doc.type === 'empty') { notify('Önce bir belge aç.'); return; }
    if (mode === 'edit') { notify('Otomatik kaydırma için Okuma görünümüne geç.'); return; }
    if (!running && viewport.current.scrollTop >= viewport.current.scrollHeight - viewport.current.clientHeight - 1) viewport.current.scrollTop = 0;
    setRunning(value => !value);
  };
  useEffect(() => {
    const el = viewport.current;
    const onZoomWheel = (event) => {
      if (mode !== 'read' || showUnsaved || noteDialog || !(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      zoomProgressRef.current = viewportAnchor(el);
      preZoomWordsRef.current = countVisibleWords();
      changeZoom(value => zoomFromWheel(value, event.deltaY, event.deltaMode));
    };
    el.addEventListener('wheel', onZoomWheel, { passive: false });
    return () => el.removeEventListener('wheel', onZoomWheel);
  }, [mode, showUnsaved, noteDialog]);
  useEffect(() => {
    const onKey = (event) => {
      wakeControls();
      if ((event.ctrlKey || event.metaKey) && ['o', 's'].includes(event.key.toLowerCase())) { if (!window.desktop || window.desktop.platform !== 'darwin') { event.preventDefault(); actions.current[event.key.toLowerCase() === 'o' ? 'open' : 'save'](); } return; }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'd') { event.preventDefault(); setDebugOverlay(v => !v); return; }
      if (isTextEntry(event.target) || showUnsaved || noteDialog) return;
      if (doc.type === 'empty') {
        if (event.key === 'Escape') { setFocus(false); setSaveMenu(false); setRunning(false); }
        return;
      }
      if ((event.key.toLowerCase() === 'f' || event.key === 'F11') && !event.ctrlKey && !event.metaKey && !event.altKey && !event.repeat) { event.preventDefault(); setFocus(value => !value); setSaveMenu(false); }
      if (event.key === 'Escape') { setFocus(false); setSaveMenu(false); setRunning(false); }
      if (event.code === 'Space' && !event.repeat && !event.target.closest('button')) { event.preventDefault(); togglePlay(); }
      if (isEditable(event.target)) return;
      const zoomDirection = recognizeZoomKey(event);
      if (mode === 'read' && zoomDirection) { event.preventDefault(); zoomProgressRef.current = viewportAnchor(viewport.current); preZoomWordsRef.current = countVisibleWords(); changeZoom(value => clampZoom(value + zoomDirection * 10)); }
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault(); const direction = event.key === 'ArrowUp' ? -1 : 1;
        const el = viewport.current, before = el.scrollTop;
        el.scrollTop += direction * 80;
        if (!event.repeat && el.scrollTop !== before) adapt(direction < 0 ? 'backward' : 'forward');
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [running, adaptive, mode, showUnsaved, noteDialog, doc.type]);
  useEffect(() => window.desktop?.onAction(action => actions.current[action]?.()), []);
  const loadFile = async (file) => {
    if (operation.current) return;
    operation.current = true;
    setBusy(true); setRunning(false); setSaveMenu(false);
    let parsedPdf = null;
    try {
      let loadedText = '', nextDocument;
      const bytes = new Uint8Array(file.bytes ?? await file.arrayBuffer());
      if (bytes.length > 100 * 1024 * 1024) throw new Error('En fazla 100 MB büyüklüğünde belge açabilirsin.');
      const extension = file.name.split('.').pop().toLowerCase();
      if (!['pdf', 'txt', 'md', 'text'].includes(extension)) throw new Error('PDF, TXT veya Markdown dosyası seç.');
      if (extension === 'pdf') {
        const result = await openPdf(bytes);
        parsedPdf = result.pdf;
        loadedText = result.text;
        nextDocument = { name: file.name, type: 'pdf', bytes, ...result, notes: [] };
        if (!result.text.trim()) notify('Bu PDF taranmış olabilir. Sayfaları okuyabilirsin; metin çıkarma için OCR gerekir.');
      } else {
        let text = new TextDecoder('utf-8', { fatal: true });
        try { text = text.decode(bytes); } catch { throw new Error('Bu metin UTF-8 biçiminde değil. Dosyayı UTF-8 olarak kaydedip tekrar aç.'); }
        loadedText = text.replace(/^\uFEFF/, '');
        nextDocument = { name: file.name, type: 'text', text: loadedText, notes: [] };
      }
      flushReadingPosition();
      if (file.token && !await window.desktop?.confirmDocument(file.token)) throw new Error('Belge oturumu kaydedilemedi.');
      const restored = normalizeReadingPosition(file.position);
      clearTimeout(positionTimer.current);
      positionTimer.current = null;
      await closePdf(doc.pdf);
      parsedPdf = null;
      documentToken.current = file.token || null;
      pendingRestore.current = restored;
      if (restored) setZoom(restored.zoom);
      setDoc(nextDocument);
      setDirty(false); setMode('read'); setCurrentPage(restored?.page || 1); lastAdapt.current = null;
      savedText.current = loadedText; savedNotes.current = '[]';
      viewport.current.scrollTop = 0;
      return true;
    } catch (error) {
      await closePdf(parsedPdf);
      // Keep the saved pointer on a failed restore so a temporary or corrupt
      // file can be retried later; the main process clears genuinely stale paths.
      if (file.token) await window.desktop?.discardDocument(file.token, { forget: false });
      console.error('Belge açılamadı:', error);
      notify(error.message || 'Dosya açılamadı.');
      return false;
    }
    finally { operation.current = false; setBusy(false); }
  };
  useEffect(() => {
    if (!window.desktop?.restoreDocument) return;
    let cancelled = false;
    (async () => {
      operation.current = true; setBusy(true);
      let restored;
      try { restored = await window.desktop.restoreDocument(); }
      catch { /* A missing or unreadable previous file leaves the reader empty. */ }
      finally { operation.current = false; setBusy(false); }
      if (!cancelled && restored && await loadFile(restored)) notify('Son belgeni kaldığın yerden açtım.');
    })();
    return () => { cancelled = true; };
  }, []);
  const backState = useRef({});
  backState.current = { settings, saveMenu, focus, running, dirty, showUnsaved, noteDialog, empty: doc.type === 'empty' };
  useEffect(() => {
    const handleBack = () => {
      const state = backState.current;
      if (state.noteDialog) { setNoteDialog(false); return; }
      if (state.showUnsaved) { setShowUnsaved(false); setPendingFile(null); return; }
      if (state.saveMenu) { setSaveMenu(false); return; }
      if (state.focus) { setFocus(false); return; }
      if (state.settings && !state.empty) { setSettings(false); return; }
      if (state.running) { setRunning(false); return; }
      if (state.dirty) { setPendingFile('exit'); setShowUnsaved(true); return; }
      window.desktop?.exitApp?.();
    };
    window.addEventListener('akis:back', handleBack);
    return () => window.removeEventListener('akis:back', handleBack);
  }, []);
  const requestFile = async (file) => {
    if (operation.current) return;
    if (dirty) { setRunning(false); setPendingFile(file || 'dialog'); setShowUnsaved(true); return; }
    if (file && window.desktop?.openDroppedDocument) {
      operation.current = true; setBusy(true);
      let selected;
      try { selected = await window.desktop.openDroppedDocument(file); } catch (err) { notify(err.message); }
      finally { operation.current = false; setBusy(false); }
      if (selected) await loadFile(selected);
    }
    else if (file) await loadFile(file);
    else if (window.desktop) {
      operation.current = true; setBusy(true);
      let selected;
      try { selected = await window.desktop.openDocument(); } catch (err) { notify(err.message); }
      finally { operation.current = false; setBusy(false); }
      if (selected) await loadFile(selected);
    }
    else input.current.click();
  };
  const persist = async (format = doc.type === 'pdf' && mode === 'read' ? 'original' : 'txt') => {
    if (operation.current || doc.type === 'empty') return false;
    operation.current = true;
    setSaveMenu(false); setBusy(true);
    try {
      let bytes, extension, name;
      if (format === 'original') { bytes = doc.notes.length ? await exportPdfWithNotes(doc.bytes, doc.notes) : doc.bytes; extension = 'pdf'; name = doc.notes.length ? `${baseName(doc.name)}-notlar.pdf` : doc.name; }
      else if (format === 'pdf') { bytes = await exportTextPdf(doc.text, baseName(doc.name)); extension = 'pdf'; name = `${baseName(doc.name)}-duzenlenmis.pdf`; }
      else { bytes = new TextEncoder().encode(doc.text); extension = doc.name.endsWith('.md') ? 'md' : 'txt'; name = `${baseName(doc.name)}.${extension}`; }
      let saved;
      if (window.desktop) saved = await window.desktop.saveDocument({ bytes, name, extension });
      else { const url = URL.createObjectURL(new Blob([bytes])); const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 3000); saved = { name }; }
      if (saved) {
        if (format === 'original') savedNotes.current = JSON.stringify(doc.notes);
        else savedText.current = doc.text;
        setDirty(doc.text !== savedText.current || JSON.stringify(doc.notes) !== savedNotes.current);
        notify(`${saved.name} kaydedildi.`); return true;
      }
      return false;
    } catch (error) { notify(error.message || 'Dosya kaydedilemedi.'); return false; }
    finally { operation.current = false; setBusy(false); }
  };
  actions.current = { open: () => requestFile(), save: () => persist() };
  const resolveUnsaved = async (save) => {
    if (save) {
      if (doc.text !== savedText.current && !await persist('txt')) return;
      if (JSON.stringify(doc.notes) !== savedNotes.current && !await persist('original')) return;
    }
    setShowUnsaved(false);
    const next = pendingFile; setPendingFile(null);
    if (next === 'exit') { window.desktop?.exitApp?.(); return; }
    if (next === 'dialog') {
      if (window.desktop) { try { const selected = await window.desktop.openDocument(); if (selected) await loadFile(selected); } catch (err) { notify(err.message); } }
      else input.current.click();
    } else if (next && window.desktop?.openDroppedDocument) {
      try { const selected = await window.desktop.openDroppedDocument(next); if (selected) await loadFile(selected); }
      catch (err) { notify(err.message); }
    } else if (next) loadFile(next);
  };
  const { first, hasTitle, readingBlocks } = useMemo(() => {
    if (doc.type === 'empty') return { first: '', hasTitle: false, readingBlocks: [] };
    const paragraphs = doc.text.split(/\n\s*\n/u);
    const first = paragraphs[0] || '';
    const hasTitle = first.length < 120 && !first.includes('\n');
    return { first, hasTitle, readingBlocks: paragraphs.slice(hasTitle ? 1 : 0) };
  }, [doc.text, doc.type]);
  const chapters = useMemo(() => {
    if (doc.type === 'empty') return [];
    if (doc.type === 'pdf') return doc.chapters || [];
    const list = hasTitle ? [{ title: first.replace(/^#+\s*/, ''), block: 0, depth: 0 }] : [];
    readingBlocks.forEach((paragraph, index) => {
      if (paragraph.startsWith('#')) list.push({ title: paragraph.replace(/^#+\s*/, ''), block: index + 1, depth: 0 });
    });
    return list;
  }, [doc.type, doc.chapters, first, hasTitle, readingBlocks]);
  let currentChapter = '';
  if (doc.type === 'pdf' && chapters.length) {
    let index = -1;
    chapters.forEach((chapter, i) => { if (Number.isFinite(chapter.page) && chapter.page <= currentPage) index = i; });
    if (index >= 0) currentChapter = String(index);
  }
  const remainingMinutes = Math.max(0, Math.ceil(minutes * (1 - progress / 100)));
  const jumpToElement = (element) => {
    const el = viewport.current;
    if (!el || !element || !element.isConnected) return;
    clearScrollOffset(el);
    const viewportRect = el.getBoundingClientRect();
    const itemRect = element.getBoundingClientRect();
    el.scrollTop = Math.max(0, Math.min(el.scrollHeight - el.clientHeight, el.scrollTop + itemRect.top - viewportRect.top - 12));
    flushReadingPosition();
    onScroll();
  };
  const goToPage = (value) => {
    const el = viewport.current;
    if (!el) return;
    const total = doc.type === 'pdf' ? doc.pdf.numPages : 0;
    const page = Math.min(Math.max(1, Math.round(Number(value) || 1)), total || 1);
    const target = el.querySelector(`[data-page="${page}"]`);
    if (!target) return;
    jumpToElement(target);
    if (doc.type === 'pdf') setCurrentPage(page);
  };
  const goToChapter = (chapter) => {
    if (!chapter) return;
    if (doc.type === 'pdf' && chapter.page) { goToPage(chapter.page); return; }
    if (chapter.block == null) return;
    const el = viewport.current;
    if (!el) return;
    const target = el.querySelector(`[data-reading-block="${chapter.block}"]`);
    if (target) jumpToElement(target);
  };
  const focusControlsIdle = focus && mode === 'read' && running && playerIdle;
  const addNote = () => { if (!noteText.trim()) return; setDoc(value => ({ ...value, notes: [...value.notes, { page: notePage, text: noteText.trim() }] })); setDirty(true); setNoteDialog(false); setNoteText(''); notify('Not eklendi. Kaydedilen PDF’nin sonundaki Notlar bölümünde yer alacak.'); };
  const pageJumpInput = (className) => <input className={`page-jump-input ${className}`} type="number" min={1} max={doc.pdf?.numPages} placeholder={currentPage} aria-label="Sayfaya git" title="Sayfa numarası yazıp Enter'a bas" onKeyDown={event => { if (event.key !== 'Enter') return; event.preventDefault(); const page = parseInt(event.currentTarget.value, 10); if (Number.isFinite(page)) { goToPage(page); event.currentTarget.value = ''; event.currentTarget.blur(); } }}/>;
  return <div className={`app ${focus ? 'focused' : ''} ${focusControlsIdle ? 'focus-controls-idle' : ''} ${settings && doc.type !== 'empty' ? 'has-settings' : ''} ${window.desktop?.platform === 'darwin' ? 'mac' : ''} ${window.desktop?.isMobile ? 'mobile' : ''}`} onPointerMoveCapture={wakeControls} onPointerDownCapture={wakeControls} onWheelCapture={wakeControls}>
    <header className="app-header">
      <div className="brand"><span className="brand-icon"><BookOpen size={23} strokeWidth={1.7}/></span><span>akış<span className="brand-dot">.</span></span></div>
      <div className="current-document"><FileText size={16}/><span>{doc.type === 'empty' ? 'Belge açılmadı' : doc.name}</span>{doc.type !== 'empty' && dirty && <span className="dirty-dot" title="Kaydedilmemiş değişiklikler"/>}</div>
      <div className="header-actions"><button className="button open-button" onClick={() => requestFile()} disabled={busy}><FolderOpen size={17}/><span>Dosya aç</span><kbd>{window.desktop?.platform === 'win32' ? 'Ctrl O' : '⌘ O'}</kbd></button><div className="save-wrapper"><button className="button primary save-button" onClick={() => setSaveMenu(!saveMenu)} disabled={busy || doc.type === 'empty'}><Download size={16}/><span>Kaydet</span><ChevronDown size={14}/></button>{saveMenu && doc.type !== 'empty' && <><button className="menu-dismiss" aria-label="Menüyü kapat" onClick={() => setSaveMenu(false)}/><div className="save-menu">{doc.type === 'pdf' && <button onClick={() => persist('original')}>PDF’yi {doc.notes.length ? 'notlarla ' : ''}kaydet</button>}<button onClick={() => persist('txt')}>Metin dosyası olarak kaydet</button><button onClick={() => persist('pdf')}>Metni PDF olarak kaydet</button></div></>}</div></div>
    </header>
      {doc.type !== 'empty' && <div className="workspace-toolbar"><div className="view-switch"><button className={mode === 'read' ? 'active' : ''} onClick={() => setMode('read')}><BookOpen size={16}/><span className="view-label">Okuma</span></button><button className={mode === 'edit' ? 'active' : ''} disabled={doc.type === 'pdf' && !doc.text.trim()} onClick={() => { flushReadingPosition(); setMode('edit'); }}><Pencil size={15}/><span className="view-label">{doc.type === 'pdf' ? 'Metni düzenle' : 'Düzenle'}</span></button></div><div className="toolbar-meta">{doc.type === 'pdf' ? <input className="page-jump-input" type="number" min={1} max={doc.pdf.numPages} placeholder={currentPage} aria-label="Sayfaya git" title="Sayfa numarası yazıp Enter'a bas" onKeyDown={event => { if (event.key !== 'Enter') return; event.preventDefault(); const page = parseInt(event.currentTarget.value, 10); if (Number.isFinite(page)) { goToPage(page); event.currentTarget.value = ''; event.currentTarget.blur(); } }}/> : null}{doc.type === 'pdf' ? ` / ${doc.pdf.numPages} sayfa` : `${count.toLocaleString('tr-TR')} kelime`}<span>·</span>{chapters.length > 0 && <><span className="chapter-count">{chapters.length} bölüm</span><span className="chapter-count-sep">·</span></>}yaklaşık {remainingMinutes} dk</div><div className="toolbar-actions">{chapters.length > 0 && <select className="chapter-select" title="Bölüme git" aria-label="Bölüme git" key={`chapters-${doc.type}`} value={doc.type === 'pdf' ? currentChapter : undefined} defaultValue={doc.type === 'pdf' ? undefined : ''} onChange={event => { const chapter = chapters[Number(event.currentTarget.value)]; if (chapter) goToChapter(chapter); event.currentTarget.blur(); }}><option value="" disabled>Bölüm seç</option>{chapters.map((chapter, index) => <option key={index} value={String(index)}>{(chapter.depth ? '— '.repeat(Math.min(chapter.depth, 3)) : '') + (chapter.title.length > 70 ? `${chapter.title.slice(0, 67)}…` : chapter.title)}</option>)}</select>}{doc.type === 'pdf' && <button className="text-button" disabled={busy || doc.isEncrypted} title={doc.isEncrypted ? 'Şifreli PDF’ye not eklenemiyor.' : undefined} onClick={() => { setNotePage(currentPage); setNoteDialog(true); setRunning(false); }}><StickyNote size={16}/><span className="text-button-label">Not ekle</span>{doc.notes.length > 0 && <span className="count-badge">{doc.notes.length}</span>}</button>}{iconButton(<Focus size={18}/>, { title: 'Odak modu (F)', 'aria-label': 'Odak modu', onClick: () => setFocus(!focus), className: `icon-button ${focus ? 'selected' : ''}` })}<button className={`button settings-button ${settings ? 'selected' : ''}`} onClick={() => setSettings(!settings)}><SlidersHorizontal size={16}/><span>Görünüm</span></button></div></div>}
    <main className="workspace">
      <section className="reader-area"><div className="reading-viewport" ref={viewport} onScroll={onScroll} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); const file = event.dataTransfer.files[0]; if (file) requestFile(file); }}>
        {doc.type === 'empty' ? <div className="empty-state"><span className="empty-state-icon"><BookOpen size={28}/></span><span className="empty-state-eyebrow">OKUMAYA HAZIR</span><h1>Bir belge aç</h1><p>{window.desktop?.isMobile ? 'PDF, TXT veya Markdown dosyanı telefonundan seç.' : 'PDF, TXT veya Markdown dosyanı seç. Dosyayı pencereye sürükleyerek de açabilirsin.'}</p><button className="button primary empty-state-open" onClick={() => requestFile()} disabled={busy}><FolderOpen size={17}/><span>Dosya aç</span><kbd>{window.desktop?.platform === 'win32' ? 'Ctrl O' : '⌘ O'}</kbd></button><span className="empty-state-hint">Son açtığın belge, bir sonraki açılışta kaldığın yerden gelir.</span></div> : mode === 'edit' ? <div className="editor-card"><div className="editor-heading"><Pencil size={16}/><span>Metin düzenleyici</span><span className="editor-state">{dirty ? 'Kaydedilmemiş değişiklikler' : 'Düzenlemeye hazır'}</span></div>{doc.type === 'pdf' && <div className="edit-notice">Çıkarılan metni düzenliyorsun. PDF olarak kaydedildiğinde yeni bir sayfa düzeni oluşturulur; özgün PDF ayrıca korunur.</div>}<textarea disabled={busy} aria-label="Belge metni" className="text-editor" spellCheck={false} value={doc.text} onChange={event => { setDoc(value => ({ ...value, text: event.target.value })); setDirty(true); }} style={{ fontSize, fontFamily: fontStack(font) }}/></div> : doc.type === 'pdf' ? <div ref={article} className="pdf-stack" style={{ width: `calc(min(640px, 100%) * ${zoom / 100})` }}>{Array.from({ length: doc.pdf.numPages }, (_, i) => <PdfPage key={`${doc.name}-${i}`} pdf={doc.pdf} number={i + 1} initialRatio={doc.pageRatios?.[i]}/>)}</div> : <article ref={article} className="reading-paper" style={{ '--reading-size': `${fontSize}px`, '--reading-font': fontStack(font), zoom: zoom / 100 }}><div className="document-eyebrow"><span>OKUMA ALANI</span><span>{doc.name.endsWith('.md') ? 'MD' : 'TXT'}</span></div><h1 data-reading-block="0">{hasTitle ? first.replace(/^#+\s*/, '') : baseName(doc.name)}</h1>{readingBlocks.map((paragraph, i) => paragraph.startsWith('#') ? <h2 data-reading-block={i + 1} key={i}>{paragraph.replace(/^#+\s*/, '')}</h2> : <p data-reading-block={i + 1} key={i}>{paragraph}</p>)}<div className="document-end"><span/> <BookOpen size={19}/> <span/></div></article>}
      </div>
      {mode === 'read' && doc.type !== 'empty' && <aside className={`speed-rail ${running && playerIdle ? 'is-idle' : ''}`} aria-label="Hız kontrolü" onPointerEnter={wakeControls} onPointerMove={wakeControls} onPointerLeave={wakeControls} onPointerDown={wakeControls} onFocus={wakeControls}><div className="speed-rail-value"><strong>{speed}</strong><span>kelime/dk</span></div><input className="speed-rail-slider" aria-label="Hız sürgüsü" aria-valuetext={`${speed} kelime/dakika`} type="range" min="60" max="450" step="5" value={speed} disabled={busy} onChange={event => { setSpeed(clampSpeed(event.target.value)); lastAdapt.current = null; wakeControls(); }} style={{ '--range-progress': `${(speed - 60) / 390 * 100}%` }}/><span className="speed-rail-hint">Hız</span></aside>}
      {doc.type !== 'empty' && <div className="reader-footer"><span className="footer-status">{doc.type === 'pdf' && mode === 'read' ? <><span className="footer-page-text">Sayfa {currentPage} / {doc.pdf.numPages}</span><span className="footer-page-jump">Sayfa {pageJumpInput('footer-page-input')} / {doc.pdf.numPages}</span></> : 'Kendi ritminde oku.'}{mode === 'read' && ` · %${Math.round(zoom)}`}</span><div className="reading-progress"><div className="progress-track"><span style={{ width: `${progress}%` }}/></div><span>%{progress}</span></div></div>}</section>
      {settings && doc.type !== 'empty' && <aside className="settings-panel"><div className="panel-header"><div><span className="overline">SANA GÖRE</span><h2>Okuma ayarları</h2></div>{iconButton(<X size={17}/>, { 'aria-label': 'Ayarları kapat', onClick: () => setSettings(false) })}</div><section className="setting-group"><label>Tema</label><div className="theme-options">{themes.map(({ id, name, icon: Icon }) => <button key={id} className={`theme-option ${theme === id ? 'active' : ''}`} onClick={() => setTheme(id)} aria-pressed={theme === id}><span className={`theme-preview ${id}`}><span>Aa</span>{theme === id && <i><Check size={11}/></i>}</span><span>{name}</span></button>)}</div></section><section className="setting-group"><label>{doc.type === 'pdf' && mode === 'read' ? 'Sayfa yakınlaştırma' : 'Yazı boyutu'}<span>{doc.type === 'pdf' && mode === 'read' ? `%${Math.round(zoom)}` : `${fontSize} px`}</span></label><div className="size-control"><button aria-label="Küçült" onClick={() => doc.type === 'pdf' && mode === 'read' ? (zoomProgressRef.current = viewportAnchor(viewport.current), preZoomWordsRef.current = countVisibleWords(), changeZoom(value => clampZoom(value - 10))) : (zoomProgressRef.current = viewportAnchor(viewport.current), preFontWordsRef.current = countVisibleWords(), setFontSize(Math.max(16, fontSize - 1)))}><Minus size={17}/></button><span>{doc.type === 'pdf' && mode === 'read' ? `${Math.round(zoom)}%` : <><span className="small-a">A</span><span className="big-a">A</span></>}</span><button aria-label="Büyüt" onClick={() => doc.type === 'pdf' && mode === 'read' ? (zoomProgressRef.current = viewportAnchor(viewport.current), preZoomWordsRef.current = countVisibleWords(), changeZoom(value => clampZoom(value + 10))) : (zoomProgressRef.current = viewportAnchor(viewport.current), preFontWordsRef.current = countVisibleWords(), setFontSize(Math.min(32, fontSize + 1)))}><Plus size={17}/></button></div>{(doc.type !== 'pdf' || mode === 'edit') && <><label className="font-label" htmlFor="reading-font">Yazı tipi</label><div className="font-select-wrap"><select id="reading-font" className="font-select" value={font} onChange={event => setFont(normalizeFont(event.target.value))} style={{ fontFamily: fontStack(font) }}>{FONTS.map(option => <option key={option.id} value={option.id}>{option.label} · {option.name}</option>)}</select><ChevronDown size={16} aria-hidden="true"/></div></>}</section><section className="setting-group scroll-settings"><label>Otomatik kaydırma<span className="tiny-icon"><Sparkles size={15}/></span></label><div className="speed-value"><strong>{speed}</strong><span>kelime / dakika</span></div><input aria-label="Okuma hızı" type="range" min="60" max="450" step="5" value={speed} onChange={event => { setSpeed(clampSpeed(event.target.value)); lastAdapt.current = null; wakeControls(); }} style={{ '--range-progress': `${(speed - 60) / 390 * 100}%` }}/><div className="range-labels"><span>Yavaş</span><span>Hızlı</span></div><div className="adaptive-toggle"><div><span>Hızıma uyum sağla</span><small>Yalnızca yön tuşlarıyla değişir.</small></div><button role="switch" aria-checked={adaptive} aria-label="Hızıma uyum sağla" className={`switch ${adaptive ? 'on' : ''}`} onClick={() => setAdaptive(!adaptive)}><span/></button></div><div className="adaptive-tip"><ArrowUp size={16}/><p>↑ yavaşlatır, ↓ hızlandırır. <strong>Fare ve trackpad kaydırması hızı değiştirmez.</strong></p></div></section><div className="keyboard-guide"><span>KÜÇÜK KISAYOLLAR</span><div><span>Başlat / duraklat</span><kbd>Boşluk</kbd></div><div><span>Geri / ileri</span><span className="key-pair"><kbd>↑</kbd><kbd>↓</kbd></span></div><div><span>Odak modu</span><kbd>F</kbd></div><div><span>Yakınlaştır / uzaklaştır</span><span className="key-pair"><kbd>+</kbd><kbd>−</kbd></span></div></div><div className="local-note"><Monitor size={15}/><span>Dosyaların bu cihazda kalır.</span></div></aside>}
    </main>
    {doc.type !== 'empty' && mode === 'read' && <div className={`player ${running && playerIdle ? 'is-idle' : ''}`} onPointerEnter={wakeControls} onPointerMove={wakeControls} onPointerLeave={wakeControls} onPointerDown={wakeControls} onFocus={wakeControls}><button className={`play-button ${running ? 'playing' : ''}`} aria-label={running ? 'Duraklat' : 'Otomatik kaydırmayı başlat'} onClick={togglePlay} disabled={busy || mode === 'edit'}>{running ? <Pause size={18} fill="currentColor"/> : <Play size={18} fill="currentColor"/>}</button><div className="player-title"><strong>{running ? 'Akış devam ediyor' : 'Otomatik kaydırma'}</strong><span>{running ? 'Ritmine ayak uyduruyor.' : 'Arkana yaslan, okumaya devam et.'}</span></div><span className="player-divider"/><span className="player-speed">{speed}<small>kelime/dk</small></span>{adaptive && <span className="adaptive-badge"><Sparkles size={13}/>Uyarlanabilir</span>}</div>}
    {focus && doc.type !== 'empty' && <button className="exit-focus button" onClick={() => setFocus(false)}><Focus size={17}/>Odak modundan çık</button>}
    {toast && <div className="toast" role="status"><Check size={17}/><span>{toast}</span>{iconButton(<X size={15}/>, { 'aria-label': 'Bildirimi kapat', onClick: () => setToast('') })}</div>}
    {busy && <div className="busy-indicator" role="status">Belge hazırlanıyor…</div>}
    {showUnsaved && <div className="modal-backdrop"><div className="modal" role="dialog" aria-modal="true" aria-labelledby="unsaved-title"><span className="modal-icon"><FileText size={24}/></span><h2 id="unsaved-title">Değişikliklerin kaydedilmedi</h2><p>{pendingFile === 'exit' ? 'Uygulamadan çıkmadan önce metnini veya notlarını kaydedebilirsin.' : 'Başka bir belge açmadan önce metnini veya notlarını kaydedebilirsin.'}</p><div className="modal-actions"><button className="button" onClick={() => { setShowUnsaved(false); setPendingFile(null); }}>Vazgeç</button><button className="button" onClick={() => resolveUnsaved(false)}>{pendingFile === 'exit' ? 'Kaydetmeden çık' : 'Kaydetmeden aç'}</button><button className="button primary" onClick={() => resolveUnsaved(true)} disabled={busy}>{pendingFile === 'exit' ? 'Kaydet ve çık' : 'Kaydet ve aç'}</button></div></div></div>}
    {noteDialog && <div className="modal-backdrop"><div className="modal note-modal" role="dialog" aria-modal="true" aria-labelledby="note-title"><div className="note-heading"><h2 id="note-title">PDF’ye not ekle</h2>{iconButton(<X size={18}/>, { 'aria-label': 'Not penceresini kapat', onClick: () => setNoteDialog(false) })}</div><p>Notlar PDF’nin sonuna eklenir; özgün sayfalar korunur.</p><label>İlgili sayfa<select value={notePage} onChange={event => setNotePage(Number(event.target.value))}>{Array.from({ length: doc.pdf.numPages }, (_, i) => <option key={i} value={i + 1}>Sayfa {i + 1}</option>)}</select></label><textarea autoFocus aria-label="Not metni" placeholder="Aklında kalan bir düşünce…" value={noteText} onChange={event => setNoteText(event.target.value)}/>{doc.notes.length > 0 && <div className="existing-notes">{doc.notes.map((note, i) => <div key={i}><span><strong>Sayfa {note.page}</strong> {note.text}</span><button className="icon-button" aria-label={`${i + 1}. notu sil`} onClick={() => { setDoc(value => ({ ...value, notes: value.notes.filter((_, j) => j !== i) })); setDirty(true); }}><X size={14}/></button></div>)}</div>}<button className="button primary full-width" disabled={!noteText.trim()} onClick={addNote}>Notu ekle</button></div></div>}
    <input hidden ref={input} type="file" accept=".pdf,.txt,.md,.text" onChange={async event => { const file = event.target.files[0]; if (file) { const name = file.name; const bytes = new Uint8Array(await file.arrayBuffer()); requestFile({ name, bytes }); } event.target.value = ''; }}/>
    {debugOverlay && debugStats && <div style={{ position: 'fixed', bottom: 60, left: 16, background: 'rgba(0,0,0,0.82)', color: '#e0e0e0', fontFamily: 'monospace', fontSize: 12, padding: '10px 14px', borderRadius: 8, zIndex: 9999, lineHeight: 1.8, pointerEvents: 'none' }}>
      <div style={{ color: '#7dd3fc', fontWeight: 'bold', marginBottom: 4 }}>WPM DEBUG — Ctrl+D to close</div>
      <div>speed setting: <b style={{color:'#fde68a'}}>{speed} wpm</b></div>
      <div>px/sec: <b style={{color:'#fde68a'}}>{debugStats.pixelsPerSec}</b></div>
      <div>words in viewport: <b style={{color:'#fde68a'}}>{debugStats.wordsInViewport}</b></div>
      <div>word count: <b>{debugStats.wordCount}</b></div>
      <div>content height: <b>{debugStats.contentHeight}px</b></div>
      <div>viewport height: <b>{debugStats.viewportHeight}px</b></div>
      <div>zoom: <b>{debugStats.zoom}%</b>  font: <b>{debugStats.fontSize}px</b></div>
    </div>}
  </div>;
}

createRoot(document.getElementById('root')).render(<App/>);
