"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("node:fs/promises"), path = require("node:path"), os = require("node:os"), crypto = require("node:crypto");
const { loadConfig } = require("../src/config/env");
const { createApplication } = require("../src/server");
const { signMediaToken } = require("../src/utils/jwt");
const { prepare } = require("../src/workers/prepare");

// Signature fixture only tests presence detection; it makes no certificate-trust claim.
function pdfFixture(signed = false) {
    const contents = "BT /F1 12 Tf 50 700 Td (Portal PDF original) Tj ET\n";
    const objects = [
        "<< /Type /Catalog /Pages 2 0 R" + (signed ? " /AcroForm << /Fields [7 0 R] >>" : "") + " >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
        "<< /Length " + Buffer.byteLength(contents) + " >>\nstream\n" + contents + "endstream",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"
    ];
    if (signed) objects.push("<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached /ByteRange [0 1 2 3] /Contents <3000> >>", "<< /FT /Sig /T (Signature) /V 6 0 R >>");
    let pdf = "%PDF-1.7\n", offsets = [0];
    objects.forEach((object, i) => { offsets.push(Buffer.byteLength(pdf)); pdf += (i + 1) + " 0 obj\n" + object + "\nendobj\n"; });
    const xref = Buffer.byteLength(pdf);
    pdf += "xref\n0 " + (objects.length + 1) + "\n0000000000 65535 f \n";
    offsets.slice(1).forEach(offset => { pdf += String(offset).padStart(10, "0") + " 00000 n \n"; });
    pdf += "trailer\n<< /Size " + (objects.length + 1) + " /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n";
    return Buffer.from(pdf);
}
function token(claims, config) {
    const now = Math.floor(Date.now() / 1000);
    return signMediaToken({ iss: config.issuer, aud: config.audience, iat: now, exp: now + 120, jti: crypto.randomUUID(), ...claims }, config);
}
async function setup(t) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "portal-pdf-test-"));
    await fs.mkdir(path.join(root, "origin"));
    await fs.writeFile(path.join(root, "origin/source.pdf"), pdfFixture());
    const cfg = loadConfig({ FILES_JWT_SECRET: "d".repeat(40), FILES_INTERNAL_JWT_SECRET: "i".repeat(40), FILES_IDEMPOTENCY_HMAC_KEY: "h".repeat(40), FILES_DATA_ROOT: path.join(root, "data"), FILES_LOG_BACKEND: "file", FILES_STORAGES_JSON: JSON.stringify({ local: { type: "local", root: path.join(root, "origin") } }) });
    cfg.javaJar = process.env.FILES_POI_JAR || cfg.javaJar;
    const app = await createApplication(cfg);
    await new Promise(resolve => app.server.listen(0, "127.0.0.1", resolve));
    const base = "http://127.0.0.1:" + app.server.address().port;
    t.after(async () => { await app.close(); await fs.rm(root, { recursive: true, force: true }); });
    return { root, cfg, app, base };
}
function payload(level, source = "source.pdf") {
    return { request_id: crypto.randomUUID(), code: "pdf-test", arquivo_id: "99", usuario_id: 7, unidade_id: 1, arquivo_pasta_id: "4", arquivo_versao: "1", policy_version: "pdf-policy", security_level: level, source: { storage: "local", path: source }, filename: source, mime: "application/pdf" };
}
async function submit(context, body) {
    const raw = JSON.stringify(body);
    const response = await fetch(context.base + "/v1/jobs", { method: "POST", body: raw, headers: { "Content-Type": "application/json", "Idempotency-Key": body.request_id, Authorization: "Bearer " + token({ sub: "portal", scope: "prepare", body_sha256: crypto.createHash("sha256").update(raw).digest("hex") }, context.cfg.internalJwt) } });
    assert.equal(response.status, 202);
    return (await response.json()).copy_id;
}
async function wait(context, id) {
    for (let i = 0; i < 1200; i++) {
        const job = await context.app.jobs.get(id);
        if (["ready", "failed", "awaiting_password"].includes(job.status)) return job;
        await new Promise(resolve => setTimeout(resolve, 25));
    }
    throw Error("PDF worker timeout");
}
async function download(context, job, extras = {}, headers = {}) {
    const pub = context.app.jobs.public(job);
    const jwt = token({ ...pub, sub: "7", scope: "copy", disposition: "attachment", ...extras }, context.cfg.jwt);
    return fetch(context.base + "/files/" + jwt, { headers });
}
async function audit(context, job) {
    const file = path.join(context.cfg.auditDir, job.id + ".json");
    for (let i = 0; i < 100; i++) {
        try { const row = JSON.parse(await fs.readFile(file)); if (row.situacao !== "iniciado") return row; } catch {}
        await new Promise(resolve => setTimeout(resolve, 20));
    }
    throw Error("PDF audit timeout");
}

test("PDF 2/3/4: identificação, proteção, stream, Range, hash e log", async t => {
    const context = await setup(t);
    for (const level of [2, 3, 4]) {
        const body = payload(level); if (level >= 3) body.password = "PDF-Password-Test-123!";
        const job = await wait(context, await submit(context, body));
        assert.equal(job.status, "ready", job.error);
        assert.equal(job.effectiveLevel, level); assert.equal(job.preservationReason, null);
        const partial = await download(context, job, { disposition: "inline" }, { Range: "bytes=0-4" });
        assert.match(partial.headers.get("content-disposition"), /^inline;/);
        assert.equal(partial.headers.get("content-type"), "application/pdf");
        const head = await fetch(context.base + "/files/" + token({ ...context.app.jobs.public(job), sub: "7", scope: "copy", disposition: "inline" }, context.cfg.jwt), { method: "HEAD" });
        assert.equal(head.status, 200);
        assert.match(head.headers.get("content-disposition"), /^inline;/);
        assert.equal(partial.status, 206); assert.equal(await partial.text(), "%PDF-");
        const response = await download(context, job); assert.equal(response.status, 200);
        assert.match(response.headers.get("content-disposition"), /^attachment;/);
        const data = Buffer.from(await response.arrayBuffer());
        assert.equal(crypto.createHash("sha256").update(data).digest("hex"), job.sha256);
        const row = await audit(context, job); assert.equal(row.arquivo_original_protegido, false); assert.equal(row.arquivo_original_motivo_preservacao, null);
    }
});

test("PDF assinado: preservação byte a byte e exceção de nível 3/4 autenticada", async t => {
    const context = await setup(t), source = pdfFixture(true);
    await fs.writeFile(path.join(context.root, "origin/signed.pdf"), source);
    for (const level of [2, 3, 4]) {
        const job = await wait(context, await submit(context, { ...payload(level, "signed.pdf"), password_notice_allowed: true }));
        assert.equal(job.status, "ready", job.error); assert.equal(job.effectiveLevel, 2);
        assert.equal(job.preservationReason, "assinatura_preexistente"); assert.equal(job.sourceEncrypted, false);
        assert.equal((await download(context, job, { security_level: level === 2 ? 4 : level })).status, 403);
        const response = await download(context, job); assert.equal(response.status, 200);
        assert.deepEqual(Buffer.from(await response.arrayBuffer()), source);
        const row = await audit(context, job); assert.equal(row.arquivo_original_motivo_preservacao, "assinatura_preexistente");
        assert.equal(row.arquivo_original_hash, row.arquivo_baixado_hash);
    }
});

test("PDF protegido: não usar a senha do Portal nem alterar o original", async t => {
    const context = await setup(t);
    const input = path.join(context.root, "origin/source.pdf"), output = path.join(context.root, "origin/protected.pdf");
    await prepare({ input, output, copyId: crypto.randomUUID(), password: "Original-PDF-Password", level: 3, ext: "pdf", cfg: context.cfg });
    const original = await fs.readFile(output);
    const job = await wait(context, await submit(context, { ...payload(4, "protected.pdf"), password: "Different-Portal-Password" }));
    assert.equal(job.status, "ready", job.error); assert.equal(job.effectiveLevel, 2); assert.equal(job.sourceEncrypted, true);
    assert.equal(job.preservationReason, "protecao_preexistente");
    const response = await download(context, job); assert.deepEqual(Buffer.from(await response.arrayBuffer()), original);
    const row = await audit(context, job); assert.equal(row.arquivo_original_protegido, true); assert.equal(row.arquivo_original_motivo_preservacao, "protecao_preexistente");
});

test("PDF inválido: original bloqueado, aviso TXT e tentativa inconclusiva no log", async t => {
    const context = await setup(t); await fs.writeFile(path.join(context.root, "origin/invalid.pdf"), "%PDF-1.7\ninvalid\n%%EOF\n");
    const job = await wait(context, await submit(context, { ...payload(4, "invalid.pdf"), password: "Portal-Password" }));
    assert.equal(job.status, "ready", job.error); assert.equal(job.passwordNotice, true);
    assert.equal(job.preservationReason, "inspecao_inconclusiva"); assert.equal(job.sourceEncrypted, null);
    const response = await download(context, job); assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /^text\/plain/); assert.match(response.headers.get("content-disposition"), /\.txt/);
    assert.match(await response.text(), /original não foi entregue/);
    const row = await audit(context, job); assert.equal(row.situacao, "inconclusivo"); assert.equal(row.concluido_em, null);
    assert.equal(row.arquivo_original_motivo_preservacao, "inspecao_inconclusiva"); assert.notEqual(row.arquivo_original_hash, row.arquivo_baixado_hash);
});

test("PDF sem senha: distinguir configuração ausente de reenvio de credencial", async t => {
    const context = await setup(t);
    let body = { ...payload(4), password_notice_allowed: true };
    let job = await wait(context, await submit(context, body)); assert.equal(job.status, "ready", job.error); assert.equal(job.passwordNotice, true);
    let response = await download(context, job); assert.match(await response.text(), /É preciso definir uma senha/);
    assert.equal(await fs.stat(path.join(context.cfg.auditDir, job.id + ".json")).then(() => true, () => false), false);
    body = payload(4); const id = await submit(context, body); job = await wait(context, id); assert.equal(job.status, "awaiting_password");
    await submit(context, { ...body, password: "Resent-Password-123" }); job = await wait(context, id); assert.equal(job.status, "ready", job.error); assert.equal(job.passwordNotice, false);
});
