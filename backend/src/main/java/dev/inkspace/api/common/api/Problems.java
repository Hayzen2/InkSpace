package dev.inkspace.api.common.api;

import java.net.URI;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;

/** Builds problem details with the shared extension properties {@code code}, {@code requestId} and {@code errors}. */
final class Problems {
    static final String CODE = "code";
    static final String REQUEST_ID = "requestId";
    static final String ERRORS = "errors";
    static final URI ABOUT_BLANK = URI.create("about:blank");

    private Problems() {}

    record FieldMessage(String field, String message) {}

    static ProblemDetail of(HttpStatus status, String detail, String code) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(status, detail);
        problem.setProperty(CODE, code);
        return problem;
    }

    /** Adds {@code code} (if absent), {@code requestId} and {@code instance}. */
    static ProblemDetail complete(ProblemDetail problem, HttpServletRequest request) {
        if (problem.getType() == null) problem.setType(ABOUT_BLANK);
        Map<String, Object> properties = problem.getProperties();
        if (properties == null || !properties.containsKey(CODE)) {
            problem.setProperty(CODE, ProblemCodes.forStatus(problem.getStatus()));
        }
        if (request != null) {
            problem.setProperty(REQUEST_ID, RequestIdFilter.currentId(request));
            if (problem.getInstance() == null) problem.setInstance(URI.create(request.getRequestURI()));
        }
        return problem;
    }

    static ProblemDetail validation(List<FieldMessage> errors) {
        ProblemDetail problem = of(HttpStatus.BAD_REQUEST, "Request validation failed", ProblemCodes.VALIDATION_FAILED);
        problem.setProperty(ERRORS, errors);
        return problem;
    }

    /** A plain map in RFC 9457 member order, for writers outside Spring MVC message conversion. */
    static Map<String, Object> toMap(ProblemDetail problem) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("type", problem.getType() == null ? "about:blank" : problem.getType().toString());
        body.put("title", problem.getTitle());
        body.put("status", problem.getStatus());
        if (problem.getDetail() != null) body.put("detail", problem.getDetail());
        if (problem.getInstance() != null) body.put("instance", problem.getInstance().toString());
        if (problem.getProperties() != null) body.putAll(problem.getProperties());
        return body;
    }
}
