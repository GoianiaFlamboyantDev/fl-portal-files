
'use strict';
const CFB = require('cfb');
function isEncrypted(source) {
    const container = CFB.read(source, { type: 'buffer' });
    const entry = CFB.find(container, 'Workbook') || CFB.find(container, 'Book');
    if (!entry) throw Object.assign(Error('Workbook ausente.'), { code: 'invalid_document' });
    const data = entry.content;
    for (let offset = 0; offset < data.length;) {
        if (offset + 4 > data.length) throw Object.assign(Error('BIFF invalido.'), { code: 'invalid_document' });
        const record = data.readUInt16LE(offset), size = data.readUInt16LE(offset + 2);
        if (offset + size + 4 > data.length) throw Object.assign(Error('BIFF truncado.'), { code: 'invalid_document' });
        if (record === 0x002f) return true;
        offset += size + 4;
    }
    return false;
}
function isHtml(source) {
    let prefix = source.subarray(0, 8192);
    let encoding = 'utf-8';
    if (prefix[0] === 0xff && prefix[1] === 0xfe) encoding = 'utf-16le';
    if (prefix[0] === 0xfe && prefix[1] === 0xff) encoding = 'utf-16be';
    const text = new TextDecoder(encoding).decode(prefix).replace(/^\uFEFF/, '').trimStart();
    return /^(?:(?:<!--[^]*?-->|<!doctype\s+html[^>]*>)\s*)*<html(?:\s|>)/i.test(text);
}
module.exports = { isEncrypted, isHtml };
