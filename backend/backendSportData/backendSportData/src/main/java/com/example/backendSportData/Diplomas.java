package com.example.backendSportData;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

@Service
class Diplomas {
    record Claim(UUID id, UUID token, String categoryId) {}
    record File(String categoryId, byte[] content) {}
    record Entry(UUID id, String categoryId, String categoryName, LocalDateTime resultAt, boolean active,
                 boolean printed, String status, LocalDateTime printedAt, String printError) {}

    private final JdbcClient jdbc;
    private final DiplomaPdf pdf;
    private final JsonMapper json;

    Diplomas(JdbcClient jdbc, DiplomaPdf pdf, JsonMapper json) {
        this.jdbc = jdbc;
        this.pdf = pdf;
        this.json = json;
    }

    void synchronize(String category, Standings.Result result) {
        if (result == null) {
            supersede(category);
            return;
        }
        String key = signature(category, result);
        var previous = jdbc.sql("select podium_key from victorycup_diplomas where category_id = :category and active")
            .param("category", category).query(String.class).optional();
        if (previous.filter(key::equals).isPresent()) return;
        supersede(category);
        int reactivated = jdbc.sql("""
            update victorycup_diplomas set active = true,
              status = case when status = 'superseded' then 'pending' else status end
            where category_id = :category and podium_key = :key
            """).param("category", category).param("key", key).update();
        if (reactivated != 0) return;
        Instant date = result.date() == null ? Instant.now() : result.date();
        jdbc.sql("""
            insert into victorycup_diplomas (id, category_id, category_name, podium_key, result_at, pdf)
            values (:id, :category, :name, :key, :date, :pdf)
            """).params(Map.of("id", UUID.randomUUID().toString(), "category", category, "name", result.categoryName(),
                "key", key, "date", LocalDateTime.ofInstant(date, ZoneOffset.UTC), "pdf", pdf.generate(category, result, date))).update();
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

    List<Entry> list(boolean history) {
        return jdbc.sql("""
            select id, category_id, category_name, result_at, active, printed, status, printed_at,
                   case when status = 'printing' and lease_until < now()
                        then 'Confirmarea a expirat. Verifică imprimanta înainte de a relua.'
                        else print_error end print_error
            from victorycup_diplomas where :history or active or status in ('review', 'printing') order by created_at desc
            """).param("history", history).query(Entry.class).list();
    }

    File download(UUID id) {
        return jdbc.sql("select category_id, pdf from victorycup_diplomas where id = :id").param("id", id.toString())
            .query((rs, row) -> new File(rs.getString("category_id"), rs.getBytes("pdf"))).optional()
            .orElseThrow(() -> error(HttpStatus.NOT_FOUND, "Diploma nu există."));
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
        return jdbc.sql("""
            select category_id, pdf from victorycup_diplomas where id = :id and claim_token = :token
              and active and status = 'claimed' and lease_until >= now()
            """).param("id", id.toString()).param("token", token.toString())
            .query((rs, row) -> new File(rs.getString("category_id"), rs.getBytes("pdf"))).optional()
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
