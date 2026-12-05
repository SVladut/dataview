package com.example.backendSportData;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;

final class OpenKata {
    private record Score(long sum, long min, long max) {}
    private static final Comparator<Score> ORDER = Comparator.comparingLong(Score::sum)
        .thenComparingLong(Score::min).thenComparingLong(Score::max).reversed();
    private static final long MAX_SAFE_INTEGER = 9_007_199_254_740_991L;

    private OpenKata() {}

    static Standings.Podium podium(JsonNode draw, List<JsonNode> field) {
        var grades = draw.path("openKata");
        require(grades.isObject() && draw.path("categoryId").asText().matches("[MF]KATOPEN[1-9][0-9]*[A-Z]*"));
        var quarters = grades.path("quarters");
        var semis = grades.path("semis");
        if (field == null || field.size() <= 4) require(quarters.isMissingNode());
        else {
            field = rank(field, quarters);
            if (field != null) field = field.subList(0, 4);
        }
        if (field == null || field.isEmpty()) {
            require(semis.isMissingNode());
            return null;
        }
        var ranked = rank(field, semis);
        if (ranked == null) return null;
        long updated = grades.path("updatedAt").asLong();
        require(updated > 0 && updated < 9_000_000_000_000L);
        List<Standings.Placement> placements = new ArrayList<>();
        for (var entrant : ranked) placements.add(new Standings.Placement(entrant, Math.min(3, placements.size() + 1)));
        return new Standings.Podium(draw.path("categoryName").asText(), Instant.ofEpochMilli(updated), placements);
    }

    // Validate each series against precisely the athletes still tied in its parent group.
    private static List<JsonNode> rank(List<JsonNode> field, JsonNode passes) {
        if (passes.isMissingNode()) return null;
        require(passes.isArray() && !passes.isEmpty());
        List<List<JsonNode>> groups = List.of(field);
        for (int pass = 0; pass < passes.size(); pass++) {
            var marks = passes.get(pass);
            require(marks.isObject() && !marks.isEmpty());
            var expected = new HashSet<String>();
            List<List<JsonNode>> next = new ArrayList<>();
            for (var group : groups) {
                if (pass > 0 && group.size() == 1) {
                    next.add(group);
                    continue;
                }
                var scores = new HashMap<JsonNode, Score>();
                for (var entrant : group) {
                    String id = entrant.path("id").asText();
                    expected.add(id);
                    if (marks.has(id)) scores.put(entrant, score(marks.get(id)));
                }
                Score previous = null;
                for (var athlete : group.stream().filter(scores::containsKey)
                        .sorted(Comparator.comparing(scores::get, ORDER)).toList()) {
                    var value = scores.get(athlete);
                    if (!value.equals(previous)) next.add(new ArrayList<>());
                    next.get(next.size() - 1).add(athlete);
                    previous = value;
                }
            }
            require(expected.containsAll(marks.propertyNames()));
            if (expected.size() != marks.size()) {
                require(pass == passes.size() - 1);
                return null;
            }
            groups = next;
        }
        return groups.stream().allMatch(group -> group.size() == 1)
            ? groups.stream().map(group -> group.get(0)).toList() : null;
    }

    private static Score score(JsonNode marks) {
        require(marks.isArray() && marks.size() == 3);
        long sum = 0, min = Long.MAX_VALUE, max = 0;
        for (var mark : marks) {
            require(mark.isIntegralNumber() && mark.canConvertToLong());
            long value = mark.asLong();
            require(value >= 0 && value <= MAX_SAFE_INTEGER - sum);
            sum += value;
            min = Math.min(min, value);
            max = Math.max(max, value);
        }
        return new Score(sum, min, max);
    }

    private static void require(boolean valid) {
        if (!valid) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Note sau participanți invalizi pentru etapa Kata Open.");
    }
}
