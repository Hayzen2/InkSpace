package dev.inkspace.api.integration;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Liveness and readiness through the real HTTP stack, including bounded readiness during outages. */
class HealthIT extends IntegrationTestBase {
    @Autowired JsonMapper json;

    private void awaitReadiness(int status) throws Exception {
        Instant deadline = Instant.now().plusSeconds(30);
        while (get("/api/health/readiness").statusCode() != status) {
            if (Instant.now().isAfter(deadline)) throw new AssertionError("readiness never returned " + status);
            Thread.sleep(250);
        }
    }

    /** Asserts Actuator's format: only status and components, each component only a status. */
    private JsonNode actuatorBody(HttpResponse<String> response) {
        String contentType = response.headers().firstValue("Content-Type").orElse("");
        assertThat(contentType).doesNotContain("problem+json").contains("json");
        JsonNode body = json.readTree(response.body());
        assertThat(body.propertyNames()).isSubsetOf(List.of("status", "components", "groups"));
        body.path("components").forEach(component -> assertThat(component.propertyNames()).containsExactly("status"));
        assertThat(response.body())
            .doesNotContain("localhost", "jdbc", "postgres", "minio", BUCKET, MINIO_USER, MINIO_PASSWORD, "version");
        return body;
    }

    @Test
    void livenessIsUpWithoutCredentials() throws Exception {
        HttpResponse<String> response = get("/api/health/liveness");
        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(actuatorBody(response).path("status").asString()).isEqualTo("UP");
    }

    @Test
    void readinessIsUpWithBothDependencies() throws Exception {
        awaitReadiness(200);
        JsonNode body = actuatorBody(get("/api/health/readiness"));
        assertThat(body.path("status").asString()).isEqualTo("UP");
        assertThat(body.path("components").path("db").path("status").asString()).isEqualTo("UP");
        assertThat(body.path("components").path("storage").path("status").asString()).isEqualTo("UP");
    }

    @Test
    void aggregateHealthIsPublic() throws Exception {
        awaitReadiness(200);
        HttpResponse<String> response = get("/api/health");
        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(actuatorBody(response).path("status").asString()).isEqualTo("UP");
    }

    @Test
    void storageOutageAfterStartupIsDetectedOnTheNextRequestAndRecovers() throws Exception {
        awaitReadiness(200);
        pause(MINIO);
        try {
            Instant start = Instant.now();
            HttpResponse<String> down = get("/api/health/readiness");
            assertThat(Duration.between(start, Instant.now())).as("bounded probe").isLessThan(Duration.ofSeconds(3));
            assertThat(down.statusCode()).isEqualTo(503);
            JsonNode body = actuatorBody(down);
            assertThat(body.path("status").asString()).isEqualTo("DOWN");
            assertThat(body.path("components").path("storage").path("status").asString()).isEqualTo("DOWN");
            assertThat(body.path("components").path("db").path("status").asString()).isEqualTo("UP");
            assertThat(get("/api/health/liveness").statusCode()).isEqualTo(200);
        } finally {
            unpause(MINIO);
        }
        awaitReadiness(200);
    }

    @Test
    void databaseOutageIsReportedWhileLivenessStaysUp() throws Exception {
        awaitReadiness(200);
        pause(POSTGRES);
        try {
            Instant start = Instant.now();
            HttpResponse<String> down = get("/api/health/readiness");
            assertThat(Duration.between(start, Instant.now())).as("bounded db check").isLessThan(Duration.ofSeconds(3));
            assertThat(down.statusCode()).isEqualTo(503);
            JsonNode body = actuatorBody(down);
            assertThat(body.path("components").path("db").path("status").asString()).isEqualTo("DOWN");
            assertThat(get("/api/health/liveness").statusCode()).isEqualTo(200);
        } finally {
            unpause(POSTGRES);
        }
        awaitReadiness(200);
    }

    @Test
    void noOtherActuatorEndpointIsExposed() throws Exception {
        for (String path : List.of("/api/env", "/api/info", "/api/beans", "/api/configprops", "/api/heapdump")) {
            assertThat(get(path).statusCode()).as(path).isIn(401, 404);
        }
        String token = AuthFlows.registerAndLogin(this, "actuator-probe@example.com");
        for (String path : List.of("/api/env", "/api/info", "/api/beans", "/api/configprops", "/api")) {
            HttpResponse<String> response = http("GET", path, null, token);
            assertThat(response.statusCode()).as(path).isEqualTo(404);
            assertThat(response.headers().firstValue("Content-Type").orElse("")).contains("problem+json");
        }
    }
}
