package dev.inkspace.api.common.api;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import jakarta.servlet.DispatcherType;
import org.junit.jupiter.api.Test;
import org.slf4j.MDC;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

class RequestIdFilterTest {
    private final RequestIdFilter filter = new RequestIdFilter();

    private String run(MockHttpServletRequest request, MockHttpServletResponse response) throws Exception {
        AtomicReference<String> seen = new AtomicReference<>();
        filter.doFilter(request, response, new MockFilterChain() {
            @Override
            public void doFilter(jakarta.servlet.ServletRequest req, jakarta.servlet.ServletResponse res) {
                seen.set(MDC.get(RequestIdFilter.MDC_KEY));
            }
        });
        return seen.get();
    }

    @Test
    void echoesValidIncomingId() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/x");
        request.addHeader("X-Request-Id", "abc-123_def.4");
        MockHttpServletResponse response = new MockHttpServletResponse();
        String inChain = run(request, response);
        assertThat(inChain).isEqualTo("abc-123_def.4");
        assertThat(response.getHeader("X-Request-Id")).isEqualTo("abc-123_def.4");
        assertThat(RequestIdFilter.currentId(request)).isEqualTo("abc-123_def.4");
    }

    @Test
    void generatesIdWhenMissing() throws Exception {
        MockHttpServletResponse response = new MockHttpServletResponse();
        String inChain = run(new MockHttpServletRequest("GET", "/api/x"), response);
        assertThat(UUID.fromString(inChain)).isNotNull();
        assertThat(response.getHeader("X-Request-Id")).isEqualTo(inChain);
    }

    @Test
    void replacesIdWithInvalidCharacters() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/x");
        request.addHeader("X-Request-Id", "evil\nINFO forged log line");
        MockHttpServletResponse response = new MockHttpServletResponse();
        String inChain = run(request, response);
        assertThat(inChain).doesNotContain("evil");
        assertThat(UUID.fromString(inChain)).isNotNull();
        assertThat(response.getHeader("X-Request-Id")).isEqualTo(inChain);
    }

    @Test
    void replacesOverlongId() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/x");
        request.addHeader("X-Request-Id", "a".repeat(65));
        String inChain = run(request, new MockHttpServletResponse());
        assertThat(UUID.fromString(inChain)).isNotNull();
    }

    @Test
    void acceptsMaximumLengthId() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/x");
        request.addHeader("X-Request-Id", "a".repeat(64));
        assertThat(run(request, new MockHttpServletResponse())).isEqualTo("a".repeat(64));
    }

    @Test
    void clearsMdcAfterwards() throws Exception {
        run(new MockHttpServletRequest("GET", "/api/x"), new MockHttpServletResponse());
        assertThat(MDC.get(RequestIdFilter.MDC_KEY)).isNull();
    }

    @Test
    void errorDispatchReusesTheOriginalId() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/x");
        request.addHeader("X-Request-Id", "bad id with spaces");
        String first = run(request, new MockHttpServletResponse());

        request.setDispatcherType(DispatcherType.ERROR);
        MockHttpServletResponse errorResponse = new MockHttpServletResponse();
        String second = run(request, errorResponse);
        assertThat(second).isEqualTo(first);
        assertThat(errorResponse.getHeader("X-Request-Id")).isEqualTo(first);
    }
}
