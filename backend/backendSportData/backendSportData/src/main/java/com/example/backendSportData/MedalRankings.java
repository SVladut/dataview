package com.example.backendSportData;

import tools.jackson.databind.JsonNode;

import java.text.Collator;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

final class MedalRankings {
    private static final Locale ROMANIAN = Locale.forLanguageTag("ro-RO");

    record Row(int rank, String name, List<String> clubs, int gold, int silver, int bronze, int points) {}
    record Report(List<Row> clubs, List<Row> athletes) {}

    private record NameClub(String name, String club) {
        static NameClub of(String name, String club) {
            return new NameClub(ClubStatistics.key(name), ClubStatistics.key(club));
        }
    }

    private record TeamMember(String category, String team, NameClub person) {}
    private record AthleteKey(String id, String category, String team, int member) {
        AthleteKey(String id) { this(id, null, null, -1); }
    }

    private record RegistrationIndex(Map<NameClub, Set<String>> people, Map<TeamMember, Set<String>> teams,
                                     Map<String, String> clubs) {
        String find(String category, String team, String name, String club) {
            var person = NameClub.of(name, club);
            String id = unique(teams.get(new TeamMember(category, team, person)));
            return id != null ? id : unique(people.get(person));
        }
    }

    private static final class Tally {
        final String name;
        final Map<String, String> affiliations = new LinkedHashMap<>();
        final int[] medals = new int[3];

        Tally(String name) { this.name = name; }
        int points() { return 3 * medals[0] + 2 * medals[1] + medals[2]; }
    }

    private MedalRankings() {}

    static Report from(JsonNode catalog, List<Categories.ExportDraw> completed) {
        var index = index(catalog);
        var athletes = new LinkedHashMap<AthleteKey, Tally>();
        var clubs = new LinkedHashMap<String, Tally>();
        for (var state : completed) {
            var podium = Standings.podium(state.id(), state.document());
            if (podium == null) continue;
            String rosterCategory = state.parentId() == null ? state.id() : state.parentId();
            for (var placement : podium.placements()) {
                var entrant = placement.entrant();
                String entrantId = entrant.path("id").asText();
                String club = clubName(entrant.path("club").asText(""));
                var members = entrant.path("members");
                if (!members.isArray() || members.isEmpty()) {
                    award(athletes, clubs, new AthleteKey(entrantId), entrant.path("name").asText(), club, placement.place());
                    continue;
                }
                for (int i = 0; i < members.size(); i++) {
                    String name = members.path(i).asText();
                    String affiliation = clubName(entrant.path("memberClubs").path(i).asText(club));
                    String id = index.find(rosterCategory, entrantId, name, affiliation);
                    // Legacy team draws omit athlete IDs. Keep uncertain identities separate.
                    var key = id == null ? new AthleteKey(null, state.id(), entrantId, i) : new AthleteKey(id);
                    award(athletes, clubs, key, name, affiliation, placement.place());
                }
            }
        }
        index.clubs().forEach((key, name) -> clubs.computeIfAbsent(key, ignored -> new Tally(name)));
        return new Report(rank(clubs), rank(athletes));
    }

    private static RegistrationIndex index(JsonNode catalog) {
        var athletes = new HashMap<String, JsonNode>();
        var people = new HashMap<NameClub, Set<String>>();
        var teams = new HashMap<TeamMember, Set<String>>();
        var clubs = new LinkedHashMap<String, String>();
        for (var athlete : catalog.path("athletes")) {
            String id = athlete.path("id").asText();
            athletes.put(id, athlete);
            var person = NameClub.of(athlete.path("name").asText(), clubName(athlete.path("club").asText("")));
            people.computeIfAbsent(person, ignored -> new HashSet<>()).add(id);
        }
        for (var registration : catalog.path("registrations")) {
            String id = registration.path("athleteId").asText();
            var athlete = athletes.get(id);
            if (athlete == null) continue;
            String club = clubName(registration.path("club").asText(athlete.path("club").asText("")));
            clubs.putIfAbsent(ClubStatistics.key(club), club);
            String team = registration.path("team").asText("");
            if (team.isBlank()) continue;
            var person = NameClub.of(registration.path("name").asText(athlete.path("name").asText()), club);
            var member = new TeamMember(registration.path("categoryId").asText(), team, person);
            teams.computeIfAbsent(member, ignored -> new HashSet<>()).add(id);
        }
        return new RegistrationIndex(people, teams, clubs);
    }

    private static String unique(Set<String> ids) {
        return ids != null && ids.size() == 1 ? ids.iterator().next() : null;
    }

    private static String clubName(String club) {
        return club.isBlank() ? "Club neprecizat" : club.strip();
    }

    private static void award(Map<AthleteKey, Tally> athletes, Map<String, Tally> clubs, AthleteKey key,
                              String name, String club, int place) {
        String clubKey = ClubStatistics.key(club);
        var athlete = athletes.computeIfAbsent(key, ignored -> new Tally(name.toUpperCase(ROMANIAN)));
        athlete.affiliations.putIfAbsent(clubKey, club);
        athlete.medals[place - 1]++;
        clubs.computeIfAbsent(clubKey, ignored -> new Tally(club)).medals[place - 1]++;
    }

    private static List<Row> rank(Map<?, Tally> tallies) {
        var alphabet = Collator.getInstance(ROMANIAN);
        var sorted = tallies.values().stream().sorted(Comparator.comparingInt(Tally::points).reversed()
            .thenComparing(tally -> tally.name, alphabet)).toList();
        var rows = new ArrayList<Row>();
        int place = 0;
        int previousPoints = -1;
        for (var tally : sorted) {
            int points = tally.points();
            if (points != previousPoints) place = rows.size() + 1;
            rows.add(new Row(place, tally.name, List.copyOf(tally.affiliations.values()),
                tally.medals[0], tally.medals[1], tally.medals[2], points));
            previousPoints = points;
        }
        return List.copyOf(rows);
    }
}
