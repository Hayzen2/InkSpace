package dev.inkspace.api.integration;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Arrays;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;

/**
 * Pins the routes and status codes of the existing auth and project endpoints, so infrastructure changes
 * cannot change them silently. Error bodies must be problem details.
 */
class ExistingApiRegressionIT extends IntegrationTestBase {
    private static final HttpClient HTTP = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
    private static final Pattern ID = Pattern.compile("\"id\"\\s*:\\s*\"([0-9a-f-]{36})\"");
    private static final byte[] ZIP = {0x50, 0x4b, 0x03, 0x04, 10, 20, 30, 40};

    private static String email() {
        return "regression-" + UUID.randomUUID() + "@example.com";
    }

    private static void assertProblem(HttpResponse<?> response, int status) {
        assertThat(response.statusCode()).isEqualTo(status);
        assertThat(response.headers().firstValue("Content-Type").orElse("")).startsWith("application/problem+json");
        assertThat(response.headers().firstValue("X-Request-Id")).isPresent();
    }

    private HttpResponse<String> multipart(String method, String path, String title, byte[] file, String token)
            throws Exception {
        String boundary = "inkspace-" + UUID.randomUUID();
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        body.write(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"title\"\r\n\r\n" + title + "\r\n")
            .getBytes(StandardCharsets.UTF_8));
        body.write(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"artwork.inkproj\"\r\n"
            + "Content-Type: application/octet-stream\r\n\r\n").getBytes(StandardCharsets.UTF_8));
        body.write(file);
        body.write(("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));
        HttpRequest request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
            .timeout(Duration.ofSeconds(60))
            .header("Authorization", "Bearer " + token)
            .header("Content-Type", "multipart/form-data; boundary=" + boundary)
            .method(method, HttpRequest.BodyPublishers.ofByteArray(body.toByteArray()))
            .build();
        return HTTP.send(request, HttpResponse.BodyHandlers.ofString());
    }

    private HttpResponse<byte[]> download(String id, String token) throws Exception {
        HttpRequest request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/projects/" + id + "/file"))
            .header("Authorization", "Bearer " + token).GET().build();
        return HTTP.send(request, HttpResponse.BodyHandlers.ofByteArray());
    }

    private static String id(String body) {
        Matcher matcher = ID.matcher(body);
        assertThat(matcher.find()).as(body).isTrue();
        return matcher.group(1);
    }

    @Test
    void registerThenDuplicateIsConflict() throws Exception {
        String credentials = "{\"email\":\"" + email() + "\",\"password\":\"long-enough-1\"}";
        HttpResponse<String> first = http("POST", "/api/auth/register", credentials, null);
        assertThat(first.statusCode()).isEqualTo(200);
        assertThat(first.body()).contains("accessToken");
        HttpResponse<String> duplicate = http("POST", "/api/auth/register", credentials, null);
        assertProblem(duplicate, 409);
        assertThat(duplicate.body()).contains("Email already registered").contains("\"code\":\"CONFLICT\"");
    }

    @Test
    void invalidRegistrationIsValidationFailure() throws Exception {
        HttpResponse<String> response = http("POST", "/api/auth/register", "{\"email\":\"nope\",\"password\":\"x\"}", null);
        assertProblem(response, 400);
        assertThat(response.body()).contains("VALIDATION_FAILED").contains("\"field\":\"email\"");
    }

    @Test
    void wrongPasswordIsUnauthorized() throws Exception {
        String email = email();
        AuthFlows.registerAndLogin(this, email);
        HttpResponse<String> response = http("POST", "/api/auth/login",
            "{\"email\":\"" + email + "\",\"password\":\"wrong-password\"}", null);
        assertProblem(response, 401);
        assertThat(response.body()).contains("Invalid email or password").doesNotContain("wrong-password");
    }

    @Test
    void projectsRequireAToken() throws Exception {
        assertProblem(get("/api/projects"), 401);
    }

    @Test
    void projectLifecycle() throws Exception {
        String token = AuthFlows.registerAndLogin(this, email());
        HttpResponse<String> created = multipart("POST", "/api/projects", "First", ZIP, token);
        assertThat(created.statusCode()).as(created.body()).isEqualTo(201);
        String id = id(created.body());

        HttpResponse<String> list = http("GET", "/api/projects", null, token);
        assertThat(list.statusCode()).isEqualTo(200);
        assertThat(list.body()).contains(id).contains("First");

        HttpResponse<byte[]> file = download(id, token);
        assertThat(file.statusCode()).isEqualTo(200);
        assertThat(file.body()).isEqualTo(ZIP);
        assertThat(file.headers().firstValue("Content-Type").orElse("")).startsWith("application/zip");

        byte[] changed = Arrays.copyOf(ZIP, ZIP.length + 1);
        HttpResponse<String> updated = multipart("PUT", "/api/projects/" + id, "Renamed", changed, token);
        assertThat(updated.statusCode()).isEqualTo(200);
        assertThat(updated.body()).contains("Renamed");
        assertThat(download(id, token).body()).isEqualTo(changed);

        assertThat(http("DELETE", "/api/projects/" + id, null, token).statusCode()).isEqualTo(204);
        HttpResponse<byte[]> gone = download(id, token);
        assertProblem(gone, 404);
    }

    @Test
    void anotherUsersProjectIsNotFound() throws Exception {
        String owner = AuthFlows.registerAndLogin(this, email());
        String id = id(multipart("POST", "/api/projects", "Private", ZIP, owner).body());
        String other = AuthFlows.registerAndLogin(this, email());
        assertProblem(download(id, other), 404);
        assertProblem(http("DELETE", "/api/projects/" + id, null, other), 404);
    }

    @Test
    void nonZipFileIsBadRequest() throws Exception {
        String token = AuthFlows.registerAndLogin(this, email());
        HttpResponse<String> response = multipart("POST", "/api/projects", "Bad", "not a zip".getBytes(), token);
        assertProblem(response, 400);
        assertThat(response.body()).contains("Expected an .inkproj ZIP file");
    }

    @Test
    void fileOver25MiBIsPayloadTooLarge() throws Exception {
        String token = AuthFlows.registerAndLogin(this, email());
        byte[] big = Arrays.copyOf(ZIP, 25 * 1024 * 1024 + 1);
        HttpResponse<String> response = multipart("POST", "/api/projects", "Big", big, token);
        assertProblem(response, 413);
        assertThat(response.body()).contains("PAYLOAD_TOO_LARGE");
    }

    @Test
    void unknownProjectIdFormatIsBadRequest() throws Exception {
        String token = AuthFlows.registerAndLogin(this, email());
        assertProblem(http("GET", "/api/projects/not-a-uuid/file", null, token), 400);
    }
}
