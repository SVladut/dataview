package com.example.backendSportData;

import org.springframework.core.io.ClassPathResource;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

final class CategoryRules {
    private static final Pattern AGE_RANGE = Pattern.compile("^(?:(sub)\\s+|\\d+\\s*[–-]\\s*)?(\\d+)\\s+ani$", Pattern.CASE_INSENSITIVE);
    private static final Pattern KATA_CATEGORY = Pattern.compile("[MF](?:KAT(?:OPEN)?|KTEAM)[1-9]\\d*[A-Z]*", Pattern.CASE_INSENSITIVE);
    private static final Set<String> THREE_BRONZE = threeBronzeCategories();

    private CategoryRules() {}

    static boolean isKata(String id) {
        return KATA_CATEGORY.matcher(id).matches();
    }

    static int bronzeLimit(String id) {
        String base = id.toUpperCase(Locale.ROOT).replaceFirst("(?<=\\d)[A-Z]+$", "");
        return base.length() > 1 && (base.charAt(0) == 'F' || base.charAt(0) == 'M')
            && THREE_BRONZE.contains(base.substring(1)) ? 3 : 2;
    }

    static JsonNode read(JsonMapper json) throws IOException {
        var resource = new ClassPathResource("static/category-rules.js");
        try (var file = new BufferedReader(new InputStreamReader(resource.getInputStream(), StandardCharsets.UTF_8))) {
            // The browser module has an export line followed by a JSON array.
            if (!"export default".equals(file.readLine())) throw new IOException("Format invalid pentru regulile categoriilor.");
            return json.readTree(file);
        }
    }

    private static Set<String> threeBronzeCategories() {
        try {
            var codes = new HashSet<String>();
            for (var row : read(new JsonMapper())) {
                var age = AGE_RANGE.matcher(row.get(1).asText().strip());
                if (age.matches() && Integer.parseInt(age.group(2)) - (age.group(1) == null ? 0 : 1) <= 12) {
                    codes.add(row.get(0).asText());
                }
            }
            return Set.copyOf(codes);
        } catch (IOException error) {
            throw new UncheckedIOException(error);
        }
    }
}
