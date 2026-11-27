const crypto = require('crypto');

class ActiveTransfers {
  constructor() {
    this.items = new Map();
  }

  start(details) {
    const id = crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString('hex');
    const now = Date.now();
    this.items.set(id, {
      id,
      startedAt: new Date(now).toISOString(),
      startedAtMs: now,
      bytesWritten: 0,
      ...details
    });
    return id;
  }

  updateBytes(id, bytesWritten) {
    const item = this.items.get(id);
    if (!item) return;
    item.bytesWritten = bytesWritten;
    item.updatedAt = new Date().toISOString();
  }

  finish(id, statusCode, bytesWritten) {
    const item = this.items.get(id);
    if (!item) return;
    item.statusCode = statusCode;
    item.bytesWritten = bytesWritten;
    item.finishedAt = new Date().toISOString();
    this.items.delete(id);
  }

  list() {
    const now = Date.now();
    return Array.from(this.items.values()).map((item) => ({
      id: item.id,
      startedAt: item.startedAt,
      durationMs: now - item.startedAtMs,
      method: item.method,
      storage: item.storage,
      path: item.path,
      fileId: item.fileId,
      code: item.code,
      mime: item.mime,
      range: item.range,
      requestId: item.requestId,
      remoteAddress: item.remoteAddress,
      userAgent: item.userAgent,
      bytesWritten: item.bytesWritten
    }));
  }

  summary() {
    const transfers = this.list();
    return {
      active: transfers.length,
      transfers
    };
  }
}

module.exports = { ActiveTransfers };
