package com.reelo.web;

import com.reelo.dto.ExportJobResponse;
import com.reelo.dto.ExportRequest;
import com.reelo.model.ExportJob;
import com.reelo.service.AuditService;
import com.reelo.service.ExportService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
public class ExportController {

    private final ExportService exports;
    private final AuditService audit;

    public ExportController(ExportService exports, AuditService audit) {
        this.exports = exports;
        this.audit = audit;
    }

    @PostMapping("/projects/{projectId}/export")
    public ExportJobResponse start(@PathVariable String projectId, @RequestBody(required = false) ExportRequest req) {
        ExportRequest body = req == null ? new ExportRequest("MP4", "1080p", 30, "medium") : req;
        ExportJob job = exports.start(projectId, body);
        audit.record("export.started", "export", job.getId(),
                "Export " + body.format() + " " + body.resolution() + " at " + body.fps() + "fps for project " + projectId);
        return ExportJobResponse.from(job);
    }

    @GetMapping("/exports/{jobId}")
    public ExportJobResponse status(@PathVariable String jobId) {
        return ExportJobResponse.from(exports.get(jobId));
    }
}
