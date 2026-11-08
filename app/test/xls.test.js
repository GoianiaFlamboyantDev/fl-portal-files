'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), CFB = require('cfb');
const { isEncrypted } = require('../src/documents/xls');
function fixture(records) {
    const container = CFB.utils.cfb_new();
    CFB.utils.cfb_add(container, 'Workbook', Buffer.from(records));
    return CFB.write(container, { type: 'buffer' });
}
test('XLS reconhece FILEPASS nos bytes e recusa BIFF truncado', () => {
    assert.equal(isEncrypted(fixture([9, 8, 0, 0, 10, 0, 0, 0])), false);
    assert.equal(isEncrypted(fixture([9, 8, 0, 0, 47, 0, 2, 0, 1, 0])), true);
    assert.throws(() => isEncrypted(fixture([9, 8, 10, 0, 1])), error => error.code === 'invalid_document');
});
