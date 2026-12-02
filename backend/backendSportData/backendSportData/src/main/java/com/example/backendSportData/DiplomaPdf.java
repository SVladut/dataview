package com.example.backendSportData;

import org.apache.pdfbox.Loader;
import org.apache.pdfbox.rendering.PDFRenderer;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.font.PDType0Font;
import org.apache.pdfbox.pdmodel.font.PDFont;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import javax.imageio.ImageIO;

@Component
class DiplomaPdf {
    private static final float WIDTH = PDRectangle.A4.getWidth();
    private static final float HEIGHT = PDRectangle.A4.getHeight();
    private static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("d MMMM uuuu", Locale.forLanguageTag("ro-RO"))
        .withZone(ZoneId.of("Europe/Bucharest"));

    static List<byte[]> renderPages(byte[] pdf, float dpi) throws IOException {
        List<byte[]> pages = new ArrayList<>();
        try (var document = Loader.loadPDF(pdf)) {
            var renderer = new PDFRenderer(document);
            for (int i = 0; i < document.getNumberOfPages(); i++) {
                var image = renderer.renderImageWithDPI(i, dpi);
                try (var output = new ByteArrayOutputStream()) {
                    ImageIO.write(image, "png", output);
                    pages.add(output.toByteArray());
                } finally { image.flush(); }
            }
        }
        return pages;
    }

    byte[] generate(String categoryId, Standings.Result result, Instant date) {
        try (var document = new PDDocument(); var output = new ByteArrayOutputStream();
             var fontFile = new ClassPathResource("static/fonts/BarlowCondensed-Bold.ttf").getInputStream()) {
            var font = PDType0Font.load(document, fontFile);
            document.getDocumentInformation().setTitle("Rezultate " + categoryId + " · VictoryCup");
            for (var diploma : result.pages()) {
                var page = new PDPage(PDRectangle.A4);
                document.addPage(page);
                try (var stream = new PDPageContentStream(document, page)) {
                    printPage(stream, font, diploma, result.categoryName(), DATE.format(date));
                }
            }
            document.save(output);
            return output.toByteArray();
        } catch (IOException error) {
            throw new UncheckedIOException("Diploma nu a putut fi generată.", error);
        }
    }

    private static void printPage(PDPageContentStream stream, PDFont font, Standings.DiplomaPage diploma,
                                  String category, String date) throws IOException {
        int ink = 0x182638;
        int muted = 0x516176;
        int medal = switch (diploma.place()) {
            case 1 -> 0x875912;
            case 2 -> 0x435973;
            default -> 0x874a35;
        };
        fill(stream, 0xfffdf8, 0, 0, WIDTH, HEIGHT);
        stream.setStrokingColor(.13f, .23f, .35f);
        stream.setLineWidth(1.4f);
        stream.addRect(26, 26, WIDTH - 52, HEIGHT - 52);
        stream.stroke();
        stream.setStrokingColor(.76f, .72f, .60f);
        stream.setLineWidth(.5f);
        stream.addRect(32, 32, WIDTH - 64, HEIGHT - 64);
        stream.stroke();
        fill(stream, 0xb64f64, 52, HEIGHT - 55, 42, 3);
        fill(stream, 0x305f93, WIDTH - 94, HEIGHT - 55, 42, 3);
        text(stream, font, "VICTORYCUP", 86, 22, muted, 1);
        text(stream, font, "DIPLOMĂ", 174, 65, ink, 1);
        text(stream, font, "Locul " + diploma.place(), 253, 35, medal, 1);
        float afterName = text(stream, font, diploma.name(), 379, 42, ink, 3);
        float afterClub = text(stream, font, diploma.club(), afterName + 20, 23, muted, 2);
        float categoryTop = Math.max(520, afterClub + 28);
        text(stream, font, "CATEGORIE", categoryTop, 14, muted, 1);
        float afterCategory = text(stream, font, category, categoryTop + 30, 23, ink, 2);
        text(stream, font, "DATA REZULTATULUI", afterCategory + 32, 14, muted, 1);
        text(stream, font, date, afterCategory + 61, 22, ink, 1);
    }

    private static void fill(PDPageContentStream stream, int color, float x, float y, float w, float h) throws IOException {
        setFill(stream, color);
        stream.addRect(x, y, w, h);
        stream.fill();
    }

    private static void setFill(PDPageContentStream stream, int color) throws IOException {
        stream.setNonStrokingColor(((color >> 16) & 255) / 255f, ((color >> 8) & 255) / 255f, (color & 255) / 255f);
    }

    private static float text(PDPageContentStream stream, PDFont font, String value, float top, float size, int color,
                              int maxLines) throws IOException {
        StringBuilder supported = new StringBuilder();
        for (int codePoint : value.codePoints().toArray()) {
            String letter = new String(Character.toChars(codePoint));
            try { font.encode(letter); supported.append(letter); }
            catch (IllegalArgumentException ignored) { supported.append(Character.isWhitespace(codePoint) ? ' ' : '?'); }
        }
        List<String> lines;
        do {
            lines = new ArrayList<>();
            String line = "";
            for (String word : supported.toString().trim().split("\\s+")) {
                String next = line.isEmpty() ? word : line + " " + word;
                if (!line.isEmpty() && font.getStringWidth(next) * size / 1000 > 460) {
                    lines.add(line);
                    line = word;
                } else line = next;
            }
            lines.add(line);
            if (lines.size() <= maxLines) break;
            size *= .88f;
        } while (true);
        setFill(stream, color);
        for (String line : lines) {
            float actualSize = Math.min(size, 460_000 / Math.max(1, font.getStringWidth(line)));
            stream.beginText();
            stream.setFont(font, actualSize);
            stream.newLineAtOffset((WIDTH - font.getStringWidth(line) * actualSize / 1000) / 2, HEIGHT - top);
            stream.showText(line);
            stream.endText();
            top += size * 1.13f;
        }
        return top;
    }
}
