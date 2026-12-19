package com.reelo.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.UUID;

/**
 * An opaque login session. Only the SHA-256 hash of the random cookie token is
 * persisted, so a database leak does not reveal usable session credentials.
 */
@Entity
@Table(name = "auth_sessions", indexes = {
        @Index(name = "idx_auth_sessions_token_hash", columnList = "tokenHash", unique = true),
        @Index(name = "idx_auth_sessions_user", columnList = "userId")
})
public class AuthSession {

    @Id
    private String id;

    @Column(nullable = false, unique = true, length = 64)
    private String tokenHash;

    @Column(nullable = false)
    private String userId;

    @Column(nullable = false)
    private Instant createdAt;

    @Column(nullable = false)
    private Instant expiresAt;

    private Instant revokedAt;

    @Column(length = 64)
    private String ipAddress;

    @Column(length = 300)
    private String userAgent;

    public static AuthSession create(String userId, String tokenHash, Instant createdAt,
                                     Instant expiresAt, String ipAddress, String userAgent) {
        AuthSession s = new AuthSession();
        s.id = UUID.randomUUID().toString();
        s.userId = userId;
        s.tokenHash = tokenHash;
        s.createdAt = createdAt;
        s.expiresAt = expiresAt;
        s.ipAddress = ipAddress;
        s.userAgent = userAgent;
        return s;
    }

    public boolean isUsable(Instant now) {
        return revokedAt == null && expiresAt.isAfter(now);
    }

    public void revoke(Instant now) {
        if (revokedAt == null) revokedAt = now;
    }

    public String getId() { return id; }
    public String getTokenHash() { return tokenHash; }
    public String getUserId() { return userId; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getExpiresAt() { return expiresAt; }
    public Instant getRevokedAt() { return revokedAt; }
    public String getIpAddress() { return ipAddress; }
    public String getUserAgent() { return userAgent; }
}
