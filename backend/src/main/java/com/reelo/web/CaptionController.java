package com.reelo.web;

import com.reelo.dto.CaptionSegment;
import com.reelo.model.MediaAsset;
import com.reelo.service.CaptionService;
import com.reelo.service.MediaService;
import com.reelo.service.StorageService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/** Auto-caption (speech-to-text) endpoints. */
@RestController
@RequestMapping("/api")
public class CaptionController {

    private final CaptionService captions;
    private final MediaService media;
    private final StorageService storage;

    public CaptionController(CaptionService captions, MediaService media, StorageService storage) {
        this.captions = captions;
        this.media = media;
        this.storage = storage;
    }

    @GetMapping("/captions/status")
    public CaptionStatus status() {
        return new CaptionStatus(captions.isConfigured(), captions.engineName());
    }

    @PostMapping("/projects/{id}/captions")
    public CaptionResponse generate(@PathVariable String id, @RequestBody CaptionRequest body) {
        if (!captions.isConfigured()) {
            return new CaptionResponse(false, null, List.of(),
                    "No speech-to-text engine is configured. Set app.captions.whisper-path "
                            + "(or put whisper-cli / whisper on PATH) to enable auto-captions.");
        }
        if (body == null || body.assetId() == null || body.assetId().isBlank()) {
            return new CaptionResponse(true, captions.engineName(), List.of(),
                    "Pick a clip with audio to caption.");
        }
        MediaAsset asset = media.get(body.assetId());
        if (asset.getStoredFilename() == null) {
            return new CaptionResponse(true, captions.engineName(), List.of(), "That clip has no media file.");
        }
        try {
            List<CaptionSegment> segs = captions.transcribe(storage.mediaPath(asset.getStoredFilename()));
            return new CaptionResponse(true, captions.engineName(), segs,
                    segs.isEmpty() ? "No speech detected." : null);
        } catch (RuntimeException e) {
            return new CaptionResponse(true, captions.engineName(), List.of(), e.getMessage());
        } catch (Exception e) {
            return new CaptionResponse(true, captions.engineName(), List.of(),
                    "Transcription failed: " + e.getMessage());
        }
    }

    public record CaptionStatus(boolean available, String engine) {
    }

    public record CaptionRequest(String assetId) {
    }

    public record CaptionResponse(boolean available, String engine, List<CaptionSegment> segments,
                                  String message) {
    }
}
