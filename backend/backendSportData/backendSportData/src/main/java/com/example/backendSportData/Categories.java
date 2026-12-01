package com.example.backendSportData;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.util.List;

@Service
class Categories {
    record PublishedDraw(String categoryId, String categoryName) {}

    record Snapshot(long revision, JsonNode document, long serverTime) {
        Snapshot(long revision, JsonNode document) {
            this(revision, document, System.currentTimeMillis());
        }
    }

    private final JdbcClient jdbc;
    private final JsonMapper json;
    private final Registrations registrations;
    private final Diplomas diplomas;

    Categories(JdbcClient jdbc, JsonMapper json, Registrations registrations, Diplomas diplomas) {
        this.jdbc = jdbc;
        this.json = json;
        this.registrations = registrations;
        this.diplomas = diplomas;
    }

    Snapshot read(String id) {
        return read(id, false);
    }

    Snapshot read(String id, boolean lock) {
        return jdbc.sql("select revision, document from victorycup_category_state where category_id = :id" + (lock ? " for share" : ""))
            .param("id", id)
            .query((rs, row) -> new Snapshot(rs.getLong(1), json.readTree(rs.getString(2))))
            .optional().orElseGet(() -> {
                registrations.requireCategory(id);
                var empty = json.createObjectNode();
                empty.putObject("scores");
                return new Snapshot(0, empty);
            });
    }

    List<PublishedDraw> publishedDraws() {
        return jdbc.sql("""
            select category_id, document->>'$.draw.categoryName'
            from victorycup_category_state
            where json_type(json_extract(document, '$.draw')) = 'OBJECT'
            order by category_id
            """).query((rs, row) -> new PublishedDraw(rs.getString(1), rs.getString(2))).list();
    }

    @Transactional
    Snapshot write(String id, Snapshot input) {
        return write(id, input, false);
    }

    @Transactional
    Snapshot redraw(String id, long revision, JsonNode draw) {
        if (draw == null || !draw.isObject()
            || !draw.path("state").path("winners").isObject() || !draw.path("state").path("winners").isEmpty()
            || !draw.path("results").isObject() || !draw.path("results").isEmpty()
            || !draw.path("epochs").isObject() || !draw.path("epochs").isEmpty()
            || draw.path("state").path("slots").valueStream().noneMatch(JsonNode::isObject)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Refacerea necesită o tragere nouă, fără rezultate.");
        }
        var document = json.createObjectNode();
        document.set("draw", draw);
        document.putNull("course");
        document.putObject("scores");
        return write(id, new Snapshot(revision, document), true);
    }

    private Snapshot write(String id, Snapshot input, boolean redraw) {
        registrations.requireCategory(id);
        if (input.document() == null || input.revision() < 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Datele categoriei sunt invalide.");
        }
        String serialized = json.writeValueAsString(input.document());
        if (serialized.length() > 2_000_000) {
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "Categoria conține prea multe date.");
        }
        jdbc.sql("""
            insert into victorycup_category_state (category_id, document) values (:id, json_object())
            on duplicate key update category_id = :id
            """).param("id", id).update();
        var saved = jdbc.sql("select revision, document from victorycup_category_state where category_id = :id for update")
            .param("id", id).query((rs, row) -> new Snapshot(rs.getLong(1), json.readTree(rs.getString(2)))).single();
        if (saved.revision() != input.revision()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Categoria a fost modificată de alt operator.");
        }
        var official = saved.document().path("draw");
        var proposed = input.document().path("draw");
        if (redraw && (!official.isObject() || official.path("drawId").equals(proposed.path("drawId")))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Categoria trebuie să aibă o tragere oficială pentru a o reface.");
        }
        if (!redraw && official.isObject() && !sameDraw(official, proposed)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Tragerea oficială este deja publicată.");
        }
        var result = Standings.from(id, input.document());
        jdbc.sql("""
            update victorycup_category_state set revision = revision + 1, document = :data, updated_at = now(3)
            where category_id = :id
            """).param("id", id).param("data", serialized).update();
        diplomas.synchronize(id, result);
        return new Snapshot(saved.revision() + 1, input.document());
    }

    private static boolean sameDraw(JsonNode official, JsonNode proposed) {
        var slots = official.path("state").path("slots");
        var next = proposed.path("state").path("slots");
        if (!official.path("drawId").equals(proposed.path("drawId")) || !next.isArray() || slots.size() != next.size()) return false;
        for (int i = 0; i < slots.size(); i++) {
            if (slots.get(i).isNull() != next.get(i).isNull() ||
                !slots.get(i).path("id").equals(next.get(i).path("id"))) return false;
        }
        return true;
    }
}
