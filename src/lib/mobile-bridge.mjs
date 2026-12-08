import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { StatusBar } from '@capacitor/status-bar';
import {
  deleteDocumentRecord,
  readDocumentRecord,
  readReadingPosition,
  saveDocumentRecord,
  saveReadingPosition,
} from './mobile-store.mjs';

// The renderer only needs a handful of native capabilities. On Android the
// Capacitor shell provides them through the same `window.desktop` contract the
// Electron preload uses, so the React app stays platform-agnostic.
const SUPPORTED_EXTENSIONS = ['pdf', 'txt', 'md', 'text'];
const MAX_DOCUMENT_BYTES = 100 * 1024 * 1024;
const MAX_SHARE_BYTES = 60 * 1024 * 1024;

const extensionOf = (name) => String(name || '').split('.').pop().toLowerCase();

function newToken() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
    const value = Math.floor(Math.random() * 16);
    return (character === 'x' ? value : (value & 0x3) | 0x8).toString(16);
  });
}

function toBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

function safeFileName(name) {
  const cleaned = String(name || 'belge').replace(/[\\/:*?"<>|]/gu, '-').trim();
  return cleaned || 'belge';
}

// Android's document picker is exposed to the WebView as a regular file input.
// The `cancel` event is not available on every WebView yet, so a focus fallback
// resolves the promise when the user backs out without choosing a file.
function pickFile() {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.pdf,.txt,.md,.text,application/pdf,text/plain,text/markdown';
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    input.style.opacity = '0';
    let settled = false;
    let focusTimer = null;

    const finish = async (file) => {
      if (settled) return;
      settled = true;
      clearTimeout(focusTimer);
      window.removeEventListener('focus', onFocus);
      try {
        const bytes = file ? new Uint8Array(await file.arrayBuffer()) : null;
        input.remove();
        resolve(file ? { name: file.name, bytes } : null);
      } catch (error) {
        input.remove();
        reject(error);
      }
    };
    const onFocus = () => {
      focusTimer = setTimeout(() => {
        if (!settled && !input.files?.length) finish(null);
      }, 800);
    };

    input.addEventListener('change', () => finish(input.files?.[0] || null));
    input.addEventListener('cancel', () => finish(null));
    window.addEventListener('focus', onFocus);
    document.body.appendChild(input);
    input.click();
  });
}

export function installMobileBridge() {
  if (window.desktop || !Capacitor.isNativePlatform()) return false;

  let pendingToken = null;
  let pendingDocument = null;
  let activeToken = null;

  const saveDocument = async (data) => {
    if (!data || typeof data.name !== 'string' || !['pdf', 'txt', 'md'].includes(data.extension)) {
      throw new Error('Geçersiz dosya.');
    }
    const bytes = new Uint8Array(data.bytes ?? []);
    if (!bytes.length) throw new Error('Belge kaydedilemedi.');
    if (bytes.length > MAX_SHARE_BYTES) throw new Error('Bu belgeyi telefonda paylaşmak için belge çok büyük. Metin olarak kaydetmeyi dene.');
    const name = safeFileName(data.name);
    const path = `akis-${Date.now()}-${name}`;
    const { uri } = await Filesystem.writeFile({
      path,
      data: toBase64(bytes),
      directory: Directory.Cache,
    });
    try {
      await Share.share({ title: name, dialogTitle: 'Belgeyi kaydet', files: [uri] });
      return { name };
    } catch (error) {
      if (/cancel/iu.test(error?.message || '')) return null;
      throw error;
    }
  };

  const bridge = {
    isMobile: true,
    platform: 'android',
    openDocument: async () => {
      const picked = await pickFile();
      if (!picked) return null;
      const { name, bytes } = picked;
      const extension = extensionOf(name);
      if (!SUPPORTED_EXTENSIONS.includes(extension)) throw new Error('PDF, TXT veya Markdown dosyası seç.');
      if (bytes.length > MAX_DOCUMENT_BYTES) throw new Error('En fazla 100 MB büyüklüğünde belge açabilirsin.');
      const token = newToken();
      pendingToken = token;
      pendingDocument = { name, bytes };
      return { token, name, bytes };
    },
    restoreDocument: async () => {
      let record;
      try { record = await readDocumentRecord(); } catch { return null; }
      if (!record?.bytes?.length) return null;
      const token = newToken();
      pendingToken = token;
      pendingDocument = { name: record.name, bytes: record.bytes, restored: true };
      let position = null;
      try { position = await readReadingPosition(); } catch { /* Start from the beginning. */ }
      return { token, name: record.name, bytes: record.bytes, position };
    },
    confirmDocument: async (token) => {
      if (token !== pendingToken || !pendingDocument) return false;
      const document = pendingDocument;
      activeToken = token;
      pendingToken = null;
      pendingDocument = null;
      if (document.restored) return true;
      try {
        await saveDocumentRecord(document);
      } catch (error) {
        console.warn('Belge sonraki açılış için saklanamadı.', error);
      }
      return true;
    },
    discardDocument: async (token, options = {}) => {
      if (token && token !== pendingToken && token !== activeToken) return false;
      if (token === pendingToken) {
        pendingToken = null;
        pendingDocument = null;
        return true;
      }
      if (options.forget !== false) {
        activeToken = null;
        try { await deleteDocumentRecord(); } catch { /* Already gone. */ }
      }
      return true;
    },
    updateDocumentPosition: (token, position) => {
      if (token !== activeToken || !position) return;
      saveReadingPosition(position).catch(() => { /* Keep reading even if storage is full. */ });
    },
    flushDocumentPosition: (token, position) => {
      if (token !== activeToken || !position) return;
      saveReadingPosition(position).catch(() => { /* Best effort while the app is closing. */ });
    },
    saveDocument,
    setDirty: () => {},
    setFullScreen: (value) => {
      const action = value ? StatusBar.hide() : StatusBar.show();
      action.catch(() => { /* Fullscreen is cosmetic. */ });
    },
    onAction: () => () => {},
    exitApp: () => { App.exitApp(); },
  };

  window.desktop = bridge;
  App.addListener('backButton', () => window.dispatchEvent(new Event('akis:back')));
  return true;
}
