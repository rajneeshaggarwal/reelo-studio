package com.reelo.dto;

import com.reelo.model.Project;
import com.reelo.model.timeline.Timeline;

import java.time.Instant;

public record ProjectResponse(
        String id,
        String name,
        int width,
        int height,
        int fps,
        Timeline timeline,
        Instant createdAt,
        Instant updatedAt
) {
    public static ProjectResponse from(Project p) {
        return new ProjectResponse(
                p.getId(), p.getName(), p.getWidth(), p.getHeight(), p.getFps(),
                p.getTimeline(), p.getCreatedAt(), p.getUpdatedAt());
    }
}
