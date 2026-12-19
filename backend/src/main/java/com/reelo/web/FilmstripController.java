package com.reelo.web;

import com.reelo.model.MediaAsset;
import com.reelo.model.MediaType;
import com.reelo.service.FfmpegService;
import com.reelo.service.MediaService;
import com.reelo.service.StorageService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * A horizontal filmstrip sheet ({@code count} evenly-spaced frames tiled into one
 * row) for drawing multiple frames on a video timeline clip. Generated on demand
 * with ffmpeg, written to the thumbnails dir, cached per asset+count.
 */
@RestController
@RequestMapping("/api")
public class FilmstripController {

    private final MediaService media;
    private final StorageService storage;
    private final FfmpegService ffmpeg;
    /** key = "assetId:count" → stored sheet filename, or "" if generation failed. */
    private final Map<String, String> cache = new ConcurrentHashMap<>();

    public FilmstripController(MediaService media, StorageService storage, FfmpegService ffmpeg) {
        this.media = media;
        this.storage = storage;
        this.ffmpeg = ffmpeg;
    }

    @GetMapping("/media/{id}/filmstrip")
    public Map<String, Object> filmstrip(@PathVariable String id,
                                         @RequestParam(name = "count", defaultValue = "10") int count) {
        int n = Math.min(24, Math.max(4, count));
        Map<String, Object> empty = new HashMap<>();
        empty.put("url", null);
        empty.put("count", 0);

        MediaAsset asset = media.get(id);
        if (asset.getStoredFilename() == null || asset.getType() != MediaType.VIDEO) {
            return empty;
        }

        String name = cache.computeIfAbsent(id + ":" + n, k -> {
            String fn = "strip-" + id + "-" + n + ".jpg";
            Path target = storage.thumbnailPath(fn);
            if (Files.exists(target)) return fn;
            boolean ok = ffmpeg.filmstrip(
                    storage.mediaPath(asset.getStoredFilename()), target, n, 160, asset.getDurationSec());
            return ok ? fn : "";
        });

        if (name.isEmpty()) return empty;
        Map<String, Object> out = new HashMap<>();
        out.put("url", "/files/thumbnails/" + name);
        out.put("count", n);
        return out;
    }
}
