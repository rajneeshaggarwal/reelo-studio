package com.reelo.dto;

import com.reelo.model.ExportJob;
import com.reelo.model.ExportStatus;

import java.time.Instant;

public record ExportJobResponse(
        String id,
        String projectId,
        ExportStatus status,
        double progress,
        String format,
        String resolution,
        int fps,
        String downloadUrl,
        String error,
        Instant createdAt
) {
    public static ExportJobResponse from(ExportJob j) {
        String url = (j.getStatus() == ExportStatus.DONE && j.getOutputFilename() != null)
                ? "/files/exports/" + j.getOutputFilename()
                : null;
        return new ExportJobResponse(
                j.getId(), j.getProjectId(), j.getStatus(), j.getProgress(),
                j.getFormat(), j.getResolution(), j.getFps(), url, j.getError(), j.getCreatedAt());
    }
}
