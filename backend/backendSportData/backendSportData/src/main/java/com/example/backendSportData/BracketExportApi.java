package com.example.backendSportData;

import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.util.List;

@RestController
class BracketExportApi {
    record ExportRequest(List<String> categories) {}

    private final Categories categories;
    private final BracketPdf pdf;

    BracketExportApi(Categories categories, BracketPdf pdf) {
        this.categories = categories;
        this.pdf = pdf;
    }

    @PostMapping(value = "/api/brackets/pdf", consumes = MediaType.APPLICATION_JSON_VALUE, produces = MediaType.APPLICATION_PDF_VALUE)
    ResponseEntity<byte[]> export(@RequestBody ExportRequest request) throws IOException {
        var ids = request.categories();
        if (ids == null || ids.isEmpty() || ids.size() > 1024
            || ids.stream().anyMatch(id -> id == null || !id.matches("[A-Za-z0-9_-]{1,40}"))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Lista categoriilor pentru export este invalidă.");
        }
        var draws = categories.drawsForExport(ids.stream().distinct().toList());
        if (draws.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Categoriile selectate nu mai au trageri publicate.");
        }
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).contentType(MediaType.APPLICATION_PDF)
            .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename("VictoryCup-Trageri.pdf").build().toString())
            .body(pdf.generate(draws));
    }
}
