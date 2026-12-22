// In-memory conversation state with a TTL. Nothing is persisted: a restart or a
// free-tier sleep wipes every open conversation.

export class ConversationStore {
  constructor({ ttlMs = 30 * 60 * 1000, now = () => Date.now(), max = 5000 } = {}) {
    this.ttlMs = ttlMs;
    this.now = now;
    this.max = max;
    this.map = new Map();
  }

  get(key) {
    const row = this.map.get(key);
    if (!row) return undefined;
    if (row.expiresAt <= this.now()) {
      this.map.delete(key);
      return undefined;
    }
    return row.value;
  }

  set(key, value) {
    if (this.map.size >= this.max && !this.map.has(key)) {
      this.sweep();
      if (this.map.size >= this.max) {
        const oldest = this.map.keys().next().value;
        this.map.delete(oldest);
      }
    }
    this.map.set(key, { value, expiresAt: this.now() + this.ttlMs });
    return value;
  }

  delete(key) {
    return this.map.delete(key);
  }

  sweep() {
    const now = this.now();
    for (const [key, row] of this.map) if (row.expiresAt <= now) this.map.delete(key);
  }

  get size() {
    this.sweep();
    return this.map.size;
  }
}

// Message ids already handled, so a Meta retry never produces a second reply.
export class SeenStore {
  constructor({ ttlMs = 60 * 60 * 1000, now = () => Date.now(), max = 5000 } = {}) {
    this.ttlMs = ttlMs;
    this.now = now;
    this.max = max;
    this.map = new Map();
  }

  // true the first time an id is seen, false on a repeat.
  claim(id) {
    const now = this.now();
    if (this.map.size >= this.max) this.sweep();
    const expiresAt = this.map.get(id);
    if (expiresAt && expiresAt > now) return false;
    this.map.set(id, now + this.ttlMs);
    return true;
  }

  sweep() {
    const now = this.now();
    for (const [id, expiresAt] of this.map) if (expiresAt <= now) this.map.delete(id);
  }
}
