package com.reelo.web;

import com.reelo.dto.MediaAssetResponse;
import com.reelo.dto.StockItem;
import com.reelo.model.MediaType;
import com.reelo.service.MediaService;
import com.reelo.service.StockService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.io.IOException;
import java.net.URI;
import java.util.List;

/** Stock media search (Pexels) and import-into-project endpoints. */
@RestController
@RequestMapping("/api")
public class StockController {

    private final StockService stock;
    private final MediaService media;

    public StockController(StockService stock, MediaService media) {
        this.stock = stock;
        this.media = media;
    }

    @GetMapping("/stock/search")
    public StockSearchResponse search(
            @RequestParam(name = "q", required = false) String q,
            @RequestParam(name = "type", defaultValue = "video") String type,
            @RequestParam(name = "page", defaultValue = "1") int page) {
        boolean audio = "audio".equalsIgnoreCase(type);
        String provider = audio ? "jamendo" : "pexels";
        if (!stock.isConfigured(type)) {
            return new StockSearchResponse(false, provider, List.of(), audio
                    ? "Add a free Jamendo client id in Settings to search stock music."
                    : "Add a free Pexels API key in Settings to search millions of stock clips.");
        }
        try {
            return new StockSearchResponse(true, provider, stock.search(q, type, page), null);
        } catch (RuntimeException e) {
            return new StockSearchResponse(true, provider, List.of(), e.getMessage());
        }
    }

    @PostMapping("/projects/{id}/stock/import")
    public MediaAssetResponse importStock(@PathVariable String id, @RequestBody StockImportRequest body)
            throws IOException {
        String url = body.downloadUrl();
        if (url == null || !allowedHost(url)) {
            throw new IllegalArgumentException("Unsupported stock URL");
        }
        MediaType type;
        String ext;
        String label;
        if ("AUDIO".equalsIgnoreCase(body.type())) {
            type = MediaType.AUDIO; ext = ".mp3"; label = "Jamendo track ";
        } else if ("IMAGE".equalsIgnoreCase(body.type())) {
            type = MediaType.IMAGE; ext = ".jpg"; label = "Pexels photo ";
        } else {
            type = MediaType.VIDEO; ext = ".mp4"; label = "Pexels video ";
        }
        String name = body.originalName() != null && !body.originalName().isBlank()
                ? body.originalName()
                : label + (body.id() == null ? "" : body.id()) + ext;
        return MediaAssetResponse.from(media.importFromUrl(id, url, type, name));
    }

    /** SSRF guard: only let the server fetch from the stock providers' own hosts. */
    private static boolean allowedHost(String url) {
        try {
            String host = URI.create(url).getHost();
            if (host == null) return false;
            host = host.toLowerCase();
            return host.endsWith("pexels.com") || host.endsWith("vimeo.com")
                    || host.endsWith("jamendo.com");
        } catch (Exception e) {
            return false;
        }
    }

    public record StockSearchResponse(boolean available, String provider, List<StockItem> items,
                                      String message) {
    }

    public record StockImportRequest(String id, String type, String downloadUrl, String originalName) {
    }
}
