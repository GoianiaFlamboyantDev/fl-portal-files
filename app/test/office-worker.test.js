'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { timeoutSeconds } = require('../src/documents/office-worker');
const { JobManager } = require('../src/jobs/manager');
test('prazo por tamanho respeita mínimo e teto', () => {
    const cfg = { timeoutMin: 45, timeoutMax: 180, timeoutBase: 30, timeoutPerMiB: 3 };
    assert.equal(timeoutSeconds(1024, cfg), 45);
    assert.equal(timeoutSeconds(10 * 1048576, cfg), 60);
    assert.equal(timeoutSeconds(200 * 1048576, cfg), 180);
});
test('legado em espera não bloqueia uma preparação normal recebida depois', async () => {
    const manager = new JobManager({}, {});
    let release;
    const blocked = new Promise(resolve => { release = resolve; });
    const events = [];
    manager.run = async job => {
        job.status = 'preparing'; events.push(job.params.filename);
        if (job.params.filename.endsWith('.doc')) await blocked;
        job.status = 'ready';
    };
    manager.items.set('legacy', { status: 'queued', params: { filename: 'arquivo.doc' } });
    manager.pump();
    await new Promise(resolve => setTimeout(resolve, 20));
    manager.items.set('normal', { status: 'queued', params: { filename: 'arquivo.docx' } });
    manager.pump();
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.deepEqual(events, ['arquivo.doc', 'arquivo.docx']);
    assert.equal(manager.items.get('normal').status, 'ready');
    release();
    await manager.close();
});

test('fila legada não provoca loop de CPU na lane normal vazia', async () => {
    const manager = new JobManager({}, {});
    let release;
    const blocked = new Promise(resolve => { release = resolve; });
    manager.run = async job => { job.status = 'preparing'; await blocked; job.status = 'ready'; };
    for (const id of ['first', 'second']) manager.items.set(id, { status: 'queued', params: { filename: id + '.doc' } });
    let calls = 0;
    const pump = manager.pump.bind(manager);
    manager.pump = () => { calls++; pump(); };
    manager.pump();
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.ok(calls <= 3);
    release();
    await manager.close();
});
