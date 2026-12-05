package com.example.backendSportData;

import com.fasterxml.jackson.annotation.JsonInclude;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;
import tools.jackson.databind.node.ArrayNode;

import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

@Service
class Categories {
    record MergeRequest(String sourceId, String destinationId, Long sourceRevision, Long destinationRevision, String catalogTag) {}
    record RosterRef(String categoryId, Long revision, String groupId, Long groupRevision) {}
    record AthleteChange(RosterRef source, RosterRef destination, String athleteId, String teamId, String catalogTag,
                         String name, String club, JsonNode sourceDraw, JsonNode destinationDraw, boolean remove) {}
    record AthleteAddition(RosterRef destination, String athleteId, String teamId, String catalogTag,
                           String name, String club, JsonNode destinationDraw) {}
    record PublishedDraw(String categoryId, String categoryName,
                         @JsonInclude(JsonInclude.Include.NON_NULL) String parentCategoryId,
                         @JsonInclude(JsonInclude.Include.NON_NULL) JsonNode slots) {}
    record ExportDraw(String id, String parentId, JsonNode document) {}
    record ExportSnapshot(Registrations.Catalog catalog, List<ExportDraw> states) {}
    record TimetableProgress(String categoryId, String status) {}
    record Review(long revision, List<Standings.Placement> placements, boolean confirmed) {}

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
        if (Diplomas.RANKING_CATEGORIES.stream().anyMatch(id::equalsIgnoreCase)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Categoria nu există.");
        }
        return jdbc.sql("select revision, document, parent_category_id from victorycup_category_state where category_id = :id" + (lock ? " for share" : ""))
            .param("id", id)
            .query((rs, row) -> new Snapshot(rs.getLong(1), json.readTree(rs.getString(2)), rs.getString(3)))
            .optional().orElseGet(() -> {
                registrations.requireCategory(id);
                return new Snapshot(0, emptyDocument());
            });
    }

    private ObjectNode emptyDocument() {
        var empty = json.createObjectNode();
        empty.putObject("scores");
        return empty;
    }

    List<PublishedDraw> publishedDraws(boolean withRosters) {
        return jdbc.sql("""
            select category_id, coalesce(document->>'$.draw.categoryName', document->>'$.course.categoryName'),
                   parent_category_id,
                   case when :withRosters then coalesce(document->'$.draw.state.slots', document->'$.course.athletes') end
            from victorycup_category_state
            where json_type(json_extract(document, '$.draw')) = 'OBJECT'
               or (:withRosters and parent_category_id is not null and json_type(document->'$.course') = 'OBJECT')
            order by category_id
            """).param("withRosters", withRosters).query((rs, row) -> {
                var slots = rs.getString(4);
                return new PublishedDraw(rs.getString(1), rs.getString(2), rs.getString(3),
                    slots == null ? null : json.readTree(slots));
            }).list();
    }

    JsonNode publishedGroups() {
        var groups = json.createArrayNode();
        jdbc.sql("""
            select category_id, parent_category_id,
                   coalesce(document->>'$.draw.categoryName', document->>'$.course.categoryName'),
                   coalesce(document->'$.draw.state.slots', document->'$.course.athletes')
            from victorycup_category_state
            where parent_category_id is not null
              and (json_type(document->'$.draw') = 'OBJECT' or json_type(document->'$.course') = 'OBJECT')
            order by category_id
            """).query((rs, row) -> {
                var group = json.createObjectNode().put("categoryId", rs.getString(1))
                    .put("parentCategoryId", rs.getString(2)).put("categoryName", rs.getString(3));
                group.set("slots", json.readTree(rs.getString(4)));
                return group;
            }).list().forEach(groups::add);
        return groups;
    }

    List<TimetableProgress> timetableProgress() {
        return jdbc.sql("""
            select s.category_id, case
                when d.printed then 'printed'
                when d.id is not null then 'awaiting-print'
                when s.document->>'$.resultReview' = 'pending' then 'review-required'
                else 'started'
            end as status
            from victorycup_category_state s
            left join victorycup_diplomas d on d.active_category = s.category_id and d.category_id not in (:rankingCategories)
            where d.id is not null or s.document->>'$.resultReview' = 'pending'
               or json_length(s.document->'$.draw.results') > 0
               or json_length(s.document->'$.draw.openKata.quarters') > 0
               or json_length(s.document->'$.draw.openKata.semis') > 0
               or json_contains(json_extract(s.document, '$.course.runs.*.finished'), 'true')
            """).param("rankingCategories", Diplomas.RANKING_CATEGORIES).query(TimetableProgress.class).list();
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    MedalRankings.Report medalRankings() {
        var completed = jdbc.sql("""
            select s.category_id, s.parent_category_id, s.document
            from victorycup_diplomas d
            join victorycup_category_state s on s.category_id = d.active_category
            where s.category_id not in (:rankingCategories)
            order by s.category_id
            """).param("rankingCategories", Diplomas.RANKING_CATEGORIES).query((rs, row) ->
            new ExportDraw(rs.getString(1), rs.getString(2), json.readTree(rs.getString(3)))).list();
        return MedalRankings.from(registrations.catalog(true).document(), completed);
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    ExportSnapshot dataForExport() {
        var catalog = registrations.catalog();
        var states = jdbc.sql("""
            select category_id, parent_category_id, document
            from victorycup_category_state
            where json_type(document->'$.draw') = 'OBJECT' or json_type(document->'$.course') = 'OBJECT'
            order by category_id
            """).query((rs, row) ->
            new ExportDraw(rs.getString(1), rs.getString(2), json.readTree(rs.getString(3)))).list();
        return new ExportSnapshot(catalog, states);
    }

    @Transactional
    Snapshot write(String id, Snapshot input) {
        return write(id, input, false);
    }

    @Transactional
    Snapshot writeForReview(String id, Snapshot input) {
        return write(id, input, false, true);
    }

    Review review(String id) {
        var saved = read(id);
        boolean confirmed = ResultReview.confirmed(saved.document());
        var podium = Standings.podium(id, saved.document());
        if (podium == null || (!confirmed && !ResultReview.deferred(saved.document()))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Categoria nu are rezultate gata de verificare.");
        }
        return new Review(saved.revision(), podium.placements(), confirmed);
    }

    @Transactional
    JsonNode confirmResults(String id, long revision) {
        var saved = lock(id);
        if (ResultReview.confirmed(saved.document())) return null;
        checkRevision(saved, revision);
        var confirmed = ResultReview.confirm(saved.document());
        var result = Standings.from(id, confirmed);
        if (result == null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Categoria nu are rezultate gata de verificare.");
        }
        store(id, saved, confirmed, result);
        return confirmed;
    }

    @Transactional
    Snapshot redraw(String id, long revision, JsonNode draw) {
        freshRoster(id, draw);
        return write(id, new Snapshot(revision, drawDocument(draw)), true);
    }

    @Transactional
    Snapshot split(String id, long revision, String catalogTag, List<JsonNode> draws, List<JsonNode> courses) {
        boolean timed = Standings.isCourseCategory(id);
        var entries = timed ? courses : draws;
        if (entries == null || entries.size() < 2 || revision < 0 || (timed ? draws != null : courses != null)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Alege cel puțin două grupe cu formatul categoriei.");
        }
        var saved = lock(id);
        checkRevision(saved, revision);
        requireActive(saved);
        if (saved.parentCategoryId() != null || saved.document().has("groups")) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Categoria este deja împărțită sau face parte dintr-o împărțire.");
        }
        requireUnplayed(id, saved);

        var live = registrations.catalog();
        if (!live.etag("registrations").equals(catalogTag)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Înscrierile s-au actualizat. Redeschide dialogul pentru a vedea lista la zi.");
        }
        var catalog = live.document();
        var sourceIds = new HashSet<String>();
        catalog.path("categories").forEach(category -> sourceIds.add(category.path("id").asText()));
        Set<String> expected = participantIds(catalog, id);
        if (entries.size() > expected.size()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Numărul de grupe depășește numărul de participanți.");
        }

        var parent = json.createObjectNode();
        parent.putObject("scores");
        parent.put("splitBaseRevision", saved.revision());
        var groups = parent.putArray("groups");
        var drawIds = new HashSet<String>();
        var assigned = new HashSet<String>();
        for (int index = 0; index < entries.size(); index++) {
            String code = id + suffix(index);
            if (!code.matches("[A-Za-z0-9_-]{1,40}") || sourceIds.contains(code)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Codul " + code + " nu este disponibil pentru o subgrupă.");
            }
            var entry = entries.get(index);
            var roster = timed ? freshCourseRoster(code, entry) : freshRoster(code, entry);
            if ((!timed && !drawIds.add(entry.path("drawId").asText())) || roster.size() < expected.size() / entries.size()
                || roster.size() > (expected.size() + entries.size() - 1) / entries.size()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Grupele trebuie să fie echilibrate și să aibă liste distincte.");
            }
            for (String entrantId : roster.keySet()) {
                if (!expected.contains(entrantId) || !assigned.add(entrantId)) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "Înscrierile s-au schimbat sau un participant apare în mai multe grupe.");
                }
            }
            groups.addObject().put("categoryId", code).put("categoryName", entry.path("categoryName").asText())
                .put("participantCount", roster.size());
            String document = serialize(timed ? courseDocument(entry) : drawDocument(entry));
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
    void merge(MergeRequest request) {
        String sourceId = request.sourceId();
        String destinationId = request.destinationId();
        if (sourceId == null || destinationId == null || sourceId.equalsIgnoreCase(destinationId)
            || request.sourceRevision() == null || request.destinationRevision() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Alege o categorie sursă și o categorie destinație diferite.");
        }
        boolean sourceFirst = sourceId.compareTo(destinationId) < 0;
        var first = lock(sourceFirst ? sourceId : destinationId);
        var second = lock(sourceFirst ? destinationId : sourceId);
        var source = sourceFirst ? first : second;
        var destination = sourceFirst ? second : first;
        checkRevision(source, request.sourceRevision());
        checkRevision(destination, request.destinationRevision());
        requireActive(source);
        requireActive(destination);
        if (source.parentCategoryId() != null || destination.parentCategoryId() != null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Comasarea folosește codurile categoriilor principale.");
        }
        requireUnplayed(sourceId, source);
        requireUnplayed(destinationId, destination);

        var catalog = registrations.catalog();
        if (!catalog.etag("registrations").equals(request.catalogTag())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Înscrierile s-au actualizat. Verifică din nou comasarea.");
        }
        if (!format(catalog.document(), sourceId).equals(format(catalog.document(), destinationId))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Categoriile trebuie să aibă același format de concurs.");
        }
        if (participantIds(catalog.document(), sourceId).isEmpty()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Categoria sursă nu are participanți de mutat.");
        }
        var sourceGroups = source.document().has("groups") ? lockGroups(sourceId) : List.<String>of();
        var destinationGroups = destination.document().has("groups") ? lockGroups(destinationId) : List.<String>of();
        for (String child : sourceGroups) requireUnplayed(child, read(child, true));
        for (String child : destinationGroups) requireUnplayed(child, read(child, true));
        withdrawGroups(sourceGroups);
        withdrawGroups(destinationGroups);
        save(sourceId, source, emptyDocument().put("mergedInto", destinationId));
        save(destinationId, destination, emptyDocument().put("mergePending", true));
    }

    private static void requireActive(Snapshot snapshot) {
        if (snapshot.document().has("mergedInto")) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Categoria a fost deja comasată.");
        }
    }

    @Transactional
    void adjustAthlete(AthleteChange change) {
        var from = change.source();
        var to = change.destination();
        if (from == null || from.categoryId() == null || from.revision() == null || change.athleteId() == null
            || (change.remove() && to != null)
            || (to != null && (to.categoryId() == null || to.revision() == null || playedCode(from).equalsIgnoreCase(playedCode(to))))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Alege sportivul și categoria corectă.");
        }
        String fromId = from.categoryId();
        String toId = to == null ? fromId : to.categoryId();
        boolean sourceFirst = fromId.compareTo(toId) <= 0;
        var first = lock(sourceFirst ? fromId : toId);
        var second = fromId.equals(toId) ? first : lock(sourceFirst ? toId : fromId);
        var source = sourceFirst ? first : second;
        var destination = sourceFirst ? second : first;
        var sourceGroup = requireRoster(from, source);
        var destinationGroup = to == null ? null : requireRoster(to, destination);
        var catalog = registrations.catalog();
        if (!catalog.etag("registrations").equals(change.catalogTag())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Înscrierile s-au actualizat. Redeschide lista sportivilor.");
        }
        var key = new Registrations.EntryKey(fromId, change.athleteId(), change.teamId() == null ? "" : change.teamId());
        var origins = catalog.origins().get(key);
        if (change.remove()) {
            removeAthlete(change, source, sourceGroup, catalog, key, origins);
            return;
        }
        if (origins == null) throw new ResponseStatusException(HttpStatus.CONFLICT, "Sportivul nu mai este înscris în această categorie.");
        var person = catalog.document().path("athletes").valueStream().filter(athlete -> key.athleteId().equals(athlete.path("id").asText()))
            .findFirst().orElseThrow();
        var entry = catalog.document().path("registrations").valueStream().filter(row -> Registrations.entryKey(row).equals(key)).findFirst().orElseThrow();
        String name = entry.path("name").asText(person.path("name").asText());
        String club = entry.path("club").asText(person.path("club").asText(""));

        if (to == null) {
            String editedName = change.name() == null ? "" : change.name().strip();
            String editedClub = change.club() == null ? "" : change.club().strip();
            if (editedName.isEmpty() || editedName.length() > 240 || editedClub.length() > 240) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Completează un nume valid și verifică lungimea câmpurilor.");
            }
            if (editedName.equals(name) && editedClub.equals(club)) return;
            if (sourceGroup == null) {
                save(fromId, source, emptyDocument().put("mergePending", true));
            } else {
                editGroupMember(from.groupId(), sourceGroup, key, name, club, editedName, editedClub);
                save(fromId, source, groupParent(source).put("splitBaseRevision", -1));
            }
            registrations.editAthlete(origins, editedName, editedClub);
            return;
        }
        var document = catalog.document();
        if (!key.teamId().isEmpty() || format(document, fromId).equals("team") || !format(document, fromId).equals(format(document, toId))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Mutarea individuală necesită două categorii individuale cu același format.");
        }
        if (!fromId.equals(toId) && catalog.origins().containsKey(new Registrations.EntryKey(toId, key.athleteId(), ""))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Sportivul este deja înscris în categoria destinație.");
        }
        var sourceParent = sourceGroup == null ? emptyDocument().put("mergePending", true) : groupParent(source);
        var destinationParent = fromId.equals(toId) ? sourceParent
            : destinationGroup == null ? emptyDocument().put("mergePending", true) : groupParent(destination);
        if (sourceGroup != null) {
            var remaining = groupRoster(sourceGroup);
            if (remaining.remove(key.athleteId()) == null) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Sportivul nu mai este repartizat în grupa sursă.");
            }
            replaceGroupRoster(from.groupId(), sourceGroup, remaining, change.sourceDraw(), sourceParent);
        }
        if (destinationGroup != null) {
            var entrants = groupRoster(destinationGroup);
            var added = json.createObjectNode().put("id", key.athleteId()).put("name", name).put("club", club);
            if (!Standings.isCourseCategory(toId)) added.putArray("members");
            if (entrants.putIfAbsent(key.athleteId(), added) != null) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Sportivul este deja repartizat în grupa destinație.");
            }
            replaceGroupRoster(to.groupId(), destinationGroup, entrants, change.destinationDraw(), destinationParent);
        }
        if (!fromId.equals(toId)) {
            if (sourceGroup != null) sourceParent.put("splitBaseRevision", -1);
            if (destinationGroup != null) destinationParent.put("splitBaseRevision", -1);
        }
        save(fromId, source, activeGroupDocument(sourceParent));
        if (!fromId.equals(toId)) {
            save(toId, destination, activeGroupDocument(destinationParent));
            registrations.moveAthlete(origins, toId);
        }
    }

    @Transactional
    void addAthlete(AthleteAddition addition) {
        var ref = addition.destination();
        String athleteId = addition.athleteId();
        if (ref == null || ref.categoryId() == null || ref.revision() == null || athleteId == null
            || athleteId.isBlank() || athleteId.length() > 128) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Alege sportivul și categoria corectă.");
        }
        var saved = lock(ref.categoryId());
        var group = requireRoster(ref, saved);
        var catalog = registrations.catalog();
        if (!catalog.etag("registrations").equals(addition.catalogTag())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Înscrierile s-au actualizat. Redeschide adăugarea sportivului.");
        }
        String name = addition.name() == null ? "" : addition.name().strip();
        String club = addition.club() == null ? "" : addition.club().strip();
        var person = catalog.document().path("athletes").valueStream()
            .filter(row -> athleteId.equals(row.path("id").asText())).findFirst();
        if (person.isPresent()) {
            name = person.get().path("name").asText();
            club = person.get().path("club").asText("");
        } else if (!athleteId.matches("manual-[0-9a-f-]{36}")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Identificatorul noului sportiv este invalid.");
        }
        if (name.isBlank() || name.length() > 240 || club.length() > 240) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Completează un nume valid și verifică lungimea câmpurilor.");
        }
        String team = addition.teamId() == null ? "" : addition.teamId();
        boolean teamCategory = format(catalog.document(), ref.categoryId()).equals("team");
        if (teamCategory != !team.isEmpty() || (!team.isEmpty() && !team.matches("(?:[A-Za-z0-9_-]{1,40}:)?[1-9][0-9]{0,14}"))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Alege echipa sportivului pentru această categorie.");
        }
        var key = new Registrations.EntryKey(ref.categoryId(), athleteId, team);
        boolean registered = catalog.origins().containsKey(key);
        if (registered && group == null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Sportivul este deja înscris în această categorie și echipă.");
        }
        if (group != null) {
            for (var row : saved.document().path("groups")) {
                String siblingId = row.path("categoryId").asText();
                var sibling = siblingId.equals(ref.groupId()) ? group : read(siblingId, true);
                var roster = groupRoster(sibling);
                if ((!teamCategory && roster.containsKey(athleteId)) || (teamCategory && roster.containsKey(team)
                    && (!siblingId.equals(ref.groupId()) || registered))) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "Sportivul sau echipa este deja repartizat(ă) într-o grupă. Folosește mutarea pentru transfer.");
                }
            }
        }
        // Păstrează corecțiile înscrierii atunci când repartizezi un sportiv deja înscris, dar încă fără grupă.
        if (registered) {
            var entry = catalog.document().path("registrations").valueStream().filter(row -> Registrations.entryKey(row).equals(key)).findFirst().orElseThrow();
            name = entry.path("name").asText(name);
            club = entry.path("club").asText(club);
        }
        var parent = group == null ? emptyDocument().put("mergePending", true) : groupParent(saved).put("splitBaseRevision", -1);
        if (group != null) {
            var entrants = addRosterMember(groupRoster(group), key, name, club, Standings.isCourseCategory(ref.categoryId()));
            archive(ref.groupId());
            replaceGroupRoster(ref.groupId(), group, entrants, addition.destinationDraw(), parent);
        } else if (saved.document().path("draw").isObject()) {
            validateAddedDraw(ref.categoryId(), catalog.document(), key, name, club, saved.document().path("draw"), addition.destinationDraw());
            parent = (ObjectNode) drawDocument(addition.destinationDraw());
        } else if (saved.document().path("course").isObject()) {
            var course = (ObjectNode) saved.document().path("course").deepCopy();
            var athletes = course.putArray("athletes");
            var people = catalog.document().path("athletes").valueStream().collect(java.util.stream.Collectors.toMap(row -> row.path("id").asText(), row -> row));
            for (var entry : catalog.document().path("registrations")) {
                if (!ref.categoryId().equals(entry.path("categoryId").asText())) continue;
                var existing = people.get(entry.path("athleteId").asText());
                athletes.addObject().put("id", existing.path("id").asText())
                    .put("name", entry.path("name").asText(existing.path("name").asText()))
                    .put("club", entry.path("club").asText(existing.path("club").asText("")));
            }
            athletes.addObject().put("id", athleteId).put("name", name).put("club", club);
            parent = (ObjectNode) courseDocument(course);
        }
        archive(ref.categoryId());
        save(ref.categoryId(), saved, parent);
        if (!registered) registrations.addAthlete(key, name, club);
    }

    private static void validateAddedDraw(String id, JsonNode catalog, Registrations.EntryKey key, String name, String club,
                                         JsonNode previous, JsonNode draw) {
        var proposed = freshRoster(id, draw);
        if (previous.path("drawId").equals(draw.path("drawId")) || !previous.path("categoryName").equals(draw.path("categoryName"))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Este necesară o tragere nouă pentru aceeași categorie.");
        }
        var people = new HashMap<String, JsonNode>();
        catalog.path("athletes").forEach(person -> people.put(person.path("id").asText(), person));
        var expected = new HashMap<String, Map<List<String>, Integer>>();
        boolean team = !key.teamId().isEmpty();
        for (var entry : catalog.path("registrations")) {
            if (!id.equals(entry.path("categoryId").asText())) continue;
            var person = people.get(entry.path("athleteId").asText());
            String entrantId = team ? entry.path("team").asText() : entry.path("athleteId").asText();
            var member = List.of(entry.path("name").asText(person.path("name").asText()), entry.path("club").asText(person.path("club").asText("")));
            expected.computeIfAbsent(entrantId, ignored -> new HashMap<>()).merge(member, 1, Integer::sum);
        }
        expected.computeIfAbsent(team ? key.teamId() : key.athleteId(), ignored -> new HashMap<>()).merge(List.of(name, club), 1, Integer::sum);
        var actual = new HashMap<String, Map<List<String>, Integer>>();
        for (var entrant : proposed.values()) {
            var members = new HashMap<List<String>, Integer>();
            if (!team) {
                if (!entrant.path("members").isEmpty()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Componența categoriei este invalidă.");
                members.put(List.of(entrant.path("name").asText(), entrant.path("club").asText()), 1);
            } else {
                for (int i = 0; i < entrant.path("members").size(); i++) {
                    members.merge(List.of(entrant.path("members").path(i).asText(), entrant.path("memberClubs").path(i).asText(entrant.path("club").asText())), 1, Integer::sum);
                }
            }
            actual.put(entrant.path("id").asText(), members);
        }
        if (!expected.equals(actual)) throw new ResponseStatusException(HttpStatus.CONFLICT, "Tragerea trebuie să includă toți sportivii înscriși și sportivul adăugat.");
    }

    static Map<String, JsonNode> addRosterMember(Map<String, JsonNode> roster, Registrations.EntryKey key, String name, String club, boolean course) {
        var entrants = new LinkedHashMap<>(roster);
        var mapper = new JsonMapper();
        if (key.teamId().isEmpty()) {
            var person = mapper.createObjectNode().put("id", key.athleteId()).put("name", name).put("club", club);
            if (!course) person.putArray("members");
            if (entrants.putIfAbsent(key.athleteId(), person) != null) throw new ResponseStatusException(HttpStatus.CONFLICT, "Sportivul este deja în grupă.");
        } else {
            var original = entrants.get(key.teamId());
            var team = original instanceof ObjectNode object ? object.deepCopy()
                : mapper.createObjectNode().put("id", key.teamId()).put("name", (club.isBlank() ? "Club neprecizat" : club) + " " + key.teamId()).put("club", club);
            var members = team.path("members").isArray() ? (ArrayNode) team.path("members") : team.putArray("members");
            var clubs = team.path("memberClubs").isArray() ? (ArrayNode) team.path("memberClubs") : team.putArray("memberClubs");
            while (clubs.size() < members.size()) clubs.add(team.path("club").asText(""));
            if (members.size() >= 10) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Echipa are deja numărul maxim de membri.");
            members.add(name); clubs.add(club);
            entrants.put(key.teamId(), team);
        }
        return entrants;
    }

    private void removeAthlete(AthleteChange change, Snapshot source, Snapshot group, Registrations.Catalog catalog,
                               Registrations.EntryKey key, List<Registrations.EntryKey> origins) {
        String id = change.source().categoryId();
        if (origins == null && group == null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Sportivul nu mai este înscris în această categorie.");
        }
        var parent = group == null ? emptyDocument().put("mergePending", true) : groupParent(source).put("splitBaseRevision", -1);
        if (group != null) {
            String name = change.name();
            String club = change.club();
            if (origins != null) {
                var person = catalog.document().path("athletes").valueStream()
                    .filter(row -> key.athleteId().equals(row.path("id").asText())).findFirst().orElseThrow();
                var entry = catalog.document().path("registrations").valueStream()
                    .filter(row -> Registrations.entryKey(row).equals(key)).findFirst().orElseThrow();
                name = entry.path("name").asText(person.path("name").asText());
                club = entry.path("club").asText(person.path("club").asText(""));
            } else if (!key.teamId().isEmpty()) {
                // Un membru șters manual din sursă are identitatea de rezervă publicată de subgroupCategory.
                JsonNode identity;
                try { identity = json.readTree(key.athleteId()); }
                catch (RuntimeException error) { throw missingMember(); }
                if (!identity.isArray() || identity.size() != 5 || !id.equals(identity.path(0).asText())
                    || !key.teamId().equals(identity.path(1).asText()) || !identity.path(4).isIntegralNumber()) throw missingMember();
                name = identity.path(2).asText();
                club = identity.path(3).asText();
                var member = groupRoster(group).get(key.teamId());
                int index = identity.path(4).asInt(-1);
                if (member == null || index < 0 || !name.equals(member.path("members").path(index).asText())
                    || !club.equals(member.path("memberClubs").path(index).asText(member.path("club").asText()))) throw missingMember();
            }
            var remaining = removeRosterMember(groupRoster(group), key, name, club);
            if (!remaining.isEmpty()) archive(change.source().groupId());
            replaceGroupRoster(change.source().groupId(), group, remaining, change.sourceDraw(), parent);
        }
        archive(id);
        save(id, source, activeGroupDocument(parent));
        if (origins != null) registrations.removeAthlete(origins);
    }

    static Map<String, JsonNode> removeRosterMember(Map<String, JsonNode> roster, Registrations.EntryKey key, String name, String club) {
        var remaining = new LinkedHashMap<>(roster);
        if (key.teamId().isEmpty()) {
            if (remaining.remove(key.athleteId()) == null) throw missingMember();
            return remaining;
        }
        if (!(remaining.get(key.teamId()) instanceof ObjectNode original)) throw missingMember();
        var entrant = original.deepCopy();
        var members = (ArrayNode) entrant.path("members");
        var clubs = entrant.path("memberClubs").isArray() ? (ArrayNode) entrant.path("memberClubs") : entrant.putArray("memberClubs");
        while (clubs.size() < members.size()) clubs.add(entrant.path("club").asText(""));
        for (int index = 0; index < members.size(); index++) {
            if (!members.get(index).asText().equals(name) || !clubs.get(index).asText().equals(club)) continue;
            members.remove(index);
            clubs.remove(index);
            if (members.isEmpty()) remaining.remove(key.teamId());
            else remaining.put(key.teamId(), entrant);
            return remaining;
        }
        throw missingMember();
    }

    private static ResponseStatusException missingMember() {
        return new ResponseStatusException(HttpStatus.CONFLICT, "Sportivul nu mai apare în componența salvată a grupei.");
    }

    private Snapshot requireRoster(RosterRef ref, Snapshot category) {
        requireActive(category);
        checkRevision(category, ref.revision());
        if (category.parentCategoryId() != null || category.document().has("groups") != (ref.groupId() != null)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Alege categoria principală și grupa participantului.");
        }
        if (ref.groupId() == null) {
            requireUnplayed(ref.categoryId(), category);
            return null;
        }
        var group = lock(ref.groupId());
        if (!ref.categoryId().equals(group.parentCategoryId()) || ref.groupRevision() == null
            || !(group.document().path("draw").isObject() || group.document().path("course").isObject())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Grupa selectată nu mai este activă.");
        }
        checkRevision(group, ref.groupRevision());
        requireUnplayed(ref.groupId(), group);
        return group;
    }

    static String playedCode(RosterRef ref) {
        return ref.groupId() == null ? ref.categoryId() : ref.groupId();
    }

    private ObjectNode groupParent(Snapshot parent) {
        var document = (ObjectNode) parent.document().deepCopy();
        if (!document.has("splitBaseRevision")) document.put("splitBaseRevision", parent.revision() - 1);
        return document;
    }

    private ObjectNode activeGroupDocument(ObjectNode parent) {
        if (parent.path("groups").isArray() && parent.path("groups").isEmpty()) return emptyDocument().put("mergePending", true);
        return parent;
    }

    private void replaceGroupRoster(String id, Snapshot group, Map<String, JsonNode> roster, JsonNode draw, ObjectNode parent) {
        var groups = (ArrayNode) parent.path("groups");
        for (int position = 0; position < groups.size(); position++) {
            var row = (ObjectNode) groups.get(position);
            if (!id.equals(row.path("categoryId").asText())) continue;
            if (roster.isEmpty()) {
                if (draw != null && !draw.isNull()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Grupa a rămas fără sportivi.");
                withdrawGroups(List.of(id));
                groups.remove(position);
            } else if (group.document().path("course").isObject()) {
                var course = (ObjectNode) group.document().path("course").deepCopy();
                var athletes = course.putArray("athletes");
                roster.values().forEach(athletes::add);
                save(id, group, courseDocument(course));
                row.put("participantCount", roster.size());
            } else {
                var previous = group.document().path("draw");
                if (!roster.equals(freshRoster(id, draw)) || !previous.path("categoryName").equals(draw.path("categoryName"))
                    || previous.path("drawId").equals(draw.path("drawId"))) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "Noua tragere trebuie să păstreze repartizarea celorlalți sportivi.");
                }
                save(id, group, drawDocument(draw));
                row.put("participantCount", roster.size());
            }
            return;
        }
        throw new ResponseStatusException(HttpStatus.CONFLICT, "Grupa selectată nu mai este activă.");
    }

    private void editGroupMember(String id, Snapshot group, Registrations.EntryKey key, String name, String club,
                                 String editedName, String editedClub) {
        if (group.document().path("course").isObject()) {
            var course = (ObjectNode) group.document().path("course").deepCopy();
            if (courseRoster(course).get(key.athleteId()) instanceof ObjectNode athlete) {
                athlete.put("name", editedName).put("club", editedClub);
                save(id, group, courseDocument(course));
                return;
            }
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Sportivul nu mai apare în componența salvată a grupei.");
        }
        var draw = (ObjectNode) group.document().path("draw").deepCopy();
        boolean team = !key.teamId().isEmpty();
        var slot = roster(draw).get(team ? key.teamId() : key.athleteId());
        if (slot instanceof ObjectNode entrant) {
            if (!team) {
                entrant.put("name", editedName).put("club", editedClub);
                save(id, group, drawDocument(draw));
                return;
            }
            var members = (ArrayNode) entrant.path("members");
            var clubs = entrant.path("memberClubs").isArray() ? (ArrayNode) entrant.path("memberClubs")
                : entrant.putArray("memberClubs");
            while (clubs.size() < members.size()) clubs.add(entrant.path("club").asText(""));
            for (int index = 0; index < members.size(); index++) {
                if (!name.equals(members.get(index).asText()) || !club.equals(clubs.get(index).asText())) continue;
                members.set(index, editedName);
                clubs.set(index, editedClub);
                save(id, group, drawDocument(draw));
                return;
            }
        }
        throw new ResponseStatusException(HttpStatus.CONFLICT, "Sportivul nu mai apare în componența salvată a grupei.");
    }

    private static void requireUnplayed(String id, Snapshot snapshot) {
        var document = snapshot.document();
        var draw = document.path("draw");
        if (!document.path("scores").isEmpty() || !draw.path("state").path("winners").isEmpty()
            || !draw.path("results").isEmpty() || !draw.path("openKata").isEmpty() || !document.path("course").path("runs").isEmpty()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, id + " are deja meciuri sau probe deschise.");
        }
    }

    private static String format(JsonNode catalog, String id) {
        if (Standings.isCourseCategory(id)) return "course";
        boolean team = id.contains("KTEAM") || catalog.path("categories").valueStream().anyMatch(category ->
            id.equals(category.path("id").asText()) && "team".equals(category.path("kind").asText()));
        return team ? "team" : "individual";
    }

    private static Set<String> participantIds(JsonNode catalog, String id) {
        String key = format(catalog, id).equals("team") ? "team" : "athleteId";
        var expected = new HashSet<String>();
        for (var entry : catalog.path("registrations")) {
            if (!id.equals(entry.path("categoryId").asText())) continue;
            String entrantId = entry.path(key).asText("");
            if (entrantId.isBlank()) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Lista participanților din " + id + " nu este completă.");
            }
            expected.add(entrantId);
        }
        return expected;
    }

    @Transactional
    Snapshot cancelSplit(String id, long revision) {
        var saved = lock(id);
        checkRevision(saved, revision);
        if (saved.parentCategoryId() != null || !saved.document().path("groups").isArray()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Categoria nu are o împărțire activă.");
        }
        withdrawGroups(lockGroups(id));
        var previous = jdbc.sql("""
            select document from victorycup_split_history where category_id = :id and revision = :revision
            """).param("id", id).param("revision", saved.document().path("splitBaseRevision").asLong(revision - 1))
            .query((rs, row) -> json.readTree(rs.getString(1))).optional();
        // Împărțirile create înainte de introducerea istoricului nu au o tragere de restaurat.
        return save(id, saved, previous.filter(document -> document.has("scores")).orElseGet(this::emptyDocument));
    }

    private List<String> lockGroups(String id) {
        return jdbc.sql("""
            select category_id from victorycup_category_state
            where parent_category_id = :id
              and (json_type(document->'$.draw') = 'OBJECT' or json_type(document->'$.course') = 'OBJECT')
            order by category_id for update
            """).param("id", id).query(String.class).list();
    }

    private void withdrawGroups(List<String> children) {
        for (String child : children) {
            archive(child);
            jdbc.sql("""
                update victorycup_category_state set revision = revision + 1,
                    document = '{"withdrawn":true}', updated_at = now(3)
                where category_id = :child
                """).param("child", child).update();
            diplomas.synchronize(child, null);
        }
    }

    private void archive(String id) {
        jdbc.sql("""
            insert into victorycup_split_history (category_id, revision, document)
            select category_id, revision, document from victorycup_category_state where category_id = :id
            """).param("id", id).update();
    }

    private Snapshot write(String id, Snapshot input, boolean redraw) {
        return write(id, input, redraw, false);
    }

    private Snapshot write(String id, Snapshot input, boolean redraw, boolean requireReview) {
        if (input.document() == null || !input.document().isObject() || input.document().has("groups")
            || input.document().has("withdrawn") || input.document().has("mergedInto") || input.document().has("mergePending")
            || input.document().has(ResultReview.FIELD) || input.revision() < 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Datele categoriei sunt invalide.");
        }
        var saved = lock(id);
        checkRevision(saved, input.revision());
        requireActive(saved);
        if (saved.document().has("withdrawn")) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Împărțirea a fost anulată. Revino la categoria inițială.");
        }
        if (saved.document().has("groups")) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Categoria a fost împărțită. Deschide o subgrupă.");
        }
        var official = saved.document().path("draw");
        var proposed = input.document().path("draw");
        if (redraw && (!official.isObject() || official.path("drawId").equals(proposed.path("drawId")))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Categoria trebuie să aibă o tragere oficială pentru a o reface.");
        }
        if (!redraw && official.isObject() && !sameDraw(official, proposed)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Tragerea oficială este deja publicată.");
        }
        if (!redraw && official.has("openKata") && !proposed.has("openKata")) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Reîncarcă pagina pentru arbitrajul Kata Open cu note.");
        }
        if (saved.parentCategoryId() != null && !sameGroupRoster(id, saved.document(), input.document())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Componența și denumirea unei subgrupe publicate sunt fixe.");
        }
        if (saved.document().has("mergePending")) {
            var catalog = registrations.catalog().document();
            var entrants = format(catalog, id).equals("course") ? input.document().path("course").path("athletes") : proposed.path("state").path("slots");
            var ids = new HashSet<String>();
            entrants.valueStream().filter(JsonNode::isObject).forEach(entrant -> ids.add(entrant.path("id").asText("")));
            if (ids.isEmpty() || !ids.equals(participantIds(catalog, id))) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Categoria a fost comasată. Reîncarcă pagina pentru lista actualizată.");
            }
        }
        return save(id, saved, input.document(), requireReview);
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
        return save(id, saved, document, false);
    }

    private Snapshot save(String id, Snapshot saved, JsonNode document, boolean requireReview) {
        var awarded = Standings.confirmAwards(id, saved.document(), document);
        var reviewed = ResultReview.onSave(id, saved.document(), awarded, requireReview);
        return store(id, saved, reviewed, ResultReview.deferred(reviewed) ? null : awarded.result());
    }

    private Snapshot store(String id, Snapshot saved, JsonNode document, Standings.Result result) {
        String serialized = serialize(document);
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

    private JsonNode courseDocument(JsonNode course) {
        var document = emptyDocument();
        document.set("course", course);
        document.putNull("draw");
        return document;
    }

    private Map<String, JsonNode> freshCourseRoster(String id, JsonNode course) {
        if (course == null || !course.path("runs").isObject() || !course.path("runs").isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Este necesară o listă de start fără timpi salvați.");
        }
        Standings.from(id, courseDocument(course));
        var roster = courseRoster(course);
        if (roster.isEmpty() || roster.size() != course.path("athletes").size()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Lista de start este incompletă.");
        }
        return roster;
    }

    private static Map<String, JsonNode> courseRoster(JsonNode course) {
        var roster = new LinkedHashMap<String, JsonNode>();
        course.path("athletes").forEach(athlete -> roster.put(athlete.path("id").asText(), athlete));
        return roster;
    }

    private static Map<String, JsonNode> groupRoster(Snapshot group) {
        var document = group.document();
        return document.path("course").isObject() ? courseRoster(document.path("course")) : roster(document.path("draw"));
    }

    private static boolean sameGroupRoster(String id, JsonNode official, JsonNode proposed) {
        if (Standings.isCourseCategory(id)) {
            var before = official.path("course");
            var after = proposed.path("course");
            return before.isObject() && after.isObject() && id.equals(after.path("categoryId").asText())
                && before.path("categoryName").equals(after.path("categoryName")) && before.path("athletes").equals(after.path("athletes"));
        }
        var draw = proposed.path("draw");
        return official.path("draw").path("categoryName").equals(draw.path("categoryName"))
            && id.equals(draw.path("categoryId").asText()) && roster(official.path("draw")).equals(roster(draw))
            && !proposed.path("course").isObject();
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
            || !draw.path("results").isObject() || !draw.path("results").isEmpty() || !draw.path("openKata").isEmpty()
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
