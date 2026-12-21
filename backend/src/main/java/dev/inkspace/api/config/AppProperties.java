package dev.inkspace.api.config;

import java.util.Base64;
import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

/**
 * Application settings bound from {@code app.*} (see application.yml for the environment variables).
 * Constraints only fail on blank or derived values, so a binding error never prints a secret.
 * {@link #toString()} is redacted; never log this object.
 */
@Validated
@ConfigurationProperties("app")
public record AppProperties(
    @NotBlank String jwtSecretBase64,
    @NotBlank String corsOrigin,
    @Valid @NotNull Storage storage) {

    public static final int MIN_JWT_KEY_BYTES = 32;

    /** Decodes the JWT key, or returns null when it is not valid Base64. */
    public byte[] jwtKeyBytes() {
        if (jwtSecretBase64 == null) return null;
        try {
            return Base64.getDecoder().decode(jwtSecretBase64.strip());
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    @AssertTrue(message = "app.jwt-secret-base64 must be Base64 that decodes to at least 32 bytes")
    public boolean isJwtSecretUsable() {
        byte[] key = jwtKeyBytes();
        return key != null && key.length >= MIN_JWT_KEY_BYTES;
    }

    @Override
    public String toString() {
        return "AppProperties[jwtSecretBase64=<redacted>, corsOrigin=" + corsOrigin + ", storage=" + storage + "]";
    }

    public record Storage(
        @NotBlank String endpoint,
        @NotBlank String accessKey,
        @NotBlank String secretKey,
        @NotBlank String bucket) {

        @Override
        public String toString() {
            return "Storage[endpoint=" + endpoint + ", accessKey=<redacted>, secretKey=<redacted>, bucket=" + bucket + "]";
        }
    }
}
