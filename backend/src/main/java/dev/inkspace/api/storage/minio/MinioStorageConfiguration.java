package dev.inkspace.api.storage.minio;

import java.time.Duration;
import io.minio.MinioClient;
import okhttp3.OkHttpClient;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import dev.inkspace.api.config.AppProperties;

/**
 * Two MinIO clients that share endpoint and credentials but not timeouts: the operations client allows a
 * 25 MiB local transfer, the probe client bounds a readiness check and the bucket setup so a hung endpoint
 * cannot stall them. The values are starting points for local use; revisit them once real latency is measured.
 *
 * <p>Both clients name the region up front. Without it, the SDK first asks the server for the bucket's region,
 * which doubles the calls a probe makes. MinIO accepts any region unless one is configured on the server.
 */
@Configuration(proxyBeanMethods = false)
class MinioStorageConfiguration {
    static final Duration OPERATION_CONNECT_TIMEOUT = Duration.ofSeconds(5);
    static final Duration OPERATION_IO_TIMEOUT = Duration.ofSeconds(30);
    static final Duration PROBE_CONNECT_TIMEOUT = Duration.ofSeconds(2);
    static final Duration PROBE_IO_TIMEOUT = Duration.ofSeconds(2);
    /** Hard upper bound for one whole probe call, so the storage part of readiness takes at most this long. */
    static final Duration PROBE_CALL_TIMEOUT = Duration.ofSeconds(2);
    static final String REGION = "us-east-1";

    @Bean
    MinioClient storageOperationsClient(AppProperties properties) {
        OkHttpClient http = new OkHttpClient.Builder()
            .connectTimeout(OPERATION_CONNECT_TIMEOUT)
            .readTimeout(OPERATION_IO_TIMEOUT)
            .writeTimeout(OPERATION_IO_TIMEOUT)
            .build();
        return client(properties.storage(), http);
    }

    @Bean
    MinioClient storageProbeClient(AppProperties properties) {
        OkHttpClient http = new OkHttpClient.Builder()
            .connectTimeout(PROBE_CONNECT_TIMEOUT)
            .readTimeout(PROBE_IO_TIMEOUT)
            .writeTimeout(PROBE_IO_TIMEOUT)
            .callTimeout(PROBE_CALL_TIMEOUT)
            .retryOnConnectionFailure(false)
            .build();
        return client(properties.storage(), http);
    }

    private static MinioClient client(AppProperties.Storage storage, OkHttpClient http) {
        return MinioClient.builder()
            .endpoint(storage.endpoint())
            .credentials(storage.accessKey(), storage.secretKey())
            .region(REGION)
            .httpClient(http)
            .build();
    }
}
