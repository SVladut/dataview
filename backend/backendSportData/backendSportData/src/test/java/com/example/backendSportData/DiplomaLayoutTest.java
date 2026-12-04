package com.example.backendSportData;

import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.rendering.PDFRenderer;
import org.apache.pdfbox.text.PDFTextStripper;
import org.apache.pdfbox.text.TextPosition;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class DiplomaLayoutTest {
    @Test
    void printsOnlyThreeBlackUppercaseRowsInsideThePreprintedPanel() throws Exception {
        verify("Kata Feminin 9–10 ani · Grupa A", "Ana Țară Șerban", true);
    }

    @Test
    void keepsLongCategoriesAndNamesOnTheirOwnCenteredRows() throws Exception {
        verify("Kata echipe Masculin 14–15 ani 10–9 KYU · Grupa A — Finala", "Alexandru Ștefan Constantin Popescu Ionescu ".repeat(5), false);
    }

    private static void verify(String category, String name, boolean inspectRaster) throws Exception {
        byte[] bytes = new DiplomaPdf().generate("FKAT3", new Standings.Result(category, null,
            List.of(new Standings.DiplomaPage(name, "Club Brașov", 2))), Instant.parse("2026-12-04T08:00:00Z"));
        try (var pdf = Loader.loadPDF(bytes)) {
            assertEquals(1, pdf.getNumberOfPages());
            var page = pdf.getPage(0);
            float width = page.getMediaBox().getWidth(), height = page.getMediaBox().getHeight();
            assertEquals(PDRectangle.A4.getHeight(), width, .001f);
            assertEquals(PDRectangle.A4.getWidth(), height, .001f);
            assertEquals(0, page.getRotation());
            assertEquals("None", pdf.getDocumentCatalog().getViewerPreferences().getPrintScaling());
            assertEquals("Simplex", pdf.getDocumentCatalog().getViewerPreferences().getDuplex());
            var collector = new Positions();
            String text = collector.getText(pdf);
            var rows = text.lines().filter(line -> !line.isBlank()).toList();
            assertEquals(List.of("LOCUL 2", category.toUpperCase(java.util.Locale.forLanguageTag("ro-RO")),
                name.trim().toUpperCase(java.util.Locale.forLanguageTag("ro-RO"))), rows);
            for (float baseline : new float[] { .645f, .675f, .708f }) {
                var row = collector.positions.stream().filter(p -> Math.abs(p.getYDirAdj() - height * baseline) < .1).toList();
                assertFalse(row.isEmpty());
                float left = row.get(0).getXDirAdj();
                var last = row.get(row.size() - 1);
                float right = last.getXDirAdj() + last.getWidthDirAdj();
                assertEquals(width / 2, (left + right) / 2, .5f);
                assertTrue(left >= width * .199f && right <= width * .801f);
            }
            if (inspectRaster) {
                var image = new PDFRenderer(pdf).renderImageWithDPI(0, 72);
                int ink = 0;
                for (int y = 0; y < image.getHeight(); y++) {
                    for (int x = 0; x < image.getWidth(); x++) {
                        int rgb = image.getRGB(x, y) & 0xffffff;
                        if (rgb == 0xffffff) continue;
                        ink++;
                        assertTrue(x >= image.getWidth() * .19 && x <= image.getWidth() * .81);
                        assertTrue(y >= image.getHeight() * .54 && y <= image.getHeight() * .72);
                        assertEquals((rgb >> 16) & 255, (rgb >> 8) & 255);
                        assertEquals(rgb & 255, (rgb >> 8) & 255);
                    }
                }
                assertTrue(ink > 500);
            }
        }
    }

    private static class Positions extends PDFTextStripper {
        final List<TextPosition> positions = new ArrayList<>();
        Positions() throws IOException { super(); }
        @Override protected void processTextPosition(TextPosition text) {
            positions.add(text);
            super.processTextPosition(text);
        }
    }
}
