package com.reelo.web;

import com.reelo.model.MediaAsset;
import com.reelo.service.FfmpegService;
import com.reelo.service.MediaService;
import com.reelo.service.StorageService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** Audio waveform peaks for drawing on timeline clips. Cached per asset+resolution. */
@RestController
@RequestMapping("/api")
public class WaveformController {

    private final MediaService media;
    private final StorageService storage;
    private final FfmpegService ffmpeg;
    private final Map<String, float[]> cache = new ConcurrentHashMap<>();

    public WaveformController(MediaService media, StorageService storage, FfmpegService ffmpeg) {
        this.media = media;
        this.storage = storage;
        this.ffmpeg = ffmpeg;
    }

    @GetMapping("/media/{id}/waveform")
    public Map<String, Object> waveform(@PathVariable String id,
                                        @RequestParam(name = "buckets", defaultValue = "400") int buckets) {
        int n = Math.min(2000, Math.max(20, buckets));
        MediaAsset asset = media.get(id);
        if (asset.getStoredFilename() == null) {
            return Map.of("peaks", new float[0]);
        }
        float[] peaks = cache.computeIfAbsent(id + ":" + n,
                k -> ffmpeg.audioPeaks(storage.mediaPath(asset.getStoredFilename()), n));
        return Map.of("peaks", peaks);
    }
}
