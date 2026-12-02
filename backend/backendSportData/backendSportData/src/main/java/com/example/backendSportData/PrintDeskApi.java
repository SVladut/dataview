package com.example.backendSportData;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.io.IOException;
import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/print-desk")
class PrintDeskApi {
    private final Access access;
    private final Diplomas diplomas;

    PrintDeskApi(Access access, Diplomas diplomas) {
        this.access = access;
        this.diplomas = diplomas;
    }

    @PostMapping(value = "/login", consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<Void> login(@RequestBody CompetitionApi.Login login, HttpServletRequest request) {
        access.loginPrintDesk(request, login.key());
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/files")
    ResponseEntity<List<Diplomas.Entry>> files(HttpServletRequest request) {
        access.printDesk(request);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(diplomas.list(true));
    }

    @GetMapping("/files/{id}/pdf")
    ResponseEntity<byte[]> pdf(@PathVariable UUID id, HttpServletRequest request) {
        access.printDesk(request);
        return CompetitionApi.pdf(diplomas.download(id));
    }

    @GetMapping("/files/{id}/preview")
    ResponseEntity<List<byte[]>> preview(@PathVariable UUID id, HttpServletRequest request) throws IOException {
        access.printDesk(request);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(diplomas.preview(id));
    }

    @GetMapping("/files/{id}/editor")
    ResponseEntity<Diplomas.Edit> editor(@PathVariable UUID id, HttpServletRequest request) {
        access.printDesk(request);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(diplomas.editor(id));
    }

    @PostMapping(value = "/files/{id}/preview", consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<List<byte[]>> previewDraft(@PathVariable UUID id, @RequestBody Diplomas.Edit edit,
                                             HttpServletRequest request) throws IOException {
        access.printDesk(request);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(diplomas.previewDraft(id, edit));
    }

    @PostMapping(value = "/files/{id}/rebuild", consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<Diplomas.Edit> rebuild(@PathVariable UUID id, @RequestBody Diplomas.Edit edit, HttpServletRequest request) {
        access.printDesk(request);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(diplomas.rebuild(id, edit));
    }

    @PostMapping(value = "/claim", headers = "X-Print-Desk=1")
    ResponseEntity<Diplomas.Claim> claim(HttpServletRequest request) {
        access.printDesk(request);
        return diplomas.claim().map(job -> ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(job))
            .orElseGet(() -> ResponseEntity.noContent().build());
    }

    // Print the stored PDF through the page, including browsers with the PDF viewer disabled.
    @GetMapping("/{id}/pages")
    ResponseEntity<List<byte[]>> pages(@PathVariable UUID id, @RequestHeader("X-Print-Claim") UUID token,
                                       HttpServletRequest request) throws IOException {
        access.printDesk(request);
        var file = diplomas.downloadClaim(id, token);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(DiplomaPdf.renderPages(file.content(), 180));
    }

    @PostMapping("/{id}/begin")
    ResponseEntity<Void> begin(@PathVariable UUID id, @RequestHeader("X-Print-Claim") UUID token, HttpServletRequest request) {
        access.printDesk(request);
        diplomas.begin(id, token);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/{id}/release")
    ResponseEntity<Void> release(@PathVariable UUID id, @RequestHeader("X-Print-Claim") UUID token, HttpServletRequest request) {
        access.printDesk(request);
        diplomas.release(id, token);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/{id}/submitted")
    ResponseEntity<Void> submitted(@PathVariable UUID id, @RequestHeader("X-Print-Claim") UUID token, HttpServletRequest request) {
        access.printDesk(request);
        diplomas.browserSubmitted(id, token);
        return ResponseEntity.noContent().build();
    }

    @PostMapping(value = "/files/{id}/resolve", consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<Void> resolve(@PathVariable UUID id, @RequestBody CompetitionApi.Review review, HttpServletRequest request) {
        access.printDesk(request);
        diplomas.resolve(id, review.printed());
        return ResponseEntity.noContent().build();
    }
}
