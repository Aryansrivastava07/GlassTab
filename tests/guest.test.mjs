import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../guest/worker.js';

test('guest chat enforces both daily budgets before calling the model', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(readFileSync(new URL('../ai-worker/schema.sql', import.meta.url), 'utf8'));
  let calls = 0;
  const env = {
    USAGE: { prepare: sql => ({ bind: (...args) => ({ first: () => db.prepare(sql).get(...args) }) }) },
    AI: { run: async model => { calls++; return model.includes('flux') ? { image: btoa('image') } : { response: 'Hello!' }; } },
  };
  function send(ip = '192.0.2.1', prompt = 'Hello', origin = 'https://example.test', action = 'chat') {
    const body = JSON.stringify({ prompt });
    return worker.fetch(new Request('https://example.test/api/guest-' + action, {
      method: 'POST', body, headers: {
        Origin: origin, 'CF-Connecting-IP': ip, 'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(body)),
      },
    }), env);
  }
  assert.equal((await send(undefined, '')).status, 400);
  assert.equal((await send(undefined, 'Hello', 'https://other.test')).status, 403);
  const responses = await Promise.all(Array.from({ length: 5 }, () => send()));
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 200, 200, 429, 429]);
  assert.deepEqual((await Promise.all(responses.filter(r => r.ok).map(r => r.json()))).map(r => r.remaining).sort(), [0, 1, 2]);
  assert.equal((await send('192.0.2.2')).status, 200);
  db.prepare("INSERT INTO ai_usage VALUES ('other-guests', ?, 'guest-chat', 96)").run(new Date().toISOString().slice(0, 10));
  assert.equal((await send('192.0.2.3')).status, 429);
  assert.equal(calls, 4);
  const tool = action => send(undefined, 'Hello', undefined, action);
  const image = await tool('image');
  assert.equal(image.headers.get('Content-Type'), 'image/jpeg');
  assert.equal(await image.text(), 'image');
  assert.equal((await tool('image')).status, 429);
  assert.equal((await (await tool('talk')).json()).remaining, 1);
  assert.equal((await (await tool('talk')).json()).remaining, 0);
  assert.equal((await tool('talk')).status, 429);
  assert.equal(calls, 7);
  db.exec("UPDATE ai_usage SET day = '2000-01-01'");
  assert.equal((await send()).status, 200);
});
