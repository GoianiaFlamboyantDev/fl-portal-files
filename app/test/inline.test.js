'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { responseHeaders } = require('../src/utils/http');
for (const mime of ['application/pdf', 'image/png', 'image/jpeg']) {
    for (const status of [200, 206]) {
        test(`${mime}: inline e MIME autorizado no stream ${status}`, () => {
            const headers = {};
            const response = { setHeader(name, value) { headers[name] = value; } };
            responseHeaders(response, status, { contentType: 'application/octet-stream', contentLength: 5, contentRange: 'bytes 0-4/10' }, { mime, disposition: 'inline', filename: 'teste.pdf' });
            assert.equal(headers['Content-Type'], mime);
            assert.match(headers['Content-Disposition'], /^inline;/);
            assert.equal(headers['Content-Range'], 'bytes 0-4/10');
            responseHeaders(response, status, {}, { mime, disposition: 'attachment' });
            assert.match(headers['Content-Disposition'], /^attachment;/);
        });
    }
}
for (const mime of ['text/plain', 'text/html', 'image/svg+xml']) {
    test(`${mime}: não liberar inline`, () => {
        const headers = {};
        responseHeaders({ setHeader(name, value) { headers[name] = value; } }, 200, {}, { mime, disposition: 'inline' });
        assert.match(headers['Content-Disposition'], /^attachment;/);
    });
}
