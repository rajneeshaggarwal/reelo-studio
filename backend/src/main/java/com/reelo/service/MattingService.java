package com.reelo.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

/**
 * AI background removal (matting) via rembg. Removes the background from an image
 * and returns a transparent PNG. Active when a rembg CLI is configured via
 * `app.matting.rembg-path` / REMBG_PATH, or one is found on PATH. When not
 * available, callers fall back gracefully (export skips the effect with a warn),
 * the same way the missing-`drawtext` case is handled.
 *
 * Install (one-time, in a venv to satisfy PEP-668):
 *   python3 -m venv ~/.reelo-venv && ~/.reelo-venv/bin/pip install "rembg[cli]"
 * then set app.matting.rembg-path=~/.reelo-venv/bin/rembg
 */
@Service
public class MattingService {

    private static final Logger log = LoggerFactory.getLogger(MattingService.class);

    @Value("${app.matting.rembg-path:${REMBG_PATH:}}")
    private String rembgPath;

    private final FfmpegService ffmpeg;

    public MattingService(FfmpegService ffmpeg) {
        this.ffmpeg = ffmpeg;
    }

    private String binary() {
        if (rembgPath != null && !rembgPath.isBlank() && Files.exists(Path.of(rembgPath))) {
            return rembgPath;
        }
        // Conventional project venv (see install note above) — lets the feature
        // self-activate once `pip install rembg[cli]` finishes, with no config.
        Path venv = Path.of(System.getProperty("user.home"), ".reelo-venv", "bin", "rembg");
        if (Files.exists(venv)) return venv.toString();
        return which("rembg");
    }

    public boolean isAvailable() {
        return binary() != null;
    }

    /**
     * Remove the background from an image, writing a transparent PNG. Returns the
     * output path, or null if matting is unavailable or fails (caller falls back).
     */
    public Path matteImage(Path src) {
        String bin = binary();
        if (bin == null) return null;
        try {
            File out = File.createTempFile("reelo-matte-", ".png");
            out.deleteOnExit();
            Process p = new ProcessBuilder(bin, "i", src.toString(), out.getAbsolutePath())
                    .redirectErrorStream(true).start();
            String log4 = new String(p.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
            int code = p.waitFor();
            if (code != 0 || !out.exists() || out.length() == 0) {
                log.warn("rembg exit {} for {}: {}", code, src, tail(log4, 300));
                return null;
            }
            return out.toPath();
        } catch (Exception e) {
            log.warn("Background removal failed for {}: {}", src, e.getMessage());
            return null;
        }
    }

    /**
     * Remove the background from a video segment frame-by-frame, returning an
     * alpha-channel .mov (QuickTime RLE). Extracts `inPoint..inPoint+duration` at
     * `fps` to PNGs, runs `rembg p` (folder mode, loads the model once), then
     * reassembles with alpha. Slow (per-frame) but reliable; null on failure.
     */
    public Path matteVideo(Path src, double inPoint, double duration, int fps) {
        String bin = binary();
        if (bin == null) return null;
        Path work = null;
        try {
            work = Files.createTempDirectory("reelo-vmatte-");
            Path framesIn = Files.createDirectories(work.resolve("in"));
            Path framesOut = Files.createDirectories(work.resolve("out"));

            FfmpegService.ProcessResult ext = ffmpeg.run(List.of(
                    ffmpeg.ffmpegPath(), "-y", "-ss", fmt(inPoint), "-t", fmt(duration),
                    "-i", src.toString(), "-vf", "fps=" + fps,
                    framesIn.resolve("%05d.png").toString()), null);
            if (ext.exitCode() != 0 || isEmptyDir(framesIn)) {
                log.warn("matteVideo: frame extraction failed for {}", src);
                return null;
            }

            Process p = new ProcessBuilder(bin, "p", framesIn.toString(), framesOut.toString())
                    .redirectErrorStream(true).start();
            String plog = new String(p.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
            if (p.waitFor() != 0 || isEmptyDir(framesOut)) {
                log.warn("matteVideo: rembg folder pass failed: {}", tail(plog, 300));
                return null;
            }

            File out = File.createTempFile("reelo-vmatte-", ".mov");
            out.deleteOnExit();
            FfmpegService.ProcessResult enc = ffmpeg.run(List.of(
                    ffmpeg.ffmpegPath(), "-y", "-framerate", String.valueOf(fps),
                    "-i", framesOut.resolve("%05d.png").toString(),
                    "-c:v", "qtrle", "-pix_fmt", "argb", out.getAbsolutePath()), null);
            if (enc.exitCode() != 0 || out.length() == 0) {
                log.warn("matteVideo: reassembly failed for {}", src);
                return null;
            }
            return out.toPath();
        } catch (Exception e) {
            log.warn("Video background removal failed for {}: {}", src, e.getMessage());
            return null;
        } finally {
            if (work != null) deleteTree(work);
        }
    }

    private static boolean isEmptyDir(Path dir) {
        try (var s = Files.list(dir)) {
            return s.findAny().isEmpty();
        } catch (Exception e) {
            return true;
        }
    }

    private static void deleteTree(Path dir) {
        try (var s = Files.walk(dir)) {
            s.sorted((a, b) -> b.getNameCount() - a.getNameCount())
                    .forEach(x -> { try { Files.deleteIfExists(x); } catch (Exception ignored) { } });
        } catch (Exception ignored) {
        }
    }

    private static String fmt(double v) {
        return String.format(java.util.Locale.US, "%.3f", v);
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
}
