package dev.inkspace.api.storage.minio;

import java.time.Duration;
import io.minio.MinioClient;
import okhttp3.OkHttpClient;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import dev.inkspace.api.config.AppProperties;

/**
 * Two clients with different timeouts: one allows a 25 MiB transfer, the other keeps readiness checks and
 * bucket setup short when the server hangs. The timeouts were chosen for local use.
 */
@Configuration(proxyBeanMethods = false)
class MinioStorageConfiguration {
    static final Duration OPERATION_CONNECT_TIMEOUT = Duration.ofSeconds(5);
    static final Duration OPERATION_IO_TIMEOUT = Duration.ofSeconds(30);
    static final Duration PROBE_CONNECT_TIMEOUT = Duration.ofSeconds(2);
    static final Duration PROBE_IO_TIMEOUT = Duration.ofSeconds(2);
    /** Limit for one whole call, however many steps it has. */
    static final Duration PROBE_CALL_TIMEOUT = Duration.ofSeconds(2);
    /** Without a region, the SDK asks the server for it first, which doubles the calls. */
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
