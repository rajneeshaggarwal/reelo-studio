package com.reelo.web;

import com.reelo.dto.CreateProjectRequest;
import com.reelo.dto.ProjectResponse;
import com.reelo.dto.UpdateProjectRequest;
import com.reelo.model.Project;
import com.reelo.service.AuditService;
import com.reelo.service.ProjectService;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/projects")
public class ProjectController {

    private final ProjectService projects;
    private final AuditService audit;

    public ProjectController(ProjectService projects, AuditService audit) {
        this.projects = projects;
        this.audit = audit;
    }

    @GetMapping
    public List<ProjectResponse> list() {
        return projects.list().stream().map(ProjectResponse::from).toList();
    }

    @PostMapping
    public ProjectResponse create(@RequestBody CreateProjectRequest req) {
        Project project = projects.create(req);
        audit.record("project.created", "project", project.getId(),
                "Created project '" + project.getName() + "' (" + project.getWidth() + "x" + project.getHeight() + ")");
        return ProjectResponse.from(project);
    }

    @GetMapping("/{id}")
    public ProjectResponse get(@PathVariable String id) {
        return ProjectResponse.from(projects.get(id));
    }

    @PutMapping("/{id}")
    public ProjectResponse update(@PathVariable String id, @RequestBody UpdateProjectRequest req) {
        Project project = projects.update(id, req);
        audit.record("project.updated", "project", id, "Updated project '" + project.getName() + "'");
        return ProjectResponse.from(project);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@PathVariable String id) {
        projects.delete(id);
        audit.record("project.deleted", "project", id, "Deleted project and its timeline");
        return ResponseEntity.noContent().build();
    }
}
