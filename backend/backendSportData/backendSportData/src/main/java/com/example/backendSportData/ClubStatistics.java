package com.example.backendSportData;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;

import java.text.Normalizer;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

final class ClubStatistics {
    record Payment(long individualMinor, long teamMinor, long totalMinor) {}
    record Athlete(String id, List<String> categoryIds) {}
    record Club(String id, String name, List<Athlete> athletes, int athleteCount, int registrationCount, Payment payment) {}
    record Totals(int athleteCount, int registrationCount, int populatedCategoryCount) {}
    record CategoryTotals(int athleteCount, int registrationCount, int teamCount) {}
    record Report(List<Club> clubs, String currency, boolean billingAvailable, Totals totals,
                  Map<String, CategoryTotals> categoryTotals, long totalMinor) {}

    private static final class Roster {
        final String name;
        final Map<String, Set<String>> athletes = new LinkedHashMap<>();
        Payment payment;

        Roster(String name) {
            this.name = name.isBlank() ? "Club neprecizat" : name;
        }
    }

    private static final class CategoryEntries {
        final Set<String> athletes = new HashSet<>();
        final Set<String> teams = new HashSet<>();
        int registrations;
    }

    private ClubStatistics() {}

    static Report calculate(JsonNode catalog) {
        return calculate(catalog, false);
    }

    static Report calculate(JsonNode catalog, boolean adjustedRegistrations) {
        require(catalog.isObject() && catalog.path("categories").isArray() && catalog.path("athletes").isArray()
            && catalog.path("registrations").isArray());
        var updated = catalog.path("updatedAt");
        if (!updated.isNull()) {
            require(updated.isString());
            try {
                OffsetDateTime.parse(updated.asText());
            } catch (DateTimeParseException invalid) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Data actualizării înscrierilor este invalidă.");
            }
        }
        Map<String, String> athletes = new HashMap<>();
        Map<String, CategoryEntries> categories = new LinkedHashMap<>();
        Map<String, Roster> clubs = new LinkedHashMap<>();
        Set<List<String>> entries = new HashSet<>();
        Set<String> registered = new HashSet<>();
        for (var category : catalog.path("categories")) {
            String id = identifier(category);
            require(id.matches("[A-Za-z0-9_-]{1,40}") && categories.putIfAbsent(id, new CategoryEntries()) == null);
        }
        for (var athlete : catalog.path("athletes")) {
            require(athletes.putIfAbsent(identifier(athlete), athlete.path("club").asText("").strip()) == null);
        }
        for (var entry : catalog.path("registrations")) {
            String athlete = entry.path("athleteId").asText("");
            String category = entry.path("categoryId").asText("");
            var team = entry.path("team");
            var roster = categories.get(category);
            require(athletes.containsKey(athlete) && roster != null && (team.isMissingNode() || team.isNull()
                || (team.isIntegralNumber() && team.canConvertToLong() && team.asLong() > 0 && team.asLong() <= 9_007_199_254_740_991L)
                || (adjustedRegistrations && team.isString() && team.asText().matches("[A-Za-z0-9_-]{1,40}:[1-9][0-9]*"))));
            if (!entries.add(List.of(athlete, category, team.asText("")))) continue;
            registered.add(athlete);
            roster.athletes.add(athlete);
            if (!team.isMissingNode() && !team.isNull()) roster.teams.add(team.asText());
            roster.registrations++;
            String name = adjustedRegistrations ? entry.path("club").asText(athletes.get(athlete)) : athletes.get(athlete);
            clubs.computeIfAbsent(key(name), ignored -> new Roster(name)).athletes
                .computeIfAbsent(athlete, ignored -> new LinkedHashSet<>()).add(category);
        }
        var billing = catalog.path("billing");
        boolean priced = !billing.isMissingNode() && !billing.isNull();
        String currency = priced ? billing.path("currency").asText("") : "RON";
        long total = 0;
        if (priced) {
            require("database".equals(billing.path("source").asText()) && currency.matches("[A-Z]{3}")
                && billing.path("clubs").isArray());
            for (var row : billing.path("clubs")) {
                require(row.path("name").isString());
                String name = row.path("name").asText().strip();
                Roster club = clubs.computeIfAbsent(key(name), ignored -> new Roster(name));
                long individual = amount(row, "individualMinor");
                long team = amount(row, "teamMinor");
                long subtotal = amount(row, "totalMinor");
                require(club.payment == null && individual + team == subtotal);
                club.payment = new Payment(individual, team, subtotal);
                total = Math.addExact(total, subtotal);
            }
        }
        var rows = clubs.entrySet().stream().map(entry -> {
            var club = entry.getValue();
            var roster = club.athletes.entrySet().stream()
                .map(athlete -> new Athlete(athlete.getKey(), List.copyOf(athlete.getValue()))).toList();
            return new Club(entry.getKey(), club.name, roster, roster.size(),
                roster.stream().mapToInt(athlete -> athlete.categoryIds().size()).sum(), club.payment);
        }).toList();
        Map<String, CategoryTotals> categoryTotals = new LinkedHashMap<>();
        categories.forEach((id, roster) -> categoryTotals.put(id,
            new CategoryTotals(roster.athletes.size(), roster.registrations, roster.teams.size())));
        int populated = (int) categoryTotals.values().stream().filter(counts -> counts.athleteCount() != 0).count();
        return new Report(rows, currency, priced, new Totals(registered.size(), entries.size(), populated),
            Collections.unmodifiableMap(categoryTotals), total);
    }

    static String key(String name) {
        return Normalizer.normalize(name, Normalizer.Form.NFD).replaceAll("\\p{M}", "")
            .toLowerCase(Locale.ROOT).strip().replaceAll("(?U)\\s+", " ");
    }

    private static String identifier(JsonNode node) {
        var id = node.path("id").asText("");
        require(node.path("id").isString() && !id.isBlank() && node.path("name").isString() && !node.path("name").asText().isBlank());
        return id;
    }

    private static long amount(JsonNode node, String field) {
        var value = node.path(field);
        long amount = value.asLong();
        require(value.isIntegralNumber() && value.canConvertToLong() && amount >= -9_007_199_254_740_991L && amount <= 9_007_199_254_740_991L);
        return amount;
    }

    private static void require(boolean valid) {
        if (!valid) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Exportul înscrierilor este invalid.");
    }
}
