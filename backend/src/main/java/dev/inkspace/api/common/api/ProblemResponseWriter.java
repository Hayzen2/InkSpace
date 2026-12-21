package dev.inkspace.api.common.api;

import java.io.IOException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.oauth2.server.resource.web.BearerTokenAuthenticationEntryPoint;
import org.springframework.security.oauth2.server.resource.web.access.BearerTokenAccessDeniedHandler;
import org.springframework.security.web.AuthenticationEntryPoint;
import org.springframework.security.web.access.AccessDeniedHandler;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

/**
 * Writes Spring Security's 401 and 403 responses as problem details. Security failures never reach Spring
 * MVC, so {@link GlobalExceptionHandler} cannot answer them. The bearer-token delegates keep the
 * {@code WWW-Authenticate} header; the body never echoes the submitted token.
 */
@Component
public class ProblemResponseWriter implements AuthenticationEntryPoint, AccessDeniedHandler {
    private final AuthenticationEntryPoint bearerEntryPoint = new BearerTokenAuthenticationEntryPoint();
    private final AccessDeniedHandler bearerAccessDenied = new BearerTokenAccessDeniedHandler();
    private final JsonMapper json;

    public ProblemResponseWriter(JsonMapper json) {
        this.json = json;
    }

    @Override
    public void commence(HttpServletRequest request, HttpServletResponse response, AuthenticationException ex)
            throws IOException, jakarta.servlet.ServletException {
        bearerEntryPoint.commence(request, response, ex);
        boolean tokenPresent = request.getHeader("Authorization") != null;
        write(request, response, Problems.of(HttpStatus.UNAUTHORIZED,
            tokenPresent ? "The access token is invalid or expired." : "Authentication is required.",
            ProblemCodes.UNAUTHENTICATED));
    }

    @Override
    public void handle(HttpServletRequest request, HttpServletResponse response, AccessDeniedException ex)
            throws IOException, jakarta.servlet.ServletException {
        bearerAccessDenied.handle(request, response, ex);
        write(request, response, Problems.of(HttpStatus.FORBIDDEN,
            "You do not have permission to perform this action.", ProblemCodes.FORBIDDEN));
    }

    private void write(HttpServletRequest request, HttpServletResponse response, ProblemDetail problem)
            throws IOException {
        if (response.isCommitted()) return;
        response.setStatus(problem.getStatus());
        response.setContentType(MediaType.APPLICATION_PROBLEM_JSON_VALUE);
        json.writeValue(response.getOutputStream(), Problems.toMap(Problems.complete(problem, request)));
    }
}
