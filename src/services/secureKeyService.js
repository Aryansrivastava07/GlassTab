import { doc, getDoc, getDocFromServer, setDoc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { notifyLocalSettingChanged } from '../utils/syncDirty';

// Storage keys
export const GEMINI_API_KEY_STORAGE = 'landing_gemini_api_key';
export const VOICE_API_KEY_STORAGE = 'glasstab_gemini_live_key';
export const AI_PROVIDER_KEY_IDS = ['openai', 'grok', 'claude', 'openrouter', 'groqcloud'];
const providerKeyName = (provider) => `landing_ai_api_key_${provider}`;
const APP_PEPPER = 'GlassTab_v2_SecureKey_Pepper_2026';

// Helper encoders
const enc = new TextEncoder();
const dec = new TextDecoder();

function bufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBuffer(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

/**
 * Derives an AES-GCM 256-bit encryption key using PBKDF2.
 * Combines the user's UID with the application pepper so every user has an isolated cryptographic key.
 */
async function getDerivedAesKey(userId, saltBytes) {
  const keyMaterial = enc.encode(`${userId}::${APP_PEPPER}`);
  const importedKey = await crypto.subtle.importKey(
    'raw',
    keyMaterial,
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: 100000,
      hash: 'SHA-256',
    },
    importedKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Encrypts a plain API key using AES-GCM-256 with a unique random IV and Salt per encryption.
 * In Firestore, this appears as completely unreadable ciphertext.
 */
export async function encryptApiKey(plainKey, userId) {
  if (!plainKey || !plainKey.trim() || !userId || userId === 'local_guest') {
    return null;
  }

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aesKey = await getDerivedAesKey(userId, salt);

  const ciphertextBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    enc.encode(plainKey.trim())
  );

  return {
    ciphertext: bufferToBase64(ciphertextBuffer),
    iv: bufferToBase64(iv),
    salt: bufferToBase64(salt),
    algorithm: 'AES-GCM-256',
  };
}

/**
 * Decrypts an AES-GCM-256 encrypted payload into the original plain API key.
 */
export async function decryptApiKey(encryptedPayload, userId) {
  if (
    !encryptedPayload ||
    !encryptedPayload.ciphertext ||
    !encryptedPayload.iv ||
    !encryptedPayload.salt ||
    !userId ||
    userId === 'local_guest'
  ) {
    return '';
  }

  try {
    const salt = new Uint8Array(base64ToBuffer(encryptedPayload.salt));
    const iv = new Uint8Array(base64ToBuffer(encryptedPayload.iv));
    const ciphertext = base64ToBuffer(encryptedPayload.ciphertext);

    const aesKey = await getDerivedAesKey(userId, salt);
    const decryptedBuffer = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      aesKey,
      ciphertext
    );

    return dec.decode(decryptedBuffer);
  } catch (err) {
    console.warn('Failed to decrypt API key from cloud payload:', err);
    return '';
  }
}

/**
 * Mask an API key for safe UI display (e.g. AIzaSy••••••••••••34a1).
 */
export function maskApiKey(apiKey) {
  if (!apiKey || typeof apiKey !== 'string' || apiKey.trim().length < 8) {
    return '';
  }
  const clean = apiKey.trim();
  const prefix = clean.slice(0, 6);
  const suffix = clean.slice(-4);
  return `${prefix}${'•'.repeat(14)}${suffix}`;
}

/**
 * Synchronous local getter for 0ms startup.
 */
export function getLocalGeminiApiKey() {
  try {
    return localStorage.getItem(GEMINI_API_KEY_STORAGE) || '';
  } catch {
    return '';
  }
}

/**
 * Saves the Gemini API key locally and syncs it encrypted (AES-256) to Firestore.
 */
export async function saveAndSyncGeminiKey(plainKey, userId) {
  const clean = (plainKey || '').trim();

  // 1. Save locally
  try {
    if (!clean) {
      localStorage.removeItem(GEMINI_API_KEY_STORAGE);
    } else {
      localStorage.setItem(GEMINI_API_KEY_STORAGE, clean);
    }
  } catch (err) {
    console.warn('Could not write API key to localStorage:', err);
  }

  // 2. Dispatch cross-component event
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('landing_gemini_key_changed', {
        detail: { key: clean, masked: maskApiKey(clean) },
      })
    );
  }
  notifyLocalSettingChanged('apiKey');

  // 3. Encrypt and sync to Cloud Firestore if signed in
  if (userId && userId !== 'local_guest') {
    try {
      const keyDocRef = doc(db, 'users', userId, 'private', 'geminiKey');
      if (!clean) {
        await setDoc(keyDocRef, { encrypted: null, updatedAt: new Date().toISOString() });
      } else {
        const encrypted = await encryptApiKey(clean, userId);
        if (encrypted) {
          await setDoc(
            keyDocRef,
            {
              encrypted,
              updatedAt: new Date().toISOString(),
              version: '2.0.2',
            },
            { merge: true }
          );
        }
      }
    } catch (err) {
      console.warn('Failed to sync encrypted API key to Firestore:', err);
    }
  }

  return clean;
}

/**
 * Fetches and decrypts the user's Gemini key from Firestore on login.
 */
export async function fetchAndRestoreGeminiKeyFromCloud(userId) {
  if (!userId || userId === 'local_guest') return getLocalGeminiApiKey();

  try {
    const keyDocRef = doc(db, 'users', userId, 'private', 'geminiKey');
    const snap = await getDoc(keyDocRef);
    if (snap.exists()) {
      const data = snap.data();
      if (data?.encrypted) {
        const decrypted = await decryptApiKey(data.encrypted, userId);
        if (decrypted && decrypted.trim().length > 10) {
          localStorage.setItem(GEMINI_API_KEY_STORAGE, decrypted.trim());
          if (typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent('landing_gemini_key_changed', {
                detail: { key: decrypted.trim(), masked: maskApiKey(decrypted.trim()) },
              })
            );
          }
          return decrypted.trim();
        }
      }
    }
  } catch (err) {
    console.warn('Could not restore encrypted key from Firestore:', err);
  }

  return getLocalGeminiApiKey();
}

/**
 * Real-time listener for multi-device sync (e.g. key added on Laptop automatically decrypts on Desktop).
 */
export function subscribeToCloudGeminiKey(userId, callback) {
  if (!userId || userId === 'local_guest') {
    callback(getLocalGeminiApiKey());
    return () => {};
  }

  // First callback with local cache
  callback(getLocalGeminiApiKey());

  try {
    const keyDocRef = doc(db, 'users', userId, 'private', 'geminiKey');
    const unsubscribe = onSnapshot(
      keyDocRef,
      async (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          if (data?.encrypted) {
            const decrypted = await decryptApiKey(data.encrypted, userId);
            if (decrypted && decrypted.trim().length > 10) {
              localStorage.setItem(GEMINI_API_KEY_STORAGE, decrypted.trim());
              if (typeof window !== 'undefined') {
                window.dispatchEvent(
                  new CustomEvent('landing_gemini_key_changed', {
                    detail: { key: decrypted.trim(), masked: maskApiKey(decrypted.trim()) },
                  })
                );
              }
              callback(decrypted.trim());
              return;
            }
          } else if (data?.encrypted === null) {
            localStorage.removeItem(GEMINI_API_KEY_STORAGE);
            if (typeof window !== 'undefined') {
              window.dispatchEvent(
                new CustomEvent('landing_gemini_key_changed', {
                  detail: { key: '', masked: '' },
                })
              );
            }
            callback('');
            return;
          }
        }
        callback(getLocalGeminiApiKey());
      },
      (err) => {
        console.warn('Cloud Gemini key listener warning:', err.message);
      }
    );
    return () => unsubscribe();
  } catch (err) {
    console.warn('Could not establish cloud key subscription:', err);
    return () => {};
  }
}

export function getLocalVoiceApiKey() {
  try {
    return localStorage.getItem(VOICE_API_KEY_STORAGE) || '';
  } catch {
    return '';
  }
}

export function saveLocalVoiceApiKey(plainKey) {
  const clean = (plainKey || '').trim();
  try {
    if (clean) localStorage.setItem(VOICE_API_KEY_STORAGE, clean);
    else localStorage.removeItem(VOICE_API_KEY_STORAGE);
  } catch {
    // ignore
  }
  notifyLocalSettingChanged('voiceKey');
  return clean;
}

export function getAllLocalAiKeys() {
  const providers = {};
  for (const id of AI_PROVIDER_KEY_IDS) {
    try {
      providers[id] = (localStorage.getItem(providerKeyName(id)) || '').trim();
    } catch {
      providers[id] = '';
    }
  }
  return {
    gemini: getLocalGeminiApiKey().trim(),
    voiceKey: getLocalVoiceApiKey().trim(),
    providers,
  };
}

export function applyApiKeysLocally({ gemini = '', voiceKey = '', providers = {} } = {}) {
  const cleanGemini = typeof gemini === 'string' ? gemini.trim() : '';
  const cleanVoice = typeof voiceKey === 'string' ? voiceKey.trim() : '';

  try {
    if (cleanGemini) localStorage.setItem(GEMINI_API_KEY_STORAGE, cleanGemini);
    else localStorage.removeItem(GEMINI_API_KEY_STORAGE);

    if (cleanVoice) localStorage.setItem(VOICE_API_KEY_STORAGE, cleanVoice);
    else localStorage.removeItem(VOICE_API_KEY_STORAGE);

    const provMap = providers && typeof providers === 'object' ? providers : {};
    for (const id of AI_PROVIDER_KEY_IDS) {
      const val = typeof provMap[id] === 'string' ? provMap[id].trim() : '';
      if (val) localStorage.setItem(providerKeyName(id), val);
      else localStorage.removeItem(providerKeyName(id));
    }
  } catch (err) {
    console.warn('Could not apply API keys locally:', err);
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('landing_gemini_key_changed', {
        detail: { key: cleanGemini, masked: maskApiKey(cleanGemini) },
      })
    );
    window.dispatchEvent(
      new CustomEvent('landing_ai_provider_key_changed', { detail: { provider: 'all' } })
    );
  }
}

export async function buildEncryptedApiKeysBundle(userId) {
  if (!userId || userId === 'local_guest') return null;
  const { gemini, voiceKey, providers } = getAllLocalAiKeys();
  const now = new Date().toISOString();

  const encryptedGemini = gemini ? await encryptApiKey(gemini, userId) : null;
  const hasOtherKeys = Boolean(voiceKey || Object.values(providers).some(Boolean));
  const encryptedAiKeys = hasOtherKeys
    ? await encryptApiKey(JSON.stringify({ voiceKey, providers }), userId)
    : null;

  return {
    gemini: encryptedGemini,
    aiKeys: encryptedAiKeys,
    updatedAt: now,
    version: '2.0.2',
  };
}

export async function saveAndSyncAllAiKeys(userId) {
  if (!userId || userId === 'local_guest') return;
  const { voiceKey, providers } = getAllLocalAiKeys();
  const payload = JSON.stringify({ voiceKey, providers });
  const keyDocRef = doc(db, 'users', userId, 'private', 'aiKeys');
  const hasAny = Boolean(voiceKey || Object.values(providers).some(Boolean));

  if (!hasAny) {
    await setDoc(keyDocRef, { encrypted: null, updatedAt: new Date().toISOString(), version: '2.0.2' });
    return;
  }

  const encrypted = await encryptApiKey(payload, userId);
  if (encrypted) {
    await setDoc(
      keyDocRef,
      { encrypted, updatedAt: new Date().toISOString(), version: '2.0.2' },
      { merge: true }
    );
  }
}

export async function pushAllApiKeysToCloud(userId) {
  if (!userId || userId === 'local_guest') return { privateSynced: false };
  const { gemini } = getAllLocalAiKeys();
  try {
    const geminiDocRef = doc(db, 'users', userId, 'private', 'geminiKey');
    if (!gemini) {
      await setDoc(geminiDocRef, { encrypted: null, updatedAt: new Date().toISOString(), version: '2.0.2' });
    } else {
      const encrypted = await encryptApiKey(gemini, userId);
      if (encrypted) {
        await setDoc(
          geminiDocRef,
          { encrypted, updatedAt: new Date().toISOString(), version: '2.0.2' },
          { merge: true }
        );
      }
    }
    await saveAndSyncAllAiKeys(userId);
    return { privateSynced: true };
  } catch (err) {
    // Do not fail the main cloud snapshot push if /users/{uid}/private/* rules are not yet deployed;
    // the AES-256 encrypted bundle inside the main user document still preserves all keys securely.
    console.warn('Private subcollection key sync skipped (using encrypted snapshot bundle):', err?.code || err?.message || err);
    return { privateSynced: false, error: err };
  }
}

export async function readApiKeysSnapshotFromCloud(userId, remoteUserData = null) {
  const emptyResult = {
    foundGemini: false,
    foundAiKeys: false,
    keys: {
      gemini: '',
      voiceKey: '',
      providers: Object.fromEntries(AI_PROVIDERS_LIST_INIT()),
    },
  };
  if (!userId || userId === 'local_guest') return emptyResult;

  const readServerOrCache = async (ref) => {
    try {
      return await getDocFromServer(ref);
    } catch (err) {
      if (err?.code === 'permission-denied') throw err;
      return await getDoc(ref);
    }
  };

  let foundGemini = false;
  let foundAiKeys = false;
  let gemini = '';
  let voiceKey = '';
  const providers = Object.fromEntries(AI_PROVIDERS_LIST_INIT());

  // 1. Try reading from /users/{uid}/private/* subcollection first
  try {
    const geminiSnap = await readServerOrCache(doc(db, 'users', userId, 'private', 'geminiKey'));
    if (geminiSnap.exists()) {
      foundGemini = true;
      const data = geminiSnap.data();
      if (data?.encrypted) {
        const decrypted = (await decryptApiKey(data.encrypted, userId)).trim();
        if (decrypted.length > 10) gemini = decrypted;
      }
    }
  } catch (err) {
    console.warn('Could not read private/geminiKey from cloud:', err?.code || err?.message);
  }

  try {
    const aiKeysSnap = await readServerOrCache(doc(db, 'users', userId, 'private', 'aiKeys'));
    if (aiKeysSnap.exists()) {
      foundAiKeys = true;
      const data = aiKeysSnap.data();
      if (data?.encrypted) {
        const decryptedJson = await decryptApiKey(data.encrypted, userId);
        if (decryptedJson) {
          const parsed = JSON.parse(decryptedJson);
          if (parsed && typeof parsed === 'object') {
            voiceKey = typeof parsed.voiceKey === 'string' ? parsed.voiceKey.trim() : '';
            const pMap = parsed.providers && typeof parsed.providers === 'object' ? parsed.providers : {};
            for (const id of AI_PROVIDER_KEY_IDS) {
              providers[id] = typeof pMap[id] === 'string' ? pMap[id].trim() : '';
            }
          }
        }
      }
    }
  } catch (err) {
    console.warn('Could not read private/aiKeys from cloud:', err?.code || err?.message);
  }

  // 2. Fallback / supplement from main user snapshot encryptedApiKeys bundle
  const bundle = remoteUserData?.encryptedApiKeys;
  if (bundle && typeof bundle === 'object') {
    if (!foundGemini && 'gemini' in bundle) {
      foundGemini = true;
      if (bundle.gemini) {
        const decrypted = (await decryptApiKey(bundle.gemini, userId)).trim();
        if (decrypted.length > 10) gemini = decrypted;
      }
    }
    if (!foundAiKeys && 'aiKeys' in bundle) {
      foundAiKeys = true;
      if (bundle.aiKeys) {
        const decryptedJson = await decryptApiKey(bundle.aiKeys, userId);
        if (decryptedJson) {
          try {
            const parsed = JSON.parse(decryptedJson);
            if (parsed && typeof parsed === 'object') {
              voiceKey = typeof parsed.voiceKey === 'string' ? parsed.voiceKey.trim() : '';
              const pMap = parsed.providers && typeof parsed.providers === 'object' ? parsed.providers : {};
              for (const id of AI_PROVIDER_KEY_IDS) {
                providers[id] = typeof pMap[id] === 'string' ? pMap[id].trim() : '';
              }
            }
          } catch {
            // ignore malformed payload
          }
        }
      }
    }
  }

  return {
    foundGemini,
    foundAiKeys,
    keys: { gemini, voiceKey, providers },
  };
}

function AI_PROVIDERS_LIST_INIT() {
  return AI_PROVIDER_KEY_IDS.map((id) => [id, '']);
}

export async function pullAllApiKeysFromCloud(userId, remoteUserData = null) {
  if (!userId || userId === 'local_guest') return;

  const currentLocal = getAllLocalAiKeys();
  const { foundGemini, foundAiKeys, keys } = await readApiKeysSnapshotFromCloud(userId, remoteUserData);

  if (!foundGemini && !foundAiKeys) {
    return;
  }

  applyApiKeysLocally({
    gemini: foundGemini ? keys.gemini : currentLocal.gemini,
    voiceKey: foundAiKeys ? keys.voiceKey : currentLocal.voiceKey,
    providers: foundAiKeys ? keys.providers : currentLocal.providers,
  });
}
