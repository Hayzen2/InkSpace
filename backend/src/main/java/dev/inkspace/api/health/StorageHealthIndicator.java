package dev.inkspace.api.health;

import org.springframework.boot.health.contributor.Health;
import org.springframework.boot.health.contributor.HealthIndicator;
import org.springframework.stereotype.Component;
import dev.inkspace.api.storage.ObjectStorageService;
import dev.inkspace.api.storage.StorageAvailability;

/**
 * The {@code storage} readiness component. Each call runs the storage port's live, time-bounded probe; no
 * result is cached, so an outage after a successful startup shows on the next request. Status only, no details.
 */
@Component("storage")
public class StorageHealthIndicator implements HealthIndicator {
    private final ObjectStorageService storage;

    public StorageHealthIndicator(ObjectStorageService storage) {
        this.storage = storage;
    }

    @Override
    public Health health() {
        return storage.checkAvailability() == StorageAvailability.AVAILABLE ? Health.up().build() : Health.down().build();
    }
}
