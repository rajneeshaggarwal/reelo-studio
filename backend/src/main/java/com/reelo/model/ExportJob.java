package com.reelo.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "export_jobs")
public class ExportJob {

    @Id
    private String id;

    private String projectId;

    @Enumerated(EnumType.STRING)
    private ExportStatus status = ExportStatus.QUEUED;

    private double progress = 0.0;

    private String format;       // MP4 | GIF | MP3
    private String resolution;   // 480p | 720p | 1080p | 4K
    private int fps = 30;
    private String compression = "medium"; // low | medium | high

    private String outputFilename; // under storage/exports

    @Column(length = 2000)
    private String error;

    private Instant createdAt = Instant.now();

    public static ExportJob create(String projectId, String format, String resolution, int fps, String compression) {
        ExportJob j = new ExportJob();
        j.id = UUID.randomUUID().toString();
        j.projectId = projectId;
        j.format = format == null ? "MP4" : format;
        j.resolution = resolution == null ? "1080p" : resolution;
        j.fps = fps <= 0 ? 30 : fps;
        j.compression = (compression == null || compression.isBlank()) ? "medium" : compression;
        j.status = ExportStatus.QUEUED;
        j.createdAt = Instant.now();
        return j;
    }

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }

    public String getProjectId() { return projectId; }
    public void setProjectId(String projectId) { this.projectId = projectId; }

    public ExportStatus getStatus() { return status; }
    public void setStatus(ExportStatus status) { this.status = status; }

    public double getProgress() { return progress; }
    public void setProgress(double progress) { this.progress = progress; }

    public String getFormat() { return format; }
    public void setFormat(String format) { this.format = format; }

    public String getResolution() { return resolution; }
    public void setResolution(String resolution) { this.resolution = resolution; }

    public int getFps() { return fps; }
    public void setFps(int fps) { this.fps = fps; }

    public String getCompression() { return compression; }
    public void setCompression(String compression) { this.compression = compression; }

    public String getOutputFilename() { return outputFilename; }
    public void setOutputFilename(String outputFilename) { this.outputFilename = outputFilename; }

    public String getError() { return error; }
    public void setError(String error) { this.error = error; }

    public Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(Instant createdAt) { this.createdAt = createdAt; }
}
