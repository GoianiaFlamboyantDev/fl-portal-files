package org.fl.portalfiles;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.nio.file.*;
import java.util.*;
import org.apache.pdfbox.cos.COSName;
import org.apache.pdfbox.pdmodel.*;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.encryption.*;
import org.apache.pdfbox.pdmodel.font.*;
import org.apache.pdfbox.pdmodel.interactive.annotation.PDAnnotationLink;
import org.apache.pdfbox.pdmodel.interactive.action.PDActionURI;
import org.apache.pdfbox.pdmodel.interactive.documentnavigation.outline.*;
import org.apache.pdfbox.pdmodel.interactive.digitalsignature.PDSignature;
import org.apache.pdfbox.rendering.PDFRenderer;
import org.apache.pdfbox.text.PDFTextStripper;

/** Synthetic fixtures exercise classification and preservation, not certificate trust. */
public final class PdfSelfTest {
    static void check(boolean value, String label) {
        if (!value) throw new IllegalStateException(label);
    }
    static ObjectNode request(Path input, Path output, int level, String password) {
        ObjectNode request = new ObjectMapper().createObjectNode();
        request.put("input", input.toString()).put("output", output.toString())
            .put("copyId", UUID.randomUUID().toString()).put("level", level);
        if (password != null) request.put("password", password);
        return request;
    }
    static void fixture(Path file) throws Exception {
        try (PDDocument doc = new PDDocument()) {
            PDPage page = new PDPage(PDRectangle.A4);
            doc.addPage(page);
            try (PDPageContentStream stream = new PDPageContentStream(doc, page)) {
                stream.beginText();
                stream.setFont(new PDType1Font(Standard14Fonts.FontName.HELVETICA), 12);
                stream.newLineAtOffset(40, 750);
                stream.showText("Portal PDF fixture - original content");
                stream.endText();
            }
            PDAnnotationLink link = new PDAnnotationLink();
            link.setRectangle(new PDRectangle(40, 700, 100, 20));
            PDActionURI action = new PDActionURI();
            action.setURI("https://example.invalid/");
            link.setAction(action);
            page.getAnnotations().add(link);
            PDDocumentOutline outline = new PDDocumentOutline();
            PDOutlineItem item = new PDOutlineItem();
            item.setTitle("Original bookmark");
            item.setDestination(page);
            outline.addLast(item);
            doc.getDocumentCatalog().setDocumentOutline(outline);
            doc.getDocumentInformation().setAuthor("Original author");
            doc.save(file.toFile());
        }
    }
    static void equalRendering(PDDocument before, PDDocument after) throws Exception {
        var a = new PDFRenderer(before).renderImageWithDPI(0, 72);
        var b = new PDFRenderer(after).renderImageWithDPI(0, 72);
        check(a.getWidth() == b.getWidth() && a.getHeight() == b.getHeight(), "render size");
        int[] x = a.getRGB(0, 0, a.getWidth(), a.getHeight(), null, 0, a.getWidth());
        int[] y = b.getRGB(0, 0, b.getWidth(), b.getHeight(), null, 0, b.getWidth());
        check(Arrays.equals(x, y), "rendered pixels");
    }
    public static void run() throws Exception {
        Path root = Files.createTempDirectory("portal-pdf-selftest-");
        try {
            Path plain = root.resolve("plain.pdf");
            fixture(plain);
            String password = "PDF-Test-Only-123!";
            for (int level : new int[] {2, 3, 4}) {
                Path output = root.resolve("level-" + level + ".pdf");
                ObjectNode request = request(plain, output, level, password);
                Map<String, Object> result = PdfPrepare.inspectAndPrepare(request);
                check(result.get("effectiveLevel").equals(level), "effective level");
                check(Boolean.FALSE.equals(result.get("sourceEncrypted")), "source unprotected");
                try (PDDocument before = PdfPrepare.open(plain, ""); PDDocument after = PdfPrepare.open(output, level >= 3 ? password : "")) {
                    check(new PDFTextStripper().getText(before).equals(new PDFTextStripper().getText(after)), "text preserved");
                    equalRendering(before, after);
                    check("Original author".equals(after.getDocumentInformation().getAuthor()), "metadata preserved");
                    check("Original bookmark".equals(after.getDocumentCatalog().getDocumentOutline().getFirstChild().getTitle()), "bookmark preserved");
                    check(after.getPage(0).getAnnotations().size() == 1, "link preserved");
                    check(request.get("copyId").asText().equals(after.getDocumentInformation().getCustomMetadataValue("PortalFilesCopyId")), "copy id");
                    check(after.isEncrypted() == (level >= 3), "protection");
                }
            }
            for (String userPassword : List.of("Original-Password", "")) {
                Path protectedFile = root.resolve("protected-" + userPassword.length() + ".pdf");
                try (PDDocument doc = PdfPrepare.open(plain, "")) {
                    StandardProtectionPolicy policy = new StandardProtectionPolicy("Original-Owner", userPassword, new AccessPermission());
                    policy.setEncryptionKeyLength(256); doc.protect(policy); doc.save(protectedFile.toFile());
                }
                Path output = root.resolve("preserved-" + userPassword.length() + ".pdf");
                Map<String, Object> result = PdfPrepare.inspectAndPrepare(request(protectedFile, output, 4, "Portal-Password"));
                check("protecao_preexistente".equals(result.get("preservationReason")), "existing protection");
                check(Boolean.TRUE.equals(result.get("sourceEncrypted")), "existing protection flag");
                check(Files.mismatch(protectedFile, output) == -1, "protected bytes unchanged");
            }
            Path signed = root.resolve("signed.pdf");
            try (PDDocument doc = PdfPrepare.open(plain, "")) {
                PDSignature signature = new PDSignature();
                signature.setFilter(PDSignature.FILTER_ADOBE_PPKLITE);
                signature.setSubFilter(PDSignature.SUBFILTER_ADBE_PKCS7_DETACHED);
                // Deliberately synthetic CMS; detection does not certify validity.
                doc.addSignature(signature, content -> new byte[] {48, 0});
                try (var output = Files.newOutputStream(signed)) { doc.saveIncremental(output); }
            }
            Path signedOutput = root.resolve("signed-preserved.pdf");
            Map<String, Object> signedResult = PdfPrepare.inspectAndPrepare(request(signed, signedOutput, 4, "Portal-Password"));
            check("assinatura_preexistente".equals(signedResult.get("preservationReason")), "signature detected");
            check(Files.mismatch(signed, signedOutput) == -1, "signed bytes unchanged");
            Path invalid = root.resolve("invalid.pdf"), blocked = root.resolve("blocked.pdf");
            Files.writeString(invalid, "%PDF-1.7\ninvalid document\n%%EOF\n");
            Map<String, Object> invalidResult = PdfPrepare.inspectAndPrepare(request(invalid, blocked, 2, null));
            check("inspecao_inconclusiva".equals(invalidResult.get("preservationReason")), "invalid inspection blocked");
            check(!Files.exists(blocked), "invalid original not delivered");
            Path malformedStream = root.resolve("malformed-stream.pdf"), malformedOutput = root.resolve("malformed-output.pdf");
            try (PDDocument doc = PdfPrepare.open(plain, "")) {
                org.apache.pdfbox.pdmodel.common.PDStream stream = new org.apache.pdfbox.pdmodel.common.PDStream(doc);
                try (var raw = stream.getCOSObject().createRawOutputStream()) { raw.write(new byte[] {1, 2, 3, 4}); }
                stream.getCOSObject().setItem(COSName.FILTER, COSName.FLATE_DECODE);
                doc.getPage(0).setContents(stream); doc.save(malformedStream.toFile());
            }
            Map<String, Object> malformedResult = PdfPrepare.inspectAndPrepare(request(malformedStream, malformedOutput, 2, null));
            check("inspecao_inconclusiva".equals(malformedResult.get("preservationReason")), "malformed stream blocked");
            check(!Files.exists(malformedOutput), "malformed stream not delivered");
            Map<String, Object> missing = PdfPrepare.inspectAndPrepare(request(plain, root.resolve("missing.pdf"), 4, null));
            check("password_required".equals(missing.get("code")), "password must be requested");
            System.out.println("PASS: PDF 2/3/4, metadata, text, pixels, links, bookmarks, existing protection, signature bytes and inconclusive inspection.");
        } finally {
            try (var files = Files.walk(root)) {
                for (Path file : files.sorted(Comparator.reverseOrder()).toList()) Files.deleteIfExists(file);
            }
        }
    }
}
