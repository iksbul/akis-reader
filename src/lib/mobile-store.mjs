// The Android shell keeps the last opened document inside the WebView so it can
// be reopened without a lasting permission to the original file. Bytes live in
// IndexedDB; reading positions are small and stored separately.
const DB_NAME = 'akis-mobile';
const DB_VERSION = 1;
const DOCUMENTS = 'documents';
const POSITIONS = 'positions';
const LAST = 'last';

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Belge deposu bu cihazda kullanılamıyor.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(DOCUMENTS)) db.createObjectStore(DOCUMENTS);
      if (!db.objectStoreNames.contains(POSITIONS)) db.createObjectStore(POSITIONS);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transaction(db, storeName, mode, action) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const request = action(tx.objectStore(storeName));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function saveDocumentRecord({ name, bytes, resetPosition = true }) {
  if (!name || !(bytes instanceof Uint8Array)) throw new Error('Belge kaydedilemedi.');
  const db = await openDatabase();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction([DOCUMENTS, POSITIONS], 'readwrite');
      tx.objectStore(DOCUMENTS).put({ name, bytes, savedAt: Date.now() }, LAST);
      if (resetPosition) tx.objectStore(POSITIONS).delete(LAST);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function readDocumentRecord() {
  const db = await openDatabase();
  try {
    return await transaction(db, DOCUMENTS, 'readonly', (store) => store.get(LAST));
  } finally {
    db.close();
  }
}

export async function deleteDocumentRecord() {
  const db = await openDatabase();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction([DOCUMENTS, POSITIONS], 'readwrite');
      tx.objectStore(DOCUMENTS).delete(LAST);
      tx.objectStore(POSITIONS).delete(LAST);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function saveReadingPosition(position) {
  if (!position) return;
  const db = await openDatabase();
  try {
    await transaction(db, POSITIONS, 'readwrite', (store) => store.put(position, LAST));
  } finally {
    db.close();
  }
}

export async function readReadingPosition() {
  const db = await openDatabase();
  try {
    return await transaction(db, POSITIONS, 'readonly', (store) => store.get(LAST));
  } finally {
    db.close();
  }
}
