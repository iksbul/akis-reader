import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  DOCUMENT_CHANGED,
  INVALID_DOCUMENT,
  documentError,
  isStaleResumeError,
} = require('../electron/resume-errors.cjs');

test('only permanently stale document targets clear the resume pointer', () => {
  for (const code of ['ENOENT', 'ENOTDIR', 'EINVAL', 'ENAMETOOLONG', INVALID_DOCUMENT]) {
    assert.equal(isStaleResumeError(Object.assign(new Error('x'), { code })), true, code);
  }
  assert.equal(isStaleResumeError(null), false);
  assert.equal(isStaleResumeError(undefined), false);
  for (const code of ['EACCES', 'EPERM', 'EBUSY', 'EIO', 'EMFILE', DOCUMENT_CHANGED]) {
    assert.equal(isStaleResumeError(Object.assign(new Error('x'), { code })), false, code);
  }
});

test('documentError tags validation failures and preserves the message', () => {
  const invalid = documentError('Bozuk yol');
  assert.equal(invalid.message, 'Bozuk yol');
  assert.equal(invalid.code, INVALID_DOCUMENT);
  assert.equal(isStaleResumeError(invalid), true);

  const changed = documentError('Dosya değişti', DOCUMENT_CHANGED);
  assert.equal(changed.code, DOCUMENT_CHANGED);
  assert.equal(changed.message, 'Dosya değişti');
  assert.equal(isStaleResumeError(changed), false);
});
