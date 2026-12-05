const INVALID_DOCUMENT = 'AKIS_INVALID_DOCUMENT';
const DOCUMENT_CHANGED = 'AKIS_DOCUMENT_CHANGED';

// Only failures that mean the saved document target can never be opened again
// should erase the resume pointer. Permission, lock, network and parse errors
// are kept so the user can retry after fixing the temporary problem.
const STALE_RESUME_CODES = new Set(['ENOENT', 'ENOTDIR', 'EINVAL', 'ENAMETOOLONG']);

function documentError(message, code = INVALID_DOCUMENT) {
  return Object.assign(new Error(message), { code });
}

function isStaleResumeError(error) {
  if (!error) return false;
  return error.code === INVALID_DOCUMENT || STALE_RESUME_CODES.has(error.code);
}

module.exports = {
  DOCUMENT_CHANGED,
  INVALID_DOCUMENT,
  documentError,
  isStaleResumeError,
};
