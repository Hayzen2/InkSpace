package dev.inkspace.api.storage.minio;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.atLeast;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

import java.io.IOException;
import java.time.Duration;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import io.minio.BucketExistsArgs;
import io.minio.MakeBucketArgs;
import io.minio.MinioClient;
import io.minio.errors.MinioException;
import dev.inkspace.api.storage.StorageUnavailableException;

class StorageInitializerTest {
    static final Duration RETRY = Duration.ofMillis(100);
    static final Duration WAIT = Duration.ofMillis(500);
    final MinioClient client = mock(MinioClient.class);
    final StorageInitializer initializer =
        new StorageInitializer(client, MinioObjectStorageServiceTest.PROPS, RETRY, WAIT);

    @AfterEach
    void stop() {
        initializer.shutdown();
    }

    static long millisSince(long start) {
        return TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - start);
    }

    @Test
    void createsTheBucketWhenMissing() throws Exception {
        given(client.bucketExists(any(BucketExistsArgs.class))).willReturn(false);
        assertThat(initializer.initialize()).isTrue();
        verify(client).makeBucket(any(MakeBucketArgs.class));
        assertThat(initializer.isInitialized()).isTrue();
    }

    @Test
    void leavesAnExistingBucketAlone() throws Exception {
        given(client.bucketExists(any(BucketExistsArgs.class))).willReturn(true);
        assertThat(initializer.initialize()).isTrue();
        verify(client, never()).makeBucket(any(MakeBucketArgs.class));
    }

    @Test
    void treatsAConcurrentlyCreatedBucketAsSuccess() throws Exception {
        given(client.bucketExists(any(BucketExistsArgs.class))).willReturn(false);
        org.mockito.BDDMockito.willThrow(MinioObjectStorageServiceTest.s3Error("BucketAlreadyOwnedByYou"))
            .given(client).makeBucket(any(MakeBucketArgs.class));
        assertThat(initializer.initialize()).isTrue();
    }

    @Test
    void failedStartupDoesNotThrow() throws Exception {
        given(client.bucketExists(any(BucketExistsArgs.class))).willThrow(new MinioException(new IOException("refused")));
        assertThatCode(() -> initializer.run(null)).doesNotThrowAnyException();
        verify(client, timeout(2000)).bucketExists(any(BucketExistsArgs.class));
        assertThat(initializer.isInitialized()).isFalse();
    }

    @Test
    void retriesInTheBackgroundUntilStorageIsBack() throws Exception {
        given(client.bucketExists(any(BucketExistsArgs.class)))
            .willThrow(new MinioException(new IOException("refused")))
            .willThrow(new MinioException(new IOException("refused")))
            .willReturn(true);
        initializer.run(null);
        verify(client, timeout(3000).times(3)).bucketExists(any(BucketExistsArgs.class));
        initializer.ensureInitialized(); // no request was needed to get here, but it confirms the state
        assertThat(initializer.isInitialized()).isTrue();
    }

    @Test
    void ensureInitializedSkipsTheClientOnceInitialized() throws Exception {
        given(client.bucketExists(any(BucketExistsArgs.class))).willReturn(true);
        initializer.ensureInitialized();
        initializer.ensureInitialized();
        verify(client, times(1)).bucketExists(any(BucketExistsArgs.class));
    }

    @Test
    void ensureInitializedFailsFastWhenStorageIsDown() throws Exception {
        given(client.bucketExists(any(BucketExistsArgs.class))).willThrow(new MinioException(new IOException("refused")));
        long start = System.nanoTime();
        assertThatThrownBy(initializer::ensureInitialized).isInstanceOf(StorageUnavailableException.class);
        assertThat(millisSince(start)).isLessThan(WAIT.toMillis() + 1000);
    }

    @Test
    void ensureInitializedFailsFastWhileAnAttemptHangs() throws Exception {
        CountDownLatch release = new CountDownLatch(1);
        given(client.bucketExists(any(BucketExistsArgs.class))).willAnswer(invocation -> {
            release.await(10, TimeUnit.SECONDS); // a hung endpoint
            return true;
        });
        initializer.run(null);
        long start = System.nanoTime();
        assertThatThrownBy(initializer::ensureInitialized).isInstanceOf(StorageUnavailableException.class);
        assertThat(millisSince(start)).isLessThan(WAIT.toMillis() + 1000);
        release.countDown();
    }

    @Test
    void anInterruptedWaitIsUnavailableAndKeepsTheInterruptFlag() throws Exception {
        CountDownLatch release = new CountDownLatch(1);
        given(client.bucketExists(any(BucketExistsArgs.class))).willAnswer(invocation -> {
            release.await(10, TimeUnit.SECONDS);
            return true;
        });
        initializer.run(null);
        Thread.currentThread().interrupt();
        try {
            assertThatThrownBy(initializer::ensureInitialized).isInstanceOf(StorageUnavailableException.class);
            assertThat(Thread.currentThread().isInterrupted()).isTrue();
        } finally {
            Thread.interrupted();
            release.countDown();
        }
    }

    @Test
    void allowsOneAttemptAtATime() throws Exception {
        CountDownLatch entered = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        given(client.bucketExists(any(BucketExistsArgs.class))).willAnswer(invocation -> {
            entered.countDown();
            release.await(5, TimeUnit.SECONDS);
            return true;
        });
        CompletableFuture<Boolean> first = CompletableFuture.supplyAsync(initializer::initialize);
        assertThat(entered.await(5, TimeUnit.SECONDS)).isTrue();
        assertThat(initializer.initialize()).isFalse(); // a second caller does not start another attempt
        release.countDown();
        assertThat(first.get(5, TimeUnit.SECONDS)).isTrue();
        verify(client, times(1)).bucketExists(any(BucketExistsArgs.class));
    }

    @Test
    void startupAttemptDoesNotBlockStartup() throws Exception {
        CountDownLatch release = new CountDownLatch(1);
        given(client.bucketExists(any(BucketExistsArgs.class))).willAnswer(invocation -> {
            release.await(5, TimeUnit.SECONDS); // a hung endpoint
            return true;
        });
        long start = System.nanoTime();
        initializer.run(null);
        assertThat(millisSince(start)).isLessThan(1000);
        release.countDown();
        verify(client, timeout(2000)).bucketExists(any(BucketExistsArgs.class));
        initializer.ensureInitialized();
        assertThat(initializer.isInitialized()).isTrue();
    }

    @Test
    void ensureInitializedWaitsForAnAttemptInFlight() throws Exception {
        CountDownLatch entered = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        given(client.bucketExists(any(BucketExistsArgs.class))).willAnswer(invocation -> {
            entered.countDown();
            release.await(5, TimeUnit.SECONDS);
            return true;
        });
        initializer.run(null);
        assertThat(entered.await(5, TimeUnit.SECONDS)).isTrue();
        CompletableFuture<Void> operation = CompletableFuture.runAsync(initializer::ensureInitialized);
        Thread.sleep(100);
        assertThat(operation).as("the operation waits for the attempt in flight").isNotDone();
        release.countDown();
        operation.get(5, TimeUnit.SECONDS);
        assertThat(initializer.isInitialized()).isTrue();
        verify(client, times(1)).bucketExists(any(BucketExistsArgs.class));
    }

    @Test
    void aBucketReportedMissingDuringAnAttemptIsCheckedAgain() throws Exception {
        CountDownLatch entered = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        AtomicInteger calls = new AtomicInteger();
        given(client.bucketExists(any(BucketExistsArgs.class))).willAnswer(invocation -> {
            if (calls.incrementAndGet() == 1) {
                entered.countDown();
                release.await(5, TimeUnit.SECONDS); // this attempt saw the bucket before it disappeared
            }
            return true;
        });
        initializer.run(null);
        assertThat(entered.await(5, TimeUnit.SECONDS)).isTrue();
        initializer.requestInitialization(); // a probe found the bucket missing meanwhile
        release.countDown();
        verify(client, timeout(3000).times(2)).bucketExists(any(BucketExistsArgs.class));
        initializer.ensureInitialized();
        verify(client, atLeast(2)).bucketExists(any(BucketExistsArgs.class));
    }
}
