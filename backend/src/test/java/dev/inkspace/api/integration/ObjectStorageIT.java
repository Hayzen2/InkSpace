package dev.inkspace.api.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.time.Instant;
import java.util.UUID;
import io.minio.BucketExistsArgs;
import io.minio.ListObjectsArgs;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import dev.inkspace.api.storage.ObjectStorageService;
import dev.inkspace.api.storage.StorageAvailability;
import dev.inkspace.api.storage.StorageObjectNotFoundException;
import dev.inkspace.api.storage.StorageUnavailableException;
import dev.inkspace.api.storage.minio.StorageInitializer;

/** Storage against the real pinned MinIO image, including bucket creation and outage errors. */
class ObjectStorageIT extends IntegrationTestBase {
    @Autowired ObjectStorageService storage;
    @Autowired StorageInitializer initializer;

    private String key() {
        return "it/" + UUID.randomUUID() + ".inkproj";
    }

    private void awaitAvailable() throws InterruptedException {
        Instant deadline = Instant.now().plusSeconds(30);
        while (storage.checkAvailability() != StorageAvailability.AVAILABLE) {
            if (Instant.now().isAfter(deadline)) throw new AssertionError("storage did not become available");
            Thread.sleep(250);
        }
    }

    @Test
    void startupCreatesTheMissingBucket() throws Exception {
        awaitAvailable();
        assertThat(rawClient(MINIO).bucketExists(BucketExistsArgs.builder().bucket(BUCKET).build())).isTrue();
    }

    @Test
    void putGetExistsDeleteRoundTrip() {
        String key = key();
        byte[] data = {0x50, 0x4b, 0x03, 0x04, 1, 2, 3};
        storage.put(key, data, "application/zip");
        assertThat(storage.exists(key)).isTrue();
        assertThat(storage.get(key)).isEqualTo(data);
        storage.delete(key);
        assertThat(storage.exists(key)).isFalse();
        assertThatThrownBy(() -> storage.get(key)).isInstanceOf(StorageObjectNotFoundException.class);
    }

    @Test
    void deletingAMissingKeySucceeds() {
        storage.delete(key());
    }

    @Test
    void initializingAgainLeavesExistingContentsUnchanged() throws Exception {
        String key = key();
        storage.put(key, new byte[] {9, 8, 7}, "application/zip");
        long before = countObjects();
        initializer.run(null); // the same idempotent step a restart performs
        awaitAvailable();
        assertThat(storage.get(key)).containsExactly(9, 8, 7);
        assertThat(countObjects()).isEqualTo(before);
    }

    @Test
    void runtimeOutageFailsWithinTheTimeoutAndRecoversWithoutRestart() throws Exception {
        String key = key();
        storage.put(key, new byte[] {1}, "application/zip");
        pause(MINIO);
        try {
            Instant start = Instant.now();
            assertThatThrownBy(() -> storage.get(key)).isInstanceOf(StorageUnavailableException.class);
            assertThat(Duration.between(start, Instant.now())).isLessThan(Duration.ofSeconds(45));
            Instant probeStart = Instant.now();
            assertThat(storage.checkAvailability()).isEqualTo(StorageAvailability.UNAVAILABLE);
            assertThat(Duration.between(probeStart, Instant.now())).isLessThan(Duration.ofSeconds(4));
        } finally {
            unpause(MINIO);
        }
        awaitAvailable();
        assertThat(storage.get(key)).containsExactly(1);
        storage.put(key, new byte[] {2}, "application/zip");
        assertThat(storage.get(key)).containsExactly(2);
    }

    private long countObjects() {
        long count = 0;
        for (var ignored : rawClient(MINIO).listObjects(ListObjectsArgs.builder().bucket(BUCKET).recursive(true).build())) {
            count++;
        }
        return count;
    }
}
