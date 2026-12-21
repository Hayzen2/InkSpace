package dev.inkspace.api.health;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

import org.junit.jupiter.api.Test;
import org.springframework.boot.health.contributor.Health;
import org.springframework.boot.health.contributor.Status;
import dev.inkspace.api.storage.ObjectStorageService;
import dev.inkspace.api.storage.StorageAvailability;

class StorageHealthIndicatorTest {
    final ObjectStorageService storage = mock(ObjectStorageService.class);
    final StorageHealthIndicator indicator = new StorageHealthIndicator(storage);

    @Test
    void availableIsUp() {
        given(storage.checkAvailability()).willReturn(StorageAvailability.AVAILABLE);
        Health health = indicator.health();
        assertThat(health.getStatus()).isEqualTo(Status.UP);
        assertThat(health.getDetails()).isEmpty();
    }

    @Test
    void unavailableIsDownWithoutDetails() {
        given(storage.checkAvailability()).willReturn(StorageAvailability.UNAVAILABLE);
        Health health = indicator.health();
        assertThat(health.getStatus()).isEqualTo(Status.DOWN);
        assertThat(health.getDetails()).isEmpty();
    }

    @Test
    void notInitializedIsDownWithoutDetails() {
        given(storage.checkAvailability()).willReturn(StorageAvailability.NOT_INITIALIZED);
        Health health = indicator.health();
        assertThat(health.getStatus()).isEqualTo(Status.DOWN);
        assertThat(health.getDetails()).isEmpty();
    }

    @Test
    void probesLiveOnEveryCall() {
        given(storage.checkAvailability()).willReturn(StorageAvailability.AVAILABLE, StorageAvailability.UNAVAILABLE);
        assertThat(indicator.health().getStatus()).isEqualTo(Status.UP);
        assertThat(indicator.health().getStatus()).isEqualTo(Status.DOWN);
        verify(storage, times(2)).checkAvailability();
    }
}
