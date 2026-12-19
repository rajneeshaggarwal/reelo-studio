package com.reelo.model;

public enum MediaType {
    VIDEO, AUDIO, IMAGE;

    public static MediaType fromMime(String mime) {
        if (mime == null) return VIDEO;
        if (mime.startsWith("audio/")) return AUDIO;
        if (mime.startsWith("image/")) return IMAGE;
        return VIDEO;
    }
}
