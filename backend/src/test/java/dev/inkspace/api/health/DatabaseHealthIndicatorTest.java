package dev.inkspace.api.health;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;

import java.sql.Connection;
import java.sql.SQLException;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import javax.sql.DataSource;
import org.junit.jupiter.api.Test;
import org.springframework.boot.health.contributor.Health;
import org.springframework.boot.health.contributor.Status;

class DatabaseHealthIndicatorTest {
    final DataSource dataSource = mock(DataSource.class);
    final Connection connection = mock(Connection.class);
    final DatabaseHealthIndicator indicator = new DatabaseHealthIndicator(dataSource);

    @Test
    void validConnectionIsUpAndUsesABoundedCheck() throws Exception {
        given(dataSource.getConnection()).willReturn(connection);
        given(connection.isValid(DatabaseHealthIndicator.VALIDATION_TIMEOUT_SECONDS)).willReturn(true);
        Health health = indicator.health();
        assertThat(health.getStatus()).isEqualTo(Status.UP);
        assertThat(health.getDetails()).isEmpty();
        verify(connection).isValid(DatabaseHealthIndicator.VALIDATION_TIMEOUT_SECONDS);
        verify(connection).close();
        assertThat(DatabaseHealthIndicator.VALIDATION_TIMEOUT_SECONDS).isPositive(); // 0 would mean "no timeout"
    }

    @Test
    void invalidConnectionIsDown() throws Exception {
        given(dataSource.getConnection()).willReturn(connection);
        given(connection.isValid(DatabaseHealthIndicator.VALIDATION_TIMEOUT_SECONDS)).willReturn(false);
        assertThat(indicator.health().getStatus()).isEqualTo(Status.DOWN);
    }

    @Test
    void connectionFailureIsDownWithoutDetails() throws Exception {
        given(dataSource.getConnection()).willThrow(new SQLException("Connection to db.internal:5432 refused"));
        Health health = indicator.health();
        assertThat(health.getStatus()).isEqualTo(Status.DOWN);
        assertThat(health.getDetails()).isEmpty();
    }

    @Test
    void aHungConnectionBorrowIsDownWithinTheBoundAndTheLateConnectionIsClosed() throws Exception {
        CountDownLatch release = new CountDownLatch(1);
        given(dataSource.getConnection()).willAnswer(invocation -> {
            release.await(10, TimeUnit.SECONDS); // PostgreSQL accepts TCP but never answers
            return connection;
        });
        long start = System.nanoTime();
        assertThat(indicator.health().getStatus()).isEqualTo(Status.DOWN);
        long elapsed = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - start);
        assertThat(elapsed).isLessThan(DatabaseHealthIndicator.CHECK_TIMEOUT.toMillis() + 500);
        release.countDown();
        verify(connection, timeout(2000)).close();
    }
}
