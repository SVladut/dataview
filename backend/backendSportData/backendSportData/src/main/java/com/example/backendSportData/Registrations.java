package com.example.backendSportData;

import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

@Service
class Registrations implements ApplicationRunner {
    record Catalog(long revision, JsonNode document, JsonNode statistics) {}

    private final JdbcClient jdbc;
    private final JsonMapper json;

    Registrations(JdbcClient jdbc, JsonMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        var empty = json.createObjectNode();
        empty.putNull("updatedAt");
        for (var key : new String[]{"athletes", "categories", "registrations"}) empty.putArray(key);
        jdbc.sql("insert into victorycup_registrations (id, document) values (1, :data) on duplicate key update id = 1")
            .param("data", json.writeValueAsString(empty)).update();
        var current = catalog(true);
        if (current.statistics() == null || !current.statistics().path("categoryTotals").isObject()) save(current.document(), false);
    }

    Catalog catalog() {
        return catalog(false);
    }

    Catalog catalog(boolean lock) {
        return jdbc.sql("select revision, document, statistics from victorycup_registrations where id = 1" + (lock ? " for update" : ""))
            .query((rs, row) -> new Catalog(rs.getLong(1), json.readTree(rs.getString(2)),
                rs.getString(3) == null ? null : json.readTree(rs.getString(3)))).single();
    }

    @Transactional
    void update(JsonNode data, boolean fromDatabase) {
        var current = catalog(true);
        data = json.readTree(json.writeValueAsString(data));
        if (current.document().equals(data)) return;
        if (fromDatabase) {
            var previous = (ObjectNode) current.document().deepCopy();
            previous.set("updatedAt", data.path("updatedAt"));
            if (previous.equals(data)) return;
        }
        save(data, true);
    }

    private void save(JsonNode data, boolean advance) {
        var statistics = ClubStatistics.calculate(data);
        jdbc.sql("""
            update victorycup_registrations set document = :data, statistics = :statistics,
                revision = revision + :advance, updated_at = now(3) where id = 1
            """).param("data", json.writeValueAsString(data))
            .param("statistics", json.writeValueAsString(statistics)).param("advance", advance ? 1 : 0).update();
    }

    void requireCategory(String id) {
        boolean exists = id.matches("[A-Za-z0-9_-]{1,40}") && jdbc.sql("""
            select exists (
              select 1 from victorycup_registrations
              where id = 1 and json_contains(document, json_object('id', :category), '$.categories')
            )
            """).param("category", id).query(Boolean.class).single();
        if (!exists) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Categoria nu există.");
    }

}
