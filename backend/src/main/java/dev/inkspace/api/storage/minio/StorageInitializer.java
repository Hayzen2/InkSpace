package dev.inkspace.api.storage.minio;

import java.time.Duration;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.ReentrantLock;
import io.minio.BucketExistsArgs;
import io.minio.MakeBucketArgs;
import io.minio.MinioClient;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;
import dev.inkspace.api.config.AppProperties;
import dev.inkspace.api.storage.StorageUnavailableException;

/**
 * Makes sure the configured bucket exists, without ever delaying startup or holding a request for long.
 *
 * <p>Attempts run on one background thread: at startup, and again every {@link #DEFAULT_RETRY_DELAY} until
 * one succeeds, so storage recovers on its own after an outage. When the readiness probe or an operation
 * finds the bucket missing, the earlier success is forgotten and a new attempt starts at once. Attempts use
 * the probe client, so each call is short and bounded.
 *
 * <p>A storage operation waits at most {@link #DEFAULT_OPERATION_WAIT} for the bucket and then fails with
 * 503, instead of calling a storage server that has just failed. Success here only avoids redundant create
 * calls; it is never taken as proof that storage is available (that is
 * {@link MinioObjectStorageService#checkAvailability()}).
 */
@Component
public class StorageInitializer implements ApplicationRunner {
    private static final Logger log = LoggerFactory.getLogger(StorageInitializer.class);
    static final Duration DEFAULT_RETRY_DELAY = Duration.ofSeconds(5);
    static final Duration DEFAULT_OPERATION_WAIT = Duration.ofSeconds(5);

    private final MinioClient client;
    private final String bucket;
    private final Duration retryDelay;
    private final Duration operationWait;
    /** One network attempt at a time, whether started in the background or directly. */
    private final ReentrantLock attempt = new ReentrantLock();
    private final ScheduledExecutorService background = Executors.newSingleThreadScheduledExecutor(runnable -> {
        Thread thread = new Thread(runnable, "storage-initializer");
        thread.setDaemon(true);
        return thread;
    });

    // Guarded by "this".
    private boolean initialized;
    /** Bumped whenever the bucket is reported missing, so an attempt that started earlier cannot count. */
    private long generation;
    /** The next background attempt, scheduled or running; null when none is planned. */
    private ScheduledFuture<?> next;
    /** Logs an outage once instead of on every retry. */
    private boolean outageLogged;

    @Autowired
    public StorageInitializer(@Qualifier("storageProbeClient") MinioClient client, AppProperties properties) {
        this(client, properties, DEFAULT_RETRY_DELAY, DEFAULT_OPERATION_WAIT);
    }

    StorageInitializer(MinioClient client, AppProperties properties, Duration retryDelay, Duration operationWait) {
        this.client = client;
        this.bucket = properties.storage().bucket();
        this.retryDelay = retryDelay;
        this.operationWait = operationWait;
    }

    @Override
    public void run(ApplicationArguments args) {
        requestInitialization();
    }

    /** One attempt on the calling thread. Returns false on failure, or if another attempt is running. */
    boolean initialize() {
        if (!attempt.tryLock()) return false;
        try {
            long started;
            synchronized (this) {
                started = generation;
            }
            boolean created = createIfMissing();
            synchronized (this) {
                if (created && generation == started) {
                    if (!initialized) log.info("Object storage bucket is ready");
                    initialized = true;
                    outageLogged = false;
                    notifyAll();
                }
            }
            return created;
        } finally {
            attempt.unlock();
        }
    }

    private boolean createIfMissing() {
        try {
            if (!client.bucketExists(BucketExistsArgs.builder().bucket(bucket).build())) {
                try {
                    client.makeBucket(MakeBucketArgs.builder().bucket(bucket).build());
                    log.info("Created object storage bucket");
                } catch (Exception e) {
                    String code = MinioErrors.s3Code(e);
                    if (!"BucketAlreadyOwnedByYou".equals(code) && !"BucketAlreadyExists".equals(code)) throw e;
                }
            }
            return true;
        } catch (Exception e) {
            logOutage(e);
            return false;
        }
    }

    private synchronized void logOutage(Exception e) {
        if (outageLogged) {
            log.debug("Object storage is still not ready ({})", MinioErrors.category(e));
        } else {
            log.warn("Object storage is not ready ({}); retrying every {} s", MinioErrors.category(e),
                retryDelay.toSeconds());
            outageLogged = true;
        }
    }

    private void attemptInBackground() {
        boolean created = initialize();
        synchronized (this) {
            next = null;
            if (initialized) return;
            // A successful attempt that does not count means the bucket was reported missing meanwhile:
            // check again at once. A failed attempt waits for the retry delay.
            schedule(created ? Duration.ZERO : retryDelay);
        }
    }

    /** Starts an attempt now, unless one is running; a retry that is still waiting is brought forward. */
    private void attemptSoon() {
        if (next != null && next.getDelay(TimeUnit.MILLISECONDS) > 0 && next.cancel(false)) next = null;
        if (next == null) schedule(Duration.ZERO);
    }

    private void schedule(Duration delay) {
        try {
            next = background.schedule(this::attemptInBackground, delay.toMillis(), TimeUnit.MILLISECONDS);
        } catch (RejectedExecutionException e) {
            next = null; // shutting down
        }
    }

    /** Before an operation: waits briefly for the bucket, then fails fast with 503. */
    synchronized void ensureInitialized() {
        if (initialized) return;
        attemptSoon();
        long deadline = System.nanoTime() + operationWait.toNanos();
        while (!initialized) {
            long remaining = TimeUnit.NANOSECONDS.toMillis(deadline - System.nanoTime());
            if (remaining <= 0) throw new StorageUnavailableException("Storage bucket is not ready", null);
            try {
                wait(remaining);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new StorageUnavailableException("Interrupted while waiting for storage", e);
            }
        }
    }

    /** The bucket is missing: forget the earlier success and check again now. */
    synchronized void requestInitialization() {
        initialized = false;
        generation++;
        attemptSoon();
    }

    synchronized boolean isInitialized() {
        return initialized;
    }

    @PreDestroy
    void shutdown() {
        background.shutdownNow();
    }
}
