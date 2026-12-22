import { createHmac, timingSafeEqual } from 'node:crypto';

const MAX_BODY_BYTES = 1024 * 1024;

export function verifySignature(rawBody, header, appSecret) {
  if (!header || !appSecret) return false;
  const expected = `sha256=${createHmac('sha256', appSecret).update(rawBody).digest('hex')}`;
  const a = Buffer.from(String(header));
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function send(res, status, body, contentType = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': contentType, 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

export function createApp({ config, store, seen, whatsapp, bot, log = console }) {
  let queue = Promise.resolve();
  const enqueue = (task) => {
    queue = queue.then(task).catch((err) => log.error('[app] task failed', err?.message || err));
    return queue;
  };

  async function processPayload(payload) {
    const entries = Array.isArray(payload?.entry) ? payload.entry : [];
    for (const entry of entries) {
      const changes = Array.isArray(entry?.changes) ? entry.changes : [];
      for (const change of changes) {
        const value = change?.value || {};
        const messages = Array.isArray(value.messages) ? value.messages : [];
        // Status callbacks (sent / delivered / read) carry no messages and are ignored.
        for (const msg of messages) {
          if (!msg?.from || !msg?.id) continue;
          if (!seen.claim(msg.id)) continue;
          const pnid = value?.metadata?.phone_number_id || '-';
          if (msg.type !== 'text' || !msg.text?.body) {
            log.log(`[inbound] from=${msg.from} type=${msg.type} id=${msg.id} pnid=${pnid}`);
            await whatsapp.sendText(msg.from, botTextOnly());
            continue;
          }
          log.log(`[inbound] from=${msg.from} type=text textLen=${msg.text.body.length} id=${msg.id} pnid=${pnid}`);
          try {
            const reply = await bot.handle({ from: msg.from, text: msg.text.body, name: msg.profile?.name });
            const result = await whatsapp.sendText(msg.from, reply);
            log.log(`[outbound] to=${msg.from} ok=${result.ok} replyLen=${reply.length}`);
          } catch (err) {
            log.error('[app] reply failed', err?.message || err);
          }
        }
      }
    }
  }

  let textOnlyReply = 'معلش، أنا بفهم الرسايل المكتوبة بس.';
  function botTextOnly() {
    return textOnlyReply;
  }
  function setTextOnlyReply(text) {
    textOnlyReply = text;
  }

  async function handler(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname.replace(/\/+$/, '') || '/';

    if (req.method === 'GET' && path === '/health') {
      return send(res, 200, JSON.stringify({ ok: true, uptime: Math.round(process.uptime()) }), 'application/json');
    }

    if (req.method === 'GET' && path === '/webhook') {
      const mode = url.searchParams.get('hub.mode');
      const token = url.searchParams.get('hub.verify_token');
      const challenge = url.searchParams.get('hub.challenge') || '';
      const matched = Boolean(mode === 'subscribe' && config.verifyToken && token === config.verifyToken);
      // Logged so a failed Meta handshake is visible: length and match, never the token.
      log.log(
        `[webhook] verify mode=${mode || '-'} tokenLen=${(token || '').length} expectedLen=${config.verifyToken.length} match=${matched}`,
      );
      if (matched) {
        return send(res, 200, challenge);
      }
      return send(res, 403, 'Forbidden');
    }

    if (req.method === 'POST' && path === '/webhook') {
      let raw;
      try {
        raw = await readBody(req);
      } catch {
        return send(res, 413, 'Payload too large');
      }
      if (!verifySignature(raw, req.headers['x-hub-signature-256'], config.appSecret)) {
        log.warn?.('[app] rejected webhook: bad signature');
        return send(res, 401, 'Invalid signature');
      }
      let payload;
      try {
        payload = JSON.parse(raw.toString('utf8'));
      } catch {
        return send(res, 400, 'Invalid JSON');
      }
      // Answer Meta immediately; the reply is sent afterwards so a slow model
      // never turns into a webhook retry.
      enqueue(() => processPayload(payload));
      return send(res, 200, 'EVENT_RECEIVED');
    }

    if (req.method === 'GET' && path === '/bookings') {
      const token = config.bookingsToken;
      if (!token || req.headers['x-admin-token'] !== token) return send(res, 404, 'Not found');
      return send(res, 200, JSON.stringify({ count: bot.bookings.length, bookings: bot.bookings }), 'application/json');
    }

    return send(res, 404, 'Not found');
  }

  return { handler, whenIdle: () => queue, setTextOnlyReply };
}
