package com.example.backendSportData;

import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

@Component
class CompetitionSchedule {
    private static final int OPENING = 9 * 3600 + 30 * 60;
    private static final int LUNCH = 12 * 3600 + 30 * 60;
    private static final int RESUME = 13 * 3600;
    private static final int CHANGEOVER = 5 * 60;
    private static final int COURSE_RUN_SECONDS = 45;
    private static final int MAKIWARA_MATCH_SECONDS = 30;
    private static final int MATCH_SECONDS = 150;
    private static final Pattern CODE = Pattern.compile("^([FM])(KATOPEN|KAT|KTEAM|KUOPEN|KU|MM|T)([0-9]+)$");
    private static final Pattern NUMBER = Pattern.compile("[0-9]{1,3}");
    private static final Map<String, String> LABELS = Map.of("T", "Traseu", "MM", "Makiwara", "KAT", "Kata",
        "KATOPEN", "Kata Open", "KTEAM", "Kata echipe", "KU", "Kumite", "KUOPEN", "Kumite Open");
    private enum Event { COURSE, MAKIWARA, KATA, KUMITE }

    record Time(char tatami, int seconds) {
        String label() { return formatTime(seconds); }
    }

    record ScheduledCategory(String categoryId, String categoryName, char tatami, String start, String end, boolean afterLunch) {}
    record Recommendation(String categoryId, char tatami, String start, String afterCategoryId) {}
    record Overlap(String firstCategoryId, String secondCategoryId, String ageGroup, String grade, String start,
                   String end, Recommendation recommendation) {}
    record Timetable(long revision, String opening, String lunchStart, String lunchEnd,
                     List<ScheduledCategory> categories, List<Overlap> overlaps) {}

    private static String formatTime(int seconds) {
        String minutes = String.format(Locale.ROOT, "%02d:%02d", seconds / 3600, seconds / 60 % 60);
        return seconds % 60 == 0 ? minutes : minutes + String.format(Locale.ROOT, ":%02d", seconds % 60);
    }

    private record Rule(String age, String grade) {}
    private record Entry(String id, Event event, Rule rule, int gender, int number, int participants) {}
    private record Interval(Entry entry, Time start, int end) {}
    private record CategoryPair(String first, String second) {
        static CategoryPair of(String first, String second) {
            return first.compareTo(second) < 0 ? new CategoryPair(first, second) : new CategoryPair(second, first);
        }
    }
    private record Conflict(Interval earlier, Interval later) {
        CategoryPair pair() { return CategoryPair.of(earlier.entry().id(), later.entry().id()); }
    }
    private record Move(String id, Time start, String afterId, boolean changesTatami, long shiftSeconds) {
        Recommendation recommendation() { return new Recommendation(id, start.tatami(), start.label(), afterId); }
    }
    private static final Comparator<Move> MOVE_ORDER = Comparator.comparing(Move::changesTatami)
        .thenComparingLong(Move::shiftSeconds);
    private final Map<String, Rule> rules = new HashMap<>();
    private final JsonMapper json;

    CompetitionSchedule(JsonMapper json) throws IOException {
        this.json = json;
        var resource = new ClassPathResource("static/category-rules.js");
        try (var file = new BufferedReader(new InputStreamReader(resource.getInputStream(), StandardCharsets.UTF_8))) {
            // The browser module has an export line followed by a JSON array.
            if (!"export default".equals(file.readLine())) throw new IOException("Format invalid pentru regulile categoriilor.");
            for (var row : json.readTree(file)) {
                rules.put(row.get(0).asText(), new Rule(row.get(1).asText(), row.path(2).asText("")));
            }
        }
    }

    Map<String, Time> plan(Registrations.Catalog catalog, List<Categories.ExportDraw> published) {
        return plan(catalog, published, Map.of());
    }

    Map<String, Time> plan(Registrations.Catalog catalog, List<Categories.ExportDraw> published, Map<String, List<String>> order) {
        return plan(entries(catalog, published), order);
    }

    private List<Entry> entries(Registrations.Catalog catalog, List<Categories.ExportDraw> published) {
        var groups = new HashMap<String, List<Categories.ExportDraw>>();
        var states = new HashMap<String, Categories.ExportDraw>();
        for (var state : published) {
            states.put(state.id(), state);
            if (state.parentId() != null) groups.computeIfAbsent(state.parentId(), key -> new ArrayList<>()).add(state);
        }
        var entries = new ArrayList<Entry>();
        for (var category : catalog.document().path("categories")) {
            String id = category.path("id").asText();
            if (category.hasNonNull("mergedInto")) continue;
            var code = CODE.matcher(id);
            if (!code.matches()) continue;
            String prefix = code.group(2);
            var event = event(prefix);
            var rule = rules.getOrDefault(prefix + code.group(3), new Rule(category.path("ageGroup").asText(""), ""));
            int gender = "F".equals(code.group(1)) ? 0 : 1;
            int number = code.group(3).length() < 9 ? Integer.parseInt(code.group(3)) : Integer.MAX_VALUE;
            if (groups.containsKey(id)) {
                for (var child : groups.get(id)) {
                    entries.add(new Entry(child.id(), event, rule, gender, number, rosterSize(child)));
                }
            } else {
                var totals = catalog.statistics().path("categoryTotals").path(id);
                var state = states.get(id);
                int participants = state != null ? rosterSize(state)
                    : totals.path(prefix.equals("KTEAM") ? "teamCount" : "athleteCount").asInt(0);
                entries.add(new Entry(id, event, rule, gender, number, participants));
            }
        }
        entries.removeIf(entry -> entry.participants() == 0);
        entries.sort(Comparator.comparing(Entry::event).thenComparingInt(entry -> firstAge(entry.rule().age()))
            .thenComparingInt(entry -> kyuOrder(entry.rule().grade())).thenComparingInt(Entry::gender)
            .thenComparingInt(Entry::number).thenComparing(Entry::id));
        return entries;
    }

    private static Map<String, Time> plan(List<Entry> entries, Map<String, List<String>> order) {
        var schedule = new LinkedHashMap<String, Time>();
        int nextA = OPENING;
        for (var entry : entries) {
            if (entry.event() != Event.COURSE && entry.event() != Event.MAKIWARA) continue;
            int length = duration(entry);
            int start = startAt(nextA, length);
            schedule.put(entry.id(), new Time('A', start));
            nextA = start + length + CHANGEOVER;
        }
        int[] next = { OPENING, OPENING };
        int afterKata = scheduleOnTwo(entries, Event.KATA, next, OPENING, schedule);
        scheduleOnTwo(entries, Event.KUMITE, next, afterKata, schedule);
        if (order.isEmpty()) return schedule;

        var durations = new HashMap<String, Integer>();
        entries.forEach(entry -> durations.put(entry.id(), duration(entry)));
        var assigned = new HashSet<String>();
        var custom = new LinkedHashMap<String, Time>();
        for (String mat : TimetableOrder.TATAMIS) {
            for (String id : order.getOrDefault(mat, List.of())) {
                if (durations.containsKey(id) && assigned.add(id)) custom.put(id, new Time(mat.charAt(0), OPENING));
            }
        }
        schedule.forEach(custom::putIfAbsent);

        return scheduleInOrder(lanes(custom), durations);
    }

    private static Map<Character, List<String>> lanes(Map<String, Time> times) {
        var lanes = new LinkedHashMap<Character, List<String>>();
        TimetableOrder.TATAMIS.forEach(mat -> lanes.put(mat.charAt(0), new ArrayList<>()));
        times.forEach((id, time) -> lanes.get(time.tatami()).add(id));
        return lanes;
    }

    private static Map<String, Time> scheduleInOrder(Map<Character, List<String>> order, Map<String, Integer> durations) {
        var result = new LinkedHashMap<String, Time>();
        for (var lane : order.entrySet()) {
            int available = OPENING;
            for (String id : lane.getValue()) {
                int length = durations.get(id);
                int start = startAt(available, length);
                result.put(id, new Time(lane.getKey(), start));
                available = start + length + CHANGEOVER;
            }
        }
        return result;
    }

    Timetable timetable(Categories.ExportSnapshot snapshot, TimetableOrder.Layout layout) {
        return timetable(snapshot, layout, false);
    }

    Timetable timetable(Categories.ExportSnapshot snapshot, TimetableOrder.Layout layout, boolean recommend) {
        var names = new HashMap<String, String>();
        for (var category : snapshot.catalog().document().path("categories")) {
            String id = category.path("id").asText();
            String name = category.path("name").asText(id);
            names.put(id, name.equals(id) ? categoryName(id, name) : name);
        }
        for (var state : snapshot.states()) {
            var document = state.document();
            var published = document.path("course").isObject() ? document.path("course") : document.path("draw");
            String name = published.path("categoryName").asText("");
            if (!name.isBlank()) names.put(state.id(), name);
        }
        var entries = entries(snapshot.catalog(), snapshot.states());
        var times = plan(entries, layout.mats());
        var lengths = new HashMap<String, Integer>();
        entries.forEach(entry -> lengths.put(entry.id(), duration(entry)));
        var rows = times.entrySet().stream()
            .sorted(Map.Entry.comparingByValue(Comparator.comparingInt(Time::seconds).thenComparingInt(Time::tatami)))
            .map(entry -> new ScheduledCategory(entry.getKey(), names.getOrDefault(entry.getKey(), entry.getKey()),
                entry.getValue().tatami(), entry.getValue().label(), formatTime(entry.getValue().seconds() + lengths.get(entry.getKey())),
                entry.getValue().seconds() >= RESUME))
            .toList();
        return new Timetable(layout.revision(), formatTime(OPENING), formatTime(LUNCH), formatTime(RESUME),
            rows, overlaps(entries, times, recommend));
    }

    private static List<Overlap> overlaps(List<Entry> entries, Map<String, Time> times, boolean recommend) {
        var conflicts = conflicts(entries, times);
        var moves = recommend && !conflicts.isEmpty() ? recommendations(entries, times, conflicts) : Map.<CategoryPair, Move>of();
        return conflicts.stream().map(conflict -> {
            var earlier = conflict.earlier();
            var later = conflict.later();
            var rule = later.entry().rule();
            var move = moves.get(conflict.pair());
            return new Overlap(earlier.entry().id(), later.entry().id(), rule.age(), rule.grade(), later.start().label(),
                formatTime(Math.min(earlier.end(), later.end())), move == null ? null : move.recommendation());
        }).toList();
    }

    private static List<Conflict> conflicts(List<Entry> entries, Map<String, Time> times) {
        var intervals = entries.stream()
            .filter(entry -> !entry.rule().age().isBlank() && !entry.rule().grade().isBlank())
            .map(entry -> {
                Time start = times.get(entry.id());
                return new Interval(entry, start, start.seconds() + duration(entry));
            })
            .filter(interval -> interval.end() > interval.start().seconds())
            .sorted(Comparator.comparingInt((Interval interval) -> interval.start().seconds())
                .thenComparingInt(interval -> interval.start().tatami()))
            .toList();
        var conflicts = new ArrayList<Conflict>();
        var previousByTatami = new LinkedHashMap<Character, Interval>();
        for (var later : intervals) {
            // Each tatami is sequential, so only its latest interval can still be active.
            for (var earlier : previousByTatami.values()) {
                if (earlier.end() > later.start().seconds() && earlier.start().tatami() != later.start().tatami()
                    && earlier.entry().rule().equals(later.entry().rule())) {
                    conflicts.add(new Conflict(earlier, later));
                }
            }
            previousByTatami.put(later.start().tatami(), later);
        }
        return conflicts;
    }

    private static Map<CategoryPair, Move> recommendations(List<Entry> entries, Map<String, Time> times, List<Conflict> conflicts) {
        var pairsByCategory = new LinkedHashMap<String, List<CategoryPair>>();
        var existingPairs = new HashSet<CategoryPair>();
        for (var conflict : conflicts) {
            var pair = conflict.pair();
            existingPairs.add(pair);
            pairsByCategory.computeIfAbsent(pair.first(), id -> new ArrayList<>()).add(pair);
            pairsByCategory.computeIfAbsent(pair.second(), id -> new ArrayList<>()).add(pair);
        }
        var durations = new HashMap<String, Integer>();
        entries.forEach(entry -> durations.put(entry.id(), duration(entry)));
        var order = lanes(times);
        var best = new HashMap<CategoryPair, Move>();
        for (var category : pairsByCategory.entrySet()) {
            String id = category.getKey();
            char currentTatami = times.get(id).tatami();
            var source = order.get(currentTatami);
            int currentIndex = source.indexOf(id);
            source.remove(currentIndex);
            for (var destination : order.entrySet()) {
                boolean changesTatami = destination.getKey() != currentTatami;
                var lane = destination.getValue();
                for (int index = 0; index <= lane.size(); index++) {
                    if (!changesTatami && index == currentIndex) continue;
                    lane.add(index, id);
                    var simulated = scheduleInOrder(order, durations);
                    lane.remove(index);
                    var remainingPairs = new HashSet<CategoryPair>();
                    for (var conflict : conflicts(entries, simulated)) remainingPairs.add(conflict.pair());
                    if (!existingPairs.containsAll(remainingPairs) || remainingPairs.containsAll(category.getValue())) continue;

                    long shift = times.entrySet().stream().mapToLong(entry ->
                        Math.abs((long) entry.getValue().seconds() - simulated.get(entry.getKey()).seconds())).sum();
                    String after = index == 0 ? null : lane.get(index - 1);
                    var move = new Move(id, simulated.get(id), after, changesTatami, shift);
                    for (var pair : category.getValue()) {
                        if (!remainingPairs.contains(pair)) {
                            best.merge(pair, move, (previous, next) -> MOVE_ORDER.compare(previous, next) <= 0 ? previous : next);
                        }
                    }
                }
            }
            source.add(currentIndex, id);
        }
        return best;
    }

    private String categoryName(String id, String fallback) {
        var code = CODE.matcher(id);
        if (!code.matches()) return fallback;
        var rule = rules.get(code.group(2) + code.group(3));
        if (rule == null) return fallback;
        String gender = "F".equals(code.group(1)) ? "Feminin" : "Masculin";
        return (LABELS.get(code.group(2)) + " " + gender + " " + rule.age() + " " + rule.grade()).strip();
    }

    private static int scheduleOnTwo(List<Entry> entries, Event event, int[] next, int earliest, Map<String, Time> schedule) {
        int previousStart = earliest;
        int latestFinish = earliest;
        for (var entry : entries) {
            if (entry.event() != event) continue;
            int length = duration(entry);
            int startB = startAt(Math.max(next[0], previousStart), length);
            int startC = startAt(Math.max(next[1], previousStart), length);
            int mat = startB < startC || (startB == startC && next[0] <= next[1]) ? 0 : 1;
            previousStart = mat == 0 ? startB : startC;
            schedule.put(entry.id(), new Time(mat == 0 ? 'B' : 'C', previousStart));
            int finish = previousStart + length;
            next[mat] = finish + CHANGEOVER;
            latestFinish = Math.max(latestFinish, finish);
        }
        return latestFinish;
    }

    private static int startAt(int available, int duration) {
        return available < RESUME && (available >= LUNCH || available + duration > LUNCH) ? RESUME : available;
    }

    private static int duration(Entry entry) {
        if (entry.event() == Event.COURSE) return entry.participants() * COURSE_RUN_SECONDS;
        int matchSeconds = entry.event() == Event.MAKIWARA ? MAKIWARA_MATCH_SECONDS : MATCH_SECONDS;
        return (entry.participants() - 1) * matchSeconds;
    }

    private static Event event(String prefix) {
        if (prefix.equals("T")) return Event.COURSE;
        if (prefix.equals("MM")) return Event.MAKIWARA;
        return prefix.startsWith("KU") ? Event.KUMITE : Event.KATA;
    }

    private static int rosterSize(Categories.ExportDraw state) {
        var document = state.document();
        return document.path("course").isObject() ? document.path("course").path("athletes").size()
            : (int) document.path("draw").path("state").path("slots").valueStream().filter(JsonNode::isObject).count();
    }

    private static int firstAge(String age) {
        if (age.startsWith("Sub ")) return 0;
        if (age.equals("Seniori")) return 18;
        var number = NUMBER.matcher(age);
        return number.find() ? Integer.parseInt(number.group()) : 99;
    }

    private static int kyuOrder(String grade) {
        var number = NUMBER.matcher(grade);
        return number.find() ? -Integer.parseInt(number.group()) : 0;
    }

    List<Categories.ExportDraw> exportable(Registrations.Catalog catalog, List<Categories.ExportDraw> states, List<String> ids) {
        var selected = new LinkedHashMap<String, Categories.ExportDraw>();
        for (var state : states) {
            if (ids.contains(state.id())) selected.put(state.id(), state);
        }
        var athletes = new HashMap<String, JsonNode>();
        catalog.document().path("athletes").forEach(athlete -> athletes.put(athlete.path("id").asText(), athlete));
        for (var category : catalog.document().path("categories")) {
            String id = category.path("id").asText();
            if (!ids.contains(id) || selected.containsKey(id) || category.hasNonNull("mergedInto")
                || states.stream().anyMatch(state -> id.equals(state.parentId()))) continue;
            var code = CODE.matcher(id);
            if (!code.matches() || !"T".equals(code.group(2))) continue;
            var document = json.createObjectNode();
            var course = document.putObject("course").put("categoryName", categoryName(id, category.path("name").asText(id)));
            var roster = course.putArray("athletes");
            course.putObject("runs");
            for (var registration : catalog.document().path("registrations")) {
                if (!id.equals(registration.path("categoryId").asText())) continue;
                String athleteId = registration.path("athleteId").asText();
                var person = athletes.get(athleteId);
                if (person == null) continue;
                roster.addObject().put("id", athleteId).put("name", registration.path("name").asText(person.path("name").asText()))
                    .put("club", registration.path("club").asText(person.path("club").asText("")));
            }
            if (!roster.isEmpty()) selected.put(id, new Categories.ExportDraw(id, null, document));
        }
        return ids.stream().filter(selected::containsKey).map(selected::get).toList();
    }
}
