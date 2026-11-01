import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { access, mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const {
  ResumeStateStore,
  STATE_VERSION,
  fingerprintsEqual,
  normalizePosition,
  normalizeStoredState,
} = require('../electron/resume-state.cjs');

const documentPath = path.resolve('ornek.pdf');
const fingerprint = { size: 321, mtimeMs: 123456.75 };
const pdfPosition = { type: 'pdf', page: 7, pageOffset: 0.35, progress: 0.42, zoom: 120 };

function state(position = pdfPosition) {
  return { version: STATE_VERSION, path: documentPath, fingerprint, position };
}

async function temporaryStore(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'akis-resume-state-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return { directory, filePath: path.join(directory, 'akis', 'resume-state.json') };
}

test('PDF and text positions are bounded and unknown fields are stripped', () => {
  assert.deepEqual(normalizePosition({ ...pdfPosition, ignored: 'value' }), pdfPosition);
  assert.deepEqual(normalizePosition({
    type: 'text', block: 12, blockOffset: 0.8, progress: 0.5, zoom: 90, ignored: true,
  }), { type: 'text', block: 12, blockOffset: 0.8, progress: 0.5, zoom: 90 });
  assert.deepEqual(normalizePosition({ type: 'text', progress: 0, zoom: 100 }), {
    type: 'text', progress: 0, zoom: 100,
  });

  for (const invalid of [
    { ...pdfPosition, page: 0 },
    { ...pdfPosition, pageOffset: 1.01 },
    { ...pdfPosition, progress: Number.NaN },
    { ...pdfPosition, zoom: 201 },
    { type: 'text', block: 2, progress: 0.5, zoom: 100 },
    { type: 'text', block: 100001, blockOffset: 0, progress: 0.5, zoom: 100 },
  ]) assert.throws(() => normalizePosition(invalid), TypeError);
});

test('stored records require an absolute path and preserve only the schema', () => {
  assert.deepEqual(normalizeStoredState({ ...state(), ignored: true }), state());
  assert.throws(() => normalizeStoredState({ ...state(), path: 'relative.pdf' }), TypeError);
  assert.throws(() => normalizeStoredState({ ...state(), version: 2 }), TypeError);
  assert.throws(() => normalizeStoredState({ ...state(), fingerprint: { size: -1, mtimeMs: 1 } }), TypeError);
});

test('fingerprints compare size and modification time exactly', () => {
  assert.equal(fingerprintsEqual(fingerprint, { ...fingerprint }), true);
  assert.equal(fingerprintsEqual(fingerprint, { ...fingerprint, size: 322 }), false);
  assert.equal(fingerprintsEqual(fingerprint, { ...fingerprint, mtimeMs: 123457 }), false);
  assert.equal(fingerprintsEqual(fingerprint, null), false);
});

test('state writes atomically and survives a new store instance', async (t) => {
  const { directory, filePath } = await temporaryStore(t);
  const store = new ResumeStateStore(filePath);
  await store.replace(state());

  assert.deepEqual(JSON.parse(await readFile(filePath, 'utf8')), state());
  assert.deepEqual(await readdir(path.dirname(filePath)), ['resume-state.json']);

  const reloaded = new ResumeStateStore(filePath);
  assert.deepEqual(await reloaded.load(), state());
  assert.deepEqual(reloaded.current(), state());
  assert.ok(directory);
});

test('a synchronous close flush wins over queued stale writes', async (t) => {
  const { filePath } = await temporaryStore(t);
  const store = new ResumeStateStore(filePath);
  const first = store.replace(state({ ...pdfPosition, page: 2 }));
  const latestState = state({ ...pdfPosition, page: 9, progress: 0.75 });
  const latest = store.replace(latestState);

  store.flushSync();
  await Promise.all([first, latest]);
  assert.deepEqual(JSON.parse(await readFile(filePath, 'utf8')), latestState);
});

test('corrupt state is removed and clear removes a valid state', async (t) => {
  const { filePath } = await temporaryStore(t);
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, '{not-json', 'utf8');

  const store = new ResumeStateStore(filePath);
  assert.equal(await store.load(), null);
  await assert.rejects(access(filePath), { code: 'ENOENT' });

  await store.replace(state(null));
  await store.clear();
  await assert.rejects(access(filePath), { code: 'ENOENT' });
});
