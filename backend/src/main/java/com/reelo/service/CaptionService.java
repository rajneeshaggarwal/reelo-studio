package com.reelo.service;

import com.reelo.dto.CaptionSegment;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Auto-captions (speech-to-text). The transcription ENGINE is pluggable and is
 * intentionally left to be wired later: this service owns the full pipeline
 * (extract 16 kHz mono WAV via ffmpeg -> run the engine -> parse SRT into timed
 * segments) and is active only when a Whisper-style CLI is configured via
 * `app.captions.whisper-path` / WHISPER_PATH, or one is found on PATH.
 *
 * The engine contract: a CLI that takes a WAV and writes an .srt next to a given
 * output prefix — both whisper.cpp's `whisper-cli`/`main` and OpenAI's `whisper`
 * fit. Swap in a cloud STT later by replacing {@link #runEngine}; the rest of the
 * pipeline (and the whole frontend) stays the same.
 */
@Service
public class CaptionService {

    private static final Logger log = LoggerFactory.getLogger(CaptionService.class);

    private final FfmpegService ffmpeg;

    @Value("${app.captions.whisper-path:${WHISPER_PATH:}}")
    private String whisperPath;

    @Value("${app.captions.whisper-model:base}")
    private String whisperModel;

    public CaptionService(FfmpegService ffmpeg) {
        this.ffmpeg = ffmpeg;
    }

    /** The configured/auto-detected engine binary, or null if none is available. */
    private String engineBinary() {
        if (whisperPath != null && !whisperPath.isBlank() && Files.exists(Path.of(whisperPath))) {
            return whisperPath;
        }
        for (String cand : List.of("whisper-cli", "whisper")) {
            String found = which(cand);
            if (found != null) return found;
        }
        return null;
    }

    public boolean isConfigured() {
        return engineBinary() != null;
    }

    public String engineName() {
        String bin = engineBinary();
        return bin == null ? null : Path.of(bin).getFileName().toString();
    }

    /**
     * Transcribe a media file into timed caption segments. Throws
     * IllegalStateException when no engine is configured so the controller can
     * surface a clean "not configured" state to the UI.
     */
    public List<CaptionSegment> transcribe(Path media) throws Exception {
        String engine = engineBinary();
        if (engine == null) {
            throw new IllegalStateException("No speech-to-text engine is configured.");
        }
        Path work = Files.createTempDirectory("reelo-cap-");
        Path wav = work.resolve("audio.wav");
        Path outPrefix = work.resolve("out");
        try {
            // 16 kHz mono PCM WAV — the input every Whisper variant expects.
            ffmpeg.run(List.of(ffmpeg.ffmpegPath(), "-y", "-i", media.toString(),
                    "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", wav.toString()), null);
            if (!Files.exists(wav) || Files.size(wav) == 0) {
                throw new IllegalStateException("Could not extract audio to transcribe.");
            }
            runEngine(engine, wav, outPrefix);
            Path srt = findSrt(work, outPrefix);
            if (srt == null) {
                throw new IllegalStateException("Transcription produced no captions.");
            }
            return parseSrt(Files.readString(srt, StandardCharsets.UTF_8));
        } finally {
            deleteTree(work);
        }
    }

    /** Run the Whisper-style CLI. whisper.cpp and openai-whisper share enough flags. */
    private void runEngine(String engine, Path wav, Path outPrefix) throws Exception {
        String name = Path.of(engine).getFileName().toString();
        List<String> cmd = new ArrayList<>();
        cmd.add(engine);
        if (name.contains("cli") || name.equals("main")) {
            // whisper.cpp: -m <model.bin> -f <wav> -osrt -of <prefix>
            cmd.add("-m");
            cmd.add(whisperModel);
            cmd.add("-f");
            cmd.add(wav.toString());
            cmd.add("-osrt");
            cmd.add("-of");
            cmd.add(outPrefix.toString());
        } else {
            // openai-whisper: <wav> --model base --output_format srt --output_dir <dir>
            cmd.add(wav.toString());
            cmd.add("--model");
            cmd.add(whisperModel);
            cmd.add("--output_format");
            cmd.add("srt");
            cmd.add("--output_dir");
            cmd.add(outPrefix.getParent().toString());
        }
        FfmpegService.ProcessResult r = ffmpeg.run(cmd, null);
        if (r.exitCode() != 0) {
            log.warn("caption engine exit {}: {}", r.exitCode(), tail(r.stderr(), 300));
            throw new IllegalStateException("Transcription engine failed (exit " + r.exitCode() + ").");
        }
    }

    private Path findSrt(Path dir, Path outPrefix) throws Exception {
        Path direct = Path.of(outPrefix + ".srt");
        if (Files.exists(direct)) return direct;
        try (var s = Files.list(dir)) {
            return s.filter(p -> p.toString().endsWith(".srt")).findFirst().orElse(null);
        }
    }

    /** Parse SRT cues into segments. */
    static List<CaptionSegment> parseSrt(String srt) {
        List<CaptionSegment> out = new ArrayList<>();
        Pattern time = Pattern.compile(
                "(\\d{2}):(\\d{2}):(\\d{2})[,.](\\d{3})\\s*-->\\s*(\\d{2}):(\\d{2}):(\\d{2})[,.](\\d{3})");
        String[] blocks = srt.replace("\r\n", "\n").split("\n\n+");
        for (String block : blocks) {
            Matcher m = time.matcher(block);
            if (!m.find()) continue;
            double start = hms(m.group(1), m.group(2), m.group(3), m.group(4));
            double end = hms(m.group(5), m.group(6), m.group(7), m.group(8));
            String text = block.substring(m.end()).strip()
                    .replaceAll("\\n+", " ").strip();
            if (!text.isEmpty()) out.add(new CaptionSegment(start, end, text));
        }
        return out;
    }

    private static double hms(String h, String m, String s, String ms) {
        return Integer.parseInt(h) * 3600.0 + Integer.parseInt(m) * 60.0
                + Integer.parseInt(s) + Integer.parseInt(ms) / 1000.0;
    }

    private static String which(String bin) {
        try {
            Process p = new ProcessBuilder("/usr/bin/which", bin).redirectErrorStream(true).start();
            String out = new String(p.getInputStream().readAllBytes(), StandardCharsets.UTF_8).strip();
            return (p.waitFor() == 0 && !out.isBlank()) ? out : null;
        } catch (Exception e) {
            return null;
        }
    }

    private static String tail(String s, int n) {
        if (s == null) return "";
        return s.length() <= n ? s : s.substring(s.length() - n);
    }

    private static void deleteTree(Path dir) {
        try (var s = Files.walk(dir)) {
            s.sorted((a, b) -> b.getNameCount() - a.getNameCount())
                    .forEach(p -> { try { Files.deleteIfExists(p); } catch (Exception ignored) { } });
        } catch (Exception ignored) {
        }
    }
}
