package dev.inkspace.api.integration;

import io.minio.MinioClient;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;

/** Adds one shared MinIO container to the database tests. */
public abstract class IntegrationTestBase extends DatabaseIntegrationTestBase {
    public static final String BUCKET = "inkspace-it";
    static final GenericContainer<?> MINIO = minio();

    static {
        MINIO.start();
    }

    @DynamicPropertySource
    static void storageProperties(DynamicPropertyRegistry registry) {
        registerStorage(registry, MINIO, BUCKET);
    }

    /** For checks that must not go through the application. */
    static MinioClient rawClient(GenericContainer<?> minio) {
        return MinioClient.builder().endpoint(endpoint(minio)).credentials(MINIO_USER, MINIO_PASSWORD).build();
    }
}
