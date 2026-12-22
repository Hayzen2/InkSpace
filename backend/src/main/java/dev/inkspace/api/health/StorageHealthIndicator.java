package dev.inkspace.api.health;

import org.springframework.boot.health.contributor.Health;
import org.springframework.boot.health.contributor.HealthIndicator;
import org.springframework.stereotype.Component;
import dev.inkspace.api.storage.ObjectStorageService;
import dev.inkspace.api.storage.StorageAvailability;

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
