'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const http = require('node:http');
const { loadConfig } = require('../src/config/env');
const { prepare } = require('../src/workers/prepare');
async function health() {
    return new Promise((resolve, reject) => {
        http.get({ socketPath: '/exchange/worker.sock', path: '/health' }, response => {
            let data = ''; response.on('data', chunk => { data += chunk; }); response.on('end', () => resolve(JSON.parse(data)));
        }).on('error', reject);
    });
}
test('pipeline legado: identificação sem UNO, novas senhas e originais protegidos', async t => {
    if (!process.env.TEST_OFFICE_PIPELINE) return t.skip('Requer worker isolado e fixtures de integração.');
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'office-pipeline-'));
    t.after(() => fs.rm(folder, { recursive: true, force: true }));
    const cfg = loadConfig({ FILES_JWT_SECRET: 'd'.repeat(40), FILES_INTERNAL_JWT_SECRET: 'i'.repeat(40), FILES_IDEMPOTENCY_HMAC_KEY: 'h'.repeat(40), FILES_LOG_BACKEND: 'file', FILES_OFFICE_ENABLED: 'true', FILES_OFFICE_EXCHANGE_DIR: '/exchange' });
    const run = async (ext, level, changes = {}) => {
        const output = path.join(folder, crypto.randomUUID());
        const result = await prepare({ input: '/exchange/fixtures/source.' + ext, output, ext, level, copyId: crypto.randomUUID(), password: 'Office-Test123!', cfg: { ...cfg, ...changes } });
        assert.ok(result.size > 0); return result;
    };
    const initial = await health();
    for (const ext of ['doc', 'xls', 'ppt']) assert.equal((await run(ext, 2)).effectiveLevel, 2);
    assert.equal((await health()).completed, initial.completed, 'nível 2 não chama LibreOffice');
    for (const level of [3, 4]) assert.equal((await run('doc', level)).effectiveLevel, level);
    for (const level of [3, 4]) assert.equal((await run('xls', level, { office: { ...cfg.office, validateGeneratedFiles: false } })).effectiveLevel, level);
    await assert.rejects(run('ppt', 3), error => error.code === 'unsupported_protection');
    const beforePreserved = await health();
    const preserved = await prepare({ input: '/fixtures/protected.doc', output: path.join(folder, 'preserved.doc'), ext: 'doc', level: 4, copyId: crypto.randomUUID(), cfg });
    assert.equal(preserved.effectiveLevel, 2); assert.equal(preserved.sourceEncrypted, true);
    assert.equal((await health()).completed, beforePreserved.completed, 'original com senha não chama LibreOffice');
    assert.equal((await health()).office_pid, initial.office_pid);
});
test('API prepara DOC nível 4 pelo worker e entrega stream auditado', async t => {
    if (!process.env.TEST_OFFICE_PIPELINE) return t.skip('Requer worker isolado e fixtures.');
    const { createApplication } = require('../src/server');
    const { signMediaToken } = require('../src/utils/jwt');
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'office-api-'));
    const cfg = loadConfig({ FILES_JWT_SECRET: 'd'.repeat(40), FILES_INTERNAL_JWT_SECRET: 'i'.repeat(40), FILES_IDEMPOTENCY_HMAC_KEY: 'h'.repeat(40), FILES_LOG_BACKEND: 'file', FILES_DATA_ROOT: folder, FILES_STORAGES_JSON: JSON.stringify({ local: { type: 'local', root: '/exchange/fixtures' } }), FILES_OFFICE_ENABLED: 'true', FILES_OFFICE_EXCHANGE_DIR: '/exchange' });
    const app = await createApplication(cfg);
    await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
    t.after(async () => { await app.close(); await fs.rm(folder, { recursive: true, force: true }); });
    const id = crypto.randomUUID();
    const result = await app.jobs.submit({ request_id: id, code: 'office-api-test', arquivo_id: '99', usuario_id: 7, unidade_id: 1, arquivo_pasta_id: '4', arquivo_versao: '1', policy_version: 'office-policy', security_level: 4, source: { storage: 'local', path: 'source.doc' }, filename: 'source.doc', mime: 'application/msword', password: 'Office-Test123!' }, id, 'portal');
    let job;
    for (let attempt = 0; attempt < 300; attempt++) {
        job = await app.jobs.get(result.copy_id);
        if (['ready', 'failed'].includes(job.status)) break;
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.equal(job.status, 'ready', job.error);
    const now = Math.floor(Date.now() / 1000);
    const token = signMediaToken({ ...app.jobs.public(job), sub: '7', scope: 'copy', disposition: 'attachment', iss: cfg.jwt.issuer, aud: cfg.jwt.audience, iat: now, exp: now + 60, jti: crypto.randomUUID() }, cfg.jwt);
    const response = await fetch('http://127.0.0.1:' + app.server.address().port + '/files/' + token);
    assert.equal(response.status, 200);
    const data = Buffer.from(await response.arrayBuffer());
    assert.equal(crypto.createHash('sha256').update(data).digest('hex'), job.sha256);
});
