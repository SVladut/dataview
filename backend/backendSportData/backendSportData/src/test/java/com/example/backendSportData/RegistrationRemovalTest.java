package com.example.backendSportData;

import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

import java.sql.ResultSet;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class RegistrationRemovalTest {
    private static final JsonMapper JSON = new JsonMapper();

    @Test
    void persistsANewAthleteAcrossSourceReadsAndSupportsSubsequentRemoval() {
        var db = new Fixture();
        var key = new Registrations.EntryKey("FKAT11", "manual-00000000-0000-0000-0000-000000000001", "");
        var before = db.service.catalog();
        db.service.addAthlete(key, "Sportiv nou", "Club nou");
        for (int attempt = 0; attempt < 2; attempt++) {
            var after = db.service.catalog();
            assertNotEquals(before.etag("registrations"), after.etag("registrations"));
            assertEquals(5, after.document().path("registrations").size());
            assertEquals(3, after.document().path("athletes").size());
            assertTrue(after.origins().containsKey(key));
        }
        db.service.removeAthlete(db.service.catalog().origins().get(key));
        assertFalse(db.service.catalog().origins().containsKey(key));
        assertEquals(4, db.service.catalog().document().path("registrations").size());
    }

    @Test
    void addsAnExistingAthleteWithoutDuplicatingHerIdentity() {
        var db = new Fixture();
        var key = new Registrations.EntryKey("FKU4", "b", "");
        db.service.addAthlete(key, "Alt sportiv", "ACS Masaki Făgăraș");
        assertEquals(2, db.service.catalog().document().path("athletes").size());
        assertTrue(db.service.catalog().origins().containsKey(key));
    }

    @Test
    void readdingToAnAthletesOriginalCategoryDoesNotRemoveHerTransferredRegistration() {
        var db = new Fixture();
        var original = new Registrations.EntryKey("FKAT10", "a", "");
        db.destinations.put(original, "FKAT11");
        db.service.addAthlete(original, "FLOREA EVELIN", "ACS Masaki Făgăraș");
        var after = db.service.catalog();
        assertTrue(after.origins().containsKey(original));
        assertTrue(after.origins().containsKey(new Registrations.EntryKey("FKAT11", "a", "")));
        assertNotEquals(List.of(original), after.origins().get(original));
    }

    @Test
    void aManualTeamMemberJoinsTheSelectedTeamRatherThanCreatingAnExtraTeam() {
        var db = new Fixture();
        db.original.putArray("categories").addObject().put("id", "FKTEAM4").put("name", "FKTEAM4").put("kind", "team");
        db.original.putArray("registrations").addObject().put("categoryId", "FKTEAM4").put("athleteId", "a").put("team", 6);
        var key = new Registrations.EntryKey("FKTEAM4", "b", "6");
        db.service.addAthlete(key, "Alt sportiv", "ACS Masaki Făgăraș");
        var after = db.service.catalog();
        assertTrue(after.origins().containsKey(key));
        assertEquals(1, after.statistics().path("categoryTotals").path("FKTEAM4").path("teamCount").asInt());
    }

    @Test
    void removesEveryOriginOfAMergedRegistrationWithoutAffectingOtherCategoriesOrPayments() {
        var db = new Fixture();
        db.merges.put("FKAT10", "FKAT11");
        var before = db.service.catalog();
        var key = new Registrations.EntryKey("FKAT11", "a", "");
        var origins = before.origins().get(key);
        assertEquals(2, origins.size());
        db.service.removeAthlete(origins);
        var after = db.service.catalog();
        assertNotEquals(before.etag("registrations"), after.etag("registrations"));
        assertNotEquals(before.etag("statistics"), after.etag("statistics"));
        assertFalse(after.origins().containsKey(key));
        assertTrue(after.origins().containsKey(new Registrations.EntryKey("FKU4", "a", "")));
        assertTrue(after.origins().containsKey(new Registrations.EntryKey("FKAT11", "b", "")));
        assertEquals(2, after.document().path("registrations").size());
        assertEquals(2, after.statistics().path("totals").path("registrationCount").asInt());
        assertEquals(12345, after.statistics().path("totalMinor").asInt());
        assertEquals(db.original.path("billing"), after.document().path("billing"));
        assertEquals(4, db.original.path("registrations").size());
    }

    @Test
    void keepsTheWithdrawalAcrossRepeatedReadsOfTheSource() {
        var db = new Fixture();
        var key = new Registrations.EntryKey("FKAT11", "a", "");
        db.service.removeAthlete(db.service.catalog().origins().get(key));
        for (int attempt = 0; attempt < 3; attempt++) {
            var catalog = db.service.catalog();
            assertFalse(catalog.origins().containsKey(key));
            assertEquals(3, catalog.document().path("registrations").size());
        }
    }

    @Test
    void removesOnlyTheChosenTeamMembership() {
        var db = new Fixture();
        db.original.putArray("categories").addObject().put("id", "FKTEAM4").put("name", "FKTEAM4").put("kind", "team");
        var entries = db.original.putArray("registrations");
        entries.addObject().put("categoryId", "FKTEAM4").put("athleteId", "a").put("team", 6);
        entries.addObject().put("categoryId", "FKTEAM4").put("athleteId", "a").put("team", 7);
        entries.addObject().put("categoryId", "FKTEAM4").put("athleteId", "b").put("team", 6);
        var key = new Registrations.EntryKey("FKTEAM4", "a", "6");
        db.service.removeAthlete(db.service.catalog().origins().get(key));
        var after = db.service.catalog();
        assertFalse(after.origins().containsKey(key));
        assertTrue(after.origins().containsKey(new Registrations.EntryKey("FKTEAM4", "a", "7")));
        assertTrue(after.origins().containsKey(new Registrations.EntryKey("FKTEAM4", "b", "6")));
        assertEquals(2, after.statistics().path("categoryTotals").path("FKTEAM4").path("teamCount").asInt());
    }

    private static class Fixture {
        final ObjectNode original = (ObjectNode) JSON.readTree("""
            {"updatedAt":"2026-12-04T10:00:00Z",
             "athletes":[{"id":"a","name":"FLOREA EVELIN","club":"ACS Masaki Făgăraș"},
                         {"id":"b","name":"Alt sportiv","club":"ACS Masaki Făgăraș"}],
             "categories":[{"id":"FKAT10","name":"FKAT10"},{"id":"FKAT11","name":"FKAT11"},{"id":"FKU4","name":"FKU4"}],
             "registrations":[{"categoryId":"FKAT10","athleteId":"a"},{"categoryId":"FKAT11","athleteId":"a"},
                              {"categoryId":"FKU4","athleteId":"a"},{"categoryId":"FKAT11","athleteId":"b"}],
             "billing":{"source":"database","currency":"RON","clubs":[{"name":"ACS Masaki Făgăraș",
                        "individualMinor":12345,"teamMinor":0,"totalMinor":12345}]}}
            """);
        final Map<String, String> merges = new LinkedHashMap<>();
        final Set<Registrations.EntryKey> removed = new LinkedHashSet<>();
        final Map<Registrations.EntryKey, List<String>> added = new LinkedHashMap<>();
        final Map<Registrations.EntryKey, String> destinations = new LinkedHashMap<>();
        final Registrations service;

        Fixture() {
            var source = mock(RegistrationSource.class);
            when(source.read()).thenAnswer(call -> new RegistrationSource.Snapshot("source", original.deepCopy()));
            JdbcClient jdbc = mock(JdbcClient.class, invocation -> {
                String sql = invocation.getArgument(0);
                var params = new HashMap<String, Object>();
                return mock(JdbcClient.StatementSpec.class, call -> {
                    String method = call.getMethod().getName();
                    if (method.equals("param")) { params.put(call.getArgument(0), call.getArgument(1)); return call.getMock(); }
                    if (method.equals("update")) {
                        assertTrue(sql.contains("removed"));
                        var key = new Registrations.EntryKey((String) params.get("category"), (String) params.get("athlete"), (String) params.get("team"));
                        if (sql.contains("added")) {
                            added.put(key, List.of((String) params.get("name"), (String) params.get("club")));
                            destinations.put(key, (String) params.get("destination"));
                            removed.remove(key);
                        } else removed.add(key);
                        return 1;
                    }
                    if (method.equals("query")) {
                        var mapper = (RowMapper<?>) call.getArgument(0);
                        var results = new ArrayList<Object>();
                        List<Object[]> rows = new ArrayList<>();
                        if (sql.contains("victorycup_category_state")) merges.forEach((from, to) -> rows.add(new Object[]{from, to}));
                        else {
                            var keys = new LinkedHashSet<>(removed); keys.addAll(added.keySet()); keys.addAll(destinations.keySet());
                            for (var key : keys) {
                                var person = added.getOrDefault(key, Arrays.asList(null, null));
                                rows.add(new Object[]{key.categoryId(), key.athleteId(), key.teamId(), destinations.get(key), person.get(0), person.get(1), removed.contains(key), added.containsKey(key)});
                            }
                        }
                        for (var row : rows) {
                            var rs = mock(ResultSet.class, field -> row[(int) field.getArgument(0) - 1]);
                            results.add(mapper.mapRow(rs, results.size()));
                        }
                        return mock(JdbcClient.MappedQuerySpec.class, query -> results);
                    }
                    return null;
                });
            });
            service = new Registrations(jdbc, JSON, Optional.of(source));
        }
    }
}
