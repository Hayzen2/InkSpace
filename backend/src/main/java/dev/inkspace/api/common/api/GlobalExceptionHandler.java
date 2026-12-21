package dev.inkspace.api.common.api;

import java.util.ArrayList;
import java.util.List;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.ConstraintViolationException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.lang.Nullable;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.AuthenticationException;
import org.springframework.transaction.CannotCreateTransactionException;
import org.springframework.validation.FieldError;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.context.request.NativeWebRequest;
import org.springframework.web.context.request.WebRequest;
import org.springframework.web.method.annotation.HandlerMethodValidationException;
import org.springframework.web.servlet.mvc.method.annotation.ResponseEntityExceptionHandler;
import org.springframework.web.servlet.resource.NoResourceFoundException;
import dev.inkspace.api.common.api.Problems.FieldMessage;
import dev.inkspace.api.storage.StorageObjectNotFoundException;
import dev.inkspace.api.storage.StorageUnavailableException;

/**
 * Turns every exception raised by a controller into RFC 9457 problem details with {@code code} and
 * {@code requestId}. Spring MVC's own exceptions (400, 404, 405, 413, 415 …) come from the base class.
 * Internal messages never reach the body: unexpected errors get a generic detail and are logged once here.
 * Actuator health responses are not exceptions and are not touched.
 */
@RestControllerAdvice
public class GlobalExceptionHandler extends ResponseEntityExceptionHandler {
    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);
    static final String GENERIC_DETAIL = "An unexpected error occurred.";

    @Override
    protected ResponseEntity<Object> createResponseEntity(@Nullable Object body, HttpHeaders headers,
                                                          HttpStatusCode statusCode, WebRequest request) {
        ProblemDetail problem = body instanceof ProblemDetail p ? p : ProblemDetail.forStatus(statusCode);
        return new ResponseEntity<>(Problems.complete(problem, servletRequest(request)), headers, statusCode);
    }

    @Override
    protected ResponseEntity<Object> handleMethodArgumentNotValid(MethodArgumentNotValidException ex,
            HttpHeaders headers, HttpStatusCode status, WebRequest request) {
        List<FieldMessage> errors = new ArrayList<>();
        for (FieldError error : ex.getBindingResult().getFieldErrors()) {
            errors.add(new FieldMessage(error.getField(), error.getDefaultMessage()));
        }
        ex.getBindingResult().getGlobalErrors()
            .forEach(error -> errors.add(new FieldMessage(error.getObjectName(), error.getDefaultMessage())));
        return createResponseEntity(Problems.validation(errors), headers, status, request);
    }

    @Override
    protected ResponseEntity<Object> handleHandlerMethodValidationException(HandlerMethodValidationException ex,
            HttpHeaders headers, HttpStatusCode status, WebRequest request) {
        List<FieldMessage> errors = new ArrayList<>();
        ex.getParameterValidationResults().forEach(result -> {
            String name = result.getMethodParameter().getParameterName();
            result.getResolvableErrors().forEach(error -> errors.add(new FieldMessage(name, error.getDefaultMessage())));
        });
        return createResponseEntity(Problems.validation(errors), headers, HttpStatus.BAD_REQUEST, request);
    }

    @Override
    protected ResponseEntity<Object> handleNoResourceFoundException(NoResourceFoundException ex,
            HttpHeaders headers, HttpStatusCode status, WebRequest request) {
        // The default detail names Spring's static resource handling; keep the body implementation-neutral.
        return createResponseEntity(Problems.of(HttpStatus.NOT_FOUND, "Resource not found.", ProblemCodes.NOT_FOUND),
            headers, status, request);
    }

    @ExceptionHandler(ConstraintViolationException.class)
    ResponseEntity<Object> constraintViolation(ConstraintViolationException ex, WebRequest request) {
        List<FieldMessage> errors = ex.getConstraintViolations().stream().map(violation -> {
            String path = violation.getPropertyPath().toString();
            return new FieldMessage(path.substring(path.lastIndexOf('.') + 1), violation.getMessage());
        }).toList();
        return createResponseEntity(Problems.validation(errors), HttpHeaders.EMPTY, HttpStatus.BAD_REQUEST, request);
    }

    @ExceptionHandler(StorageUnavailableException.class)
    ResponseEntity<Object> storageUnavailable(StorageUnavailableException ex, WebRequest request) {
        // The message names only the operation and a failure category, never keys, hosts or credentials.
        log.warn("Storage unavailable: {}", ex.getMessage());
        return createResponseEntity(Problems.of(HttpStatus.SERVICE_UNAVAILABLE, "Storage is temporarily unavailable.",
            ProblemCodes.STORAGE_UNAVAILABLE), HttpHeaders.EMPTY, HttpStatus.SERVICE_UNAVAILABLE, request);
    }

    @ExceptionHandler(StorageObjectNotFoundException.class)
    ResponseEntity<Object> storageObjectNotFound(StorageObjectNotFoundException ex, WebRequest request) {
        return createResponseEntity(Problems.of(HttpStatus.NOT_FOUND, "Resource not found.", ProblemCodes.NOT_FOUND),
            HttpHeaders.EMPTY, HttpStatus.NOT_FOUND, request);
    }

    @ExceptionHandler({DataAccessResourceFailureException.class, CannotCreateTransactionException.class})
    ResponseEntity<Object> databaseUnavailable(Exception ex, WebRequest request) {
        log.warn("Database unavailable: {}", ex.getClass().getSimpleName());
        return createResponseEntity(Problems.of(HttpStatus.SERVICE_UNAVAILABLE,
                "The service is temporarily unavailable.", ProblemCodes.SERVICE_UNAVAILABLE),
            HttpHeaders.EMPTY, HttpStatus.SERVICE_UNAVAILABLE, request);
    }

    /** Leave security exceptions to Spring Security, which answers through {@link ProblemResponseWriter}. */
    @ExceptionHandler({AccessDeniedException.class, AuthenticationException.class})
    void securityException(Exception ex) throws Exception {
        throw ex;
    }

    @ExceptionHandler(Exception.class)
    ResponseEntity<Object> unexpected(Exception ex, WebRequest request) {
        log.error("Unhandled exception", ex);
        return createResponseEntity(Problems.of(HttpStatus.INTERNAL_SERVER_ERROR, GENERIC_DETAIL,
            ProblemCodes.INTERNAL_ERROR), HttpHeaders.EMPTY, HttpStatus.INTERNAL_SERVER_ERROR, request);
    }

    private static HttpServletRequest servletRequest(WebRequest request) {
        return request instanceof NativeWebRequest nativeRequest
            ? nativeRequest.getNativeRequest(HttpServletRequest.class) : null;
    }
}
