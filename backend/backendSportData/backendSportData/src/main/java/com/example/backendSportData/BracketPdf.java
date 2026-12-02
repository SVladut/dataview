package com.example.backendSportData;

import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.font.PDFont;
import org.apache.pdfbox.pdmodel.font.PDType0Font;
import org.apache.pdfbox.pdmodel.graphics.image.PDImageXObject;
import org.apache.pdfbox.util.Matrix;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;

import java.awt.Color;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;

@Component
class BracketPdf {
    private static final int ROUNDS_PER_SHEET = 4;
    private static final int MATCHES_PER_COLUMN = 8;
    private static final float[] FIRST_SLOT = {47, 64, 95, 163};
    private static final float[] SLOT_GAP = {34.6f, 69.2f, 138.5f, 277};
    private static final float[] SLOT_START = {20, 150, 290, 425};
    private static final Color INK = new Color(0x162336);
    private static final Color MUTED = new Color(0x47566b);
    private static final Locale ROMANIAN = Locale.forLanguageTag("ro-RO");

    private record Side(JsonNode entrant, boolean resolved) {}
    private record Match(Side red, Side blue, JsonNode winner, JsonNode points, boolean automatic) {}
    private record Sheet(List<List<Match>> columns, int firstMatch, int firstRound) {}

    byte[] generate(List<Categories.ExportDraw> categories) throws IOException {
        return generate(categories, Map.of());
    }

    byte[] generate(List<Categories.ExportDraw> categories, Map<String, CompetitionSchedule.Time> times) throws IOException {
        try (var document = new PDDocument(); var output = new ByteArrayOutputStream();
             var fontFile = new ClassPathResource("static/fonts/BarlowCondensed-Bold.ttf").getInputStream();
             var templateFile = new ClassPathResource("pdf/bracket-background.png").getInputStream()) {
            var font = PDType0Font.load(document, fontFile);
            var background = PDImageXObject.createFromByteArray(document, templateFile.readAllBytes(), "Fundal tablou");
            document.getDocumentInformation().setTitle("VictoryCup · Trageri și scoruri");
            for (var category : categories) {
                var time = times.get(category.id());
                if (category.document().path("course").isObject()) {
                    printCourse(document, font, category, time);
                    continue;
                }
                var rounds = rounds(category);
                var sheets = sheets(rounds);
                for (int index = 0; index < sheets.size(); index++) {
                    var page = new PDPage(PDRectangle.A4);
                    // The supplied artwork is portrait, with lettering that reads horizontally when rotated.
                    page.setRotation(90);
                    document.addPage(page);
                    try (var stream = new PDPageContentStream(document, page)) {
                        stream.drawImage(background, 0, 0, PDRectangle.A4.getWidth(), PDRectangle.A4.getHeight());
                        printSheet(stream, font, category, time, sheets.get(index), index + 1, sheets.size(),
                            sheets.get(index).firstRound() + sheets.get(index).columns().size() == rounds.size());
                    }
                }
            }
            document.save(output);
            return output.toByteArray();
        }
    }

    private static List<List<Match>> rounds(Categories.ExportDraw category) {
        var draw = category.document().path("draw");
        var sides = draw.path("state").path("slots").valueStream()
            .map(entrant -> new Side(entrant.isObject() ? entrant : null, true)).toList();
        var winnerIds = draw.path("state").path("winners");
        List<List<Match>> rounds = new ArrayList<>();
        while (sides.size() > 1) {
            List<Match> matches = new ArrayList<>();
            List<Side> next = new ArrayList<>();
            for (int i = 0; i + 1 < sides.size(); i += 2) {
                var red = sides.get(i);
                var blue = sides.get(i + 1);
                String id = rounds.size() + "-" + i / 2;
                JsonNode winner = null;
                JsonNode points = null;
                boolean ready = red.resolved() && blue.resolved();
                boolean bye = ready && (red.entrant() == null || blue.entrant() == null);
                if (bye) winner = red.entrant() == null ? blue.entrant() : red.entrant();
                else if (ready) {
                    String winnerId = winnerIds.path(id).asText("");
                    if (winnerId.equals(red.entrant().path("id").asText())) winner = red.entrant();
                    else if (winnerId.equals(blue.entrant().path("id").asText())) winner = blue.entrant();
                    points = matchPoints(category, draw, id, red.entrant(), blue.entrant(), winner);
                }
                matches.add(new Match(red, blue, winner, points, bye));
                next.add(new Side(winner, bye || winner != null));
            }
            rounds.add(matches);
            sides = next;
        }
        return rounds;
    }

    private static JsonNode matchPoints(Categories.ExportDraw category, JsonNode draw, String id,
                                        JsonNode red, JsonNode blue, JsonNode winner) {
        var score = winner == null ? category.document().path("scores").path(id) : draw.path("results").path(id);
        var points = score.path("scores");
        String winnerSide = winner == null ? "" : winner.equals(red) ? "red" : "blue";
        if (score.path("version").asInt() != 1 || !score.path("drawId").equals(draw.path("drawId"))
            || !category.id().equals(score.path("categoryId").asText()) || !id.equals(score.path("matchId").asText())
            || score.path("epoch").asInt(-1) != draw.path("epochs").path(id).asInt(0)
            || !score.path("red").path("id").equals(red.path("id")) || !score.path("blue").path("id").equals(blue.path("id"))
            || !winnerSide.equals(score.path("winner").asText(""))
            || !validPoints(points.path("red")) || !validPoints(points.path("blue"))) return null;
        return points;
    }

    private static boolean validPoints(JsonNode value) {
        return value.isIntegralNumber() && value.canConvertToLong() && value.asLong() >= 0;
    }

    private static List<Sheet> sheets(List<List<Match>> rounds) {
        List<Sheet> sheets = new ArrayList<>();
        for (int start = 0; start < rounds.size(); start += ROUNDS_PER_SHEET) {
            int firstRoundSize = rounds.get(start).size();
            for (int first = 0; first < firstRoundSize; first += MATCHES_PER_COLUMN) {
                int last = Math.min(first + MATCHES_PER_COLUMN, firstRoundSize);
                List<List<Match>> columns = new ArrayList<>();
                for (int offset = 0; offset < Math.min(ROUNDS_PER_SHEET, rounds.size() - start); offset++) {
                    int advance = 1 << offset;
                    columns.add(rounds.get(start + offset).subList(first / advance, (last + advance - 1) / advance));
                }
                sheets.add(new Sheet(columns, first, start));
            }
        }
        return sheets;
    }

    private static void printSheet(PDPageContentStream stream, PDFont font, Categories.ExportDraw category, CompetitionSchedule.Time time,
                                   Sheet sheet, int page, int count, boolean finalRound) throws IOException {
        var draw = category.document().path("draw");
        String title = category.id() + " · " + draw.path("categoryName").asText(category.id());
        text(stream, font, title, 19, 16, 16, 570, INK);
        if (time != null) text(stream, font, time.tatami() + " · " + time.label(), 25, 719, 11, 42, INK);
        if (count > 1) {
            text(stream, font, "Planșa " + page + "/" + count + " · Turul " + (sheet.firstRound() + 1)
                + ", meciul " + (sheet.firstMatch() + 1), 23, 588, 10, 112, INK);
        }
        if (category.parentId() != null) {
            text(stream, font, category.id(), 22, 784, 9, 29, INK);
        }
        int firstColumn = ROUNDS_PER_SHEET - sheet.columns().size();
        for (int index = 0; index < sheet.columns().size(); index++) {
            int column = firstColumn + index;
            var matches = sheet.columns().get(index);
            for (int matchIndex = 0; matchIndex < matches.size(); matchIndex++) {
                var match = matches.get(matchIndex);
                if (match.automatic()) continue;
                int slotIndex = matchIndex * 2;
                side(stream, font, match.red(), column, slotIndex, match.points(), "red");
                side(stream, font, match.blue(), column, slotIndex + 1, match.points(), "blue");
            }
        }
        var last = sheet.columns().get(sheet.columns().size() - 1).get(0);
        if (last.winner() != null && (finalRound || !last.automatic())) {
            text(stream, font, last.winner().path("name").asText().toUpperCase(ROMANIAN), 306, 559, 11, 117, INK);
            String label = last.automatic() ? "Un singur participant" : finalRound ? "Câștigător" : "Avansează în rundele următoare";
            boolean team = printTeamMembers(stream, font, last.winner(), 306, 559);
            text(stream, font, label, team ? 337 : 320, 559, 8, 118, MUTED);
        }
    }

    private static void printCourse(PDDocument document, PDFont font, Categories.ExportDraw category, CompetitionSchedule.Time time)
        throws IOException {
        var course = category.document().path("course");
        var athletes = course.path("athletes");
        var runs = course.path("runs");
        int rowsPerPage = 22;
        int pages = Math.max(1, (athletes.size() + rowsPerPage - 1) / rowsPerPage);
        for (int index = 0; index < pages; index++) {
            var page = new PDPage(PDRectangle.A4);
            page.setRotation(90);
            document.addPage(page);
            try (var stream = new PDPageContentStream(document, page)) {
                stream.setNonStrokingColor(new Color(0xe4e9f1));
                stream.addRect(8, 8, 34, 825);
                stream.fill();
                text(stream, font, category.id() + " · " + course.path("categoryName").asText(category.id()), 29, 20, 17, 645, INK);
                if (time != null) text(stream, font, "Tatami " + time.tatami() + " · " + time.label(), 29, 707, 15, 110, INK);
                text(stream, font, "Listă de start · " + (index + 1) + "/" + pages, 64, 20, 15, 300, INK);
                text(stream, font, "Nr.", 84, 20, 11, 40, MUTED);
                text(stream, font, "Sportiv", 84, 77, 11, 200, MUTED);
                text(stream, font, "Club", 84, 401, 11, 200, MUTED);
                text(stream, font, "Greșeli", 84, 650, 11, 60, MUTED);
                text(stream, font, "Timp final", 84, 737, 11, 65, MUTED);
                int begin = index * rowsPerPage;
                for (int row = 0; row < rowsPerPage && begin + row < athletes.size(); row++) {
                    float x = 104 + row * 21;
                    var athlete = athletes.get(begin + row);
                    var run = runs.path(athlete.path("id").asText());
                    text(stream, font, Integer.toString(begin + row + 1), x, 20, 11, 45, INK);
                    text(stream, font, athlete.path("name").asText().toUpperCase(ROMANIAN), x, 77, 12, 309, INK);
                    text(stream, font, athlete.path("club").asText(""), x, 401, 11, 230, MUTED);
                    if (run.path("finished").asBoolean()) {
                        int mistakes = run.path("mistakes").asInt();
                        long total = Standings.courseTime(run.path("elapsedMs").asLong(), mistakes);
                        String score = String.format(Locale.ROOT, "%02d:%02d,%02d", total / 6000, total / 100 % 60, total % 100);
                        text(stream, font, Integer.toString(mistakes), x, 650, 11, 60, MUTED);
                        text(stream, font, score, x, 737, 11, 65, INK);
                    }
                }
            }
        }
    }

    private static void side(PDPageContentStream stream, PDFont font, Side side, int column, int index,
                             JsonNode points, String key) throws IOException {
        var entrant = side.entrant();
        if (entrant == null) return;
        float x = FIRST_SLOT[column] + index * SLOT_GAP[column];
        float y = SLOT_START[column];
        String name = entrant.path("name").asText().toUpperCase(ROMANIAN);
        text(stream, font, name, x, y, 11, points == null ? 116 : 95, INK);
        if (!printTeamMembers(stream, font, entrant, x, y)) {
            text(stream, font, entrant.path("club").asText(""), x + 12, y, 8, 114, MUTED);
        }
        if (points != null) text(stream, font, points.path(key).asText(), x, y + 100, 11, 19, INK);
    }

    private static boolean printTeamMembers(PDPageContentStream stream, PDFont font, JsonNode entrant, float x, float y)
        throws IOException {
        var members = entrant.path("members").valueStream().map(person -> person.asText(""))
            .filter(name -> !name.isBlank()).toList();
        if (members.isEmpty()) return false;
        // Text is rotated with the sheet, so increasing x moves down a line under the team name.
        int lines = 3;
        int columns = (members.size() + lines - 1) / lines;
        float width = 114f / columns;
        for (int i = 0; i < members.size(); i++) {
            text(stream, font, members.get(i), x + 9 + (i % lines) * 7, y + (i / lines) * width, 7, width - 2, MUTED);
        }
        return true;
    }

    private static void text(PDPageContentStream stream, PDFont font, String value, float x, float y, float size,
                             float maxWidth, Color color) throws IOException {
        if (value.isBlank()) return;
        var safe = new StringBuilder();
        for (int code : value.codePoints().toArray()) {
            var letter = new String(Character.toChars(code));
            try { font.encode(letter); safe.append(letter); }
            catch (IllegalArgumentException ignored) { safe.append(Character.isWhitespace(code) ? ' ' : '?'); }
        }
        String label = safe.toString();
        float width = font.getStringWidth(label) / 1000;
        stream.beginText();
        stream.setNonStrokingColor(color);
        stream.setFont(font, Math.min(size, maxWidth / Math.max(1, width)));
        stream.setTextMatrix(Matrix.getRotateInstance(Math.PI / 2, x, y));
        stream.showText(label);
        stream.endText();
    }
}
