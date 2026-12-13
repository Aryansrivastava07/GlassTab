// Session storage keeps Studio attached to the launched tab across worker restarts.
const studioTabKey = tabId => `geminiStudioTab:${tabId}`;
const isBuiltIn = page => studioSites.atOrigin(studioSites.builtIns, page.origin);
const isStudioLaunch = page => isBuiltIn(page) && page.hash === '#glasstab-studio';
const signInOrigins = new Set([
  'https://accounts.google.com', 'https://auth.openai.com', 'https://auth.anthropic.com',
  'https://login.microsoftonline.com', 'https://appleid.apple.com',
]);

// Process navigation and activation in order, even when a storage read is pending.
const tabTasks = new Map();
function inTabOrder(tabId, task) {
  const next = (tabTasks.get(tabId) || Promise.resolve()).then(task);
  const tail = next.catch(() => {});
  tabTasks.set(tabId, tail);
  tail.then(() => { if (tabTasks.get(tabId) === tail) tabTasks.delete(tabId); });
  return next;
}

async function registerCustomSites(sites) {
  if (!sites.length) return;
  const id = 'studio-custom-sites';
  const staticHosts = new Set(studioSites.builtIns.map(site => new URL(site.url).hostname));
  const hosts = sites.map(site => new URL(site.url).hostname).filter(host => !staticHosts.has(host));
  const matches = [...new Set(hosts.map(host => 'https://' + host + '/*'))];
  if (!matches.length) return;
  const config = { id, matches, js: ['studio-sites.js', 'gemini-studio-toolbar.js'], runAt: 'document_end' };
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [id] });
  if (existing.length) await chrome.scripting.updateContentScripts([config]);
  else await chrome.scripting.registerContentScripts([config]);
}

let siteWrites = Promise.resolve();
function withSiteWrite(task) {
  const next = siteWrites.then(task);
  siteWrites = next.catch(() => {});
  return next;
}

async function addSite(message) {
  const name = typeof message.name === 'string' ? message.name.trim() : '';
  if (!name || name.length > 48) return { ok: false, error: 'Enter a name of up to 48 characters.' };
  let page;
  try { page = new URL(message.url); } catch {}
  if (page?.protocol !== 'https:' || page.username || page.password) {
    return { ok: false, error: 'Enter an HTTPS website address without sign-in details.' };
  }

  return withSiteWrite(async () => {
    const sites = await studioSites.saved();
    if (isBuiltIn(page) || studioSites.atOrigin(sites, page.origin)) {
      return { ok: false, error: 'This site is already in your dock.' };
    }
    const updated = [...sites, { name, url: page.href }];
    await registerCustomSites(updated);
    await chrome.storage.local.set({ [studioSites.storageKey]: updated });
    return { ok: true };
  });
}

chrome.runtime.onInstalled.addListener(() =>
  withSiteWrite(async () => registerCustomSites(await studioSites.saved())));

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!['GEMINI_STUDIO_CHECK', 'STUDIO_ADD_SITE', 'STUDIO_PREPARE_LAUNCH'].includes(message?.type)) return;
  if (sender.id !== chrome.runtime.id || sender.frameId !== 0 || sender.tab?.id == null || !sender.url) return;
  const page = new URL(sender.url);
  const key = studioTabKey(sender.tab.id);
  inTabOrder(sender.tab.id, async () => {
    if (sender.origin === chrome.runtime.getURL('').slice(0, -1)) {
      if (message.type === 'STUDIO_ADD_SITE') return addSite(message);
      if (message.type === 'STUDIO_PREPARE_LAUNCH' && (await studioSites.saved()).some(site => site.url === message.url)) {
        await chrome.storage.session.set({ [key]: true });
        return { ok: true };
      }
      return { ok: false };
    }
    if (message.type === 'STUDIO_PREPARE_LAUNCH') return { ok: false };
    if (isStudioLaunch(page)) await chrome.storage.session.set({ [key]: true });
    else if (!(await chrome.storage.session.get(key))[key]) return { ok: false };
    if (!isBuiltIn(page) && !studioSites.atOrigin(await studioSites.saved(), page.origin)) return { ok: false };
    return message.type === 'STUDIO_ADD_SITE' ? addSite(message) : { ok: true };
  }).then(respond, () => respond({ ok: false, error: 'GlassTab could not save this change. Try again.' }));
  return true;
});

chrome.tabs.onRemoved.addListener(tabId => inTabOrder(tabId, () => chrome.storage.session.remove(studioTabKey(tabId))));
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (!change.url) return;
  const page = new URL(change.url);
  const key = studioTabKey(tabId);
  return inTabOrder(tabId, async () => {
    if (isStudioLaunch(page)) return chrome.storage.session.set({ [key]: true });
    if (isBuiltIn(page) || signInOrigins.has(page.origin)) return;
    if (!(await chrome.storage.session.get(key))[key]) return;
    if (!studioSites.atOrigin(await studioSites.saved(), page.origin)) await chrome.storage.session.remove(key);
  });
});
