package com.reelo.web;

import com.reelo.dto.MediaAssetResponse;
import com.reelo.dto.VoiceoverRequest;
import com.reelo.service.TtsService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api")
public class VoiceoverController {

    private final TtsService tts;

    public VoiceoverController(TtsService tts) {
        this.tts = tts;
    }

    /** Generate a spoken voiceover and return it as a project audio asset. */
    @PostMapping("/projects/{projectId}/voiceover")
    public MediaAssetResponse generate(@PathVariable String projectId,
                                       @RequestBody VoiceoverRequest req) throws Exception {
        return MediaAssetResponse.from(tts.generate(projectId, req.text(), req.voice()));
    }

    /** Available TTS voices + whether TTS is supported on this server. */
    @GetMapping("/tts/voices")
    public VoicesResponse voices() {
        return new VoicesResponse(tts.isAvailable(), tts.voices());
    }

    public record VoicesResponse(boolean available, List<TtsService.Voice> voices) {
    }
}
