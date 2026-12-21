package dev.inkspace.api.common.api;

import java.util.List;
import java.util.UUID;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.server.ResponseStatusException;
import dev.inkspace.api.storage.StorageObjectNotFoundException;
import dev.inkspace.api.storage.StorageUnavailableException;

/** Test-only routes that trigger each error path of the problem-details contract. */
@RestController
@RequestMapping("/api/test")
class ErrorContractTestController {
    static final String FAKE_SECRET = "hunter2-fake-secret";
    static final String INTERNAL_MESSAGE =
        "SELECT * FROM app_users WHERE password='" + FAKE_SECRET + "' on db.internal.example:5432";

    record Payload(@NotBlank @Email String email, @NotBlank @Size(min = 8) String password) {}

    @PostMapping("/validated")
    Payload validated(@Valid @RequestBody Payload payload) {
        return payload;
    }

    @GetMapping("/items/{id}")
    String item(@PathVariable UUID id) {
        return id.toString();
    }

    @GetMapping("/search")
    List<String> search(@RequestParam @Size(min = 2) String q) {
        return List.of(q);
    }

    @GetMapping("/conflict")
    void conflict() {
        throw new ResponseStatusException(HttpStatus.CONFLICT, "Email already registered");
    }

    @PostMapping("/upload")
    void upload() {
        throw new MaxUploadSizeExceededException(25L * 1024 * 1024);
    }

    @GetMapping("/boom")
    void boom() {
        throw new IllegalStateException(INTERNAL_MESSAGE);
    }

    @GetMapping("/storage-down")
    void storageDown() {
        throw new StorageUnavailableException("minio.internal.example:9000 bucket inkspace-projects " + FAKE_SECRET,
            new java.io.IOException("connect timed out"));
    }

    @GetMapping("/storage-missing")
    void storageMissing() {
        throw new StorageObjectNotFoundException("owner/" + FAKE_SECRET + ".inkproj");
    }

    @GetMapping("/db-down")
    void dbDown() {
        throw new DataAccessResourceFailureException("Connection to db.internal.example:5432 refused " + FAKE_SECRET);
    }

    /** Requires the "admin" scope, which test tokens never carry. */
    @GetMapping("/admin")
    String admin(JwtAuthenticationToken token) {
        List<String> scopes = token.getToken().getClaimAsStringList("scope");
        if (scopes == null || !scopes.contains("admin")) throw new AccessDeniedException("missing scope admin");
        return "ok";
    }
}
