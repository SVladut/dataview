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
    private final String printDeskCode;

    Access(@Value("${victorycup.operator-key}") String operatorKey,
           @Value("${victorycup.print-agent-key}") String printerKey,
           @Value("${victorycup.registration-import-key}") String registrationKey,
           @Value("${PRINT_DESK_CODE:1234}") String printDeskCode) {
        this.operatorKey = operatorKey;
        this.printerKey = printerKey;
        this.registrationKey = registrationKey;
        this.printDeskCode = printDeskCode;
    }

    void login(HttpServletRequest request, String key) {
        if (!matches(operatorKey, key)) unauthorized();
        request.getSession();
        request.changeSessionId();
        request.getSession().setAttribute(OPERATOR, true);
    }

    void operator(HttpServletRequest request) {
        var session = request.getSession(false);
        if (matchesToken(operatorKey, bearer(request))
            || (session != null && Boolean.TRUE.equals(session.getAttribute(OPERATOR)))) return;
        unauthorized();
    }

    void printer(HttpServletRequest request) {
        if (!matchesToken(printerKey, bearer(request))) unauthorized();
    }

    void loginPrintDesk(HttpServletRequest request, String code) {
        if (!matches(printDeskCode, code)) unauthorized();
        request.getSession();
        request.changeSessionId();
        request.getSession().setAttribute("victorycup.print-desk", true);
    }

    void printDesk(HttpServletRequest request) {
        var session = request.getSession(false);
        if (session == null || !Boolean.TRUE.equals(session.getAttribute("victorycup.print-desk"))) unauthorized();
    }

    void importRegistrations(HttpServletRequest request) {
        if (!matchesToken(registrationKey, bearer(request))) operator(request);
    }

    private static String bearer(HttpServletRequest request) {
        String header = request.getHeader("Authorization");
        return header != null && header.startsWith("Bearer ") ? header.substring(7) : null;
    }

    private static boolean matchesToken(String expected, String supplied) {
        return expected.length() >= 24 && matches(expected, supplied);
    }

    private static boolean matches(String expected, String supplied) {
        return !expected.isBlank() && supplied != null
            && MessageDigest.isEqual(expected.getBytes(StandardCharsets.UTF_8), supplied.getBytes(StandardCharsets.UTF_8));
    }

    private static void unauthorized() {
        throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Este necesară autentificarea.");
    }
}
