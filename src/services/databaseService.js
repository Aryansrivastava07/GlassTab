import {
    doc,
    setDoc,
    getDoc,
    getDocFromServer
} from 'firebase/firestore';
import { db } from '../firebase';
import {
    getCachedUserData,
    cacheUserData,
    updateCachedSpeedDials,
    updateCachedFavorites,
    updateCachedWallpaper,
    updateCachedUserData,
    clearUserCache
} from '../utils/cacheService';
import { getLocalMedia } from '../utils/localMediaDb';
import { syncMediaToCloud } from './mediaService';
import { getStoredFeatures, saveStoredFeatures } from '../utils/featureToggleService';
import { getGlassTheme, saveGlassTheme } from '../utils/glassThemeService';
import { getClockPreferences, saveAllClockPreferences } from '../utils/clockPreferences';
import { getWallpaperMode, setWallpaperMode } from '../components/DailyWallpaper';
import { getAiSettings, saveAiSettings } from './aiProviderService';
import { getCustomCharacters, CUSTOM_CHARACTERS_STORAGE_KEY } from './aiChatService';
import { pushAllApiKeysToCloud, pullAllApiKeysFromCloud } from './secureKeyService';
import { runWithoutDirtyTracking } from '../utils/syncDirty';

// Local reactive event dispatchers for instant 0ms UI updates across components (manual & configurable auto cloud sync)
const GUEST_DISPATCH_EVENT = 'landing_page_guest_data_changed';
const LOCAL_DISPATCH_EVENT = 'landing_page_local_data_changed';
export const SYNC_STATUS_EVENT = 'landing_cloud_sync_meta_changed';

const CLOUD_SYNC_META_KEY = (uid) => `landing_cloud_sync_meta_${uid}`;
const USER_DATA_CACHE_KEY = (uid) => `landing_page_cache_user_data_${uid}`;
const WIDGET_STORE_PREFIX = 'landing_widget_store_';

const sanitizeForFirestore = (value) => {
    if (value === undefined) return null;
    if (value === null || typeof value !== 'object') return value;
    if (Array.isArray(value)) {
        return value.map((item) => (item === undefined ? null : sanitizeForFirestore(item)));
    }
    const clean = {};
    for (const [k, v] of Object.entries(value)) {
        if (v !== undefined) {
            clean[k] = sanitizeForFirestore(v);
        }
    }
    return clean;
};

const readCustomWidgetStores = (customWidgets = []) => {
    const stores = {};
    try {
        const ids = new Set((Array.isArray(customWidgets) ? customWidgets : []).map((w) => w?.id).filter(Boolean));
        for (let i = 0; i < localStorage.length; i += 1) {
            const key = localStorage.key(i);
            if (key && key.startsWith(WIDGET_STORE_PREFIX)) {
                ids.add(key.slice(WIDGET_STORE_PREFIX.length));
            }
        }
        for (const id of ids) {
            const raw = localStorage.getItem(`${WIDGET_STORE_PREFIX}${id}`);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed && typeof parsed === 'object') {
                    stores[id] = parsed;
                }
            }
        }
    } catch {
        // ignore
    }
    return stores;
};

const readDailyFocus = (userId) => {
    try {
        const raw = localStorage.getItem(`glasstab_focus_${userId || 'local_guest'}`);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
        return null;
    }
};

const readWidgetDragEnabled = () => {
    try {
        const raw = localStorage.getItem('landing_widget_drag_enabled');
        return raw !== null ? Boolean(JSON.parse(raw)) : false;
    } catch {
        return false;
    }
};

const notifyLocalListeners = (userId, data) => {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(
        new CustomEvent(LOCAL_DISPATCH_EVENT, { detail: { userId, data } })
    );
    window.dispatchEvent(
        new CustomEvent(SYNC_STATUS_EVENT, {
            detail: { userId, updatedAt: data?.updatedAt || null }
        })
    );
    if (!userId || userId === 'local_guest') {
        window.dispatchEvent(new CustomEvent(GUEST_DISPATCH_EVENT, { detail: data }));
    }
};

export const getCloudSyncMeta = (userId) => {
    if (!userId || userId === 'local_guest') {
        return { baseCloudUpdatedAt: null, lastPulledAt: null, lastPushedAt: null };
    }
    try {
        const raw = localStorage.getItem(CLOUD_SYNC_META_KEY(userId));
        if (raw) return JSON.parse(raw);
    } catch {
        // ignore
    }
    return { baseCloudUpdatedAt: null, lastPulledAt: null, lastPushedAt: null };
};

export const saveCloudSyncMeta = (userId, partialMeta) => {
    if (!userId || userId === 'local_guest') return;
    try {
        const current = getCloudSyncMeta(userId);
        const next = { ...current, ...partialMeta };
        localStorage.setItem(CLOUD_SYNC_META_KEY(userId), JSON.stringify(next));
        if (typeof window !== 'undefined') {
            window.dispatchEvent(
                new CustomEvent(SYNC_STATUS_EVENT, { detail: { userId, meta: next } })
            );
        }
    } catch {
        // ignore
    }
};

export const DEFAULT_GUEST_DATA = {
    speedDials: [
        { id: 1, name: 'Google', url: 'https://google.com', logo: 'https://www.google.com/s2/favicons?domain=google.com&sz=128' },
        { id: 2, name: 'YouTube', url: 'https://youtube.com', logo: 'https://www.google.com/s2/favicons?domain=youtube.com&sz=128' },
        { id: 3, name: 'GitHub', url: 'https://github.com', logo: 'https://www.google.com/s2/favicons?domain=github.com&sz=128' },
        { id: 4, name: 'ChatGPT', url: 'https://chatgpt.com', logo: 'https://www.google.com/s2/favicons?domain=chatgpt.com&sz=128' },
        { id: 5, name: 'Reddit', url: 'https://reddit.com', logo: 'https://www.google.com/s2/favicons?domain=reddit.com&sz=128' },
        { id: 6, name: 'LinkedIn', url: 'https://linkedin.com', logo: 'https://www.google.com/s2/favicons?domain=linkedin.com&sz=128' },
        { id: 7, name: 'LeetCode', url: 'https://leetcode.com', logo: 'https://www.google.com/s2/favicons?domain=leetcode.com&sz=128' },
    ],
    favorites: [
        { id: 1, name: 'Gmail', url: 'https://mail.google.com', logo: 'https://www.google.com/s2/favicons?domain=mail.google.com&sz=128' },
        { id: 2, name: 'LinkedIn', url: 'https://linkedin.com', logo: 'https://www.google.com/s2/favicons?domain=linkedin.com&sz=128' },
        { id: 3, name: 'ChatGPT', url: 'https://chatgpt.com', logo: 'https://www.google.com/s2/favicons?domain=chatgpt.com&sz=128' },
        { id: 4, name: 'Instagram', url: 'https://instagram.com', logo: 'https://www.google.com/s2/favicons?domain=instagram.com&sz=128' },
    ],
    todos: [],
    notes: [],
    vaultNotes: [],
    customWidgets: [],
    wallpaper: null,
    wallpaperId: null,
    wallpaperType: 'image',
    wallpaperMediaId: null,
    widgetLayout: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
};

const getUserDoc = (userId) => doc(db, 'users', userId);

// Ensure local DB has baseline data synchronously (0ms, zero automatic cloud reads/writes)
export const getOrSeedLocalData = (userId) => {
    const uid = userId || 'local_guest';
    let cached = getCachedUserData(uid);
    if (!cached) {
        // Also seed from guest data if signing in locally for the first time
        const guest = uid !== 'local_guest' ? getCachedUserData('local_guest') : null;
        const now = new Date().toISOString();
        cached = guest
            ? { ...DEFAULT_GUEST_DATA, ...guest, updatedAt: guest.updatedAt || now }
            : { ...DEFAULT_GUEST_DATA, createdAt: now, updatedAt: now };
        cacheUserData(uid, cached);
    }
    return cached;
};

// Stamp updatedAt on local user data when standalone settings/keys change so sync status & auto-sync detect it
export const touchLocalUserData = (userId) => {
    const uid = userId || 'local_guest';
    const existing = getOrSeedLocalData(uid);
    const now = new Date().toISOString();
    const updated = { ...existing, updatedAt: now };
    updateCachedUserData(uid, { updatedAt: now });
    if (typeof window !== 'undefined') {
        window.dispatchEvent(
            new CustomEvent(SYNC_STATUS_EVENT, {
                detail: { userId: uid, updatedAt: now }
            })
        );
    }
    return updated;
};

// Local-only initialization: returns local DB immediately without auto-pulling or auto-pushing Firebase
export const initializeUserData = async (userId) => {
    return getOrSeedLocalData(userId || 'local_guest');
};

export const getUserData = async (userId) => {
    return initializeUserData(userId);
};

// Add speed dial (local only + stamps updatedAt; pushed on manual Push or Auto-Sync)
export const addSpeedDial = async (userId, speedDial) => {
    const uid = userId || 'local_guest';
    const data = getOrSeedLocalData(uid);
    const now = new Date().toISOString();
    const newSpeedDial = {
        ...speedDial,
        id: Date.now(),
        createdAt: now
    };
    const updatedSpeedDials = [...(data.speedDials || []), newSpeedDial];
    const updated = { ...data, speedDials: updatedSpeedDials, updatedAt: now };

    updateCachedSpeedDials(uid, updatedSpeedDials);
    cacheUserData(uid, updated);
    notifyLocalListeners(uid, updated);

    return newSpeedDial;
};

// Move shortcuts without changing their IDs, URLs, order, or unrelated folder memberships.
export const moveSpeedDials = (userId, ids, folder) => {
    const uid = userId || 'local_guest';
    const data = getOrSeedLocalData(uid);
    const selected = new Set(ids);
    const speedDials = data.speedDials.map(item => selected.has(item.id) ? { ...item, folder: folder.trim() } : item);
    const updated = { ...data, speedDials, updatedAt: new Date().toISOString() };
    updateCachedSpeedDials(uid, speedDials);
    cacheUserData(uid, updated);
    notifyLocalListeners(uid, updated);
};

// Delete speed dial (local only + stamps updatedAt)
export const deleteSpeedDial = async (userId, speedDialId) => {
    const uid = userId || 'local_guest';
    const data = getOrSeedLocalData(uid);
    const now = new Date().toISOString();
    const updatedSpeedDials = (data.speedDials || []).filter((dial) => dial.id !== speedDialId);
    const updated = { ...data, speedDials: updatedSpeedDials, updatedAt: now };

    updateCachedSpeedDials(uid, updatedSpeedDials);
    cacheUserData(uid, updated);
    notifyLocalListeners(uid, updated);
};

// Add favorite (local only + stamps updatedAt)
export const addFavorite = async (userId, favorite) => {
    const uid = userId || 'local_guest';
    const data = getOrSeedLocalData(uid);
    const now = new Date().toISOString();
    const newFavorite = {
        ...favorite,
        id: Date.now(),
        createdAt: now
    };
    const updatedFavorites = [...(data.favorites || []), newFavorite];
    const updated = { ...data, favorites: updatedFavorites, updatedAt: now };

    updateCachedFavorites(uid, updatedFavorites);
    cacheUserData(uid, updated);
    notifyLocalListeners(uid, updated);

    return newFavorite;
};

// Delete favorite (local only + stamps updatedAt)
export const deleteFavorite = async (userId, favoriteId) => {
    const uid = userId || 'local_guest';
    const data = getOrSeedLocalData(uid);
    const now = new Date().toISOString();
    const updatedFavorites = (data.favorites || []).filter((fav) => fav.id !== favoriteId);
    const updated = { ...data, favorites: updatedFavorites, updatedAt: now };

    updateCachedFavorites(uid, updatedFavorites);
    cacheUserData(uid, updated);
    notifyLocalListeners(uid, updated);
};

// Update wallpaper (local only + stamps updatedAt; never pushes automatically unless auto-sync is on)
export const updateWallpaper = async (userId, wallpaperUrl, extraMeta = {}) => {
    const uid = userId || 'local_guest';
    const data = getOrSeedLocalData(uid);
    const now = new Date().toISOString();
    const patch = {
        wallpaper: wallpaperUrl,
        ...extraMeta,
        updatedAt: now
    };
    const updated = { ...data, ...patch };

    updateCachedWallpaper(uid, wallpaperUrl);
    updateCachedUserData(uid, patch);
    notifyLocalListeners(uid, updated);
};

// Update user data (local only + stamps updatedAt)
export const updateUserData = async (userId, userData) => {
    const uid = userId || 'local_guest';
    const existing = getOrSeedLocalData(uid);
    const now = new Date().toISOString();
    const payload = {
        ...userData,
        updatedAt: now
    };
    const merged = { ...existing, ...payload };

    updateCachedUserData(uid, payload);
    notifyLocalListeners(uid, merged);
    return merged;
};

// Local-only reactive subscription: emits cached local DB and listens to local updates, cross-tab storage, and manual Pulls.
export const subscribeToUserData = (userId, callback) => {
    const uid = userId || 'local_guest';

    const initial = getOrSeedLocalData(uid);
    let lastSerialized = JSON.stringify(initial);
    callback(initial);

    const emitIfChanged = (nextData) => {
        if (!nextData) return;
        const nextStr = JSON.stringify(nextData);
        if (nextStr !== lastSerialized) {
            lastSerialized = nextStr;
            callback(nextData);
        }
    };

    const localHandler = (e) => {
        if (e.detail?.userId === uid && e.detail?.data) {
            emitIfChanged(e.detail.data);
        }
    };

    const storageHandler = (e) => {
        if (e.key === USER_DATA_CACHE_KEY(uid)) {
            emitIfChanged(getCachedUserData(uid));
        }
    };

    window.addEventListener(LOCAL_DISPATCH_EVENT, localHandler);
    window.addEventListener('storage', storageHandler);

    return () => {
        window.removeEventListener(LOCAL_DISPATCH_EVENT, localHandler);
        window.removeEventListener('storage', storageHandler);
    };
};

// Clear user cache (for logout)
export const clearUserCacheOnLogout = (userId) => {
    clearUserCache(userId);
    if (userId && userId !== 'local_guest') {
        try {
            localStorage.removeItem(CLOUD_SYNC_META_KEY(userId));
        } catch {
            // ignore
        }
    }
};

const parseIsoMs = (iso) => {
    if (!iso) return 0;
    const ms = Date.parse(iso);
    return Number.isFinite(ms) ? ms : 0;
};

/**
 * Non-destructively inspect Firebase vs Local timestamps without altering local state.
 */
export const checkCloudSyncStatus = async (userId) => {
    if (!userId || userId === 'local_guest') {
        return {
            hasRemote: false,
            localUpdatedAt: getOrSeedLocalData('local_guest').updatedAt || null,
            remoteUpdatedAt: null,
            remoteSyncedAt: null,
            baseCloudUpdatedAt: null,
            status: 'guest',
        };
    }

    const localData = getOrSeedLocalData(userId);
    const localUpdatedAt = localData?.updatedAt || null;
    const meta = getCloudSyncMeta(userId);

    let snap;
    try {
        snap = await getDocFromServer(getUserDoc(userId));
    } catch {
        snap = await getDoc(getUserDoc(userId));
    }

    if (!snap.exists()) {
        return {
            hasRemote: false,
            localUpdatedAt,
            remoteUpdatedAt: null,
            remoteSyncedAt: null,
            baseCloudUpdatedAt: meta.baseCloudUpdatedAt || null,
            status: 'cloud_empty',
        };
    }

    const remoteData = snap.data() || {};
    const remoteUpdatedAt = remoteData.updatedAt || remoteData.syncedAt || null;
    const remoteSyncedAt = remoteData.syncedAt || remoteData.updatedAt || null;

    const baseMs = parseIsoMs(meta.baseCloudUpdatedAt);
    const localMs = parseIsoMs(localUpdatedAt);
    const remoteMs = parseIsoMs(remoteUpdatedAt);

    let status = 'in_sync';
    if (!baseMs) {
        if (remoteMs > localMs) status = 'cloud_newer';
        else if (localMs > remoteMs) status = 'local_newer';
        else status = 'in_sync';
    } else {
        const localChanged = localMs > baseMs;
        const remoteChanged = remoteMs > baseMs;
        if (localChanged && remoteChanged) status = 'diverged';
        else if (remoteChanged) status = 'cloud_newer';
        else if (localChanged) status = 'local_newer';
        else status = 'in_sync';
    }

    return {
        hasRemote: true,
        localUpdatedAt,
        remoteUpdatedAt,
        remoteSyncedAt,
        baseCloudUpdatedAt: meta.baseCloudUpdatedAt || null,
        status,
    };
};

/**
 * Manual / Auto PULL: Fetch synced Firebase snapshot from server and apply it into local storage
 * (overwrites local todos, notes, vault, speed dials, favorites, wallpaper, performance/accessibility stats,
 * glass theme, clock preferences, daily focus, custom widgets & stores, weather city, AI settings/characters, and encrypted API keys).
 * AI Studio chat threads stay local.
 */
export const pullFromAccount = async (userId) => {
    if (!userId || userId === 'local_guest') {
        throw new Error('Sign in with your account first to pull from cloud.');
    }

    let snap;
    try {
        snap = await getDocFromServer(getUserDoc(userId));
    } catch {
        snap = await getDoc(getUserDoc(userId));
    }

    if (!snap.exists()) {
        throw new Error('No synced cloud snapshot found yet. Push from a browser first.');
    }

    const remoteData = snap.data() || {};
    const remoteTs = remoteData.updatedAt || remoteData.syncedAt || new Date().toISOString();
    const merged = {
        ...DEFAULT_GUEST_DATA,
        ...remoteData,
        speedDials: Array.isArray(remoteData.speedDials) ? remoteData.speedDials : DEFAULT_GUEST_DATA.speedDials,
        favorites: Array.isArray(remoteData.favorites) ? remoteData.favorites : DEFAULT_GUEST_DATA.favorites,
        todos: Array.isArray(remoteData.todos) ? remoteData.todos : [],
        notes: Array.isArray(remoteData.notes) ? remoteData.notes : [],
        vaultNotes: Array.isArray(remoteData.vaultNotes) ? remoteData.vaultNotes : [],
        customWidgets: Array.isArray(remoteData.customWidgets) ? remoteData.customWidgets : [],
        updatedAt: remoteTs,
    };

    cacheUserData(userId, merged);

    runWithoutDirtyTracking(() => {
        try {
            if (merged.widgetLayout && typeof merged.widgetLayout === 'object') {
                localStorage.setItem(
                    `landing_widget_layout_${userId}`,
                    JSON.stringify(merged.widgetLayout)
                );
            } else {
                localStorage.removeItem(`landing_widget_layout_${userId}`);
            }

            if (typeof remoteData.widgetDragEnabled === 'boolean') {
                localStorage.setItem('landing_widget_drag_enabled', JSON.stringify(remoteData.widgetDragEnabled));
            }

            if (remoteData.features && typeof remoteData.features === 'object') {
                saveStoredFeatures(remoteData.features);
            }

            if (remoteData.glassTheme && typeof remoteData.glassTheme === 'object') {
                saveGlassTheme(userId, remoteData.glassTheme);
            }

            if (remoteData.clockPreferences && typeof remoteData.clockPreferences === 'object') {
                saveAllClockPreferences(remoteData.clockPreferences);
            }

            if (typeof remoteData.wallpaperMode === 'string') {
                setWallpaperMode(remoteData.wallpaperMode);
            }

            const focusKey = `glasstab_focus_${userId}`;
            if (remoteData.dailyFocus && typeof remoteData.dailyFocus === 'object' && remoteData.dailyFocus.text) {
                localStorage.setItem(focusKey, JSON.stringify(remoteData.dailyFocus));
            } else if ('dailyFocus' in remoteData) {
                localStorage.removeItem(focusKey);
            }
            if (typeof window !== 'undefined') {
                window.dispatchEvent(new Event('glasstab_focus_changed'));
            }

            if (typeof remoteData.weatherCity === 'string' && remoteData.weatherCity.trim()) {
                localStorage.setItem('weather_city', remoteData.weatherCity.trim());
                if (typeof window !== 'undefined') {
                    window.dispatchEvent(
                        new CustomEvent('landing_weather_city_sync', { detail: { city: remoteData.weatherCity.trim() } })
                    );
                }
            }

            if (remoteData.customWidgetStores && typeof remoteData.customWidgetStores === 'object') {
                for (const [widgetId, storeObj] of Object.entries(remoteData.customWidgetStores)) {
                    if (storeObj && typeof storeObj === 'object') {
                        localStorage.setItem(`${WIDGET_STORE_PREFIX}${widgetId}`, JSON.stringify(storeObj));
                    }
                }
            }

            if (remoteData.aiSettings && typeof remoteData.aiSettings === 'object') {
                saveAiSettings(remoteData.aiSettings);
            }

            if (Array.isArray(remoteData.aiCustomCharacters)) {
                localStorage.setItem(CUSTOM_CHARACTERS_STORAGE_KEY, JSON.stringify(remoteData.aiCustomCharacters));
            }
        } catch {
            // ignore
        }
    });

    await pullAllApiKeysFromCloud(userId);

    saveCloudSyncMeta(userId, {
        baseCloudUpdatedAt: remoteTs,
        lastPulledAt: new Date().toISOString(),
        remoteSyncedAt: remoteData.syncedAt || remoteTs,
    });

    notifyLocalListeners(userId, merged);
    if (typeof window !== 'undefined') {
        window.dispatchEvent(
            new CustomEvent('landing_force_account_sync', {
                detail: { userId, userData: merged },
            })
        );
    }

    return {
        pulled: true,
        remoteUpdatedAt: remoteTs,
        remoteSyncedAt: remoteData.syncedAt || remoteTs,
        userData: merged,
    };
};

/**
 * Manual / Auto PUSH: Upload complete local state (including todos, notes, vault, speed dials, favorites,
 * layout, wallpaper, uploaded media, performance/accessibility stats, glass theme, clock preferences,
 * daily focus, custom widgets & stores, weather city, AI settings/characters, and encrypted API keys)
 * to Firebase so other browsers can pull it. AI Studio chat threads stay local.
 */
export const pushToAccount = async (userId) => {
    if (!userId || userId === 'local_guest') {
        throw new Error('Sign in with your account first to push to cloud.');
    }

    const localData = getOrSeedLocalData(userId);

    // Ensure latest widgetLayout from localStorage is captured
    let currentLayout = localData.widgetLayout || null;
    try {
        const rawLayout = localStorage.getItem(`landing_widget_layout_${userId}`);
        if (rawLayout) currentLayout = JSON.parse(rawLayout);
    } catch {
        // ignore
    }

    let wallpaperUrl = localData.wallpaper || null;
    let wallpaperMediaId = localData.wallpaperMediaId || null;
    let wallpaperType = localData.wallpaperType || 'image';
    const wallpaperId = localData.wallpaperId || null;
    let wallpaperUploadNote = null;

    // If user uploaded a local image/video wallpaper that hasn't been uploaded to cloud yet, upload it on Push
    if (wallpaperId && wallpaperId !== 'preset_default' && !wallpaperUrl && !wallpaperMediaId) {
        const localKey = `wallpaper_${userId}`;
        const localRec = await getLocalMedia(localKey);
        if (localRec?.blob) {
            const syncRes = await syncMediaToCloud({
                uid: userId,
                file: localRec.blob,
                scope: 'wallpaper',
                mediaId: wallpaperId,
                localKey,
            });
            wallpaperUrl = syncRes.remoteUrl || null;
            wallpaperMediaId = syncRes.firestoreMediaId || null;
            wallpaperType = localRec.mediaType || wallpaperType;
            wallpaperUploadNote = syncRes.note || null;
        }
    }

    const now = new Date().toISOString();
    const localUpdatedAt = localData.updatedAt || now;
    const customWidgets = Array.isArray(localData.customWidgets) ? localData.customWidgets : [];

    const fullSnapshot = sanitizeForFirestore({
        ...DEFAULT_GUEST_DATA,
        ...localData,
        todos: Array.isArray(localData.todos) ? localData.todos : [],
        notes: Array.isArray(localData.notes) ? localData.notes : [],
        vaultNotes: Array.isArray(localData.vaultNotes) ? localData.vaultNotes : [],
        customWidgets,
        customWidgetStores: readCustomWidgetStores(customWidgets),
        wallpaper: wallpaperUrl,
        wallpaperId,
        wallpaperType,
        wallpaperMediaId,
        wallpaperMode: getWallpaperMode(),
        widgetLayout: currentLayout,
        widgetDragEnabled: readWidgetDragEnabled(),
        features: getStoredFeatures(),
        glassTheme: getGlassTheme(userId),
        clockPreferences: getClockPreferences(),
        dailyFocus: readDailyFocus(userId) ?? localData.dailyFocus ?? null,
        weatherCity: (() => {
            try { return localStorage.getItem('weather_city') || null; } catch { return null; }
        })(),
        aiSettings: getAiSettings(),
        aiCustomCharacters: getCustomCharacters(),
        updatedAt: localUpdatedAt,
        syncedAt: now,
    });

    await setDoc(getUserDoc(userId), fullSnapshot);
    await pushAllApiKeysToCloud(userId);

    cacheUserData(userId, fullSnapshot);
    saveCloudSyncMeta(userId, {
        baseCloudUpdatedAt: localUpdatedAt,
        lastPushedAt: now,
        remoteSyncedAt: now,
    });
    notifyLocalListeners(userId, fullSnapshot);

    return {
        pushed: true,
        updatedAt: localUpdatedAt,
        syncedAt: now,
        wallpaperUploadNote,
        userData: fullSnapshot,
    };
};

// Backward-compatible exports if anything still imports these names
export const syncFromAccount = pullFromAccount;
export const forceRefreshUserData = async (userId) => {
    return getOrSeedLocalData(userId || 'local_guest');
};
