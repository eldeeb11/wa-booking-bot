import http from 'node:http';
import { createHmac } from 'node:crypto';
import { ConversationStore, SeenStore } from '../src/state.js';
import { createBot } from '../src/bot.js';
import { createApp } from '../src/app.js';

const silent = { log() {}, warn() {}, error() {} };

export const BASE_CONFIG = {
  verifyToken: 'test-verify-token',
  appSecret: 'test-app-secret',
  accessToken: 'test-access-token',
  phoneNumberId: '1234567890',
  graphApiVersion: 'v27.0',
  services: ['تنظيف منازل', 'صيانة تكييف', 'كهرباء'],
  bookingsToken: '',
  stateTtlMinutes: 30,
};

export async function startHarness({ config = {}, gemini, understanding, ttlMs } = {}) {
  const cfg = { ...BASE_CONFIG, ...config };
  const store = new ConversationStore({ ttlMs: ttlMs ?? 30 * 60 * 1000 });
  const seen = new SeenStore();
  const sent = [];
  const whatsapp = {
    async sendText(to, body) {
      sent.push({ to, body });
      return { ok: true, status: 200 };
    },
  };
  const bot = createBot({
    store,
    gemini: gemini || { ask: async () => null, enabled: false },
    understanding,
    services: cfg.services,
    log: silent,
  });
  const app = createApp({ config: cfg, store, seen, whatsapp, bot, log: silent });
  const server = http.createServer((req, res) => {
    app.handler(req, res).catch(() => res.writeHead(500).end('error'));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  async function post(payload, { signature, secret = cfg.appSecret } = {}) {
    const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
    const sig = signature ?? `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
    const res = await fetch(`${base}/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(sig ? { 'x-hub-signature-256': sig } : {}) },
      body,
    });
    await app.whenIdle();
    return { status: res.status, text: await res.text() };
  }

  async function text(body, { id = `wamid.${Math.random().toString(16).slice(2)}`, from = '201111585529' } = {}) {
    const result = await post(inbound({ id, from, text: body }));
    return { ...result, reply: sent.at(-1)?.body };
  }

  return { app, bot, store, seen, sent, base, post, text, close: () => new Promise((r) => server.close(r)) };
}

export function inbound({ id = 'wamid.1', from = '201111585529', text = 'اه', type = 'text' } = {}) {
  const message = {
    from,
    id,
    timestamp: '1766400000',
    type,
  };
  if (type === 'text') message.text = { body: text };
  if (type === 'image') message.image = { id: 'media-1', mime_type: 'image/jpeg' };
  return {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: '102290129340398',
        changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: '1234567890' }, messages: [message] } }],
      },
    ],
  };
}

export function statusCallback() {
  return {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: '102290129340398',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: { phone_number_id: '1234567890' },
              statuses: [{ id: 'wamid.sent1', status: 'delivered', timestamp: '1766400001', recipient_id: '201111585529' }],
            },
          },
        ],
      },
    ],
  };
}
