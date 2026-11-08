const {fetchUpstream}=require('./fetch');
const { headersFromFetchHeaders } = require('../utils/http');
const { HttpError } = require('../utils/errors');

function joinUrl(baseUrl, remotePath) {
  const base = String(baseUrl || '').replace(/\/+$/, '');
  const normalizedPath = String(remotePath || '').replace(/^\/+/, '');
  const path = normalizedPath.split('/').map(encodeURIComponent).join('/');
  return `${base}/${path}`;
}

function basicAuth(username, password) {
  return `Basic ${Buffer.from(`${username || ''}:${password || ''}`).toString('base64')}`;
}

class WebDavStorage {
  constructor(name, options) {
    this.name = name;
    this.fetchUpstream = (url, init) => fetchUpstream(url, init, options.timeoutMs);
    this.baseUrl = options.baseUrl;
    this.username = options.username || '';
    this.password = options.password || '';
    if (!this.baseUrl) {
      throw new Error(`Storage WebDAV ${name} sem baseUrl.`);
    }
  }

  headers(extra = {}) {
    const headers = { ...extra };
    if (this.username || this.password) {
      headers.Authorization = basicAuth(this.username, this.password);
    }
    return headers;
  }

  async getMetadata(mediaRef, ctx = {}) {
    const response = await this.fetchUpstream(joinUrl(this.baseUrl, mediaRef.path), {
      method: 'HEAD', redirect: 'error', signal: ctx.signal,
      headers: this.headers()
    });

    if (response.status === 404) {
      throw new HttpError(404, 'file_not_found', 'Midia nao encontrada [' + mediaRef.path + '].');
    }
    if (!response.ok) {
      throw new HttpError(response.status, 'webdav_metadata_error', `Falha WebDAV HEAD: ${response.status}`);
    }

    return {
      size: response.headers.get('content-length'),
      acceptRanges: response.headers.get('accept-ranges') || 'none',
      mime: response.headers.get('content-type') || mediaRef.mime || 'application/octet-stream',
      lastModified: response.headers.get('last-modified'),
      etag: response.headers.get('etag')
    };
  }

  async createReadStream(mediaRef, ctx) {
    const headers = {};
    if (ctx.range) headers.Range = ctx.range;
    if (ctx.ifRange) headers['If-Range'] = ctx.ifRange;

    const response = await this.fetchUpstream(joinUrl(this.baseUrl, mediaRef.path), {
      method: 'GET', redirect: 'error', signal: ctx.signal,
      headers: this.headers(headers)
    });

    if (response.status === 404) {
      throw new HttpError(404, 'file_not_found', 'Midia nao encontrada [' + mediaRef.path + '].');
    }
    if (response.status === 416) {
      const e=new HttpError(416, 'range_not_satisfiable', 'Range fora do tamanho do arquivo.');const total=/\/(\d+)$/.exec(response.headers.get('content-range')||'');if(total)e.size=Number(total[1]);throw e;
    }
    if (!response.ok && response.status !== 206) {
      throw new HttpError(response.status, 'webdav_stream_error', `Falha WebDAV GET: ${response.status}`);
    }

    return {
      statusCode: response.status,
      headers: headersFromFetchHeaders(response.headers),
      body: response.body
    };
  }
}

module.exports = { WebDavStorage };
