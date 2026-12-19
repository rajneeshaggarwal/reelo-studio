package com.reelo.service;

import com.reelo.model.MediaAsset;
import com.reelo.model.MediaType;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Text-to-speech voiceover generation. Uses the macOS `say` command to synthesize
 * speech, converts it to AAC with ffmpeg, and imports the result as a project audio asset.
 */
@Service
public class TtsService {

    private static final Logger log = LoggerFactory.getLogger(TtsService.class);

    public record Voice(String id, String name, String lang) {
    }

    private final FfmpegService ffmpeg;
    private final MediaService media;

    @Value("${app.tts.say-path:say}")
    private String sayPath;

    public TtsService(FfmpegService ffmpeg, MediaService media) {
        this.ffmpeg = ffmpeg;
        this.media = media;
    }

    public boolean isAvailable() {
        try {
            Process p = new ProcessBuilder(sayPath, "-v", "?").redirectErrorStream(true).start();
            return p.waitFor(5, TimeUnit.SECONDS) && p.exitValue() == 0;
        } catch (Exception e) {
            return false;
        }
    }

    /** Synthesize `text` (optionally with a named voice) and import it as an audio asset. */
    public MediaAsset generate(String projectId, String text, String voice) throws Exception {
        if (text == null || text.isBlank()) {
            throw new IllegalArgumentException("Voiceover text is empty.");
        }
        if (!isAvailable()) {
            throw new IllegalStateException("Text-to-speech isn't available on this server "
                    + "(the macOS `say` command was not found).");
        }
        if (!ffmpeg.isAvailable()) {
            throw new IllegalStateException("ffmpeg is required to encode the voiceover.");
        }

        Path dir = Files.createTempDirectory("reelo-tts");
        try {
            Path txt = dir.resolve("text.txt");
            Files.writeString(txt, text);
            Path aiff = dir.resolve("voice.aiff");

            List<String> say = new ArrayList<>(List.of(sayPath, "-o", aiff.toString(), "-f", txt.toString()));
            if (voice != null && !voice.isBlank()) {
                say.add("-v");
                say.add(voice);
            }
            FfmpegService.ProcessResult sr = ffmpeg.run(say, null);
            if (sr.exitCode() != 0 || !Files.exists(aiff)) {
                throw new IllegalStateException("Speech synthesis failed: " + tail(sr.stderr()));
            }

            Path out = dir.resolve("voice.m4a");
            List<String> conv = List.of(ffmpeg.ffmpegPath(), "-y", "-i", aiff.toString(),
                    "-c:a", "aac", "-b:a", "160k", out.toString());
            FfmpegService.ProcessResult cr = ffmpeg.run(conv, null);
            if (cr.exitCode() != 0 || !Files.exists(out)) {
                throw new IllegalStateException("Could not encode the voiceover audio.");
            }

            MediaAsset asset = media.importFile(projectId, out, niceName(text), MediaType.AUDIO, "audio/mp4");
            log.info("Generated voiceover ({}s) for project {}", asset.getDurationSec(), projectId);
            return asset;
        } finally {
            // best-effort cleanup
            try (var s = Files.walk(dir)) {
                s.sorted((a, b) -> b.compareTo(a)).forEach(p -> p.toFile().delete());
            } catch (Exception ignored) {
            }
        }
    }

    /** List the installed system voices (name + language). */
    public List<Voice> voices() {
        List<Voice> out = new ArrayList<>();
        if (!isAvailable()) return out;
        try {
            Process p = new ProcessBuilder(sayPath, "-v", "?").start();
            Pattern line = Pattern.compile("^(.+?)\\s{2,}([a-zA-Z_\\-]+)\\s+#");
            try (BufferedReader r = new BufferedReader(new InputStreamReader(p.getInputStream(), StandardCharsets.UTF_8))) {
                String l;
                while ((l = r.readLine()) != null) {
                    Matcher m = line.matcher(l);
                    if (m.find()) {
                        String name = m.group(1).trim();
                        out.add(new Voice(name, name, m.group(2)));
                    }
                }
            }
            p.waitFor(5, TimeUnit.SECONDS);
        } catch (Exception e) {
            log.warn("Could not list voices: {}", e.getMessage());
        }
        return out;
    }

    private static String niceName(String text) {
        String t = text.replaceAll("\\s+", " ").trim();
        if (t.length() > 40) t = t.substring(0, 40) + "…";
        return "Voiceover — " + t + ".m4a";
    }

    private static String tail(String s) {
        if (s == null) return "";
        return s.length() <= 300 ? s : s.substring(s.length() - 300);
    }
}
