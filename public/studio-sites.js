// Shared by the dashboard, extension worker, and isolated toolbar script.
globalThis.studioSites = (() => {
  const builtIns = [
    { name: 'Gemini', url: 'https://gemini.google.com/app', mark: '✦' },
    { name: 'ChatGPT', url: 'https://chatgpt.com/', mark: 'G' },
    { name: 'Claude', url: 'https://claude.ai/new', mark: '✳' },
  ];
  const storageKey = 'studioCustomSites';
  const atOrigin = (sites, origin) => sites.some(site => new URL(site.url).origin === origin);
  async function saved() {
    return (await chrome.storage.local.get(storageKey))[storageKey] || [];
  }
  return { builtIns, storageKey, atOrigin, saved };
})();
