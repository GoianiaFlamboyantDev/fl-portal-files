const { LocalStorage } = require('./local');
const { WebDavStorage } = require('./webdav');
const { GoogleDriveStorage } = require('./googleDrive');
const { S3Storage } = require('./s3');

function createStorage(name, definition, config) {
  definition = {...definition, timeoutMs: config.fetchTimeout};
  const type = String(definition.type || '').toLowerCase();
  if (type === 'local') return new LocalStorage(name, definition);
  if (type === 'webdav') return new WebDavStorage(name, definition);
  if (type === 'google_drive' || type === 'googledrive') return new GoogleDriveStorage(name, definition, config.cache);
  if (type === 's3') return new S3Storage(name, definition);
  throw new Error(`Tipo de storage nao suportado para ${name}: ${definition.type}`);
}

function createStorageRegistry(config) {
  const storages = new Map();
  for (const [name, definition] of Object.entries(config.storages || {})) {
    storages.set(name, createStorage(name, definition, config));
  }

  return {
    get(name) {
      return storages.get(name);
    },
    names() {
      return Array.from(storages.keys());
    }
  };
}

module.exports = { createStorageRegistry };
