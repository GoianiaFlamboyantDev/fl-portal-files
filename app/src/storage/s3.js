const {fetchUpstream}=require('./fetch');
const crypto = require('crypto');
const { headersFromFetchHeaders } = require('../utils/http');
const { HttpError } = require('../utils/errors');

function hmac(key, data, encoding) {
  return crypto.createHmac('sha256', key).update(data).digest(encoding);
}

function hash(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function encodePath(path) {
  return String(path || '').split('/').map(encodeURIComponent).join('/');
}

class S3Storage {
  constructor(name, options) {
    this.name = name;
    this.fetchUpstream = (url, init) => fetchUpstream(url, init, options.timeoutMs);
    this.region = options.region || 'us-east-1';
    this.bucket = options.bucket;
    this.accessKeyId = options.accessKeyId;
    this.secretAccessKey = options.secretAccessKey;
    this.endpoint = options.endpoint || `https://${this.bucket}.s3.${this.region}.amazonaws.com`;
    this.forcePathStyle = Boolean(options.forcePathStyle);

    if (!this.bucket || !this.accessKeyId || !this.secretAccessKey) {
      throw new Error(`Storage S3 ${name} requer bucket, accessKeyId e secretAccessKey.`);
    }
  }

  objectUrl(mediaRef) {
    const objectPath = encodePath(mediaRef.path);
    if (this.forcePathStyle) {
      return new URL(`${this.endpoint.replace(/\/+$/, '')}/${encodeURIComponent(this.bucket)}/${objectPath}`);
    }
    return new URL(`${this.endpoint.replace(/\/+$/, '')}/${objectPath}`);
  }

  signHeaders(method, url, extraHeaders = {}) {
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const host = url.host;
    const headers = {
      host,
      'x-amz-content-sha256': 'UNSIGNED-PAYLOAD',
      'x-amz-date': amzDate
    };

    for (const [key, value] of Object.entries(extraHeaders)) {
      headers[key.toLowerCase()] = value;
    }

    const sortedNames = Object.keys(headers).map((h) => h.toLowerCase()).sort();
    const canonicalHeaders = sortedNames.map((name) => `${name}:${String(headers[name]).trim()}\n`).join('');
    const signedHeaders = sortedNames.join(';');
    const canonicalQuery = url.searchParams.toString();
    const canonicalRequest = [
      method,
      url.pathname,
      canonicalQuery,
      canonicalHeaders,
      signedHeaders,
      'UNSIGNED-PAYLOAD'
    ].join('\n');

    const scope = `${dateStamp}/${this.region}/s3/aws4_request`;
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      scope,
      hash(canonicalRequest)
    ].join('\n');

    const kDate = hmac(`AWS4${this.secretAccessKey}`, dateStamp);
    const kRegion = hmac(kDate, this.region);
    const kService = hmac(kRegion, 's3');
    const kSigning = hmac(kService, 'aws4_request');
    const signature = hmac(kSigning, stringToSign, 'hex');

    return {
      ...headers,
      Authorization: `AWS4-HMAC-SHA256 Credential=${this.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`
    };
  }

  async getMetadata(mediaRef, ctx = {}) {
    const url = this.objectUrl(mediaRef);
    const response = await this.fetchUpstream(url, {
      method: 'HEAD', redirect: 'error', signal: ctx.signal,
      headers: this.signHeaders('HEAD', url)
    });
    if (response.status === 404) throw new HttpError(404, 'file_not_found', 'Objeto S3 nao encontrado.');
    if (!response.ok) throw new HttpError(response.status, 's3_metadata_error', 'Falha ao obter metadados S3.');

    return {
      size: response.headers.get('content-length'),
      acceptRanges: response.headers.get('accept-ranges') || 'none',
      mime: response.headers.get('content-type') || mediaRef.mime || 'application/octet-stream',
      lastModified: response.headers.get('last-modified'),
      etag: response.headers.get('etag')
    };
  }

  async createReadStream(mediaRef, ctx) {
    const url = this.objectUrl(mediaRef);
    const extraHeaders = {};
    if (ctx.range) extraHeaders.Range = ctx.range;
    if (ctx.ifRange) extraHeaders['If-Range'] = ctx.ifRange;
    const response = await this.fetchUpstream(url, {
      method: 'GET', redirect: 'error', signal: ctx.signal,
      headers: this.signHeaders('GET', url, extraHeaders)
    });

    if (response.status === 404) throw new HttpError(404, 'file_not_found', 'Objeto S3 nao encontrado.');
    if (response.status === 416) throw new HttpError(416, 'range_not_satisfiable', 'Range fora do tamanho do objeto.');
    if (!response.ok && response.status !== 206) throw new HttpError(response.status, 's3_stream_error', 'Falha ao ler objeto S3.');

    return {
      statusCode: response.status,
      headers: headersFromFetchHeaders(response.headers),
      body: response.body
    };
  }
}

module.exports = { S3Storage };
