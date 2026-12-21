package dev.inkspace.api.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import javax.sql.DataSource;
import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.FlywayException;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.env.Environment;
import org.springframework.jdbc.core.JdbcTemplate;

/** Flyway and Hibernate against real PostgreSQL: migrations apply once, are validated, and never clean. */
class DatabaseMigrationIT extends IntegrationTestBase {
    @Autowired JdbcTemplate jdbc;
    @Autowired Flyway flyway;
    @Autowired DataSource dataSource;
    @Autowired Environment environment;

    @Test
    void v1IsRecordedAsSuccessful() {
        List<String> rows = jdbc.queryForList(
            "SELECT version FROM flyway_schema_history WHERE success AND version IS NOT NULL ORDER BY installed_rank",
            String.class);
        assertThat(rows).containsExactly("1");
    }

    @Test
    void tablesAndIndexExist() {
        List<String> tables = jdbc.queryForList(
            "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name",
            String.class);
        assertThat(tables).contains("app_users", "projects", "flyway_schema_history");
        Integer index = jdbc.queryForObject(
            "SELECT count(*) FROM pg_indexes WHERE indexname = 'idx_projects_owner_updated'", Integer.class);
        assertThat(index).isEqualTo(1);
    }

    @Test
    void secondMigrateAppliesNothing() {
        assertThat(flyway.migrate().migrationsExecuted).isZero();
    }

    @Test
    void schemaSafetySettingsAreExplicit() {
        assertThat(environment.getProperty("spring.jpa.hibernate.ddl-auto")).isEqualTo("validate");
        assertThat(environment.getProperty("spring.flyway.clean-disabled")).isEqualTo("true");
        assertThat(environment.getProperty("spring.flyway.validate-on-migrate")).isEqualTo("true");
        assertThat(environment.getProperty("spring.flyway.baseline-on-migrate")).isEqualTo("false");
        assertThat(flyway.getConfiguration().isCleanDisabled()).isTrue();
    }

    @Test
    void changedChecksumFailsValidationWithoutDroppingTheSchema() {
        Flyway tampered = Flyway.configure().dataSource(dataSource)
            .locations("classpath:db/tampered").cleanDisabled(true).load();
        assertThatThrownBy(tampered::migrate).isInstanceOf(FlywayException.class).hasMessageContaining("checksum");
        assertThat(tableCount("app_users")).isEqualTo(1);
        assertThat(tableCount("projects")).isEqualTo(1);
    }

    @Test
    void failingMigrationFailsWithoutDroppingTheSchema() {
        Flyway failing = Flyway.configure().dataSource(dataSource)
            .locations("classpath:db/migration", "classpath:db/failing").cleanDisabled(true).load();
        assertThatThrownBy(failing::migrate).isInstanceOf(FlywayException.class);
        assertThat(tableCount("app_users")).isEqualTo(1);
        assertThat(tableCount("broken")).isZero();
        Integer failedRows = jdbc.queryForObject(
            "SELECT count(*) FROM flyway_schema_history WHERE version = '2'", Integer.class);
        assertThat(failedRows).as("PostgreSQL rolls the failed migration back, so nothing is recorded").isZero();
    }

    private int tableCount(String name) {
        return jdbc.queryForObject("SELECT count(*) FROM information_schema.tables WHERE table_name = ?",
            Integer.class, name);
    }
}
