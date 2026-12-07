package com.example.backendSportData;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.servlet.view.RedirectView;

import java.time.Instant;
import java.util.List;

@Controller
class FeedbackViewer {
    private static final int PAGE_SIZE = 30;

    record Login(String password) {}

    record Answer(long id, Instant createdAt, String event, String role, int rating, String ease, String recommend,
                  String liked, String disliked, String recommendations) {}

    record AnswerPage(List<Answer> answers, Long nextBefore) {}

    private final JdbcTemplate jdbc;
    private final FeedbackAccess access;

    FeedbackViewer(JdbcTemplate jdbc, FeedbackAccess access) {
        this.jdbc = jdbc;
        this.access = access;
    }

    @GetMapping("/viewfeedback")
    String page() {
        return "forward:/viewfeedback.html";
    }

    @GetMapping("/viewfeedback/")
    RedirectView redirectToPage() {
        var redirect = new RedirectView("/viewfeedback", true);
        redirect.setPropagateQueryParams(true);
        return redirect;
    }

    @PostMapping(value = "/api/feedback/login", consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<Void> login(@RequestBody Login body, HttpServletRequest request) {
        access.login(request, body.password());
        return ResponseEntity.noContent().cacheControl(CacheControl.noStore()).build();
    }

    @PostMapping(value = "/api/feedback/logout", consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<Void> logout(HttpServletRequest request) {
        access.logout(request);
        return ResponseEntity.noContent().cacheControl(CacheControl.noStore()).build();
    }

    @GetMapping("/api/feedback/responses")
    ResponseEntity<AnswerPage> responses(@RequestParam(required = false) Long before, HttpServletRequest request) {
        if (!access.authorized(request)) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).cacheControl(CacheControl.noStore()).build();
        }
        String filter = before == null ? "" : "where id < ?";
        Object[] parameters = before == null ? new Object[]{PAGE_SIZE + 1} : new Object[]{before, PAGE_SIZE + 1};
        var rows = jdbc.query("""
            select id, created_at, event_name, rol, rating, ease, recommend, liked, disliked, recommendations
            from feedback %s
            order by id desc
            limit ?
            """.formatted(filter), (rs, row) -> new Answer(
                rs.getLong("id"), rs.getTimestamp("created_at").toInstant(), rs.getString("event_name"),
                rs.getString("rol"), rs.getInt("rating"), rs.getString("ease"), rs.getString("recommend"),
                rs.getString("liked"), rs.getString("disliked"), rs.getString("recommendations")), parameters);
        Long nextBefore = rows.size() > PAGE_SIZE ? rows.get(PAGE_SIZE - 1).id() : null;
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
            .body(new AnswerPage(rows.subList(0, Math.min(rows.size(), PAGE_SIZE)), nextBefore));
    }
}
