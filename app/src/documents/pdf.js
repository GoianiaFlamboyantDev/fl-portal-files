"use strict";
const { spawn } = require("node:child_process");
const path = require("node:path");

/** Password travels over stdin, never argv, environment or diagnostic output. */
function preparePdf(message) {
    const { cfg, input, output, copyId, level, password } = message;
    return new Promise((resolve, reject) => {
        const child = spawn(
            "java",
            [
                "-Xmx" + cfg.javaHeap + "m",
                "-Djava.io.tmpdir=" + path.dirname(output),
                "-jar",
                cfg.javaJar,
            ],
            {
                stdio: ["pipe", "pipe", "pipe"],
            },
        );
        let stdout = "",
            settled = false;
        const fail = (code) => {
            if (settled) return;
            settled = true;
            reject(Object.assign(Error("PDF preparation failed"), { code }));
        };
        child.stdout.on("data", (chunk) => {
            stdout += chunk;
            if (stdout.length > 65536) {
                child.kill("SIGKILL");
                fail("pdf_helper_failed");
            }
        });
        child.stderr.resume();
        child.stdin.on("error", () => fail("pdf_helper_failed"));
        child.once("error", () => fail("pdf_helper_failed"));
        child.once("close", (code) => {
            if (settled) return;
            if (code !== 0) return fail("pdf_helper_failed");
            try {
                const result = JSON.parse(stdout);
                if (!result.ok)
                    return fail(
                        ["password_required", "pdf_password_too_long"].includes(
                            result.code,
                        )
                            ? result.code
                            : "pdf_helper_failed",
                    );
                if (
                    ![
                        null,
                        "assinatura_preexistente",
                        "protecao_preexistente",
                        "inspecao_inconclusiva",
                    ].includes(result.preservationReason) ||
                    ![null, true, false].includes(result.sourceEncrypted) ||
                    ![2, 3, 4].includes(result.effectiveLevel)
                )
                    return fail("pdf_helper_failed");
                settled = true;
                resolve(result);
            } catch {
                fail("pdf_helper_failed");
            }
        });
        child.stdin.end(
            JSON.stringify({
                format: "pdf",
                input,
                output,
                copyId,
                level,
                password,
            }),
        );
    });
}
module.exports = { preparePdf };
