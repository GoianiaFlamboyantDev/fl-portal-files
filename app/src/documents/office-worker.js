'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
function timeoutSeconds(size, cfg) {
    return Math.min(cfg.timeoutMax, Math.max(cfg.timeoutMin, Math.ceil(cfg.timeoutBase + size / 1048576 * cfg.timeoutPerMiB)));
}
function request(socketPath, payload, timeout) {
    return new Promise((resolve, reject) => {
        const data = JSON.stringify(payload);
        const req = http.request({ socketPath, path: '/convert', method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } }, response => {
            let raw = '';
            response.on('data', chunk => { raw += chunk; if (raw.length > 65536) req.destroy(); });
            response.on('end', () => {
                try {
                    const result = JSON.parse(raw);
                    if (response.statusCode !== 200 || !result.ok) throw Object.assign(Error('Office worker recusou a preparacao.'), { code: /^[a-z_]{1,80}$/.test(result.code) ? result.code : 'office_worker_failed' });
                    resolve(result);
                } catch (error) { reject(error); }
            });
            response.on('error', reject);
        });
        const timer = setTimeout(() => req.destroy(Object.assign(Error('Office worker timeout.'), { code: 'office_timeout' })), timeout);
        req.on('close', () => clearTimeout(timer));
        req.on('error', error => reject(Object.assign(Error('Office worker indisponivel.'), { code: error.code === 'office_timeout' ? error.code : 'office_unavailable' })));
        req.end(data);
    });
}
async function prepareOffice(message) {
    const cfg = message.cfg.office;
    if (!cfg || !cfg.enabled || !cfg.formats.includes(message.ext)) throw Object.assign(Error('Formato legado nao habilitado.'), { code: 'unsupported_protection' });
    const id = crypto.randomUUID();
    const folder = path.join(cfg.exchange, id);
    await fs.mkdir(folder, { mode: 0o700 });
    try {
        const input = path.join(folder, 'input');
        await fs.copyFile(message.input, input, fs.constants.COPYFILE_EXCL);
        const size = (await fs.stat(input)).size;
        const sha256 = crypto.createHash('sha256').update(await fs.readFile(input)).digest('hex');
        const result = await request(path.join(cfg.exchange, 'worker.sock'), { id, ext: message.ext, password: message.password || '', level: message.level, sourceFormat: message.sourceFormat || 'ole', timeout: timeoutSeconds(size, cfg), validate: cfg.validateGeneratedFiles, validateVisual: cfg.validateVisual !== false, sha256 }, (cfg.queueTimeout + timeoutSeconds(size, cfg) + 25) * 1000);
        const output = path.join(folder, 'output');
        const data = await fs.readFile(output);
        if (data.length > message.cfg.maxOutput || data.length !== result.size || crypto.createHash('sha256').update(data).digest('hex') !== result.sha256) throw Object.assign(Error('Saida invalida.'), { code: 'office_output_invalid' });
        await fs.copyFile(output, message.output, fs.constants.COPYFILE_EXCL);
    } finally { await fs.rm(folder, { recursive: true, force: true }); }
}
module.exports = { prepareOffice, timeoutSeconds };
