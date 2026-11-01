const fs = require('node:fs');
const fsPromises = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const STATE_VERSION = 1;
const MAX_STATE_BYTES = 64 * 1024;
const MAX_PDF_PAGES = 1000;
const MAX_TEXT_BLOCKS = 100000;

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function numberInRange(value, minimum, maximum) {
  return typeof value === 'number' && Number.isFinite(value) && value >= minimum && value <= maximum;
}

function normalizePosition(value) {
  if (!isRecord(value) || !['pdf', 'text'].includes(value.type)) {
    throw new TypeError('Geçersiz okuma konumu.');
  }
  if (!numberInRange(value.zoom, 60, 200) || !numberInRange(value.progress, 0, 1)) {
    throw new TypeError('Geçersiz okuma konumu.');
  }

  if (value.type === 'pdf') {
    if (!Number.isInteger(value.page) || value.page < 1 || value.page > MAX_PDF_PAGES
      || !numberInRange(value.pageOffset, 0, 1)) {
      throw new TypeError('Geçersiz PDF okuma konumu.');
    }
    return {
      type: 'pdf',
      page: value.page,
      pageOffset: value.pageOffset,
      progress: value.progress,
      zoom: value.zoom,
    };
  }

  const hasBlock = value.block !== undefined || value.blockOffset !== undefined;
  if (hasBlock && (!Number.isInteger(value.block) || value.block < 0 || value.block > MAX_TEXT_BLOCKS
    || !numberInRange(value.blockOffset, 0, 1))) {
    throw new TypeError('Geçersiz metin okuma konumu.');
  }
  return {
    type: 'text',
    ...(hasBlock ? { block: value.block, blockOffset: value.blockOffset } : {}),
    progress: value.progress,
    zoom: value.zoom,
  };
}

function normalizeFingerprint(value) {
  if (!isRecord(value) || !Number.isInteger(value.size) || value.size < 0
    || !numberInRange(value.mtimeMs, 0, Number.MAX_SAFE_INTEGER)) {
    throw new TypeError('Geçersiz dosya kimliği.');
  }
  return { size: value.size, mtimeMs: value.mtimeMs };
}

function fingerprintFromStat(stat) {
  return normalizeFingerprint({ size: stat.size, mtimeMs: stat.mtimeMs });
}

function fingerprintsEqual(left, right) {
  try {
    const a = normalizeFingerprint(left);
    const b = normalizeFingerprint(right);
    return a.size === b.size && a.mtimeMs === b.mtimeMs;
  } catch {
    return false;
  }
}

function normalizeStoredState(value) {
  if (!isRecord(value) || value.version !== STATE_VERSION
    || typeof value.path !== 'string' || !value.path || value.path.length > 32768
    || !path.isAbsolute(value.path)) {
    throw new TypeError('Geçersiz son belge kaydı.');
  }
  return {
    version: STATE_VERSION,
    path: value.path,
    fingerprint: normalizeFingerprint(value.fingerprint),
    position: value.position === null ? null : normalizePosition(value.position),
  };
}

function copyState(value) {
  return value === null ? null : JSON.parse(JSON.stringify(value));
}

class ResumeStateStore {
  constructor(filePath) {
    if (typeof filePath !== 'string' || !path.isAbsolute(filePath)) {
      throw new TypeError('Durum dosyası yolu mutlak olmalı.');
    }
    this.filePath = filePath;
    this.state = null;
    this.generation = 0;
    this.writtenGeneration = 0;
    this.queue = Promise.resolve();
  }

  current() {
    return copyState(this.state);
  }

  async load() {
    try {
      const stat = await fsPromises.stat(this.filePath);
      if (!stat.isFile() || stat.size > MAX_STATE_BYTES) throw new Error('Geçersiz durum dosyası.');
      const parsed = JSON.parse(await fsPromises.readFile(this.filePath, 'utf8'));
      this.state = normalizeStoredState(parsed);
      return this.current();
    } catch (error) {
      this.state = null;
      if (error?.code !== 'ENOENT') {
        try { await fsPromises.unlink(this.filePath); } catch (unlinkError) {
          if (unlinkError?.code !== 'ENOENT') throw unlinkError;
        }
      }
      return null;
    }
  }

  replace(value) {
    return this.#schedule(normalizeStoredState(value));
  }

  clear() {
    return this.#schedule(null);
  }

  flush() {
    return this.queue;
  }

  flushSync() {
    if (this.writtenGeneration >= this.generation) return;
    const snapshot = this.state === null ? null : `${JSON.stringify(this.state)}\n`;
    this.#commitSync(snapshot, this.generation);
  }

  #schedule(value) {
    this.state = copyState(value);
    const generation = ++this.generation;
    const snapshot = value === null ? null : `${JSON.stringify(value)}\n`;
    this.queue = this.queue.catch(() => {}).then(() => this.#commit(snapshot, generation));
    return this.queue;
  }

  async #commit(snapshot, generation) {
    if (generation !== this.generation || generation <= this.writtenGeneration) return;
    await fsPromises.mkdir(path.dirname(this.filePath), { recursive: true, mode: 0o700 });
    if (snapshot === null) {
      if (generation !== this.generation || generation <= this.writtenGeneration) return;
      try { fs.unlinkSync(this.filePath); } catch (error) {
        if (error?.code !== 'ENOENT') throw error;
      }
      this.writtenGeneration = generation;
      return;
    }

    const temporaryPath = `${this.filePath}.${process.pid}.${generation}.${randomUUID()}.tmp`;
    try {
      await fsPromises.writeFile(temporaryPath, snapshot, { encoding: 'utf8', mode: 0o600 });
      if (generation !== this.generation || generation <= this.writtenGeneration) {
        await fsPromises.unlink(temporaryPath).catch(() => {});
        return;
      }
      fs.renameSync(temporaryPath, this.filePath);
      this.writtenGeneration = generation;
    } catch (error) {
      try { fs.unlinkSync(temporaryPath); } catch { /* Best-effort cleanup. */ }
      throw error;
    }
  }

  #commitSync(snapshot, generation) {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true, mode: 0o700 });
    if (snapshot === null) {
      try { fs.unlinkSync(this.filePath); } catch (error) {
        if (error?.code !== 'ENOENT') throw error;
      }
      this.writtenGeneration = generation;
      return;
    }

    const temporaryPath = `${this.filePath}.${process.pid}.${generation}.${randomUUID()}.tmp`;
    try {
      fs.writeFileSync(temporaryPath, snapshot, { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(temporaryPath, this.filePath);
      this.writtenGeneration = generation;
    } catch (error) {
      try { fs.unlinkSync(temporaryPath); } catch { /* Best-effort cleanup. */ }
      throw error;
    }
  }
}

module.exports = {
  MAX_PDF_PAGES,
  MAX_TEXT_BLOCKS,
  ResumeStateStore,
  STATE_VERSION,
  fingerprintFromStat,
  fingerprintsEqual,
  normalizePosition,
  normalizeStoredState,
};
