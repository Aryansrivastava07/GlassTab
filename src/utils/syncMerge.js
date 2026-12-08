// Pure snapshot normalization, conflict detection, and merge utilities for GlassTab Cloud Sync.

export const SYNC_CATEGORIES = [
  { id: 'speedDials', label: 'Speed Dials', description: 'Bottom dock app shortcuts & folders', supportsMerge: true },
  { id: 'favorites', label: 'Favorites', description: 'Saved bookmark links bar', supportsMerge: true },
  { id: 'todos', label: 'Todos', description: 'Task checklist items', supportsMerge: true },
  { id: 'notes', label: 'Notes', description: 'Quick notes & scratchpad entries', supportsMerge: true },
  { id: 'dailyFocus', label: "Today's Focus", description: 'Daily priority goal', supportsMerge: false },
  { id: 'vaultNotes', label: 'Secure Vault', description: 'PIN-protected vault entries', supportsMerge: true },
  { id: 'wallpaper', label: 'Wallpaper', description: 'Background image, video, or daily rotation', supportsMerge: false },
  { id: 'glassTheme', label: 'Glass Style', description: 'Blur, tint colors, opacity & text contrast', supportsMerge: false },
  { id: 'widgetLayout', label: 'Widget Layout', description: 'Dashboard widget positions & drag lock', supportsMerge: false },
  { id: 'clockPreferences', label: 'Clock', description: 'Clock face, timezone & time format', supportsMerge: false },
  { id: 'features', label: 'Performance & Modes', description: 'Lite mode, reading mode & feature toggles', supportsMerge: false },
  { id: 'customWidgets', label: 'Custom Widgets', description: 'User-built widgets & saved widget data', supportsMerge: true },
  { id: 'weatherCity', label: 'Weather Location', description: 'Pinned weather city', supportsMerge: false },
  { id: 'aiSettings', label: 'AI Studio Preferences', description: 'Selected provider, model & custom companions', supportsMerge: true },
  { id: 'apiKeys', label: 'Encrypted API Keys', description: 'AES-256 synced Gemini & AI provider keys', supportsMerge: false },
];

export const DEFAULT_FEATURES_REF = {
  search: true,
  autoFocusSearch: true,
  typeToSearch: true,
  highContrast: false,
  largeText: false,
  simpleLayout: false,
  reducedMotion: false,
  clock: true,
  weather: true,
  speedDials: true,
  favorites: true,
  customWidgets: true,
  notesButton: true,
  aiStudio: true,
  videoWallpapers: true,
  searchSuggestions: true,
  liteMode: false,
  standbyMode: false,
};

export const DEFAULT_GLASS_REF = {
  search: { blur: 12, color: '#000000', opacity: 55, textColor: '#ffffff', textShadow: false },
  speedDial: { blur: 16, color: '#0a0c12', opacity: 55, textColor: '#ffffff', textShadow: true },
  favorites: { blur: 16, color: '#0a0c12', opacity: 55, textColor: '#ffffff', textShadow: false },
  widgets: { blur: 10, color: '#0a0c12', opacity: 45, textColor: '#ffffff', textShadow: false },
};

export const DEFAULT_CLOCK_REF = {
  face: 'classic',
  zone: '',
  comparison: '',
  seconds: true,
  date: false,
  hour24: false,
};

const VALID_CLOCK_FACES = new Set(['classic', 'station', 'roman', 'digital']);
const VALID_WALLPAPER_MODES = new Set(['personal', 'photo', 'motion']);
const AI_PROVIDERS_LIST = ['openai', 'grok', 'claude', 'openrouter', 'groqcloud'];

export function stableStringify(value) {
  if (value === null || value === undefined) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  const keys = Object.keys(value)
    .filter((k) => value[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
}

export function deepEqual(a, b) {
  return stableStringify(a) === stableStringify(b);
}

const normalizeUrlKey = (url) => {
  if (!url || typeof url !== 'string') return '';
  try {
    const parsed = new URL(url.trim());
    const pathname = parsed.pathname.replace(/\/+$/, '') || '';
    return `${parsed.protocol}//${parsed.hostname.toLowerCase()}${parsed.port ? `:${parsed.port}` : ''}${pathname}${parsed.search}`;
  } catch {
    return url.trim().toLowerCase().replace(/\/+$/, '');
  }
};

const normalizeGlassTheme = (theme) => {
  const src = theme && typeof theme === 'object' ? theme : {};
  const fav = src.favorites || src.shortcuts || {};
  const normalizePart = (key, fallback) => {
    const raw = (key === 'favorites' ? fav : src[key]) || {};
    return {
      blur: Number(raw.blur ?? fallback.blur),
      color: String(raw.color || fallback.color).toLowerCase(),
      opacity: Number(raw.opacity ?? fallback.opacity),
      textColor: String(raw.textColor || fallback.textColor).toLowerCase(),
      textShadow: Boolean(raw.textShadow ?? fallback.textShadow),
    };
  };
  return {
    search: normalizePart('search', DEFAULT_GLASS_REF.search),
    speedDial: normalizePart('speedDial', DEFAULT_GLASS_REF.speedDial),
    favorites: normalizePart('favorites', DEFAULT_GLASS_REF.favorites),
    widgets: normalizePart('widgets', DEFAULT_GLASS_REF.widgets),
  };
};

const normalizeClock = (clock) => {
  const src = clock && typeof clock === 'object' ? clock : {};
  return {
    face: VALID_CLOCK_FACES.has(src.face) ? src.face : DEFAULT_CLOCK_REF.face,
    zone: typeof src.zone === 'string' ? src.zone : '',
    comparison: typeof src.comparison === 'string' ? src.comparison : '',
    seconds: src.seconds !== false,
    date: src.date === true,
    hour24: src.hour24 === true,
  };
};

const normalizeFeatures = (features) => {
  const src = features && typeof features === 'object' ? features : {};
  const out = {};
  for (const key of Object.keys(DEFAULT_FEATURES_REF)) {
    out[key] = key in src ? Boolean(src[key]) : DEFAULT_FEATURES_REF[key];
  }
  return out;
};

const normalizeWallpaper = (snap) => {
  const s = snap && typeof snap === 'object' ? snap : {};
  const wallpaper = s.wallpaper || null;
  const wallpaperMediaId = s.wallpaperMediaId || null;
  const rawId = s.wallpaperId || null;
  const isDefault = !wallpaper && !wallpaperMediaId && (!rawId || rawId === 'preset_default');
  return {
    wallpaper,
    wallpaperId: isDefault ? 'preset_default' : rawId,
    wallpaperType: s.wallpaperType || 'image',
    wallpaperMediaId,
    wallpaperMode: VALID_WALLPAPER_MODES.has(s.wallpaperMode) ? s.wallpaperMode : 'personal',
  };
};

const roundNum = (val) => Math.round((Number(val) || 0) * 10000) / 10000;

const normalizeLayout = (snap) => {
  const s = snap && typeof snap === 'object' ? snap : {};
  const rawLayout = s.widgetLayout && typeof s.widgetLayout === 'object' ? s.widgetLayout : null;
  let widgetLayout = null;
  if (rawLayout) {
    widgetLayout = {};
    for (const key of Object.keys(rawLayout).sort()) {
      const box = rawLayout[key];
      if (!box || typeof box !== 'object') continue;
      widgetLayout[key] = {
        x: roundNum(box.x),
        y: roundNum(box.y),
        width: roundNum(box.width),
        height: roundNum(box.height),
      };
    }
  }
  return {
    widgetLayout,
    widgetDragEnabled: Boolean(s.widgetDragEnabled),
  };
};

const normalizeDailyFocus = (focus) => {
  if (!focus || typeof focus !== 'object' || !String(focus.text || '').trim()) return null;
  return {
    day: Number(focus.day) || 0,
    text: String(focus.text).trim(),
    done: Boolean(focus.done),
  };
};

const normalizeAi = (snap) => {
  const s = snap && typeof snap === 'object' ? snap : {};
  const settings = s.aiSettings && typeof s.aiSettings === 'object' ? s.aiSettings : {};
  const models = settings.models && typeof settings.models === 'object' ? { ...settings.models } : {};
  return {
    aiSettings: {
      provider: typeof settings.provider === 'string' ? settings.provider : 'gemini',
      models,
    },
    aiCustomCharacters: Array.isArray(s.aiCustomCharacters) ? s.aiCustomCharacters : [],
  };
};

const normalizeCustomWidgets = (snap) => {
  const s = snap && typeof snap === 'object' ? snap : {};
  const customWidgets = Array.isArray(s.customWidgets) ? s.customWidgets : [];
  const rawStores = s.customWidgetStores && typeof s.customWidgetStores === 'object' ? s.customWidgetStores : {};
  const customWidgetStores = {};
  for (const w of customWidgets) {
    if (w?.id && rawStores[w.id] && typeof rawStores[w.id] === 'object') {
      customWidgetStores[w.id] = rawStores[w.id];
    }
  }
  return { customWidgets, customWidgetStores };
};

export const normalizeApiKeysForCompare = (keys) => {
  const src = keys && typeof keys === 'object' ? keys : {};
  const providers = {};
  for (const id of AI_PROVIDERS_LIST) {
    providers[id] = typeof src.providers?.[id] === 'string' ? src.providers[id].trim() : '';
  }
  return {
    gemini: typeof src.gemini === 'string' ? src.gemini.trim() : '',
    voiceKey: typeof src.voiceKey === 'string' ? src.voiceKey.trim() : '',
    providers,
  };
};

const itemIdentity = (item, kind) => {
  if (!item || typeof item !== 'object') return String(item);
  if ((kind === 'speedDials' || kind === 'favorites') && item.url) {
    return `url:${normalizeUrlKey(item.url)}|name:${String(item.name || '').trim().toLowerCase()}`;
  }
  if (item.id !== undefined && item.id !== null) return `id:${String(item.id)}`;
  if (kind === 'todos') return `text:${String(item.text || '').trim().toLowerCase()}`;
  if (kind === 'notes' || kind === 'vaultNotes') {
    return `note:${String(item.title || '').trim()}|${String(item.createdAt || '')}`;
  }
  return stableStringify(item);
};

export function computeArrayDiff(localItems = [], remoteItems = [], kind = 'generic') {
  const localArr = Array.isArray(localItems) ? localItems : [];
  const remoteArr = Array.isArray(remoteItems) ? remoteItems : [];

  const localById = new Map();
  const remoteById = new Map();
  for (const item of localArr) localById.set(itemIdentity(item, kind), item);
  for (const item of remoteArr) remoteById.set(itemIdentity(item, kind), item);

  const onlyLocal = [];
  const onlyRemote = [];
  const modified = [];
  const shared = [];

  for (const item of localArr) {
    const key = itemIdentity(item, kind);
    if (!remoteById.has(key)) {
      onlyLocal.push(item);
    } else {
      const remoteMatch = remoteById.get(key);
      if (deepEqual(item, remoteMatch)) shared.push(item);
      else modified.push({ local: item, remote: remoteMatch });
    }
  }

  for (const item of remoteArr) {
    const key = itemIdentity(item, kind);
    if (!localById.has(key)) {
      onlyRemote.push(item);
    }
  }

  return { onlyLocal, onlyRemote, modified, shared };
}

export function mergeCollections(localItems = [], remoteItems = [], kind = 'generic') {
  const localArr = Array.isArray(localItems) ? localItems : [];
  const remoteArr = Array.isArray(remoteItems) ? remoteItems : [];
  const result = [];
  const seenKeys = new Map();

  const remoteLookup = new Map();
  for (const item of remoteArr) {
    remoteLookup.set(itemIdentity(item, kind), item);
  }

  const pickNewer = (localItem, remoteItem) => {
    const localMs = Date.parse(localItem?.updatedAt || localItem?.createdAt || '') || 0;
    const remoteMs = Date.parse(remoteItem?.updatedAt || remoteItem?.createdAt || '') || 0;
    if (remoteMs > localMs) return remoteItem;
    return localItem;
  };

  for (const item of localArr) {
    const key = itemIdentity(item, kind);
    if (seenKeys.has(key)) continue;
    const remoteMatch = remoteLookup.get(key);
    const chosen = remoteMatch ? pickNewer(item, remoteMatch) : item;
    seenKeys.set(key, result.length);
    result.push(chosen);
  }

  for (const item of remoteArr) {
    const key = itemIdentity(item, kind);
    if (!seenKeys.has(key)) {
      seenKeys.set(key, result.length);
      result.push(item);
    }
  }

  return result;
}

const formatListSummary = (diff, noun) => {
  const parts = [];
  if (diff.onlyLocal.length) parts.push(`+${diff.onlyLocal.length} local`);
  if (diff.onlyRemote.length) parts.push(`+${diff.onlyRemote.length} cloud`);
  if (diff.modified.length) parts.push(`${diff.modified.length} modified`);
  return parts.length ? parts.join(' • ') : `${noun} order/details differ`;
};

export function diffSyncSnapshots(localSnap = {}, remoteSnap = {}, options = {}) {
  const localKeys = normalizeApiKeysForCompare(options.localApiKeys);
  const remoteKeys = normalizeApiKeysForCompare(options.remoteApiKeys);
  const maskFn = typeof options.maskKey === 'function' ? options.maskKey : (k) => (k ? '••••••••' : '');

  const maskSummary = (keys) => ({
    gemini: keys.gemini ? maskFn(keys.gemini) : '',
    voiceKey: keys.voiceKey ? maskFn(keys.voiceKey) : '',
    providers: Object.fromEntries(
      Object.entries(keys.providers)
        .filter(([, val]) => Boolean(val))
        .map(([k, val]) => [k, maskFn(val)])
    ),
  });

  const conflicts = [];
  const matchingCategories = [];

  const checkArrayCategory = (id, label, description, localArr, remoteArr) => {
    const normLocal = Array.isArray(localArr) ? localArr : [];
    const normRemote = Array.isArray(remoteArr) ? remoteArr : [];
    if (deepEqual(normLocal, normRemote)) {
      matchingCategories.push(label);
      return;
    }
    const diff = computeArrayDiff(normLocal, normRemote, id);
    const mergedValue = mergeCollections(normLocal, normRemote, id);
    conflicts.push({
      id,
      label,
      description,
      supportsMerge: true,
      localValue: normLocal,
      remoteValue: normRemote,
      mergedValue,
      diff,
      diffSummary: formatListSummary(diff, label),
      defaultChoice: 'local',
    });
  };

  checkArrayCategory(
    'speedDials',
    'Speed Dials',
    'Bottom dock app shortcuts & folders',
    localSnap.speedDials,
    remoteSnap.speedDials
  );
  checkArrayCategory(
    'favorites',
    'Favorites',
    'Saved bookmark links bar',
    localSnap.favorites,
    remoteSnap.favorites
  );
  checkArrayCategory('todos', 'Todos', 'Task checklist items', localSnap.todos, remoteSnap.todos);
  checkArrayCategory('notes', 'Notes', 'Quick notes & scratchpad entries', localSnap.notes, remoteSnap.notes);

  // Vault Notes (also consider vaultPinHash alongside vaultNotes)
  const localVault = {
    vaultNotes: Array.isArray(localSnap.vaultNotes) ? localSnap.vaultNotes : [],
    vaultPinHash: localSnap.vaultPinHash || null,
  };
  const remoteVault = {
    vaultNotes: Array.isArray(remoteSnap.vaultNotes) ? remoteSnap.vaultNotes : [],
    vaultPinHash: remoteSnap.vaultPinHash || null,
  };
  if (deepEqual(localVault, remoteVault)) {
    matchingCategories.push('Secure Vault');
  } else {
    const diff = computeArrayDiff(localVault.vaultNotes, remoteVault.vaultNotes, 'vaultNotes');
    conflicts.push({
      id: 'vaultNotes',
      label: 'Secure Vault',
      description: 'PIN-protected vault entries',
      supportsMerge: !localVault.vaultPinHash || !remoteVault.vaultPinHash || localVault.vaultPinHash === remoteVault.vaultPinHash,
      localValue: localVault,
      remoteValue: remoteVault,
      mergedValue: {
        vaultNotes: mergeCollections(localVault.vaultNotes, remoteVault.vaultNotes, 'vaultNotes'),
        vaultPinHash: localVault.vaultPinHash || remoteVault.vaultPinHash || null,
      },
      diff,
      diffSummary:
        localVault.vaultPinHash !== remoteVault.vaultPinHash
          ? 'PIN or vault items differ'
          : formatListSummary(diff, 'Vault'),
      defaultChoice: 'local',
    });
  }

  // Daily Focus
  const localFocus = normalizeDailyFocus(localSnap.dailyFocus);
  const remoteFocus = normalizeDailyFocus(remoteSnap.dailyFocus);
  if (deepEqual(localFocus, remoteFocus)) {
    matchingCategories.push("Today's Focus");
  } else {
    conflicts.push({
      id: 'dailyFocus',
      label: "Today's Focus",
      description: 'Daily priority goal',
      supportsMerge: false,
      localValue: localFocus,
      remoteValue: remoteFocus,
      diffSummary: localFocus && remoteFocus ? 'Different focus goals' : localFocus ? 'Set locally only' : 'Set in cloud only',
      defaultChoice: 'local',
    });
  }

  // Wallpaper
  const localWp = normalizeWallpaper(localSnap);
  const remoteWp = normalizeWallpaper(remoteSnap);
  if (deepEqual(localWp, remoteWp)) {
    matchingCategories.push('Wallpaper');
  } else {
    conflicts.push({
      id: 'wallpaper',
      label: 'Wallpaper',
      description: 'Background image, video, or daily rotation',
      supportsMerge: false,
      localValue: localWp,
      remoteValue: remoteWp,
      diffSummary:
        localWp.wallpaperMode !== remoteWp.wallpaperMode
          ? `Mode: ${localWp.wallpaperMode} vs ${remoteWp.wallpaperMode}`
          : 'Different wallpaper background',
      defaultChoice: 'local',
    });
  }

  // Glass Style
  const localGlass = normalizeGlassTheme(localSnap.glassTheme);
  const remoteGlass = normalizeGlassTheme(remoteSnap.glassTheme);
  if (deepEqual(localGlass, remoteGlass)) {
    matchingCategories.push('Glass Style');
  } else {
    const changedParts = ['search', 'speedDial', 'favorites', 'widgets'].filter(
      (part) => !deepEqual(localGlass[part], remoteGlass[part])
    );
    conflicts.push({
      id: 'glassTheme',
      label: 'Glass Style',
      description: 'Blur, tint colors, opacity & text contrast',
      supportsMerge: false,
      localValue: localGlass,
      remoteValue: remoteGlass,
      diffSummary: `${changedParts.length} component style${changedParts.length === 1 ? '' : 's'} differ`,
      defaultChoice: 'local',
    });
  }

  // Widget Layout
  const localLayout = normalizeLayout(localSnap);
  const remoteLayout = normalizeLayout(remoteSnap);
  if (deepEqual(localLayout, remoteLayout)) {
    matchingCategories.push('Widget Layout');
  } else {
    conflicts.push({
      id: 'widgetLayout',
      label: 'Widget Layout',
      description: 'Dashboard widget positions & drag lock',
      supportsMerge: false,
      localValue: localLayout,
      remoteValue: remoteLayout,
      diffSummary:
        localLayout.widgetDragEnabled !== remoteLayout.widgetDragEnabled &&
        deepEqual(localLayout.widgetLayout, remoteLayout.widgetLayout)
          ? 'Widget drag lock differs'
          : 'Positions or sizes differ',
      defaultChoice: 'local',
    });
  }

  // Clock
  const localClock = normalizeClock(localSnap.clockPreferences);
  const remoteClock = normalizeClock(remoteSnap.clockPreferences);
  if (deepEqual(localClock, remoteClock)) {
    matchingCategories.push('Clock');
  } else {
    conflicts.push({
      id: 'clockPreferences',
      label: 'Clock',
      description: 'Clock face, timezone & time format',
      supportsMerge: false,
      localValue: localClock,
      remoteValue: remoteClock,
      diffSummary: localClock.face !== remoteClock.face ? `${localClock.face} vs ${remoteClock.face}` : 'Timezone or format differs',
      defaultChoice: 'local',
    });
  }

  // Features / Performance & Accessibility
  const localFeatures = normalizeFeatures(localSnap.features);
  const remoteFeatures = normalizeFeatures(remoteSnap.features);
  if (deepEqual(localFeatures, remoteFeatures)) {
    matchingCategories.push('Performance & Modes');
  } else {
    const diffKeys = Object.keys(DEFAULT_FEATURES_REF).filter(
      (k) => localFeatures[k] !== remoteFeatures[k]
    );
    conflicts.push({
      id: 'features',
      label: 'Performance & Modes',
      description: 'Lite mode, reading mode & feature toggles',
      supportsMerge: false,
      localValue: localFeatures,
      remoteValue: remoteFeatures,
      diffKeys,
      diffSummary: `${diffKeys.length} toggle${diffKeys.length === 1 ? '' : 's'} differ`,
      defaultChoice: 'local',
    });
  }

  // Custom Widgets & Stores
  const localCw = normalizeCustomWidgets(localSnap);
  const remoteCw = normalizeCustomWidgets(remoteSnap);
  if (deepEqual(localCw, remoteCw)) {
    matchingCategories.push('Custom Widgets');
  } else {
    const diff = computeArrayDiff(localCw.customWidgets, remoteCw.customWidgets, 'customWidgets');
    const mergedWidgets = mergeCollections(localCw.customWidgets, remoteCw.customWidgets, 'customWidgets');
    const mergedStores = { ...remoteCw.customWidgetStores, ...localCw.customWidgetStores };
    conflicts.push({
      id: 'customWidgets',
      label: 'Custom Widgets',
      description: 'User-built widgets & saved widget data',
      supportsMerge: true,
      localValue: localCw,
      remoteValue: remoteCw,
      mergedValue: { customWidgets: mergedWidgets, customWidgetStores: mergedStores },
      diff,
      diffSummary: deepEqual(localCw.customWidgets, remoteCw.customWidgets)
        ? 'Widget saved data differs'
        : formatListSummary(diff, 'Widget'),
      defaultChoice: 'local',
    });
  }

  // Weather City
  const localCity = typeof localSnap.weatherCity === 'string' && localSnap.weatherCity.trim() ? localSnap.weatherCity.trim() : null;
  const remoteCity = typeof remoteSnap.weatherCity === 'string' && remoteSnap.weatherCity.trim() ? remoteSnap.weatherCity.trim() : null;
  if (localCity === remoteCity) {
    matchingCategories.push('Weather Location');
  } else {
    conflicts.push({
      id: 'weatherCity',
      label: 'Weather Location',
      description: 'Pinned weather city',
      supportsMerge: false,
      localValue: localCity,
      remoteValue: remoteCity,
      diffSummary: `${localCity || 'Auto'} vs ${remoteCity || 'Auto'}`,
      defaultChoice: 'local',
    });
  }

  // AI Settings & Custom Characters
  const localAi = normalizeAi(localSnap);
  const remoteAi = normalizeAi(remoteSnap);
  if (deepEqual(localAi, remoteAi)) {
    matchingCategories.push('AI Studio Preferences');
  } else {
    const charDiff = computeArrayDiff(localAi.aiCustomCharacters, remoteAi.aiCustomCharacters, 'aiCharacters');
    conflicts.push({
      id: 'aiSettings',
      label: 'AI Studio Preferences',
      description: 'Selected provider, model & custom companions',
      supportsMerge: true,
      localValue: localAi,
      remoteValue: remoteAi,
      mergedValue: {
        aiSettings: localAi.aiSettings,
        aiCustomCharacters: mergeCollections(localAi.aiCustomCharacters, remoteAi.aiCustomCharacters, 'aiCharacters'),
      },
      diff: charDiff,
      diffSummary:
        !deepEqual(localAi.aiSettings, remoteAi.aiSettings)
          ? `${localAi.aiSettings.provider} vs ${remoteAi.aiSettings.provider}`
          : formatListSummary(charDiff, 'Companion'),
      defaultChoice: 'local',
    });
  }

  // API Keys (compared via decrypted keys in memory, presented masked)
  if (!deepEqual(localKeys, remoteKeys)) {
    conflicts.push({
      id: 'apiKeys',
      label: 'Encrypted API Keys',
      description: 'AES-256 synced Gemini & AI provider keys',
      supportsMerge: false,
      localValue: maskSummary(localKeys),
      remoteValue: maskSummary(remoteKeys),
      diffSummary: 'Stored API keys differ',
      defaultChoice: 'local',
    });
  } else {
    matchingCategories.push('Encrypted API Keys');
  }

  return {
    conflicts,
    matchingCategories,
    hasConflicts: conflicts.length > 0,
  };
}

export function buildResolvedSnapshot(localSnap = {}, remoteSnap = {}, conflicts = [], choices = {}) {
  const result = {
    ...localSnap,
    createdAt: localSnap.createdAt || remoteSnap.createdAt || null,
  };
  let apiKeysChoice = 'local';

  for (const conflict of conflicts) {
    const choice = choices[conflict.id] || conflict.defaultChoice || 'local';
    if (conflict.id === 'apiKeys') {
      apiKeysChoice = choice === 'cloud' ? 'cloud' : 'local';
      continue;
    }

    const picked =
      choice === 'cloud'
        ? conflict.remoteValue
        : choice === 'merge' && conflict.supportsMerge && conflict.mergedValue !== undefined
        ? conflict.mergedValue
        : conflict.localValue;

    switch (conflict.id) {
      case 'speedDials':
      case 'favorites':
      case 'todos':
      case 'notes':
        result[conflict.id] = Array.isArray(picked) ? picked : [];
        break;
      case 'vaultNotes':
        result.vaultNotes = Array.isArray(picked?.vaultNotes) ? picked.vaultNotes : [];
        result.vaultPinHash = picked?.vaultPinHash || null;
        break;
      case 'dailyFocus':
        result.dailyFocus = picked || null;
        break;
      case 'wallpaper':
        result.wallpaper = picked?.wallpaper || null;
        result.wallpaperId = picked?.wallpaperId || 'preset_default';
        result.wallpaperType = picked?.wallpaperType || 'image';
        result.wallpaperMediaId = picked?.wallpaperMediaId || null;
        result.wallpaperMode = picked?.wallpaperMode || 'personal';
        break;
      case 'glassTheme':
        result.glassTheme = {
          ...picked,
          shortcuts: picked?.favorites || picked?.shortcuts,
        };
        break;
      case 'widgetLayout':
        result.widgetLayout = picked?.widgetLayout || null;
        result.widgetDragEnabled = Boolean(picked?.widgetDragEnabled);
        break;
      case 'clockPreferences':
        result.clockPreferences = picked;
        break;
      case 'features':
        result.features = picked;
        break;
      case 'customWidgets':
        result.customWidgets = Array.isArray(picked?.customWidgets) ? picked.customWidgets : [];
        result.customWidgetStores =
          picked?.customWidgetStores && typeof picked.customWidgetStores === 'object'
            ? picked.customWidgetStores
            : {};
        break;
      case 'weatherCity':
        result.weatherCity = picked || null;
        break;
      case 'aiSettings':
        result.aiSettings = picked?.aiSettings || { provider: 'gemini', models: {} };
        result.aiCustomCharacters = Array.isArray(picked?.aiCustomCharacters) ? picked.aiCustomCharacters : [];
        break;
      default:
        break;
    }
  }

  return {
    snapshot: result,
    apiKeysChoice,
    allCloud: conflicts.length > 0 && conflicts.every((c) => (choices[c.id] || 'local') === 'cloud'),
  };
}
