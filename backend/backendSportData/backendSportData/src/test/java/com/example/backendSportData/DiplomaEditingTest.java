package com.example.backendSportData;

import org.apache.pdfbox.Loader;
import org.apache.pdfbox.text.PDFTextStripper;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;
import javax.imageio.ImageIO;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.sql.ResultSet;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class DiplomaEditingTest {
    private static final UUID ID = UUID.fromString("00000000-0000-0000-0000-000000000001");
    private static final JsonMapper JSON = new JsonMapper();
    private static final Diplomas.Draft ORIGINAL = new Diplomas.Draft("Kata Feminin 6–7 ani", LocalDate.of(2026, 12, 2),
        List.of(new Standings.DiplomaPage("ANA ȚARĂ", "Club Brașov", 1), new Standings.DiplomaPage("IOANA ȘERBAN", "Club Făgăraș", 2)));
    private static final Diplomas.Draft CORRECTED = new Diplomas.Draft("Kata Feminin corectat", LocalDate.of(2026, 12, 3),
        List.of(new Standings.DiplomaPage("  Ana Corectată  ", "Club Nou", 2), new Standings.DiplomaPage("Ioana Șerban", "Club Făgăraș", 1)));

    @Test
    void previewsEveryPageAndUnsavedCorrectionsWithoutMutatingTheQueue() throws Exception {
        var db = new Fixture();
        var images = db.service().previewDraft(ID, new Diplomas.Edit(0, CORRECTED));
        assertEquals(2, images.size());
        for (byte[] png : images) {
            var image = ImageIO.read(new ByteArrayInputStream(png));
            assertNotNull(image);
            assertTrue(image.getWidth() > 1200 && image.getHeight() > 900);
            assertTrue(image.getWidth() > image.getHeight());
        }
        assertTrue(db.writes.isEmpty());
        assertEquals(ORIGINAL, db.service().editor(ID).document());
    }

    @Test
    void rebuildArchivesThePreviousCopyResetsPrintingAndPreservesTheOfficialPodium() throws Exception {
        var db = new Fixture();
        String identity = (String) db.row.get("podium_key");
        db.row.put("status", "printed");
        var changed = db.service().rebuild(ID, new Diplomas.Edit(0, CORRECTED));
        assertEquals(1, changed.revision());
        assertEquals("ANA CORECTATĂ", changed.document().pages().get(0).name());
        assertEquals(2, changed.document().pages().get(0).place());
        assertEquals(2, db.writes.size());
        assertTrue(db.writes.get(0).sql().contains("insert into victorycup_diploma_edits"));
        assertEquals(ORIGINAL, JSON.readValue((String) db.writes.get(0).params().get("document"), Diplomas.Draft.class));
        assertTrue(db.writes.get(1).sql().contains("printed = false"));
        assertTrue(db.writes.get(1).sql().contains("claim_token = null"));
        assertEquals(identity, db.row.get("podium_key"));
        assertTrue(db.writes.stream().noneMatch(write -> write.sql().contains("update victorycup_category_state")));
        try (var pdf = Loader.loadPDF((byte[]) db.writes.get(1).params().get("pdf"))) {
            var stripper = new PDFTextStripper();
            stripper.setEndPage(1);
            var text = stripper.getText(pdf);
            assertTrue(text.contains("ANA CORECTATĂ") && text.contains("KATA FEMININ CORECTAT"));
            assertTrue(text.contains("LOCUL 2"));
            assertFalse(text.contains("Club Nou") || text.contains("3 decembrie 2026"));
        }
        db.writes.clear();
        db.service().synchronize("FKAT3", new Standings.Result(ORIGINAL.categoryName(), null, ORIGINAL.pages()));
        assertTrue(db.writes.isEmpty(), "Saving unchanged official scores must retain diploma corrections");
    }

    @Test
    void rejectsStaleEditsInactiveVersionsAndUnconfirmedPrintingWithoutWrites() {
        for (String state : List.of("printing", "review")) {
            var db = new Fixture(); db.row.put("status", state);
            assertEquals(HttpStatus.CONFLICT, assertThrows(ResponseStatusException.class,
                () -> db.service().rebuild(ID, new Diplomas.Edit(0, CORRECTED))).getStatusCode());
            assertTrue(db.writes.isEmpty());
        }
        var db = new Fixture(); db.row.put("revision", 1L);
        assertThrows(ResponseStatusException.class, () -> db.service().rebuild(ID, new Diplomas.Edit(0, CORRECTED)));
        db.row.put("active", false);
        assertThrows(ResponseStatusException.class, () -> db.service().editor(ID));
        assertTrue(db.writes.isEmpty());
    }

    @Test
    void showsTheCategoryWithoutTheGroupOnSavedAndRebuiltDiplomas() throws Exception {
        var db = new Fixture();
        String category = "Kata Feminin 11–12 ani 8–7 KYU";
        String group = category + " · Grupa AB";
        var draft = new Diplomas.Draft(group, ORIGINAL.date(), CORRECTED.pages());
        db.row.put("category_name", group);
        db.row.put("category_id", "FKAT12AB");
        db.row.put("editable_document", JSON.writeValueAsString(draft));

        assertEquals(category, db.service().editor(ID).document().categoryName());
        for (var file : List.of(db.service().download(ID), db.service().downloadClaim(ID, ID))) {
            assertEquals("FKAT12AB", file.categoryId());
            try (var pdf = Loader.loadPDF(file.content())) {
                var text = new PDFTextStripper().getText(pdf);
                assertTrue(text.contains("KATA FEMININ 11–12 ANI 8–7 KYU"));
                assertTrue(text.contains("ANA CORECTATĂ"));
                assertFalse(text.contains("GRUPA"));
            }
        }
        assertTrue(db.writes.isEmpty());
        assertEquals(category, db.service().rebuild(ID, new Diplomas.Edit(0, draft)).document().categoryName());
        assertEquals(group, db.writes.get(1).params().get("name"));
    }

    @Test
    void doesNotReturnAnActiveLegacyPdfWithAGroupWhenItsResultCannotBeRebuilt() {
        var db = new Fixture();
        db.row.put("category_name", "Kata Feminin 11–12 ani 8–7 KYU · Grupa A");
        db.row.put("category_id", "FT1");
        db.row.put("editable_document", null);
        db.state = """
            {"scores":{},"course":{"version":1,"categoryId":"FT1","categoryName":"Traseu Feminin",
             "athletes":[{"id":"a","name":"Ana","club":"Club A"},{"id":"b","name":"Ioana","club":"Club B"}],
             "runs":{"a":{"elapsedMs":6000,"mistakes":0,"startedAt":null,"finished":true,"finishedAt":1000},
                     "b":{"elapsedMs":9000,"mistakes":0,"startedAt":null,"finished":true,"finishedAt":1100}}}}
            """;

        assertEquals(HttpStatus.CONFLICT, assertThrows(ResponseStatusException.class,
            () -> db.service().download(ID)).getStatusCode());
    }

    @Test
    void validatesPlacesTextAndDatesButAllowsSharedMedalsForTeams() {
        assertThrows(ResponseStatusException.class, () -> Diplomas.validate(new Diplomas.Draft("Kata", ORIGINAL.date(),
            List.of(new Standings.DiplomaPage("Ana", "Club", 4)))));
        assertThrows(ResponseStatusException.class, () -> Diplomas.validate(new Diplomas.Draft("Kata", ORIGINAL.date(),
            List.of(new Standings.DiplomaPage(" ", "Club", 1)))));
        assertThrows(ResponseStatusException.class, () -> Diplomas.validate(new Diplomas.Draft("Kata", null, ORIGINAL.pages())));
        assertEquals(2, Diplomas.validate(new Diplomas.Draft("Kata echipe", ORIGINAL.date(),
            List.of(new Standings.DiplomaPage("Ana", "Club", 1), new Standings.DiplomaPage("Ioana", "Club", 1)))).pages().size());
    }

    @Test
    void queuesOneDiplomaPerClubWithOfficialPlacesAndDeduplicatesRetries() throws Exception {
        var db = new Fixture();
        db.row.put("podium_key", null);
        var categories = mock(Categories.class);
        when(categories.medalRankings()).thenReturn(new MedalRankings.Report(List.of(
            new MedalRankings.Row(1, "Club Brașov", List.of(), 1, 0, 0, 3),
            new MedalRankings.Row(1, "Club Sibiu", List.of(), 1, 0, 0, 3),
            new MedalRankings.Row(3, "Club Iași", List.of(), 0, 0, 1, 1),
            new MedalRankings.Row(4, "Club Bacău", List.of(), 0, 0, 0, 0)
        ), List.of(new MedalRankings.Row(1, "ANA ȚARĂ", List.of("Club Brașov"), 1, 0, 0, 3)), Map.of()));
        var access = new Access("operator", "printer", "import", "1234");
        var api = new CompetitionApi(access, null, categories, db.service(), null);
        var request = new MockHttpServletRequest();
        assertThrows(ResponseStatusException.class, () -> api.queueClubDiplomas(request));
        verifyNoInteractions(categories);
        assertTrue(db.writes.isEmpty());

        request.getSession().setAttribute("victorycup.operator", true);
        assertEquals(new Diplomas.RankingBatch(4, true), api.queueClubDiplomas(request).getBody());
        var insert = db.writes.stream().filter(write -> write.sql().contains("insert into victorycup_diplomas"))
            .findFirst().orElseThrow();
        assertEquals(Diplomas.CLUB_RANKINGS, insert.params().get("category"));
        assertEquals("Clasament pe cluburi", insert.params().get("name"));
        var draft = JSON.readValue((String) insert.params().get("document"), Diplomas.Draft.class);
        assertEquals("VICTORY CUP", draft.categoryName());
        assertEquals(List.of(1, 1, 3, 4), draft.pages().stream().map(Standings.DiplomaPage::place).toList());
        try (var pdf = Loader.loadPDF((byte[]) insert.params().get("pdf"))) {
            assertEquals(4, pdf.getNumberOfPages());
            for (int i = 0; i < draft.pages().size(); i++) {
                var stripper = new PDFTextStripper();
                stripper.setStartPage(i + 1);
                stripper.setEndPage(i + 1);
                var page = draft.pages().get(i);
                assertEquals(List.of("LOCUL " + page.place(), "VICTORY CUP", page.name().toUpperCase(Locale.ROOT)),
                    stripper.getText(pdf).lines().toList());
            }
        }

        db.writes.clear();
        assertEquals(new Diplomas.RankingBatch(4, false), api.queueClubDiplomas(request).getBody());
        assertEquals(1, db.writes.size());
        assertTrue(db.writes.get(0).sql().contains("insert into victorycup_category_state"));
        assertEquals(4, db.service().rebuild(ID, new Diplomas.Edit(0, draft)).document().pages().get(3).place());
    }

    @Test
    void loadsLegacyDiplomasFromTheirMatchingOfficialResultWithoutChangingTheirDate() throws Exception {
        var db = new Fixture();
        db.state = """
            {"scores":{},"course":{"version":1,"categoryId":"FT1","categoryName":"Traseu Feminin",
             "athletes":[{"id":"a","name":"Ana","club":"Club A"},{"id":"b","name":"Ioana","club":"Club B"}],
             "runs":{"a":{"elapsedMs":6000,"mistakes":0,"startedAt":null,"finished":true,"finishedAt":1000},
                     "b":{"elapsedMs":9000,"mistakes":0,"startedAt":null,"finished":true,"finishedAt":1100}}}}
            """;
        var result = Standings.from("FT1", JSON.readTree(db.state));
        db.row.put("editable_document", null);
        db.row.put("category_id", "FT1");
        db.row.put("podium_key", HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(
            JSON.writeValueAsString(List.of(result.categoryName(), result.pages())).getBytes(StandardCharsets.UTF_8))));
        var editor = db.service().editor(ID);
        assertEquals(result.pages(), editor.document().pages());
        assertEquals(ORIGINAL.date(), editor.document().date());
        assertTrue(db.writes.isEmpty());
        db.row.put("podium_key", "mismatch");
        assertThrows(ResponseStatusException.class, () -> db.service().editor(ID));
    }

    @Test
    void requiresTheCorrectSessionForPreviewAndRebuild() throws Exception {
        var access = new Access("operator", "printer", "import", "1234");
        var service = mock(Diplomas.class);
        var desk = new PrintDeskApi(access, service);
        var operator = new CompetitionApi(access, null, null, service, null);
        var request = new MockHttpServletRequest();
        assertThrows(ResponseStatusException.class, () -> desk.preview(ID, request));
        assertThrows(ResponseStatusException.class, () -> operator.rebuildDiploma(ID, new Diplomas.Edit(0, CORRECTED), request));
        request.getSession().setAttribute("victorycup.print-desk", true);
        assertThrows(ResponseStatusException.class, () -> operator.diplomaEditor(ID, request));
        verifyNoInteractions(service);
        when(service.preview(ID)).thenReturn(List.of(new byte[] {1}));
        assertEquals("no-store", desk.preview(ID, request).getHeaders().getCacheControl());
        verify(service).preview(ID);
        verifyNoMoreInteractions(service);
    }

    @Test
    void queuesAndPrintsAnAwardPageForEveryWinningAthlete() throws Exception {
        var db = new Fixture();
        var winners = Map.of(
            AthleteAward.MALE, List.of(new MedalRankings.Row(1, "ION", List.of("A"), 2, 0, 0, 6)),
            AthleteAward.FEMALE, List.of(new MedalRankings.Row(1, "ANA", List.of("B"), 1, 1, 0, 5),
                new MedalRankings.Row(1, "MARA", List.of("C"), 1, 1, 0, 5)));
        var report = new MedalRankings.Report(List.of(), List.of(), winners);
        var categories = mock(Categories.class);
        when(categories.medalRankings()).thenReturn(report);
        var api = new CompetitionApi(new Access("operator", "printer", "import", "1234"), null, categories, db.service(), null);
        var request = new MockHttpServletRequest();
        assertThrows(ResponseStatusException.class, () -> api.queueBestAthletes(request));
        verifyNoInteractions(categories);
        request.getSession().setAttribute("victorycup.operator", true);
        assertEquals(new Diplomas.RankingBatch(3, true), api.queueBestAthletes(request).getBody());
        var inserts = db.writes.stream().filter(write -> write.sql().contains("insert into victorycup_diplomas")).toList();
        assertEquals(2, inserts.size());
        for (var insert : inserts) {
            var award = AthleteAward.forDiploma((String) insert.params().get("category"));
            try (var pdf = Loader.loadPDF((byte[]) insert.params().get("pdf"))) {
                var athletes = winners.get(award);
                assertEquals(athletes.size(), pdf.getNumberOfPages());
                for (int i = 0; i < athletes.size(); i++) {
                    var text = new PDFTextStripper();
                    text.setStartPage(i + 1);
                    text.setEndPage(i + 1);
                    assertEquals(List.of(award.title, "VICTORY CUP", athletes.get(i).name()), text.getText(pdf).lines().toList());
                }
            }
        }
    }

    private record Write(String sql, Map<String, Object> params) {}

    // Record JDBC writes while exercising real PDF generation, validation and conflict handling.
    private static class Fixture {
        final Map<String, Object> row = new HashMap<>();
        final List<Write> writes = new ArrayList<>();
        final JdbcClient jdbc;
        String state;
        Fixture() {
            row.put("category_id", "FKAT3"); row.put("active", true); row.put("status", "pending"); row.put("revision", 0L);
            row.put("category_name", ORIGINAL.categoryName());
            row.put("result_at", Timestamp.from(Instant.parse("2026-12-02T10:00:00Z")));
            row.put("editable_document", JSON.writeValueAsString(ORIGINAL));
            try {
                row.put("podium_key", HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(
                    JSON.writeValueAsString(List.of(ORIGINAL.categoryName(), ORIGINAL.pages())).getBytes(StandardCharsets.UTF_8))));
            } catch (Exception error) { throw new RuntimeException(error); }
            jdbc = mock(JdbcClient.class, invocation -> {
                String sql = invocation.getArgument(0);
                Map<String, Object> params = new HashMap<>();
                return mock(JdbcClient.StatementSpec.class, call -> {
                    String method = call.getMethod().getName();
                    if (method.equals("param")) { params.put(call.getArgument(0), call.getArgument(1)); return call.getMock(); }
                    if (method.equals("params")) { params.putAll(call.getArgument(0)); return call.getMock(); }
                    if (method.equals("update")) {
                        writes.add(new Write(sql, new HashMap<>(params)));
                        if (sql.contains("insert into victorycup_diplomas")) {
                            row.put("podium_key", params.get("key"));
                            row.put("category_id", params.get("category"));
                            row.put("category_name", params.get("name"));
                            row.put("editable_document", params.get("document"));
                        }
                        if (sql.contains("set active = true")) return 0;
                        if (sql.contains("set revision = revision + 1")) {
                            row.put("revision", (long) row.get("revision") + 1);
                            row.put("editable_document", params.get("document")); row.put("status", "pending");
                        }
                        return 1;
                    }
                    if (method.equals("query")) {
                        Object argument = call.getArgument(0);
                        Object value;
                        if (argument instanceof RowMapper<?> mapper) {
                            var rs = mock(ResultSet.class, field -> {
                                Object stored = row.get(field.getArgument(0));
                                return field.getMethod().getName().equals("getObject") && stored instanceof Timestamp timestamp
                                    ? timestamp.toLocalDateTime() : stored;
                            });
                            value = mapper.mapRow(rs, 0);
                        } else value = sql.contains("select document") ? state : sql.contains("select podium_key") ? row.get("podium_key")
                            : argument == Long.class ? null : row.get("category_id");
                        final Object result = value;
                        return mock(JdbcClient.MappedQuerySpec.class, query -> switch (query.getMethod().getName()) {
                            case "single" -> result;
                            case "optional" -> Optional.ofNullable(result);
                            case "list" -> result == null ? List.of() : List.of(result);
                            default -> null;
                        });
                    }
                    return null;
                });
            });
        }
        Diplomas service() { return new Diplomas(jdbc, new DiplomaPdf(), JSON); }
    }
}
