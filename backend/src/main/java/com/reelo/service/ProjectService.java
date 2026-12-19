package com.reelo.service;

import com.reelo.dto.CreateProjectRequest;
import com.reelo.dto.UpdateProjectRequest;
import com.reelo.model.Project;
import com.reelo.repo.ProjectRepository;
import com.reelo.web.NotFoundException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

@Service
public class ProjectService {

    private final ProjectRepository projects;

    public ProjectService(ProjectRepository projects) {
        this.projects = projects;
    }

    @Transactional(readOnly = true)
    public List<Project> list() {
        return projects.findAllByOrderByUpdatedAtDesc();
    }

    @Transactional(readOnly = true)
    public Project get(String id) {
        return projects.findById(id)
                .orElseThrow(() -> new NotFoundException("Project not found: " + id));
    }

    @Transactional
    public Project create(CreateProjectRequest req) {
        Project p = Project.create(req.name(), req.width(), req.height(), req.fps());
        return projects.save(p);
    }

    @Transactional
    public Project update(String id, UpdateProjectRequest req) {
        Project p = get(id);
        if (req.name() != null && !req.name().isBlank()) {
            p.setName(req.name());
        }
        if (req.timeline() != null) {
            p.setTimeline(req.timeline());
        }
        if (req.width() != null && req.width() > 0) {
            p.setWidth(req.width());
        }
        if (req.height() != null && req.height() > 0) {
            p.setHeight(req.height());
        }
        p.touch();
        return projects.save(p);
    }

    @Transactional
    public void delete(String id) {
        if (!projects.existsById(id)) {
            throw new NotFoundException("Project not found: " + id);
        }
        projects.deleteById(id);
    }
}
