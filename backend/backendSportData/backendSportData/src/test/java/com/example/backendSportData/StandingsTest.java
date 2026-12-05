package com.example.backendSportData;

import org.apache.pdfbox.Loader;
import org.apache.pdfbox.text.PDFTextStripper;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

import java.time.Instant;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class StandingsTest {
    private final JsonMapper json = new JsonMapper();

    @Test
    void gradedOpenKataReplaysOnlyTiesAndPrintsBothBronzesFromFreshSemifinalMarks() throws Exception {
        String category = "FKATOPEN1A";
        var document = json.createObjectNode();
        document.putObject("scores");
        var draw = document.putObject("draw").put("categoryId", category).put("categoryName", "Kata Open · Grupa A")
            .put("version", 1).put("drawId", "draw");
        draw.putObject("results");
        var state = draw.putObject("state");
        state.putObject("winners");
        var slots = state.putArray("slots");
        for (String id : List.of("a", "b", "c", "d", "e", "f")) slots.addObject().put("id", id).put("name", id);
        slots.addNull().addNull();
        var grades = draw.putObject("openKata").put("updatedAt", 1200);
        var quarters = grades.putArray("quarters");
        quarters.add(json.readTree("""
            {"a":[78,78,78],"b":[61,62,65],"c":[60,62,66],"d":[60,63,65],"e":[63,60,65],"f":[65,63,60]}
            """));
        assertNull(Standings.from(category, document));
        var tie = quarters.addObject();
        tie.set("a", json.readTree("[60,60,60]"));
        assertThrows(ResponseStatusException.class, () -> Standings.from(category, document));
        tie.remove("a");
        tie.set("d", json.readTree("[65,65,65]"));
        tie.set("e", json.readTree("[68,68,68]"));
        tie.set("f", json.readTree("[68,68,68]"));
        var semis = grades.putArray("semis");
        semis.add(json.readTree("""
            {"a":[60,63,65],"b":[61,62,65],"c":[60,62,66],"f":[71,71,71]}
            """));
        assertThrows(ResponseStatusException.class, () -> Standings.from(category, document));
        quarters.add(json.readTree("""
            {"e":[65,65,65],"f":[70,70,70]}
            """));
        var result = Standings.confirmAwards(category, json.createObjectNode(), document).result();
        assertEquals(List.of("F", "B", "C", "A"), result.pages().stream().map(Standings.DiplomaPage::name).toList());
        assertEquals(List.of(1, 2, 3, 3), result.pages().stream().map(Standings.DiplomaPage::place).toList());
        try (var pdf = Loader.loadPDF(new DiplomaPdf().generate(category, result, Instant.ofEpochMilli(1200)))) {
            assertEquals(4, pdf.getNumberOfPages());
            assertEquals(2, new PDFTextStripper().getText(pdf).lines().filter(line -> line.strip().equals("LOCUL 3")).count());
        }
        ((ObjectNode) semis.get(0)).set("f", json.readTree("[7.1,71,71]"));
        assertThrows(ResponseStatusException.class, () -> Standings.from(category, document));
    }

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
    void confirmsThreeBronzesInTheElevenToTwelveCourseAndPrintsOnlyMedalists() throws Exception {
        String category = "FT9B";
        var proposed = json.createObjectNode();
        proposed.putObject("scores");
        var course = proposed.putObject("course").put("version", 1)
            .put("categoryId", category).put("categoryName", "Traseu");
        var athletes = course.putArray("athletes");
        var runs = course.putObject("runs");
        for (int i = 6; i > 0; i--) {
            String id = "a" + i;
            athletes.addObject().put("id", id).put("name", "Sportiv " + i);
            runs.putObject(id).put("elapsedMs", i * 1000).put("mistakes", 0).putNull("startedAt")
                .put("finished", true).put("finishedAt", 10_000);
        }

        assertEquals(4, Standings.confirmAwards(category, proposed, proposed).result().pages().size());
        var confirmed = Standings.confirmAwards(category, json.createObjectNode(), proposed);
        assertEquals(3, confirmed.document().path("course").path("bronzeLimit").asInt());
        assertEquals(confirmed.result(), Standings.from(category, confirmed.document()));
        assertEquals(confirmed.result(), Standings.confirmAwards(category, confirmed.document(), proposed).result());
        assertEquals(List.of("SPORTIV 1", "SPORTIV 2", "SPORTIV 3", "SPORTIV 4", "SPORTIV 5"),
            confirmed.result().pages().stream().map(Standings.DiplomaPage::name).toList());
        assertEquals(List.of(1, 2, 3, 3, 3),
            confirmed.result().pages().stream().map(Standings.DiplomaPage::place).toList());

        byte[] pdf = new DiplomaPdf().generate(category, confirmed.result(), Instant.parse("2026-11-29T22:30:00Z"));
        try (var parsed = Loader.loadPDF(pdf)) {
            assertEquals(5, parsed.getNumberOfPages());
            String text = new PDFTextStripper().getText(parsed);
            assertEquals(3, text.lines().filter(line -> line.strip().equals("LOCUL 3")).count());
        }
    }

    @Test
    void flaggedKataResultsRequireThreeVotesAndTheMajorityWinner() {
        var document = completeBracket("FKAT15AB");
        assertNotNull(Standings.podium("FKAT15AB", document));
        var finalScore = (ObjectNode) document.path("scores").path("2-0");
        finalScore.put("scoring", "kata-flags");
        var votes = (ObjectNode) finalScore.path("scores");
        votes.put("red", 1).put("blue", 2);
        assertNotNull(Standings.podium("FKAT15AB", document));
        votes.put("blue", 3);
        assertThrows(ResponseStatusException.class, () -> Standings.podium("FKAT15AB", document));
        votes.put("red", 2).put("blue", 1);
        assertThrows(ResponseStatusException.class, () -> Standings.podium("FKAT15AB", document));
    }

    @Test
    void awardsThirdBronzeToTheChampionsQuarterfinalOpponentOnlyInEligibleBrackets() {
        var junior = Standings.confirmAwards("FKAT15AB", json.createObjectNode(), completeBracket("FKAT15AB"));
        assertEquals(3, junior.document().path("draw").path("bronzeLimit").asInt());
        assertEquals(List.of("E", "A", "C", "G", "F"),
            junior.result().pages().stream().map(Standings.DiplomaPage::name).toList());
        assertEquals(List.of(1, 2, 3, 3, 3),
            junior.result().pages().stream().map(Standings.DiplomaPage::place).toList());
        assertEquals(junior.result(), Standings.from("FKAT15AB", junior.document()));

        var older = completeBracket("FKAT18");
        ((ObjectNode) older.path("draw")).put("bronzeLimit", 3);
        var confirmed = Standings.confirmAwards("FKAT18", json.createObjectNode(), older);
        assertFalse(confirmed.document().path("draw").has("bronzeLimit"));
        assertEquals(List.of(1, 2, 3, 3),
            confirmed.result().pages().stream().map(Standings.DiplomaPage::place).toList());
    }

    private ObjectNode completeBracket(String category) {
        var document = json.createObjectNode();
        var scores = document.putObject("scores");
        var draw = document.putObject("draw").put("version", 1).put("drawId", "draw")
            .put("categoryId", category).put("categoryName", "Kata");
        var results = draw.putObject("results");
        var state = draw.putObject("state");
        var slots = state.putArray("slots");
        for (String id : List.of("a", "b", "c", "d", "e", "f", "g", "h")) {
            slots.addObject().put("id", id).put("name", id);
        }
        var winners = state.putObject("winners");
        for (var match : List.of(
            List.of("0-0", "a", "b"), List.of("0-1", "c", "d"),
            List.of("0-2", "e", "f"), List.of("0-3", "g", "h"),
            List.of("1-0", "a", "c"), List.of("1-1", "e", "g"), List.of("2-0", "a", "e")
        )) {
            String id = match.get(0);
            boolean redWon = !id.equals("2-0");
            var score = scores.putObject(id).put("version", 1).put("epoch", 0).put("drawId", "draw")
                .put("categoryId", category).put("matchId", id).put("remainingMs", 0).put("running", false)
                .put("winner", redWon ? "red" : "blue");
            score.putObject("red").put("id", match.get(1));
            score.putObject("blue").put("id", match.get(2));
            score.putObject("scores").put("red", redWon ? 1 : 0).put("blue", redWon ? 0 : 1);
            var penalties = score.putObject("penalties");
            for (String side : List.of("red", "blue")) {
                var flags = penalties.putArray(side);
                for (int i = 0; i < 6; i++) flags.add(false);
            }
            results.set(id, score);
            winners.put(id, match.get(redWon ? 1 : 2));
        }
        return document;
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
