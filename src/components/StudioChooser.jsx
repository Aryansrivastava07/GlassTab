import { useEffect, useRef, useState } from 'react';
import { Asterisk, Bot, MessageCircle, Plus, Sparkles, X } from 'lucide-react';

const icons = { Gemini: Sparkles, ChatGPT: MessageCircle, Claude: Asterisk };

export default function StudioChooser({ signedIn, busy, signInError, onCompanion, onClose }) {
  const { builtIns, saved, storageKey } = globalThis.studioSites;
  const [custom, setCustom] = useState([]);
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const addRef = useRef(null);

  useEffect(() => {
    let current = true;
    const changed = (changes, area) => {
      if (area === 'local' && changes[storageKey]) {
        current = false;
        setCustom(changes[storageKey].newValue || []);
      }
    };
    chrome.storage.onChanged.addListener(changed);
    saved().then(sites => { if (current) setCustom(sites); })
      .catch(() => setError('Saved AI sites could not be loaded.'));
    return () => { current = false; chrome.storage.onChanged.removeListener(changed); };
  }, [saved, storageKey]);

  async function openCustom(site) {
    setError('');
    const reply = await chrome.runtime.sendMessage({ type: 'STUDIO_PREPARE_LAUNCH', url: site.url }).catch(() => null);
    if (reply?.ok) location.assign(site.url);
    else setError('Could not open this saved site. Reload GlassTab and try again.');
  }
  function closeForm() {
    setAdding(false);
    setError('');
    requestAnimationFrame(() => addRef.current?.focus());
  }
  async function addSite(event) {
    event.preventDefault();
    if (saving) return;
    const values = new FormData(event.currentTarget);
    setSaving(true);
    setError('');
    const result = await chrome.runtime.sendMessage({
      type: 'STUDIO_ADD_SITE', name: values.get('name'), url: values.get('url').trim(),
    }).catch(() => null);
    setSaving(false);
    if (result?.ok) closeForm();
    else setError(result?.error || 'Could not save this site. Please try again.');
  }

  return <section className="entry-panel studio-chooser" aria-labelledby="studio-choice-heading">
    <header className="entry-cover">
      <div className="entry-brand"><Sparkles size={18} aria-hidden="true" />AI Studio</div>
      <button className="entry-dismiss" aria-label="Back to dashboard" onClick={onClose}><X size={17}/></button>
      <h2 id="studio-choice-heading">{adding ? 'Add an AI site' : 'Choose your AI'}</h2>
    </header>
    <div className="entry-body">
      {adding ? <form className="studio-site-form" onSubmit={addSite}>
        <label>Name<input name="name" autoFocus maxLength={48} required placeholder="Perplexity" /></label>
        <label>Website<input name="url" type="url" required placeholder="https://www.perplexity.ai" /></label>
        <div><button type="button" onClick={closeForm}>Cancel</button>
          <button className="entry-primary" disabled={saving}>{saving ? 'Saving…' : 'Save site'}</button></div>
      </form> : <div className="studio-site-grid" aria-label="AI choices">
        {builtIns.map(site => {
          const Icon = icons[site.name];
          return <a className="studio-site-tile" key={site.url} href={site.url + '#glasstab-studio'}>
            <span className="studio-site-icon" data-site={site.name}><Icon size={21} aria-hidden="true" /></span>
            <strong>{site.name}</strong>
          </a>;
        })}
        {custom.map(site => <button className="studio-site-tile" key={site.url} onClick={() => openCustom(site)}>
          <span className="studio-site-icon" aria-hidden="true">{Array.from(site.name)[0].toUpperCase()}</span>
          <strong>{site.name}</strong>
        </button>)}
        <button className="studio-site-tile" disabled={busy} onClick={onCompanion}>
          <span className="studio-site-icon" data-site="Ginnie"><Bot size={21} aria-hidden="true" /></span>
          <strong>Ginnie</strong>
          <small>{signedIn ? 'GlassTab companion' : busy ? 'Signing in…' : 'Sign in with Google'}</small>
        </button>
        <button className="studio-site-tile studio-site-add" ref={addRef} onClick={() => { setError(''); setAdding(true); }}>
          <span className="studio-site-icon"><Plus size={21} aria-hidden="true" /></span><strong>Add AI</strong>
        </button>
      </div>}
      {(error || signInError) && <p role="alert" className="mt-3 text-sm text-rose-300">{error || signInError}</p>}
    </div>
  </section>;
}
