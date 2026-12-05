package com.example.backendSportData;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.sql.Types;
import java.util.Comparator;

@Service
class Displays {
    record Selection(String category, String draw, String match, Integer epoch, String athlete, Boolean podium) {
        Selection {
            podium = Boolean.TRUE.equals(podium);
        }
    }
    record Snapshot(long revision, Selection selection) {}
    record View(Snapshot display, Categories.Snapshot state) {}

    private final JdbcClient jdbc;
    private final JsonMapper json;
    private final Categories categories;

    Displays(JdbcClient jdbc, JsonMapper json, Categories categories) {
        this.jdbc = jdbc;
        this.json = json;
        this.categories = categories;
    }

    Snapshot read(String tatami) {
        validateTatami(tatami);
        return jdbc.sql("select revision, document from victorycup_displays where tatami = :tatami")
            .param("tatami", tatami).query((rs, row) -> new Snapshot(rs.getLong(1), json.readValue(rs.getString(2), Selection.class)))
            .optional().orElse(new Snapshot(0, null));
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    View view(String tatami) {
        var display = read(tatami);
        var selection = display.selection();
        if (selection == null) return new View(display, null);
        var state = categories.read(selection.category());
        return new View(display, state);
    }

    void clearPreviousDraws(String category, String drawId) {
        jdbc.sql("""
            update victorycup_displays set document = cast('null' as json), revision = revision + 1
            where document->>'$.category' = :category and (:draw is null or document->>'$.draw' <> :draw)
            """).param("category", category).param("draw", drawId, Types.VARCHAR).update();
    }

    void clearGroupSelections(String parent) {
        jdbc.sql("""
            update victorycup_displays set document = cast('null' as json), revision = revision + 1
            where document->>'$.category' in (
                select category_id from victorycup_category_state where parent_category_id = :parent
            )
            """).param("parent", parent).update();
    }

    void presentResults(String tatami, String category, JsonNode document) {
        var current = read(tatami);
        Selection podium;
        if (Standings.isCourseCategory(category)) {
            var course = document.path("course");
            var runs = course.path("runs");
            String athlete = course.path("athletes").valueStream().map(person -> person.path("id").asText())
                .max(Comparator.comparingLong(id -> runs.path(id).path("finishedAt").asLong()))
                .orElseThrow();
            podium = new Selection(category, null, null, null, athlete, true);
        } else {
            var draw = document.path("draw");
            String match = draw.has("openKata") ? "semis"
                : (Integer.numberOfTrailingZeros(draw.path("state").path("slots").size()) - 1) + "-0";
            podium = new Selection(category, draw.path("drawId").asText(), match,
                draw.has("openKata") ? null : Integer.valueOf(draw.path("epochs").path(match).asInt(0)), null, true);
        }
        publish(tatami, new Snapshot(current.revision(), podium));
    }

    @Transactional
    Snapshot publish(String tatami, Snapshot input) {
        validateTatami(tatami);
        var selection = input.selection();
        if (input.revision() < 0 || selection == null || selection.category() == null
            || !selection.category().matches("[A-Za-z0-9_-]{1,40}")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Selectează un meci sau un sportiv.");
        }
        var document = categories.read(selection.category(), true).document();
        boolean valid;
        if (selection.athlete() != null && selection.draw() == null && selection.match() == null && selection.epoch() == null) {
            valid = document.path("course").path("athletes").valueStream()
                .anyMatch(athlete -> selection.athlete().equals(athlete.path("id").asText()));
        } else if (("quarters".equals(selection.match()) || "semis".equals(selection.match()))
                && document.path("draw").path("openKata").isObject()) {
            valid = selection.athlete() == null && selection.epoch() == null && selection.draw() != null
                && selection.draw().equals(document.path("draw").path("drawId").asText());
        } else {
            var match = selection.match() == null ? "" : selection.match();
            var score = document.path("scores").path(match);
            valid = selection.athlete() == null && selection.draw() != null && selection.epoch() != null
                && match.matches("[0-9]+-[0-9]+")
                && selection.draw().equals(document.path("draw").path("drawId").asText())
                && selection.epoch() == document.path("draw").path("epochs").path(match).asInt(0)
                && score.isObject() && score.path("epoch").asInt(-1) == selection.epoch();
        }
        if (!valid || (selection.podium()
            && (ResultReview.deferred(document) || Standings.from(selection.category(), document) == null))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Meciul, sportivul sau podiumul nu mai este disponibil.");
        }
        String value = json.writeValueAsString(selection);
        jdbc.sql("""
            insert into victorycup_displays (tatami, revision, document) values (:tatami, 0, json_object())
            on duplicate key update tatami = :tatami
            """).param("tatami", tatami).update();
        int updated = jdbc.sql("""
            update victorycup_displays set document = :value, revision = revision + 1
            where tatami = :tatami and revision = :revision
            """).param("tatami", tatami).param("revision", input.revision()).param("value", value).update();
        if (updated != 1) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Ecranul public a fost schimbat de alt operator. Încearcă din nou.");
        }
        return new Snapshot(input.revision() + 1, selection);
    }

    private static void validateTatami(String tatami) {
        if (tatami == null || !tatami.matches("[a-z0-9-]{1,32}")) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Tatami invalid.");
    }
}
