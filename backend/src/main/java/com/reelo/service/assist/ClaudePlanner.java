package com.reelo.service.assist;

import com.reelo.dto.AssistAction;
import com.reelo.dto.AssistRequest;
import com.reelo.dto.AssistResponse;
import com.reelo.model.timeline.Clip;
import com.reelo.model.timeline.ClipType;
import com.reelo.model.timeline.Timeline;
import com.reelo.model.timeline.Track;
import com.reelo.service.SettingsService;
import com.reelo.service.SystemTls;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Uses the Anthropic Messages API (model claude-opus-4-8) to translate a command
 * into the same structured action plan the rule engine produces. Active only when
 * an API key is configured; raw HTTP keeps the running service dependency-free.
 */
@Component
public class ClaudePlanner implements AssistPlanner {

    private static final Logger log = LoggerFactory.getLogger(ClaudePlanner.class);
    private static final String ENDPOINT = "https://api.anthropic.com/v1/messages";

    private final ObjectMapper mapper;
    private final SettingsService settings;
    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10)).sslContext(SystemTls.sslContext()).build();

    @Value("${app.anthropic.api-key:${ANTHROPIC_API_KEY:}}")
    private String configKey;

    @Value("${app.anthropic.model:claude-opus-4-8}")
    private String model;

    public ClaudePlanner(ObjectMapper mapper, SettingsService settings) {
        this.mapper = mapper;
        this.settings = settings;
    }

    /** UI-set credential (account OAuth or key) takes precedence over the config/env key. */
    private SettingsService.Credential credential() {
        return settings.credential("anthropic").orElseGet(() ->
                (configKey != null && !configKey.isBlank())
                        ? new SettingsService.Credential("key", configKey)
                        : null);
    }

    public boolean isConfigured() {
        return credential() != null;
    }

    /**
     * A slim timeline representation for the prompt: only the fields the model needs
     * to resolve references and target clips (id/type/start/duration, plus text for
     * TEXT clips), dropping the verbose effect/transition/pip fields. Caps the clip
     * count so a very long timeline can't blow up token usage.
     */
    private String compactTimeline(Timeline tl) {
        try {
            List<Map<String, Object>> tracks = new ArrayList<>();
            int total = 0;
            final int CAP = 80;
            boolean truncated = false;
            if (tl != null && tl.getTracks() != null) {
                for (Track t : tl.getTracks()) {
                    List<Map<String, Object>> clips = new ArrayList<>();
                    if (t.getClips() != null) {
                        for (Clip c : t.getClips()) {
                            if (total >= CAP) { truncated = true; break; }
                            total++;
                            Map<String, Object> m = new LinkedHashMap<>();
                            m.put("id", c.getId());
                            m.put("type", c.getType());
                            m.put("start", round(c.getStart()));
                            m.put("duration", round(c.getDuration()));
                            if (c.getType() == ClipType.TEXT && c.getText() != null) m.put("text", c.getText());
                            clips.add(m);
                        }
                    }
                    Map<String, Object> tm = new LinkedHashMap<>();
                    tm.put("id", t.getId());
                    tm.put("type", t.getType());
                    tm.put("clips", clips);
                    tracks.add(tm);
                }
            }
            Map<String, Object> root = new LinkedHashMap<>();
            root.put("tracks", tracks);
            if (truncated) root.put("note", "truncated to first " + CAP + " clips");
            return mapper.writeValueAsString(root);
        } catch (Exception e) {
            return "{\"tracks\":[]}";
        }
    }

    private static double round(double v) {
        return Math.round(v * 1000.0) / 1000.0;
    }

    /** Choose the auth header by token type so an API key pasted into the "account"
     *  field (or vice-versa) still authenticates correctly. */
    private void applyAuth(HttpRequest.Builder reqB, SettingsService.Credential cred) {
        String token = cred.value();
        boolean bearer;
        if (token.startsWith("sk-ant-api")) {
            bearer = false; // console API key → x-api-key
        } else if (token.startsWith("sk-ant-oat")) {
            bearer = true; // OAuth / subscription token → Bearer
        } else {
            bearer = "account".equals(cred.mode());
        }
        if (bearer) {
            reqB.header("authorization", "Bearer " + token)
                    .header("anthropic-beta", "oauth-2025-04-20");
        } else {
            reqB.header("x-api-key", token);
        }
    }

    /**
     * Live-check the stored credential with a minimal request. Returns null when it
     * works, otherwise a short human-readable reason — used by Settings so a bad
     * key/token is caught at connect time instead of failing silently on first use.
     */
    public String verify() {
        SettingsService.Credential cred = credential();
        if (cred == null) return "No credential configured.";
        String v = cred.value();
        if (!v.startsWith("sk-ant-")) {
            return "That doesn't look like an Anthropic credential — expected it to start with "
                    + "\"sk-ant-api\" (API key) or \"sk-ant-oat\" (account token).";
        }
        try {
            Map<String, Object> body = Map.of(
                    "model", model, "max_tokens", 1,
                    "messages", List.of(Map.of("role", "user", "content", "hi")));
            HttpRequest.Builder reqB = HttpRequest.newBuilder(URI.create(ENDPOINT))
                    .timeout(Duration.ofSeconds(20))
                    .header("content-type", "application/json")
                    .header("anthropic-version", "2023-06-01");
            applyAuth(reqB, cred);
            HttpResponse<String> resp = http.send(
                    reqB.POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(body))).build(),
                    HttpResponse.BodyHandlers.ofString());
            if (resp.statusCode() / 100 == 2) return null;
            if (resp.statusCode() == 401 || resp.statusCode() == 403) {
                return "Anthropic rejected the credential (auth error). Check it's a current, valid key/token.";
            }
            return "Anthropic returned HTTP " + resp.statusCode() + ".";
        } catch (Exception e) {
            return "Could not reach Anthropic: " + e.getMessage();
        }
    }

    @Override
    public AssistResponse plan(AssistRequest req) {
        try {
            String system = SYSTEM_PROMPT;
            String selected = req.selectedIds().isEmpty() ? "(none)" : String.join(", ", req.selectedIds());
            String userContent = "Current playhead time: " + req.time() + "s\n"
                    + "Selected clip id(s): " + selected + "  (use these for \"this/selected clip\", "
                    + "or target \"selected\" in setProperty)\n"
                    + "Timeline (compact):\n" + compactTimeline(req.timeline()) + "\n\n"
                    + "Command: " + req.command();

            // Prior chat turns give the model context for follow-ups ("a bit more").
            List<Map<String, Object>> messages = new ArrayList<>();
            for (AssistRequest.Turn t : req.history()) {
                String role = "assistant".equals(t.role()) ? "assistant" : "user";
                if (t.text() != null && !t.text().isBlank()) {
                    messages.add(Map.of("role", role, "content", t.text()));
                }
            }
            messages.add(Map.of("role", "user", "content", userContent));

            Map<String, Object> body = Map.of(
                    "model", model,
                    "max_tokens", 1024,
                    "system", system,
                    "messages", messages);

            SettingsService.Credential cred = credential();
            String token = cred.value();
            // Pick the auth header by token type so an API key pasted into the
            // "account" field (or vice-versa) still authenticates correctly.
            HttpRequest.Builder reqB = HttpRequest.newBuilder(URI.create(ENDPOINT))
                    .timeout(Duration.ofSeconds(40))
                    .header("content-type", "application/json")
                    .header("anthropic-version", "2023-06-01");
            applyAuth(reqB, cred);
            HttpRequest httpReq = reqB
                    .POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(body)))
                    .build();

            HttpResponse<String> resp = http.send(httpReq, HttpResponse.BodyHandlers.ofString());
            if (resp.statusCode() / 100 != 2) {
                throw new IllegalStateException("Anthropic API " + resp.statusCode() + ": " + resp.body());
            }

            JsonNode root = mapper.readTree(resp.body());
            String text = "";
            for (JsonNode block : root.path("content")) {
                if ("text".equals(block.path("type").asText())) {
                    text = block.path("text").asText();
                    break;
                }
            }
            JsonNode plan = mapper.readTree(stripFences(text));

            List<AssistAction> actions = new ArrayList<>();
            for (JsonNode a : plan.path("actions")) {
                actions.add(mapper.treeToValue(a, AssistAction.class));
            }
            String reply = plan.path("reply").asText("Done.");
            return new AssistResponse(reply, actions, "claude");
        } catch (Exception e) {
            log.warn("Claude planner failed, falling back to rules: {}", e.getMessage());
            throw new RuntimeException(e);
        }
    }

    private static String stripFences(String t) {
        String s = t.trim();
        if (s.startsWith("```")) {
            s = s.replaceAll("^```[a-zA-Z]*\\n?", "").replaceAll("```\\s*$", "");
        }
        int i = s.indexOf('{');
        int j = s.lastIndexOf('}');
        return (i >= 0 && j > i) ? s.substring(i, j + 1) : s;
    }

    private static final String SYSTEM_PROMPT = """
            You are the edit-command engine for a video editor. The user types a natural-language
            command. You are given the current Timeline JSON (tracks -> clips, each with an id, type,
            start, duration, volume) and the playhead time. Decide the user's intent and return ONLY a
            JSON object (no prose, no code fences) of the form:
            {"reply": "<short friendly confirmation>", "actions": [ <action>, ... ]}

            Each action is one of (use the real ids from the timeline):
            {"type":"deleteClip","clipId":"..."}
            {"type":"setTrackVolume","trackId":"...","volume":0.0}   // 0=mute, 1=full
            {"type":"setClipVolume","clipId":"...","volume":0.5}
            {"type":"splitClip","clipId":"...","atSec":12.5}
            {"type":"addText","text":"Hello","start":0,"duration":4}   // a prominent title
            {"type":"addVoiceover","text":"Narration to speak"}
            {"type":"removeTrack","trackId":"..."}
            {"type":"addStockMedia","text":"<search query>","stringValue":"video|image|audio","target":"first|append"}  // searches Pexels/Jamendo & adds the top hit
            {"type":"addShape","stringValue":"rectangle|ellipse|line|tint","text":"#RRGGBB"}
            {"type":"applyTemplate","stringValue":"intro-bold|promo-fast|quote-cards|montage-beat|slideshow|vlog-opener"}
            {"type":"setAspectRatio","stringValue":"16:9|9:16|1:1|4:5|21:9"}
            {"type":"generateCaptions"}   // auto-transcribe the audio into caption clips
            {"type":"duplicateClip","clipId":"..."}

            For ANY per-clip effect, use the generic tool:
            {"type":"setProperty","target":"<group>","property":"<name>","numberValue":n}
            {"type":"setProperty","target":"<group>","property":"<name>","stringValue":"s"}
            {"type":"setProperty","target":"<group>","property":"<name>","boolValue":true}
            target ∈ allVideo | allAudio | allMedia | all | firstVideo | lastVideo | videoAfterFirst | selected | <clipId>
            Use target "selected" (or the given selected clip id) when the user says "this clip" / "the selected clip".
            Supported properties and value ranges:
              brightness (-1..1, 0=normal), contrast (0..2, 1), saturation (0..3, 1; 0=black&white),
              gamma (0.1..3, 1), hue (-180..180 deg), rotation (deg), speed (0.25..4; 0.5=slow-mo, 2=2x),
              reverse (bool), denoise (bool, noise cleanup), removeBackground (bool, AI matting),
              chromaKey (bool, green screen), opacity (0..1),
              panZoom (string: zoomIn|zoomOut|panLeft|panRight|panUp|panDown),
              transitionType (string: fade|dissolve|wipeleft|slideleft|circleopen; use target videoAfterFirst).
            Examples: "make it black and white" -> setProperty allVideo saturation 0.
            "slow motion" -> setProperty allVideo speed 0.5. "add a crossfade" -> setProperty videoAfterFirst transitionType fade.
            "remove the background" -> setProperty allVideo removeBackground true.

            Resolve references like "the second clip" or "the last scene" to concrete clip ids using the
            VIDEO track's clips in start order; for whole-timeline effects prefer the target groups. If the
            command is unclear or impossible, return an empty actions array and explain in reply. Keep reply
            under 140 characters.
            """;
}
