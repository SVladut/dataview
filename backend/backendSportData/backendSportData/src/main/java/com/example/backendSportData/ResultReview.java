package com.example.backendSportData;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

import java.util.Objects;

final class ResultReview {
    static final String FIELD = "resultReview";
    private static final String IN_PROGRESS = "in-progress";
    private static final String PENDING = "pending";
    private static final String CONFIRMED = "confirmed";

    private ResultReview() {}

    static boolean deferred(JsonNode document) {
        String status = document.path(FIELD).asText();
        return IN_PROGRESS.equals(status) || PENDING.equals(status);
    }

    static boolean confirmed(JsonNode document) {
        return CONFIRMED.equals(document.path(FIELD).asText());
    }

    static JsonNode onSave(String id, JsonNode previous, Standings.AwardedCategory awarded, boolean requireReview) {
        boolean approved = confirmed(previous);
        if (!deferred(previous) && !approved) {
            if (!requireReview || (awarded.result() != null && awarded.result().equals(Standings.from(id, previous)))) {
                return awarded.document();
            }
        }
        String status = awarded.result() == null ? IN_PROGRESS : PENDING;
        if (approved && Objects.equals(Standings.from(id, previous), awarded.result())) status = CONFIRMED;
        return withStatus(awarded.document(), status);
    }

    static JsonNode confirm(JsonNode document) {
        if (!PENDING.equals(document.path(FIELD).asText())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Categoria nu are rezultate gata de verificare.");
        }
        return withStatus(document, CONFIRMED);
    }

    private static ObjectNode withStatus(JsonNode document, String status) {
        ObjectNode copy = (ObjectNode) document.deepCopy();
        return copy.put(FIELD, status);
    }
}
