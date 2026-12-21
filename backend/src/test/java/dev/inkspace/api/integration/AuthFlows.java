package dev.inkspace.api.integration;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.http.HttpResponse;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Register-and-login helper for integration tests that need a bearer token. */
final class AuthFlows {
    static final String PASSWORD = "it-password-123";
    private static final Pattern TOKEN = Pattern.compile("\"accessToken\"\\s*:\\s*\"([^\"]+)\"");

    private AuthFlows() {}

    static String registerAndLogin(DatabaseIntegrationTestBase test, String email) throws Exception {
        String credentials = "{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}";
        HttpResponse<String> register = test.http("POST", "/api/auth/register", credentials, null);
        assertThat(register.statusCode()).as(register.body()).isIn(200, 409);
        HttpResponse<String> login = test.http("POST", "/api/auth/login", credentials, null);
        assertThat(login.statusCode()).as(login.body()).isEqualTo(200);
        Matcher matcher = TOKEN.matcher(login.body());
        assertThat(matcher.find()).isTrue();
        return matcher.group(1);
    }
}
