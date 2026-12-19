package com.reelo.dto;

import com.reelo.model.MediaAsset;
import com.reelo.model.MediaType;

import java.time.Instant;

public record MediaAssetResponse(
        String id,
        String projectId,
        String originalName,
        MediaType type,
        String mimeType,
        long sizeBytes,
        double durationSec,
        Integer width,
        Integer height,
        String url,
        String thumbnailUrl,
        Instant createdAt
) {
    public static MediaAssetResponse from(MediaAsset a) {
        String url = a.getStoredFilename() == null ? null : "/files/media/" + a.getStoredFilename();
        String thumb = a.getThumbnailFilename() == null ? null : "/files/thumbnails/" + a.getThumbnailFilename();
        return new MediaAssetResponse(
                a.getId(), a.getProjectId(), a.getOriginalName(), a.getType(), a.getMimeType(),
                a.getSizeBytes(), a.getDurationSec(), a.getWidth(), a.getHeight(),
                url, thumb, a.getCreatedAt());
    }
}
