package com.example.backendSportData;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Service
class Categories {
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

    @Transactional
    Snapshot write(String id, Snapshot input) {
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
        long revision = jdbc.sql("select revision from victorycup_category_state where category_id = :id for update")
            .param("id", id).query(Long.class).single();
        if (revision != input.revision()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Categoria a fost modificată de alt operator.");
        }
        var result = Standings.from(id, input.document());
        jdbc.sql("""
            update victorycup_category_state set revision = revision + 1, document = :data, updated_at = now(3)
            where category_id = :id
            """).param("id", id).param("data", serialized).update();
        diplomas.synchronize(id, result);
        return new Snapshot(revision + 1, input.document());
    }
}
