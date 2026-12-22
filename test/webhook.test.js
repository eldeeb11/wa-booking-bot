import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startHarness, inbound, statusCallback } from './helpers.js';

test('GET handshake returns the challenge for the right verify token', async () => {
  const h = await startHarness();
  try {
    const res = await fetch(`${h.base}/webhook?hub.mode=subscribe&hub.verify_token=test-verify-token&hub.challenge=987654`);
    assert.equal(res.status, 200);
    assert.equal(await res.text(), '987654');
  } finally {
    await h.close();
  }
});

test('GET handshake rejects a wrong verify token', async () => {
  const h = await startHarness();
  try {
    const res = await fetch(`${h.base}/webhook?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=1`);
    assert.equal(res.status, 403);
  } finally {
    await h.close();
  }
});

test('GET handshake rejects a missing mode', async () => {
  const h = await startHarness();
  try {
    const res = await fetch(`${h.base}/webhook?hub.verify_token=test-verify-token&hub.challenge=1`);
    assert.equal(res.status, 403);
  } finally {
    await h.close();
  }
});

test('health endpoint answers without a signature', async () => {
  const h = await startHarness();
  try {
    const res = await fetch(`${h.base}/health`);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).ok, true);
  } finally {
    await h.close();
  }
});

test('POST with a bad signature is rejected and sends nothing', async () => {
  const h = await startHarness();
  try {
    const res = await h.post(inbound({ text: 'السلام عليكم' }), { signature: 'sha256=deadbeef' });
    assert.equal(res.status, 401);
    assert.equal(h.sent.length, 0);
  } finally {
    await h.close();
  }
});

test('POST with no signature header is rejected', async () => {
  const h = await startHarness();
  try {
    const res = await h.post(inbound({ text: 'السلام عليكم' }), { signature: '' });
    assert.equal(res.status, 401);
    assert.equal(h.sent.length, 0);
  } finally {
    await h.close();
  }
});

test('a body edited after signing fails the signature check', async () => {
  const h = await startHarness();
  try {
    const original = JSON.stringify(inbound({ text: 'السلام عليكم' }));
    const { createHmac } = await import('node:crypto');
    const sig = `sha256=${createHmac('sha256', 'test-app-secret').update(original).digest('hex')}`;
    const tampered = original.replace('السلام عليكم', 'احجز');
    const res = await h.post(tampered, { signature: sig });
    assert.equal(res.status, 401);
    assert.equal(h.sent.length, 0);
  } finally {
    await h.close();
  }
});

test('a correctly signed message is accepted and answered', async () => {
  const h = await startHarness();
  try {
    const res = await h.post(inbound({ text: 'السلام عليكم' }));
    assert.equal(res.status, 200);
    assert.equal(res.text, 'EVENT_RECEIVED');
    assert.equal(h.sent.length, 1);
    assert.equal(h.sent[0].to, '201111585529');
  } finally {
    await h.close();
  }
});

test('status callbacks are ignored', async () => {
  const h = await startHarness();
  try {
    const res = await h.post(statusCallback());
    assert.equal(res.status, 200);
    assert.equal(h.sent.length, 0);
  } finally {
    await h.close();
  }
});

test('a repeated message id is answered once', async () => {
  const h = await startHarness();
  try {
    const payload = inbound({ id: 'wamid.dupe-1', text: 'السلام عليكم' });
    await h.post(payload);
    await h.post(payload);
    assert.equal(h.sent.length, 1);
  } finally {
    await h.close();
  }
});

test('a non-text message gets the text-only hint', async () => {
  const h = await startHarness();
  try {
    await h.post(inbound({ type: 'image' }));
    assert.equal(h.sent.length, 1);
    assert.match(h.sent[0].body, /مكتوبة/);
  } finally {
    await h.close();
  }
});

test('unknown routes are 404', async () => {
  const h = await startHarness();
  try {
    const res = await fetch(`${h.base}/nothing`);
    assert.equal(res.status, 404);
  } finally {
    await h.close();
  }
});
