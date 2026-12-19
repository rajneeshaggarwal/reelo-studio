package com.reelo.model.timeline;

import java.util.ArrayList;
import java.util.List;

/** Plain serializable timeline model, persisted as JSON on the Project. */
public class Timeline {
    private int version = 1;
    private List<Track> tracks = new ArrayList<>();

    public static Timeline empty() {
        Timeline t = new Timeline();
        t.tracks = new ArrayList<>();
        t.tracks.add(Track.of("video-1", TrackType.VIDEO));
        t.tracks.add(Track.of("audio-1", TrackType.AUDIO));
        t.tracks.add(Track.of("text-1", TrackType.TEXT));
        return t;
    }

    public int getVersion() {
        return version;
    }

    public void setVersion(int version) {
        this.version = version;
    }

    public List<Track> getTracks() {
        return tracks;
    }

    public void setTracks(List<Track> tracks) {
        this.tracks = tracks;
    }
}
