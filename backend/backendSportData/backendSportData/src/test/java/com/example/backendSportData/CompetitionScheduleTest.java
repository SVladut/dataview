package com.example.backendSportData;

import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class CompetitionScheduleTest {
    private final JsonMapper json = new JsonMapper();

    @Test
    void schedulesTheThreeSurfacesAndWaitsForKataOnBothBeforeStartingKumite() throws Exception {
        var catalog = catalog(Map.of("FMM1", 3, "FT1", 2, "FT3", 1, "FKAT3", 4, "MKAT3", 8,
            "FKAT4", 2, "FKTEAM1", 2, "FKU1", 5, "MKU1", 5, "FKU7", 3));
        var planner = new CompetitionSchedule(json);
        var times = planner.plan(catalog, List.of());
        assertEquals(List.of("FT1", "FT3", "FMM1", "FKAT3", "MKAT3", "FKAT4", "FKTEAM1", "FKU1", "MKU1", "FKU7"),
            new ArrayList<>(times.keySet()));
        assertTime(times, "FT1", 'A', "09:30");
        assertTime(times, "FT3", 'A', "09:40");
        assertTime(times, "FMM1", 'A', "09:45");
        assertTime(times, "FKAT3", 'B', "09:30");
        assertTime(times, "MKAT3", 'C', "09:30");
        assertTime(times, "FKAT4", 'B', "09:40");
        assertTime(times, "FKTEAM1", 'C', "09:40");
        assertTime(times, "FKU1", 'B', "09:45");
        assertTime(times, "MKU1", 'C', "09:45");
        assertTime(times, "FKU7", 'B', "09:55");
    }

    @Test
    void keepsLunchFreeAndUsesOnlyTheSubgroupsOfASplitCategory() throws Exception {
        var catalog = catalog(Map.of("FT1", 198, "FT2", 12, "FT3", 8, "FMM1", 1));
        var states = List.of(courseGroup("FT3A", 4), courseGroup("FT3B", 4));
        var times = new CompetitionSchedule(json).plan(catalog, states);
        assertTime(times, "FT1", 'A', "09:30");
        assertTime(times, "FT2", 'A', "13:00");
        assertTime(times, "FT3A", 'A', "13:15");
        assertTime(times, "FT3B", 'A', "13:25");
        assertTime(times, "FMM1", 'A', "13:35");
        assertFalse(times.containsKey("FT3"));
    }

    @Test
    void canExportACourseStartListBeforeTimingIsInitialized() throws Exception {
        var catalog = catalog(Map.of("FT1", 2, "FKAT3", 3));
        var document = (ObjectNode) catalog.document();
        document.putArray("athletes").addObject().put("id", "a").put("name", "Ana Țară").put("club", "Club Test");
        document.putArray("registrations").addObject().put("athleteId", "a").put("categoryId", "FT1")
            .put("club", "Club Actualizat");
        var planner = new CompetitionSchedule(json);
        var selected = planner.exportable(catalog, List.of(), List.of("FT1", "FKAT3"));
        assertEquals(1, selected.size());
        var course = selected.get(0).document().path("course");
        assertEquals("Traseu Feminin Sub 6 ani 10–9 KYU", course.path("categoryName").asText());
        assertEquals("Club Actualizat", course.path("athletes").get(0).path("club").asText());
    }

    private Categories.ExportDraw courseGroup(String id, int count) {
        var document = json.createObjectNode();
        var athletes = document.putObject("course").putArray("athletes");
        for (int i = 0; i < count; i++) athletes.addObject().put("id", "athlete-" + i);
        return new Categories.ExportDraw(id, "FT3", document);
    }

    private Registrations.Catalog catalog(Map<String, Integer> counts) {
        var document = json.createObjectNode();
        var categories = document.putArray("categories");
        var stats = json.createObjectNode();
        var totals = stats.putObject("categoryTotals");
        for (var entry : counts.entrySet()) {
            String id = entry.getKey();
            int count = entry.getValue();
            boolean team = id.contains("KTEAM");
            categories.addObject().put("id", id).put("name", id);
            totals.putObject(id).put("athleteCount", team ? count * 3 : count).put("teamCount", team ? count : 0);
        }
        return new Registrations.Catalog("test", document, stats, Map.of());
    }

    private static void assertTime(Map<String, CompetitionSchedule.Time> times, String id, char tatami, String time) {
        assertEquals(tatami, times.get(id).tatami(), id);
        assertEquals(time, times.get(id).label(), id);
    }
}
