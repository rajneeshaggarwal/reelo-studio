package com.reelo.service;

import com.reelo.model.MediaAsset;
import com.reelo.model.MediaType;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.time.Duration;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Generates a short, human-readable content label for a VIDEO asset (e.g.
 * "Bowling alley", "Friends on couch") by sending the asset's thumbnail frame to
 * the Anthropic vision model. Cached per asset. Degrades gracefully to null when no
 * credential is configured or the call fails — the timeline then shows the duration.
 */
@Service
public class VisionLabelService {

    private static final Logger log = LoggerFactory.getLogger(VisionLabelService.class);
    private static final String ENDPOINT = "https://api.anthropic.com/v1/messages";
    private static final String PROMPT =
            "Give a short 2-4 word title describing what is shown in this video frame, "
            + "like a scene label an editor would use (e.g. \"Bowling alley\", \"Friends on couch\", "
            + "\"City street\"). Reply with ONLY the label — no quotes, no punctuation, no explanation.";

    private final ObjectMapper mapper;
    private final SettingsService settings;
    private final MediaService media;
    private final StorageService storage;
    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(15)).sslContext(SystemTls.sslContext()).build();
    /** assetId -> label, "" = computed-but-none (ConcurrentHashMap disallows null). */
    private final Map<String, String> cache = new ConcurrentHashMap<>();

    @Value("${app.anthropic.api-key:${ANTHROPIC_API_KEY:}}")
    private String configKey;

    @Value("${app.anthropic.vision-model:claude-haiku-4-5-20251001}")
    private String model;

    public VisionLabelService(ObjectMapper mapper, SettingsService settings,
                              MediaService media, StorageService storage) {
        this.mapper = mapper;
        this.settings = settings;
        this.media = media;
        this.storage = storage;
    }

    private SettingsService.Credential credential() {
        return settings.credential("anthropic").orElseGet(() ->
                (configKey != null && !configKey.isBlank())
                        ? new SettingsService.Credential("key", configKey)
                        : null);
    }

    public boolean isConfigured() {
        return credential() != null;
    }

    /** Short content label for a VIDEO asset (from its thumbnail); null if unavailable. */
    public String label(String assetId) {
        try {
            MediaAsset asset = media.get(assetId);
            if (asset == null || asset.getType() != MediaType.VIDEO
                    || asset.getThumbnailFilename() == null) {
                return null;
            }
            SettingsService.Credential cred = credential();
            if (cred == null) return null;
            String v = cache.computeIfAbsent(assetId, k -> {
                String r = compute(asset, cred);
                return r == null ? "" : r;
            });
            return v.isBlank() ? null : v;
        } catch (Exception e) {
            log.warn("vision label lookup failed for {}: {}", assetId, e.getMessage());
            return null;
        }
    }

    private String compute(MediaAsset asset, SettingsService.Credential cred) {
        try {
            byte[] img = Files.readAllBytes(storage.thumbnailPath(asset.getThumbnailFilename()));
            String b64 = Base64.getEncoder().encodeToString(img);
            Map<String, Object> imageBlock = Map.of(
                    "type", "image",
                    "source", Map.of("type", "base64", "media_type", "image/jpeg", "data", b64));
            Map<String, Object> textBlock = Map.of("type", "text", "text", PROMPT);
            Map<String, Object> body = Map.of(
                    "model", model,
                    "max_tokens", 24,
                    "messages", List.of(Map.of("role", "user",
                            "content", List.of(imageBlock, textBlock))));

            HttpRequest.Builder reqB = HttpRequest.newBuilder(URI.create(ENDPOINT))
                    .timeout(Duration.ofSeconds(30))
                    .header("content-type", "application/json")
                    .header("anthropic-version", "2023-06-01");
            applyAuth(reqB, cred);

            HttpResponse<String> resp = http.send(
                    reqB.POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(body))).build(),
                    HttpResponse.BodyHandlers.ofString());
            if (resp.statusCode() / 100 != 2) {
                log.warn("vision label API {}: {}", resp.statusCode(), resp.body());
                return null;
            }
            JsonNode content = mapper.readTree(resp.body()).path("content");
            String text = (content.isArray() && content.size() > 0)
                    ? content.get(0).path("text").asText("") : "";
            text = text.trim().replaceAll("^[\"']+|[\"'.]+$", "").trim();
            if (text.length() > 40) text = text.substring(0, 40).trim();
            return text.isBlank() ? null : text;
        } catch (Exception e) {
            log.warn("vision label generation failed: {}", e.getMessage());
            return null;
        }
    }

    /** Same auth-header selection as ClaudePlanner (API key vs OAuth token). */
    private void applyAuth(HttpRequest.Builder reqB, SettingsService.Credential cred) {
        String token = cred.value();
        boolean bearer;
        if (token.startsWith("sk-ant-api")) bearer = false;
        else if (token.startsWith("sk-ant-oat")) bearer = true;
        else bearer = "account".equals(cred.mode());
        if (bearer) {
            reqB.header("authorization", "Bearer " + token)
                    .header("anthropic-beta", "oauth-2025-04-20");
        } else {
            reqB.header("x-api-key", token);
        }
    }
}
