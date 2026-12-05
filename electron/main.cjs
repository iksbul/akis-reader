const { app, BrowserWindow, ipcMain, dialog, Menu } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const {
  ResumeStateStore,
  STATE_VERSION,
  fingerprintFromStat,
  fingerprintsEqual,
  normalizePosition,
} = require('./resume-state.cjs');
const { DOCUMENT_CHANGED, documentError, isStaleResumeError } = require('./resume-errors.cjs');

const MAX_DOCUMENT_BYTES = 100 * 1024 * 1024;
const MAX_SAVE_BYTES = 200 * 1024 * 1024;
const SUPPORTED_EXTENSIONS = new Set(['pdf', 'txt', 'md', 'text']);
let window;
let dirty = false;
let allowClose = false;
let resumeStore;
let activeDocument = null;
const pendingDocuments = new Map();
const development = process.argv.includes('--dev');
const validSender = (event) => event.sender === window?.webContents && event.senderFrame === window.webContents.mainFrame;
app.setName('Akış');

function assertValidSender(event) {
  if (!validSender(event)) throw new Error('Geçersiz pencere.');
}

function validToken(token) {
  return typeof token === 'string'
    && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(token);
}

function storedState(document) {
  return {
    version: STATE_VERSION,
    path: document.filePath,
    fingerprint: document.fingerprint,
    position: document.position,
  };
}

function sameStoredDocument(left, right) {
  return Boolean(left && right && left.path === right.path
    && fingerprintsEqual(left.fingerprint, right.fingerprint));
}

async function readDocument(filePath) {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath)) throw documentError('Geçersiz dosya yolu.');
  const extension = path.extname(filePath).slice(1).toLowerCase();
  if (!SUPPORTED_EXTENSIONS.has(extension)) throw documentError('PDF, TXT veya Markdown dosyası seç.');
  const before = await fs.stat(filePath);
  if (!before.isFile()) throw documentError('Seçilen öğe bir dosya değil.');
  if (before.size > MAX_DOCUMENT_BYTES) throw documentError('En fazla 100 MB büyüklüğünde belge açabilirsin.');
  const bytes = new Uint8Array(await fs.readFile(filePath));
  const after = await fs.stat(filePath);
  const beforeFingerprint = fingerprintFromStat(before);
  const fingerprint = fingerprintFromStat(after);
  if (!fingerprintsEqual(beforeFingerprint, fingerprint) || bytes.byteLength !== fingerprint.size) {
    throw documentError('Dosya okunurken değişti. Birkaç saniye sonra tekrar dene.', DOCUMENT_CHANGED);
  }
  return { filePath, name: path.basename(filePath), bytes, fingerprint };
}

async function pathsReferToSameFile(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  if (path.resolve(left) === path.resolve(right)) return true;
  try {
    const [leftStat, rightStat, leftRealPath, rightRealPath] = await Promise.all([
      fs.stat(left), fs.stat(right), fs.realpath(left), fs.realpath(right),
    ]);
    return leftRealPath === rightRealPath
      || (leftStat.dev === rightStat.dev && leftStat.ino === rightStat.ino);
  } catch { return false; }
}

function issueDocument(document, { position = null, restoreState = null } = {}) {
  pendingDocuments.clear();
  const token = randomUUID();
  pendingDocuments.set(token, {
    filePath: document.filePath,
    fingerprint: document.fingerprint,
    position,
    restoreState,
  });
  return { token, name: document.name, bytes: document.bytes, position };
}

function flushResumeState() {
  try { resumeStore?.flushSync(); } catch (error) {
    console.error('Son okuma konumu yazılamadı.', error);
  }
}

function updateActiveDocumentPosition(token, value) {
  if (!validToken(token) || token !== activeDocument?.token) return false;
  let position;
  try { position = normalizePosition(value); } catch { return false; }
  activeDocument.position = position;
  return true;
}

async function clearResumeState() {
  if (!resumeStore) return;
  try { await resumeStore.clear(); } catch (error) {
    console.error('Son belge kaydı temizlenemedi.', error);
  }
}

function createWindow() {
  pendingDocuments.clear();
  activeDocument = null;
  window = new BrowserWindow({
    width: 1380, height: 920, minWidth: 820, minHeight: 620,
    title: 'Akış', backgroundColor: '#f4f5f7',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 20, y: 24 },
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  if (development) window.loadURL('http://127.0.0.1:5173');
  else window.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.on('close', (event) => {
    flushResumeState();
    if (!dirty || allowClose) return;
    event.preventDefault();
    dialog.showMessageBox(window, {
      type: 'question', title: 'Kaydedilmemiş değişiklikler',
      message: 'Değişiklikleri kaydetmeden çıkılsın mı?',
      detail: 'Metnini veya PDF notlarını kaydetmek için Vazgeç’i seç ve Kaydet düğmesini kullan.',
      buttons: ['Vazgeç', 'Kaydetmeden çık'], defaultId: 0, cancelId: 0
    }).then(({ response }) => { if (response === 1) { allowClose = true; window.close(); } });
  });
  window.on('closed', () => {
    pendingDocuments.clear();
    activeDocument = null;
    window = null;
  });
  const action = (name) => () => window.webContents.send('menu:action', name);
  if (process.platform === 'darwin') Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Akış', submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'hide' }, { role: 'quit' }] },
    { label: 'Dosya', submenu: [{ label: 'Dosya aç…', accelerator: 'CmdOrCtrl+O', click: action('open') }, { label: 'Kaydet…', accelerator: 'CmdOrCtrl+S', click: action('save') }] },
    { label: 'Düzen', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] }
  ]));
  else Menu.setApplicationMenu(null);
}
ipcMain.handle('document:open', async (event) => {
  assertValidSender(event);
  const result = await dialog.showOpenDialog(window, { title: 'Belge aç', properties: ['openFile'], filters: [{ name: 'PDF ve metin dosyaları', extensions: ['pdf', 'txt', 'md', 'text'] }] });
  if (result.canceled) return null;
  return issueDocument(await readDocument(result.filePaths[0]));
});
ipcMain.handle('document:open-dropped', async (event, filePath) => {
  assertValidSender(event);
  return issueDocument(await readDocument(filePath));
});
ipcMain.handle('document:restore', async (event) => {
  assertValidSender(event);
  const saved = resumeStore?.current();
  if (!saved) return null;
  try {
    const document = await readDocument(saved.path);
    const position = fingerprintsEqual(document.fingerprint, saved.fingerprint) ? saved.position : null;
    return issueDocument(document, { position, restoreState: saved });
  } catch (error) {
    pendingDocuments.clear();
    activeDocument = null;
    if (isStaleResumeError(error)) {
      await clearResumeState();
    } else {
      console.error('Son belge geri yüklenemedi; kayıt korundu.', error);
    }
    return null;
  }
});
ipcMain.handle('document:confirm', async (event, token) => {
  assertValidSender(event);
  if (!validToken(token)) throw new Error('Geçersiz belge kimliği.');
  const candidate = pendingDocuments.get(token);
  if (!candidate) return false;
  pendingDocuments.clear();
  activeDocument = { token, ...candidate, restoreState: undefined };
  await resumeStore.replace(storedState(activeDocument));
  return true;
});
ipcMain.handle('document:discard', async (event, token, forget = true) => {
  assertValidSender(event);
  if (!validToken(token)) throw new Error('Geçersiz belge kimliği.');
  const candidate = pendingDocuments.get(token);
  if (!candidate) return false;
  pendingDocuments.delete(token);
  if (forget && candidate.restoreState && sameStoredDocument(resumeStore.current(), candidate.restoreState)) {
    activeDocument = null;
    await clearResumeState();
  }
  return true;
});
ipcMain.handle('document:save', async (event, data) => {
  assertValidSender(event);
  if (!data || typeof data.name !== 'string' || !['pdf', 'txt', 'md'].includes(data.extension)) throw new Error('Geçersiz dosya.');
  const raw = data.bytes;
  const length = raw?.byteLength ?? raw?.length;
  if (!Number.isInteger(length) || length < 0) throw new Error('Geçersiz dosya.');
  if (length > MAX_SAVE_BYTES) throw new Error('Belge kaydetmek için çok büyük.');
  const bytes = new Uint8Array(raw);
  const result = await dialog.showSaveDialog(window, { title: 'Belgeyi kaydet', defaultPath: path.basename(data.name), filters: [{ name: data.extension.toUpperCase(), extensions: [data.extension] }] });
  if (result.canceled) return null;
  await fs.writeFile(result.filePath, bytes);
  if (activeDocument && await pathsReferToSameFile(result.filePath, activeDocument.filePath)) {
    try {
      activeDocument.fingerprint = fingerprintFromStat(await fs.stat(activeDocument.filePath));
      await resumeStore.replace(storedState(activeDocument));
    } catch (error) {
      console.error('Kaydedilen belgenin son okuma konumu güncellenemedi.', error);
    }
  }
  return { name: path.basename(result.filePath) };
});
ipcMain.on('document:update-position', (event, token, value) => {
  if (!validSender(event) || !updateActiveDocumentPosition(token, value)) return;
  resumeStore.replace(storedState(activeDocument)).catch((error) => {
    console.error('Son okuma konumu yazılamadı.', error);
  });
});
ipcMain.on('document:flush-position', (event, token, value) => {
  event.returnValue = false;
  if (!validSender(event) || !updateActiveDocumentPosition(token, value)) return;
  try {
    resumeStore.replace(storedState(activeDocument)).catch((error) => {
      console.error('Son okuma konumu yazılamadı.', error);
    });
    resumeStore.flushSync();
    event.returnValue = true;
  } catch (error) {
    console.error('Son okuma konumu yazılamadı.', error);
  }
});
ipcMain.on('document:dirty', (event, value) => { if (validSender(event)) { dirty = Boolean(value); window.setDocumentEdited(dirty); } });
ipcMain.on('window:set-fullscreen', (event, value) => { if (validSender(event)) window.setFullScreen(Boolean(value)); });
app.whenReady().then(async () => {
  resumeStore = new ResumeStateStore(path.join(app.getPath('userData'), 'akis', 'resume-state.json'));
  try { await resumeStore.load(); } catch (error) {
    console.error('Son belge kaydı okunamadı.', error);
  }
  createWindow();
});
app.on('before-quit', flushResumeState);
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) { dirty = false; allowClose = false; createWindow(); } });
