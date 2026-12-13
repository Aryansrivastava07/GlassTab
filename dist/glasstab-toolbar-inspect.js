(async () => {
  const manifest = chrome.runtime.getManifest();
  const declaration = manifest.content_scripts?.find(entry => entry.js.includes('gemini-studio-toolbar.js'));
  const relay = manifest.web_accessible_resources?.some(entry => entry.resources.includes('studio-return.html'));
  if (location.hash === '#reload-extension') {
    const disk = await (await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' })).json();
    if (!declaration && disk.content_scripts?.some(c => c.js.includes('gemini-studio-toolbar.js'))) {
      chrome.runtime.reload();
    }
    return;
  }
  if (location.hash === '#refresh-marked') {
    if (declaration?.run_at !== 'document_end' || !relay) throw new Error('Toolbar still unregistered');
    const marked = (await chrome.tabs.query({ url: 'https://gemini.google.com/*' })).filter(t => t.url === 'https://gemini.google.com/app#glasstab-studio');
    if (marked.length !== 1) throw new Error('Expected one Studio launch');
    const tabId = marked[0].id;
    await chrome.tabs.reload(tabId);
    for (let i = 0; i < 55; i++) {
      const tab = await chrome.tabs.get(tabId);
      const key = 'geminiStudioTab:' + tabId;
      if (tab.status === 'complete' && tab.url?.startsWith('https://gemini.google.com/') && new URL(tab.url).hash !== '#glasstab-studio' && (await chrome.storage.session.get(key))[key] === true) {
        document.title = 'GlassTab toolbar check | fixed - registered script ran on original Gemini tab';
        document.querySelector('p').textContent = document.title;
        setTimeout(() => window.close(),3000);
        return;
      }
      await new Promise(resolve => setTimeout(resolve,400));
    }
    document.title = 'GlassTab toolbar check | reloaded but Gemini activation unverified';
    setTimeout(() => window.close(),3000);
    return;
  }
  const granted = await chrome.permissions.contains({ origins: ['https://gemini.google.com/*'] });
  const tabs = await chrome.tabs.query({ url: 'https://gemini.google.com/*' });
  const marked = tabs.filter(t => new URL(t.url).hash === '#glasstab-studio');
  const keys = marked.map(t => 'geminiStudioTab:' + t.id);
  const sessions = keys.length ? await chrome.storage.session.get(keys) : {};
  document.title = 'GlassTab toolbar check | manifest=' + (declaration?.run_at ?? 'missing') + ' return=' + !!relay + ' granted=' + granted + ' marked=' + marked.length + ' registered=' + Object.keys(sessions).length;
  document.querySelector('p').textContent = document.title;
  setTimeout(() => window.close(), 15000);
})().catch(() => { document.title = 'GlassTab toolbar check | unavailable'; setTimeout(() => window.close(),15000); });

