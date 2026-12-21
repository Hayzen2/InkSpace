package dev.inkspace.api.common.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.BDDMockito.given;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.List;
import java.util.Optional;
import javax.crypto.spec.SecretKeySpec;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.security.oauth2.jwt.NimbusJwtEncoder;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import com.nimbusds.jose.jwk.source.ImmutableSecret;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import dev.inkspace.api.auth.AppUser;
import dev.inkspace.api.auth.AuthController;
import dev.inkspace.api.auth.UserRepository;
import dev.inkspace.api.config.AppProperties;
import dev.inkspace.api.config.SecurityConfig;

/**
 * The problem-details error contract through the real security chain, using test-only routes.
 * Unit test: no Docker, no database.
 */
@WebMvcTest(controllers = {ErrorContractTestController.class, AuthController.class})
@Import({SecurityConfig.class, ProblemResponseWriter.class, ErrorContractTest.Props.class})
@TestPropertySource(properties = {
    "app.jwt-secret-base64=" + ErrorContractTest.JWT_KEY,
    "app.cors-origin=http://localhost:5173",
    "app.storage.endpoint=http://minio.internal.example:9000",
    "app.storage.access-key=access",
    "app.storage.secret-key=" + ErrorContractTestController.FAKE_SECRET,
    "app.storage.bucket=inkspace-projects",
    "spring.mvc.problemdetails.enabled=true",
    // Log at DEBUG so that request and response body logging, if any, would show up in the capture.
    "logging.level.org.springframework.web=DEBUG",
    "logging.level.org.springframework.security=DEBUG"
})
@ExtendWith(OutputCaptureExtension.class)
class ErrorContractTest {
    static final String JWT_KEY = "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY="; // 32 ASCII bytes, test only

    @TestConfiguration
    @EnableConfigurationProperties(AppProperties.class)
    static class Props {}

    @Autowired MockMvc mvc;
    @Autowired JwtEncoder encoder;
    @Autowired PasswordEncoder passwords;
    @Autowired JsonMapper json;
    @MockitoBean UserRepository users;

    private String token(Instant expiresAt) {
        return encode(encoder, expiresAt);
    }

    private static String encode(JwtEncoder jwtEncoder, Instant expiresAt) {
        JwtClaimsSet claims = JwtClaimsSet.builder()
            .issuer("inkspace-local").subject("6f1c7d38-79a3-4b70-9a09-6a3c3f1b7a11")
            .issuedAt(expiresAt.minus(1, ChronoUnit.HOURS)).expiresAt(expiresAt)
            .claim("email", "artist@example.com").claim("scope", List.of("user")).build();
        return jwtEncoder.encode(JwtEncoderParameters.from(JwsHeader.with(MacAlgorithm.HS256).build(), claims))
            .getTokenValue();
    }

    private String validToken() {
        return token(Instant.now().plus(1, ChronoUnit.HOURS));
    }

    private MockHttpServletRequestBuilder auth(MockHttpServletRequestBuilder request) {
        return request.header("Authorization", "Bearer " + validToken());
    }

    /** Asserts the shared contract and returns the parsed body. */
    private JsonNode problem(MockHttpServletRequestBuilder request, int status, String code, String... secrets)
            throws Exception {
        MvcResult result = mvc.perform(request).andReturn();
        var response = result.getResponse();
        String body = response.getContentAsString();
        assertThat(response.getStatus()).as(body).isEqualTo(status);
        assertThat(response.getContentType()).startsWith("application/problem+json");
        JsonNode node = json.readTree(body);
        assertThat(node.path("type").asString()).isEqualTo("about:blank");
        assertThat(node.path("status").asInt()).isEqualTo(status);
        assertThat(node.path("title").asString()).isNotBlank();
        assertThat(node.path("code").asString()).isEqualTo(code);
        String header = response.getHeader("X-Request-Id");
        assertThat(header).isNotBlank();
        assertThat(node.path("requestId").asString()).isEqualTo(header);
        assertThat(body)
            .doesNotContainPattern("[A-Za-z]+(Exception|Error)\\b")
            .doesNotContain("java.", "at dev.", "SELECT", "internal.example", "inkspace-projects",
                ErrorContractTestController.FAKE_SECRET, "hunter2");
        for (String secret : secrets) assertThat(body).doesNotContain(secret);
        return node;
    }

    @Test
    void validationFailureListsFieldErrors() throws Exception {
        JsonNode node = problem(auth(post("/api/test/validated").contentType(MediaType.APPLICATION_JSON)
            .content("{\"email\":\"not-an-email\",\"password\":\"short\"}")), 400, "VALIDATION_FAILED");
        assertThat(node.path("errors").isArray()).isTrue();
        assertThat(node.path("errors").valueStream().map(e -> e.path("field").asString()))
            .contains("email", "password");
        assertThat(node.path("errors").get(0).path("message").asString()).isNotBlank();
    }

    @Test
    void methodParameterValidationListsFieldErrors() throws Exception {
        JsonNode node = problem(auth(get("/api/test/search").param("q", "x")), 400, "VALIDATION_FAILED");
        assertThat(node.path("errors").get(0).path("field").asString()).isEqualTo("q");
    }

    @Test
    void malformedJsonIsBadRequest() throws Exception {
        problem(auth(post("/api/test/validated").contentType(MediaType.APPLICATION_JSON).content("{\"email\":")),
            400, "MALFORMED_REQUEST");
    }

    @Test
    void typeMismatchIsBadRequest() throws Exception {
        problem(auth(get("/api/test/items/not-a-uuid")), 400, "MALFORMED_REQUEST");
    }

    @Test
    void missingTokenIsUnauthorized() throws Exception {
        MvcResult result = mvc.perform(get("/api/test/boom")).andReturn();
        assertThat(result.getResponse().getHeader("WWW-Authenticate")).startsWith("Bearer");
        problem(get("/api/test/boom"), 401, "UNAUTHENTICATED");
    }

    @Test
    void expiredTokenIsUnauthorizedAndNotEchoed() throws Exception {
        String expired = token(Instant.now().minus(2, ChronoUnit.HOURS));
        problem(get("/api/test/boom").header("Authorization", "Bearer " + expired), 401, "UNAUTHENTICATED", expired);
    }

    @Test
    void wronglySignedTokenIsUnauthorizedAndNotEchoed() throws Exception {
        byte[] otherKey = "another-32-byte-key-for-testing!".getBytes();
        JwtEncoder other = new NimbusJwtEncoder(new ImmutableSecret<>(new SecretKeySpec(otherKey, "HmacSHA256")));
        String forged = encode(other, Instant.now().plus(1, ChronoUnit.HOURS));
        problem(get("/api/test/boom").header("Authorization", "Bearer " + forged), 401, "UNAUTHENTICATED", forged);
    }

    @Test
    void missingPermissionIsForbidden() throws Exception {
        String valid = validToken();
        problem(get("/api/test/admin").header("Authorization", "Bearer " + valid), 403, "FORBIDDEN", valid);
    }

    @Test
    void unknownRouteWithTokenIsNotFound() throws Exception {
        JsonNode node = problem(auth(get("/api/does-not-exist")), 404, "NOT_FOUND");
        assertThat(node.path("detail").asString()).isEqualTo("Resource not found.");
    }

    @Test
    void unknownRouteWithoutTokenIsUnauthorized() throws Exception {
        problem(get("/api/does-not-exist"), 401, "UNAUTHENTICATED");
    }

    @Test
    void wrongMethodIsMethodNotAllowed() throws Exception {
        problem(auth(delete("/api/test/validated")), 405, "METHOD_NOT_ALLOWED");
    }

    @Test
    void conflictKeepsTheDeveloperMessage() throws Exception {
        JsonNode node = problem(auth(get("/api/test/conflict")), 409, "CONFLICT");
        assertThat(node.path("detail").asString()).isEqualTo("Email already registered");
    }

    @Test
    void oversizedUploadIsPayloadTooLarge() throws Exception {
        problem(auth(post("/api/test/upload")), 413, "PAYLOAD_TOO_LARGE");
    }

    @Test
    void unsupportedMediaType() throws Exception {
        problem(auth(post("/api/test/validated").contentType(MediaType.TEXT_PLAIN).content("x")),
            415, "UNSUPPORTED_MEDIA_TYPE");
    }

    @Test
    void unexpectedErrorIsGeneric(CapturedOutput output) throws Exception {
        JsonNode node = problem(auth(get("/api/test/boom")), 500, "INTERNAL_ERROR");
        assertThat(node.path("detail").asString()).isEqualTo("An unexpected error occurred.");
        // Logged once, server side, with the request id.
        assertThat(output.getAll()).contains("IllegalStateException").contains(node.path("requestId").asString());
    }

    @Test
    void storageOutageIsServiceUnavailable() throws Exception {
        JsonNode node = problem(auth(get("/api/test/storage-down")), 503, "STORAGE_UNAVAILABLE");
        assertThat(node.path("detail").asString()).isEqualTo("Storage is temporarily unavailable.");
    }

    @Test
    void missingStoredObjectIsNotFound() throws Exception {
        problem(auth(get("/api/test/storage-missing")), 404, "NOT_FOUND");
    }

    @Test
    void databaseOutageIsServiceUnavailable() throws Exception {
        JsonNode node = problem(auth(get("/api/test/db-down")), 503, "SERVICE_UNAVAILABLE");
        assertThat(node.path("detail").asString()).isEqualTo("The service is temporarily unavailable.");
    }

    @Test
    void validIncomingRequestIdIsEchoed() throws Exception {
        MvcResult result = mvc.perform(get("/api/test/boom").header("X-Request-Id", "client-req-42")).andReturn();
        assertThat(result.getResponse().getHeader("X-Request-Id")).isEqualTo("client-req-42");
        assertThat(json.readTree(result.getResponse().getContentAsString()).path("requestId").asString())
            .isEqualTo("client-req-42");
    }

    @Test
    void loginLogsNeitherPasswordNorToken(CapturedOutput output) throws Exception {
        String password = "correct-horse-battery";
        AppUser user = new AppUser("artist@example.com", passwords.encode(password));
        given(users.findByEmail(anyString())).willReturn(Optional.of(user));
        MvcResult result = mvc.perform(post("/api/auth/login").header("X-Request-Id", "login-req-1")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"artist@example.com\",\"password\":\"" + password + "\"}"))
            .andReturn();
        assertThat(result.getResponse().getStatus()).isEqualTo(200);
        String issued = json.readTree(result.getResponse().getContentAsString()).path("accessToken").asString();
        assertThat(issued).isNotBlank();
        assertThat(output.getAll()).contains("login-req-1").doesNotContain(password).doesNotContain(issued);
    }

    @Test
    void decodedJwtKeyIsNotUsedInResponses() throws Exception {
        String raw = new String(Base64.getDecoder().decode(JWT_KEY));
        MvcResult result = mvc.perform(get("/api/test/boom")).andReturn();
        assertThat(result.getResponse().getContentAsString()).doesNotContain(raw).doesNotContain(JWT_KEY);
    }
}
