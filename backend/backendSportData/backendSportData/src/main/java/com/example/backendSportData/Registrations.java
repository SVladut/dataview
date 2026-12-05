package com.example.backendSportData;

import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.DigestUtils;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;
import tools.jackson.databind.node.ArrayNode;

import java.nio.charset.StandardCharsets;
import java.util.Comparator;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

@Service
class Registrations implements ApplicationRunner {
    record EntryKey(String categoryId, String athleteId, String teamId) {}
    private record Adjustment(EntryKey key, String destination, String name, String club, boolean removed, boolean added) {}
    record Catalog(String version, JsonNode document, JsonNode statistics, Map<EntryKey, List<EntryKey>> origins) {
        String etag(String resource) {
            return "W/\"" + resource + "-" + version + "\"";
        }
    }
    private record ImportedCatalog(long revision, JsonNode document, JsonNode statistics) {}

    private final JdbcClient jdbc;
    private final JsonMapper json;
    private final Optional<RegistrationSource> source;

    Registrations(JdbcClient jdbc, JsonMapper json, Optional<RegistrationSource> source) {
        this.jdbc = jdbc;
        this.json = json;
        this.source = source;
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        if (source.isPresent()) return;
        var empty = json.createObjectNode();
        empty.putNull("updatedAt");
        for (var key : new String[]{"athletes", "categories", "registrations"}) empty.putArray(key);
        jdbc.sql("insert into victorycup_registrations (id, document) values (1, :data) on duplicate key update id = 1")
            .param("data", json.writeValueAsString(empty)).update();
        var current = importedCatalog(true);
        if (current.statistics() == null || !current.statistics().path("categoryTotals").isObject()) save(current.document(), false);
    }

    Catalog catalog() {
        return catalog(false);
    }

    Catalog catalog(boolean forRankings) {
        if (source.isPresent()) {
            var live = forRankings ? source.get().readForRankings() : source.get().read();
            return effectiveCatalog(live.version(), live.document(), null);
        }
        var imported = importedCatalog(false);
        return effectiveCatalog(Long.toString(imported.revision()), (ObjectNode) imported.document(), imported.statistics());
    }

    private Catalog effectiveCatalog(String version, ObjectNode document, JsonNode statistics) {
        var merges = new LinkedHashMap<String, String>();
        jdbc.sql("""
            select category_id, document->>'$.mergedInto' from victorycup_category_state
            where json_type(document->'$.mergedInto') = 'STRING' order by category_id
            """).query((rs, row) -> Map.entry(rs.getString(1), rs.getString(2)))
            .list().forEach(merge -> merges.put(merge.getKey(), merge.getValue()));
        var adjustments = new LinkedHashMap<EntryKey, Adjustment>();
        jdbc.sql("""
            select category_id, athlete_id, team_id, destination_id, name, club, removed, added from victorycup_athlete_adjustments
            order by category_id, athlete_id, team_id
            """).query((rs, row) -> new Adjustment(new EntryKey(rs.getString(1), rs.getString(2), rs.getString(3)),
                rs.getString(4), rs.getString(5), rs.getString(6), rs.getBoolean(7), rs.getBoolean(8)))
            .list().forEach(adjustment -> adjustments.put(adjustment.key(), adjustment));

        var knownAthletes = new HashSet<String>();
        document.path("athletes").forEach(person -> knownAthletes.add(person.path("id").asText()));
        var knownCategories = new HashSet<String>();
        document.path("categories").forEach(category -> knownCategories.add(category.path("id").asText()));
        var originalEntries = new HashSet<EntryKey>();
        document.path("registrations").forEach(entry -> originalEntries.add(entryKey(entry)));
        for (var adjustment : adjustments.values()) {
            var key = adjustment.key();
            String assigned = adjustment.destination() == null ? key.categoryId() : adjustment.destination();
            if (!adjustment.added() || adjustment.removed() || !knownCategories.contains(assigned)) continue;
            if (knownAthletes.add(key.athleteId())) {
                ((ArrayNode) document.path("athletes")).addObject()
                    .put("id", key.athleteId()).put("name", adjustment.name()).put("club", adjustment.club());
            }
            if (!originalEntries.add(key)) continue;
            var entry = ((ArrayNode) document.path("registrations")).addObject()
                .put("categoryId", key.categoryId()).put("athleteId", key.athleteId());
            if (!key.teamId().isEmpty()) {
                if (key.teamId().matches("[1-9][0-9]*")) entry.put("team", Long.parseLong(key.teamId()));
                else entry.put("team", key.teamId());
            }
        }

        var destinations = new LinkedHashMap<String, String>();
        for (String sourceId : merges.keySet()) {
            String destinationId = merges.get(sourceId);
            while (merges.containsKey(destinationId)) destinationId = merges.get(destinationId);
            destinations.put(sourceId, destinationId);
        }
        for (var category : document.path("categories")) {
            String destination = destinations.get(category.path("id").asText());
            if (destination != null) ((ObjectNode) category).put("mergedInto", destination);
        }
        var seen = new HashSet<EntryKey>();
        var entries = json.createArrayNode();
        var origins = new LinkedHashMap<EntryKey, List<EntryKey>>();
        // Înscrierea existentă în destinație are prioritate când sportivul este în ambele categorii.
        var original = document.path("registrations").valueStream().sorted(Comparator.comparing(entry -> {
            var key = entryKey(entry);
            var adjustment = adjustments.get(key);
            return destinations.containsKey(key.categoryId()) || (adjustment != null && adjustment.destination() != null);
        })).toList();
        for (var node : original) {
            var entry = (ObjectNode) node;
            var originalKey = entryKey(entry);
            var adjustment = adjustments.get(originalKey);
            if (adjustment != null && adjustment.removed()) continue;
            String assigned = adjustment != null && adjustment.destination() != null ? adjustment.destination() : originalKey.categoryId();
            String destination = destinations.getOrDefault(assigned, assigned);
            if (!destination.equals(originalKey.categoryId())) {
                entry.put("categoryId", destination);
                boolean manual = adjustment != null && adjustment.added();
                if (entry.path("team").isIntegralNumber() && (!manual || !destination.equals(assigned))) {
                    entry.put("team", (manual ? assigned : originalKey.categoryId()) + ":" + originalKey.teamId());
                }
            }
            if (adjustment != null && adjustment.name() != null) {
                entry.put("name", adjustment.name());
                entry.put("club", adjustment.club());
            }
            var effectiveKey = entryKey(entry);
            origins.computeIfAbsent(effectiveKey, key -> new ArrayList<>()).add(originalKey);
            if (seen.add(effectiveKey)) entries.add(entry);
        }
        if (merges.isEmpty() && adjustments.isEmpty()) {
            return new Catalog(version, document, statistics == null ? json.valueToTree(ClubStatistics.calculate(document)) : statistics, origins);
        }
        document.set("registrations", entries);
        String adjustmentVersion = DigestUtils.md5DigestAsHex(json.writeValueAsString(List.of(merges, List.copyOf(adjustments.values())))
            .getBytes(StandardCharsets.UTF_8));
        return new Catalog(version + "-" + adjustmentVersion, document, json.valueToTree(ClubStatistics.calculate(document, true)), origins);
    }

    static EntryKey entryKey(JsonNode entry) {
        return new EntryKey(entry.path("categoryId").asText(), entry.path("athleteId").asText(), entry.path("team").asText(""));
    }

    void moveAthlete(List<EntryKey> origins, String destination) {
        for (var key : origins) {
            jdbc.sql("""
                insert into victorycup_athlete_adjustments (category_id, athlete_id, team_id, destination_id)
                values (:category, :athlete, :team, :destination) as incoming
                on duplicate key update destination_id = incoming.destination_id
                """).param("category", key.categoryId()).param("athlete", key.athleteId()).param("team", key.teamId())
                .param("destination", destination).update();
        }
    }

    void editAthlete(List<EntryKey> origins, String name, String club) {
        for (var key : origins) {
            jdbc.sql("""
                insert into victorycup_athlete_adjustments (category_id, athlete_id, team_id, name, club)
                values (:category, :athlete, :team, :name, :club) as incoming
                on duplicate key update name = incoming.name, club = incoming.club
                """).param("category", key.categoryId()).param("athlete", key.athleteId()).param("team", key.teamId())
                .param("name", name).param("club", club).update();
        }
    }

    void removeAthlete(List<EntryKey> origins) {
        for (var key : origins) {
            jdbc.sql("""
                insert into victorycup_athlete_adjustments (category_id, athlete_id, team_id, removed)
                values (:category, :athlete, :team, true) as incoming
                on duplicate key update removed = incoming.removed
                """).param("category", key.categoryId()).param("athlete", key.athleteId()).param("team", key.teamId()).update();
        }
    }

    void addAthlete(EntryKey key, String name, String club) {
        // O origine distinctă păstrează înscrierile mutate anterior din categoria în care adăugăm acum.
        String origin = "add_" + java.util.UUID.randomUUID().toString().replace("-", "");
        jdbc.sql("""
            insert into victorycup_athlete_adjustments (category_id, athlete_id, team_id, destination_id, name, club, added, removed)
            values (:category, :athlete, :team, :destination, :name, :club, true, false)
            """).param("category", origin).param("destination", key.categoryId()).param("athlete", key.athleteId()).param("team", key.teamId())
            .param("name", name).param("club", club).update();
    }

    private ImportedCatalog importedCatalog(boolean lock) {
        return jdbc.sql("select revision, document, statistics from victorycup_registrations where id = 1" + (lock ? " for update" : ""))
            .query((rs, row) -> new ImportedCatalog(rs.getLong(1), json.readTree(rs.getString(2)),
                rs.getString(3) == null ? null : json.readTree(rs.getString(3)))).single();
    }

    @Transactional
    void update(JsonNode data) {
        if (source.isPresent()) throw new ResponseStatusException(HttpStatus.CONFLICT, "Înscrierile sunt administrate în tabelele sursă.");
        var current = importedCatalog(true);
        if (current.document().equals(data)) return;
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
        boolean exists = source.map(live -> live.containsCategory(id)).orElseGet(() -> id.matches("[A-Za-z0-9_-]{1,40}") && jdbc.sql("""
            select exists (
              select 1 from victorycup_registrations
              where id = 1 and json_contains(document, json_object('id', :category), '$.categories')
            )
            """).param("category", id).query(Boolean.class).single());
        if (!exists) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Categoria nu există.");
    }

}
