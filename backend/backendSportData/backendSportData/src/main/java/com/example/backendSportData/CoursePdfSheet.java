package com.example.backendSportData;

import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.font.PDFont;
import org.apache.pdfbox.pdmodel.graphics.image.PDImageXObject;
import org.apache.pdfbox.pdmodel.graphics.state.PDExtendedGraphicsState;
import org.apache.pdfbox.util.Matrix;

import java.awt.Color;
import java.io.IOException;
import java.util.Locale;

import static com.example.backendSportData.BracketPdf.text;

final class CoursePdfSheet {
    private static final Color INK = new Color(0x162336);
    private static final Color MUTED = new Color(0x47566b);
    private static final Color RULE = new Color(0x5b6672);
    private static final Color HEADER_FILL = new Color(0xe9edf1);
    private static final Locale ROMANIAN = Locale.forLanguageTag("ro-RO");
    private static final int ROWS = 14;
    private static final int ROW_HEIGHT = 22;
    private static final int TABLE_TOP = 80;
    private static final int FIRST_ROW = 104;
    private static final int[] EDGES = {24, 60, 281, 468, 603, 680, 818};
    private static final String[] HEADINGS = {"Nr.", "Sportiv", "Club", "Timp cronometrat", "Greșeli", "Timp final"};

    private CoursePdfSheet() {}

    static void print(PDDocument document, PDFont font, PDImageXObject artwork, PDImageXObject watermark,
                      Categories.ExportDraw category, CompetitionSchedule.Time time) throws IOException {
        var course = category.document().path("course");
        var athletes = course.path("athletes");
        var runs = course.path("runs");
        int pages = Math.max(1, (athletes.size() + ROWS - 1) / ROWS);
        var fade = new PDExtendedGraphicsState();
        fade.setNonStrokingAlphaConstant(0.15f);
        for (int pageIndex = 0; pageIndex < pages; pageIndex++) {
            var page = new PDPage(PDRectangle.A4);
            page.setRotation(90);
            document.addPage(page);
            try (var stream = new PDPageContentStream(document, page)) {
                header(stream, font, artwork, category.id(), course.path("categoryName").asText(category.id()), time);
                stream.saveGraphicsState();
                stream.setGraphicsStateParameters(fade);
                // Rotate with the sheet so the logo is upright beneath the timing grid.
                stream.drawImage(watermark, new Matrix(0, 360, -360, 0, 420, 241));
                stream.restoreGraphicsState();
                table(stream, font);
                int begin = pageIndex * ROWS;
                for (int index = begin; index < Math.min(begin + ROWS, athletes.size()); index++) {
                    int baseline = FIRST_ROW + (index - begin) * ROW_HEIGHT + 15;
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
                    + " secunde pentru fiecare greșeală.", 426, 24, 10, 585, MUTED);
                text(stream, font, "Fișa " + (pageIndex + 1) + " / " + pages, 426, 755, 10, 63, MUTED);
                resultsAndSignature(stream, font);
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
        grid(stream, EDGES, TABLE_TOP, FIRST_ROW, ROWS, ROW_HEIGHT);
        for (int column = 0; column < HEADINGS.length; column++) {
            cell(stream, font, HEADINGS[column], TABLE_TOP + 16, column, 12, INK);
        }
    }

    private static void resultsAndSignature(PDPageContentStream stream, PDFont font) throws IOException {
        text(stream, font, "Clasament", 448, 24, 15, 450, INK);
        grid(stream, new int[]{24, 98, 480}, 454, 473, 4, 23);
        text(stream, font, "Loc", 467, 32, 11, 58, INK);
        text(stream, font, "Nume și prenume sportiv", 467, 106, 11, 360, INK);

        text(stream, font, "Arbitru", 498, 508, 15, 310, INK);
        grid(stream, new int[]{508, 672, 818}, 504, 523, 1, 42);
        text(stream, font, "Nume și prenume", 517, 516, 11, 148, INK);
        text(stream, font, "Semnătură", 517, 680, 11, 130, INK);
    }

    private static void grid(PDPageContentStream stream, int[] columns, int top, int firstRow, int rows, int rowHeight)
        throws IOException {
        int left = columns[0];
        int right = columns[columns.length - 1];
        int bottom = firstRow + rows * rowHeight;
        stream.setNonStrokingColor(HEADER_FILL);
        stream.addRect(top, left, firstRow - top, right - left);
        stream.fill();
        stream.setStrokingColor(RULE);
        stream.setLineWidth(0.85f);
        for (int i = 1; i < columns.length - 1; i++) {
            stream.moveTo(top, columns[i]);
            stream.lineTo(bottom, columns[i]);
        }
        for (int row = 0; row < rows; row++) {
            int y = firstRow + row * rowHeight;
            stream.moveTo(y, left);
            stream.lineTo(y, right);
        }
        stream.stroke();
        stream.setStrokingColor(INK);
        stream.setLineWidth(1.25f);
        stream.addRect(top, left, bottom - top, right - left);
        stream.stroke();
    }

    private static void cell(PDPageContentStream stream, PDFont font, String value, int baseline, int column,
                             int size, Color color) throws IOException {
        text(stream, font, value, baseline, EDGES[column] + 8, size, EDGES[column + 1] - EDGES[column] - 16, color);
    }

    private static String formatTime(long centiseconds) {
        return String.format(Locale.ROOT, "%02d:%02d,%02d", centiseconds / 6000, centiseconds / 100 % 60, centiseconds % 100);
    }
}
