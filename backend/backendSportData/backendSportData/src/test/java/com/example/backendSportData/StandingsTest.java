package com.example.backendSportData;

import org.apache.pdfbox.Loader;
import org.apache.pdfbox.text.PDFTextStripper;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

import java.time.Instant;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class StandingsTest {
    private final JsonMapper json = new JsonMapper();

    @Test
    void courseRanksPenalizedTimesWithTwoBronzes() {
        var document = json.readTree("""
            {"scores":{},"course":{"version":1,"categoryId":"FT1","categoryName":"Traseu feminin",
             "athletes":[{"id":"a","name":"Ana"},{"id":"b","name":"Ioana"},
                         {"id":"c","name":"Mara"},{"id":"d","name":"Ruxandra"}],
             "runs":{"a":{"elapsedMs":6000,"mistakes":1,"startedAt":null,"finished":true,"finishedAt":1000},
                     "b":{"elapsedMs":9000,"mistakes":0,"startedAt":null,"finished":true,"finishedAt":1100},
                     "c":{"elapsedMs":12000,"mistakes":0,"startedAt":null,"finished":true,"finishedAt":1200},
                     "d":{"elapsedMs":11000,"mistakes":0,"startedAt":null,"finished":true,"finishedAt":1300}}}}
            """);
        var result = Standings.from("FT1", document);
        assertEquals(List.of("ANA", "IOANA", "RUXANDRA", "MARA"), result.pages().stream().map(Standings.DiplomaPage::name).toList());
        assertEquals(List.of(1, 2, 3, 3), result.pages().stream().map(Standings.DiplomaPage::place).toList());
        assertEquals(Instant.ofEpochMilli(1300), result.date());

        var subgroup = json.readTree(document.toString().replace("FT1", "FT1A").replace("Traseu feminin", "Traseu feminin · Grupa A"));
        var subgroupResult = Standings.from("FT1A", subgroup);
        assertEquals("Traseu feminin · Grupa A", subgroupResult.categoryName());
        assertEquals(result.pages(), subgroupResult.pages());
    }

    @Test
    void generatesOneSearchableA4DiplomaPerMemberWithDiacritics() throws Exception {
        var result = new Standings.Result("Kata echipe Masculin 9–10 ani", null,
            List.of(new Standings.DiplomaPage("ANA ȚARĂ", "Club Brașov", 1),
                    new Standings.DiplomaPage("IOANA ȘERBAN", "Club Făgăraș", 1)));
        byte[] pdf = new DiplomaPdf().generate("MKTEAM3", result, Instant.parse("2026-11-29T22:30:00Z"));
        try (var parsed = Loader.loadPDF(pdf)) {
            assertEquals(2, parsed.getNumberOfPages());
            var text = new PDFTextStripper();
            String first = text.getText(parsed);
            assertTrue(first.contains("ANA ȚARĂ"));
            assertTrue(first.contains("KATA ECHIPE MASCULIN 9–10 ANI"));
            assertTrue(first.contains("LOCUL 1"));
            assertFalse(first.contains("Club Brașov"));
            assertFalse(first.contains("30 noiembrie 2026"));
            text.setStartPage(2);
            assertTrue(text.getText(parsed).contains("IOANA ȘERBAN"));
        }
    }
}
