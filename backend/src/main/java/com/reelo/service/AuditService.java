package com.reelo.service;

import com.reelo.model.AuditEvent;
import com.reelo.model.UserAccount;
import com.reelo.repo.AuditEventRepository;
import com.reelo.security.AuthenticatedUser;
import com.reelo.security.SecurityUtils;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.time.Instant;

/**
 * Writes security-relevant events to the append-only audit trail. Each write runs
 * in its own transaction so failed operations still leave a record. Callers must
 * never pass passwords, session tokens or third-party credentials as details.
 */
@Service
public class AuditService {
    private static final Logger log = LoggerFactory.getLogger(AuditService.class);

    public static final String SUCCESS = "SUCCESS";
    public static final String FAILURE = "FAILURE";

    private final AuditEventRepository events;

    public AuditService(AuditEventRepository events) {
        this.events = events;
    }

    /** Records an event attributed to the authenticated request user. */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void record(String action, String resourceType, String resourceId, String details) {
        AuthenticatedUser actor = SecurityUtils.currentUser().orElse(null);
        write(actor == null ? null : actor.id(),
                actor == null ? null : actor.email(),
                actor == null ? null : actor.role().name(),
                action, resourceType, resourceId, SUCCESS, details);
    }

    /** Records an event for an explicit account, or null actor for unknown login identities. */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void recordActor(UserAccount actor, String action, String resourceType, String resourceId,
                            String outcome, String details) {
        write(actor == null ? null : actor.getId(),
                actor == null ? null : actor.getEmail(),
                actor == null ? null : actor.getRole().name(),
                action, resourceType, resourceId, outcome, details);
    }

    /** Records an authentication failure for a supplied email that may not exist. */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void recordAnonymous(String email, String action, String outcome, String details) {
        write(null, email, null, action, "session", null, outcome, details);
    }

    private void write(String actorId, String actorEmail, String actorRole, String action,
                       String resourceType, String resourceId, String outcome, String details) {
        try {
            AuditEvent e = new AuditEvent();
            e.setOccurredAt(Instant.now());
            e.setActorId(actorId);
            e.setActorEmail(truncate(actorEmail, 320));
            e.setActorRole(truncate(actorRole, 16));
            e.setAction(truncate(action, 80));
            e.setResourceType(truncate(resourceType, 60));
            e.setResourceId(truncate(resourceId, 200));
            e.setOutcome(outcome == null ? SUCCESS : truncate(outcome, 16));
            e.setDetails(truncate(details, 4000));
            HttpServletRequest req = currentRequest();
            if (req != null) {
                e.setIpAddress(truncate(req.getRemoteAddr(), 64));
                e.setUserAgent(truncate(req.getHeader("User-Agent"), 300));
            }
            events.save(e);
        } catch (RuntimeException ex) {
            // Auditing must never mask the primary business operation.
            log.error("Failed to persist audit event {}", action, ex);
        }
    }

    private static HttpServletRequest currentRequest() {
        if (RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes attrs) {
            return attrs.getRequest();
        }
        return null;
    }

    private static String truncate(String value, int max) {
        if (value == null) return null;
        return value.length() <= max ? value : value.substring(0, max);
    }
}
