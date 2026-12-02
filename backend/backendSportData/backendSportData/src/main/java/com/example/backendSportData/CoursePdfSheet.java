package com.example.backendSportData;

import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.font.PDFont;
import org.apache.pdfbox.pdmodel.graphics.image.PDImageXObject;

import java.awt.Color;
import java.io.IOException;
import java.util.Locale;

import static com.example.backendSportData.BracketPdf.text;

final class CoursePdfSheet {
    private static final Color INK = new Color(0x162336);
    private static final Color MUTED = new Color(0x47566b);
    private static final Color RULE = new Color(0x99a4af);
    private static final Locale ROMANIAN = Locale.forLanguageTag("ro-RO");
    private static final int ROWS = 14;
    private static final int ROW_HEIGHT = 31;
    private static final int TABLE_TOP = 90;
    private static final int FIRST_ROW = 116;
    private static final int[] EDGES = {24, 60, 281, 468, 603, 680, 818};
    private static final String[] HEADINGS = {"Nr.", "Sportiv", "Club", "Timp cronometrat", "Greșeli", "Timp final"};

    private CoursePdfSheet() {}

    static void print(PDDocument document, PDFont font, PDImageXObject artwork, Categories.ExportDraw category,
                      CompetitionSchedule.Time time) throws IOException {
        var course = category.document().path("course");
        var athletes = course.path("athletes");
        var runs = course.path("runs");
        int pages = Math.max(1, (athletes.size() + ROWS - 1) / ROWS);
        for (int pageIndex = 0; pageIndex < pages; pageIndex++) {
            var page = new PDPage(PDRectangle.A4);
            page.setRotation(90);
            document.addPage(page);
            try (var stream = new PDPageContentStream(document, page)) {
                header(stream, font, artwork, category.id(), course.path("categoryName").asText(category.id()), time);
                table(stream, font);
                int begin = pageIndex * ROWS;
                for (int index = begin; index < Math.min(begin + ROWS, athletes.size()); index++) {
                    int baseline = FIRST_ROW + (index - begin) * ROW_HEIGHT + 20;
                    var athlete = athletes.get(index);
                    cell(stream, font, Integer.toString(index + 1), baseline, 0, 12, MUTED);
                    cell(stream, font, athlete.path("name").asText().toUpperCase(ROMANIAN), baseline, 1, 14, INK);
                    cell(stream, font, athlete.path("club").asText(""), baseline, 2, 12, MUTED);
                    var run = runs.path(athlete.path("id").asText());
                    if (run.path("finished").asBoolean()) {
                        long elapsedMs = run.path("elapsedMs").asLong();
                        int mistakes = run.path("mistakes").asInt();
                        cell(stream, font, formatTime(elapsedMs / 10), baseline, 3, 14, INK);
                        cell(stream, font, Integer.toString(mistakes), baseline, 4, 14, INK);
                        cell(stream, font, formatTime(Standings.courseTime(elapsedMs, mistakes)), baseline, 5, 14, INK);
                    }
                }
                text(stream, font, "Timp final = timp cronometrat + " + Standings.COURSE_PENALTY_SECONDS
                    + " secunde pentru fiecare greșeală.", 570, 24, 10, 585, MUTED);
                text(stream, font, "Fișa " + (pageIndex + 1) + " / " + pages, 570, 755, 10, 63, MUTED);
            }
        }
    }

    private static void header(PDPageContentStream stream, PDFont font, PDImageXObject artwork, String code,
                               String title, CompetitionSchedule.Time time) throws IOException {
        // On this rotated A4 template the logo occupies page coordinates x=85..196, y=704..815.
        // Clip the original artwork so the course and bracket sheets share the same emblem.
        float scale = 0.47f;
        stream.saveGraphicsState();
        stream.addRect(18, 24, 53, 53);
        stream.clip();
        stream.drawImage(artwork, 18 - 85 * scale, 24 - 704 * scale,
            PDRectangle.A4.getWidth() * scale, PDRectangle.A4.getHeight() * scale);
        stream.restoreGraphicsState();

        text(stream, font, "FIȘĂ DE CRONOMETRAJ  /  " + code, 38, 91, 11, 529, MUTED);
        text(stream, font, title, 61, 91, 22, 529, INK);
        stream.setStrokingColor(RULE);
        stream.setLineWidth(0.7f);
        stream.moveTo(25, 649);
        stream.lineTo(66, 649);
        stream.stroke();
        text(stream, font, "START ESTIMAT", 38, 665, 11, 153, MUTED);
        String schedule = time == null ? "Tatami A · __:__" : "Tatami " + time.tatami() + " · " + time.label();
        text(stream, font, schedule, 61, 665, 22, 153, INK);
    }

    private static void table(PDPageContentStream stream, PDFont font) throws IOException {
        int left = EDGES[0];
        int right = EDGES[EDGES.length - 1];
        int bottom = FIRST_ROW + ROWS * ROW_HEIGHT;
        stream.setNonStrokingColor(new Color(0xe9edf1));
        stream.addRect(TABLE_TOP, left, FIRST_ROW - TABLE_TOP, right - left);
        stream.fill();
        stream.setStrokingColor(RULE);
        stream.setLineWidth(0.65f);
        stream.moveTo(TABLE_TOP, left);
        stream.lineTo(TABLE_TOP, right);
        for (int edge : EDGES) {
            stream.moveTo(TABLE_TOP, edge);
            stream.lineTo(bottom, edge);
        }
        for (int row = 0; row <= ROWS; row++) {
            int y = FIRST_ROW + row * ROW_HEIGHT;
            stream.moveTo(y, left);
            stream.lineTo(y, right);
        }
        stream.stroke();
        for (int column = 0; column < HEADINGS.length; column++) {
            cell(stream, font, HEADINGS[column], TABLE_TOP + 17, column, 12, INK);
        }
    }

    private static void cell(PDPageContentStream stream, PDFont font, String value, int baseline, int column,
                             int size, Color color) throws IOException {
        text(stream, font, value, baseline, EDGES[column] + 8, size, EDGES[column + 1] - EDGES[column] - 16, color);
    }

    private static String formatTime(long centiseconds) {
        return String.format(Locale.ROOT, "%02d:%02d,%02d", centiseconds / 6000, centiseconds / 100 % 60, centiseconds % 100);
    }
}
