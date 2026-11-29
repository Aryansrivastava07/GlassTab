export const tryMode = import.meta.env.MODE === 'guest';

export async function guestReply(action, prompt, history, instruction, signal) {
  const response = await fetch('/api/guest-' + action, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, history, instruction }),
    signal: signal || AbortSignal.timeout(action === 'image' ? 120000 : 45000),
  });
  if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || 'Guest AI is unavailable.');
  if (action === 'image') return { image: await response.blob(), text: '', modelUsed: 'FLUX.1 Schnell' };
  return { ...await response.json(), modelUsed: 'Llama 3.1 8B' };
}

export function startGuestTalk({ signal, instruction, history, onStage, onTurn, onEnd }) {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition || !window.speechSynthesis) throw new Error('Guest Talk requires a browser with speech recognition and speech playback.');
  const mic = new Recognition();
  mic.lang = navigator.language;
  signal.addEventListener('abort', () => {
    mic.onresult = mic.onerror = mic.onend = null;
    mic.abort();
    window.speechSynthesis.cancel();
  }, { once: true });
  let heard = false;
  function listen() {
    if (signal.aborted) return;
    heard = false;
    onStage('Listening');
    try { mic.start(); } catch { onEnd('Could not start the microphone. Tap Talk to retry.'); }
  }
  mic.onerror = event => onEnd(event.error === 'not-allowed' ? 'Allow microphone access to use Talk.' : 'Speech recognition stopped. Tap Talk to retry.');
  mic.onend = () => { if (!heard && !signal.aborted) onEnd('No speech detected. Tap Talk to retry.'); };
  mic.onresult = async event => {
    if (heard || signal.aborted) return;
    heard = true;
    const prompt = event.results[0][0].transcript.trim();
    onStage('Thinking');
    try {
      const reply = await guestReply('talk', prompt, history, instruction, signal);
      if (signal.aborted) return;
      onTurn(prompt, reply.text);
      history.push({ role: 'user', text: prompt }, { role: 'assistant', text: reply.text });
      const speech = new SpeechSynthesisUtterance(reply.text);
      speech.lang = mic.lang;
      speech.onend = () => {
        if (signal.aborted) return;
        if (reply.remaining > 0) listen();
        else onEnd('Daily guest Talk allowance used. It resets at midnight UTC.');
      };
      speech.onerror = () => { if (!signal.aborted) onEnd('Audio playback stopped. The reply is in your conversation.'); };
      onStage('Speaking');
      window.speechSynthesis.speak(speech);
    } catch (error) { if (!signal.aborted) onEnd(error.message); }
  };
  listen();
}
