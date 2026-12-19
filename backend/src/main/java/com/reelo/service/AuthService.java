package com.reelo.service;

import com.reelo.model.AuthSession;
import com.reelo.model.UserAccount;
import com.reelo.model.UserRole;
import com.reelo.repo.AuthSessionRepository;
import com.reelo.repo.UserAccountRepository;
import com.reelo.security.AuthenticatedUser;
import com.reelo.web.AccountLockedException;
import com.reelo.web.AuthenticationFailedException;
import com.reelo.web.ConflictException;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Optional;

/**
 * First-run bootstrap, credential verification, opaque session lifecycle and
 * password changes. Failed logins are counted per account and trigger a temporary
 * lockout; responses never reveal whether an email exists.
 */
@Service
public class AuthService {
    private static final SecureRandom RNG = new SecureRandom();
    private static final Duration MAX_LOCKOUT = Duration.ofHours(24);

    private final UserAccountRepository users;
    private final AuthSessionRepository sessions;
    private final PasswordEncoder encoder;
    private final AuditService audit;
    private final Duration sessionTtl;
    private final int maxFailedLogins;
    private final Duration lockoutDuration;
    private final String dummyHash;

    public AuthService(UserAccountRepository users,
                       AuthSessionRepository sessions,
                       PasswordEncoder encoder,
                       AuditService audit,
                       @Value("${app.security.session-ttl:8h}") Duration sessionTtl,
                       @Value("${app.security.max-failed-logins:5}") int maxFailedLogins,
                       @Value("${app.security.lockout-duration:15m}") Duration lockoutDuration) {
        this.users = users;
        this.sessions = sessions;
        this.encoder = encoder;
        this.audit = audit;
        this.sessionTtl = sessionTtl.isNegative() || sessionTtl.isZero() ? Duration.ofHours(8) : sessionTtl;
        this.maxFailedLogins = Math.max(1, maxFailedLogins);
        this.lockoutDuration = lockoutDuration.isNegative() || lockoutDuration.isZero()
                || lockoutDuration.compareTo(MAX_LOCKOUT) > 0 ? Duration.ofMinutes(15) : lockoutDuration;
        // Used to equalize work for unknown accounts and mitigate email enumeration by timing.
        this.dummyHash = encoder.encode("TimingEqualization#Only2026");
    }

    public record AuthResult(UserAccount user, String token, Instant expiresAt) {
    }

    public boolean isInitialized() {
        return users.count() > 0;
    }

    /** Creates the single bootstrap administrator. Only valid while the workspace has no users. */
    @Transactional
    public synchronized AuthResult setup(String rawName, String rawEmail, String rawPassword) {
        if (users.count() > 0) {
            throw new ConflictException("Workspace is already initialized. Sign in instead.");
        }
        String name = AccountRules.requireValidName(rawName);
        String email = AccountRules.requireValidEmail(rawEmail);
        AccountRules.requireStrongPassword(rawPassword);

        UserAccount admin = UserAccount.create(name, email, encoder.encode(rawPassword), UserRole.ADMIN);
        admin.setLastLoginAt(Instant.now());
        users.save(admin);
        AuthResult result = issueSession(admin);
        audit.recordActor(admin, "auth.setup", "user", admin.getId(), AuditService.SUCCESS,
                "Initial administrator account created");
        return result;
    }

    /**
     * Verifies credentials and issues a session. Failure attempts are committed even
     * though a 401/423 is returned, so lockouts cannot be bypassed by throwing.
     */
    @Transactional(noRollbackFor = {AuthenticationFailedException.class, AccountLockedException.class})
    public AuthResult login(String rawEmail, String rawPassword) {
        String email = AccountRules.normalizeEmail(rawEmail);
        String password = rawPassword == null ? "" : rawPassword;
        Instant now = Instant.now();

        UserAccount user = users.findByEmailIgnoreCase(email).orElse(null);
        if (user == null) {
            encoder.matches(password, dummyHash);
            audit.recordAnonymous(email, "auth.login", AuditService.FAILURE, "Invalid credentials");
            throw new AuthenticationFailedException("Invalid email or password");
        }

        if (user.getLockedUntil() != null) {
            if (user.getLockedUntil().isAfter(now)) {
                audit.recordActor(user, "auth.login", "session", null, AuditService.FAILURE,
                        "Account temporarily locked");
                throw new AccountLockedException("Account temporarily locked after repeated failed sign-ins. Try again later.");
            }
            user.setLockedUntil(null);
        }

        if (!encoder.matches(password, user.getPasswordHash())) {
            int failures = user.getFailedLoginAttempts() + 1;
            if (failures >= maxFailedLogins) {
                user.setFailedLoginAttempts(0);
                user.setLockedUntil(now.plus(lockoutDuration));
                user.touch();
                users.save(user);
                audit.recordActor(user, "auth.login", "session", null, AuditService.FAILURE,
                        "Invalid credentials; account locked after " + maxFailedLogins + " failed attempts");
                throw new AccountLockedException("Account temporarily locked after repeated failed sign-ins. Try again later.");
            }
            user.setFailedLoginAttempts(failures);
            user.touch();
            users.save(user);
            audit.recordActor(user, "auth.login", "session", null, AuditService.FAILURE, "Invalid credentials");
            throw new AuthenticationFailedException("Invalid email or password");
        }

        if (!user.isActive()) {
            audit.recordActor(user, "auth.login", "session", null, AuditService.FAILURE, "Account disabled");
            throw new AuthenticationFailedException("Invalid email or password");
        }

        user.setFailedLoginAttempts(0);
        user.setLockedUntil(null);
        user.setLastLoginAt(now);
        user.touch();
        users.save(user);
        AuthResult result = issueSession(user);
        audit.recordActor(user, "auth.login", "session", null, AuditService.SUCCESS, "Signed in");
        return result;
    }

    /** Resolves a raw session token to the current principal, or empty if invalid/expired/revoked. */
    @Transactional(readOnly = true)
    public Optional<AuthenticatedUser> authenticate(String rawToken) {
        if (rawToken == null || rawToken.isBlank() || rawToken.length() > 256) return Optional.empty();
        Optional<AuthSession> found = sessions.findByTokenHash(hashToken(rawToken));
        if (found.isEmpty()) return Optional.empty();
        AuthSession session = found.get();
        if (!session.isUsable(Instant.now())) return Optional.empty();
        return users.findById(session.getUserId())
                .filter(UserAccount::isActive)
                .map(u -> new AuthenticatedUser(u.getId(), u.getEmail(), u.getName(), u.getRole()));
    }

    @Transactional
    public void logout(String rawToken) {
        if (rawToken == null || rawToken.isBlank()) return;
        sessions.findByTokenHash(hashToken(rawToken)).ifPresent(session -> {
            session.revoke(Instant.now());
            sessions.save(session);
        });
        audit.record("auth.logout", "session", null, "Signed out");
    }

    /** Changes the caller's password and rotates their session; all other sessions are revoked. */
    @Transactional
    public AuthResult changePassword(String userId, String currentPassword, String newPassword) {
        UserAccount user = users.findById(userId)
                .orElseThrow(() -> new AuthenticationFailedException("Account no longer exists"));
        if (currentPassword == null || !encoder.matches(currentPassword, user.getPasswordHash())) {
            audit.recordActor(user, "auth.password.changed", "user", user.getId(), AuditService.FAILURE,
                    "Current password did not match");
            throw new IllegalArgumentException("Current password is incorrect");
        }
        AccountRules.requireStrongPassword(newPassword);
        if (encoder.matches(newPassword, user.getPasswordHash())) {
            throw new IllegalArgumentException("New password must be different from the current password");
        }
        user.setPasswordHash(encoder.encode(newPassword));
        user.touch();
        users.save(user);
        revokeAllSessions(userId);
        AuthResult result = issueSession(user);
        audit.recordActor(user, "auth.password.changed", "user", user.getId(), AuditService.SUCCESS,
                "Password changed; existing sessions revoked");
        return result;
    }

    /** Revokes every open session for a user (used when disabling or resetting an account). */
    @Transactional
    public void revokeAllSessions(String userId) {
        Instant now = Instant.now();
        for (AuthSession session : sessions.findByUserIdAndRevokedAtIsNull(userId)) {
            session.revoke(now);
        }
        // Managed entities are flushed by the surrounding transaction.
    }

    private AuthResult issueSession(UserAccount user) {
        byte[] bytes = new byte[32];
        RNG.nextBytes(bytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        Instant now = Instant.now();
        Instant expires = now.plus(sessionTtl);
        HttpServletRequest req = currentRequest();
        String ip = req == null ? null : req.getRemoteAddr();
        String ua = req == null ? null : req.getHeader("User-Agent");
        if (ua != null && ua.length() > 300) ua = ua.substring(0, 300);
        sessions.save(AuthSession.create(user.getId(), hashToken(token), now, expires, ip, ua));
        return new AuthResult(user, token, expires);
    }

    static String hashToken(String token) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(digest.digest(token.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is unavailable", e);
        }
    }

    private static HttpServletRequest currentRequest() {
        if (RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes attrs) {
            return attrs.getRequest();
        }
        return null;
    }
}
