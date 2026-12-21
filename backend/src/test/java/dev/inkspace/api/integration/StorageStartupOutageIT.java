package dev.inkspace.api.integration;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.http.HttpResponse;
import java.time.Instant;
import io.minio.BucketExistsArgs;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;
import dev.inkspace.api.storage.ObjectStorageService;
import dev.inkspace.api.storage.StorageAvailability;

/**
 * The API starts while storage is unreachable, then recovers without a restart. Uses its own MinIO container, paused before the application context starts.
 */
class StorageStartupOutageIT extends DatabaseIntegrationTestBase {
    static final String BUCKET = "inkspace-startup-outage";
    static final GenericContainer<?> PAUSED_MINIO = minio();

    static {
        PAUSED_MINIO.start();
        pause(PAUSED_MINIO);
    }

    @DynamicPropertySource
    static void storageProperties(DynamicPropertyRegistry registry) {
        registerStorage(registry, PAUSED_MINIO, BUCKET);
    }

    @Autowired ObjectStorageService storage;

    @AfterAll
    static void stop() {
        PAUSED_MINIO.stop();
    }

    @Test
    void startsWithStorageDownThenInitializesOnFirstUseAfterRecovery() throws Exception {
        assertThat(storage.checkAvailability()).isEqualTo(StorageAvailability.UNAVAILABLE);

        // Degraded mode: alive, not ready (db UP, storage DOWN), and requests without storage still work.
        assertThat(get("/api/health/liveness").statusCode()).isEqualTo(200);
        HttpResponse<String> readiness = get("/api/health/readiness");
        assertThat(readiness.statusCode()).isEqualTo(503);
        assertThat(readiness.body()).contains("\"db\":{\"status\":\"UP\"}").contains("\"storage\":{\"status\":\"DOWN\"}");
        assertThat(AuthFlows.registerAndLogin(this, "degraded@example.com")).isNotBlank();

        unpause(PAUSED_MINIO);

        // The first operation after recovery initializes the bucket and succeeds.
        storage.put("first/after-recovery.inkproj", new byte[] {4, 2}, "application/zip");
        assertThat(storage.get("first/after-recovery.inkproj")).containsExactly(4, 2);
        assertThat(IntegrationTestBase.rawClient(PAUSED_MINIO)
            .bucketExists(BucketExistsArgs.builder().bucket(BUCKET).build())).isTrue();

        Instant deadline = Instant.now().plusSeconds(10);
        while (storage.checkAvailability() != StorageAvailability.AVAILABLE && Instant.now().isBefore(deadline)) {
            Thread.sleep(200);
        }
        assertThat(storage.checkAvailability()).isEqualTo(StorageAvailability.AVAILABLE);
        assertThat(get("/api/health/readiness").statusCode()).isEqualTo(200);
    }
}
