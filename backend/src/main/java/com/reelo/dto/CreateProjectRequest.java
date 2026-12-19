package com.reelo.dto;

public record CreateProjectRequest(
        String name,
        Integer width,
        Integer height,
        Integer fps
) {
}
