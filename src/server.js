import http from 'node:http';
import { loadConfig } from './config.js';
import { ConversationStore, SeenStore } from './state.js';
import { createWhatsAppClient } from './whatsapp.js';
import { createGemini } from './gemini.js';
import { createBot } from './bot.js';
import { createUnderstanding } from './understand.js';
import { createApp } from './app.js';
import { COPY } from './replies.js';
import { logWhatsAppState } from './diagnostics.js';

const config = loadConfig();

if (config.missing.length) {
  console.error(`[startup] missing env vars: ${config.missing.join(', ')}`);
  console.error('[startup] the webhook will reject every call until they are set');
}

const store = new ConversationStore({ ttlMs: config.stateTtlMinutes * 60 * 1000 });
const seen = new SeenStore();
const whatsapp = createWhatsAppClient({
  phoneNumberId: config.phoneNumberId,
  accessToken: config.accessToken,
  apiVersion: config.graphApiVersion,
  baseUrl: config.graphBaseUrl,
});
const gemini = createGemini({ apiKey: config.geminiApiKey, model: config.geminiModel, baseUrl: config.geminiBaseUrl });
const understanding = createUnderstanding({ gemini, services: config.services });
const bot = createBot({ store, gemini, understanding, services: config.services });
const app = createApp({ config, store, seen, whatsapp, bot });
app.setTextOnlyReply(COPY.textOnly);

const server = http.createServer((req, res) => {
  app.handler(req, res).catch((err) => {
    console.error('[server] unhandled', err?.message || err);
    if (!res.headersSent) res.writeHead(500).end('error');
  });
});

server.listen(config.port, () => {
  console.log(`[startup] listening on :${config.port} (graph ${config.graphApiVersion}, gemini ${gemini.enabled ? config.geminiModel : 'off (keywords only)'})`);
  logWhatsAppState({
    phoneNumberId: config.phoneNumberId,
    accessToken: config.accessToken,
    appSecret: config.appSecret,
    verifyToken: config.verifyToken,
    publicUrl: config.publicUrl,
    setSubscription: config.setSubscription,
    wabaId: config.wabaId,
    subscribe: config.subscribeApp,
    apiVersion: config.graphApiVersion,
    baseUrl: config.graphBaseUrl,
  });
});

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    console.log(`[shutdown] ${signal}`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
