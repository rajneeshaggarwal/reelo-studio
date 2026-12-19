package com.reelo.service.assist;

import com.reelo.dto.AssistAction;
import com.reelo.dto.AssistRequest;
import com.reelo.dto.AssistResponse;
import com.reelo.model.timeline.Clip;
import com.reelo.model.timeline.ClipType;
import com.reelo.model.timeline.Timeline;
import com.reelo.model.timeline.Track;
import com.reelo.model.timeline.TrackType;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Deterministic keyword/regex command parser. Always available (no API key needed).
 * Resolves references like "the second clip" to concrete clip/track IDs.
 */
@Component
public class RuleBasedPlanner implements AssistPlanner {

    private static final Map<String, Integer> ORDINALS = Map.ofEntries(
            Map.entry("first", 1), Map.entry("second", 2), Map.entry("third", 3),
            Map.entry("fourth", 4), Map.entry("fifth", 5), Map.entry("sixth", 6),
            Map.entry("seventh", 7), Map.entry("eighth", 8), Map.entry("ninth", 9),
            Map.entry("tenth", 10), Map.entry("1st", 1), Map.entry("2nd", 2),
            Map.entry("3rd", 3));

    @Override
    public AssistResponse plan(AssistRequest req) {
        String raw = req.command() == null ? "" : req.command().trim();
        String cmd = raw.toLowerCase();
        Timeline tl = req.timeline();
        if (tl == null) tl = Timeline.empty();

        List<AssistAction> actions = new ArrayList<>();

        // When the user says "this"/"selected" and something is selected, target
        // the selection instead of every video clip. `applyToTarget` resolves it.
        List<String> sel = req.selectedIds();
        boolean useSel = !sel.isEmpty()
                && (cmd.contains("this ") || cmd.contains("selected") || cmd.contains("selection") || cmd.endsWith("this"));
        String vt = useSel ? "selected" : "allVideo";

        // ---- Delete this / the selected clip ----
        if (useSel && cmd.matches(".*\\b(delete|remove|cut|drop)\\b.*")) {
            for (String id : sel) actions.add(AssistAction.deleteClip(id));
            return reply(actions, "Deleted the selected clip" + (sel.size() > 1 ? "s." : "."));
        }

        // ---- Clear / delete everything ----
        if (cmd.matches(".*\\b(clear|empty|wipe|delete everything|remove everything|start over)\\b.*")) {
            for (Track t : tl.getTracks()) for (Clip c : t.getClips()) actions.add(AssistAction.deleteClip(c.getId()));
            return reply(actions, actions.isEmpty() ? "The timeline is already empty." : "Cleared the timeline — removed all " + actions.size() + " clip(s).");
        }

        // ---- Visual filters / color (checked before "remove/cut" so effect
        //      phrases like "remove background" aren't caught as a delete) ----
        if (cmd.matches(".*\\b(black and white|black & white|b&w|grayscale|greyscale|monochrome)\\b.*"))
            return reply(List.of(AssistAction.setNumber(vt, "saturation", 0)), "Made the video black & white.");
        if (cmd.contains("vivid") || cmd.contains("saturate") || cmd.contains("more color") || cmd.contains("make it pop"))
            return reply(List.of(AssistAction.setNumber(vt, "saturation", 1.5)), "Boosted the colour (vivid).");
        if (cmd.contains("brighten") || cmd.contains("brighter"))
            return reply(List.of(AssistAction.setNumber(vt, "brightness", 0.15)), "Brightened the video.");
        if (cmd.contains("darken") || cmd.contains("darker"))
            return reply(List.of(AssistAction.setNumber(vt, "brightness", -0.15)), "Darkened the video.");
        if (cmd.contains("high contrast") || cmd.contains("more contrast") || cmd.contains("punchy"))
            return reply(List.of(AssistAction.setNumber(vt, "contrast", 1.4)), "Increased contrast.");
        if (cmd.contains("faded") || cmd.contains("low contrast") || cmd.contains("muted look"))
            return reply(List.of(AssistAction.setNumber(vt, "contrast", 0.85)), "Softened the contrast (faded).");

        // ---- Speed ----
        if (cmd.contains("slow motion") || cmd.contains("slow-mo") || cmd.contains("slomo")
                || cmd.contains("slow down") || cmd.contains("half speed"))
            return reply(List.of(AssistAction.setNumber(vt, "speed", 0.5)), "Set the video to half speed (slow-mo).");
        Matcher sx = Pattern.compile("(\\d+(?:\\.\\d+)?)\\s*(?:x|times)\\b").matcher(cmd);
        if ((cmd.contains("speed") || cmd.contains("faster") || cmd.contains("fast forward")
                || cmd.contains("double speed") || sx.find())) {
            double factor = cmd.contains("double") ? 2.0
                    : (sx.reset().find() ? Math.max(0.25, Math.min(4.0, Double.parseDouble(sx.group(1)))) : 2.0);
            return reply(List.of(AssistAction.setNumber(vt, "speed", factor)), "Set the video speed to " + fmtNum(factor) + "×.");
        }

        // ---- Reverse ----
        if (cmd.matches(".*\\b(reverse|backwards|rewind|reversed)\\b.*"))
            return reply(List.of(AssistAction.setBool(vt, "reverse", true)), "Reversed the video (plays backwards on export).");

        // ---- Pan / zoom (Ken Burns) ----
        if (cmd.contains("zoom in") || cmd.contains("ken burns") || (cmd.contains("zoom") && !cmd.contains("out")))
            return reply(List.of(AssistAction.setString(vt, "panZoom", "zoomIn")), "Added a slow zoom-in (Ken Burns).");
        if (cmd.contains("zoom out"))
            return reply(List.of(AssistAction.setString(vt, "panZoom", "zoomOut")), "Added a slow zoom-out.");
        if (cmd.contains("pan left")) return reply(List.of(AssistAction.setString(vt, "panZoom", "panLeft")), "Added a pan left.");
        if (cmd.contains("pan right")) return reply(List.of(AssistAction.setString(vt, "panZoom", "panRight")), "Added a pan right.");
        if (cmd.contains("pan up")) return reply(List.of(AssistAction.setString(vt, "panZoom", "panUp")), "Added a pan up.");
        if (cmd.contains("pan down")) return reply(List.of(AssistAction.setString(vt, "panZoom", "panDown")), "Added a pan down.");

        // ---- Background removal / green screen ----
        if (cmd.contains("remove background") || cmd.contains("remove the background")
                || cmd.contains("cut out") || cmd.contains("transparent background") || cmd.contains("no background"))
            return reply(List.of(AssistAction.setBool(vt, "removeBackground", true)), "Turned on AI background removal (applied on export).");
        if (cmd.contains("green screen") || cmd.contains("chroma"))
            return reply(List.of(AssistAction.setBool(vt, "chromaKey", true)), "Turned on green-screen (chroma key).");

        // ---- Audio cleanup ----
        if (cmd.contains("clean up audio") || cmd.contains("clean audio") || cmd.contains("remove noise")
                || cmd.contains("reduce noise") || cmd.contains("denoise") || cmd.contains("noise suppression"))
            return reply(List.of(AssistAction.setBool("allMedia", "denoise", true)), "Enabled noise suppression on your audio (applied on export).");

        // ---- Transitions ----
        if (cmd.contains("crossfade") || cmd.contains("add transitions") || cmd.contains("smooth transitions")
                || cmd.contains("fade between") || cmd.contains("transition between"))
            return reply(List.of(AssistAction.setString("videoAfterFirst", "transitionType", "fade")), "Added crossfades between your clips.");

        // ---- Stock media search + add (Content library) ----
        if ((cmd.contains("search") || cmd.contains("find") || cmd.contains("add a") || cmd.contains("add some")
                || cmd.contains("get a") || cmd.contains("stock"))
                && (cmd.contains("video") || cmd.contains("clip") || cmd.contains("footage")
                    || cmd.contains("photo") || cmd.contains("image") || cmd.contains("picture")
                    || cmd.contains("music") || cmd.contains("song") || cmd.contains("audio") || cmd.contains("track"))) {
            String kind = (cmd.contains("music") || cmd.contains("song") || (cmd.contains("audio") && !cmd.contains("video"))) ? "audio"
                    : (cmd.contains("photo") || cmd.contains("image") || cmd.contains("picture")) ? "image" : "video";
            String query = stockQuery(raw, cmd);
            String placement = (cmd.contains("first") || cmd.contains("beginning") || cmd.contains("start") || cmd.contains("intro")) ? "first" : "append";
            return reply(List.of(AssistAction.addStockMedia(query, kind, placement)),
                    "Searching stock " + kind + " for “" + query + "” and adding it to the timeline.");
        }

        // ---- Graphics / shapes ----
        if (cmd.contains("tint") || (cmd.contains("overlay") && cmd.contains("color")))
            return reply(List.of(AssistAction.addShape("tint", shapeColor(cmd))), "Added a colour tint overlay.");
        if (cmd.matches(".*\\badd\\b.*\\b(rectangle|box|banner|lower third|lower-third)\\b.*"))
            return reply(List.of(AssistAction.addShape("rectangle", shapeColor(cmd))), "Added a rectangle overlay.");
        if (cmd.matches(".*\\badd\\b.*\\b(circle|ellipse|dot)\\b.*"))
            return reply(List.of(AssistAction.addShape("ellipse", shapeColor(cmd))), "Added a circle overlay.");
        if (cmd.matches(".*\\badd\\b.*\\b(line|divider|bar)\\b.*"))
            return reply(List.of(AssistAction.addShape("line", shapeColor(cmd))), "Added a line overlay.");

        // ---- Templates ----
        if (cmd.contains("template") || cmd.contains("intro") && cmd.contains("apply")) {
            String id = cmd.contains("promo") ? "promo-fast" : cmd.contains("quote") ? "quote-cards"
                    : cmd.contains("montage") || cmd.contains("beat") ? "montage-beat"
                    : cmd.contains("slideshow") ? "slideshow" : cmd.contains("vlog") ? "vlog-opener" : "intro-bold";
            return reply(List.of(AssistAction.applyTemplate(id)), "Applying the template.");
        }

        // ---- Captions ----
        if (cmd.contains("caption") || cmd.contains("subtitle") || cmd.contains("transcribe"))
            return reply(List.of(AssistAction.generateCaptions()), "Generating captions from the audio.");

        // ---- Aspect ratio / resize ----
        if (cmd.contains("vertical") || cmd.contains("portrait") || cmd.contains("9:16") || cmd.contains("reel") || cmd.contains("tiktok") || cmd.contains("shorts"))
            return reply(List.of(AssistAction.setAspectRatio("9:16")), "Switched to 9:16 portrait.");
        if (cmd.contains("square") || cmd.contains("1:1"))
            return reply(List.of(AssistAction.setAspectRatio("1:1")), "Switched to a 1:1 square.");
        if (cmd.contains("landscape") || cmd.contains("16:9") || cmd.contains("widescreen"))
            return reply(List.of(AssistAction.setAspectRatio("16:9")), "Switched to 16:9 landscape.");

        // ---- Rotate ----
        Matcher rot = Pattern.compile("rotate\\D*(-?\\d{1,3})").matcher(cmd);
        if (cmd.contains("rotate") && rot.find())
            return reply(List.of(AssistAction.setNumber(vt, "rotation", Double.parseDouble(rot.group(1)))), "Rotated the video " + rot.group(1) + "°.");
        if (cmd.contains("rotate"))
            return reply(List.of(AssistAction.setNumber(vt, "rotation", 90)), "Rotated the video 90°.");

        // ---- Mute / unmute ----
        if (cmd.contains("mute") || (cmd.contains("silence") && audioMentioned(cmd))) {
            boolean unmute = cmd.contains("unmute") || cmd.contains("un-mute");
            double vol = unmute ? 1.0 : 0.0;
            List<Track> targets = audioTracks(tl);
            if (targets.isEmpty()) return reply(actions, "There's no audio track to " + (unmute ? "unmute" : "mute") + ".");
            for (Track t : targets) actions.add(AssistAction.setTrackVolume(t.getId(), vol));
            return reply(actions, (unmute ? "Unmuted" : "Muted") + " the audio track" + (targets.size() > 1 ? "s." : "."));
        }

        // ---- Set / change volume (percentage) ----
        Matcher pct = Pattern.compile("(\\d{1,3})\\s*%").matcher(cmd);
        if ((cmd.contains("volume") || cmd.contains("louder") || cmd.contains("quieter")) && pct.find()) {
            double vol = Math.max(0, Math.min(100, Integer.parseInt(pct.group(1)))) / 100.0;
            List<Track> targets = audioMentioned(cmd) ? audioTracks(tl) : audioTracks(tl);
            if (targets.isEmpty()) return reply(actions, "There's no audio track to adjust.");
            for (Track t : targets) actions.add(AssistAction.setTrackVolume(t.getId(), vol));
            return reply(actions, "Set the audio volume to " + pct.group(1) + "%.");
        }

        // ---- Split at playhead ----
        if (cmd.contains("split") || cmd.contains("cut here") || cmd.contains("divide")) {
            Clip c = clipAt(tl, req.time());
            if (c == null) return reply(actions, "Move the playhead over a clip first, then ask me to split.");
            actions.add(AssistAction.splitClip(c.getId(), req.time()));
            return reply(actions, "Split the clip at the playhead (" + fmt(req.time()) + ").");
        }

        // ---- Generate voiceover (TTS) ----
        if (cmd.contains("voiceover") || cmd.contains("voice over") || cmd.contains("voice-over")
                || cmd.contains("narration") || cmd.contains("narrate")) {
            String text = extractQuoted(raw);
            if (text == null) text = afterKeyword(raw, List.of("saying", "that says", "read", "narrate", "voiceover", "voice over"));
            if (text == null || text.isBlank()) {
                return reply(actions, "What should the voiceover say? Try: add a voiceover that says \"Welcome to my trip\".");
            }
            actions.add(AssistAction.addVoiceover(text));
            return reply(actions, "Generating a voiceover: “" + text + "”. It'll appear on the audio track in a moment.");
        }

        // ---- Add text / title ----
        if (cmd.contains("add text") || cmd.contains("add a title") || cmd.contains("add title")
                || cmd.contains("caption") || cmd.startsWith("add ") && cmd.contains("text")) {
            String text = extractQuoted(raw);
            if (text == null) text = afterKeyword(raw, List.of("saying", "that says", "title", "text", "caption"));
            if (text == null || text.isBlank()) text = "New text";
            actions.add(AssistAction.addText(text, 0, 4));
            return reply(actions, "Added a text clip: “" + text + "”.");
        }

        // ---- Delete a track ----
        if (cmd.matches(".*\\b(delete|remove)\\b.*\\btrack\\b.*")) {
            TrackType type = cmd.contains("audio") ? TrackType.AUDIO : cmd.contains("text") ? TrackType.TEXT : TrackType.VIDEO;
            Track t = tl.getTracks().stream().filter(x -> x.getType() == type).findFirst().orElse(null);
            if (t == null) return reply(actions, "There's no " + type.name().toLowerCase() + " track to remove.");
            actions.add(AssistAction.removeTrack(t.getId()));
            return reply(actions, "Removed the " + type.name().toLowerCase() + " track.");
        }

        // ---- Delete a clip / scene ----
        if (cmd.matches(".*\\b(delete|remove|cut|drop)\\b.*")) {
            // Which track family?
            if (cmd.contains("text") || cmd.contains("title") || cmd.contains("caption")) {
                List<Clip> texts = clipsOfType(tl, TrackType.TEXT);
                if (texts.isEmpty()) return reply(actions, "There's no text clip to remove.");
                for (Clip c : texts) actions.add(AssistAction.deleteClip(c.getId()));
                return reply(actions, "Removed the text clip" + (texts.size() > 1 ? "s." : "."));
            }
            List<Clip> clips = clipsOfType(tl, TrackType.VIDEO);
            if (clips.isEmpty()) return reply(actions, "There are no video clips to delete.");
            Clip target = resolveOrdinal(cmd, clips);
            if (target == null && clips.size() == 1) target = clips.get(0);
            if (cmd.contains("last")) target = clips.get(clips.size() - 1);
            else if (cmd.contains("first")) target = clips.get(0);
            if (target == null) {
                return reply(actions, "Which clip? Try “delete the last clip” or “delete clip 2” (there are " + clips.size() + ").");
            }
            actions.add(AssistAction.deleteClip(target.getId()));
            int idx = clips.indexOf(target) + 1;
            return reply(actions, "Deleted clip " + idx + " (" + fmt(target.getDuration()) + ").");
        }

        return reply(actions,
                "I can delete scenes, mute/adjust audio, split clips, add text, and clear the timeline. "
                        + "Try: “delete the last clip”, “mute the audio”, “set volume to 50%”, or “add a title that says Summer 2026”.");
    }

    // ---- helpers ----

    private AssistResponse reply(List<AssistAction> actions, String msg) {
        return new AssistResponse(msg, actions, "rules");
    }

    private boolean audioMentioned(String cmd) {
        return cmd.contains("audio") || cmd.contains("music") || cmd.contains("sound")
                || cmd.contains("voiceover") || cmd.contains("voice over") || cmd.contains("background");
    }

    private List<Track> audioTracks(Timeline tl) {
        return tl.getTracks().stream().filter(t -> t.getType() == TrackType.AUDIO).toList();
    }

    private List<Clip> clipsOfType(Timeline tl, TrackType type) {
        List<Clip> out = new ArrayList<>();
        for (Track t : tl.getTracks()) {
            if (t.getType() == type) out.addAll(t.getClips());
        }
        out.sort(Comparator.comparingDouble(Clip::getStart));
        return out;
    }

    private Clip clipAt(Timeline tl, double time) {
        for (Track t : tl.getTracks()) {
            if (t.getType() != TrackType.VIDEO) continue;
            for (Clip c : t.getClips()) {
                if ((c.getType() == ClipType.VIDEO || c.getType() == ClipType.IMAGE)
                        && time > c.getStart() + 0.05 && time < c.getStart() + c.getDuration() - 0.05) {
                    return c;
                }
            }
        }
        return null;
    }

    private Clip resolveOrdinal(String cmd, List<Clip> clips) {
        for (Map.Entry<String, Integer> e : ORDINALS.entrySet()) {
            if (cmd.matches(".*\\b" + Pattern.quote(e.getKey()) + "\\b.*")) {
                int i = e.getValue() - 1;
                if (i >= 0 && i < clips.size()) return clips.get(i);
            }
        }
        Matcher m = Pattern.compile("\\b(?:clip|scene)\\s*#?\\s*(\\d{1,2})\\b").matcher(cmd);
        if (m.find()) {
            int i = Integer.parseInt(m.group(1)) - 1;
            if (i >= 0 && i < clips.size()) return clips.get(i);
        }
        return null;
    }

    private String extractQuoted(String raw) {
        Matcher m = Pattern.compile("[\"“”']([^\"“”']{1,80})[\"“”']").matcher(raw);
        return m.find() ? m.group(1).trim() : null;
    }

    private String afterKeyword(String raw, List<String> keys) {
        String lower = raw.toLowerCase();
        for (String k : keys) {
            int i = lower.indexOf(k);
            if (i >= 0) {
                String rest = raw.substring(i + k.length()).trim();
                rest = rest.replaceAll("^[:\\-\"“”']+", "").trim();
                if (!rest.isBlank()) return rest;
            }
        }
        return null;
    }

    private static String fmt(double sec) {
        int m = (int) (sec / 60);
        int s = (int) Math.round(sec % 60);
        return String.format("%d:%02d", m, s);
    }

    private static String fmtNum(double v) {
        return v == Math.rint(v) ? String.valueOf((long) v) : String.valueOf(v);
    }

    private static final java.util.Set<String> STOCK_STOPWORDS = java.util.Set.of(
            "search", "for", "a", "an", "some", "find", "get", "add", "from", "media", "and", "it",
            "first", "on", "the", "to", "of", "video", "videos", "clip", "clips", "footage", "photo",
            "photos", "image", "images", "picture", "pictures", "music", "song", "songs", "audio",
            "track", "stock", "beginning", "start", "intro", "please", "can", "you", "my", "timeline");

    /** Pull search keywords out of a stock request. Prefers quoted text. */
    private static String stockQuery(String raw, String cmd) {
        Matcher q = Pattern.compile("[\"“”']([^\"“”']{1,60})[\"“”']").matcher(raw);
        if (q.find()) return q.group(1).trim();
        StringBuilder sb = new StringBuilder();
        for (String w : cmd.replaceAll("[^a-z0-9 ]", " ").split("\\s+")) {
            if (w.isBlank() || STOCK_STOPWORDS.contains(w)) continue;
            if (sb.length() > 0) sb.append(' ');
            sb.append(w);
        }
        String s = sb.toString().trim();
        return s.isEmpty() ? "nature" : s;
    }

    private static String shapeColor(String cmd) {
        if (cmd.contains("red")) return "#ef4444";
        if (cmd.contains("green")) return "#22c55e";
        if (cmd.contains("blue")) return "#3b82f6";
        if (cmd.contains("yellow")) return "#f59e0b";
        if (cmd.contains("black")) return "#000000";
        if (cmd.contains("white")) return "#ffffff";
        if (cmd.contains("pink")) return "#e255a0";
        return "#7c5cfc";
    }
}
