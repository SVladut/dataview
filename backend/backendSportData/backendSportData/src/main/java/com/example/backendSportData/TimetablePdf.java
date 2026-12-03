package com.example.backendSportData;

import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.font.PDType0Font;
import org.springframework.core.io.ClassPathResource;

import java.awt.Color;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

import static com.example.backendSportData.BracketPdf.text;

final class TimetablePdf {
    private static final Color INK = new Color(0x162336);
    private static final Color MUTED = new Color(0x47566b);
    private static final Color RULE = new Color(0xdce2ea);
    private static final Color LUNCH_FILL = new Color(0xfff1d2);
    private static final Color LUNCH_INK = new Color(0x784c0f);
    private static final List<Color> ACCENTS = List.of(new Color(0x245c99), new Color(0xa0213c), MUTED);
    private static final float MARGIN = 26;
    private static final float GAP = 14;
    private static final float WIDTH = (PDRectangle.A4.getHeight() - 2 * MARGIN - 2 * GAP) / 3;
    private static final int ROW_TOP = 107;
    private static final int ROW_HEIGHT = 27;
    private static final int ROWS = 16;

    private TimetablePdf() {}

    static byte[] generate(CompetitionSchedule.Timetable timetable) throws IOException {
        try (var document = new PDDocument(); var output = new ByteArrayOutputStream();
             var fontFile = new ClassPathResource("static/fonts/BarlowCondensed-Bold.ttf").getInputStream()) {
            var font = PDType0Font.load(document, fontFile);
            document.getDocumentInformation().setTitle("VictoryCup · TimeTable");
            var columns = TimetableOrder.TATAMIS.stream().map(mat -> rowsForMat(timetable, mat.charAt(0))).toList();
            int rows = columns.stream().mapToInt(List::size).max().orElse(0);
            int pages = Math.max(1, (rows + ROWS - 1) / ROWS);
            String lunch = timetable.lunchStart() + " – " + timetable.lunchEnd();
            for (int index = 0; index < pages; index++) {
                var page = new PDPage(PDRectangle.A4);
                page.setRotation(90);
                document.addPage(page);
                try (var stream = new PDPageContentStream(document, page)) {
                    text(stream, font, "VICTORYCUP", 36, MARGIN, 11, 160, MUTED);
                    text(stream, font, "TimeTable", 66, MARGIN, 32, 230, INK);
                    text(stream, font, "Start competiție   " + timetable.opening(), 43, 644, 13, 171, INK);
                    text(stream, font, "Pauză de masă   " + lunch, 61, 644, 12, 171, MUTED);
                    for (int column = 0; column < columns.size(); column++) {
                        printColumn(stream, font, columns.get(column), column, index * ROWS, lunch);
                    }
                    text(stream, font, "Ore estimate de start", 569, MARGIN, 10, 180, MUTED);
                    text(stream, font, (index + 1) + " / " + pages, 569, 779, 11, 36, MUTED);
                }
            }
            document.save(output);
            return output.toByteArray();
        }
    }

    private record Row(CompetitionSchedule.ScheduledCategory category) {}

    private static List<Row> rowsForMat(CompetitionSchedule.Timetable timetable, char mat) {
        var rows = new ArrayList<Row>();
        boolean lunchAdded = false;
        for (var category : timetable.categories()) {
            if (category.tatami() != mat) continue;
            if (!lunchAdded && category.afterLunch()) {
                rows.add(new Row(null));
                lunchAdded = true;
            }
            rows.add(new Row(category));
        }
        if (!lunchAdded && !rows.isEmpty()) rows.add(new Row(null));
        return rows;
    }

    private static void printColumn(PDPageContentStream stream, PDType0Font font, List<Row> rows, int column,
                                    int first, String lunch) throws IOException {
        float left = MARGIN + column * (WIDTH + GAP);
        Color accent = ACCENTS.get(column);
        stream.setNonStrokingColor(accent);
        stream.addRect(76, left, 3, WIDTH);
        stream.fill();
        stream.setNonStrokingColor(INK);
        stream.addRect(79, left, ROW_TOP - 79, WIDTH);
        stream.fill();
        text(stream, font, "Tatami " + TimetableOrder.TATAMIS.get(column), 99, left + 10, 20, WIDTH - 20, Color.WHITE);

        int limit = Math.min(first + ROWS, rows.size());
        int visible = Math.max(0, limit - first);
        if (rows.isEmpty() && first == 0) {
            text(stream, font, "Nicio categorie programată.", ROW_TOP + 17, left + 10, 11, WIDTH - 20, MUTED);
            visible = 1;
        }
        for (int index = first; index < limit; index++) {
            int top = ROW_TOP + (index - first) * ROW_HEIGHT;
            var category = rows.get(index).category();
            if (category == null) {
                stream.setNonStrokingColor(LUNCH_FILL);
                stream.addRect(top, left, ROW_HEIGHT, WIDTH);
                stream.fill();
                text(stream, font, lunch, top + 18, left + 10, 12, 70, LUNCH_INK);
                text(stream, font, "Pauză de masă", top + 18, left + 92, 12, WIDTH - 102, LUNCH_INK);
            } else {
                text(stream, font, category.start(), top + 17, left + 10, 15, 54, accent);
                text(stream, font, category.categoryId(), top + 10, left + 70, 9, WIDTH - 80, MUTED);
                text(stream, font, category.categoryName(), top + 22, left + 70, 12, WIDTH - 80, INK);
            }
            stream.setStrokingColor(RULE);
            stream.moveTo(top + ROW_HEIGHT, left);
            stream.lineTo(top + ROW_HEIGHT, left + WIDTH);
            stream.stroke();
        }
        if (visible > 0) {
            stream.setStrokingColor(RULE);
            stream.addRect(ROW_TOP, left, visible * ROW_HEIGHT, WIDTH);
            stream.stroke();
        }
    }
}
