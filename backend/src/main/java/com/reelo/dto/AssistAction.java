package com.reelo.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * A single editing action the frontend applies. Beyond the structural actions
 * (delete/split/addText/addVoiceover/…), `setProperty` is the generic "tool" that
 * sets any per-clip field on a target group of clips — this is how one prompt maps
 * to filters, speed, transitions, rotation, pan/zoom, chroma key, background
 * removal, denoise, opacity, etc. without a bespoke action per feature.
 *
 * target ∈ allVideo | allAudio | all | firstVideo | lastVideo | selected | <clipId>
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record AssistAction(
        String type,
        String clipId,
        String trackId,
        Double volume,
        Double atSec,
        String text,
        Double start,
        Double duration,
        // --- generic property tool ---
        String target,
        String property,
        Double numberValue,
        String stringValue,
        Boolean boolValue
) {
    public static AssistAction deleteClip(String clipId) {
        return new AssistAction("deleteClip", clipId, null, null, null, null, null, null, null, null, null, null, null);
    }

    public static AssistAction setTrackVolume(String trackId, double volume) {
        return new AssistAction("setTrackVolume", null, trackId, volume, null, null, null, null, null, null, null, null, null);
    }

    public static AssistAction setClipVolume(String clipId, double volume) {
        return new AssistAction("setClipVolume", clipId, null, volume, null, null, null, null, null, null, null, null, null);
    }

    public static AssistAction splitClip(String clipId, double atSec) {
        return new AssistAction("splitClip", clipId, null, null, atSec, null, null, null, null, null, null, null, null);
    }

    public static AssistAction addText(String text, double start, double duration) {
        return new AssistAction("addText", null, null, null, null, text, start, duration, null, null, null, null, null);
    }

    public static AssistAction addVoiceover(String text) {
        return new AssistAction("addVoiceover", null, null, null, null, text, null, null, null, null, null, null, null);
    }

    public static AssistAction removeTrack(String trackId) {
        return new AssistAction("removeTrack", null, trackId, null, null, null, null, null, null, null, null, null, null);
    }

    /** Search stock (Pexels video/photo, Jamendo audio) and add the top hit. */
    public static AssistAction addStockMedia(String query, String kind, String placement) {
        return new AssistAction("addStockMedia", null, null, null, null, query, null, null, placement, kind, null, null, null);
    }

    /** Add a graphics overlay: shape ∈ rectangle|ellipse|line|tint; color hex in text. */
    public static AssistAction addShape(String shape, String color) {
        return new AssistAction("addShape", null, null, null, null, color, null, null, null, shape, null, null, null);
    }

    /** Apply a ready-made template by id (stringValue). */
    public static AssistAction applyTemplate(String templateId) {
        return new AssistAction("applyTemplate", null, null, null, null, null, null, null, null, templateId, null, null, null);
    }

    /** Resize the canvas: stringValue ∈ 16:9|9:16|1:1|4:5|21:9. */
    public static AssistAction setAspectRatio(String ratio) {
        return new AssistAction("setAspectRatio", null, null, null, null, null, null, null, null, ratio, null, null, null);
    }

    /** Auto-generate captions from the timeline's speech. */
    public static AssistAction generateCaptions() {
        return new AssistAction("generateCaptions", null, null, null, null, null, null, null, null, null, null, null, null);
    }

    public static AssistAction duplicateClip(String clipId) {
        return new AssistAction("duplicateClip", clipId, null, null, null, null, null, null, null, null, null, null, null);
    }

    /** Generic per-clip property setter. Exactly one of number/string/bool is used. */
    public static AssistAction setNumber(String target, String property, double value) {
        return new AssistAction("setProperty", null, null, null, null, null, null, null, target, property, value, null, null);
    }

    public static AssistAction setString(String target, String property, String value) {
        return new AssistAction("setProperty", null, null, null, null, null, null, null, target, property, null, value, null);
    }

    public static AssistAction setBool(String target, String property, boolean value) {
        return new AssistAction("setProperty", null, null, null, null, null, null, null, target, property, null, null, value);
    }
}
