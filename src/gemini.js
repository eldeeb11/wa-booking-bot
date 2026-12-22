// Free Gemini key, plain REST. Any failure returns null so the bot falls back to
// keyword replies instead of going silent.
export function createGemini({
  apiKey,
  model = 'gemini-3.5-flash-lite',
  baseUrl = 'https://generativelanguage.googleapis.com',
  fetchImpl = globalThis.fetch,
  timeoutMs = 8000,
} = {}) {
  const enabled = Boolean(apiKey);

  async function once(systemInstruction, userText) {
    const url = `${baseUrl}/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const body = {
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents: [{ role: 'user', parts: [{ text: userText }] }],
      generationConfig: { temperature: 0.4, maxOutputTokens: 160 },
    };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!res.ok) {
        console.error('[gemini] http', res.status, 'falling back to keywords');
        return null;
      }
      const json = await res.json();
      const parts = json?.candidates?.[0]?.content?.parts || [];
      const text = parts.map((p) => p?.text || '').join(' ').trim();
      return text || null;
    } catch (err) {
      console.error('[gemini] error', err?.message || err, 'falling back to keywords');
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  // One retry: the free tier returns 503/429 under load, and a booking step must not stall.
  async function ask(systemInstruction, userText) {
    if (!enabled) return null;
    const first = await once(systemInstruction, userText);
    if (first) return first;
    await new Promise((resolve) => setTimeout(resolve, 700));
    return once(systemInstruction, userText);
  }

  return { ask, enabled };
}
