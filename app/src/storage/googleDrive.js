const {fetchUpstream}=require('./fetch');
const fs = require('fs');
const crypto = require('crypto');
const { MemoryCache } = require('../utils/cache');
const { headersFromFetchHeaders } = require('../utils/http');
const { HttpError } = require('../utils/errors');
const { base64UrlEncode } = require('../utils/jwt');

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const FOLDER_MIME = 'application/vnd.google-apps.folder';

function parseServiceAccount(options) {
  if (options.serviceAccountJson) {
    return typeof options.serviceAccountJson === 'string'
      ? JSON.parse(options.serviceAccountJson)
      : options.serviceAccountJson;
  }
  if (options.serviceAccountFile) {
    return JSON.parse(fs.readFileSync(options.serviceAccountFile, 'utf8'));
  }
  throw new Error('Google Drive requer serviceAccountJson ou serviceAccountFile.');
}

function escapeQueryValue(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

class GoogleDriveStorage {
  constructor(name, options, cacheConfig) {
    this.name = name;
    this.fetchUpstream = (url, init) => fetchUpstream(url, init, options.timeoutMs);
    this.options = options;
    this.serviceAccount = parseServiceAccount(options);
    this.rootFolderId = options.rootFolderId || options.baseFolderId || null;
    this.cache = new MemoryCache({ disabled: cacheConfig.disabled });
    this.pathTtlMs = cacheConfig.googlePathTtlMs;
    this.metadataTtlMs = cacheConfig.googleMetadataTtlMs;
  }

  async accessToken(ctx = {}) {
    const cached = this.cache.get('google:access_token');
    if (cached) return cached;

    const now = Math.floor(Date.now() / 1000);
    const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const payload = base64UrlEncode(JSON.stringify({
      iss: this.serviceAccount.client_email,
      scope: 'https://www.googleapis.com/auth/drive.readonly',
      aud: TOKEN_URL,
      iat: now,
      exp: now + 3600
    }));
    const data = `${header}.${payload}`;
    const signature = base64UrlEncode(
      crypto.createSign('RSA-SHA256').update(data).sign(this.serviceAccount.private_key)
    );

    const response = await this.fetchUpstream(TOKEN_URL, {
      method: 'POST', signal: ctx.signal,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: `${data}.${signature}`
      })
    });

    if (!response.ok) {
      throw new HttpError(response.status, 'google_token_error', 'Falha ao obter token Google Drive.');
    }

    const token = await response.json();
    const ttlMs = Math.max(((token.expires_in || 3600) - 60) * 1000, 60 * 1000);
    this.cache.set('google:access_token', token.access_token, ttlMs);
    return token.access_token;
  }

  async driveFetch(url, init = {}) {
    const token = await this.accessToken({signal:init.signal});
    const headers = {
      ...(init.headers || {}),
      Authorization: `Bearer ${token}`
    };
    return this.fetchUpstream(url, { ...init, headers, redirect: 'error' });
  }

  async findChild(parentId, name, folderOnly, ctx = {}) {
    const query = [
      `name='${escapeQueryValue(name)}'`,
      `'${escapeQueryValue(parentId)}' in parents`,
      'trashed=false'
    ];
    if (folderOnly) query.push(`mimeType='${FOLDER_MIME}'`);

    const url = new URL(`${DRIVE_API}/files`);
    url.searchParams.set('q', query.join(' and '));
    url.searchParams.set('fields', 'files(id,name,mimeType,size,modifiedTime,md5Checksum)');
    url.searchParams.set('pageSize', '2');
    url.searchParams.set('supportsAllDrives', 'true');
    url.searchParams.set('includeItemsFromAllDrives', 'true');

    const response = await this.driveFetch(url, {signal: ctx.signal});
    if (!response.ok) {
      throw new HttpError(response.status, 'google_lookup_error', 'Falha ao resolver arquivo Google Drive.');
    }
    const data = await response.json();
    if (data.files && data.files.length > 1) throw new HttpError(422, 'ambiguous_path', 'Path ambiguo no Drive.');
    return data.files && data.files[0] ? data.files[0] : null;
  }

  async resolveFileId(mediaRef, ctx = {}) {
    if (mediaRef.fileId) return mediaRef.fileId;
    const normalizedPath = String(mediaRef.path || '').replace(/^\/+|\/+$/g, '');
    if (!normalizedPath) throw new HttpError(400, 'missing_path', 'Path Google Drive ausente.');

    const cacheKey = `google:path:${normalizedPath}`;
    const cached = this.cache.get(cacheKey);
    if (cached) return cached;

    const parts = normalizedPath.split('/').filter(Boolean);
    const fileName = parts.pop();
    let parentId = this.rootFolderId || 'root';

    for (const part of parts) {
      const folder = await this.findChild(parentId, part, true, ctx);
      if (!folder) throw new HttpError(404, 'folder_not_found', 'Pasta Google Drive nao encontrada.');
      parentId = folder.id;
    }

    const file = await this.findChild(parentId, fileName, false, ctx);
    if (!file || file.mimeType === FOLDER_MIME) {
      throw new HttpError(404, 'file_not_found', 'Midia Google Drive nao encontrada.');
    }

    this.cache.set(cacheKey, file.id, this.pathTtlMs);
    return file.id;
  }

  async getMetadata(mediaRef, ctx = {}) {
    const fileId = await this.resolveFileId(mediaRef, ctx);
    const cacheKey = `google:metadata:${fileId}`;
    const cached = this.cache.get(cacheKey);
    if (cached) return cached;

    const url = new URL(`${DRIVE_API}/files/${encodeURIComponent(fileId)}`);
    url.searchParams.set('fields', 'id,name,mimeType,size,modifiedTime,md5Checksum');
    url.searchParams.set('supportsAllDrives', 'true');

    const response = await this.driveFetch(url, {signal: ctx.signal});
    if (response.status === 404) {
      this.cache.delete(cacheKey);
      throw new HttpError(404, 'file_not_found', 'Midia Google Drive nao encontrada.');
    }
    if (response.status === 403) {
      this.cache.delete(cacheKey);
      throw new HttpError(403, 'google_forbidden', 'Acesso negado ao Google Drive.');
    }
    if (!response.ok) {
      throw new HttpError(response.status, 'google_metadata_error', 'Falha ao obter metadados Google Drive.');
    }

    const data = await response.json();
    if (String(data.mimeType).startsWith('application/vnd.google-apps.')) throw new HttpError(415,'native_drive_file','Conversao de arquivo nativo nao permitida.');
    const metadata = {
      size: data.size,
      mime: data.mimeType || mediaRef.mime || 'application/octet-stream',
      lastModified: data.modifiedTime ? new Date(data.modifiedTime).toUTCString() : undefined,
      etag: data.md5Checksum ? `"${data.md5Checksum}"` : undefined,
      filename: data.name
    };
    this.cache.set(cacheKey, metadata, this.metadataTtlMs);
    return metadata;
  }

  async createReadStream(mediaRef, ctx) {
    const fileId = await this.resolveFileId(mediaRef, ctx);
    const headers = {};
    if (ctx.range) headers.Range = ctx.range;
    if (ctx.ifRange) headers['If-Range'] = ctx.ifRange;

    const url = new URL(`${DRIVE_API}/files/${encodeURIComponent(fileId)}`);
    url.searchParams.set('alt', 'media');
    url.searchParams.set('supportsAllDrives', 'true');

    const response = await this.driveFetch(url, { method: 'GET', headers, signal: ctx.signal });
    if (response.status === 404) {
      throw new HttpError(404, 'file_not_found', 'Midia Google Drive nao encontrada.');
    }
    if (response.status === 416) {
      const e=new HttpError(416, 'range_not_satisfiable', 'Range fora do tamanho do arquivo.');const total=/\/(\d+)$/.exec(response.headers.get('content-range')||'');if(total)e.size=Number(total[1]);throw e;
    }
    if (!response.ok && response.status !== 206) {
      throw new HttpError(response.status, 'google_stream_error', 'Falha ao ler midia Google Drive.');
    }

    return {
      statusCode: response.status,
      headers: headersFromFetchHeaders(response.headers),
      body: response.body
    };
  }
}

module.exports = { GoogleDriveStorage };
