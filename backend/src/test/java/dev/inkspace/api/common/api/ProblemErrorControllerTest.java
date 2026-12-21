package dev.inkspace.api.common.api;

import static org.assertj.core.api.Assertions.assertThat;

import jakarta.servlet.RequestDispatcher;
import org.junit.jupiter.api.Test;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;

class ProblemErrorControllerTest {
    private final ProblemErrorController controller = new ProblemErrorController();

    private MockHttpServletRequest errorRequest(int status, String message) {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/error");
        request.setAttribute(RequestDispatcher.ERROR_STATUS_CODE, status);
        request.setAttribute(RequestDispatcher.ERROR_REQUEST_URI, "/api/projects");
        request.setAttribute(RequestDispatcher.ERROR_MESSAGE, message);
        request.setAttribute(RequestIdFilter.ATTRIBUTE, "req-1");
        return request;
    }

    @Test
    void containerErrorBecomesProblemDetails() {
        ResponseEntity<ProblemDetail> response = controller.error(errorRequest(413, "internal tomcat text"));
        ProblemDetail body = response.getBody();
        assertThat(response.getStatusCode().value()).isEqualTo(413);
        assertThat(body.getProperties()).containsEntry("code", "PAYLOAD_TOO_LARGE").containsEntry("requestId", "req-1");
        assertThat(body.getInstance()).hasToString("/api/projects");
        assertThat(body.getDetail()).doesNotContain("tomcat");
    }

    @Test
    void serverErrorIsGeneric() {
        ProblemDetail body = controller.error(errorRequest(500, "java.lang.NullPointerException at x")).getBody();
        assertThat(body.getDetail()).isEqualTo("An unexpected error occurred.");
        assertThat(body.getProperties()).containsEntry("code", "INTERNAL_ERROR");
    }

    @Test
    void missingStatusDefaultsTo500() {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/error");
        assertThat(controller.error(request).getStatusCode().value()).isEqualTo(500);
    }
}
