package com.example.backendSportData;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

@RestController
class BracketExportApi {
    record ExportRequest(List<String> categories) {}

    private final Categories categories;
    private final CompetitionSchedule schedule;
    private final BracketPdf pdf;
    private final Access access;
    private final TimetableOrder order;

    BracketExportApi(Categories categories, CompetitionSchedule schedule, BracketPdf pdf, Access access, TimetableOrder order) {
        this.categories = categories;
        this.schedule = schedule;
        this.pdf = pdf;
        this.access = access;
        this.order = order;
    }

    @GetMapping("/api/brackets/timetable")
    ResponseEntity<CompetitionSchedule.Timetable> timetable(@RequestParam(defaultValue = "false") boolean recommend) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
            .body(schedule.timetable(categories.dataForExport(), order.read(), recommend));
    }

    @GetMapping("/api/brackets/timetable/progress")
    ResponseEntity<List<Categories.TimetableProgress>> timetableProgress() {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(categories.timetableProgress());
    }

    @GetMapping("/api/operator/timetable")
    ResponseEntity<CompetitionSchedule.Timetable> operatorTimetable(
        @RequestParam(defaultValue = "false") boolean recommend, HttpServletRequest request) {
        access.operator(request);
        return timetable(recommend);
    }

    @PutMapping(value = "/api/operator/timetable", consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<CompetitionSchedule.Timetable> reorder(@RequestBody TimetableOrder.Layout layout,
        @RequestParam(defaultValue = "false") boolean recommend, HttpServletRequest request) {
        access.operator(request);
        if (layout.mats() == null || !layout.mats().keySet().equals(Set.copyOf(TimetableOrder.TATAMIS))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Lista suprafețelor este invalidă.");
        }
        var proposed = new HashSet<String>();
        for (var lane : layout.mats().values()) {
            if (lane == null || lane.stream().anyMatch(id -> id == null || !proposed.add(id))) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Fiecare categorie trebuie să apară o singură dată.");
            }
        }
        var snapshot = categories.dataForExport();
        if (!proposed.equals(schedule.plan(snapshot.catalog(), snapshot.states()).keySet())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Lista categoriilor s-a schimbat. Ordinea actuală a fost reîncărcată.");
        }
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(schedule.timetable(snapshot, order.save(layout), recommend));
    }

    @GetMapping(value = "/api/brackets/timetable/pdf", produces = MediaType.APPLICATION_PDF_VALUE)
    ResponseEntity<byte[]> exportTimetable() throws IOException {
        var timetable = schedule.timetable(categories.dataForExport(), order.read());
        return pdfResponse("VictoryCup-TimeTable.pdf", TimetablePdf.generate(timetable));
    }

    @GetMapping(value = "/api/brackets/timetable/draws/pdf", produces = MediaType.APPLICATION_PDF_VALUE)
    ResponseEntity<byte[]> exportTimetableDraws() throws IOException {
        var snapshot = categories.dataForExport();
        var times = schedule.plan(snapshot.catalog(), snapshot.states(), order.read().mats());
        return exportDraws(snapshot, List.copyOf(times.keySet()), times);
    }

    @PostMapping(value = "/api/brackets/pdf", consumes = MediaType.APPLICATION_JSON_VALUE, produces = MediaType.APPLICATION_PDF_VALUE)
    ResponseEntity<byte[]> export(@RequestBody ExportRequest request) throws IOException {
        var ids = request.categories();
        if (ids == null || ids.isEmpty() || ids.size() > 1024
            || ids.stream().anyMatch(id -> id == null || !id.matches("[A-Za-z0-9_-]{1,40}"))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Lista categoriilor pentru export este invalidă.");
        }
        var snapshot = categories.dataForExport();
        var times = schedule.plan(snapshot.catalog(), snapshot.states(), order.read().mats());
        return exportDraws(snapshot, ids.stream().distinct().toList(), times);
    }

    private ResponseEntity<byte[]> exportDraws(Categories.ExportSnapshot snapshot, List<String> ids,
                                                Map<String, CompetitionSchedule.Time> times) throws IOException {
        var draws = schedule.exportable(snapshot.catalog(), snapshot.states(), ids);
        if (draws.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Categoriile selectate nu au trageri publicate sau liste de start.");
        }
        var unscheduled = new CompetitionSchedule.Time('Z', Integer.MAX_VALUE);
        var ordered = draws.stream().sorted(Comparator
            .comparingInt((Categories.ExportDraw draw) -> times.getOrDefault(draw.id(), unscheduled).tatami())
            .thenComparingInt(draw -> times.getOrDefault(draw.id(), unscheduled).seconds())).toList();
        return pdfResponse("VictoryCup-Trageri.pdf", pdf.generate(ordered, times));
    }

    private static ResponseEntity<byte[]> pdfResponse(String name, byte[] bytes) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).contentType(MediaType.APPLICATION_PDF)
            .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(name).build().toString()).body(bytes);
    }
}
