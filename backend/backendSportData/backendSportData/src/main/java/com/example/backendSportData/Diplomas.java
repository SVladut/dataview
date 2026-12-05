package com.example.backendSportData;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.Locale;
import java.util.function.Supplier;
import java.io.IOException;

@Service
class Diplomas {
    static final String CLUB_RANKINGS = "clasament-cluburi";
    static final List<String> RANKING_CATEGORIES = List.of(CLUB_RANKINGS, AthleteAward.MALE.categoryId, AthleteAward.FEMALE.categoryId);
    private static final String CLUB_RANKINGS_LABEL = "Clasament pe cluburi";

    record Claim(UUID id, UUID token, String categoryId) {}
    record RankingBatch(int count, boolean changed) {}
    record Completion(String categoryId, long completedAt) {}
    record File(String categoryId, byte[] content) {}
    record Entry(UUID id, String categoryId, String categoryName, LocalDateTime resultAt, boolean active,
                 boolean printed, String status, LocalDateTime printedAt, String printError, long revision) {}
    record Draft(String categoryName, LocalDate date, List<Standings.DiplomaPage> pages) {}
    record Edit(long revision, Draft document) {}
    private record Saved(String categoryId, String categoryName, String key, LocalDateTime resultAt, boolean active,
                         String status, long revision, String document) {}
    private record StoredPdf(Saved saved, byte[] content) {}
    private static final String PDF_QUERY = """
        select category_id, category_name, podium_key, result_at, active, status, revision, editable_document, pdf
        from victorycup_diplomas where id = :id
        """;
    private static final ZoneId BUCHAREST = ZoneId.of("Europe/Bucharest");

    private final JdbcClient jdbc;
    private final DiplomaPdf pdf;
    private final JsonMapper json;

    Diplomas(JdbcClient jdbc, DiplomaPdf pdf, JsonMapper json) {
        this.jdbc = jdbc;
        this.pdf = pdf;
        this.json = json;
    }

    private void lockRanking(String categoryId) {
        // The print queue requires a category row. Lock this reserved row before reading the standings.
        jdbc.sql("""
            insert into victorycup_category_state (category_id, document) values (:category, json_object())
            on duplicate key update category_id = :category
            """).param("category", categoryId).update();
    }

    @Transactional(isolation = Isolation.REPEATABLE_READ)
    RankingBatch enqueueClubRankings(Supplier<MedalRankings.Report> rankings) {
        lockRanking(CLUB_RANKINGS);
        var pages = rankings.get().clubs().stream()
            .map(club -> new Standings.DiplomaPage(club.name(), club.name(), club.rank())).toList();
        if (pages.isEmpty()) throw error(HttpStatus.CONFLICT, "Nu sunt cluburi în clasament.");
        boolean changed = queue(CLUB_RANKINGS, CLUB_RANKINGS_LABEL, new Standings.Result("VICTORY CUP", null, pages));
        return new RankingBatch(pages.size(), changed);
    }

    @Transactional(isolation = Isolation.REPEATABLE_READ)
    RankingBatch enqueueBestAthletes(Supplier<MedalRankings.Report> rankings) {
        for (var award : AthleteAward.values()) lockRanking(award.categoryId);
        var winners = rankings.get().bestAthletes();
        if (winners.isEmpty()) throw error(HttpStatus.CONFLICT, "Nu există încă punctaje confirmate pentru aceste diplome.");
        int count = 0;
        boolean changed = false;
        for (var award : AthleteAward.values()) {
            var pages = winners.getOrDefault(award, List.of()).stream()
                .map(row -> new Standings.DiplomaPage(row.name(), String.join(" · ", row.clubs()), 1)).toList();
            if (pages.isEmpty()) {
                supersede(award.categoryId);
            } else {
                changed |= queue(award.categoryId, award.title, new Standings.Result("VICTORY CUP", null, pages));
                count += pages.size();
            }
        }
        return new RankingBatch(count, changed);
    }

    void synchronize(String category, Standings.Result result) {
        if (result == null) {
            supersede(category);
            return;
        }
        queue(category, result.categoryName(), result);
    }

    private boolean queue(String category, String label, Standings.Result result) {
        String key = signature(category, result);
        var previous = jdbc.sql("select podium_key from victorycup_diplomas where category_id = :category and active")
            .param("category", category).query(String.class).optional();
        if (previous.filter(key::equals).isPresent()) return false;
        supersede(category);
        int reactivated = jdbc.sql("""
            update victorycup_diplomas set active = true,
              status = case when status = 'superseded' then 'pending' else status end
            where category_id = :category and podium_key = :key
            """).param("category", category).param("key", key).update();
        if (reactivated != 0) return true;
        Instant date = result.date() == null ? Instant.now() : result.date();
        jdbc.sql("""
            insert into victorycup_diplomas (id, category_id, category_name, podium_key, result_at, pdf, editable_document)
            values (:id, :category, :name, :key, :date, :pdf, :document)
            """).params(Map.of("id", UUID.randomUUID().toString(), "category", category, "name", label,
                "key", key, "date", LocalDateTime.ofInstant(date, ZoneOffset.UTC), "pdf", pdf.generate(category, result, date),
                "document", json.writeValueAsString(new Draft(DiplomaPdf.categoryTitle(result.categoryName()),
                    LocalDate.ofInstant(date, BUCHAREST), result.pages())))).update();
        return true;
    }

    private void supersede(String category) {
        jdbc.sql("""
            update victorycup_diplomas set active = false,
              claim_token = case when status = 'claimed' then null else claim_token end,
              lease_until = case when status = 'claimed' then null else lease_until end,
              status = case when status in ('pending', 'claimed') then 'superseded' else status end
            where category_id = :category and active
            """).param("category", category).update();
    }

    private String signature(String category, Standings.Result result) {
        String identity = json.writeValueAsString(List.of(result.categoryName(), result.pages()));
        // O grupă recreată are diplome proprii chiar dacă podiumul coincide cu cel retras.
        var lastWithdrawal = jdbc.sql("""
            select h.revision from victorycup_split_history h join victorycup_category_state s using (category_id)
            where h.category_id = :category and s.parent_category_id is not null order by h.revision desc limit 1
            """).param("category", category).query(Long.class).optional();
        if (lastWithdrawal.isPresent()) identity = lastWithdrawal.get() + ":" + identity;
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(identity.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException error) {
            throw new IllegalStateException(error);
        }
    }

    List<Completion> completions() {
        return jdbc.sql("""
            select category_id, cast(unix_timestamp(created_at) * 1000 as signed) as completed_at
            from victorycup_diplomas where active and category_id not in (:rankingCategories)
            """).param("rankingCategories", RANKING_CATEGORIES).query(Completion.class).list();
    }

    List<Entry> list(boolean history) {
        return jdbc.sql("""
            select id, category_id, category_name, result_at, active, printed, status, printed_at,
                   revision, case when status = 'printing' and lease_until < now()
                        then 'Confirmarea a expirat. Verifică imprimanta înainte de a relua.'
                        else print_error end print_error
            from victorycup_diplomas where :history or active or status in ('review', 'printing') order by created_at desc
            """).param("history", history).query(Entry.class).list();
    }

    File download(UUID id) {
        return jdbc.sql(PDF_QUERY).param("id", id.toString())
            .query(Diplomas::storedPdf).optional().map(this::printableFile)
            .orElseThrow(() -> error(HttpStatus.NOT_FOUND, "Diploma nu există."));
    }

    private static StoredPdf storedPdf(ResultSet rs, int row) throws SQLException {
        return new StoredPdf(readSaved(rs, row), rs.getBytes("pdf"));
    }

    private File printableFile(StoredPdf stored) {
        var saved = stored.saved();
        if (!DiplomaPdf.categoryTitle(saved.categoryName()).equals(saved.categoryName())
            && (saved.document() != null || saved.active())) {
            try {
                var previous = draft(saved);
                var current = printableDraft(previous);
                if (!current.equals(previous)) return new File(saved.categoryId(), generateDraft(saved.categoryId(), current));
            } catch (ResponseStatusException error) {
                // A legacy copy can only be rebuilt from a draft or its matching official result.
                if (!error.getStatusCode().equals(HttpStatus.CONFLICT) || saved.active()) throw error;
            }
        }
        return new File(saved.categoryId(), stored.content());
    }

    List<byte[]> preview(UUID id) throws IOException {
        return DiplomaPdf.renderPages(download(id).content(), 110);
    }

    Edit editor(UUID id) {
        var saved = saved(id, false);
        requireActive(saved);
        return new Edit(saved.revision(), printableDraft(draft(saved)));
    }

    List<byte[]> previewDraft(UUID id, Edit edit) throws IOException {
        var saved = saved(id, false);
        checkEdit(saved, edit);
        var draft = validate(edit.document(), saved.categoryId());
        return DiplomaPdf.renderPages(generateDraft(saved.categoryId(), draft), 110);
    }

    @Transactional
    Edit rebuild(UUID id, Edit edit) {
        String category = saved(id, false).categoryId();
        // Use the same lock order as category result updates, before touching the print queue.
        jdbc.sql("select category_id from victorycup_category_state where category_id = :category for update")
            .param("category", category).query(String.class).single();
        var saved = saved(id, true);
        checkEdit(saved, edit);
        if (saved.status().equals("printing") || saved.status().equals("review")) {
            throw error(HttpStatus.CONFLICT, "Confirmă mai întâi imprimarea exemplarului existent, apoi redeschide editorul.");
        }
        var draft = validate(edit.document(), category);
        String label = RANKING_CATEGORIES.contains(category) || draft.categoryName().equals(DiplomaPdf.categoryTitle(saved.categoryName()))
            ? saved.categoryName() : draft.categoryName();
        byte[] content = generateDraft(category, draft);
        jdbc.sql("""
            insert into victorycup_diploma_edits
              (diploma_id, revision, document, pdf, category_name, result_at, printed, status, printed_at)
            select id, revision, :document, pdf, category_name, result_at, printed, status, printed_at
            from victorycup_diplomas where id = :id
            """).param("id", id.toString()).param("document", json.writeValueAsString(draft(saved))).update();
        jdbc.sql("""
            update victorycup_diplomas set revision = revision + 1, category_name = :name,
              result_at = :date, pdf = :pdf, editable_document = :document,
              status = 'pending', printed = false, printed_at = null, print_error = null,
              claim_token = null, lease_until = null
            where id = :id
            """).param("id", id.toString()).param("name", label)
            .param("date", LocalDateTime.ofInstant(draft.date().atStartOfDay(BUCHAREST).toInstant(), ZoneOffset.UTC))
            .param("pdf", content).param("document", json.writeValueAsString(draft)).update();
        return new Edit(saved.revision() + 1, draft);
    }

    private Saved saved(UUID id, boolean lock) {
        return jdbc.sql("""
            select category_id, category_name, podium_key, result_at, active, status, revision, editable_document
            from victorycup_diplomas where id = :id
            """ + (lock ? " for update" : "")).param("id", id.toString())
            .query(Diplomas::readSaved).optional()
            .orElseThrow(() -> error(HttpStatus.NOT_FOUND, "Diploma nu există."));
    }

    private static Saved readSaved(ResultSet rs, int row) throws SQLException {
        return new Saved(rs.getString("category_id"), rs.getString("category_name"), rs.getString("podium_key"),
            rs.getObject("result_at", LocalDateTime.class), rs.getBoolean("active"),
            rs.getString("status"), rs.getLong("revision"), rs.getString("editable_document"));
    }

    private Draft draft(Saved saved) {
        if (saved.document() != null) return json.readValue(saved.document(), Draft.class);
        // Existing PDFs predate editable snapshots. Recover only the matching official result.
        var state = jdbc.sql("select document from victorycup_category_state where category_id = :category")
            .param("category", saved.categoryId()).query(String.class).single();
        var result = Standings.from(saved.categoryId(), json.readTree(state));
        if (result == null || !signature(saved.categoryId(), result).equals(saved.key())) {
            throw error(HttpStatus.CONFLICT, "Datele inițiale ale diplomei nu mai corespund rezultatului categoriei. Reîncarcă lista.");
        }
        return new Draft(result.categoryName(), LocalDate.ofInstant(saved.resultAt().toInstant(ZoneOffset.UTC), BUCHAREST), result.pages());
    }

    private byte[] generateDraft(String category, Draft draft) {
        Instant date = draft.date().atStartOfDay(BUCHAREST).toInstant();
        return pdf.generate(category, new Standings.Result(draft.categoryName(), date, draft.pages()), date);
    }

    private static Draft printableDraft(Draft draft) {
        return new Draft(DiplomaPdf.categoryTitle(draft.categoryName()), draft.date(), draft.pages());
    }

    static Draft validate(Draft draft) {
        return validate(draft, "");
    }

    private static Draft validate(Draft draft, String categoryId) {
        boolean clubRankings = CLUB_RANKINGS.equals(categoryId);
        boolean athleteAward = AthleteAward.forDiploma(categoryId) != null;
        if (draft == null || draft.date() == null || draft.date().getYear() < 1900 || draft.date().getYear() > 2100
            || draft.pages() == null || draft.pages().isEmpty() || (!clubRankings && !athleteAward && draft.pages().size() > 40)) {
            throw error(HttpStatus.BAD_REQUEST, clubRankings || athleteAward ? "Completează data și cel puțin o diplomă."
                : "Completează data și cel puțin o diplomă (maximum 40).");
        }
        String category = text(DiplomaPdf.categoryTitle(text(draft.categoryName(), "categoria")), "categoria");
        int lastPlace = athleteAward ? 1 : clubRankings ? draft.pages().size() : 3;
        var pages = draft.pages().stream().map(page -> {
            if (page == null || page.place() < 1 || page.place() > lastPlace) {
                if (athleteAward) throw error(HttpStatus.BAD_REQUEST, "Distincția se acordă pentru primul loc.");
                throw error(HttpStatus.BAD_REQUEST, clubRankings ? "Locul trebuie să fie între 1 și " + lastPlace + "."
                    : "Locul trebuie să fie 1, 2 sau 3.");
            }
            String name = text(page.name(), clubRankings ? "numele clubului" : "numele sportivului");
            return new Standings.DiplomaPage(name.toUpperCase(Locale.forLanguageTag("ro-RO")),
                text(page.club(), "clubul"), page.place());
        }).toList();
        return new Draft(category, draft.date(), pages);
    }

    private static String text(String value, String field) {
        if (value == null || value.isBlank() || value.length() > 240 || value.codePoints().anyMatch(Character::isISOControl)) {
            throw error(HttpStatus.BAD_REQUEST, "Completează " + field + " (maximum 240 de caractere).");
        }
        return value.trim();
    }

    private static void requireActive(Saved saved) {
        if (!saved.active()) throw error(HttpStatus.CONFLICT, "Această versiune a fost înlocuită. Deschide diploma activă din listă.");
    }

    private static void checkEdit(Saved saved, Edit edit) {
        requireActive(saved);
        if (edit == null || saved.revision() != edit.revision()) {
            throw error(HttpStatus.CONFLICT, "Diploma a fost modificată între timp. Redeschide editorul pentru datele actuale.");
        }
    }

    @Transactional
    Optional<Claim> claim() {
        UUID token = UUID.randomUUID();
        var job = jdbc.sql("""
            select id, category_id from victorycup_diplomas
            where active and not printed and (status = 'pending' or (status = 'claimed' and lease_until < now(3)))
            order by created_at, id limit 1 for update skip locked
            """).query((rs, row) -> new Claim(UUID.fromString(rs.getString("id")), token, rs.getString("category_id"))).optional();
        job.ifPresent(claim -> jdbc.sql("""
            update victorycup_diplomas set status = 'claimed', claim_token = :token, lease_until = now(3) + interval 5 minute
            where id = :id
            """).param("token", token.toString()).param("id", claim.id().toString()).update());
        return job;
    }

    File downloadClaim(UUID id, UUID token) {
        return jdbc.sql(PDF_QUERY + """
            and claim_token = :token
              and active and status = 'claimed' and lease_until >= now()
            """).param("id", id.toString()).param("token", token.toString())
            .query(Diplomas::storedPdf).optional().map(this::printableFile)
            .orElseThrow(() -> error(HttpStatus.CONFLICT, "Rezervarea diplomei a expirat."));
    }

    void release(UUID id, UUID token) {
        change("""
            update victorycup_diplomas set status = 'pending', claim_token = null, lease_until = null
            where id = :id and claim_token = :token and status = 'claimed'
            """, id, token);
    }

    void begin(UUID id, UUID token) {
        change("""
            update victorycup_diplomas set status = 'printing', lease_until = now(3) + interval 10 minute
            where id = :id and claim_token = :token and active and status = 'claimed' and lease_until >= now()
            """, id, token);
    }

    void complete(UUID id, UUID token) {
        change("""
            update victorycup_diplomas set status = 'printed', printed = true, printed_at = coalesce(printed_at, now()),
              lease_until = null, print_error = null
            where id = :id and claim_token = :token and status in ('printing','printed')
            """, id, token);
    }

    void failed(UUID id, UUID token) {
        change("""
            update victorycup_diplomas set status = 'review', lease_until = null,
              print_error = 'Imprimarea nu a fost confirmată. Verifică imprimanta înainte de a relua.'
            where id = :id and claim_token = :token and status = 'printing'
            """, id, token);
    }

    void browserSubmitted(UUID id, UUID token) {
        change("""
            update victorycup_diplomas set status = 'review', lease_until = null,
              print_error = 'Cererea a fost trimisă browserului. Verifică exemplarul înainte de confirmare.'
            where id = :id and claim_token = :token and status = 'printing'
            """, id, token);
    }

    void resolve(UUID id, boolean printed) {
        int changed = jdbc.sql("""
            update victorycup_diplomas set status = case when :printed then 'printed' when active then 'pending' else 'superseded' end,
              printed = :printed, printed_at = case when :printed then now() else null end,
              claim_token = null, lease_until = null, print_error = null
            where id = :id and (status = 'review' or (status = 'printing' and lease_until < now()))
            """).param("id", id.toString()).param("printed", printed).update();
        if (changed != 1) throw error(HttpStatus.CONFLICT, "Diploma nu poate fi modificată în starea curentă.");
    }

    private void change(String sql, UUID id, UUID token) {
        if (jdbc.sql(sql).param("id", id.toString()).param("token", token.toString()).update() != 1) {
            throw error(HttpStatus.CONFLICT, "Starea imprimării s-a schimbat.");
        }
    }

    private static ResponseStatusException error(HttpStatus status, String message) {
        return new ResponseStatusException(status, message);
    }
}
