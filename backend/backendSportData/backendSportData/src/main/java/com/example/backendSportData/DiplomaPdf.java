package com.example.backendSportData;

import org.apache.pdfbox.Loader;
import org.apache.pdfbox.rendering.PDFRenderer;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.font.PDType0Font;
import org.apache.pdfbox.pdmodel.font.PDFont;
import org.apache.pdfbox.pdmodel.interactive.viewerpreferences.PDViewerPreferences;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;
import javax.imageio.ImageIO;

@Component
class DiplomaPdf {
    private static final float WIDTH = PDRectangle.A4.getHeight();
    private static final float HEIGHT = PDRectangle.A4.getWidth();
    private static final float TEXT_WIDTH = WIDTH * .60f;
    // The top of LOCUL is 0.708 em above its baseline in Barlow Condensed Bold.
    private static final float RANK_INK_TOP = HEIGHT * (.645f + 2.5f / 210) - 29 * .708f;
    private static final float RANK_SIZE = 43.5f;
    private static final Pattern GROUP_SUFFIX = Pattern.compile("(?iU)\\s*·\\s*grupa\\s+[\\p{L}\\d]+\\s*$");

    static String categoryTitle(String name) {
        return GROUP_SUFFIX.matcher(name).replaceFirst("");
    }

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
            var preferences = new PDViewerPreferences();
            preferences.setPrintScaling(PDViewerPreferences.PRINT_SCALING.None);
            preferences.setDuplex(PDViewerPreferences.DUPLEX.Simplex);
            document.getDocumentCatalog().setViewerPreferences(preferences);
            String category = categoryTitle(result.categoryName());
            var award = AthleteAward.forDiploma(categoryId);
            for (var diploma : result.pages()) {
                var page = new PDPage(new PDRectangle(WIDTH, HEIGHT));
                document.addPage(page);
                try (var stream = new PDPageContentStream(document, page)) {
                    printPage(stream, font, diploma, category, award == null ? "Locul " + diploma.place() : award.title);
                }
            }
            document.save(output);
            return output.toByteArray();
        } catch (IOException error) {
            throw new UncheckedIOException("Diploma nu a putut fi generată.", error);
        }
    }

    private static void printPage(PDPageContentStream stream, PDFont font, Standings.DiplomaPage diploma,
                                  String category, String distinction) throws IOException {
        // All three rows follow the rank's calibrated top edge.
        float rankBaseline = RANK_INK_TOP + RANK_SIZE * .708f;
        float categoryBaseline = rankBaseline + 27;
        stream.setNonStrokingColor(0f, 0f, 0f);
        text(stream, font, distinction, rankBaseline, RANK_SIZE);
        text(stream, font, category, categoryBaseline, 30);
        text(stream, font, diploma.name(), categoryBaseline + 34, 32);
    }

    private static void text(PDPageContentStream stream, PDFont font, String value, float top, float size) throws IOException {
        StringBuilder supported = new StringBuilder();
        for (int codePoint : value.toUpperCase(Locale.forLanguageTag("ro-RO")).codePoints().toArray()) {
            String letter = new String(Character.toChars(codePoint));
            try { font.encode(letter); supported.append(letter); }
            catch (IllegalArgumentException ignored) { supported.append(Character.isWhitespace(codePoint) ? ' ' : '?'); }
        }
        String line = supported.toString().trim().replaceAll("\\s+", " ");
        float actualSize = Math.min(size, TEXT_WIDTH * 1000 / Math.max(1, font.getStringWidth(line)));
        stream.beginText();
        stream.setFont(font, actualSize);
        stream.newLineAtOffset((WIDTH - font.getStringWidth(line) * actualSize / 1000) / 2, HEIGHT - top);
        stream.showText(line);
        stream.endText();
    }
}
