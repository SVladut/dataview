package com.example.backendSportData;

import org.apache.pdfbox.Loader;
import org.apache.pdfbox.text.PDFTextStripper;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class BracketPdfTest {
    private final JsonMapper json = new JsonMapper();

    @Test
    void positionsPublishedNamesAndScoresOnTheSuppliedA4Sheet() throws Exception {
        var state = json.readTree("""
            {"draw":{"categoryName":"Kata Feminin 6–7 ani","drawId":"draw1","state":{
              "slots":[{"id":"a","name":"Ana Țară","club":"Club Brașov"},{"id":"b","name":"Ioana Șerban","club":"Club Sibiu"}],
              "winners":{"0-0":"a"}
            },"results":{"0-0":{"version":1,"drawId":"draw1","categoryId":"FKAT3A","matchId":"0-0","epoch":0,
              "red":{"id":"a"},"blue":{"id":"b"},"winner":"red","scores":{"red":5,"blue":0}}}},"scores":{}}
            """);
        var bytes = new BracketPdf().generate(List.of(new Categories.ExportDraw("FKAT3A", "FKAT3", state)));
        try (var pdf = Loader.loadPDF(bytes)) {
            assertEquals(1, pdf.getNumberOfPages());
            assertEquals(90, pdf.getPage(0).getRotation());
            assertTrue(pdf.getPage(0).getResources().getXObjectNames().iterator().hasNext());
            var text = new PDFTextStripper().getText(pdf);
            assertTrue(text.contains("FKAT3A · Kata Feminin 6–7 ani"));
            assertTrue(text.contains("ANA ȚARĂ"));
            assertTrue(text.contains("Club Brașov"));
            assertTrue(text.contains("IOANA ȘERBAN"));
            assertTrue(text.contains("Câștigător"));
            assertTrue(text.lines().anyMatch(line -> line.strip().equals("5")));
            assertTrue(text.lines().anyMatch(line -> line.strip().equals("0")));
        }
    }

    @Test
    void splitsLargeDrawsIntoReadableSheetsWithoutLosingEntrants() throws Exception {
        var document = json.createObjectNode();
        var draw = document.putObject("draw").put("categoryName", "Kumite Seniori");
        var state = draw.putObject("state");
        var slots = state.putArray("slots");
        for (int i = 1; i <= 32; i++) slots.addObject().put("id", "a" + i).put("name", "Sportiv " + i);
        state.putObject("winners");
        var bytes = new BracketPdf().generate(List.of(new Categories.ExportDraw("MKU21", null, document)));
        try (var pdf = Loader.loadPDF(bytes)) {
            assertEquals(3, pdf.getNumberOfPages());
            var text = new PDFTextStripper().getText(pdf);
            var lines = text.lines().map(String::strip).toList();
            for (int i = 1; i <= 32; i++) {
                assertTrue(lines.contains("SPORTIV " + i), "Participant " + i);
            }
            assertTrue(text.contains("Planșa 1/3"));
            assertTrue(text.contains("Planșa 3/3"));
        }
    }
}
