package com.example.backendSportData;

import com.fasterxml.jackson.annotation.JsonInclude;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

@Service
class Categories {
    record PublishedDraw(String categoryId, String categoryName,
                         @JsonInclude(JsonInclude.Include.NON_NULL) String parentCategoryId) {}

    record Snapshot(long revision, JsonNode document, long serverTime,
                    @JsonInclude(JsonInclude.Include.NON_NULL) String parentCategoryId) {
        Snapshot(long revision, JsonNode document) {
            this(revision, document, null);
        }

        Snapshot(long revision, JsonNode document, String parentCategoryId) {
            this(revision, document, System.currentTimeMillis(), parentCategoryId);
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
        return jdbc.sql("select revision, document, parent_category_id from victorycup_category_state where category_id = :id" + (lock ? " for share" : ""))
            .param("id", id)
            .query((rs, row) -> new Snapshot(rs.getLong(1), json.readTree(rs.getString(2)), rs.getString(3)))
            .optional().orElseGet(() -> {
                registrations.requireCategory(id);
                return new Snapshot(0, emptyDocument());
            });
    }

    private JsonNode emptyDocument() {
        var empty = json.createObjectNode();
        empty.putObject("scores");
        return empty;
    }

    List<PublishedDraw> publishedDraws() {
        return jdbc.sql("""
            select category_id, document->>'$.draw.categoryName', parent_category_id
            from victorycup_category_state
            where json_type(json_extract(document, '$.draw')) = 'OBJECT'
            order by category_id
            """).query((rs, row) -> new PublishedDraw(rs.getString(1), rs.getString(2), rs.getString(3))).list();
    }

    JsonNode publishedGroups() {
        var groups = json.createArrayNode();
        jdbc.sql("""
            select category_id, parent_category_id, document->>'$.draw.categoryName', document->'$.draw.state.slots'
            from victorycup_category_state
            where parent_category_id is not null and json_type(document->'$.draw') = 'OBJECT'
            order by category_id
            """).query((rs, row) -> {
                var group = json.createObjectNode().put("categoryId", rs.getString(1))
                    .put("parentCategoryId", rs.getString(2)).put("categoryName", rs.getString(3));
                group.set("slots", json.readTree(rs.getString(4)));
                return group;
            }).list().forEach(groups::add);
        return groups;
    }

    @Transactional
    Snapshot write(String id, Snapshot input) {
        return write(id, input, false);
    }

    @Transactional
    Snapshot redraw(String id, long revision, JsonNode draw) {
        freshRoster(id, draw);
        return write(id, new Snapshot(revision, drawDocument(draw)), true);
    }

    @Transactional
    Snapshot split(String id, long revision, String catalogTag, List<JsonNode> draws) {
        if (draws == null || draws.size() < 2 || revision < 0 || id.matches("[MF]T\\d+")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Alege cel puțin două grupe pentru o categorie eliminatorie.");
        }
        var saved = lock(id);
        checkRevision(saved, revision);
        if (saved.parentCategoryId() != null || saved.document().has("groups")) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Categoria este deja împărțită sau face parte dintr-o împărțire.");
        }
        var previousDraw = saved.document().path("draw");
        if (!saved.document().path("scores").isEmpty() || !previousDraw.path("state").path("winners").isEmpty()
            || !previousDraw.path("results").isEmpty() || saved.document().path("course").isObject()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Arbitrajul categoriei a început. Împărțirea este disponibilă înainte de deschiderea meciurilor.");
        }

        var live = registrations.catalog();
        if (!live.etag("registrations").equals(catalogTag)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Înscrierile s-au actualizat. Redeschide dialogul pentru a vedea lista la zi.");
        }
        var catalog = live.document();
        var sourceIds = new HashSet<String>();
        catalog.path("categories").forEach(category -> sourceIds.add(category.path("id").asText()));
        boolean team = id.contains("KTEAM") || catalog.path("categories").valueStream().anyMatch(category ->
            id.equals(category.path("id").asText()) && "team".equals(category.path("kind").asText()));
        Set<String> expected = new HashSet<>();
        var entries = catalog.path("registrations").valueStream()
            .filter(entry -> id.equals(entry.path("categoryId").asText())).toList();
        for (var entry : entries) {
            var entrantId = entry.path(team ? "team" : "athleteId");
            if (entrantId.isNull() || entrantId.asText().isBlank()) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Lista participanților nu este completă.");
            }
            expected.add(entrantId.asText());
        }
        if (draws.size() > expected.size()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Numărul de grupe depășește numărul de participanți.");
        }

        var parent = json.createObjectNode();
        parent.putObject("scores");
        var groups = parent.putArray("groups");
        var drawIds = new HashSet<String>();
        var assigned = new HashSet<String>();
        for (int index = 0; index < draws.size(); index++) {
            String code = id + suffix(index);
            if (!code.matches("[A-Za-z0-9_-]{1,40}") || sourceIds.contains(code)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Codul " + code + " nu este disponibil pentru o subgrupă.");
            }
            var draw = draws.get(index);
            var roster = freshRoster(code, draw);
            if (!drawIds.add(draw.path("drawId").asText()) || roster.size() < expected.size() / draws.size()
                || roster.size() > (expected.size() + draws.size() - 1) / draws.size()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Grupele trebuie să fie echilibrate și să aibă trageri distincte.");
            }
            for (String entrantId : roster.keySet()) {
                if (!expected.contains(entrantId) || !assigned.add(entrantId)) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "Înscrierile s-au schimbat sau un participant apare în mai multe grupe.");
                }
            }
            groups.addObject().put("categoryId", code).put("categoryName", draw.path("categoryName").asText())
                .put("participantCount", roster.size());
            String document = serialize(drawDocument(draw));
            int reused = jdbc.sql("""
                update victorycup_category_state set revision = revision + 1, document = :document, updated_at = now(3)
                where category_id = :code and parent_category_id = :parent and document->>'$.withdrawn' = 'true'
                """).param("code", code).param("parent", id).param("document", document).update();
            if (reused == 1) continue;
            try {
                jdbc.sql("""
                    insert into victorycup_category_state (category_id, parent_category_id, revision, document)
                    values (:code, :parent, 1, :document)
                    """).param("code", code).param("parent", id).param("document", document).update();
            } catch (DuplicateKeyException error) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Codul " + code + " nu este disponibil pentru o subgrupă.");
            }
        }
        if (!assigned.equals(expected)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Înscrierile s-au schimbat. Verifică lista participanților și încearcă din nou.");
        }
        archive(id);
        return save(id, saved, parent);
    }

    @Transactional
    Snapshot cancelSplit(String id, long revision) {
        var saved = lock(id);
        checkRevision(saved, revision);
        if (saved.parentCategoryId() != null || !saved.document().path("groups").isArray()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Categoria nu are o împărțire activă.");
        }
        var children = jdbc.sql("""
            select category_id from victorycup_category_state
            where parent_category_id = :id and json_type(document->'$.draw') = 'OBJECT'
            order by category_id for update
            """).param("id", id).query(String.class).list();
        for (String child : children) {
            archive(child);
            jdbc.sql("""
                update victorycup_category_state set revision = revision + 1,
                    document = '{"withdrawn":true}', updated_at = now(3)
                where category_id = :child
                """).param("child", child).update();
            diplomas.synchronize(child, null);
        }
        var previous = jdbc.sql("""
            select document from victorycup_split_history where category_id = :id and revision = :revision
            """).param("id", id).param("revision", revision - 1)
            .query((rs, row) -> json.readTree(rs.getString(1))).optional();
        // Împărțirile create înainte de introducerea istoricului nu au o tragere de restaurat.
        return save(id, saved, previous.filter(document -> document.has("scores")).orElseGet(this::emptyDocument));
    }

    private void archive(String id) {
        jdbc.sql("""
            insert into victorycup_split_history (category_id, revision, document)
            select category_id, revision, document from victorycup_category_state where category_id = :id
            """).param("id", id).update();
    }

    private Snapshot write(String id, Snapshot input, boolean redraw) {
        if (input.document() == null || !input.document().isObject() || input.document().has("groups")
            || input.document().has("withdrawn") || input.revision() < 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Datele categoriei sunt invalide.");
        }
        var saved = lock(id);
        checkRevision(saved, input.revision());
        if (saved.document().has("withdrawn")) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Împărțirea a fost anulată. Revino la categoria inițială.");
        }
        if (saved.document().has("groups")) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Categoria a fost împărțită. Deschide subgrupa din lista de bracketuri.");
        }
        var official = saved.document().path("draw");
        var proposed = input.document().path("draw");
        if (redraw && (!official.isObject() || official.path("drawId").equals(proposed.path("drawId")))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Categoria trebuie să aibă o tragere oficială pentru a o reface.");
        }
        if (!redraw && official.isObject() && !sameDraw(official, proposed)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Tragerea oficială este deja publicată.");
        }
        if (saved.parentCategoryId() != null && (!official.path("categoryName").equals(proposed.path("categoryName"))
            || !id.equals(proposed.path("categoryId").asText()) || !roster(official).equals(roster(proposed))
            || input.document().path("course").isObject())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Componența și denumirea unei subgrupe publicate sunt fixe.");
        }
        return save(id, saved, input.document());
    }

    private Snapshot lock(String id) {
        if (!id.matches("[A-Za-z0-9_-]{1,40}")) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Categoria nu există.");
        }
        jdbc.sql("""
            insert into victorycup_category_state (category_id, document) values (:id, json_object())
            on duplicate key update category_id = :id
            """).param("id", id).update();
        var saved = jdbc.sql("select revision, document, parent_category_id from victorycup_category_state where category_id = :id for update")
            .param("id", id).query((rs, row) -> new Snapshot(rs.getLong(1), json.readTree(rs.getString(2)), rs.getString(3))).single();
        if (saved.parentCategoryId() == null) registrations.requireCategory(id);
        return saved;
    }

    private static void checkRevision(Snapshot saved, long revision) {
        if (saved.revision() != revision) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Categoria a fost modificată de alt operator.");
        }
    }

    private Snapshot save(String id, Snapshot saved, JsonNode document) {
        String serialized = serialize(document);
        var result = Standings.from(id, document);
        jdbc.sql("""
            update victorycup_category_state set revision = revision + 1, document = :data, updated_at = now(3)
            where category_id = :id
            """).param("id", id).param("data", serialized).update();
        diplomas.synchronize(id, result);
        return new Snapshot(saved.revision() + 1, document, saved.parentCategoryId());
    }

    private String serialize(JsonNode document) {
        String serialized = json.writeValueAsString(document);
        if (serialized.length() > 2_000_000) {
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "Categoria conține prea multe date.");
        }
        return serialized;
    }

    private JsonNode drawDocument(JsonNode draw) {
        var document = json.createObjectNode();
        document.set("draw", draw);
        document.putNull("course");
        document.putObject("scores");
        return document;
    }

    private static String suffix(int index) {
        var suffix = new StringBuilder();
        for (int number = index + 1; number > 0; number = (number - 1) / 26) {
            suffix.append((char) ('A' + (number - 1) % 26));
        }
        return suffix.reverse().toString();
    }

    private static Map<String, JsonNode> freshRoster(String id, JsonNode draw) {
        var slots = draw == null ? null : draw.path("state").path("slots");
        if (slots == null || !slots.isArray() || slots.size() < 2 || Integer.bitCount(slots.size()) != 1
            || draw.path("version").asInt() != 1 || !id.equals(draw.path("categoryId").asText())
            || !draw.path("drawId").isString() || draw.path("drawId").asText().isBlank()
            || !draw.path("categoryName").isString() || draw.path("categoryName").asText().isBlank()
            || !draw.path("state").path("winners").isObject() || !draw.path("state").path("winners").isEmpty()
            || !draw.path("results").isObject() || !draw.path("results").isEmpty()
            || !draw.path("epochs").isObject() || !draw.path("epochs").isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Este necesară o tragere nouă, fără rezultate.");
        }
        var roster = roster(draw);
        long count = slots.valueStream().filter(slot -> !slot.isNull()).count();
        if (roster.isEmpty() || roster.size() != count || slots.size() > Math.max(2, 2 * roster.size() - 1)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Participanții din tragere sunt invalizi sau duplicați.");
        }
        return roster;
    }

    private static Map<String, JsonNode> roster(JsonNode draw) {
        var roster = new HashMap<String, JsonNode>();
        draw.path("state").path("slots").valueStream().filter(slot -> slot.isObject()
            && slot.path("id").isString() && !slot.path("id").asText().isBlank()
            && slot.path("name").isString() && slot.path("club").isString() && slot.path("members").isArray())
            .forEach(slot -> roster.put(slot.path("id").asText(), slot));
        return roster;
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
