package com.example.backendSportData;

import org.apache.pdfbox.Loader;
import org.apache.pdfbox.text.PDFTextStripper;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

import java.util.List;
import java.util.Map;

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
        var bytes = new BracketPdf().generate(List.of(new Categories.ExportDraw("FKAT3A", "FKAT3", state)),
            Map.of("FKAT3A", new CompetitionSchedule.Time('B', 34950)));
        try (var pdf = Loader.loadPDF(bytes)) {
            assertEquals(1, pdf.getNumberOfPages());
            assertEquals(90, pdf.getPage(0).getRotation());
            assertTrue(pdf.getPage(0).getResources().getXObjectNames().iterator().hasNext());
            var text = new PDFTextStripper().getText(pdf);
            assertTrue(text.contains("FKAT3A · Kata Feminin 6–7 ani"));
            assertTrue(text.contains("B · 09:42:30"));
            assertTrue(text.contains("ANA ȚARĂ"));
            assertTrue(text.contains("Club Brașov"));
            assertTrue(text.contains("IOANA ȘERBAN"));
            assertTrue(text.contains("Câștigător"));
            assertTrue(text.lines().anyMatch(line -> line.strip().equals("5")));
            assertTrue(text.lines().anyMatch(line -> line.strip().equals("0")));
        }
    }

    @Test
    void exportsTheCourseStartListWithTatamiTimeAndSavedResults() throws Exception {
        var state = json.readTree("""
            {"course":{"categoryName":"Traseu feminin · Grupa A",
             "athletes":[{"id":"a","name":"Ana Țară","club":"Club Brașov"},{"id":"b","name":"Iulia Matei"}],
             "runs":{"a":{"finished":true,"elapsedMs":10250,"mistakes":1},
                     "b":{"finished":false,"elapsedMs":4270,"mistakes":0}}}}
            """);
        var bytes = new BracketPdf().generate(List.of(new Categories.ExportDraw("FT3A", "FT3", state)),
            Map.of("FT3A", new CompetitionSchedule.Time('A', 34200)));
        try (var pdf = Loader.loadPDF(bytes)) {
            var text = new PDFTextStripper().getText(pdf);
            assertEquals(1, pdf.getNumberOfPages());
            assertTrue(pdf.getPage(0).getResources().getXObjectNames().iterator().hasNext());
            assertTrue(text.contains("FT3A") && text.contains("Traseu feminin · Grupa A"));
            assertTrue(text.contains("Tatami A · 09:30"));
            assertTrue(text.contains("Timp cronometrat") && text.contains("Greșeli") && text.contains("Timp final"));
            assertTrue(text.contains("ANA ȚARĂ") && text.contains("Club Brașov") && text.contains("IULIA MATEI"));
            assertTrue(text.contains("00:10,25") && text.contains("00:11,25"));
            assertTrue(text.contains("1 s pentru fiecare greșeală"));
            assertFalse(text.contains("00:04,27"));
        }
    }

    @Test
    void repeatsCourseSheetHeadingsAndKeepsTheStartOrderAcrossPages() throws Exception {
        var state = json.createObjectNode();
        var athletes = state.putObject("course").put("categoryName", "Traseu masculin").putArray("athletes");
        for (int i = 1; i <= 15; i++) {
            athletes.addObject().put("id", "a" + i).put("name", "Sportiv " + i);
        }
        var bytes = new BracketPdf().generate(List.of(new Categories.ExportDraw("MT1", null, state)),
            Map.of("MT1", new CompetitionSchedule.Time('A', 36000)));
        try (var pdf = Loader.loadPDF(bytes)) {
            assertEquals(2, pdf.getNumberOfPages());
            var stripper = new PDFTextStripper();
            for (int page = 1; page <= 2; page++) {
                stripper.setStartPage(page);
                stripper.setEndPage(page);
                var text = stripper.getText(pdf);
                assertTrue(pdf.getPage(page - 1).getResources().getExtGStateNames().iterator().hasNext());
                assertTrue(text.contains("MT1") && text.contains("Tatami A · 10:00") && text.contains("Traseu masculin"));
                assertTrue(text.contains("Timp cronometrat") && text.contains("Fișa " + page + " / 2"));
                assertTrue(text.contains("Clasament") && text.contains("Loc") && text.contains("Nume și prenume sportiv"));
                assertTrue(text.contains("Arbitru") && text.contains("Semnătură"));
                assertEquals(page == 1, text.contains("SPORTIV 14"));
                assertEquals(page == 2, text.contains("SPORTIV 15"));
            }
        }
    }

    @Test
    void showsTheKataTeamRosterUnderTheTeamNameOnTheSheet() throws Exception {
        var state = json.readTree("""
            {"draw":{"categoryName":"Kata echipe feminin","state":{
              "slots":[{"id":"a","name":"Echipa 1","club":"Club Brașov","members":["Ana Țară","Ioana Șerban","Mara Pop"]},
                       {"id":"b","name":"Echipa 2","club":"Club Sibiu","members":["Maria Stan","Elena Pavel","Daria Sava"]}],
              "winners":{"0-0":"a"}
            }}}
            """);
        var bytes = new BracketPdf().generate(List.of(new Categories.ExportDraw("FKTEAM3", null, state)));
        try (var pdf = Loader.loadPDF(bytes)) {
            var text = new PDFTextStripper().getText(pdf);
            assertTrue(text.contains("ECHIPA 1") && text.contains("ECHIPA 2"));
            for (String name : List.of("Ana Țară", "Ioana Șerban", "Mara Pop")) {
                assertEquals(2, text.lines().filter(line -> line.strip().equals(name)).count(), name);
            }
            assertTrue(text.contains("Maria Stan") && text.contains("Elena Pavel") && text.contains("Daria Sava"));
            assertFalse(text.contains("Club Brașov") || text.contains("Club Sibiu"));
        }
    }

    @Test
    void showsTheAthleteWithAByeDirectlyInTheNextMatch() throws Exception {
        var state = json.readTree("""
            {"draw":{"categoryName":"Kata Feminin","state":{
              "slots":[{"id":"a","name":"Ana Țară","club":"Club Brașov"},null,
                       {"id":"b","name":"Ioana Șerban"},{"id":"c","name":"Mara Pop"}],
              "winners":{}
            }}}
            """);
        var bytes = new BracketPdf().generate(List.of(new Categories.ExportDraw("FKAT3", null, state)));
        try (var pdf = Loader.loadPDF(bytes)) {
            var text = new PDFTextStripper().getText(pdf);
            assertFalse(text.contains("Tur liber"));
            assertEquals(1, text.lines().filter(line -> line.strip().equals("ANA ȚARĂ")).count());
            assertEquals(1, text.lines().filter(line -> line.strip().equals("Club Brașov")).count());
            assertTrue(text.contains("IOANA ȘERBAN") && text.contains("MARA POP"));
            assertTrue(text.indexOf("ANA ȚARĂ") > text.indexOf("MARA POP"), "The bye advances to the final column");
        }
    }

    @Test
    void retainsASoleParticipantAtTheEndOfAnAutomaticDraw() throws Exception {
        var state = json.readTree("""
            {"draw":{"categoryName":"Kata Feminin","state":{
              "slots":[null,{"id":"a","name":"Ana Țară"},null,null],"winners":{}
            }}}
            """);
        var bytes = new BracketPdf().generate(List.of(new Categories.ExportDraw("FKAT3", null, state)));
        try (var pdf = Loader.loadPDF(bytes)) {
            var text = new PDFTextStripper().getText(pdf);
            assertEquals(1, text.lines().filter(line -> line.strip().equals("ANA ȚARĂ")).count());
            assertFalse(text.contains("Tur liber"));
            assertTrue(text.contains("Un singur participant"));
        }
    }

    @Test
    void splitsLargeDrawsIntoReadableSheetsWithoutLosingEntrants() throws Exception {
        var document = json.createObjectNode();
        var draw = document.putObject("draw").put("categoryName", "Kumite Seniori");
        var state = draw.putObject("state");
        var slots = state.putArray("slots");
        for (int i = 1; i <= 32; i++) {
            if (i == 2) slots.addNull();
            else slots.addObject().put("id", "a" + i).put("name", "Sportiv " + i);
        }
        state.putObject("winners");
        var bytes = new BracketPdf().generate(List.of(new Categories.ExportDraw("MKU21", null, document)));
        try (var pdf = Loader.loadPDF(bytes)) {
            assertEquals(3, pdf.getNumberOfPages());
            var text = new PDFTextStripper().getText(pdf);
            var lines = text.lines().map(String::strip).toList();
            assertEquals(1, lines.stream().filter("SPORTIV 1"::equals).count());
            for (int i = 3; i <= 32; i++) {
                assertTrue(lines.contains("SPORTIV " + i), "Participant " + i);
            }
            assertFalse(text.contains("Tur liber"));
            assertTrue(text.contains("Planșa 1/3"));
            assertTrue(text.contains("Planșa 3/3"));
        }
    }
}
