package com.example.backendSportData;

import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class MedalRankingsTest {
    private final JsonMapper json = new JsonMapper();

    @Test
    void aggregatesIndividualAndTeamMedalsAndCreditsEachMembersClub() {
        var catalog = json.readTree("""
            {"athletes":[
                {"id":"ana","name":"Ana Țară","club":"Club Brașov"},
                {"id":"same-name","name":"Ana Țară","club":"Club Brașov"},
                {"id":"ioana","name":"Ioana","club":"Club Sibiu"},
                {"id":"mara","name":"Mara","club":"Club Brașov"}
            ],"registrations":[
                {"athleteId":"ana","categoryId":"FKTEAM1","team":1},
                {"athleteId":"same-name","categoryId":"FKTEAM1","team":2},
                {"athleteId":"ioana","categoryId":"FKTEAM1","team":1},
                {"athleteId":"mara","categoryId":"FKTEAM1","team":2}
            ]}
            """);
        var teams = teamFinal();
        var course = course("FT1", """
            [{"id":"ana","name":"Ana Țară","club":"club brasov"},
             {"id":"ioana","name":"Ioana","club":"Club Sibiu"},
             {"id":"mara","name":"Mara","club":"Club Brașov"}]
            """, true);
        var report = MedalRankings.from(catalog, List.of(teams, course));
        assertEquals(List.of(
            new MedalRankings.Row(1, "Club Brașov", List.of(), 2, 2, 1, 11),
            new MedalRankings.Row(2, "Club Sibiu", List.of(), 1, 1, 0, 5)
        ), report.clubs());
        assertEquals(List.of(
            new MedalRankings.Row(1, "ANA ȚARĂ", List.of("Club Brașov"), 2, 0, 0, 6),
            new MedalRankings.Row(2, "IOANA", List.of("Club Sibiu"), 1, 1, 0, 5),
            new MedalRankings.Row(3, "MARA", List.of("Club Brașov"), 0, 1, 1, 3),
            new MedalRankings.Row(4, "ANA ȚARĂ", List.of("Club Brașov"), 0, 1, 0, 2)
        ), report.athletes());
        assertEquals(List.of("ANA ȚARĂ"), report.bestAthletes().get(AthleteAward.FEMALE).stream().map(MedalRankings.Row::name).toList());
    }

    @Test
    void selectsByPointsThenMedalsAndKeepsEveryExactTieWithinEachDivision() {
        var catalog = json.readTree("""
            {"athletes":[{"id":"Ana","gender":"Feminin"}],"registrations":[]}
            """);
        var results = List.of(
            race("MT1", "Ion", "Dan", "Paul"), race("MT2", "Dan", "Ion", "Paul"), race("MT3", "Paul", "Mihai"),
            race("FT1", "Ana", "Ioana"), race("FT2", "Mara", "Ioana"), race("FT3", "Oana", "Ioana"),
            race("MT4", "Ana", "Andrei"));
        var report = MedalRankings.from(catalog, results);
        assertEquals(List.of("DAN", "ION"), report.bestAthletes().get(AthleteAward.MALE).stream().map(MedalRankings.Row::name).toList());
        assertEquals(List.of("ANA"), report.bestAthletes().get(AthleteAward.FEMALE).stream().map(MedalRankings.Row::name).toList());
        assertTrue(MedalRankings.from(catalog, List.of()).bestAthletes().isEmpty());
    }

    private Categories.ExportDraw race(String category, String... names) {
        var roster = json.createArrayNode();
        for (String name : names) roster.addObject().put("id", name).put("name", name).put("club", "Club");
        return course(category, json.writeValueAsString(roster), true);
    }

    @Test
    void includesRegisteredClubsAtZeroBeforeAndAfterTheFirstPodium() {
        var catalog = json.readTree("""
            {"athletes":[
                {"id":"a","name":"Ana","club":"Club Vechi"},
                {"id":"b","name":"Bea","club":"Club Brașov"},
                {"id":"c","name":"Cora","club":"club brasov"},
                {"id":"d","name":"Dora","club":"Club Arad"},
                {"id":"e","name":"Eva","club":"Club Fără Înscrieri"}
            ],"registrations":[
                {"athleteId":"a","categoryId":"FT1","club":"Club Sibiu"},
                {"athleteId":"b","categoryId":"FT1"},
                {"athleteId":"c","categoryId":"FKAT1"},
                {"athleteId":"d","categoryId":"FKAT2"}
            ]}
            """);
        var initial = MedalRankings.from(catalog, List.of());
        assertEquals(List.of(
            new MedalRankings.Row(1, "Club Arad", List.of(), 0, 0, 0, 0),
            new MedalRankings.Row(1, "Club Brașov", List.of(), 0, 0, 0, 0),
            new MedalRankings.Row(1, "Club Sibiu", List.of(), 0, 0, 0, 0)
        ), initial.clubs());
        assertTrue(initial.athletes().isEmpty());

        var completed = course("FT1", """
            [{"id":"a","name":"Ana","club":"Club Sibiu"},{"id":"b","name":"Bea","club":"Club Brașov"}]
            """, true);
        var report = MedalRankings.from(catalog, List.of(completed));
        assertEquals(List.of(
            new MedalRankings.Row(1, "Club Sibiu", List.of(), 1, 0, 0, 3),
            new MedalRankings.Row(2, "Club Brașov", List.of(), 0, 1, 0, 2),
            new MedalRankings.Row(3, "Club Arad", List.of(), 0, 0, 0, 0)
        ), report.clubs());
        assertEquals(List.of("ANA", "BEA"), report.athletes().stream().map(MedalRankings.Row::name).toList());
    }

    @Test
    void confirmedPodiumsUseSharedRanksAndPartialRunsAwardNothing() {
        var catalog = json.readTree("{\"athletes\":[],\"registrations\":[]}");
        var completed = course("FT1", """
            [{"id":"a","name":"Ana","club":"A"},
             {"id":"b","name":"Bea","club":"B"},
             {"id":"c","name":"Cora","club":"C"},
             {"id":"d","name":"Dora","club":"D"}]
            """, true);
        var partial = course("FT2", """
            [{"id":"e","name":"Eva","club":"E"},{"id":"f","name":"Flora","club":"F"}]
            """, false);
        var report = MedalRankings.from(catalog, List.of(completed, partial));
        assertEquals(List.of(3, 2, 1, 1), report.athletes().stream().map(MedalRankings.Row::points).toList());
        assertEquals(List.of(1, 2, 3, 3), report.clubs().stream().map(MedalRankings.Row::rank).toList());
        assertEquals(List.of("ANA", "BEA", "CORA", "DORA"), report.athletes().stream().map(MedalRankings.Row::name).toList());
        assertTrue(MedalRankings.from(catalog, List.of(partial)).athletes().isEmpty());
    }

    private Categories.ExportDraw teamFinal() {
        var document = json.createObjectNode();
        var draw = document.putObject("draw").put("version", 1).put("categoryId", "FKTEAM1A")
            .put("drawId", "team-final").put("categoryName", "Kata echipe · Grupa A");
        var state = draw.putObject("state");
        var slots = json.readTree("""
            [{"id":"1","name":"Echipa 1","club":"Club Brașov","members":["Ana Țară","Ioana"],"memberClubs":["Club Brașov","Club Sibiu"]},
             {"id":"2","name":"Echipa 2","club":"Club Brașov","members":["Ana Țară","Mara"]}]
            """);
        state.set("slots", slots);
        state.putObject("winners").put("0-0", "1");
        var score = document.putObject("scores").putObject("0-0").put("version", 1).put("epoch", 0)
            .put("drawId", "team-final").put("categoryId", "FKTEAM1A").put("matchId", "0-0")
            .put("remainingMs", 0).put("running", false).put("winner", "red");
        score.set("red", slots.path(0));
        score.set("blue", slots.path(1));
        score.putObject("scores").put("red", 1).put("blue", 0);
        var penalties = score.putObject("penalties");
        for (String side : List.of("red", "blue")) {
            var marks = penalties.putArray(side);
            for (int i = 0; i < 6; i++) marks.add(false);
        }
        draw.putObject("results").set("0-0", score.deepCopy());
        return new Categories.ExportDraw("FKTEAM1A", "FKTEAM1", document);
    }

    private Categories.ExportDraw course(String id, String roster, boolean complete) {
        var document = json.createObjectNode();
        document.putObject("scores");
        var course = document.putObject("course").put("version", 1).put("categoryId", id).put("categoryName", "Traseu");
        var athletes = json.readTree(roster);
        course.set("athletes", athletes);
        var runs = course.putObject("runs");
        for (int index = 0; index < (complete ? athletes.size() : 1); index++) {
            runs.putObject(athletes.path(index).path("id").asText()).put("elapsedMs", 1000 + index)
                .put("mistakes", 0).putNull("startedAt").put("finished", true);
        }
        return new Categories.ExportDraw(id, null, document);
    }
}
