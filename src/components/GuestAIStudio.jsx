import React, { useState } from 'react';
import { Sparkles, X } from 'lucide-react';

export default function GuestAIStudio({ onClose }) {
  const [prompt, setPrompt] = useState('');
  const [answer, setAnswer] = useState('');
  const [remaining, setRemaining] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function ask(event) {
    event.preventDefault();
    if (busy || !prompt.trim()) return;
    setBusy(true);
    setError('');
    setAnswer('');
    try {
      const response = await fetch('/api/guest-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: prompt.trim() }),
        signal: AbortSignal.timeout(45000),
      });
      const data = await response.json();
      if (!response.ok) {
        if (response.status === 429) setRemaining(0);
        setError(data.error || 'Guest chat is unavailable. Please try again later.');
        return;
      }
      setAnswer(data.text);
      setRemaining(data.remaining);
    } catch {
      setError('Could not reach guest chat. Please try again later.');
    } finally {
      setBusy(false);
    }
  }

  return <section className="entry-panel" aria-labelledby="guest-heading">
    <header className="entry-cover">
      <div className="entry-brand"><Sparkles size={18}/>AI Studio · Guest</div>
      <button className="entry-dismiss" aria-label="Back to dashboard" onClick={onClose}><X size={17}/></button>
      <h2 id="guest-heading">Ask GlassTab</h2>
    </header>
    <form className="entry-body grid gap-3" onSubmit={ask}>
      <p className="text-sm text-slate-300">Try three AI questions per network each day. The allowance resets at midnight UTC.</p>
      <label htmlFor="guest-prompt">Your question</label>
      <textarea id="guest-prompt" className="rounded-xl border border-white/20 bg-black/30 p-3" rows={3}
        maxLength={1000} value={prompt} disabled={busy} onChange={event => setPrompt(event.target.value)}/>
      <button className="entry-primary" disabled={busy || !prompt.trim()}>{busy ? 'Thinking…' : 'Ask GlassTab'}</button>
      {error && <p role="alert" className="text-rose-300">{error}</p>}
      <div aria-live="polite">
        {answer && <p className="whitespace-pre-wrap">{answer}</p>}
        {remaining !== null && <p className="mt-2 text-sm text-slate-300">{remaining} guest questions left today.</p>}
      </div>
    </form>
  </section>;
}
