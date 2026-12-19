package com.reelo.web;

import com.reelo.model.AuditEvent;
import com.reelo.repo.AuditEventRepository;
import org.springframework.data.domain.PageRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.util.List;

/** ADMIN-only audit trail query API. */
@RestController
@RequestMapping("/api/admin/audit")
public class AdminAuditController {

    private final AuditEventRepository events;

    public AdminAuditController(AuditEventRepository events) {
        this.events = events;
    }

    public record AuditView(Long id, Instant occurredAt, String actorId, String actorEmail, String actorRole,
                            String action, String resourceType, String resourceId, String outcome,
                            String details, String ipAddress, String userAgent) {
        static AuditView from(AuditEvent e) {
            return new AuditView(e.getId(), e.getOccurredAt(), e.getActorId(), e.getActorEmail(),
                    e.getActorRole(), e.getAction(), e.getResourceType(), e.getResourceId(),
                    e.getOutcome(), e.getDetails(), e.getIpAddress(), e.getUserAgent());
        }
    }

    @GetMapping
    public List<AuditView> list(@RequestParam(name = "limit", defaultValue = "100") int limit,
                                @RequestParam(name = "action", required = false) String action,
                                @RequestParam(name = "outcome", required = false) String outcome) {
        int size = Math.min(500, Math.max(1, limit));
        String actionFilter = action == null || action.isBlank() ? null : action.trim();
        String outcomeFilter = outcome == null || outcome.isBlank() ? null : outcome.trim().toUpperCase();
        return events.search(actionFilter, outcomeFilter, PageRequest.of(0, size))
                .stream().map(AuditView::from).toList();
    }
}
