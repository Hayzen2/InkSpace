package dev.inkspace.api.config;

import static org.junit.jupiter.api.Assertions.assertThrows;
import java.util.Base64;
import org.junit.jupiter.api.Test;

class SecurityConfigTest {
    @Test
    void rejectsShortHmacSecret() {
        String tooShort = Base64.getEncoder().encodeToString(new byte[16]);
        AppProperties properties = new AppProperties(tooShort, "http://localhost:5173",
            new AppProperties.Storage("http://localhost:9000", "a", "s", "b"));
        assertThrows(IllegalStateException.class, () -> new SecurityConfig().secretKey(properties));
    }
}
