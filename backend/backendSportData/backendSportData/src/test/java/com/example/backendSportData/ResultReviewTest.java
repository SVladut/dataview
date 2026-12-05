package com.example.backendSportData;

import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

import static org.junit.jupiter.api.Assertions.*;

class ResultReviewTest {
    private final JsonMapper json = new JsonMapper();

    @Test
    void managedCoursePersistsReviewAcrossSavesAndRequiresNewConfirmationAfterCorrection() {
        var empty = json.readTree("{\"scores\":{}}");
        var open = json.readTree("""
            {"scores":{},"course":{"version":1,"categoryId":"FT1","categoryName":"Traseu",
              "athletes":[{"id":"a","name":"Ana"}],"runs":{}}}
            """);
        var finished = json.readTree("""
            {"scores":{},"course":{"version":1,"categoryId":"FT1","categoryName":"Traseu",
              "athletes":[{"id":"a","name":"Ana"}],
              "runs":{"a":{"elapsedMs":2000,"mistakes":0,"startedAt":null,"finished":true,"finishedAt":3000}}}}
            """);
        var started = ResultReview.onSave("FT1", empty, Standings.confirmAwards("FT1", empty, open), true);
        assertTrue(ResultReview.deferred(started));
        assertThrows(ResponseStatusException.class, () -> ResultReview.confirm(started));
        var pending = ResultReview.onSave("FT1", started, Standings.confirmAwards("FT1", started, finished), false);
        assertTrue(ResultReview.deferred(pending));
        assertEquals(1, Standings.podium("FT1", pending).placements().get(0).place());
        var confirmed = ResultReview.confirm(pending);
        assertFalse(ResultReview.deferred(confirmed));
        assertTrue(ResultReview.confirmed(confirmed));
        assertEquals(confirmed, ResultReview.onSave("FT1", confirmed, Standings.confirmAwards("FT1", confirmed, finished), false));
        var reset = ResultReview.onSave("FT1", confirmed, Standings.confirmAwards("FT1", confirmed, open), false);
        assertTrue(ResultReview.deferred(reset));
        assertFalse(ResultReview.confirmed(reset));
        var legacy = ResultReview.onSave("FT1", empty, Standings.confirmAwards("FT1", empty, finished), false);
        assertFalse(legacy.has(ResultReview.FIELD));
        assertEquals(legacy, ResultReview.onSave("FT1", legacy, Standings.confirmAwards("FT1", legacy, finished), true));
    }
}
