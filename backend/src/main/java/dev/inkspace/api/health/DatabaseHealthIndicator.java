package dev.inkspace.api.health;

import java.sql.Connection;
import java.time.Duration;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import javax.sql.DataSource;
import jakarta.annotation.PreDestroy;
import org.springframework.boot.health.contributor.Health;
import org.springframework.boot.health.contributor.HealthIndicator;
import org.springframework.stereotype.Component;

/**
 * The {@code db} readiness component, replacing Actuator's DataSource indicator (same bean name).
 *
 * <p>Actuator's version validates with {@code isValid(0)}, which never times out when PostgreSQL accepts the
 * TCP connection but does not answer (for example a paused container), and borrowing a connection can wait
 * for Hikari's full connection timeout. Here the whole check runs on a separate thread and readiness gives up
 * after {@link #CHECK_TIMEOUT}, so the readiness probe answers quickly even when the database hangs. A check
 * that gives up keeps running in the background until Hikari's own timeouts end it, and the connection it
 * borrows late is still returned to the pool. Status only, no details.
 */
@Component("dbHealthIndicator")
public class DatabaseHealthIndicator implements HealthIndicator {
    static final Duration CHECK_TIMEOUT = Duration.ofSeconds(2);
    /** Shorter than the overall bound, so a slow but healthy database can still answer in time. */
    static final int VALIDATION_TIMEOUT_SECONDS = 1;

    private final DataSource dataSource;
    // Threads are only ever blocked for as long as Hikari's timeouts allow, so a cached pool stays small.
    private final ExecutorService checks = Executors.newCachedThreadPool(runnable -> {
        Thread thread = new Thread(runnable, "db-health-check");
        thread.setDaemon(true);
        return thread;
    });

    public DatabaseHealthIndicator(DataSource dataSource) {
        this.dataSource = dataSource;
    }

    @Override
    public Health health() {
        try {
            boolean valid = CompletableFuture.supplyAsync(this::isValid, checks)
                .get(CHECK_TIMEOUT.toMillis(), TimeUnit.MILLISECONDS);
            return valid ? Health.up().build() : Health.down().build();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return Health.down().build();
        } catch (Exception e) {
            return Health.down().build();
        }
    }

    private boolean isValid() {
        try (Connection connection = dataSource.getConnection()) {
            return connection.isValid(VALIDATION_TIMEOUT_SECONDS);
        } catch (Exception e) {
            return false;
        }
    }

    @PreDestroy
    void shutdown() {
        checks.shutdownNow();
    }
}
