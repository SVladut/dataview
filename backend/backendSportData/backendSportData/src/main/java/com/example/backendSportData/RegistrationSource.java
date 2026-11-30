package com.example.backendSportData;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Set;
import java.util.TreeMap;
import java.util.regex.Pattern;

@Service
@ConditionalOnProperty(name = "victorycup.sync-registrations", havingValue = "true")
class RegistrationSource {
    private static final Pattern CATEGORY = Pattern.compile("[MF](?:KAT(?:OPEN)?|KU(?:OPEN)?|MM|T|KTEAM)[0-9]+");
    private record Member(String category, long sourceId, String name, String club, String age, String gender, int position) {}
    private record Entry(String athlete, String category, Long team) {}
    private record Fee(String name, String kind, BigDecimal amount) {}

    private final JdbcClient jdbc;
    private final JsonMapper json;
    private final Registrations registrations;

    RegistrationSource(JdbcClient jdbc, JsonMapper json, Registrations registrations) {
        this.jdbc = jdbc;
        this.json = json;
        this.registrations = registrations;
    }

    @Transactional(isolation = Isolation.REPEATABLE_READ)
    @Scheduled(initialDelay = 5000, fixedDelay = 20000)
    public void refresh() {
        registrations.catalog(true);
        var schemas = new TreeMap<String, Set<String>>();
        jdbc.sql("""
            select table_name, column_name from information_schema.columns where table_schema = database()
            """).query((rs, row) -> List.of(rs.getString(1), rs.getString(2))).list().forEach(column ->
            schemas.computeIfAbsent(column.get(0), ignored -> new HashSet<>()).add(column.get(1)));
        var catalog = json.createObjectNode();
        catalog.put("competition", "VictoryCup — Ediția de iarnă");
        catalog.put("updatedAt", Instant.now().toString());
        catalog.put("detailsPublished", true);
        var categories = catalog.putArray("categories");
        var selections = new ArrayList<String>();
        for (var table : schemas.keySet()) {
            if (!CATEGORY.matcher(table).matches()) continue;
            boolean team = table.contains("KTEAM");
            var category = categories.addObject().put("id", table).put("name", table)
                .put("kind", team ? "team" : "individual");
            if (team) category.put("discipline", "Kata pe echipe");
            else if (table.contains("KAT")) category.put("discipline", "Kata");
            else if (table.contains("KU")) category.put("discipline", "Kumite");
            if (team) {
                for (int member = 1; member <= 3; member++) selections.add(select(table, "nume" + member, "varsta" + member, member));
            } else selections.add(select(table, "nume", "varsta", 0));
        }
        if (selections.isEmpty()) throw new IllegalStateException("Nu au fost găsite tabelele VictoryCup pentru înscrieri.");

        var members = jdbc.sql(String.join(" union all ", selections) + " order by category, source_id, slot_number")
            .query((rs, row) -> new Member(rs.getString(1), rs.getLong(2), clean(rs.getString(3)), clean(rs.getString(4)),
                clean(rs.getString(5)), clean(rs.getString(6)), rs.getInt(7))).list();
        var athletes = catalog.putArray("athletes");
        var entries = catalog.putArray("registrations");
        var identities = new HashSet<String>();
        var registered = new HashSet<Entry>();
        for (var member : members) {
            if (member.name().isEmpty()) {
                if (member.position() > 0) continue;
                throw new IllegalStateException("Există un sportiv fără nume în " + member.category());
            }
            var athlete = identity(member);
            if (identities.add(athlete)) athletes.addObject().put("id", athlete).put("name", member.name()).put("club", member.club());
            Long team = member.position() == 0 ? null : member.sourceId();
            if (!registered.add(new Entry(athlete, member.category(), team))) continue;
            var entry = entries.addObject().put("athleteId", athlete).put("categoryId", member.category());
            if (team != null) entry.put("team", team);
        }
        if (schemas.containsKey("plati") && schemas.containsKey("plati_echipe")) addPayments(catalog);
        registrations.update(catalog, true);
    }

    private static String select(String table, String name, String age, int position) {
        // Table names are restricted by CATEGORY and all other identifiers are constants.
        return "select '%s' as category, id as source_id, %s, club_sportiv, %s, sex, %d as slot_number from `%s`"
            .formatted(table, name, age, position, table);
    }

    private void addPayments(ObjectNode catalog) {
        var payments = new LinkedHashMap<String, ObjectNode>();
        var clubs = catalog.putObject("billing").put("source", "database").put("currency", "RON").putArray("clubs");
        var fees = jdbc.sql("""
            select nume_club, coalesce(sum(suma), 0) as amount, 'individualMinor' as kind from plati group by nume_club
            union all
            select nume_club, coalesce(sum(suma), 0) as amount, 'teamMinor' as kind from plati_echipe group by nume_club
            order by nume_club, kind
            """).query((rs, row) -> new Fee(clean(rs.getString(1)), rs.getString(3), rs.getBigDecimal(2))).list();
        for (var fee : fees) {
            var club = payments.computeIfAbsent(ClubStatistics.key(fee.name()),
                key -> clubs.addObject().put("name", fee.name()).put("individualMinor", 0).put("teamMinor", 0));
            club.put(fee.kind(), Math.addExact(club.path(fee.kind()).asLong(), fee.amount().movePointRight(2).longValueExact()));
        }
        payments.values().forEach(club ->
            club.put("totalMinor", Math.addExact(club.path("individualMinor").asLong(), club.path("teamMinor").asLong())));
    }

    private String identity(Member member) {
        var fields = List.of(member.name(), member.club(), member.age(), member.gender()).stream().map(ClubStatistics::key).toList();
        try {
            var hash = MessageDigest.getInstance("SHA-256").digest(json.writeValueAsString(fields).getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hash, 0, 12);
        } catch (NoSuchAlgorithmException error) {
            throw new IllegalStateException(error);
        }
    }

    private static String clean(String value) {
        return value == null ? "" : value.replaceAll("(?U)\\s+", " ").strip();
    }
}
