// Minimal Graph API sender: POST /{api-version}/{phone-number-id}/messages
export function createWhatsAppClient({
  phoneNumberId,
  accessToken,
  apiVersion = 'v27.0',
  baseUrl = 'https://graph.facebook.com',
  fetchImpl = globalThis.fetch,
  timeoutMs = 10000,
} = {}) {
  async function sendText(to, body) {
    const url = `${baseUrl}/${apiVersion}/${phoneNumberId}/messages`;
    const payload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'text',
      text: { preview_url: false, body },
    };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      const text = await res.text();
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {
        json = { raw: text };
      }
      if (!res.ok) {
        const message = json?.error?.message || `HTTP ${res.status}`;
        console.error('[whatsapp] send failed', res.status, message);
        return { ok: false, status: res.status, error: message, json };
      }
      return { ok: true, status: res.status, json };
    } catch (err) {
      console.error('[whatsapp] send error', err?.message || err);
      return { ok: false, status: 0, error: String(err?.message || err) };
    } finally {
      clearTimeout(timer);
    }
  }

  return { sendText };
}
