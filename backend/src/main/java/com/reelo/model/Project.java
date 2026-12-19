package com.reelo.model;

import com.reelo.model.timeline.Timeline;
import jakarta.persistence.Column;
import jakarta.persistence.Convert;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Lob;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "projects")
public class Project {

    @Id
    private String id;

    @Column(nullable = false)
    private String name;

    private int width = 1920;
    private int height = 1080;
    private int fps = 30;

    @Lob
    @Convert(converter = TimelineConverter.class)
    @Column(columnDefinition = "CLOB")
    private Timeline timeline = Timeline.empty();

    private Instant createdAt = Instant.now();
    private Instant updatedAt = Instant.now();

    public static Project create(String name, Integer width, Integer height, Integer fps) {
        Project p = new Project();
        p.id = UUID.randomUUID().toString();
        p.name = (name == null || name.isBlank()) ? "Untitled video" : name;
        if (width != null) p.width = width;
        if (height != null) p.height = height;
        if (fps != null) p.fps = fps;
        p.timeline = Timeline.empty();
        p.createdAt = Instant.now();
        p.updatedAt = p.createdAt;
        return p;
    }

    public void touch() {
        this.updatedAt = Instant.now();
    }

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }

    public String getName() { return name; }
    public void setName(String name) { this.name = name; }

    public int getWidth() { return width; }
    public void setWidth(int width) { this.width = width; }

    public int getHeight() { return height; }
    public void setHeight(int height) { this.height = height; }

    public int getFps() { return fps; }
    public void setFps(int fps) { this.fps = fps; }

    public Timeline getTimeline() { return timeline; }
    public void setTimeline(Timeline timeline) { this.timeline = timeline; }

    public Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(Instant createdAt) { this.createdAt = createdAt; }

    public Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(Instant updatedAt) { this.updatedAt = updatedAt; }
}
