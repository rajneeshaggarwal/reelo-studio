package com.reelo.service;

import com.reelo.config.FfmpegProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;

/**
 * Thin wrapper around the ffmpeg / ffprobe binaries. All methods degrade
 * gracefully (log + return defaults) when the binaries are not installed,
 * so the rest of the app keeps working.
 */
@Service
public class FfmpegService {

    private static final Logger log = LoggerFactory.getLogger(FfmpegService.class);

    private final FfmpegProperties props;
    private final Boolean available;
    private final java.util.Set<String> filters;

    public FfmpegService(FfmpegProperties props) {
        this.props = props;
        this.available = detect();
        this.filters = available ? loadFilters() : java.util.Set.of();
        if (!available) {
            log.warn("ffmpeg/ffprobe not found on PATH (configured: {}, {}). "
                    + "Media probing/thumbnails/exports will be stubbed. "
                    + "Install with `brew install ffmpeg` and restart.",
                    props.getFfmpegPath(), props.getFfprobePath());
        }
    }

    public boolean isAvailable() {
        return available;
    }

    /** Whether a named ffmpeg filter (e.g. "drawtext") is compiled into this build. */
    public boolean hasFilter(String name) {
        return filters.contains(name);
    }

    private java.util.Set<String> loadFilters() {
        try {
            Process p = new ProcessBuilder(props.getFfmpegPath(), "-hide_banner", "-filters")
                    .redirectErrorStream(true).start();
            java.util.Set<String> found = new java.util.HashSet<>();
            try (BufferedReader r = new BufferedReader(new InputStreamReader(p.getInputStream(), StandardCharsets.UTF_8))) {
                String line;
                while ((line = r.readLine()) != null) {
                    // format: " ... name  in->out  description"
                    String[] parts = line.trim().split("\\s+");
                    if (parts.length >= 2) found.add(parts[1]);
                }
            }
            p.waitFor(5, TimeUnit.SECONDS);
            return found;
        } catch (Exception e) {
            return java.util.Set.of();
        }
    }

    private boolean detect() {
        try {
            Process p = new ProcessBuilder(props.getFfmpegPath(), "-version")
                    .redirectErrorStream(true).start();
            boolean finished = p.waitFor(5, TimeUnit.SECONDS);
            return finished && p.exitValue() == 0;
        } catch (Exception e) {
            return false;
        }
    }

    /** Probe duration (seconds) and dimensions. Returns a record with safe defaults. */
    public Probe probe(Path file) {
        if (!available) {
            return new Probe(0.0, null, null);
        }
        try {
            List<String> cmd = List.of(
                    props.getFfprobePath(), "-v", "error",
                    "-select_streams", "v:0",
                    "-show_entries", "format=duration:stream=width,height",
                    "-of", "default=noprint_wrappers=1:nokey=0",
                    file.toString());
            ProcessResult r = run(cmd, null);
            double duration = 0.0;
            Integer width = null, height = null;
            for (String line : r.stdout.split("\\R")) {
                String[] kv = line.split("=", 2);
                if (kv.length != 2) continue;
                switch (kv[0].trim()) {
                    case "duration" -> duration = parseDouble(kv[1], 0.0);
                    case "width" -> width = parseInt(kv[1]);
                    case "height" -> height = parseInt(kv[1]);
                    default -> { }
                }
            }
            if (duration == 0.0) {
                // audio-only files: probe format duration without a video stream
                ProcessResult r2 = run(List.of(props.getFfprobePath(), "-v", "error",
                        "-show_entries", "format=duration",
                        "-of", "default=noprint_wrappers=1:nokey=1", file.toString()), null);
                duration = parseDouble(r2.stdout.trim(), 0.0);
            }
            if (duration == 0.0) {
                // Header-less streams (notably MediaRecorder .webm screen/camera
                // recordings) carry no container duration; decode to measure it.
                duration = measureDurationByDecode(file);
            }
            return new Probe(duration, width, height);
        } catch (Exception e) {
            log.warn("ffprobe failed for {}: {}", file, e.getMessage());
            return new Probe(0.0, null, null);
        }
    }

    /**
     * True if the file contains at least one audio stream. Video clips without an
     * audio track (screen recordings, silent renders) must NOT be wired into the
     * audio filtergraph — an `[N:a]` pad that matches no stream aborts the export.
     */
    public boolean hasAudioStream(Path file) {
        if (!available) return false;
        try {
            ProcessResult r = run(List.of(
                    props.getFfprobePath(), "-v", "error",
                    "-select_streams", "a",
                    "-show_entries", "stream=index",
                    "-of", "csv=p=0",
                    file.toString()), null);
            return r.exitCode == 0 && r.stdout != null && !r.stdout.trim().isEmpty();
        } catch (Exception e) {
            log.warn("audio-stream probe failed for {}: {}", file, e.getMessage());
            return false;
        }
    }

    /**
     * Decode a file to /dev/null and read the final reported timestamp. This is
     * the reliable way to get the real length of a WebM written by the browser's
     * MediaRecorder, whose container omits a duration in the header. Slower than a
     * header read, but recordings are short and this only runs as a fallback.
     */
    private double measureDurationByDecode(Path file) {
        try {
            ProcessResult r = run(List.of(
                    props.getFfmpegPath(), "-v", "error", "-stats",
                    "-i", file.toString(), "-f", "null", "-"), null);
            double last = 0.0;
            java.util.regex.Matcher m = java.util.regex.Pattern
                    .compile("time=(\\d+):(\\d{2}):(\\d{2}(?:\\.\\d+)?)")
                    .matcher(r.stderr);
            while (m.find()) {
                last = Integer.parseInt(m.group(1)) * 3600.0
                        + Integer.parseInt(m.group(2)) * 60.0
                        + Double.parseDouble(m.group(3));
            }
            return last;
        } catch (Exception e) {
            log.warn("duration decode failed for {}: {}", file, e.getMessage());
            return 0.0;
        }
    }

    /**
     * Compute a normalized (0..1) peak-amplitude array for an asset's audio, for
     * drawing waveforms on the timeline. Decodes to 8 kHz mono s16le and reduces
     * to `buckets` max-abs values. Empty array if unavailable / no audio.
     */
    public float[] audioPeaks(Path file, int buckets) {
        if (!available) return new float[0];
        Path tmp = null;
        try {
            tmp = Files.createTempFile("reelo-pcm-", ".raw");
            run(List.of(props.getFfmpegPath(), "-v", "error", "-i", file.toString(),
                    "-ac", "1", "-ar", "8000", "-f", "s16le", "-y", tmp.toString()), null);
            byte[] data = Files.readAllBytes(tmp);
            int samples = data.length / 2;
            if (samples == 0) return new float[0];
            int b = Math.max(1, buckets);
            float[] peaks = new float[b];
            int per = Math.max(1, samples / b);
            for (int i = 0; i < b; i++) {
                int start = i * per;
                int end = Math.min(samples, start + per);
                int max = 0;
                for (int s = start; s < end; s++) {
                    int lo = data[s * 2] & 0xff;
                    int hi = data[s * 2 + 1];
                    short v = (short) ((hi << 8) | lo);
                    int a = Math.abs(v);
                    if (a > max) max = a;
                }
                peaks[i] = max / 32768f;
            }
            return peaks;
        } catch (Exception e) {
            log.warn("audio peaks failed for {}: {}", file, e.getMessage());
            return new float[0];
        } finally {
            if (tmp != null) try { Files.deleteIfExists(tmp); } catch (Exception ignored) { }
        }
    }

    /** Generate a JPEG thumbnail at the given timestamp. Returns true on success. */
    public boolean thumbnail(Path source, Path target, double atSeconds, int width) {
        if (!available) return false;
        try {
            List<String> cmd = new ArrayList<>(List.of(props.getFfmpegPath(), "-y"));
            // Only seek when there's a meaningful offset. Input-seeking a single
            // frame (an image) discards it and yields an empty output.
            if (atSeconds > 0.05) {
                cmd.add("-ss");
                cmd.add(String.valueOf(atSeconds));
            }
            cmd.add("-i");
            cmd.add(source.toString());
            cmd.add("-frames:v");
            cmd.add("1");
            cmd.add("-vf");
            cmd.add("scale=" + width + ":-1");
            cmd.add(target.toString());
            ProcessResult r = run(cmd, null);
            // ffmpeg can exit 0 while producing nothing; require the file to exist.
            return r.exitCode == 0 && Files.exists(target) && Files.size(target) > 0;
        } catch (Exception e) {
            log.warn("thumbnail generation failed for {}: {}", source, e.getMessage());
            return false;
        }
    }

    /**
     * Extract {@code count} frames evenly across the clip and tile them into a
     * single horizontal filmstrip sheet ({@code count} cells wide, one row). The
     * timeline draws slices of this sheet across the clip. Returns true on success.
     */
    public boolean filmstrip(Path source, Path target, int count, int tileWidth, double durationSec) {
        if (!available || durationSec <= 0 || count < 1) return false;
        try {
            // fps = frames-per-second that yields ~count frames over the duration.
            double fps = count / durationSec;
            String vf = "fps=" + String.format(java.util.Locale.US, "%.6f", fps)
                    + ",scale=" + tileWidth + ":-1,tile=" + count + "x1";
            List<String> cmd = new ArrayList<>(List.of(
                    props.getFfmpegPath(), "-y",
                    "-i", source.toString(),
                    "-vf", vf,
                    "-frames:v", "1",
                    target.toString()));
            ProcessResult r = run(cmd, null);
            return r.exitCode == 0 && Files.exists(target) && Files.size(target) > 0;
        } catch (Exception e) {
            log.warn("filmstrip generation failed for {}: {}", source, e.getMessage());
            return false;
        }
    }

    public String ffmpegPath() {
        return props.getFfmpegPath();
    }

    // ----- process helpers -----

    public ProcessResult run(List<String> command, LineConsumer stderrConsumer) throws Exception {
        log.debug("exec: {}", String.join(" ", command));
        Process process = new ProcessBuilder(command).start();

        StringBuilder stdout = new StringBuilder();
        Thread outThread = new Thread(() -> drain(process.getInputStream(), stdout, null));
        StringBuilder stderr = new StringBuilder();
        Thread errThread = new Thread(() -> drain(process.getErrorStream(), stderr, stderrConsumer));
        outThread.start();
        errThread.start();

        int code = process.waitFor();
        outThread.join();
        errThread.join();
        return new ProcessResult(code, stdout.toString(), stderr.toString());
    }

    private void drain(java.io.InputStream in, StringBuilder sink, LineConsumer consumer) {
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) {
                sink.append(line).append('\n');
                if (consumer != null) consumer.accept(line);
            }
        } catch (Exception ignored) {
        }
    }

    private static double parseDouble(String s, double def) {
        try { return Double.parseDouble(s.trim()); } catch (Exception e) { return def; }
    }

    private static Integer parseInt(String s) {
        try { return Integer.parseInt(s.trim()); } catch (Exception e) { return null; }
    }

    public interface LineConsumer {
        void accept(String line);
    }

    public record Probe(double durationSec, Integer width, Integer height) { }

    public record ProcessResult(int exitCode, String stdout, String stderr) { }
}
