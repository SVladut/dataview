package com.example.backendSportData;

import java.util.Locale;

enum AthleteAward {
    MALE("cel-mai-bun-sportiv", "CEL MAI BUN SPORTIV"),
    FEMALE("cea-mai-buna-sportiva", "CEA MAI BUNĂ SPORTIVĂ");

    final String categoryId;
    final String title;

    AthleteAward(String categoryId, String title) {
        this.categoryId = categoryId;
        this.title = title;
    }

    static AthleteAward forGender(String gender) {
        return switch (gender.strip().toUpperCase(Locale.ROOT)) {
            case "M", "MASCULIN", "MALE" -> MALE;
            case "F", "FEMININ", "FEMALE" -> FEMALE;
            default -> null;
        };
    }

    static AthleteAward forDiploma(String categoryId) {
        for (var award : values()) if (award.categoryId.equals(categoryId)) return award;
        return null;
    }
}
