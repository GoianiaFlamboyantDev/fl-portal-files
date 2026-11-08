const test = require('node:test');
const assert = require('node:assert/strict');
const { isHtml } = require('../src/documents/xls');
test('XLS HTML detection accepts plain tables and BOM, rejects unrelated formats', () => {
    const html = '<html><body><table><tr><td>00123</td></tr></table></body></html>';
    assert.equal(isHtml(Buffer.from(html)), true);
    assert.equal(isHtml(Buffer.from('<!-- export -->\n<!DOCTYPE html>\n' + html)), true);
    assert.equal(isHtml(Buffer.concat([Buffer.from([255, 254]), Buffer.from(html, 'utf16le')])), true);
    for (const value of ['random data', '<table><tr><td>x</td></tr></table>', 'PK', 'not html <html>']) {
        assert.equal(isHtml(Buffer.from(value)), false);
    }
});
