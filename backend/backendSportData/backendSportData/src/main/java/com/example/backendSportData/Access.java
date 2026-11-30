package com.example.backendSportData;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

@Component
class Access {
    private static final String OPERATOR = "victorycup.operator";
    private final String operatorKey;
    private final String printerKey;
    private final String registrationKey;

    Access(@Value("${victorycup.operator-key}") String operatorKey,
           @Value("${victorycup.print-agent-key}") String printerKey,
           @Value("${victorycup.registration-import-key}") String registrationKey) {
        this.operatorKey = operatorKey;
        this.printerKey = printerKey;
        this.registrationKey = registrationKey;
    }

    void login(HttpServletRequest request, String key) {
        if (!matches(operatorKey, key)) unauthorized();
        request.getSession();
        request.changeSessionId();
        request.getSession().setAttribute(OPERATOR, true);
    }

    void operator(HttpServletRequest request) {
        var session = request.getSession(false);
        if (matches(operatorKey, bearer(request))
            || (session != null && Boolean.TRUE.equals(session.getAttribute(OPERATOR)))) return;
        unauthorized();
    }

    void printer(HttpServletRequest request) {
        if (!matches(printerKey, bearer(request))) unauthorized();
    }

    void importRegistrations(HttpServletRequest request) {
        if (!matches(registrationKey, bearer(request))) operator(request);
    }

    private static String bearer(HttpServletRequest request) {
        String header = request.getHeader("Authorization");
        return header != null && header.startsWith("Bearer ") ? header.substring(7) : null;
    }

    private static boolean matches(String expected, String supplied) {
        return expected.length() >= 24 && supplied != null
            && MessageDigest.isEqual(expected.getBytes(StandardCharsets.UTF_8), supplied.getBytes(StandardCharsets.UTF_8));
    }

    private static void unauthorized() {
        throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Este necesară autentificarea.");
    }
}
