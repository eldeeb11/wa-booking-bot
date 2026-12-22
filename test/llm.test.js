import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startHarness } from './helpers.js';
import { createGemini } from '../src/gemini.js';
import { createWhatsAppClient } from '../src/whatsapp.js';

test('a model answer is used for free chat and cleaned of markdown', async () => {
  const gemini = { enabled: true, ask: async () => '**أهلاً** بيك يا فندم، تحت أمرك في أي وقت.' };
  const h = await startHarness({ gemini });
  try {
    const res = await h.text('انت مين؟');
    assert.match(res.reply, /تحت أمرك/);
    assert.doesNotMatch(res.reply, /\*/);
  } finally {
    await h.close();
  }
});

test('when the model returns nothing the keyword fallback answers', async () => {
  const gemini = { enabled: true, ask: async () => null };
  const h = await startHarness({ gemini });
  try {
    const res = await h.text('انت مين؟');
    assert.match(res.reply, /احجز/);
    assert.match(res.reply, /أسعار/);
  } finally {
    await h.close();
  }
});

test('a booking flow never calls the model', async () => {
  let calls = 0;
  const gemini = { enabled: true, ask: async () => { calls += 1; return 'x'; } };
  const h = await startHarness({ gemini });
  try {
    await h.text('احجز');
    await h.text('كهرباء');
    await h.text('بكرة ١٠');
    await h.text('فيصل');
    await h.text('تمام');
    assert.equal(calls, 0);
    assert.equal(h.bot.bookings.length, 1);
  } finally {
    await h.close();
  }
});

test('gemini client returns null on quota errors instead of throwing', async () => {
  const errors = [];
  const originalError = console.error;
  console.error = (...args) => errors.push(args.join(' '));
  try {
    const client = createGemini({
      apiKey: 'k',
      fetchImpl: async () => ({ ok: false, status: 429, text: async () => 'quota' }),
    });
    assert.equal(await client.ask('sys', 'hi'), null);
  } finally {
    console.error = originalError;
  }
  assert.ok(errors.some((line) => line.includes('429')));
});

test('gemini client is disabled without a key and never calls fetch', async () => {
  let called = false;
  const client = createGemini({ apiKey: '', fetchImpl: async () => { called = true; } });
  assert.equal(client.enabled, false);
  assert.equal(await client.ask('sys', 'hi'), null);
  assert.equal(called, false);
});

test('whatsapp client posts the Graph API text payload', async () => {
  const calls = [];
  const client = createWhatsAppClient({
    phoneNumberId: '1234567890',
    accessToken: 'tok',
    apiVersion: 'v27.0',
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return { ok: true, status: 200, text: async () => '{"messages":[{"id":"wamid.x"}]}' };
    },
  });
  const result = await client.sendText('201111585529', 'أهلاً');
  assert.equal(result.ok, true);
  assert.equal(calls[0].url, 'https://graph.facebook.com/v27.0/1234567890/messages');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.messaging_product, 'whatsapp');
  assert.equal(body.to, '201111585529');
  assert.equal(body.type, 'text');
  assert.equal(body.text.body, 'أهلاً');
});

test('whatsapp client reports Graph API errors without throwing', async () => {
  const client = createWhatsAppClient({
    phoneNumberId: '1',
    accessToken: 'tok',
    fetchImpl: async () => ({
      ok: false,
      status: 400,
      text: async () => '{"error":{"message":"Invalid parameter","code":100}}',
    }),
  });
  const result = await client.sendText('201111585529', 'x');
  assert.equal(result.ok, false);
  assert.equal(result.status, 400);
  assert.equal(result.error, 'Invalid parameter');
});
