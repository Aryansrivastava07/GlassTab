import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../public/gemini-studio-session.js', import.meta.url), 'utf8');
const sitesSource = readFileSync(new URL('../public/studio-sites.js', import.meta.url), 'utf8');
const dashboard = 'chrome-extension://glasstab/index.html';
const gemini = 'https://gemini.google.com/app';
const launch = gemini + '#glasstab-studio';

function worker() {
  let messageHandler, updated, removed;
  const session = new Map();
  const local = {};
  let registration;
  const navigations = [];
  const chrome = {
    runtime: {
      id: 'glasstab', getURL: path => 'chrome-extension://glasstab/' + path,
      onInstalled: { addListener() {} },
      onMessage: { addListener: fn => { messageHandler = fn; } },
    },
    tabs: {
      update: async (id, { url }) => navigations.push([id, url]),
      onUpdated: { addListener: fn => { updated = fn; } },
      onRemoved: { addListener: fn => { removed = fn; } },
    },
    scripting: {
      getRegisteredContentScripts: async () => registration ? [registration] : [],
      registerContentScripts: async ([config]) => { registration = config; },
      updateContentScripts: async ([config]) => { registration = config; },
    },
    storage: { local: {
      get: async key => ({ [key]: local[key] }),
      set: async entries => Object.assign(local, entries),
    }, session: {
      set: async entries => Object.entries(entries).forEach(([k, v]) => session.set(k, v)),
      get: async key => ({ [key]: session.get(key) }),
      remove: async key => session.delete(key),
    } },
  };
  runInNewContext(sitesSource + '\n' + source, { chrome, URL });
  function send(action, url, id = 3, frameId = 0, values = {}) {
    return new Promise(resolve => {
      const sender = { id: 'glasstab', frameId, url, origin: url === dashboard ? 'chrome-extension://glasstab' : new URL(url).origin, tab: { id } };
      const type = action === 'CHECK' ? 'GEMINI_STUDIO_CHECK' : action;
      if (!messageHandler({ type, ...values }, sender, result => resolve(result.ok))) resolve(false);
    });
  }
  return { chrome, navigations, send, updated, removed, local, registration: () => registration };
}

test('the dashboard can save and launch a custom site directly with its original fragment', async () => {
  const { send } = worker();
  const url = 'https://assistant.example/app#chat';
  const prepare = (from, target) => send('STUDIO_PREPARE_LAUNCH', from, 3, 0, { url: target });
  assert.equal(await prepare(dashboard, url), false);
  assert.equal(await send('STUDIO_ADD_SITE', dashboard, 3, 0, { name: 'Assistant', url }), true);
  assert.equal(await prepare(gemini, url), false);
  assert.equal(await prepare(dashboard, url), true);
  assert.equal(await send('CHECK', url), true);
  assert.equal(await send('CHECK', url, 4), false);
});

test('Studio follows the tab between AI sites and registers saved custom sites', async () => {
  const { send, updated, registration, local } = worker();
  await updated(3, { url: launch });
  for (const url of ['https://chatgpt.com/', 'https://auth.openai.com/login', 'https://claude.ai/new']) {
    await updated(3, { url });
  }
  const claude = 'https://claude.ai/chat/123';
  assert.equal(await send('CHECK', claude), true);
  const save = (name, url, id = 3) => send('STUDIO_ADD_SITE', claude, id, 0, { name, url });
  const custom = 'https://example.org/chat#assistant';
  assert.equal(await save('Private', custom, 5), false);
  assert.equal(await save('Invalid', 'javascript:alert(1)'), false);
  assert.equal(await save('Duplicate', 'https://chatgpt.com/'), false);
  assert.equal(await save('Custom', custom), true);
  assert.equal(await save('Duplicate', custom), false);
  assert.equal(local.studioCustomSites[0].url, custom);
  assert.equal(registration().matches.join(), 'https://example.org/*');
  await updated(3, { url: custom });
  assert.equal(await send('CHECK', custom), true);
  assert.equal(await send('CHECK', custom, 5), false);
  await updated(3, { url: dashboard });
  assert.equal(await send('CHECK', custom), false);
});

test('only the launched tab gets a toolbar, including after reload and Google sign-in', async () => {
  const { send, updated, navigations } = worker();
  assert.equal(await send('CHECK', gemini), false);
  await updated(3, { url: launch });
  for (const url of [gemini, 'https://accounts.google.com/AccountChooser', gemini + '/chat-id']) {
    updated(3, { url });
  }
  assert.equal(await send('CHECK', gemini), true);
  assert.equal(await send('CHECK', gemini, 5), false);
  await updated(3, { url: dashboard });
  assert.equal(await send('CHECK', gemini), false);
  assert.equal(navigations.length, 0);
});

test('a marked Gemini landing page gets its toolbar even before the tab update event', async () => {
  const { send, navigations } = worker();
  const redirected = 'https://gemini.google.com/u/1/app?hl=en#glasstab-studio';
  assert.equal(await send('CHECK', redirected), true);
  assert.equal(await send('CHECK', gemini), true);
  assert.equal(navigations.length, 0);
});

test('unrelated pages, subframes and closed tabs cannot activate a toolbar', async () => {
  const { send, updated, removed, navigations } = worker();
  await updated(3, { url: 'https://example.com/#glasstab-studio' });
  assert.equal(await send('CHECK', gemini), false);
  assert.equal(await send('CHECK', launch, 3, 1), false);
  assert.equal(await send('CHECK', gemini), false);
  await updated(3, { url: launch });
  assert.equal(await send('CHECK', 'https://gemini.google.com.example/app#glasstab-studio'), false);
  updated(3, { url: 'https://example.com' });
  assert.equal(await send('CHECK', gemini), false);
  await updated(3, { url: launch });
  removed(3);
  assert.equal(await send('CHECK', gemini), false);
  assert.equal(navigations.length, 0);
});
