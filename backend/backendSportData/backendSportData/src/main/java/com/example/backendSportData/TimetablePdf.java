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

import static com.example.backendSportData.BracketPdf.text;

final class TimetablePdf {
    private static final Color INK = new Color(0x162336);
    private static final Color MUTED = new Color(0x47566b);
    private static final Color BAND = new Color(0xe9edf1);
    private static final int ROWS = 19;

    private TimetablePdf() {}

    static byte[] generate(CompetitionSchedule.Timetable timetable) throws IOException {
        try (var document = new PDDocument(); var output = new ByteArrayOutputStream();
             var fontFile = new ClassPathResource("static/fonts/BarlowCondensed-Bold.ttf").getInputStream()) {
            var font = PDType0Font.load(document, fontFile);
            document.getDocumentInformation().setTitle("VictoryCup · TimeTable");
            for (String mat : TimetableOrder.TATAMIS) {
                var categories = timetable.categories().stream().filter(row -> row.tatami() == mat.charAt(0)).toList();
                int pages = Math.max(1, (categories.size() + ROWS - 1) / ROWS);
                for (int index = 0; index < pages; index++) {
                    var page = new PDPage(PDRectangle.A4);
                    page.setRotation(90);
                    document.addPage(page);
                    try (var stream = new PDPageContentStream(document, page)) {
                        text(stream, font, "VictoryCup · Tatami " + mat, 50, 26, 29, 490, INK);
                        text(stream, font, "Pauză de masă  " + timetable.lunchStart() + " – " + timetable.lunchEnd(), 50, 620, 13, 190, MUTED);
                        stream.setNonStrokingColor(BAND);
                        stream.addRect(67, 26, 24, 790);
                        stream.fill();
                        text(stream, font, "Start estimat", 83, 36, 12, 86, MUTED);
                        text(stream, font, "Cod", 83, 146, 12, 86, MUTED);
                        text(stream, font, "Categorie", 83, 250, 12, 550, MUTED);
                        if (categories.isEmpty()) text(stream, font, "Nicio categorie programată.", 115, 36, 14, 730, INK);
                        int first = index * ROWS;
                        for (int row = first; row < Math.min(first + ROWS, categories.size()); row++) {
                            int baseline = 108 + (row - first) * 24;
                            var category = categories.get(row);
                            text(stream, font, category.start(), baseline, 36, 14, 86, INK);
                            text(stream, font, category.categoryId(), baseline, 146, 12, 86, MUTED);
                            text(stream, font, category.categoryName(), baseline, 250, 14, 550, INK);
                            stream.setStrokingColor(BAND);
                            stream.moveTo(baseline + 6, 26);
                            stream.lineTo(baseline + 6, 816);
                            stream.stroke();
                        }
                        text(stream, font, (index + 1) + " / " + pages, 574, 768, 11, 48, MUTED);
                    }
                }
            }
            document.save(output);
            return output.toByteArray();
        }
    }
}
