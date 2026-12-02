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
    private static final int CHANGEOVER = 4 * 60;
    private static final int DISPLAY_STEP = 5 * 60;
    private static final Pattern CODE = Pattern.compile("^([FM])(KATOPEN|KAT|KTEAM|KUOPEN|KU|MM|T)([0-9]+)$");
    private static final Pattern NUMBER = Pattern.compile("[0-9]{1,3}");
    private enum Event { COURSE, MAKIWARA, KATA, KUMITE }

    record Time(char tatami, int seconds) {
        String label() { return String.format(Locale.ROOT, "%02d:%02d", seconds / 3600, seconds / 60 % 60); }
    }

    private record Rule(String age, String grade) {}
    private record Entry(String id, Event event, int age, int upperAge, int grade, int gender, int number, int participants) {}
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
            int age = firstAge(rule.age());
            int gender = "F".equals(code.group(1)) ? 0 : 1;
            int number = code.group(3).length() < 9 ? Integer.parseInt(code.group(3)) : Integer.MAX_VALUE;
            int grade = kyuOrder(rule.grade());
            if (groups.containsKey(id)) {
                for (var child : groups.get(id)) {
                    entries.add(new Entry(child.id(), event, age, upperAge(rule.age()), grade, gender, number, rosterSize(child)));
                }
            } else {
                var totals = catalog.statistics().path("categoryTotals").path(id);
                var state = states.get(id);
                int participants = state != null ? rosterSize(state)
                    : totals.path(prefix.equals("KTEAM") ? "teamCount" : "athleteCount").asInt(0);
                entries.add(new Entry(id, event, age, upperAge(rule.age()), grade, gender, number, participants));
            }
        }
        entries.removeIf(entry -> entry.participants() == 0);
        entries.sort(Comparator.comparing(Entry::event).thenComparingInt(Entry::age)
            .thenComparingInt(Entry::grade).thenComparingInt(Entry::gender)
            .thenComparingInt(Entry::number).thenComparing(Entry::id));

        var schedule = new LinkedHashMap<String, Time>();
        int nextA = OPENING;
        for (var entry : entries) {
            if (entry.event() != Event.COURSE && entry.event() != Event.MAKIWARA) continue;
            int length = duration(entry);
            int start = startAt(nextA, length);
            schedule.put(entry.id(), new Time('A', start));
            nextA = start + length;
        }
        int[] next = { OPENING, OPENING };
        scheduleOnTwo(entries, Event.KATA, next, OPENING, schedule);
        int afterKata = Math.max(next[0], next[1]);
        scheduleOnTwo(entries, Event.KUMITE, next, afterKata, schedule);
        return schedule;
    }

    private static void scheduleOnTwo(List<Entry> entries, Event event, int[] next, int earliest, Map<String, Time> schedule) {
        int previousStart = earliest;
        for (var entry : entries) {
            if (entry.event() != event) continue;
            int length = duration(entry);
            int startB = startAt(Math.max(next[0], previousStart), length);
            int startC = startAt(Math.max(next[1], previousStart), length);
            int mat = startB < startC || (startB == startC && next[0] <= next[1]) ? 0 : 1;
            previousStart = mat == 0 ? startB : startC;
            schedule.put(entry.id(), new Time(mat == 0 ? 'B' : 'C', previousStart));
            next[mat] = previousStart + length;
        }
    }

    private static int startAt(int available, int duration) {
        int rounded = ((available + DISPLAY_STEP - 1) / DISPLAY_STEP) * DISPLAY_STEP;
        return rounded < RESUME && (rounded >= LUNCH || rounded + duration > LUNCH) ? RESUME : rounded;
    }

    private static int duration(Entry entry) {
        int rounds = entry.event() == Event.COURSE ? entry.participants() : entry.participants() - 1;
        int seconds = entry.event() == Event.KUMITE ? (entry.upperAge() <= 11 ? 90 : 120) : 50;
        return rounds * seconds + CHANGEOVER;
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

    private static int upperAge(String age) {
        int last = firstAge(age);
        var number = NUMBER.matcher(age);
        while (number.find()) last = Integer.parseInt(number.group());
        return last;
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
            var rule = rules.get("T" + code.group(3));
            String categoryName = rule == null ? category.path("name").asText(id)
                : "Traseu " + ("F".equals(code.group(1)) ? "Feminin " : "Masculin ") + rule.age() + " " + rule.grade();
            var document = json.createObjectNode();
            var course = document.putObject("course").put("categoryName", categoryName.strip());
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
