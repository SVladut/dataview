package com.example.backendSportData;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.server.ResponseStatusException;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class AccessTest {
    @Test
    void acceptsAnOperatorPinThroughSessionLogin() {
        var access = new Access("4826", "", "", "");
        var request = new MockHttpServletRequest();

        assertEquals(HttpStatus.UNAUTHORIZED,
            assertThrows(ResponseStatusException.class, () -> access.login(request, "4827")).getStatusCode());

        access.login(request, "4826");
        access.operator(request);
    }

    @Test
    void requiresALongKeyForDirectOperatorAccess() {
        var request = new MockHttpServletRequest();
        request.addHeader("Authorization", "Bearer 4826");

        assertEquals(HttpStatus.UNAUTHORIZED,
            assertThrows(ResponseStatusException.class, () -> new Access("4826", "", "", "").operator(request)).getStatusCode());

        String key = "long-operator-key-for-testing";
        var automation = new MockHttpServletRequest();
        automation.addHeader("Authorization", "Bearer " + key);
        new Access(key, "", "", "").operator(automation);
    }
}
