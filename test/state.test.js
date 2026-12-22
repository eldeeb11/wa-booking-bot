import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ConversationStore, SeenStore } from '../src/state.js';

test('conversation state expires after the TTL', () => {
  let clock = 1000;
  const store = new ConversationStore({ ttlMs: 100, now: () => clock });
  store.set('a', { state: 'service' });
  assert.deepEqual(store.get('a'), { state: 'service' });
  clock += 99;
  assert.deepEqual(store.get('a'), { state: 'service' });
  clock += 2;
  assert.equal(store.get('a'), undefined);
});

test('conversation store evicts the oldest entry at the cap', () => {
  const store = new ConversationStore({ max: 2 });
  store.set('a', 1);
  store.set('b', 2);
  store.set('c', 3);
  assert.equal(store.get('a'), undefined);
  assert.equal(store.get('c'), 3);
});

test('seen ids are claimed once and expire', () => {
  let clock = 0;
  const seen = new SeenStore({ ttlMs: 50, now: () => clock });
  assert.equal(seen.claim('m1'), true);
  assert.equal(seen.claim('m1'), false);
  clock = 51;
  assert.equal(seen.claim('m1'), true);
});
