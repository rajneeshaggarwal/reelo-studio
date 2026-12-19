package com.reelo.dto;

import com.reelo.model.timeline.Timeline;

public record UpdateProjectRequest(
        String name,
        Timeline timeline,
        Integer width,
        Integer height
) {
}
