package org.fl.portalfiles;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import java.security.MessageDigest;
import java.util.*;
import org.apache.pdfbox.cos.COSName;
import org.apache.pdfbox.io.IOUtils;
import org.apache.pdfbox.io.RandomAccessReadBufferedFile;
import org.apache.pdfbox.pdfparser.PDFParser;
import org.apache.pdfbox.pdmodel.*;
import org.apache.pdfbox.pdmodel.encryption.*;

/** PDF preparation edits the document model, never reimports or rasterizes pages. */
public final class PdfPrepare {
    static PDDocument open(Path path, String password) throws IOException {
        RandomAccessReadBufferedFile source = new RandomAccessReadBufferedFile(path.toFile());
        try {
            return new PDFParser(source, password, null, null, IOUtils.createTempFileOnlyStreamCache()).parse(false);
        } catch (IOException | RuntimeException e) {
            source.close();
            throw e;
        }
    }

    static List<String> pageManifest(PDDocument doc) throws Exception {
        int count = doc.getNumberOfPages();
        if (count < 1 || count > 10000) throw new IOException("page limit");
        List<String> result = new ArrayList<>();
        for (PDPage page : doc.getPages()) {
            StringBuilder contents = new StringBuilder();
            var streams = page.getContentStreams();
            while (streams.hasNext()) {
                var stream = streams.next();
                // Preserve encoded bytes too: a decoder must not hide content loss.
                try (var raw = stream.getCOSObject().createRawInputStream()) {
                    MessageDigest digest = MessageDigest.getInstance("SHA-256");
                    byte[] buffer = new byte[65536];
                    for (int n; (n = raw.read(buffer)) >= 0;) digest.update(buffer, 0, n);
                    contents.append(HexFormat.of().formatHex(digest.digest())).append(":");
                }
                // PDFBox may recover malformed Flate data. Require strict zlib completion for this common filter.
                var filters = stream.getCOSObject().getFilters();
                boolean flate = COSName.FLATE_DECODE.equals(filters);
                if (filters instanceof org.apache.pdfbox.cos.COSArray array && array.size() == 1)
                    flate = COSName.FLATE_DECODE.equals(array.getObject(0));
                java.util.zip.Inflater inflater = flate ? new java.util.zip.Inflater() : null;
                try (var content = flate
                        ? new java.util.zip.InflaterInputStream(stream.getCOSObject().createRawInputStream(), inflater)
                        : stream.createInputStream()) {
                    MessageDigest digest = MessageDigest.getInstance("SHA-256");
                    byte[] buffer = new byte[65536];
                    for (int n; (n = content.read(buffer)) >= 0;) digest.update(buffer, 0, n);
                    if (inflater != null && !inflater.finished()) throw new IOException("incomplete Flate stream");
                    contents.append(HexFormat.of().formatHex(digest.digest())).append(":");
                } finally {
                    if (inflater != null) inflater.end();
                }
            }
            result.add(contents + ":" + page.getMediaBox() + ":" + page.getCropBox() + ":"
                + page.getRotation() + ":" + page.getAnnotations().size());
        }
        return result;
    }

    static Map<String, Object> inspectAndPrepare(JsonNode request) throws Exception {
        Path input = Path.of(request.get("input").asText());
        Path output = Path.of(request.get("output").asText());
        String copyId = request.get("copyId").asText();
        UUID.fromString(copyId);
        if (Files.exists(output)) throw new IOException("output exists");
        PDDocument document;
        try {
            document = open(input, "");
        } catch (InvalidPasswordException e) {
            // Authentication is required: do not try the Portal password against the original.
            Files.copy(input, output);
            return result(true, "protecao_preexistente", 2);
        } catch (IOException | RuntimeException e) {
            return result(null, "inspecao_inconclusiva", 2);
        }
        try (PDDocument doc = document) {
            boolean encrypted = doc.isEncrypted();
            boolean signed = !doc.getSignatureDictionaries().isEmpty()
                || doc.getDocumentCatalog().getCOSObject().containsKey(COSName.PERMS);
            if (signed || encrypted) {
                Files.copy(input, output);
                return result(encrypted, signed ? "assinatura_preexistente" : "protecao_preexistente", 2);
            }
            List<String> pages = pageManifest(doc);
            if (doc.getDocumentInformation().getCustomMetadataValue("PortalFilesCopyId") != null)
                throw new IOException("already identified");
            int level = request.path("level").asInt();
            String password = request.path("password").asText("");
            if (level >= 3 && password.isEmpty()) return Map.of("ok", false, "code", "password_required");
            if (level >= 3 && password.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 127)
                return Map.of("ok", false, "code", "pdf_password_too_long");
            doc.getDocumentInformation().setCustomMetadataValue("PortalFilesCopyId", copyId);
            if (level >= 3) {
                AccessPermission permissions = new AccessPermission();
                StandardProtectionPolicy policy = new StandardProtectionPolicy(UUID.randomUUID().toString(), password, permissions);
                policy.setEncryptionKeyLength(256);
                policy.setPreferAES(true);
                doc.protect(policy);
            }
            doc.save(output.toFile());
            Files.setPosixFilePermissions(output, PosixFilePermissions.fromString("rw-------"));
            // Reopen output and prove page streams, geometry, annotations count and identifier.
            try (PDDocument check = open(output, level >= 3 ? password : "")) {
                if (!pages.equals(pageManifest(check)) || check.isEncrypted() != (level >= 3)
                    || !copyId.equals(check.getDocumentInformation().getCustomMetadataValue("PortalFilesCopyId")))
                    throw new IOException("verification failed");
            }
            if (level >= 3) {
                boolean rejected = false;
                try (PDDocument ignored = open(output, "")) { /* unexpected opening without password */ }
                catch (InvalidPasswordException expected) { rejected = true; }
                if (!rejected) throw new IOException("unprotected output");
            }
            return result(false, null, level);
        } catch (IOException | RuntimeException e) {
            Files.deleteIfExists(output);
            return result(null, "inspecao_inconclusiva", 2);
        }
    }

    static Map<String, Object> result(Boolean encrypted, String reason, int level) {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("ok", true);
        result.put("sourceEncrypted", encrypted);
        result.put("preservationReason", reason);
        result.put("effectiveLevel", level);
        return result;
    }

    static void process(JsonNode request) throws Exception {
        System.out.println(new ObjectMapper().writeValueAsString(inspectAndPrepare(request)));
    }
}
