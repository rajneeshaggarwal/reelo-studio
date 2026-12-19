package com.reelo.service;

import com.reelo.dto.StockItem;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;

/**
 * Stock media search backed by the Pexels API (millions of free, attribution-not-
 * required photos and videos). Active when a Pexels key is configured — either via
 * the UI (Settings provider "pexels") or app.stock.pexels-key / PEXELS_API_KEY.
 * Raw HTTP + Jackson keeps the running service dependency-free, like ClaudePlanner.
 */
@Service
public class StockService {

    private static final Logger log = LoggerFactory.getLogger(StockService.class);
    private static final String PHOTO_ENDPOINT = "https://api.pexels.com/v1/search";
    private static final String VIDEO_ENDPOINT = "https://api.pexels.com/videos/search";
    private static final String JAMENDO_ENDPOINT = "https://api.jamendo.com/v3.0/tracks/";

    private final ObjectMapper mapper;
    private final SettingsService settings;
    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10)).sslContext(SystemTls.sslContext()).build();

    @Value("${app.stock.pexels-key:${PEXELS_API_KEY:}}")
    private String configKey;

    @Value("${app.stock.jamendo-key:${JAMENDO_CLIENT_ID:}}")
    private String jamendoConfigKey;

    public StockService(ObjectMapper mapper, SettingsService settings) {
        this.mapper = mapper;
        this.settings = settings;
    }

    /** Photos/videos use Pexels; audio uses Jamendo. UI-set keys beat config/env. */
    private String apiKey() {
        return settings.credential("pexels")
                .map(SettingsService.Credential::value)
                .filter(v -> !v.isBlank())
                .orElseGet(() -> (configKey != null && !configKey.isBlank()) ? configKey.trim() : null);
    }

    private String jamendoKey() {
        return settings.credential("jamendo")
                .map(SettingsService.Credential::value)
                .filter(v -> !v.isBlank())
                .orElseGet(() -> (jamendoConfigKey != null && !jamendoConfigKey.isBlank()) ? jamendoConfigKey.trim() : null);
    }

    /** Whether the provider backing the given media type is configured. */
    public boolean isConfigured(String type) {
        return "audio".equalsIgnoreCase(type) ? jamendoKey() != null : apiKey() != null;
    }

    /** type = "video", "image" or "audio". Returns up to ~24-30 results for the page. */
    public List<StockItem> search(String query, String type, int page) {
        String q = (query == null || query.isBlank()) ? "nature" : query.trim();
        int pg = Math.max(1, page);
        if ("audio".equalsIgnoreCase(type)) {
            return searchAudio(q, pg);
        }
        String key = apiKey();
        if (key == null) throw new IllegalStateException("Pexels API key not configured");
        boolean video = "video".equalsIgnoreCase(type);
        String endpoint = video ? VIDEO_ENDPOINT : PHOTO_ENDPOINT;
        int perPage = video ? 24 : 30;
        String url = endpoint + "?query=" + URLEncoder.encode(q, StandardCharsets.UTF_8)
                + "&per_page=" + perPage + "&page=" + pg;
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(url))
                    .timeout(Duration.ofSeconds(20))
                    .header("Authorization", key)
                    .GET().build();
            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() / 100 != 2) {
                throw new IllegalStateException("Pexels error: HTTP " + res.statusCode());
            }
            JsonNode root = mapper.readTree(res.body());
            return video ? parseVideos(root) : parsePhotos(root);
        } catch (IllegalStateException e) {
            throw e;
        } catch (Exception e) {
            log.warn("Pexels search failed: {}", e.getMessage());
            throw new IllegalStateException("Stock search failed: " + e.getMessage());
        }
    }

    /** Free music via the Jamendo API (Creative Commons; attribution appreciated). */
    private List<StockItem> searchAudio(String q, int page) {
        String key = jamendoKey();
        if (key == null) throw new IllegalStateException("Jamendo client id not configured");
        int limit = 24;
        int offset = (page - 1) * limit;
        String url = JAMENDO_ENDPOINT + "?client_id=" + URLEncoder.encode(key, StandardCharsets.UTF_8)
                + "&format=json&limit=" + limit + "&offset=" + offset
                + "&search=" + URLEncoder.encode(q, StandardCharsets.UTF_8)
                + "&audioformat=mp32&order=popularity_total";
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(url))
                    .timeout(Duration.ofSeconds(20)).GET().build();
            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() / 100 != 2) {
                throw new IllegalStateException("Jamendo error: HTTP " + res.statusCode());
            }
            JsonNode root = mapper.readTree(res.body());
            List<StockItem> out = new ArrayList<>();
            for (JsonNode tnode : root.path("results")) {
                String audio = tnode.path("audio").asText(null);
                if (audio == null || audio.isBlank()) continue;
                double dur = tnode.path("duration").asDouble(0);
                out.add(new StockItem(
                        String.valueOf(tnode.path("id").asText("")), "AUDIO",
                        tnode.path("image").asText(null), audio,
                        null, null, dur > 0 ? dur : null,
                        tnode.path("artist_name").asText(null), tnode.path("shareurl").asText(null)));
            }
            return out;
        } catch (IllegalStateException e) {
            throw e;
        } catch (Exception e) {
            log.warn("Jamendo search failed: {}", e.getMessage());
            throw new IllegalStateException("Stock audio search failed: " + e.getMessage());
        }
    }

    private List<StockItem> parsePhotos(JsonNode root) {
        List<StockItem> out = new ArrayList<>();
        for (JsonNode p : root.path("photos")) {
            JsonNode src = p.path("src");
            String thumb = firstNonBlank(src.path("medium").asText(null), src.path("small").asText(null));
            String dl = firstNonBlank(src.path("large2x").asText(null), src.path("large").asText(null),
                    src.path("original").asText(null));
            if (dl == null) continue;
            out.add(new StockItem(
                    String.valueOf(p.path("id").asLong()), "IMAGE", thumb, dl,
                    intOrNull(p, "width"), intOrNull(p, "height"), null,
                    p.path("photographer").asText(null), p.path("url").asText(null)));
        }
        return out;
    }

    private List<StockItem> parseVideos(JsonNode root) {
        List<StockItem> out = new ArrayList<>();
        for (JsonNode v : root.path("videos")) {
            String thumb = v.path("image").asText(null);
            // Pick a reasonable mp4: the largest file whose width is <= 1920.
            String bestLink = null;
            int bestW = -1;
            for (JsonNode f : v.path("video_files")) {
                String ftype = f.path("file_type").asText("");
                if (!ftype.contains("mp4")) continue;
                int w = f.path("width").asInt(0);
                if (w <= 1920 && w > bestW) {
                    bestW = w;
                    bestLink = f.path("link").asText(null);
                }
            }
            if (bestLink == null) { // fall back to the first mp4 of any size
                for (JsonNode f : v.path("video_files")) {
                    if (f.path("file_type").asText("").contains("mp4")) {
                        bestLink = f.path("link").asText(null);
                        break;
                    }
                }
            }
            if (bestLink == null) continue;
            double dur = v.path("duration").asDouble(0);
            out.add(new StockItem(
                    String.valueOf(v.path("id").asLong()), "VIDEO", thumb, bestLink,
                    intOrNull(v, "width"), intOrNull(v, "height"), dur > 0 ? dur : null,
                    v.path("user").path("name").asText(null), v.path("url").asText(null)));
        }
        return out;
    }

    private static Integer intOrNull(JsonNode n, String field) {
        JsonNode f = n.path(field);
        return f.isInt() || f.isLong() ? f.asInt() : null;
    }

    private static String firstNonBlank(String... vals) {
        for (String v : vals) if (v != null && !v.isBlank()) return v;
        return null;
    }
}
