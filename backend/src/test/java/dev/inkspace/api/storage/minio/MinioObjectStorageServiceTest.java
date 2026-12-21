package dev.inkspace.api.storage.minio;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.BDDMockito.given;
import static org.mockito.BDDMockito.willThrow;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

import java.io.IOException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import io.minio.BucketExistsArgs;
import io.minio.GetObjectArgs;
import io.minio.MinioClient;
import io.minio.PutObjectArgs;
import io.minio.RemoveObjectArgs;
import io.minio.StatObjectArgs;
import io.minio.errors.ErrorResponseException;
import io.minio.errors.MinioException;
import io.minio.messages.ErrorResponse;
import dev.inkspace.api.config.AppProperties;
import dev.inkspace.api.storage.StorageAvailability;
import dev.inkspace.api.storage.StorageObjectNotFoundException;
import dev.inkspace.api.storage.StorageUnavailableException;

class MinioObjectStorageServiceTest {
    static final AppProperties PROPS = new AppProperties("k", "http://localhost:5173",
        new AppProperties.Storage("http://minio:9000", "access", "secret", "bucket"));

    MinioClient operations;
    MinioClient probe;
    StorageInitializer initializer;
    MinioObjectStorageService storage;

    static ErrorResponseException s3Error(String code) {
        return new ErrorResponseException(new ErrorResponse(code, "msg", "bucket", "key", "/bucket/key", "r", "h"),
            null, null);
    }

    @BeforeEach
    void setUp() throws Exception {
        operations = mock(MinioClient.class);
        probe = mock(MinioClient.class);
        initializer = new StorageInitializer(probe, PROPS, StorageInitializerTest.RETRY, StorageInitializerTest.WAIT);
        storage = new MinioObjectStorageService(operations, probe, initializer, PROPS);
        given(probe.bucketExists(any(BucketExistsArgs.class))).willReturn(true);
    }

    @AfterEach
    void stop() {
        initializer.shutdown();
    }

    @Test
    void putSendsBytesAndContentType() throws Exception {
        storage.put("a/b.inkproj", new byte[] {1, 2, 3}, "application/zip");
        verify(operations).putObject(any(PutObjectArgs.class));
    }

    @Test
    void getMissingKeyIsNotFound() throws Exception {
        given(operations.getObject(any(GetObjectArgs.class))).willThrow(s3Error("NoSuchKey"));
        assertThatThrownBy(() -> storage.get("missing")).isInstanceOf(StorageObjectNotFoundException.class);
    }

    @Test
    void ioFailureIsUnavailable() throws Exception {
        given(operations.getObject(any(GetObjectArgs.class)))
            .willThrow(new MinioException(new IOException("connect timed out")));
        assertThatThrownBy(() -> storage.get("k")).isInstanceOf(StorageUnavailableException.class);
    }

    @Test
    void runtimeClientFailureIsUnavailable() throws Exception {
        willThrow(new IllegalStateException("okhttp gave up")).given(operations).putObject(any(PutObjectArgs.class));
        assertThatThrownBy(() -> storage.put("k", new byte[] {1}, "application/zip"))
            .isInstanceOf(StorageUnavailableException.class);
    }

    @Test
    void credentialFailureIsUnavailable() throws Exception {
        willThrow(s3Error("InvalidAccessKeyId")).given(operations).putObject(any(PutObjectArgs.class));
        assertThatThrownBy(() -> storage.put("k", new byte[] {1}, "application/zip"))
            .isInstanceOf(StorageUnavailableException.class);
    }

    @Test
    void unavailableMessagesNeverContainCredentials() throws Exception {
        willThrow(s3Error("SignatureDoesNotMatch")).given(operations).putObject(any(PutObjectArgs.class));
        assertThatThrownBy(() -> storage.put("k", new byte[] {1}, "application/zip"))
            .hasMessageNotContaining("secret").hasMessageNotContaining("access");
    }

    @Test
    void existsIsFalseForMissingKey() throws Exception {
        given(operations.statObject(any(StatObjectArgs.class))).willThrow(s3Error("NoSuchKey"));
        assertThat(storage.exists("missing")).isFalse();
    }

    @Test
    void deleteRemovesTheObject() throws Exception {
        storage.delete("k");
        verify(operations).removeObject(any(RemoveObjectArgs.class));
    }

    @Test
    void operationSucceedsOnceABackgroundRetryCreatesTheBucket() throws Exception {
        given(probe.bucketExists(any(BucketExistsArgs.class)))
            .willThrow(new MinioException(new IOException("refused"))).willReturn(false);
        initializer.run(null); // startup attempt fails, but does not throw
        verify(probe, timeout(2000)).bucketExists(any(BucketExistsArgs.class));
        storage.put("k", new byte[] {1}, "application/zip");
        verify(probe).makeBucket(any());
        verify(operations).putObject(any(PutObjectArgs.class));
        assertThat(initializer.isInitialized()).isTrue();
    }

    @Test
    void operationIsNotAttemptedWhileTheBucketIsNotReady() throws Exception {
        given(probe.bucketExists(any(BucketExistsArgs.class))).willThrow(new MinioException(new IOException("refused")));
        assertThatThrownBy(() -> storage.put("k", new byte[] {1}, "application/zip"))
            .isInstanceOf(StorageUnavailableException.class);
        verify(operations, never()).putObject(any(PutObjectArgs.class));
    }

    @Test
    void availabilityProbesOnEveryCallEvenAfterInitialization() throws Exception {
        initializer.ensureInitialized();
        clearInvocations(probe);
        given(probe.bucketExists(any(BucketExistsArgs.class))).willReturn(true)
            .willThrow(new MinioException(new IOException("connect timed out")));
        assertThat(storage.checkAvailability()).isEqualTo(StorageAvailability.AVAILABLE);
        assertThat(storage.checkAvailability()).isEqualTo(StorageAvailability.UNAVAILABLE);
        verify(probe, times(2)).bucketExists(any(BucketExistsArgs.class));
    }

    @Test
    void availabilityNeverThrows() throws Exception {
        given(probe.bucketExists(any(BucketExistsArgs.class))).willThrow(new IllegalStateException("boom"));
        assertThat(storage.checkAvailability()).isEqualTo(StorageAvailability.UNAVAILABLE);
    }

    @Test
    void missingBucketIsNotInitializedAndSchedulesReinitialization() throws Exception {
        initializer.ensureInitialized();
        given(probe.bucketExists(any(BucketExistsArgs.class))).willReturn(false);
        assertThat(storage.checkAvailability()).isEqualTo(StorageAvailability.NOT_INITIALIZED);
        verify(probe, timeout(2000)).makeBucket(any());
    }

    @Test
    void availabilityUsesOnlyTheProbeClient() throws Exception {
        given(probe.bucketExists(any(BucketExistsArgs.class))).willReturn(true);
        storage.checkAvailability();
        verify(operations, never()).bucketExists(any(BucketExistsArgs.class));
    }
}
