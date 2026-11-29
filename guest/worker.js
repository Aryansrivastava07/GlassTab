const budgets = new Map([
  ['/api/guest-chat', { feature: 'guest-chat', dailyLimit: 3, siteDailyLimit: 100 }],
  ['/api/guest-talk', { feature: 'guest-talk', dailyLimit: 2, siteDailyLimit: 60 }],
  ['/api/guest-image', { feature: 'guest-image', dailyLimit: 1, siteDailyLimit: 20 }],
]);

function reply(body, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const budget = budgets.get(url.pathname);
    if (!budget) return env.ASSETS.fetch(request);
    const { feature, dailyLimit, siteDailyLimit } = budget;
    if (request.method !== 'POST') return reply({ error: 'Use POST.' }, 405);
    if (request.headers.get('Origin') !== url.origin) return reply({ error: 'Open the GlassTab guest site to chat.' }, 403);
    if (!request.headers.get('Content-Type')?.startsWith('application/json')) return reply({ error: 'Expected JSON.' }, 415);
    // Browser requests include a content length at the Cloudflare edge.
    const size = Number(request.headers.get('Content-Length'));
    if (!Number.isInteger(size) || size < 1 || size > 32768) return reply({ error: 'Message body is missing or too large.' }, 400);
    const data = await request.json().catch(() => null);
    const prompt = typeof data?.prompt === 'string' && data.prompt.trim();
    if (!prompt || prompt.length > 1000) return reply({ error: 'Enter a question of up to 1,000 characters.' }, 400);
    const ip = request.headers.get('CF-Connecting-IP');
    if (!ip) return reply({ error: 'Guest AI is temporarily unavailable.' }, 503);

    try {
      const day = new Date().toISOString().slice(0, 10);
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(day + '/' + ip));
      const uid = 'guest:' + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
      // A single SQLite statement reserves both limits before any inference starts.
      const reservation = await env.USAGE.prepare(
        "INSERT INTO ai_usage (uid, day, feature, attempts) SELECT ?, ?, ?, 1 " +
        "WHERE (SELECT COALESCE(SUM(attempts), 0) FROM ai_usage WHERE day = ? AND feature = ?) < ? " +
        'ON CONFLICT(uid, day, feature) DO UPDATE SET attempts = attempts + 1 WHERE attempts < ? RETURNING attempts'
      ).bind(uid, day, feature, day, feature, siteDailyLimit, dailyLimit).first();
      if (!reservation) return reply({ error: 'The guest ' + feature.slice(6) + ' limit has been reached for today. It resets at midnight UTC.' }, 429);
      if (feature === 'guest-image') {
        const result = await env.AI.run('@cf/black-forest-labs/flux-1-schnell', { prompt, steps: 4 });
        if (!result?.image) throw new Error('Empty image');
        const bytes = Uint8Array.from(atob(result.image), char => char.charCodeAt(0));
        return new Response(bytes, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' } });
      }
      const history = Array.isArray(data.history) ? data.history.slice(-6)
        .filter(item => ['assistant', 'user'].includes(item?.role) && typeof item.text === 'string')
        .map(item => ({ role: item.role, content: item.text.slice(-1200) })) : [];
      const result = await env.AI.run('@cf/meta/llama-3.1-8b-instruct-fast', {
        messages: [{ role: 'system', content: String(data.instruction || 'You are the GlassTab guest assistant.').slice(0, 800) + ' Answer briefly.' }, ...history, { role: 'user', content: prompt }],
        max_tokens: 256,
      });
      if (!result?.response?.trim()) throw new Error('Empty response');
      return reply({ text: result.response.trim(), remaining: dailyLimit - reservation.attempts });
    } catch {
      return reply({ error: 'Guest AI is temporarily unavailable. Please try again later.' }, 503);
    }
  },
};
