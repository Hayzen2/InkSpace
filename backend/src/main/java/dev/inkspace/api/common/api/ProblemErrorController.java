package dev.inkspace.api.common.api;

import jakarta.servlet.RequestDispatcher;
import jakarta.servlet.http.HttpServletRequest;
import java.net.URI;
import org.springframework.boot.webmvc.error.ErrorController;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Replaces Spring Boot's default {@code /error} controller, so errors raised outside Spring MVC (container
 * error dispatches, {@code sendError}) are also problem details. The container's own message is never used.
 */
@RestController
public class ProblemErrorController implements ErrorController {

    @RequestMapping("${server.error.path:${error.path:/error}}")
    public ResponseEntity<ProblemDetail> error(HttpServletRequest request) {
        HttpStatus status = resolveStatus(request.getAttribute(RequestDispatcher.ERROR_STATUS_CODE));
        String detail = status.is5xxServerError() ? GlobalExceptionHandler.GENERIC_DETAIL : status.getReasonPhrase() + ".";
        ProblemDetail problem = Problems.of(status, detail, ProblemCodes.forStatus(status.value()));
        Object uri = request.getAttribute(RequestDispatcher.ERROR_REQUEST_URI);
        if (uri != null) problem.setInstance(URI.create(uri.toString()));
        return ResponseEntity.status(status).body(Problems.complete(problem, request));
    }

    private static HttpStatus resolveStatus(Object code) {
        if (code instanceof Integer value) {
            HttpStatus status = HttpStatus.resolve(value);
            if (status != null && status.isError()) return status;
        }
        return HttpStatus.INTERNAL_SERVER_ERROR;
    }
}
