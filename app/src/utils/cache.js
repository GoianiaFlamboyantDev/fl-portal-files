class MemoryCache {
  constructor({ disabled = false } = {}) {
    this.disabled = disabled;
    this.items = new Map();
  }

  get(key) {
    if (this.disabled) return undefined;
    const item = this.items.get(key);
    if (!item) return undefined;
    if (item.expiresAt <= Date.now()) {
      this.items.delete(key);
      return undefined;
    }
    return item.value;
  }

  set(key, value, ttlMs) {
    if (this.disabled || !ttlMs || ttlMs <= 0) return;
    this.items.set(key, {
      value,
      expiresAt: Date.now() + ttlMs
    });
  }

  delete(key) {
    this.items.delete(key);
  }
}

class ObjectCache {
  constructor({
    disabled = false,
    ttlMs = 10 * 60 * 1000,
    maxObjectBytes = 5 * 1024 * 1024,
    maxTotalBytes = 256 * 1024 * 1024
  } = {}) {
    this.disabled = disabled;
    this.ttlMs = ttlMs;
    this.maxObjectBytes = maxObjectBytes;
    this.maxTotalBytes = maxTotalBytes;
    this.items = new Map();
    this.totalBytes = 0;
  }

  get(key) {
    if (this.disabled) return undefined;
    const item = this.items.get(key);
    if (!item) return undefined;
    if (item.expiresAt <= Date.now()) {
      this.delete(key);
      return undefined;
    }
    this.items.delete(key);
    this.items.set(key, item);
    return item.value;
  }

  set(key, value, ttlMs = this.ttlMs) {
    if (this.disabled || !ttlMs || ttlMs <= 0 || !value || !Buffer.isBuffer(value.body)) return false;
    const size = value.body.length;
    if (size > this.maxObjectBytes) return false;

    this.delete(key);
    this.items.set(key, {
      value,
      size,
      expiresAt: Date.now() + ttlMs
    });
    this.totalBytes += size;
    this.evictIfNeeded();
    return true;
  }

  delete(key) {
    const item = this.items.get(key);
    if (!item) return;
    this.totalBytes = Math.max(this.totalBytes - item.size, 0);
    this.items.delete(key);
  }

  clear() {
    const count = this.items.size;
    const bytes = this.totalBytes;
    this.items.clear();
    this.totalBytes = 0;
    return { count, bytes };
  }

  stats() {
    return {
      enabled: !this.disabled,
      count: this.items.size,
      bytes: this.totalBytes,
      maxObjectBytes: this.maxObjectBytes,
      maxTotalBytes: this.maxTotalBytes,
      ttlMs: this.ttlMs
    };
  }

  evictIfNeeded() {
    while (this.totalBytes > this.maxTotalBytes && this.items.size > 0) {
      const oldestKey = this.items.keys().next().value;
      this.delete(oldestKey);
    }
  }
}

module.exports = { MemoryCache, ObjectCache };
