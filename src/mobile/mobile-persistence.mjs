import { deleteDocumentRecord, readDocumentRecord, readReadingPosition, saveDocumentRecord, saveReadingPosition } from '../lib/mobile-store.mjs';

const BROWSER_KEY = 'akis.browser.last.v1';
const BROWSER_POS_KEY = 'akis.browser.last.position.v1';

export async function loadStoredDocument() {
  try {
    const record = await readDocumentRecord();
    if (record?.bytes?.length) return record;
  } catch {
    // fall through to localStorage
  }
  try {
    const raw = localStorage.getItem(BROWSER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.name || !Array.isArray(parsed?.bytes)) return null;
    return { name: parsed.name, bytes: new Uint8Array(parsed.bytes) };
  } catch {
    return null;
  }
}

export async function saveStoredDocument({ name, bytes }) {
  try {
    await saveDocumentRecord({ name, bytes, resetPosition: true });
    return;
  } catch {
    // Browser fallback.
  }
  try {
    // localStorage fallback only for small text docs; PDFs can be too big.
    if (bytes.length <= 2 * 1024 * 1024) {
      localStorage.setItem(BROWSER_KEY, JSON.stringify({ name, bytes: Array.from(bytes) }));
    }
  } catch {
    // ignore
  }
}

export async function loadStoredPosition() {
  try {
    const pos = await readReadingPosition();
    if (pos) return pos;
  } catch {
    // fall through
  }
  try {
    const raw = localStorage.getItem(BROWSER_POS_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function saveStoredPosition(position) {
  if (!position) return;
  try {
    await saveReadingPosition(position);
    return;
  } catch {
    // fall through
  }
  try { localStorage.setItem(BROWSER_POS_KEY, JSON.stringify(position)); } catch { /* ignore */ }
}

export async function clearStoredDocument() {
  try { await deleteDocumentRecord(); } catch { /* ignore */ }
  try { localStorage.removeItem(BROWSER_KEY); localStorage.removeItem(BROWSER_POS_KEY); } catch { /* ignore */ }
}
