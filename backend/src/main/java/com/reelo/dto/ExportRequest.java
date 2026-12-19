package com.reelo.dto;

public record ExportRequest(
        String format,       // MP4 | GIF | MP3
        String resolution,   // 480p | 720p | 1080p | 4K
        Integer fps,
        String compression   // low | medium | high  (amount of compression applied)
) {
}
