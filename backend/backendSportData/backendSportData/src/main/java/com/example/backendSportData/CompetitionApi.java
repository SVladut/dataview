package com.example.backendSportData;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.DigestUtils;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.context.request.WebRequest;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;
import java.io.IOException;

@RestController
@RequestMapping("/api")
class CompetitionApi {
    record Login(String key) {}
    record Review(boolean printed) {}
    record DisplayUpdate(String tatami, Displays.Snapshot snapshot) {}
    record CategoryUpdate(long revision, JsonNode document, DisplayUpdate display, Boolean requireReview) {}
    record ResultConfirmation(long revision, String tatami) {}
    record DrawReplacement(long revision, JsonNode draw) {}
    record CategorySplit(long revision, String catalogTag, List<JsonNode> draws, List<JsonNode> courses) {}
    record CancelSplit(long revision) {}
    record Statistics(JsonNode athletes, JsonNode categories, JsonNode report) {}
    record LiveResults(List<Diplomas.Completion> completions, long serverTime) {}

    private final Access access;
    private final Registrations registrations;
    private final Categories categories;
    private final Diplomas diplomas;
    private final Displays displays;

    CompetitionApi(Access access, Registrations registrations, Categories categories, Diplomas diplomas, Displays displays) {
        this.access = access;
        this.registrations = registrations;
        this.categories = categories;
        this.diplomas = diplomas;
        this.displays = displays;
    }

    @PostMapping(value = "/operator/login", consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<Void> login(@RequestBody Login body, HttpServletRequest request) {
        access.login(request, body.key());
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/registrations")
    ResponseEntity<JsonNode> registrations(@RequestParam(defaultValue = "false") boolean withTotals, WebRequest request) {
        var catalog = registrations.catalog();
        if (withTotals) {
            var document = (ObjectNode) catalog.document();
            document.set("statisticsTotals", catalog.statistics().path("totals"));
            document.set("statisticsCategories", catalog.statistics().path("categoryTotals"));
            if (document.path("detailsPublished").asBoolean(true)) {
                var groups = categories.publishedGroups();
                document.set("categoryGroups", groups);
                String groupVersion = DigestUtils.md5DigestAsHex(groups.toString().getBytes(StandardCharsets.UTF_8));
                return conditional(request, catalog.etag("overview-" + groupVersion), document);
            }
            return conditional(request, catalog.etag("overview"), document);
        }
        return conditional(request, catalog.etag("registrations"), catalog.document());
    }

    @GetMapping("/statistics")
    ResponseEntity<Statistics> statistics(WebRequest request) {
        var catalog = registrations.catalog();
        var document = catalog.document();
        return conditional(request, catalog.etag("statistics"),
            new Statistics(document.path("athletes"), document.path("categories"), catalog.statistics()));
    }

    @PutMapping(value = "/registrations", consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<Void> importRegistrations(@RequestBody JsonNode data, HttpServletRequest request) {
        access.importRegistrations(request);
        registrations.update(data);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/categories/{id}/state")
    ResponseEntity<Categories.Snapshot> category(@PathVariable String id) {
        return noCache(categories.read(id));
    }

    @GetMapping("/brackets")
    ResponseEntity<List<Categories.PublishedDraw>> brackets(@RequestParam(defaultValue = "false") boolean withRosters) {
        return noCache(categories.publishedDraws(withRosters));
    }

    @PostMapping(value = "/categories/merge", consumes = MediaType.APPLICATION_JSON_VALUE)
    @Transactional
    ResponseEntity<Void> merge(@RequestBody Categories.MergeRequest body, HttpServletRequest request) {
        access.operator(request);
        categories.merge(body);
        displays.clearPreviousDraws(body.sourceId(), null);
        displays.clearPreviousDraws(body.destinationId(), null);
        displays.clearGroupSelections(body.sourceId());
        displays.clearGroupSelections(body.destinationId());
        return ResponseEntity.noContent().build();
    }

    @PostMapping(value = "/athletes/adjust", consumes = MediaType.APPLICATION_JSON_VALUE)
    @Transactional
    ResponseEntity<Void> adjustAthlete(@RequestBody Categories.AthleteChange body, HttpServletRequest request) {
        access.operator(request);
        categories.adjustAthlete(body);
        displays.clearPreviousDraws(Categories.playedCode(body.source()), null);
        if (body.destination() != null) displays.clearPreviousDraws(Categories.playedCode(body.destination()), null);
        return ResponseEntity.noContent().build();
    }

    @PostMapping(value = "/athletes/add", consumes = MediaType.APPLICATION_JSON_VALUE)
    @Transactional
    ResponseEntity<Void> addAthlete(@RequestBody Categories.AthleteAddition body, HttpServletRequest request) {
        access.operator(request);
        categories.addAthlete(body);
        displays.clearPreviousDraws(Categories.playedCode(body.destination()), null);
        return ResponseEntity.noContent().build();
    }

    @PostMapping(value = "/categories/{id}/split", consumes = MediaType.APPLICATION_JSON_VALUE)
    @Transactional
    ResponseEntity<Categories.Snapshot> split(@PathVariable String id, @RequestBody CategorySplit body, HttpServletRequest request) {
        access.operator(request);
        var snapshot = categories.split(id, body.revision(), body.catalogTag(), body.draws(), body.courses());
        displays.clearPreviousDraws(id, null);
        return noCache(snapshot);
    }

    @PostMapping(value = "/categories/{id}/cancel-split", consumes = MediaType.APPLICATION_JSON_VALUE)
    @Transactional
    ResponseEntity<Categories.Snapshot> cancelSplit(@PathVariable String id, @RequestBody CancelSplit body, HttpServletRequest request) {
        access.operator(request);
        var snapshot = categories.cancelSplit(id, body.revision());
        displays.clearGroupSelections(id);
        return noCache(snapshot);
    }

    @PostMapping(value = "/categories/{id}/redraw", consumes = MediaType.APPLICATION_JSON_VALUE)
    @Transactional
    ResponseEntity<Categories.Snapshot> redraw(@PathVariable String id, @RequestBody DrawReplacement body, HttpServletRequest request) {
        access.operator(request);
        var snapshot = categories.redraw(id, body.revision(), body.draw());
        displays.clearPreviousDraws(id, snapshot.document().path("draw").path("drawId").asText());
        return noCache(snapshot);
    }

    @PutMapping(value = "/categories/{id}/state", consumes = MediaType.APPLICATION_JSON_VALUE)
    @Transactional
    ResponseEntity<Categories.Snapshot> category(@PathVariable String id, @RequestBody CategoryUpdate body, HttpServletRequest request) {
        access.operator(request);
        var display = body.display();
        if (display != null && (display.snapshot() == null || display.snapshot().selection() == null
            || !id.equals(display.snapshot().selection().category()))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Ecranul public trebuie să urmărească meciul din această categorie.");
        }
        var update = new Categories.Snapshot(body.revision(), body.document());
        var snapshot = Boolean.TRUE.equals(body.requireReview()) ? categories.writeForReview(id, update) : categories.write(id, update);
        if (display != null) displays.publish(display.tatami(), display.snapshot());
        return noCache(snapshot);
    }

    @GetMapping("/operator/categories/{id}/results")
    ResponseEntity<Categories.Review> reviewResults(@PathVariable String id, HttpServletRequest request) {
        access.operator(request);
        return noCache(categories.review(id));
    }

    @PostMapping(value = "/operator/categories/{id}/results", consumes = MediaType.APPLICATION_JSON_VALUE)
    @Transactional
    ResponseEntity<Void> confirmResults(@PathVariable String id, @RequestBody ResultConfirmation body, HttpServletRequest request) {
        access.operator(request);
        if (body.tatami() == null || !body.tatami().matches("[123]")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Alege unul dintre cele trei tatamiuri.");
        }
        var confirmed = categories.confirmResults(id, body.revision());
        if (confirmed != null) displays.presentResults(body.tatami(), id, confirmed);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/displays/{tatami}")
    ResponseEntity<Displays.Snapshot> display(@PathVariable String tatami) {
        return noCache(displays.read(tatami));
    }

    @GetMapping("/displays/{tatami}/view")
    ResponseEntity<Displays.View> displayView(@PathVariable String tatami) {
        return noCache(displays.view(tatami));
    }

    @PutMapping(value = "/displays/{tatami}", consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<Displays.Snapshot> display(@PathVariable String tatami, @RequestBody Displays.Snapshot body, HttpServletRequest request) {
        access.operator(request);
        return noCache(displays.publish(tatami, body));
    }

    @GetMapping("/rankings")
    ResponseEntity<MedalRankings.Report> rankings() {
        return noCache(categories.medalRankings());
    }

    @PostMapping("/operator/rankings/club-diplomas")
    ResponseEntity<Diplomas.RankingBatch> queueClubDiplomas(HttpServletRequest request) {
        access.operator(request);
        return noCache(diplomas.enqueueClubRankings(categories::medalRankings));
    }

    @PostMapping("/operator/rankings/best-athlete-diplomas")
    ResponseEntity<Diplomas.RankingBatch> queueBestAthletes(HttpServletRequest request) {
        access.operator(request);
        return noCache(diplomas.enqueueBestAthletes(categories::medalRankings));
    }

    @GetMapping("/live/results")
    ResponseEntity<LiveResults> liveResults() {
        return noCache(new LiveResults(diplomas.completions(), System.currentTimeMillis()));
    }

    @GetMapping("/operator/diplomas")
    ResponseEntity<List<Diplomas.Entry>> diplomas(HttpServletRequest request) {
        access.operator(request);
        return noCache(diplomas.list(false));
    }

    @GetMapping("/operator/diplomas/{id}/pdf")
    ResponseEntity<byte[]> diploma(@PathVariable UUID id, HttpServletRequest request) {
        access.operator(request);
        return pdf(diplomas.download(id));
    }

    @GetMapping("/operator/diplomas/{id}/preview")
    ResponseEntity<List<byte[]>> diplomaPreview(@PathVariable UUID id, HttpServletRequest request) throws IOException {
        access.operator(request);
        return noCache(diplomas.preview(id));
    }

    @GetMapping("/operator/diplomas/{id}/editor")
    ResponseEntity<Diplomas.Edit> diplomaEditor(@PathVariable UUID id, HttpServletRequest request) {
        access.operator(request);
        return noCache(diplomas.editor(id));
    }

    @PostMapping(value = "/operator/diplomas/{id}/preview", consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<List<byte[]>> diplomaDraft(@PathVariable UUID id, @RequestBody Diplomas.Edit edit,
                                            HttpServletRequest request) throws IOException {
        access.operator(request);
        return noCache(diplomas.previewDraft(id, edit));
    }

    @PostMapping(value = "/operator/diplomas/{id}/rebuild", consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<Diplomas.Edit> rebuildDiploma(@PathVariable UUID id, @RequestBody Diplomas.Edit edit, HttpServletRequest request) {
        access.operator(request);
        return noCache(diplomas.rebuild(id, edit));
    }

    @PostMapping(value = "/operator/diplomas/{id}/resolve", consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<Void> resolve(@PathVariable UUID id, @RequestBody Review review, HttpServletRequest request) {
        access.operator(request);
        diplomas.resolve(id, review.printed());
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/print/claim")
    ResponseEntity<Diplomas.Claim> claim(HttpServletRequest request) {
        access.printer(request);
        return diplomas.claim().map(CompetitionApi::noCache).orElseGet(() -> ResponseEntity.noContent().build());
    }

    @GetMapping("/print/{id}/pdf")
    ResponseEntity<byte[]> printPdf(@PathVariable UUID id, @RequestHeader("X-Print-Claim") UUID token, HttpServletRequest request) {
        access.printer(request);
        return pdf(diplomas.downloadClaim(id, token));
    }

    @PostMapping("/print/{id}/begin")
    ResponseEntity<Void> begin(@PathVariable UUID id, @RequestHeader("X-Print-Claim") UUID token, HttpServletRequest request) {
        access.printer(request);
        diplomas.begin(id, token);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/print/{id}/complete")
    ResponseEntity<Void> complete(@PathVariable UUID id, @RequestHeader("X-Print-Claim") UUID token, HttpServletRequest request) {
        access.printer(request);
        diplomas.complete(id, token);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/print/{id}/failed")
    ResponseEntity<Void> failed(@PathVariable UUID id, @RequestHeader("X-Print-Claim") UUID token, HttpServletRequest request) {
        access.printer(request);
        diplomas.failed(id, token);
        return ResponseEntity.noContent().build();
    }

    static ResponseEntity<byte[]> pdf(Diplomas.File file) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).contentType(MediaType.APPLICATION_PDF)
            .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename("Rezultate-" + file.categoryId() + ".pdf").build().toString())
            .body(file.content());
    }

    private static <T> ResponseEntity<T> noCache(T body) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(body);
    }

    private static <T> ResponseEntity<T> conditional(WebRequest request, String etag, T body) {
        if (request.checkNotModified(etag)) return ResponseEntity.status(304).eTag(etag).cacheControl(CacheControl.noCache()).build();
        return ResponseEntity.ok().eTag(etag).cacheControl(CacheControl.noCache()).body(body);
    }
}
