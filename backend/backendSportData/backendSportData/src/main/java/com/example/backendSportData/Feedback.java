package com.example.backendSportData;

import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.view.RedirectView;
import tools.jackson.databind.JsonNode;

import java.util.Set;
import java.util.UUID;

@Controller
class Feedback {
    private static final Set<String> ROLES = Set.of(
        "Sportiv", "Antrenor", "Părinte", "Arbitru", "Spectator", "Organizator", "Altă calitate");
    private static final Set<String> EASE_OPTIONS = Set.of(
        "Foarte ușor", "Ușor", "Acceptabil", "Dificil", "Foarte dificil");
    private static final Set<String> RECOMMEND_OPTIONS = Set.of("Da", "Poate", "Nu");
    private static final int MAX_COMMENT_LENGTH = 4000;

    record Submission(UUID requestId, String rol, JsonNode rating, String ease, String liked,
                      String disliked, String recommendations, String recommend) {}

    private final JdbcTemplate jdbc;

    Feedback(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @GetMapping("/feedabck")
    String page() {
        return "forward:/feedback.html";
    }

    @GetMapping("/feedabck/")
    RedirectView redirectToPage() {
        var redirect = new RedirectView("/feedabck", true);
        redirect.setPropagateQueryParams(true);
        return redirect;
    }

    @PostMapping(value = "/api/feedback", consumes = MediaType.APPLICATION_JSON_VALUE)
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void submit(@RequestBody Submission submission) {
        var rating = submission.rating();
        if (submission.requestId() == null || !isOption(ROLES, submission.rol())
            || !isOption(EASE_OPTIONS, submission.ease()) || !isOption(RECOMMEND_OPTIONS, submission.recommend())
            || rating == null || !rating.isIntegralNumber() || !rating.canConvertToInt()
            || rating.asInt() < 1 || rating.asInt() > 5) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Răspunsurile obligatorii sunt incomplete sau incorecte.");
        }

        jdbc.update("""
            insert into feedback (request_id, event_name, rol, rating, ease, liked, disliked, recommendations, recommend)
            values (?, 'Victory Cup', ?, ?, ?, ?, ?, ?, ?)
            on duplicate key update request_id = request_id
            """, submission.requestId().toString(), submission.rol(), rating.asInt(), submission.ease(),
            comment(submission.liked()), comment(submission.disliked()), comment(submission.recommendations()),
            submission.recommend());
    }

    private static boolean isOption(Set<String> options, String value) {
        return value != null && options.contains(value);
    }

    private static String comment(String value) {
        if (value == null) return null;
        if (value.length() > MAX_COMMENT_LENGTH) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Comentariile pot avea cel mult 4000 de caractere.");
        }
        return value.isBlank() ? null : value.strip();
    }
}
