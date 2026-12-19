package com.reelo.model;

import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "media_assets")
public class MediaAsset {

    @Id
    private String id;

    private String projectId;
    private String originalName;

    @Enumerated(EnumType.STRING)
    private MediaType type;

    private String mimeType;
    private long sizeBytes;
    private double durationSec;
    private Integer width;
    private Integer height;

    /** Stored filename on disk (under storage/media). */
    private String storedFilename;
    /** Stored thumbnail filename (under storage/thumbnails), may be null. */
    private String thumbnailFilename;

    private Instant createdAt = Instant.now();

    public static MediaAsset create(String projectId, String originalName, MediaType type, String mimeType, long sizeBytes) {
        MediaAsset a = new MediaAsset();
        a.id = UUID.randomUUID().toString();
        a.projectId = projectId;
        a.originalName = originalName;
        a.type = type;
        a.mimeType = mimeType;
        a.sizeBytes = sizeBytes;
        a.createdAt = Instant.now();
        return a;
    }

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }

    public String getProjectId() { return projectId; }
    public void setProjectId(String projectId) { this.projectId = projectId; }

    public String getOriginalName() { return originalName; }
    public void setOriginalName(String originalName) { this.originalName = originalName; }

    public MediaType getType() { return type; }
    public void setType(MediaType type) { this.type = type; }

    public String getMimeType() { return mimeType; }
    public void setMimeType(String mimeType) { this.mimeType = mimeType; }

    public long getSizeBytes() { return sizeBytes; }
    public void setSizeBytes(long sizeBytes) { this.sizeBytes = sizeBytes; }

    public double getDurationSec() { return durationSec; }
    public void setDurationSec(double durationSec) { this.durationSec = durationSec; }

    public Integer getWidth() { return width; }
    public void setWidth(Integer width) { this.width = width; }

    public Integer getHeight() { return height; }
    public void setHeight(Integer height) { this.height = height; }

    public String getStoredFilename() { return storedFilename; }
    public void setStoredFilename(String storedFilename) { this.storedFilename = storedFilename; }

    public String getThumbnailFilename() { return thumbnailFilename; }
    public void setThumbnailFilename(String thumbnailFilename) { this.thumbnailFilename = thumbnailFilename; }

    public Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(Instant createdAt) { this.createdAt = createdAt; }
}
