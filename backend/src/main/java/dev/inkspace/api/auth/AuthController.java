package dev.inkspace.api.auth;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Locale;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/auth")
public class AuthController {
    private final UserRepository users;
    private final PasswordEncoder passwords;
    private final JwtEncoder jwt;

    public AuthController(UserRepository users, PasswordEncoder passwords, JwtEncoder jwt) {
        this.users = users;
        this.passwords = passwords;
        this.jwt = jwt;
    }

    record Credentials(@NotBlank @Email String email, @NotBlank @Size(min = 8, max = 72) String password) {
        /** Spring logs request bodies at debug level, so the password is hidden. */
        @Override
        public String toString() {
            return "Credentials[email=" + email + ", password=<redacted>]";
        }
    }

    public record AuthResponse(String accessToken, String email) {
        /** Hides the token, which must never reach the logs. */
        @Override
        public String toString() {
            return "AuthResponse[accessToken=<redacted>, email=" + email + "]";
        }
    }

    @PostMapping("/register")
    public AuthResponse register(@Valid @RequestBody Credentials payload) {
        String email = payload.email().strip().toLowerCase(Locale.ROOT);
        if (users.existsByEmail(email)) throw new ResponseStatusException(HttpStatus.CONFLICT, "Email already registered");
        try {
            AppUser user = users.saveAndFlush(new AppUser(email, passwords.encode(payload.password())));
            return issueToken(user);
        } catch (DataIntegrityViolationException e) {
            // Another request registered the same address after the check above.
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Email already registered");
        }
    }

    @PostMapping("/login")
    public AuthResponse login(@Valid @RequestBody Credentials payload) {
        String email = payload.email().strip().toLowerCase(Locale.ROOT);
        AppUser user = users.findByEmail(email).orElseThrow(this::invalidCredentials);
        if (!passwords.matches(payload.password(), user.passwordHash)) throw invalidCredentials();
        return issueToken(user);
    }

    private ResponseStatusException invalidCredentials() {
        return new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid email or password");
    }

    private AuthResponse issueToken(AppUser user) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder()
            .issuer("inkspace-local")
            .subject(user.id.toString())
            .issuedAt(now)
            .expiresAt(now.plus(8, ChronoUnit.HOURS))
            .claim("email", user.email)
            .build();
        String token = jwt.encode(JwtEncoderParameters.from(
            JwsHeader.with(MacAlgorithm.HS256).build(), claims)).getTokenValue();
        return new AuthResponse(token, user.email);
    }
}
