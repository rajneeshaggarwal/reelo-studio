package com.reelo.service;

import com.reelo.model.UserAccount;
import com.reelo.model.UserRole;
import com.reelo.repo.UserAccountRepository;
import com.reelo.security.SecurityUtils;
import com.reelo.web.ConflictException;
import com.reelo.web.NotFoundException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;

/**
 * Administrator-only user lifecycle. Accounts are never hard-deleted (preserving
 * audit attribution); they are deactivated and their sessions are revoked.
 */
@Service
public class UserService {

    private final UserAccountRepository users;
    private final PasswordEncoder encoder;
    private final AuthService auth;
    private final AuditService audit;

    public UserService(UserAccountRepository users, PasswordEncoder encoder, AuthService auth, AuditService audit) {
        this.users = users;
        this.encoder = encoder;
        this.auth = auth;
        this.audit = audit;
    }

    public record UserView(String id, String name, String email, String role, boolean active,
                           boolean locked, Instant createdAt, Instant lastLoginAt, Instant updatedAt) {
        public static UserView from(UserAccount u) {
            boolean locked = u.getLockedUntil() != null && u.getLockedUntil().isAfter(Instant.now());
            return new UserView(u.getId(), u.getName(), u.getEmail(), u.getRole().name(), u.isActive(),
                    locked, u.getCreatedAt(), u.getLastLoginAt(), u.getUpdatedAt());
        }
    }

    @Transactional(readOnly = true)
    public List<UserView> list() {
        return users.findAllByOrderByCreatedAtAsc().stream().map(UserView::from).toList();
    }

    @Transactional
    public UserView create(String rawName, String rawEmail, String rawPassword, String rawRole) {
        String name = AccountRules.requireValidName(rawName);
        String email = AccountRules.requireValidEmail(rawEmail);
        AccountRules.requireStrongPassword(rawPassword);
        UserRole role = parseRole(rawRole);
        if (users.existsByEmailIgnoreCase(email)) {
            throw new ConflictException("A user with that email already exists");
        }
        UserAccount user = UserAccount.create(name, email, encoder.encode(rawPassword), role);
        users.save(user);
        audit.record("user.created", "user", user.getId(),
                "Created " + email + " with role " + role.name());
        return UserView.from(user);
    }

    @Transactional
    public UserView update(String id, String rawName, String rawRole, Boolean active) {
        UserAccount user = users.findById(id)
                .orElseThrow(() -> new NotFoundException("User not found: " + id));
        String actorId = SecurityUtils.currentUser().map(u -> u.id()).orElse(null);
        UserRole oldRole = user.getRole();
        boolean oldActive = user.isActive();
        UserRole newRole = rawRole == null || rawRole.isBlank() ? oldRole : parseRole(rawRole);
        boolean newActive = active == null ? oldActive : active;

        if (id.equals(actorId) && (newRole != oldRole || newActive != oldActive)) {
            throw new ConflictException("You cannot change your own role or deactivate your own account");
        }
        boolean removesActiveAdmin = oldRole == UserRole.ADMIN && oldActive
                && (newRole != UserRole.ADMIN || !newActive);
        if (removesActiveAdmin && users.countByRoleAndActiveTrue(UserRole.ADMIN) <= 1) {
            throw new ConflictException("At least one active administrator is required");
        }

        StringBuilder changes = new StringBuilder();
        if (rawName != null && !rawName.isBlank()) {
            String name = AccountRules.requireValidName(rawName);
            if (!name.equals(user.getName())) {
                user.setName(name);
                changes.append("name updated; ");
            }
        }
        if (newRole != oldRole) {
            user.setRole(newRole);
            changes.append("role ").append(oldRole).append(" -> ").append(newRole).append("; ");
        }
        if (newActive != oldActive) {
            user.setActive(newActive);
            changes.append("active ").append(oldActive).append(" -> ").append(newActive).append("; ");
            if (!newActive) {
                user.setFailedLoginAttempts(0);
                user.setLockedUntil(null);
            }
        }
        if (changes.length() == 0) {
            return UserView.from(user);
        }
        user.touch();
        users.save(user);
        // Privilege or status changes invalidate existing sessions immediately.
        if (newRole != oldRole || newActive != oldActive) {
            auth.revokeAllSessions(id);
            changes.append("sessions revoked");
        }
        audit.record("user.updated", "user", id, "Updated " + user.getEmail() + ": " + changes.toString().trim());
        return UserView.from(user);
    }

    @Transactional
    public void resetPassword(String id, String rawNewPassword) {
        UserAccount user = users.findById(id)
                .orElseThrow(() -> new NotFoundException("User not found: " + id));
        AccountRules.requireStrongPassword(rawNewPassword);
        user.setPasswordHash(encoder.encode(rawNewPassword));
        user.setFailedLoginAttempts(0);
        user.setLockedUntil(null);
        user.touch();
        users.save(user);
        auth.revokeAllSessions(id);
        audit.record("user.password_reset", "user", id,
                "Administrator reset password for " + user.getEmail() + "; sessions revoked");
    }

    private static UserRole parseRole(String raw) {
        if (raw == null || raw.isBlank()) throw new IllegalArgumentException("Role is required");
        try {
            return UserRole.valueOf(raw.trim().toUpperCase());
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException("Role must be one of ADMIN, EDITOR, VIEWER");
        }
    }
}
