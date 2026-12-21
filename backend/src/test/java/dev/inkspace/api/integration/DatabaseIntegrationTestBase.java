package dev.inkspace.api.integration;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.DockerClientFactory;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.postgresql.PostgreSQLContainer;

/**
 * Integration-test base (*IT, Failsafe, {@code mvn verify}): the full application against a real, disposable
 * PostgreSQL 17. Subclasses register object storage ({@link IntegrationTestBase} shares one MinIO container).
 * Docker is required; without it the static initializer fails and so does the build (integration tests are never skipped silently).
 * Containers are started once per JVM and shared; a test that pauses one must unpause it in {@code finally}.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
public abstract class DatabaseIntegrationTestBase {
    public static final String POSTGRES_IMAGE = "postgres:17-alpine";
    /** The pinned community MinIO build that Compose uses, so tests run against the same server. */
    public static final String MINIO_IMAGE = "ghcr.io/intikhab49/minio-from-source:RELEASE.2025-10-15T17-29-55Z";
    public static final String MINIO_USER = "it-access-key";
    public static final String MINIO_PASSWORD = "it-secret-key-value";
    public static final String JWT_KEY = "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY="; // test only

    @ServiceConnection
    static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer(POSTGRES_IMAGE);

    static {
        POSTGRES.start();
    }

    private static final HttpClient HTTP = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();

    @LocalServerPort
    protected int port;

    /** Sends a request to the running application. {@code body} is JSON when non-null; token is optional. */
    protected HttpResponse<String> http(String method, String path, String json, String token) throws Exception {
        HttpRequest.Builder request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
            .timeout(Duration.ofSeconds(60))
            .method(method, json == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(json));
        if (json != null) request.header("Content-Type", "application/json");
        if (token != null) request.header("Authorization", "Bearer " + token);
        return HTTP.send(request.build(), HttpResponse.BodyHandlers.ofString());
    }

    protected HttpResponse<String> get(String path) throws Exception {
        return http("GET", path, null, null);
    }

    @DynamicPropertySource
    static void commonProperties(DynamicPropertyRegistry registry) {
        registry.add("app.jwt-secret-base64", () -> JWT_KEY);
    }

    public static GenericContainer<?> minio() {
        return new GenericContainer<>(MINIO_IMAGE)
            .withCommand("server", "/data")
            .withEnv("MINIO_ROOT_USER", MINIO_USER)
            .withEnv("MINIO_ROOT_PASSWORD", MINIO_PASSWORD)
            .withExposedPorts(9000)
            .waitingFor(Wait.forHttp("/minio/health/live").forPort(9000));
    }

    public static String endpoint(GenericContainer<?> minio) {
        return "http://" + minio.getHost() + ":" + minio.getMappedPort(9000);
    }

    public static void registerStorage(DynamicPropertyRegistry registry, GenericContainer<?> minio, String bucket) {
        registry.add("app.storage.endpoint", () -> endpoint(minio));
        registry.add("app.storage.access-key", () -> MINIO_USER);
        registry.add("app.storage.secret-key", () -> MINIO_PASSWORD);
        registry.add("app.storage.bucket", () -> bucket);
    }

    public static void pause(GenericContainer<?> container) {
        DockerClientFactory.instance().client().pauseContainerCmd(container.getContainerId()).exec();
    }

    public static void unpause(GenericContainer<?> container) {
        DockerClientFactory.instance().client().unpauseContainerCmd(container.getContainerId()).exec();
    }
}
