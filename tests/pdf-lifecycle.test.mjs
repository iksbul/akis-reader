import test from 'node:test';
import assert from 'node:assert/strict';
import { closePdf } from '../src/lib/pdf-lifecycle.mjs';

test('a PDF is closed through its loading task', async () => {
  let closed = 0;
  await closePdf({ loadingTask: { destroy: async () => { closed += 1; } } });
  assert.equal(closed, 1);
});

test('cleanup ignores proxies without a loading task and failed closes', async () => {
  await closePdf(null);
  await closePdf(undefined);
  await closePdf({ destroy() { throw new Error('This method no longer exists.'); } });
  await closePdf({ loadingTask: { destroy: async () => { throw new Error('Already closed.'); } } });
  await closePdf({ loadingTask: { destroy: () => { throw new Error('Synchronous close failure.'); } } });
});
