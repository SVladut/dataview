package com.example.backendSportData;

import org.springframework.context.ApplicationContextInitializer;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.core.env.MapPropertySource;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.security.cert.CertificateFactory;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

final class MySqlConnection implements ApplicationContextInitializer<ConfigurableApplicationContext> {
    @Override
    public void initialize(ConfigurableApplicationContext context) {
        var environment = context.getEnvironment();
        String config = environment.getProperty("victorycup.mysql.config", "");
        if (!config.isBlank()) {
            environment.getPropertySources().addFirst(new MapPropertySource("victorycupMySql", properties(config)));
        }
    }

    static Map<String, Object> properties(String raw) {
        JsonNode config;
        try {
            config = new JsonMapper().readTree(raw);
        } catch (RuntimeException invalid) {
            throw new IllegalArgumentException("VICTORYCUP_DB_CONFIG nu este un document JSON valid.");
        }
        if (config == null || !config.isObject()) {
            throw new IllegalArgumentException("VICTORYCUP_DB_CONFIG trebuie să fie un obiect JSON.");
        }
        String host = config.path("host").asText("");
        String user = config.path("user").asText("");
        String password = config.path("password").asText("");
        String database = config.path("database").asText("v_iarna");
        int port = config.has("port") ? config.path("port").asInt(-1) : 3306;
        if (!host.matches("[a-zA-Z0-9.-]{1,253}") || port < 1 || port > 65535 || user.isBlank() || password.isEmpty()
            || !database.equals("v_iarna")) {
            throw new IllegalArgumentException("Verifică host, port, user, password și baza v_iarna din VICTORYCUP_DB_CONFIG.");
        }
        Map<String, Object> properties = new HashMap<>();
        properties.put("spring.datasource.username", user);
        properties.put("spring.datasource.password", password);

        var caField = config.path("ssl_ca_pem");
        if (!caField.isMissingNode() && (!caField.isTextual() || caField.asText().isBlank())) {
            throw new IllegalArgumentException("Certificatul ssl_ca_pem trebuie să fie text în format PEM.");
        }
        String ca = caField.asText("");
        properties.put("spring.datasource.url", "jdbc:mysql://" + host + ":" + port
            + "/v_iarna?connectionTimeZone=UTC&sslMode=" + (ca.isBlank() ? "VERIFY_IDENTITY" : "VERIFY_CA"));
        if (!ca.isBlank()) {
            // Certificatul dedicat al serverului este același pe care îl folosește exportul Python.
            addTrustStore(properties, ca);
        }
        return properties;
    }

    private static void putDriverProperty(Map<String, Object> properties, String name, String value) {
        properties.put("spring.datasource.hikari.data-source-properties[" + name + "]", value);
    }

    private static void addTrustStore(Map<String, Object> properties, String pem) {
        try {
            var certificates = CertificateFactory.getInstance("X.509")
                .generateCertificates(new ByteArrayInputStream(pem.getBytes(StandardCharsets.UTF_8)));
            if (certificates.isEmpty()) throw new GeneralSecurityException();
            var trust = KeyStore.getInstance("PKCS12");
            trust.load(null, null);
            int index = 0;
            for (var certificate : certificates) trust.setCertificateEntry("mysql-ca-" + index++, certificate);
            String password = UUID.randomUUID().toString();
            var path = Files.createTempFile("victorycup-mysql-ca-", ".p12");
            path.toFile().deleteOnExit();
            try (var output = Files.newOutputStream(path)) {
                trust.store(output, password.toCharArray());
            }
            putDriverProperty(properties, "trustCertificateKeyStoreUrl", path.toUri().toString());
            putDriverProperty(properties, "trustCertificateKeyStoreType", "PKCS12");
            putDriverProperty(properties, "trustCertificateKeyStorePassword", password);
            putDriverProperty(properties, "fallbackToSystemTrustStore", "false");
        } catch (GeneralSecurityException | IOException invalid) {
            throw new IllegalArgumentException("Verifică certificatul ssl_ca_pem din VICTORYCUP_DB_CONFIG.");
        }
    }
}
