import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  diffSyncSnapshots,
  mergeCollections,
  buildResolvedSnapshot,
  DEFAULT_FEATURES_REF,
  DEFAULT_GLASS_REF,
  DEFAULT_CLOCK_REF,
} from '../src/utils/syncMerge.js';

const makeBaseSnapshot = () => ({
  speedDials: [
    { id: 1, name: 'Google', url: 'https://google.com', logo: 'g.png' },
    { id: 2, name: 'GitHub', url: 'https://github.com', logo: 'gh.png' },
  ],
  favorites: [
    { id: 10, name: 'Gmail', url: 'https://mail.google.com', icon: 'gm.png' },
  ],
  todos: [{ id: 100, text: 'Buy milk', completed: false, createdAt: '2026-12-01T10:00:00.000Z' }],
  notes: [{ id: 200, title: 'Ideas', content: 'Build sync modal', createdAt: '2026-12-01T10:00:00.000Z' }],
  vaultNotes: [],
  vaultPinHash: null,
  dailyFocus: { day: 20795, text: 'Ship GlassTab update', done: false },
  wallpaper: null,
  wallpaperId: 'preset_default',
  wallpaperType: 'image',
  wallpaperMediaId: null,
  wallpaperMode: 'personal',
  glassTheme: {
    ...DEFAULT_GLASS_REF,
    shortcuts: DEFAULT_GLASS_REF.favorites,
  },
  widgetLayout: null,
  widgetDragEnabled: false,
  clockPreferences: { ...DEFAULT_CLOCK_REF },
  features: { ...DEFAULT_FEATURES_REF },
  customWidgets: [],
  customWidgetStores: {},
  weatherCity: 'Delhi',
  aiSettings: { provider: 'gemini', models: {} },
  aiCustomCharacters: [],
});

test('diffSyncSnapshots returns no conflicts when local and cloud match despite key ordering or aliases', () => {
  const local = makeBaseSnapshot();
  const remote = {
    weatherCity: 'Delhi',
    features: { liteMode: false, clock: true }, // partial object matching defaults
    glassTheme: {
      widgets: { textShadow: false, textColor: '#FFFFFF', opacity: 45, color: '#0A0C12', blur: 10 },
      search: { ...DEFAULT_GLASS_REF.search },
      speedDial: { ...DEFAULT_GLASS_REF.speedDial },
      shortcuts: { ...DEFAULT_GLASS_REF.favorites },
    },
    clockPreferences: { ...DEFAULT_CLOCK_REF },
    wallpaperMode: 'personal',
    wallpaperId: null,
    wallpaper: null,
    dailyFocus: { done: false, text: 'Ship GlassTab update', day: 20795 },
    notes: [{ content: 'Build sync modal', title: 'Ideas', createdAt: '2026-12-01T10:00:00.000Z', id: 200 }],
    todos: [{ completed: false, text: 'Buy milk', createdAt: '2026-12-01T10:00:00.000Z', id: 100 }],
    favorites: [{ url: 'https://mail.google.com', icon: 'gm.png', name: 'Gmail', id: 10 }],
    speedDials: [
      { logo: 'g.png', url: 'https://google.com', name: 'Google', id: 1 },
      { logo: 'gh.png', url: 'https://github.com', name: 'GitHub', id: 2 },
    ],
    aiSettings: { provider: 'gemini', models: {} },
    aiCustomCharacters: [],
    updatedAt: '2026-12-08T10:00:00.000Z',
  };

  const result = diffSyncSnapshots(local, remote, {
    localApiKeys: { gemini: 'AIzaTest123456789', voiceKey: '', providers: {} },
    remoteApiKeys: { gemini: 'AIzaTest123456789', voiceKey: '', providers: {} },
  });

  assert.equal(result.hasConflicts, false);
  assert.equal(result.conflicts.length, 0);
});

test('diffSyncSnapshots detects multi-category conflicts and masks API keys', () => {
  const local = makeBaseSnapshot();
  local.speedDials.push({ id: 3, name: 'Linear', url: 'https://linear.app', logo: 'ln.png' });
  local.wallpaper = 'https://example.com/local.jpg';
  local.wallpaperId = 'url_1';
  local.glassTheme.search = { ...DEFAULT_GLASS_REF.search, blur: 24, color: '#0f172a' };
  local.features.liteMode = true;

  const remote = makeBaseSnapshot();
  remote.speedDials.push({ id: 4, name: 'Figma', url: 'https://figma.com', logo: 'fg.png' });
  remote.wallpaper = 'https://example.com/cloud.jpg';
  remote.wallpaperId = 'url_2';
  remote.weatherCity = 'Mumbai';

  const result = diffSyncSnapshots(local, remote, {
    localApiKeys: { gemini: 'AIzaLocalSecretKey1234', voiceKey: '', providers: {} },
    remoteApiKeys: { gemini: 'AIzaCloudSecretKey9876', voiceKey: '', providers: {} },
    maskKey: (k) => `${k.slice(0, 4)}***${k.slice(-4)}`,
  });

  assert.equal(result.hasConflicts, true);
  const ids = result.conflicts.map((c) => c.id);
  assert.deepEqual(ids.sort(), ['apiKeys', 'features', 'glassTheme', 'speedDials', 'wallpaper', 'weatherCity']);

  const keyConflict = result.conflicts.find((c) => c.id === 'apiKeys');
  assert.equal(keyConflict.localValue.gemini, 'AIza***1234');
  assert.equal(keyConflict.remoteValue.gemini, 'AIza***9876');
  assert.ok(!JSON.stringify(keyConflict).includes('LocalSecretKey'));
  assert.ok(!JSON.stringify(keyConflict).includes('CloudSecretKey'));

  const featConflict = result.conflicts.find((c) => c.id === 'features');
  assert.deepEqual(featConflict.diffKeys, ['liteMode']);
});

test('mergeCollections deduplicates shortcuts and merges newer edits cleanly', () => {
  const localDials = [
    { id: 1, name: 'Google', url: 'https://google.com' },
    { id: 2, name: 'Linear', url: 'https://linear.app' },
  ];
  const remoteDials = [
    { id: 99, name: 'Google', url: 'https://google.com/' },
    { id: 3, name: 'Figma', url: 'https://figma.com' },
  ];

  const merged = mergeCollections(localDials, remoteDials, 'speedDials');
  assert.equal(merged.length, 3);
  assert.deepEqual(
    merged.map((d) => d.name),
    ['Google', 'Linear', 'Figma']
  );

  const localTodos = [
    { id: 1, text: 'Task A', completed: false, updatedAt: '2026-12-08T09:00:00.000Z' },
  ];
  const remoteTodos = [
    { id: 1, text: 'Task A', completed: true, updatedAt: '2026-12-08T10:00:00.000Z' },
    { id: 2, text: 'Task B', completed: false, updatedAt: '2026-12-08T10:00:00.000Z' },
  ];
  const mergedTodos = mergeCollections(localTodos, remoteTodos, 'todos');
  assert.equal(mergedTodos.length, 2);
  assert.equal(mergedTodos[0].completed, true);
});

test('buildResolvedSnapshot applies per-category local, cloud, and merge choices', () => {
  const local = makeBaseSnapshot();
  local.speedDials.push({ id: 3, name: 'Linear', url: 'https://linear.app' });
  local.wallpaper = 'https://example.com/local.jpg';
  local.wallpaperId = 'url_1';
  local.weatherCity = 'Delhi';

  const remote = makeBaseSnapshot();
  remote.speedDials.push({ id: 4, name: 'Figma', url: 'https://figma.com' });
  remote.wallpaper = 'https://example.com/cloud.jpg';
  remote.wallpaperId = 'url_2';
  remote.weatherCity = 'Tokyo';

  const diff = diffSyncSnapshots(local, remote, {
    localApiKeys: { gemini: 'localKey123456', voiceKey: '', providers: {} },
    remoteApiKeys: { gemini: 'cloudKey654321', voiceKey: '', providers: {} },
  });

  const resolved = buildResolvedSnapshot(local, remote, diff.conflicts, {
    speedDials: 'merge',
    wallpaper: 'cloud',
    weatherCity: 'local',
    apiKeys: 'cloud',
  });

  assert.equal(resolved.allCloud, false);
  assert.equal(resolved.apiKeysChoice, 'cloud');
  assert.equal(resolved.snapshot.wallpaper, 'https://example.com/cloud.jpg');
  assert.equal(resolved.snapshot.weatherCity, 'Delhi');
  assert.deepEqual(
    resolved.snapshot.speedDials.map((d) => d.name),
    ['Google', 'GitHub', 'Linear', 'Figma']
  );

  const resolvedAllCloud = buildResolvedSnapshot(local, remote, diff.conflicts, {
    speedDials: 'cloud',
    wallpaper: 'cloud',
    weatherCity: 'cloud',
    apiKeys: 'cloud',
  });
  assert.equal(resolvedAllCloud.allCloud, true);
});

test('databaseService and SyncConflictModal expose merge resolution and permission resilience', async () => {
  const dbSrc = await readFile(new URL('../src/services/databaseService.js', import.meta.url), 'utf8');
  assert.ok(dbSrc.includes('export const inspectPushConflicts'));
  assert.ok(dbSrc.includes('export const resolveAndSyncPush'));
  assert.ok(dbSrc.includes('ensureFirebaseAuthSession'));
  assert.ok(dbSrc.includes('authStateReady'));
  assert.ok(dbSrc.includes('buildEncryptedApiKeysBundle'));

  const sidebarSrc = await readFile(new URL('../src/components/Sidebar.jsx', import.meta.url), 'utf8');
  assert.ok(sidebarSrc.includes('SyncConflictModal'));
  assert.ok(sidebarSrc.includes('inspectPushConflicts'));
  assert.ok(sidebarSrc.includes('resolveAndSyncPush'));
});
