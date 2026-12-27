import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { app } from '../src/app.js';

test('public liveness returns JSON, unknown routes return 404', async t => {
  const server = app.listen(0, '127.0.0.1');
  t.after(() => { server.close(); });
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  const base = 'http://127.0.0.1:' + address.port;
  const result = await fetch(base + '/api/v1/health');
  assert.equal(result.status, 200);
  assert.match(result.headers.get('content-type') ?? '', /application\/json/);
  assert.equal(result.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await result.json(), { status: 'ok' });
  assert.equal((await fetch(base + '/api/v1/missing')).status, 404);
});
