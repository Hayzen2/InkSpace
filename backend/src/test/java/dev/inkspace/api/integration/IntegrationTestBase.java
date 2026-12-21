package dev.inkspace.api.integration;

import io.minio.MinioClient;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;

/** The full stack for integration tests: PostgreSQL plus one shared MinIO container. */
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

    /** A raw client for assertions that must bypass the application (test code only). */
    static MinioClient rawClient(GenericContainer<?> minio) {
        return MinioClient.builder().endpoint(endpoint(minio)).credentials(MINIO_USER, MINIO_PASSWORD).build();
    }
}
