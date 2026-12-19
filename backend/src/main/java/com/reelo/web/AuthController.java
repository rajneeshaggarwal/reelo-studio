package com.reelo.web;

import com.reelo.model.UserAccount;
import com.reelo.security.AuthenticatedUser;
import com.reelo.security.SecurityUtils;
import com.reelo.service.AuthService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.CookieValue;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.Duration;
import java.time.Instant;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private final AuthService auth;
    private final String cookieName;
    private final boolean forceSecureCookie;

    public AuthController(AuthService auth,
                          @Value("${app.security.cookie-name:REELO_SESSION}") String cookieName,
                          @Value("${app.security.cookie-secure:false}") boolean forceSecureCookie) {
        this.auth = auth;
        this.cookieName = cookieName;
        this.forceSecureCookie = forceSecureCookie;
    }

    public record AuthUser(String id, String name, String email, String role) {
        static AuthUser from(AuthenticatedUser u) {
            return new AuthUser(u.id(), u.name(), u.email(), u.role().name());
        }

        static AuthUser from(UserAccount u) {
            return new AuthUser(u.getId(), u.getName(), u.getEmail(), u.getRole().name());
        }
    }

    public record AuthResponse(AuthUser user, Instant expiresAt) {
    }

    /** Public bootstrap/session probe used by the SPA before rendering any route. */
    @GetMapping("/status")
    public Status status() {
        boolean initialized = auth.isInitialized();
        AuthenticatedUser user = SecurityUtils.currentUser().orElse(null);
        return new Status(initialized, user != null, user == null ? null : AuthUser.from(user));
    }

    public record Status(boolean initialized, boolean authenticated, AuthUser user) {
    }

    public record SetupRequest(String name, String email, String password) {
    }

    public record LoginRequest(String email, String password) {
    }

    public record PasswordRequest(String currentPassword, String newPassword) {
    }

    /** One-time creation of the first administrator. Returns 409 once initialized. */
    @PostMapping("/setup")
    public ResponseEntity<AuthResponse> setup(@RequestBody SetupRequest req, HttpServletRequest request,
                                              HttpServletResponse response) {
        if (req == null) throw new IllegalArgumentException("Request body is required");
        AuthService.AuthResult result = auth.setup(req.name(), req.email(), req.password());
        setSessionCookie(response, request, result);
        return ResponseEntity.status(201).body(new AuthResponse(AuthUser.from(result.user()), result.expiresAt()));
    }

    @PostMapping("/login")
    public AuthResponse login(@RequestBody LoginRequest req, HttpServletRequest request,
                              HttpServletResponse response) {
        if (req == null) throw new IllegalArgumentException("Request body is required");
        AuthService.AuthResult result = auth.login(req.email(), req.password());
        setSessionCookie(response, request, result);
        return new AuthResponse(AuthUser.from(result.user()), result.expiresAt());
    }

    @PostMapping("/logout")
    public ResponseEntity<Void> logout(
            @CookieValue(name = "${app.security.cookie-name:REELO_SESSION}", required = false) String token,
            HttpServletRequest request, HttpServletResponse response) {
        auth.logout(token);
        response.addHeader(HttpHeaders.SET_COOKIE, clearCookie(request).toString());
        return ResponseEntity.noContent().build();
    }

    /** Rotates the caller's session and revokes all of their other sessions. */
    @PutMapping("/password")
    public AuthResponse changePassword(@RequestBody PasswordRequest req, HttpServletRequest request,
                                       HttpServletResponse response) {
        if (req == null) throw new IllegalArgumentException("Request body is required");
        AuthenticatedUser current = SecurityUtils.currentUser()
                .orElseThrow(() -> new AuthenticationFailedException("Authentication is required"));
        AuthService.AuthResult result = auth.changePassword(current.id(), req.currentPassword(), req.newPassword());
        setSessionCookie(response, request, result);
        return new AuthResponse(AuthUser.from(result.user()), result.expiresAt());
    }

    private void setSessionCookie(HttpServletResponse response, HttpServletRequest request,
                                  AuthService.AuthResult result) {
        long maxAgeSeconds = Math.max(1, Duration.between(Instant.now(), result.expiresAt()).toSeconds());
        ResponseCookie cookie = ResponseCookie.from(cookieName, result.token())
                .httpOnly(true)
                .secure(forceSecureCookie || request.isSecure())
                .sameSite("Lax")
                .path("/")
                .maxAge(maxAgeSeconds)
                .build();
        response.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());
    }

    private ResponseCookie clearCookie(HttpServletRequest request) {
        return ResponseCookie.from(cookieName, "")
                .httpOnly(true)
                .secure(forceSecureCookie || request.isSecure())
                .sameSite("Lax")
                .path("/")
                .maxAge(0)
                .build();
    }
}
