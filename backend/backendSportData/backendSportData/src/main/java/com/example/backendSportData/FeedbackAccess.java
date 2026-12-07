package com.example.backendSportData;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;

@Component
class FeedbackAccess {
    private static final String SESSION_KEY = "victorycup.feedback";
    private static final Duration LOGIN_WINDOW = Duration.ofMinutes(5);
    private static final int MAX_ATTEMPTS = 8;
    private static final int MAX_ADDRESSES = 2048;

    private record Attempts(int count, Instant expiresAt) {}

    private final String password;
    private final LinkedHashMap<String, Attempts> failures = new LinkedHashMap<>(16, .75f, true);

    FeedbackAccess(@Value("${FEEDBACK_VIEW_PASSWORD:}") String password) {
        this.password = password;
    }

    void login(HttpServletRequest request, String supplied) {
        verifyPassword(request.getRemoteAddr(), supplied);
        var session = request.getSession();
        request.changeSessionId();
        session.setAttribute(SESSION_KEY, true);
    }

    boolean authorized(HttpServletRequest request) {
        var session = request.getSession(false);
        return session != null && Boolean.TRUE.equals(session.getAttribute(SESSION_KEY));
    }

    void logout(HttpServletRequest request) {
        var session = request.getSession(false);
        if (session != null) session.removeAttribute(SESSION_KEY);
    }

    private synchronized void verifyPassword(String address, String supplied) {
        if (password.isBlank()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Accesul la feedback nu este configurat.");
        }
        Instant now = Instant.now();
        var attempts = failures.get(address);
        if (attempts != null && !now.isBefore(attempts.expiresAt())) {
            failures.remove(address);
            attempts = null;
        }
        if (attempts != null && attempts.count() >= MAX_ATTEMPTS) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Prea multe încercări. Încearcă peste câteva minute.");
        }
        if (Access.matches(password, supplied)) {
            failures.remove(address);
            return;
        }
        if (attempts == null && failures.size() == MAX_ADDRESSES) {
            failures.remove(failures.keySet().iterator().next());
        }
        failures.put(address, attempts == null
            ? new Attempts(1, now.plus(LOGIN_WINDOW))
            : new Attempts(attempts.count() + 1, attempts.expiresAt()));
        throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Parolă incorectă.");
    }
}
