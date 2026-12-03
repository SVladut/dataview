package com.example.backendSportData;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

import java.util.List;
import java.util.Map;

@Repository
class TimetableOrder {
    static final List<String> TATAMIS = List.of("A", "B", "C");
    record Layout(long revision, Map<String, List<String>> mats) {}

    private final JdbcClient jdbc;
    private final JsonMapper json;

    TimetableOrder(JdbcClient jdbc, JsonMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    Layout read() {
        return jdbc.sql("select revision, category_order from victorycup_timetable where id = 1")
            .query((rs, row) -> new Layout(rs.getLong(1), json.readValue(rs.getString(2), new TypeReference<>() {})))
            .single();
    }

    Layout save(Layout layout) {
        int updated = jdbc.sql("""
            update victorycup_timetable set revision = revision + 1, category_order = :mats
            where id = 1 and revision = :revision
            """).param("mats", json.writeValueAsString(layout.mats())).param("revision", layout.revision()).update();
        if (updated != 1) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Programul a fost modificat între timp. Ordinea actuală a fost reîncărcată.");
        }
        return new Layout(layout.revision() + 1, layout.mats());
    }
}
