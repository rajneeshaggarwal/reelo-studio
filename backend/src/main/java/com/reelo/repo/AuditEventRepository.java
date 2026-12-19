package com.reelo.repo;

import com.reelo.model.AuditEvent;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface AuditEventRepository extends JpaRepository<AuditEvent, Long> {

    @Query("""
            select e from AuditEvent e
            where (:action is null or e.action = :action)
              and (:outcome is null or e.outcome = :outcome)
            order by e.occurredAt desc, e.id desc
            """)
    List<AuditEvent> search(@Param("action") String action,
                            @Param("outcome") String outcome,
                            Pageable pageable);
}
