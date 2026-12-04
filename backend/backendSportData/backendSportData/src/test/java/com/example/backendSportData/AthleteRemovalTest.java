package com.example.backendSportData;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

import java.sql.ResultSet;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class AthleteRemovalTest {
    private static final JsonMapper JSON = new JsonMapper();
    private static final String CLUB = "ACS Masaki Făgăraș";
    private static final String NAME = "FLOREA EVELIN";
    private static final Registrations.EntryKey KEY = new Registrations.EntryKey("FKAT11", "a", "");
    private static final String NEW_ID = "manual-00000000-0000-0000-0000-000000000001";

    @Test
    void addingToAPublishedCategoryRegeneratesItsDrawUsingTheCurrentCatalog() {
        var db = new Fixture("FKAT11", null);
        db.states.put(db.parent, snapshot(document(draw(db.parent, "old", person("a"), person("b"))), null));
        // b was removed from the source; a regeneration must not bring b back.
        var added = person(NEW_ID).put("name", "Sportiv nou");
        var fresh = draw(db.parent, "new", person("a"), added);
        db.service.addAthlete(db.addition(NEW_ID, null, fresh));
        assertEquals(fresh, db.states.get(db.parent).document().path("draw"));
        verify(db.registrations).addAthlete(new Registrations.EntryKey(db.parent, NEW_ID, ""), "Sportiv nou", CLUB);
        verify(db.diplomas).synchronize(db.parent, null);
    }

    @Test
    void addingToASubgroupKeepsTheOtherGroupsAndRegeneratesOnlyItsDraw() {
        var db = new Fixture("FKAT11", "FKAT11C");
        db.states.put(db.group, snapshot(document(draw(db.group, "old", person("a"), person("b"))), db.parent));
        db.states.put("unrelated", snapshot(document(draw("unrelated", "peer", person("d"))), db.parent));
        var other = db.states.get("unrelated");
        var fresh = draw(db.group, "new", person("a"), person("b"), person(NEW_ID).put("name", "Sportiv nou"));
        db.service.addAthlete(db.addition(NEW_ID, null, fresh));
        assertEquals(fresh, db.states.get(db.group).document().path("draw"));
        assertEquals(other, db.states.get("unrelated"));
        assertEquals(3, db.states.get(db.parent).document().path("groups").path(0).path("participantCount").asInt());
        assertEquals(-1, db.states.get(db.parent).document().path("splitBaseRevision").asInt());
    }

    @Test
    void addingRequiresANewCompleteDrawAndAnUnplayedCategory() {
        var db = new Fixture("FKAT11", null);
        var doc = document(draw(db.parent, "old", person("a")));
        db.states.put(db.parent, snapshot(doc, null));
        assertThrows(ResponseStatusException.class, () -> db.service.addAthlete(db.addition(NEW_ID, null, null)));
        assertConflict(() -> db.service.addAthlete(db.addition(NEW_ID, null, draw(db.parent, "new", person(NEW_ID).put("name", "Sportiv nou")))));
        doc.putObject("scores").putObject("1-1").put("epoch", 0);
        assertConflict(() -> db.service.addAthlete(db.addition(NEW_ID, null, draw(db.parent, "new", person("a"), person(NEW_ID)))));
        verify(db.registrations, never()).addAthlete(any(), any(), any());
    }

    @Test
    void addsATeamMemberWithoutMutatingTheOtherMembers() {
        var before = team();
        var key = new Registrations.EntryKey("FKTEAM4", NEW_ID, "6");
        var after = Categories.addRosterMember(Map.of("6", before), key, "Sportiv nou", CLUB, false).get("6");
        assertEquals(3, before.path("members").size());
        assertEquals(4, after.path("members").size());
        assertEquals("Sportiv nou", after.path("members").path(3).asText());
        assertEquals(CLUB, after.path("memberClubs").path(3).asText());
        var addedTeam = Categories.addRosterMember(Map.of(), key, "Sportiv nou", CLUB, false).get("6");
        assertEquals(1, addedTeam.path("members").size());
    }

    @Test
    void addsToAnExistingCourseStartListUsingTheCurrentRegistrations() {
        var db = new Fixture("FT4", null);
        var doc = JSON.createObjectNode();
        var course = doc.putObject("course").put("version", 1).put("categoryId", db.parent).put("categoryName", db.parent);
        course.putArray("athletes").add(person("a")).add(person("b"));
        course.putObject("runs");
        db.states.put(db.parent, snapshot(doc, null));
        db.service.addAthlete(db.addition(NEW_ID, null, null));
        var saved = db.states.get(db.parent).document().path("course").path("athletes");
        assertEquals(2, saved.size());
        assertEquals("a", saved.path(0).path("id").asText());
        assertEquals(NEW_ID, saved.path(1).path("id").asText());
    }

    @Test
    void rejectsDuplicateRegistrationsBeforeChangingTheDraw() {
        var db = new Fixture("FKAT11", null);
        assertConflict(() -> db.service.addAthlete(db.addition("a", null, null)));
        assertTrue(db.archived.isEmpty());
        verify(db.registrations, never()).addAthlete(any(), any(), any());
    }

    @Test
    void additionEndpointRequiresAnOperatorAndClearsTheOldDisplay() {
        var categories = mock(Categories.class);
        var displays = mock(Displays.class);
        var api = new CompetitionApi(new Access("operator", "printer", "import", "1234"), null, categories, null, displays);
        var addition = new Categories.AthleteAddition(new Categories.RosterRef("FKAT11", 1L, "FKAT11C", 1L), NEW_ID, null, "tag", "Sportiv nou", CLUB, null);
        var request = new MockHttpServletRequest();
        assertEquals(HttpStatus.UNAUTHORIZED, assertThrows(ResponseStatusException.class, () -> api.addAthlete(addition, request)).getStatusCode());
        verifyNoInteractions(categories, displays);
        request.getSession().setAttribute("victorycup.operator", true);
        assertEquals(204, api.addAthlete(addition, request).getStatusCode().value());
        verify(categories).addAthlete(addition);
        verify(displays).clearPreviousDraws("FKAT11C", null);
    }

    @Test
    void removesOnlyThisRegistrationAndInvalidatesItsOldDraw() {
        var db = new Fixture("FKAT11", null);
        db.states.put("FKAT11", snapshot(document(draw("FKAT11", "old", person("a"), person("b"))), null));
        var before = db.states.get("FKAT11");
        db.service.adjustAthlete(db.request("a", null, null, null));
        assertTrue(db.states.get("FKAT11").document().path("mergePending").asBoolean());
        assertFalse(db.states.get("FKAT11").document().has("draw"));
        verify(db.registrations).removeAthlete(List.of(KEY));
        verify(db.diplomas).synchronize("FKAT11", null);
        assertTrue(before.document().path("draw").isObject());
        assertTrue(db.archived.contains("FKAT11"));
    }

    @Test
    void removesFromOneGroupAndPreventsRestoringTheOldSplitRoster() {
        var db = new Fixture("FKAT11", "FKAT11C");
        db.states.put(db.group, snapshot(document(draw(db.group, "old", person("a"), person("b"))), db.parent));
        var fresh = draw(db.group, "new", person("b"));
        db.service.adjustAthlete(db.request("a", null, fresh, null));
        assertEquals(fresh, db.states.get(db.group).document().path("draw"));
        var parent = db.states.get(db.parent).document();
        assertEquals(-1, parent.path("splitBaseRevision").asInt());
        assertEquals(1, parent.path("groups").path(0).path("participantCount").asInt());
        assertEquals("unrelated", parent.path("groups").path(1).path("categoryId").asText());
        verify(db.registrations).removeAthlete(List.of(KEY));
    }

    @Test
    void cleansAnIndividualLeftInASavedGroupAfterManualDeletion() {
        var db = new Fixture("FKU4", "FKU4A");
        db.catalog(Map.of());
        db.states.put(db.group, snapshot(document(draw(db.group, "old", person("a"), person("b"))), db.parent));
        db.service.adjustAthlete(db.request("a", null, draw(db.group, "new", person("b")), null));
        assertEquals(1, db.states.get(db.group).document().path("draw").path("state").path("slots").valueStream().filter(JsonNode::isObject).count());
        verify(db.registrations, never()).removeAthlete(any());
    }

    @Test
    void cleansAnOrphanedTeamMemberAndPreservesHerTeammates() {
        var db = new Fixture("FKTEAM4", "FKTEAM4A");
        db.catalog(Map.of());
        var team = team();
        db.states.put(db.group, snapshot(document(draw(db.group, "old", team)), db.parent));
        String identity = JSON.writeValueAsString(List.of(db.parent, "6", NAME, CLUB, 1));
        var key = new Registrations.EntryKey(db.parent, identity, "6");
        var remaining = Categories.removeRosterMember(Map.of("6", team), key, NAME, CLUB).get("6");
        db.service.adjustAthlete(db.request(identity, "6", draw(db.group, "new", remaining), null));
        var saved = db.states.get(db.group).document().path("draw").path("state").path("slots").path(0);
        assertEquals(JSON.readTree("[\"CHIȚU DARIA\",\"MORUZ ANA\"]"), saved.path("members"));
        assertEquals(2, saved.path("memberClubs").size());
        assertEquals(3, team.path("members").size());
        verify(db.registrations, never()).removeAthlete(any());
    }

    @Test
    void removesTheLastAthleteAndWithdrawsOnlyTheEmptyGroup() {
        var db = new Fixture("FKAT11", "FKAT11C");
        db.states.put(db.group, snapshot(document(draw(db.group, "old", person("a"))), db.parent));
        db.service.adjustAthlete(db.request("a", null, null, null));
        assertTrue(db.states.get(db.group).document().path("withdrawn").asBoolean());
        assertEquals(1, db.states.get(db.parent).document().path("groups").size());
        assertEquals("unrelated", db.states.get(db.parent).document().path("groups").path(0).path("categoryId").asText());
        assertTrue(db.archived.contains(db.group));
    }

    @Test
    void updatesATimedGroupWithoutTouchingOtherAthletes() {
        var db = new Fixture("FT4", "FT4A");
        var doc = JSON.createObjectNode();
        var course = doc.putObject("course").put("version", 1).put("categoryId", db.group).put("categoryName", db.group);
        course.putArray("athletes").add(person("a")).add(person("b"));
        course.putObject("runs");
        db.states.put(db.group, snapshot(doc, db.parent));
        db.service.adjustAthlete(db.request("a", null, null, null));
        assertEquals(JSON.valueToTree(List.of(person("b"))), db.states.get(db.group).document().path("course").path("athletes"));
    }

    @Test
    void rejectsStartedMatchesStaleRevisionsAndStaleCatalogs() {
        var db = new Fixture("FKAT11", null);
        var doc = document(draw(db.parent, "old", person("a"), person("b")));
        doc.putObject("scores").putObject("1-1").put("epoch", 0);
        db.states.put(db.parent, snapshot(doc, null));
        assertConflict(() -> db.service.adjustAthlete(db.request("a", null, null, null)));
        doc.putObject("scores");
        var request = db.request("a", null, null, null);
        db.states.put(db.parent, new Categories.Snapshot(3, doc));
        assertConflict(() -> db.service.adjustAthlete(request));
        var stale = db.request("a", null, null, "old-catalog");
        assertConflict(() -> db.service.adjustAthlete(stale));
        verify(db.registrations, never()).removeAthlete(any());
        assertTrue(db.archived.isEmpty());
    }

    @Test
    void rejectsRemovalOfAnyoneElseAndDrawsThatChangeTheRemainingRoster() {
        var db = new Fixture("FKAT11", "FKAT11C");
        db.states.put(db.group, snapshot(document(draw(db.group, "old", person("a"), person("b"))), db.parent));
        assertConflict(() -> db.service.adjustAthlete(db.request("a", null, draw(db.group, "new", person("c")), null)));
        verify(db.registrations, never()).removeAthlete(any());
        assertConflict(() -> Categories.removeRosterMember(Map.of("6", team()), new Registrations.EntryKey("FKTEAM4", "a", "7"), NAME, CLUB));
        assertConflict(() -> Categories.removeRosterMember(Map.of("6", team()), new Registrations.EntryKey("FKTEAM4", "a", "6"), NAME, "Other club"));
    }

    @Test
    void requiresAnOperatorAndClearsTheSelectedPublicDisplayAfterRemoval() {
        var categories = mock(Categories.class);
        var displays = mock(Displays.class);
        var api = new CompetitionApi(new Access("operator", "printer", "import", "1234"), null, categories, null, displays);
        var change = new Categories.AthleteChange(new Categories.RosterRef("FKAT11", 1L, "FKAT11C", 1L), null, "a", null, "tag", NAME, CLUB, null, null, true);
        var request = new MockHttpServletRequest();
        assertEquals(HttpStatus.UNAUTHORIZED, assertThrows(ResponseStatusException.class, () -> api.adjustAthlete(change, request)).getStatusCode());
        verifyNoInteractions(categories, displays);
        request.getSession().setAttribute("victorycup.operator", true);
        assertEquals(204, api.adjustAthlete(change, request).getStatusCode().value());
        verify(categories).adjustAthlete(change);
        verify(displays).clearPreviousDraws("FKAT11C", null);
    }

    private static void assertConflict(Runnable action) {
        assertEquals(HttpStatus.CONFLICT, assertThrows(ResponseStatusException.class, action::run).getStatusCode());
    }

    private static ObjectNode person(String id) {
        var person = JSON.createObjectNode().put("id", id).put("name", id.equals("a") ? NAME : id).put("club", CLUB);
        person.putArray("members");
        return person;
    }

    private static ObjectNode team() {
        var team = person("6").put("name", CLUB + " 4");
        team.putArray("members").add("CHIȚU DARIA").add(NAME).add("MORUZ ANA");
        team.putArray("memberClubs").add(CLUB).add(CLUB).add(CLUB);
        return team;
    }

    private static ObjectNode draw(String id, String token, JsonNode... people) {
        var draw = JSON.createObjectNode().put("version", 1).put("categoryId", id).put("categoryName", id).put("drawId", token);
        draw.putObject("results"); draw.putObject("epochs");
        var state = draw.putObject("state"); state.putObject("winners");
        var slots = state.putArray("slots");
        for (var person : people) slots.add(person);
        int size = 2;
        while (size < people.length) size *= 2;
        while (slots.size() < size) slots.addNull();
        return draw;
    }

    private static ObjectNode document(JsonNode draw) {
        var doc = JSON.createObjectNode(); doc.set("draw", draw); doc.putObject("scores"); return doc;
    }

    private static Categories.Snapshot snapshot(JsonNode doc, String parent) { return new Categories.Snapshot(1, doc, parent); }

    private static class Fixture {
        final String parent, group;
        final Map<String, Categories.Snapshot> states = new HashMap<>();
        final List<String> archived = new ArrayList<>();
        final Registrations registrations = mock(Registrations.class);
        final Diplomas diplomas = mock(Diplomas.class);
        final Categories service;

        Fixture(String parent, String group) {
            this.parent = parent; this.group = group;
            var doc = JSON.createObjectNode(); doc.putObject("scores");
            if (group != null) {
                doc.put("splitBaseRevision", 0);
                var groups = doc.putArray("groups");
                groups.addObject().put("categoryId", group).put("participantCount", 2);
                groups.addObject().put("categoryId", "unrelated").put("participantCount", 4);
            }
            states.put(parent, snapshot(doc, null));
            catalog(Map.of(new Registrations.EntryKey(parent, "a", ""), List.of(KEY)));
            JdbcClient jdbc = mock(JdbcClient.class, invocation -> {
                String sql = invocation.getArgument(0);
                Map<String, Object> params = new HashMap<>();
                return mock(JdbcClient.StatementSpec.class, call -> {
                    String method = call.getMethod().getName();
                    if (method.equals("param")) { params.put(call.getArgument(0), call.getArgument(1)); return call.getMock(); }
                    if (method.equals("update")) {
                        if (sql.contains("insert into victorycup_split_history")) archived.add((String) params.get("id"));
                        if (sql.contains("set revision = revision + 1")) {
                            String id = (String) params.getOrDefault("id", params.get("child"));
                            var before = states.get(id);
                            var next = params.containsKey("data") ? JSON.readTree((String) params.get("data")) : JSON.readTree("{\"withdrawn\":true}");
                            states.put(id, new Categories.Snapshot(before.revision() + 1, next, before.parentCategoryId()));
                        }
                        return 1;
                    }
                    if (method.equals("query")) {
                        var saved = states.get(params.get("id"));
                        var mapper = (RowMapper<?>) call.getArgument(0);
                        var rs = mock(ResultSet.class, field -> switch ((int) field.getArgument(0)) {
                            case 1 -> saved.revision(); case 2 -> JSON.writeValueAsString(saved.document()); case 3 -> saved.parentCategoryId(); default -> null;
                        });
                        Object result = mapper.mapRow(rs, 0);
                        return mock(JdbcClient.MappedQuerySpec.class, query -> query.getMethod().getName().equals("single") ? result : Optional.of(result));
                    }
                    return null;
                });
            });
            service = new Categories(jdbc, JSON, registrations, diplomas);
        }

        void catalog(Map<Registrations.EntryKey, List<Registrations.EntryKey>> origins) {
            var catalog = JSON.createObjectNode();
            catalog.putArray("categories").addObject().put("id", parent);
            catalog.putArray("athletes").add(person("a")).add(person("b"));
            catalog.putArray("registrations").addObject().put("categoryId", parent).put("athleteId", "a");
            when(registrations.catalog()).thenReturn(new Registrations.Catalog("test", catalog, JSON.createObjectNode(), origins));
        }

        Categories.AthleteChange request(String athlete, String team, JsonNode draw, String tag) {
            var ref = new Categories.RosterRef(parent, states.get(parent).revision(), group, group == null ? null : states.get(group).revision());
            return new Categories.AthleteChange(ref, null, athlete, team, tag == null ? "W/\"registrations-test\"" : tag, NAME, CLUB, draw, null, true);
        }

        Categories.AthleteAddition addition(String athlete, String team, JsonNode draw) {
            var ref = new Categories.RosterRef(parent, states.get(parent).revision(), group, group == null ? null : states.get(group).revision());
            return new Categories.AthleteAddition(ref, athlete, team, "W/\"registrations-test\"", "Sportiv nou", CLUB, draw);
        }
    }
}
