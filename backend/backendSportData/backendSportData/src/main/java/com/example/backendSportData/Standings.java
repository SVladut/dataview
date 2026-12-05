package com.example.backendSportData;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;

final class Standings {
    static final int COURSE_PENALTY_SECONDS = 1;
    private static final Locale ROMANIAN = Locale.forLanguageTag("ro-RO");

    record DiplomaPage(String name, String club, int place) {}
    record Result(String categoryName, Instant date, List<DiplomaPage> pages) {}
    record AwardedCategory(JsonNode document, Result result) {}
    record Placement(JsonNode entrant, int place) {}
    record Podium(String categoryName, Instant date, List<Placement> placements) {}
    private record Slot(JsonNode entrant, boolean resolved) {}
    private record Duel(JsonNode winner, JsonNode loser, boolean resolved) {}
    private record Timed(JsonNode athlete, long time, int errors) {}

    private Standings() {}

    static boolean isCourseCategory(String id) {
        return id.matches("[MF]T[0-9]+[A-Z]*");
    }

    static long courseTime(long elapsedMs, int mistakes) {
        return elapsedMs / 10 + mistakes * COURSE_PENALTY_SECONDS * 100L;
    }

    static Result from(String categoryId, JsonNode document) {
        return diplomas(podium(categoryId, document));
    }

    static AwardedCategory confirmAwards(String categoryId, JsonNode previous, JsonNode proposed) {
        boolean timed = isCourseCategory(categoryId);
        String event = timed ? "course" : "draw";
        String results = timed ? "runs" : "results";
        var before = previous.path(event);
        var after = proposed.path(event);
        // Keep previously confirmed awards stable when saving the same results again.
        int limit = before.path("bronzeLimit").asInt() == 3 || !before.path(results).equals(after.path(results))
            ? CategoryRules.bronzeLimit(categoryId) : 2;
        var podium = podium(categoryId, proposed, limit);
        boolean expanded = !after.has("openKata") && limit == 3 && podium != null && (timed ? after.path("athletes").size()
            : after.path("state").path("slots").valueStream().filter(JsonNode::isObject).count()) >= 5;
        if (after.isObject() && (expanded || after.has("bronzeLimit"))) {
            var updated = (ObjectNode) proposed.deepCopy();
            var competition = (ObjectNode) updated.path(event);
            if (expanded) competition.put("bronzeLimit", 3);
            else competition.remove("bronzeLimit");
            proposed = updated;
        }
        return new AwardedCategory(proposed, diplomas(podium));
    }

    private static Result diplomas(Podium podium) {
        if (podium == null) return null;
        List<DiplomaPage> pages = new ArrayList<>();
        for (var placement : podium.placements()) addPages(pages, placement.entrant(), placement.place());
        return new Result(podium.categoryName(), podium.date(), pages);
    }

    static Podium podium(String categoryId, JsonNode document) {
        var event = document.path(isCourseCategory(categoryId) ? "course" : "draw");
        return podium(categoryId, document, event.path("bronzeLimit").asInt() == 3 ? 3 : 2);
    }

    private static Podium podium(String categoryId, JsonNode document, int bronzeLimit) {
        var draw = document.path("draw");
        var course = document.path("course");
        require(document.isObject() && document.path("scores").isObject(), "Datele categoriei sunt invalide.");
        if (isCourseCategory(categoryId)) {
            require(!draw.isObject() && document.path("scores").isEmpty(), "Categoria se desfășoară pe timp.");
            return course.isObject() ? course(categoryId, course, bronzeLimit) : null;
        }
        require(!course.isObject(), "Categoria se desfășoară în bracket.");
        return draw.isObject() ? bracket(categoryId, draw, document.path("scores"), bronzeLimit) : null;
    }

    private static Podium bracket(String categoryId, JsonNode draw, JsonNode scores, int bronzeLimit) {
        validateCategory(categoryId, draw);
        var state = draw.path("state");
        var slots = state.path("slots");
        var winners = state.path("winners");
        var results = draw.path("results");
        var epochs = draw.path("epochs");
        int size = slots.size();
        require(slots.isArray() && size >= 2 && size <= 1024 && Integer.bitCount(size) == 1
            && winners.isObject() && results.isObject() && !draw.path("drawId").asText("").isBlank(), "Tragere invalidă.");
        var entrants = new HashSet<String>();
        List<Slot> sides = new ArrayList<>();
        for (var entrant : slots) {
            if (entrant.isNull()) sides.add(new Slot(null, true));
            else {
                validateEntrant(entrant);
                require(entrants.add(entrant.path("id").asText()), "Sportiv duplicat în bracket.");
                sides.add(new Slot(entrant, true));
            }
        }
        List<Duel> quarterfinals = List.of();
        List<Duel> semifinals = List.of();
        Duel finale = null;
        Instant date = null;
        var validWinners = new HashSet<String>();
        var validScores = new HashSet<String>();
        boolean graded = draw.has("openKata");
        for (int round = 0; sides.size() > (graded ? 8 : 1); round++) {
            List<Duel> duels = new ArrayList<>();
            List<Slot> next = new ArrayList<>();
            for (int index = 0; index < sides.size(); index += 2) {
                String id = round + "-" + (index / 2);
                Slot red = sides.get(index);
                Slot blue = sides.get(index + 1);
                String selected = winners.path(id).asText("");
                JsonNode winner = null;
                JsonNode loser = null;
                boolean resolved = false;
                if (red.resolved() && blue.resolved()) {
                    if (red.entrant() == null || blue.entrant() == null) {
                        winner = red.entrant() != null ? red.entrant() : blue.entrant();
                        resolved = true;
                    } else {
                        var score = scores.path(id);
                        int epoch = epochs.path(id).asInt(0);
                        if (score.isObject() && score.path("epoch").asInt(-1) == epoch) {
                            validateScore(draw, score, id, red.entrant(), blue.entrant());
                            validScores.add(id);
                        }
                        if (!selected.isEmpty()) {
                            boolean redWon = selected.equals(red.entrant().path("id").asText());
                            require(redWon || selected.equals(blue.entrant().path("id").asText()), "Câștigătorul nu participă la meci.");
                            require(validScores.contains(id) && (redWon ? "red" : "blue").equals(score.path("winner").asText())
                                && score.equals(results.path(id)), "Rezultatul confirmat nu corespunde meciului.");
                            winner = redWon ? red.entrant() : blue.entrant();
                            loser = redWon ? blue.entrant() : red.entrant();
                            resolved = true;
                            validWinners.add(id);
                            if (sides.size() == 2) date = instant(score.path("finishedAt"));
                        }
                    }
                }
                duels.add(new Duel(winner, loser, resolved));
                next.add(new Slot(winner, resolved));
            }
            if (duels.size() == 4) quarterfinals = duels;
            if (duels.size() == 2) semifinals = duels;
            if (duels.size() == 1) finale = duels.get(0);
            sides = next;
        }
        require(validWinners.size() == winners.size() && validWinners.size() == results.size(), "Există rezultate pentru meciuri indisponibile.");
        if (graded) {
            require(scores.propertyNames().stream().allMatch(id -> id.matches("[0-9]{1,3}-[0-9]{1,3}")
                && Integer.parseInt(id.substring(0, id.indexOf('-'))) < Integer.numberOfTrailingZeros(size) - 3),
                "La Kata Open, ultimele opt poziții se arbitrează prin note.");
            return OpenKata.podium(draw, sides.stream().allMatch(Slot::resolved)
                ? sides.stream().map(Slot::entrant).filter(java.util.Objects::nonNull).toList() : null);
        }
        if (finale == null || finale.loser() == null) return null;
        List<Placement> placements = new ArrayList<>();
        placements.add(new Placement(finale.winner(), 1));
        placements.add(new Placement(finale.loser(), 2));
        for (Duel semi : semifinals) if (semi.loser() != null) placements.add(new Placement(semi.loser(), 3));
        if (bronzeLimit == 3 && entrants.size() >= 5) {
            // Prefer a quarterfinal opponent of the highest placed medalist.
            for (var medalist : List.copyOf(placements)) {
                if (placements.size() == 2 + bronzeLimit) break;
                for (var quarter : quarterfinals) {
                    if (quarter.loser() != null && medalist.entrant().equals(quarter.winner())) {
                        placements.add(new Placement(quarter.loser(), 3));
                        break;
                    }
                }
            }
        }
        return new Podium(draw.path("categoryName").asText(), date, placements);
    }

    private static Podium course(String categoryId, JsonNode course, int bronzeLimit) {
        validateCategory(categoryId, course);
        var athletes = course.path("athletes");
        var runs = course.path("runs");
        require(athletes.isArray() && athletes.size() <= 1024 && runs.isObject(), "Lista de start este invalidă.");
        var ids = new HashSet<String>();
        List<Timed> ranking = new ArrayList<>();
        Instant latest = null;
        for (var entrant : athletes) {
            validateEntrant(entrant);
            String id = entrant.path("id").asText();
            require(ids.add(id), "Sportiv duplicat în lista de start.");
            var run = runs.path(id);
            if (run.isMissingNode()) continue;
            long elapsed = run.path("elapsedMs").asLong(-1);
            int errors = run.path("mistakes").asInt(-1);
            require(run.isObject() && elapsed >= 0 && elapsed <= 86_400_000
                && errors >= 0 && errors <= 999 && run.path("finished").isBoolean()
                && (run.path("startedAt").isNull() || instant(run.path("startedAt")) != null), "Cronometrare invalidă.");
            if (!run.path("finished").asBoolean()) continue;
            require(elapsed > 0 && run.path("startedAt").isNull(), "Timpul final este invalid.");
            ranking.add(new Timed(entrant, courseTime(elapsed, errors), errors));
            var time = instant(run.path("finishedAt"));
            if (time != null && (latest == null || time.isAfter(latest))) latest = time;
        }
        require(runs.properties().stream().allMatch(entry -> ids.contains(entry.getKey())), "Cronometrare pentru un sportiv necunoscut.");
        if (ranking.isEmpty() || ranking.size() != athletes.size()) return null;
        ranking.sort(Comparator.comparingLong(Timed::time).thenComparingInt(Timed::errors));
        List<Placement> placements = new ArrayList<>();
        for (int i = 0; i < Math.min(2 + bronzeLimit, ranking.size()); i++) {
            placements.add(new Placement(ranking.get(i).athlete(), Math.min(i + 1, 3)));
        }
        return new Podium(course.path("categoryName").asText(), latest, placements);
    }

    private static void validateCategory(String categoryId, JsonNode state) {
        require(categoryId.equals(state.path("categoryId").asText("")) && state.path("version").asInt() == 1
            && validText(state.path("categoryName"), 240), "Datele categoriei sunt invalide.");
    }

    private static void validateEntrant(JsonNode entrant) {
        require(entrant.isObject() && validText(entrant.path("id"), 128) && validText(entrant.path("name"), 240),
            "Participant invalid.");
        var members = entrant.path("members");
        require(!members.isArray() || members.size() <= 10, "Echipa este invalidă.");
        if (members.isArray()) for (var member : members) require(validText(member, 240), "Membru de echipă invalid.");
    }

    private static void validateScore(JsonNode draw, JsonNode score, String id, JsonNode red, JsonNode blue) {
        require(id.equals(score.path("matchId").asText()) && draw.path("drawId").equals(score.path("drawId"))
            && draw.path("categoryId").equals(score.path("categoryId")) && score.path("version").asInt() == 1
            && score.path("red").path("id").equals(red.path("id")) && score.path("blue").path("id").equals(blue.path("id"))
            && score.path("remainingMs").asLong(-1) >= 0 && score.path("running").isBoolean(), "Scor invalid.");
        for (String side : List.of("red", "blue")) {
            var points = score.path("scores").path(side);
            var penalties = score.path("penalties").path(side);
            require(points.isIntegralNumber() && points.asLong(-1) >= 0
                && penalties.isArray() && penalties.size() == 6, "Scor invalid.");
            for (var penalty : penalties) require(penalty.isBoolean(), "Penalizare invalidă.");
        }
        if ("kata-flags".equals(score.path("scoring").asText())) validateKataFlags(draw, score);
    }

    private static void validateKataFlags(JsonNode draw, JsonNode score) {
        var points = score.path("scores");
        long red = points.path("red").asLong();
        long blue = points.path("blue").asLong();
        String winner = score.path("winner").asText("");
        require(CategoryRules.isKata(draw.path("categoryId").asText())
            && red <= 3 && blue <= 3 && (red + blue == 3 || (red + blue == 0 && winner.isEmpty()))
            && (winner.isEmpty() || winner.equals(red > blue ? "red" : "blue")),
            "Rezultatul Kata trebuie să reflecte majoritatea celor trei stegulețe.");
    }

    private static void addPages(List<DiplomaPage> pages, JsonNode entrant, int place) {
        var members = entrant.path("members");
        String club = club(entrant.path("club").asText(""));
        if (members.isArray() && !members.isEmpty()) {
            for (int i = 0; i < members.size(); i++) {
                var membership = entrant.path("memberClubs").path(i);
                pages.add(new DiplomaPage(members.path(i).asText().toUpperCase(ROMANIAN),
                    membership.isTextual() ? club(membership.asText()) : club, place));
            }
        } else pages.add(new DiplomaPage(entrant.path("name").asText().toUpperCase(ROMANIAN), club, place));
    }

    private static String club(String value) {
        return value.isBlank() ? "Club neprecizat" : value.substring(0, Math.min(value.length(), 240));
    }

    private static boolean validText(JsonNode text, int maxLength) {
        return text.isTextual() && !text.asText().isBlank() && text.asText().length() <= maxLength;
    }

    private static Instant instant(JsonNode node) {
        long millis = node.asLong(0);
        return millis > 0 && millis < 9_000_000_000_000L ? Instant.ofEpochMilli(millis) : null;
    }

    private static void require(boolean valid, String message) {
        if (!valid) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }
}
