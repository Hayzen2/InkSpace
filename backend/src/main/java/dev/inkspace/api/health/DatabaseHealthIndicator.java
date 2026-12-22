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
 * Replaces Actuator's database check, which can wait forever when PostgreSQL accepts a connection but does
 * not answer. A check that takes too long ends in the background and still returns its connection.
 */
@Component("dbHealthIndicator")
public class DatabaseHealthIndicator implements HealthIndicator {
    static final Duration CHECK_TIMEOUT = Duration.ofSeconds(2);
    /** Shorter than the whole check, so a slow but healthy database can still answer in time. */
    static final int VALIDATION_TIMEOUT_SECONDS = 1;

    private final DataSource dataSource;
    // The pool stays small, because the connection timeouts end every blocked thread.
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
