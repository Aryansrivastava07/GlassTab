import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const storage = new Map();
const dispatched = [];
globalThis.localStorage = {
  getItem: (k) => (storage.has(k) ? storage.get(k) : null),
  setItem: (k, v) => storage.set(k, String(v)),
  removeItem: (k) => storage.delete(k),
  clear: () => storage.clear(),
  key: (i) => Array.from(storage.keys())[i] ?? null,
  get length() { return storage.size; },
};
globalThis.window = {
  dispatchEvent: (e) => dispatched.push(e.type),
  addEventListener: () => {},
  removeEventListener: () => {},
};
globalThis.CustomEvent = class CustomEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.detail = init.detail;
  }
};
globalThis.Event = class Event {
  constructor(type) {
    this.type = type;
  }
};

// Load autoSyncService with mocked databaseService dependency
const autoSyncSrc = (await readFile(new URL('../src/services/autoSyncService.js', import.meta.url), 'utf8'))
  .replace(/import\s*\{[\s\S]*?\}\s*from\s*'\.\/databaseService';/, `
    const checkCloudSyncStatus = async (uid) => globalThis.mockSyncHooks.check(uid);
    const pullFromAccount = async (uid) => globalThis.mockSyncHooks.pull(uid);
    const pushToAccount = async (uid) => globalThis.mockSyncHooks.push(uid);
  `);
const autoSync = await import(`data:text/javascript,${encodeURIComponent(autoSyncSrc)}`);

test('auto sync options span Auto from 5 hours down to 1 minute', () => {
  const opts = autoSync.AUTO_SYNC_OPTIONS;
  assert.equal(opts[0].id, 'auto');
  assert.equal(opts[0].minutes, 0);
  assert.equal(opts[1].minutes, 300);
  assert.equal(opts.at(-1).minutes, 1);
  for (let i = 1; i < opts.length - 1; i += 1) {
    assert.ok(opts[i].minutes > opts[i + 1].minutes, 'intervals strictly decrease from 5h to 1m');
  }
});

test('auto sync config persists toggle and clamps slider stepIndex', () => {
  storage.clear();
  const saved = autoSync.saveAutoSyncConfig('user_1', { enabled: true, stepIndex: 99 });
  assert.equal(saved.enabled, true);
  assert.equal(saved.stepIndex, autoSync.AUTO_SYNC_OPTIONS.length - 1);
  assert.equal(autoSync.getAutoSyncConfig('user_1').enabled, true);
});

test('runAutoSyncCycle pulls when cloud is newer and pushes when local is newer', async () => {
  storage.clear();
  const calls = [];
  globalThis.mockSyncHooks = {
    check: async () => ({ status: 'cloud_newer' }),
    pull: async (uid) => calls.push(['pull', uid]),
    push: async (uid) => calls.push(['push', uid]),
  };
  let res = await autoSync.runAutoSyncCycle('user_1');
  assert.equal(res.action, 'pulled');

  globalThis.mockSyncHooks.check = async () => ({ status: 'local_newer' });
  res = await autoSync.runAutoSyncCycle('user_1');
  assert.equal(res.action, 'pushed');

  assert.deepEqual(calls, [['pull', 'user_1'], ['push', 'user_1']]);
});

test('OceanWallpaper defines 7 distinct daily motion scenes', async () => {
  const src = await readFile(new URL('../src/components/OceanWallpaper.jsx', import.meta.url), 'utf8');
  const kinds = [...src.matchAll(/kind:\s*'([^']+)'/g)].map((m) => m[1]);
  assert.equal(kinds.length, 7);
  assert.equal(new Set(kinds).size, 7);
});

test('databaseService syncs todos, stats, focus, widgets, and encrypted API keys while leaving chats local', async () => {
  const dbSrc = await readFile(new URL('../src/services/databaseService.js', import.meta.url), 'utf8');
  for (const field of [
    'todos:',
    'features:',
    'glassTheme:',
    'clockPreferences:',
    'dailyFocus:',
    'customWidgetStores:',
    'wallpaperMode:',
    'weatherCity:',
    'widgetDragEnabled:',
    'aiSettings:',
    'aiCustomCharacters:',
    'pushAllApiKeysToCloud',
    'pullAllApiKeysFromCloud',
  ]) {
    assert.ok(dbSrc.includes(field), `databaseService must handle ${field}`);
  }
  assert.ok(!dbSrc.includes('landing_ai_chat_threads'), 'AI Studio chat threads must stay local');
});

test('useDialogFocus keeps portal dialogs interactive when opened over an existing dialog', async () => {
  const focusSrc = await readFile(new URL('../src/hooks/useDialogFocus.js', import.meta.url), 'utf8');
  assert.ok(focusSrc.includes('useLayoutEffect'), 'useDialogFocus must use useLayoutEffect to beat MutationObserver microtasks');

  class MockElement {
    constructor(id = '') {
      this.id = id;
      this.children = [];
      this.parentElement = null;
      this.inert = false;
      this.isConnected = true;
    }
    appendChild(child) {
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    closest(sel) {
      if (sel !== '[inert]') return null;
      let cur = this;
      while (cur) {
        if (cur.inert) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    focus() {
      globalThis.document.activeElement = this;
    }
    querySelectorAll() { return []; }
  }

  const body = new MockElement('body');
  const root = new MockElement('root');
  const navbarDialog = new MockElement('navbar-dialog');
  const portalBackdrop = new MockElement('sync-portal-backdrop');
  const syncDialog = new MockElement('sync-dialog');
  body.appendChild(root);
  root.appendChild(navbarDialog);
  portalBackdrop.appendChild(syncDialog);

  const observers = [];
  globalThis.HTMLElement = MockElement;
  globalThis.document = {
    body,
    activeElement: root,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  globalThis.MutationObserver = class {
    constructor(cb) { this.cb = cb; observers.push(this); }
    observe() {}
    disconnect() {}
  };

  const cleanups = [];
  const transformed = focusSrc
    .replace(/import\s*\{[^}]*\}\s*from\s*'react';/, `
      const useLayoutEffect = (fn) => { const c = fn(); if (typeof c === 'function') globalThis.__dialogCleanups.push(c); };
      const useRef = (val) => ({ current: val });
    `);
  globalThis.__dialogCleanups = cleanups;
  const { default: useDialogFocus } = await import(`data:text/javascript,${encodeURIComponent(transformed)}`);

  // 1. Navbar dialog opens
  useDialogFocus({ current: navbarDialog }, true, () => {});
  // 2. SyncConflictModal portal attaches to document.body while Navbar's observer fires
  body.appendChild(portalBackdrop);
  useDialogFocus({ current: syncDialog }, true, () => {});
  for (const obs of observers) obs.cb();

  assert.equal(portalBackdrop.inert, false, 'portal backdrop must remain interactive');
  assert.equal(syncDialog.inert, false, 'sync dialog must remain interactive');
  assert.equal(root.inert, true, 'background root should be inert while modal is open');

  // 3. Closing SyncConflictModal restores root interactivity for Navbar
  cleanups.pop()();
  assert.equal(root.inert, false, 'closing modal must un-inert root');
  cleanups.pop()();
});
