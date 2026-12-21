package dev.inkspace.api.config;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.Base64;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.WebApplicationType;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.context.annotation.Configuration;

@ExtendWith(OutputCaptureExtension.class)
class AppPropertiesTest {
    static final String JWT = Base64.getEncoder().encodeToString("0123456789abcdef0123456789abcdef".getBytes());
    static final String STORAGE_SECRET = "storage-secret-value-xyz";

    @Configuration
    @EnableConfigurationProperties(AppProperties.class)
    static class Props {}

    private final ApplicationContextRunner runner = new ApplicationContextRunner()
        .withUserConfiguration(Props.class)
        .withPropertyValues(
            "app.jwt-secret-base64=" + JWT,
            "app.cors-origin=http://localhost:5173",
            "app.storage.endpoint=http://localhost:9000",
            "app.storage.access-key=access",
            "app.storage.secret-key=" + STORAGE_SECRET,
            "app.storage.bucket=inkspace-projects");

    @Test
    void bindsValidConfiguration() {
        runner.run(context -> {
            assertThat(context).hasNotFailed();
            AppProperties props = context.getBean(AppProperties.class);
            assertThat(props.storage().bucket()).isEqualTo("inkspace-projects");
            assertThat(props.jwtSecretBase64()).isEqualTo(JWT);
        });
    }

    @Test
    void missingJwtSecretFailsNamingTheProperty() {
        runner.withPropertyValues("app.jwt-secret-base64=").run(context -> {
            assertThat(context).hasFailed();
            String message = fullMessage(context.getStartupFailure());
            assertThat(message).contains("jwtSecretBase64").doesNotContain(STORAGE_SECRET);
        });
    }

    @Test
    void blankStorageSecretFailsNamingTheProperty() {
        runner.withPropertyValues("app.storage.secret-key=").run(context -> {
            assertThat(context).hasFailed();
            String message = fullMessage(context.getStartupFailure());
            assertThat(message).contains("storage.secretKey").doesNotContain(JWT);
        });
    }

    @Test
    void blankBucketFails() {
        runner.withPropertyValues("app.storage.bucket= ").run(context -> {
            assertThat(context).hasFailed();
            assertThat(fullMessage(context.getStartupFailure())).contains("storage.bucket");
        });
    }

    @Test
    void shortJwtKeyFailsWithoutRevealingIt() {
        String shortKey = Base64.getEncoder().encodeToString("short-key-only-16".getBytes());
        runner.withPropertyValues("app.jwt-secret-base64=" + shortKey).run(context -> {
            assertThat(context).hasFailed();
            String message = fullMessage(context.getStartupFailure());
            assertThat(message).contains("jwt-secret-base64").doesNotContain(shortKey);
        });
    }

    @Test
    void invalidBase64JwtKeyFails() {
        runner.withPropertyValues("app.jwt-secret-base64=not*base64*at*all*").run(context -> {
            assertThat(context).hasFailed();
            assertThat(fullMessage(context.getStartupFailure())).contains("jwt-secret-base64");
        });
    }

    @Test
    void startupFailureLogNamesThePropertyButNotSecrets(CapturedOutput output) {
        String shortKey = Base64.getEncoder().encodeToString("short-key-only-16".getBytes());
        SpringApplication app = new SpringApplication(Props.class);
        app.setWebApplicationType(WebApplicationType.NONE);
        assertThatThrownBy(() -> app.run(
            "--app.jwt-secret-base64=" + shortKey,
            "--app.cors-origin=http://localhost:5173",
            "--app.storage.endpoint=http://localhost:9000",
            "--app.storage.access-key=access",
            "--app.storage.secret-key=",
            "--app.storage.bucket=b")).isInstanceOf(Exception.class);
        assertThat(output.getAll())
            .contains("app.storage.secretKey")
            .contains("jwt-secret-base64")
            .doesNotContain(shortKey);
    }

    @Test
    void toStringRedactsSecrets() {
        AppProperties props = new AppProperties(JWT, "http://localhost:5173",
            new AppProperties.Storage("http://localhost:9000", "access", STORAGE_SECRET, "bucket"));
        assertThat(props.toString()).doesNotContain(JWT).doesNotContain(STORAGE_SECRET).contains("bucket");
        assertThat(props.storage().toString()).doesNotContain(STORAGE_SECRET);
    }

    private static String fullMessage(Throwable t) {
        StringBuilder sb = new StringBuilder();
        for (Throwable c = t; c != null; c = c.getCause()) sb.append(c).append('\n');
        return sb.toString();
    }
}
