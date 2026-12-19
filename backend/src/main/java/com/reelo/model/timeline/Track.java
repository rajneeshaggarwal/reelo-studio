package com.reelo.model.timeline;

import java.util.ArrayList;
import java.util.List;

public class Track {
    private String id;
    private TrackType type;
    private List<Clip> clips = new ArrayList<>();

    public static Track of(String id, TrackType type) {
        Track t = new Track();
        t.id = id;
        t.type = type;
        t.clips = new ArrayList<>();
        return t;
    }

    public String getId() {
        return id;
    }

    public void setId(String id) {
        this.id = id;
    }

    public TrackType getType() {
        return type;
    }

    public void setType(TrackType type) {
        this.type = type;
    }

    public List<Clip> getClips() {
        return clips;
    }

    public void setClips(List<Clip> clips) {
        this.clips = clips;
    }
}
