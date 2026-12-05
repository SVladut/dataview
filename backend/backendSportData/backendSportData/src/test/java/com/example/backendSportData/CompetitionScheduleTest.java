package com.example.backendSportData;

import org.apache.pdfbox.Loader;
import org.apache.pdfbox.text.PDFTextStripper;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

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
        assertTime(times, "FT3", 'A', "09:36:30");
        assertTime(times, "FMM1", 'A', "09:42:15");
        assertTime(times, "FKAT3", 'B', "09:30");
        assertTime(times, "MKAT3", 'C', "09:30");
        assertTime(times, "FKAT4", 'B', "09:42:30");
        assertTime(times, "FKTEAM1", 'B', "09:50");
        assertTime(times, "FKU1", 'C', "09:52:30");
        assertTime(times, "MKU1", 'B', "09:57:30");
        assertTime(times, "FKU7", 'C', "10:07:30");
    }

    @Test
    void keepsLunchFreeAndUsesOnlyTheSubgroupsOfASplitCategory() throws Exception {
        var catalog = catalog(Map.of("FT1", 224, "FT2", 12, "FT3", 8, "FMM1", 1));
        var states = List.of(courseGroup("FT3A", 4), courseGroup("FT3B", 4));
        var times = new CompetitionSchedule(json).plan(catalog, states);
        assertTime(times, "FT1", 'A', "09:30");
        assertTime(times, "FT2", 'A', "13:00");
        assertTime(times, "FT3A", 'A', "13:14");
        assertTime(times, "FT3B", 'A', "13:22");
        assertTime(times, "FMM1", 'A', "13:30");
        assertFalse(times.containsKey("FT3"));
    }

    @Test
    void allowsTheLastMatchToFinishAtLunchAndRestartsAtOne() throws Exception {
        var times = new CompetitionSchedule(json).plan(catalog(Map.of("FT1", 220, "FMM1", 21, "FMM2", 2)), List.of());
        assertTime(times, "FMM1", 'A', "12:20");
        assertTime(times, "FMM2", 'A', "13:00");
    }

    @Test
    void countsOnlyContestedMatchesInPublishedBrackets() throws Exception {
        var state = json.readTree("""
            {"draw":{"state":{"slots":[{"id":"a"},null,{"id":"b"},{"id":"c"}]}}}
            """);
        var catalog = catalog(Map.of("FMM1", 4, "FMM2", 1, "FMM3", 2));
        var times = new CompetitionSchedule(json).plan(catalog, List.of(new Categories.ExportDraw("FMM1", null, state)));
        assertTime(times, "FMM1", 'A', "09:30");
        assertTime(times, "FMM2", 'A', "09:36");
        assertTime(times, "FMM3", 'A', "09:41");
    }

    @Test
    void recalculatesManualMovesAndUsesTheSameOrderInThePdf() throws Exception {
        var catalog = catalog(Map.of("FT1", 2, "FMM1", 3, "FKAT3", 4, "MKAT3", 8));
        var snapshot = new Categories.ExportSnapshot(catalog, List.of());
        var layout = new TimetableOrder.Layout(3, Map.of(
            "A", List.of("obsolete"), "B", List.of("FT1", "FMM1", "FKAT3"), "C", List.of()));
        var planner = new CompetitionSchedule(json);
        var timetable = planner.timetable(snapshot, layout);
        assertEquals(3L, timetable.revision());
        assertEquals(List.of("FT1", "MKAT3", "FMM1", "FKAT3"),
            timetable.categories().stream().map(CompetitionSchedule.ScheduledCategory::categoryId).toList());
        var moved = timetable.categories().get(0);
        assertEquals('B', moved.tatami());
        assertEquals("09:30", moved.start());
        assertEquals("09:31:30", moved.end());
        assertEquals("Traseu Feminin Sub 6 ani 10–9 KYU", moved.categoryName());
        assertEquals("09:36:30", timetable.categories().get(2).start());
        assertEquals("09:42:30", timetable.categories().get(3).start());
        try (var pdf = Loader.loadPDF(TimetablePdf.generate(timetable))) {
            assertEquals(1, pdf.getNumberOfPages());
            String text = new PDFTextStripper().getText(pdf);
            assertTrue(text.contains("Tatami A") && text.contains("Tatami B") && text.contains("Tatami C"));
            assertTrue(text.contains("09:36:30") && text.contains("09:42:30") && text.contains("12:30 – 13:00"));
            assertTrue(text.indexOf("FT1") < text.indexOf("FMM1"));
            assertTrue(text.indexOf("FMM1") < text.indexOf("FKAT3"));
        }
    }

    @Test
    void reportsTheSharedIntervalForTheSameAgeAndGradeAcrossTatamis() throws Exception {
        var catalog = catalog(Map.of("FT3", 10, "FMM3", 3, "FKAT3", 1, "MKAT4", 2, "FT5", 1));
        var snapshot = new Categories.ExportSnapshot(catalog, List.of(courseGroup("FT3A", 10)));
        var planner = new CompetitionSchedule(json);
        var layout = new TimetableOrder.Layout(1, Map.of(
            "A", List.of("FT3A"), "B", List.of("FKAT3", "FMM3"), "C", List.of("FT5", "MKAT4")));
        var timetable = planner.timetable(snapshot, layout);
        assertEquals(List.of(new CompetitionSchedule.Overlap("FT3A", "FMM3", "6–7 ani", "10–9 KYU", "09:35", "09:36", null)),
            timetable.overlaps());

        var moved = new TimetableOrder.Layout(2, Map.of(
            "A", List.of("FT3A"), "B", List.of("MKAT4", "FMM3"), "C", List.of("FKAT3", "FT5")));
        // FMM3 now starts at 09:37:30, the exact end of FT3A.
        assertTrue(planner.timetable(snapshot, moved).overlaps().isEmpty());
    }

    @Test
    void recommendsAPlacementOnlyAfterCheckingTheShiftedCategories() throws Exception {
        var catalog = catalog(Map.of("FT3", 6, "FT4", 4, "FMM3", 3, "MT4", 4));
        var snapshot = new Categories.ExportSnapshot(catalog, List.of());
        var layout = new TimetableOrder.Layout(1, Map.of(
            "A", List.of("FT3", "FT4"), "B", List.of("FMM3"), "C", List.of("MT4")));
        var planner = new CompetitionSchedule(json);

        var sameTatami = new TimetableOrder.Layout(2, Map.of(
            "A", List.of("FT4", "FT3"), "B", List.of("FMM3"), "C", List.of("MT4")));
        var newOverlap = planner.timetable(snapshot, sameTatami).overlaps().get(0);
        assertEquals("FT4", newOverlap.firstCategoryId());
        assertEquals("MT4", newOverlap.secondCategoryId());

        var overlaps = planner.timetable(snapshot, layout, true).overlaps();
        assertEquals(1, overlaps.size());
        var recommendation = overlaps.get(0).recommendation();
        assertEquals(new CompetitionSchedule.Recommendation("FMM3", 'C', "09:38", "MT4"), recommendation);

        var applied = new TimetableOrder.Layout(2, Map.of(
            "A", List.of("FT3", "FT4"), "B", List.of(), "C", List.of("MT4", "FMM3")));
        var timetable = planner.timetable(snapshot, applied, true);
        assertTrue(timetable.overlaps().isEmpty());
        assertEquals(recommendation.start(), timetable.categories().stream()
            .filter(category -> category.categoryId().equals(recommendation.categoryId())).findFirst().orElseThrow().start());
    }

    @Test
    void reportsWhenNeitherCategoryCanBeMovedWithoutCreatingAnotherOverlap() throws Exception {
        var catalog = catalog(Map.of("FT3", 6, "FT4", 4, "FMM3", 3, "FMM4", 3, "MT4", 4));
        var snapshot = new Categories.ExportSnapshot(catalog, List.of());
        var layout = new TimetableOrder.Layout(1, Map.of(
            "A", List.of("FT3", "FT4"), "B", List.of("FMM3", "FMM4"), "C", List.of("MT4")));
        var overlaps = new CompetitionSchedule(json).timetable(snapshot, layout, true).overlaps();
        assertEquals(1, overlaps.size());
        assertNull(overlaps.get(0).recommendation());
    }

    @Test
    void showsTheLunchRowBeforeAfternoonCategoriesEvenOnAContinuationPage() throws Exception {
        var rows = new ArrayList<CompetitionSchedule.ScheduledCategory>();
        for (int i = 1; i <= 16; i++) {
            rows.add(new CompetitionSchedule.ScheduledCategory("FT" + i, "Traseu", 'A', "11:00", "11:05", false, 5));
        }
        rows.add(new CompetitionSchedule.ScheduledCategory("FT17", "Traseu", 'A', "13:00", "13:05", true, 5));
        var timetable = new CompetitionSchedule.Timetable(0, "09:30", "12:30", "13:00", rows, List.of());
        try (var pdf = Loader.loadPDF(TimetablePdf.generate(timetable))) {
            assertEquals(2, pdf.getNumberOfPages());
            var stripper = new PDFTextStripper();
            stripper.setStartPage(2);
            String text = stripper.getText(pdf);
            assertTrue(text.contains("Tatami A") && text.contains("Tatami B") && text.contains("Tatami C"));
            int lunch = text.indexOf("Pauză de masă", text.indexOf("Tatami A"));
            assertTrue(lunch >= 0 && lunch < text.indexOf("FT17"));
            assertFalse(text.contains("FT16"));
        }
    }

    @Test
    void timetableDrawExportUsesTheSavedMatAndTimeOnEachSheet() throws Exception {
        var document = json.readTree("""
            {"draw":{"categoryName":"Kata 10–9 KYU", "state":{"slots":[{"id":"a","name":"Ana"},{"id":"b","name":"Maria"}]}}}
            """);
        var catalog = catalog(Map.of("FKAT1", 2, "FKAT2", 2, "FKAT3", 2));
        var states = List.of(new Categories.ExportDraw("FKAT1", null, document), new Categories.ExportDraw("FKAT2", null, document));
        var categories = mock(Categories.class);
        when(categories.dataForExport()).thenReturn(new Categories.ExportSnapshot(catalog, states));
        var order = mock(TimetableOrder.class);
        when(order.read()).thenReturn(new TimetableOrder.Layout(2, Map.of(
            "A", List.of(), "B", List.of("FKAT3"), "C", List.of("FKAT2", "FKAT1"))));
        var api = new BracketExportApi(categories, new CompetitionSchedule(json), new BracketPdf(), mock(Access.class), order);
        try (var pdf = Loader.loadPDF(api.exportTimetableDraws().getBody())) {
            assertEquals(2, pdf.getNumberOfPages());
            String text = new PDFTextStripper().getText(pdf);
            assertTrue(text.indexOf("FKAT2") < text.indexOf("FKAT1"));
            assertTrue(text.contains("C · 09:30") && text.contains("C · 09:37:30"));
            assertFalse(text.contains("FKAT3"));
        }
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
