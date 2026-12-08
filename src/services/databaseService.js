import {
    doc,
    setDoc,
    getDoc,
    getDocFromServer
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import {
    getCachedUserData,
    cacheUserData,
    updateCachedSpeedDials,
    updateCachedFavorites,
    updateCachedWallpaper,
    updateCachedUserData,
    clearUserCache
} from '../utils/cacheService';
import { getLocalMedia, deleteLocalMedia } from '../utils/localMediaDb';
import { syncMediaToCloud } from './mediaService';
import { getStoredFeatures, saveStoredFeatures } from '../utils/featureToggleService';
import { getGlassTheme, saveGlassTheme } from '../utils/glassThemeService';
import { getClockPreferences, saveAllClockPreferences } from '../utils/clockPreferences';
import { getWallpaperMode, setWallpaperMode } from '../components/DailyWallpaper';
import { getAiSettings, saveAiSettings } from './aiProviderService';
import { getCustomCharacters, CUSTOM_CHARACTERS_STORAGE_KEY } from './aiChatService';
import {
    pushAllApiKeysToCloud,
    pullAllApiKeysFromCloud,
    buildEncryptedApiKeysBundle,
    readApiKeysSnapshotFromCloud,
    applyApiKeysLocally,
    getAllLocalAiKeys,
    maskApiKey,
} from './secureKeyService';
import { runWithoutDirtyTracking } from '../utils/syncDirty';
import { diffSyncSnapshots, buildResolvedSnapshot } from '../utils/syncMerge';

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

const readStoredWidgetLayoutRaw = (userId, fallbackLayout = null) => {
    try {
        const raw = localStorage.getItem(`landing_widget_layout_${userId}`);
        if (raw) return JSON.parse(raw);
    } catch {
        // ignore
    }
    return fallbackLayout || null;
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
    createdAt: null,
    updatedAt: null
};

const getUserDoc = (userId) => doc(db, 'users', userId);

const parseIsoMs = (iso) => {
    if (!iso) return 0;
    const ms = Date.parse(iso);
    return Number.isFinite(ms) ? ms : 0;
};

const ensureFirebaseAuthSession = async (userId) => {
    if (!userId || userId === 'local_guest') {
        const err = new Error('Sign in with your account first to sync with cloud.');
        err.code = 'auth/unauthenticated';
        throw err;
    }
    if (typeof auth?.authStateReady === 'function') {
        await auth.authStateReady();
    }
    if (!auth?.currentUser || auth.currentUser.uid !== userId) {
        const err = new Error('Your sign-in session expired or is missing. Please sign out and sign in again to sync.');
        err.code = 'auth/session-expired';
        throw err;
    }
    return auth.currentUser;
};

const runWithPermissionRetry = async (userId, operation) => {
    const firebaseUser = await ensureFirebaseAuthSession(userId);
    try {
        return await operation();
    } catch (err) {
        if (err?.code === 'permission-denied') {
            try {
                await firebaseUser.getIdToken(true);
                return await operation();
            } catch (retryErr) {
                if (retryErr?.code === 'permission-denied') {
                    const wrapped = new Error(
                        'Cloud permission denied. Please verify your Firestore Security Rules allow authenticated read/write on users/{uid}, or sign out and sign in again.'
                    );
                    wrapped.code = 'permission-denied';
                    throw wrapped;
                }
                throw retryErr;
            }
        }
        throw err;
    }
};

const fetchRemoteUserDoc = async (userId, { allowCacheFallback = false } = {}) => {
    return runWithPermissionRetry(userId, async () => {
        try {
            return await getDocFromServer(getUserDoc(userId));
        } catch (err) {
            if (!allowCacheFallback || err?.code === 'permission-denied' || err?.code?.startsWith?.('auth/')) {
                throw err;
            }
            return await getDoc(getUserDoc(userId));
        }
    });
};

// Ensure local DB has baseline data synchronously (0ms, zero automatic cloud reads/writes)
export const getOrSeedLocalData = (userId) => {
    const uid = userId || 'local_guest';
    let cached = getCachedUserData(uid);
    if (!cached) {
        // Seed from guest only if guest actually made edits; otherwise keep clean unedited default state
        const guest = uid !== 'local_guest' ? getCachedUserData('local_guest') : null;
        const now = new Date().toISOString();
        const guestHasEdits = Boolean(guest && !guest._isDefaultSeed && guest.updatedAt);
        cached = guestHasEdits
            ? { ...DEFAULT_GUEST_DATA, ...guest, _isDefaultSeed: false, updatedAt: guest.updatedAt }
            : { ...DEFAULT_GUEST_DATA, createdAt: now, updatedAt: null, _isDefaultSeed: true };
        cacheUserData(uid, cached);
    }
    return cached;
};

// Stamp updatedAt on local user data when standalone settings/keys change so sync status & auto-sync detect it
export const touchLocalUserData = (userId) => {
    const uid = userId || 'local_guest';
    const existing = getOrSeedLocalData(uid);
    const now = new Date().toISOString();
    const updated = { ...existing, updatedAt: now, _isDefaultSeed: false };
    updateCachedUserData(uid, { updatedAt: now, _isDefaultSeed: false });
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
    const updated = { ...data, speedDials: updatedSpeedDials, updatedAt: now, _isDefaultSeed: false };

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
    const updated = { ...data, speedDials, updatedAt: new Date().toISOString(), _isDefaultSeed: false };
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
    const updated = { ...data, speedDials: updatedSpeedDials, updatedAt: now, _isDefaultSeed: false };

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
    const updated = { ...data, favorites: updatedFavorites, updatedAt: now, _isDefaultSeed: false };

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
    const updated = { ...data, favorites: updatedFavorites, updatedAt: now, _isDefaultSeed: false };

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
        updatedAt: now,
        _isDefaultSeed: false,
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
        updatedAt: now,
        _isDefaultSeed: false,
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

export const buildLocalSyncSnapshot = (userId) => {
    const localData = getOrSeedLocalData(userId);
    const customWidgets = Array.isArray(localData.customWidgets) ? localData.customWidgets : [];
    const currentLayout = readStoredWidgetLayoutRaw(userId, localData.widgetLayout || null);

    let weatherCity = null;
    try {
        weatherCity = localStorage.getItem('weather_city') || null;
    } catch {
        weatherCity = null;
    }

    return sanitizeForFirestore({
        ...DEFAULT_GUEST_DATA,
        ...localData,
        speedDials: Array.isArray(localData.speedDials) ? localData.speedDials : DEFAULT_GUEST_DATA.speedDials,
        favorites: Array.isArray(localData.favorites) ? localData.favorites : DEFAULT_GUEST_DATA.favorites,
        todos: Array.isArray(localData.todos) ? localData.todos : [],
        notes: Array.isArray(localData.notes) ? localData.notes : [],
        vaultNotes: Array.isArray(localData.vaultNotes) ? localData.vaultNotes : [],
        customWidgets,
        customWidgetStores: readCustomWidgetStores(customWidgets),
        wallpaper: localData.wallpaper || null,
        wallpaperId: localData.wallpaperId || null,
        wallpaperType: localData.wallpaperType || 'image',
        wallpaperMediaId: localData.wallpaperMediaId || null,
        wallpaperMode: getWallpaperMode(),
        widgetLayout: currentLayout,
        widgetDragEnabled: readWidgetDragEnabled(),
        features: getStoredFeatures(),
        glassTheme: getGlassTheme(userId),
        clockPreferences: getClockPreferences(),
        dailyFocus: readDailyFocus(userId) ?? localData.dailyFocus ?? null,
        weatherCity: weatherCity,
        aiSettings: getAiSettings(),
        aiCustomCharacters: getCustomCharacters(),
    });
};

const applySnapshotLocally = (userId, sourceData, timestamp) => {
    const merged = {
        ...DEFAULT_GUEST_DATA,
        ...sourceData,
        speedDials: Array.isArray(sourceData.speedDials) ? sourceData.speedDials : DEFAULT_GUEST_DATA.speedDials,
        favorites: Array.isArray(sourceData.favorites) ? sourceData.favorites : DEFAULT_GUEST_DATA.favorites,
        todos: Array.isArray(sourceData.todos) ? sourceData.todos : [],
        notes: Array.isArray(sourceData.notes) ? sourceData.notes : [],
        vaultNotes: Array.isArray(sourceData.vaultNotes) ? sourceData.vaultNotes : [],
        customWidgets: Array.isArray(sourceData.customWidgets) ? sourceData.customWidgets : [],
        updatedAt: timestamp,
        _isDefaultSeed: false,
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

            if (typeof sourceData.widgetDragEnabled === 'boolean') {
                localStorage.setItem('landing_widget_drag_enabled', JSON.stringify(sourceData.widgetDragEnabled));
            }

            if (sourceData.features && typeof sourceData.features === 'object') {
                saveStoredFeatures(sourceData.features);
            }

            if (sourceData.glassTheme && typeof sourceData.glassTheme === 'object') {
                saveGlassTheme(userId, sourceData.glassTheme);
            }

            if (sourceData.clockPreferences && typeof sourceData.clockPreferences === 'object') {
                saveAllClockPreferences(sourceData.clockPreferences);
            }

            if (typeof sourceData.wallpaperMode === 'string') {
                setWallpaperMode(sourceData.wallpaperMode);
            }

            const focusKey = `glasstab_focus_${userId}`;
            if (sourceData.dailyFocus && typeof sourceData.dailyFocus === 'object' && sourceData.dailyFocus.text) {
                localStorage.setItem(focusKey, JSON.stringify(sourceData.dailyFocus));
            } else if ('dailyFocus' in sourceData) {
                localStorage.removeItem(focusKey);
            }
            if (typeof window !== 'undefined') {
                window.dispatchEvent(new Event('glasstab_focus_changed'));
            }

            if (typeof sourceData.weatherCity === 'string' && sourceData.weatherCity.trim()) {
                localStorage.setItem('weather_city', sourceData.weatherCity.trim());
                if (typeof window !== 'undefined') {
                    window.dispatchEvent(
                        new CustomEvent('landing_weather_city_sync', { detail: { city: sourceData.weatherCity.trim() } })
                    );
                }
            } else if ('weatherCity' in sourceData) {
                localStorage.removeItem('weather_city');
            }

            if (sourceData.customWidgetStores && typeof sourceData.customWidgetStores === 'object') {
                for (const [widgetId, storeObj] of Object.entries(sourceData.customWidgetStores)) {
                    if (storeObj && typeof storeObj === 'object') {
                        localStorage.setItem(`${WIDGET_STORE_PREFIX}${widgetId}`, JSON.stringify(storeObj));
                    }
                }
            }

            if (sourceData.aiSettings && typeof sourceData.aiSettings === 'object') {
                saveAiSettings(sourceData.aiSettings);
            }

            if (Array.isArray(sourceData.aiCustomCharacters)) {
                localStorage.setItem(CUSTOM_CHARACTERS_STORAGE_KEY, JSON.stringify(sourceData.aiCustomCharacters));
            }
        } catch {
            // ignore
        }
    });

    return merged;
};

/**
 * Non-destructively inspect Firebase vs Local state without altering local data.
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
    const localUpdatedAt = localData?._isDefaultSeed ? null : (localData?.updatedAt || null);
    const meta = getCloudSyncMeta(userId);

    const snap = await fetchRemoteUserDoc(userId, { allowCacheFallback: true });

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

    const localSnap = buildLocalSyncSnapshot(userId);
    const contentDiff = diffSyncSnapshots(localSnap, remoteData);

    let status = 'in_sync';
    if (!contentDiff.hasConflicts) {
        status = 'in_sync';
    } else if (!baseMs) {
        if (!localMs && remoteMs > 0) status = 'cloud_newer';
        else if (localMs > 0 && remoteMs > 0) status = 'diverged';
        else if (remoteMs > localMs) status = 'cloud_newer';
        else status = 'local_newer';
    } else {
        const localChanged = localMs > baseMs;
        const remoteChanged = remoteMs > baseMs;
        if (localChanged && remoteChanged) status = 'diverged';
        else if (remoteChanged) status = 'cloud_newer';
        else if (localChanged) status = 'local_newer';
        else status = 'local_newer';
    }

    return {
        hasRemote: true,
        localUpdatedAt,
        remoteUpdatedAt,
        remoteSyncedAt,
        baseCloudUpdatedAt: meta.baseCloudUpdatedAt || null,
        conflictCount: contentDiff.conflicts.length,
        status,
    };
};

/**
 * Inspect whether clicking Push Local has merge conflicts with the cloud snapshot.
 */
export const inspectPushConflicts = async (userId) => {
    const snap = await fetchRemoteUserDoc(userId, { allowCacheFallback: false });
    const localData = getOrSeedLocalData(userId);
    const localUpdatedAt = localData?._isDefaultSeed ? null : (localData?.updatedAt || null);

    if (!snap.exists()) {
        return {
            needsResolution: false,
            hasRemote: false,
            alreadyInSync: false,
            localUpdatedAt,
            remoteUpdatedAt: null,
        };
    }

    const remoteData = snap.data() || {};
    const remoteUpdatedAt = remoteData.updatedAt || remoteData.syncedAt || null;
    const remoteSyncedAt = remoteData.syncedAt || remoteData.updatedAt || null;
    const meta = getCloudSyncMeta(userId);

    const baseMs = parseIsoMs(meta.baseCloudUpdatedAt);
    const remoteMs = parseIsoMs(remoteUpdatedAt);

    const [localSnap, remoteApiKeysRes] = await Promise.all([
        Promise.resolve(buildLocalSyncSnapshot(userId)),
        readApiKeysSnapshotFromCloud(userId, remoteData),
    ]);
    const localApiKeys = getAllLocalAiKeys();

    const diff = diffSyncSnapshots(localSnap, remoteData, {
        localApiKeys,
        remoteApiKeys: remoteApiKeysRes.keys,
        maskKey: maskApiKey,
    });

    if (!diff.hasConflicts) {
        if (remoteUpdatedAt) {
            saveCloudSyncMeta(userId, {
                baseCloudUpdatedAt: remoteUpdatedAt,
                remoteSyncedAt: remoteSyncedAt || remoteUpdatedAt,
            });
        }
        return {
            needsResolution: false,
            hasRemote: true,
            alreadyInSync: true,
            localUpdatedAt,
            remoteUpdatedAt,
            remoteSyncedAt,
        };
    }

    // Fast-forward push if cloud hasn't changed since our last synced base
    if (baseMs > 0 && remoteMs <= baseMs) {
        return {
            needsResolution: false,
            hasRemote: true,
            alreadyInSync: false,
            localUpdatedAt,
            remoteUpdatedAt,
            remoteSyncedAt,
        };
    }

    return {
        needsResolution: true,
        hasRemote: true,
        alreadyInSync: false,
        userId,
        localUpdatedAt,
        remoteUpdatedAt,
        remoteSyncedAt,
        baseCloudUpdatedAt: meta.baseCloudUpdatedAt || null,
        localSnapshot: localSnap,
        remoteSnapshot: remoteData,
        localApiKeys,
        remoteApiKeys: remoteApiKeysRes.keys,
        conflicts: diff.conflicts,
        matchingCategories: diff.matchingCategories,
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

    const snap = await fetchRemoteUserDoc(userId, { allowCacheFallback: false });

    if (!snap.exists()) {
        throw new Error('No synced cloud snapshot found yet. Push from a browser first.');
    }

    const remoteData = snap.data() || {};
    const remoteTs = remoteData.updatedAt || remoteData.syncedAt || new Date().toISOString();
    const merged = applySnapshotLocally(userId, remoteData, remoteTs);

    await pullAllApiKeysFromCloud(userId, remoteData);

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
export const pushToAccount = async (userId, { minTimestampMs = 0 } = {}) => {
    await ensureFirebaseAuthSession(userId);

    const baseSnapshot = buildLocalSyncSnapshot(userId);
    let wallpaperUrl = baseSnapshot.wallpaper || null;
    let wallpaperMediaId = baseSnapshot.wallpaperMediaId || null;
    let wallpaperType = baseSnapshot.wallpaperType || 'image';
    const wallpaperId = baseSnapshot.wallpaperId || null;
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

    const pushMs = Math.max(Date.now(), minTimestampMs, parseIsoMs(baseSnapshot.updatedAt));
    const pushTimestamp = new Date(pushMs).toISOString();
    const encryptedApiKeys = await buildEncryptedApiKeysBundle(userId);

    const fullSnapshot = sanitizeForFirestore({
        ...baseSnapshot,
        wallpaper: wallpaperUrl,
        wallpaperId,
        wallpaperType,
        wallpaperMediaId,
        encryptedApiKeys,
        updatedAt: pushTimestamp,
        syncedAt: pushTimestamp,
    });
    delete fullSnapshot._isDefaultSeed;

    await runWithPermissionRetry(userId, () => setDoc(getUserDoc(userId), fullSnapshot));
    await pushAllApiKeysToCloud(userId);

    const cachedSnapshot = { ...fullSnapshot, _isDefaultSeed: false };
    cacheUserData(userId, cachedSnapshot);
    saveCloudSyncMeta(userId, {
        baseCloudUpdatedAt: pushTimestamp,
        lastPushedAt: pushTimestamp,
        remoteSyncedAt: pushTimestamp,
    });
    notifyLocalListeners(userId, cachedSnapshot);

    return {
        pushed: true,
        updatedAt: pushTimestamp,
        syncedAt: pushTimestamp,
        wallpaperUploadNote,
        userData: cachedSnapshot,
    };
};

/**
 * Apply user's per-category conflict choices and sync both Local & Cloud.
 */
export const resolveAndSyncPush = async (userId, inspection, choices = {}) => {
    await ensureFirebaseAuthSession(userId);

    const { snapshot, apiKeysChoice, allCloud } = buildResolvedSnapshot(
        inspection.localSnapshot,
        inspection.remoteSnapshot,
        inspection.conflicts,
        choices
    );

    if (allCloud) {
        const pulled = await pullFromAccount(userId);
        return {
            action: 'pulled',
            updatedAt: pulled.remoteUpdatedAt,
            syncedAt: pulled.remoteSyncedAt,
            userData: pulled.userData,
        };
    }

    let wallpaperUrl = snapshot.wallpaper || null;
    let wallpaperMediaId = snapshot.wallpaperMediaId || null;
    let wallpaperType = snapshot.wallpaperType || 'image';
    const wallpaperId = snapshot.wallpaperId || null;
    let wallpaperUploadNote = null;

    const wallpaperChoice = choices.wallpaper || 'local';
    if (wallpaperChoice === 'cloud') {
        // Clear any conflicting local uploaded media when user explicitly picked cloud wallpaper
        await deleteLocalMedia(`wallpaper_${userId}`).catch(() => {});
        try {
            localStorage.removeItem(`landing_wallpaper_meta_${userId}`);
        } catch {
            // ignore
        }
    } else if (wallpaperId && wallpaperId !== 'preset_default' && !wallpaperUrl && !wallpaperMediaId) {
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

    if (apiKeysChoice === 'cloud' && inspection.remoteApiKeys) {
        applyApiKeysLocally(inspection.remoteApiKeys);
    }

    const minMs = Math.max(
        Date.now(),
        parseIsoMs(inspection.remoteUpdatedAt) + 1,
        parseIsoMs(inspection.localUpdatedAt) + 1
    );
    const pushTimestamp = new Date(minMs).toISOString();
    const encryptedApiKeys = await buildEncryptedApiKeysBundle(userId);

    const finalSnapshot = sanitizeForFirestore({
        ...DEFAULT_GUEST_DATA,
        ...snapshot,
        wallpaper: wallpaperUrl,
        wallpaperId,
        wallpaperType,
        wallpaperMediaId,
        encryptedApiKeys,
        updatedAt: pushTimestamp,
        syncedAt: pushTimestamp,
    });
    delete finalSnapshot._isDefaultSeed;

    await runWithPermissionRetry(userId, () => setDoc(getUserDoc(userId), finalSnapshot));
    await pushAllApiKeysToCloud(userId);

    const mergedLocal = applySnapshotLocally(userId, finalSnapshot, pushTimestamp);
    saveCloudSyncMeta(userId, {
        baseCloudUpdatedAt: pushTimestamp,
        lastPushedAt: pushTimestamp,
        lastPulledAt: pushTimestamp,
        remoteSyncedAt: pushTimestamp,
    });

    notifyLocalListeners(userId, mergedLocal);
    if (typeof window !== 'undefined') {
        window.dispatchEvent(
            new CustomEvent('landing_force_account_sync', {
                detail: { userId, userData: mergedLocal },
            })
        );
    }

    return {
        action: 'merged',
        updatedAt: pushTimestamp,
        syncedAt: pushTimestamp,
        wallpaperUploadNote,
        userData: mergedLocal,
    };
};

// Backward-compatible exports if anything still imports these names
export const syncFromAccount = pullFromAccount;
export const forceRefreshUserData = async (userId) => {
    return getOrSeedLocalData(userId || 'local_guest');
};
