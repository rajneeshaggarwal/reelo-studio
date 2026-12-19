package com.reelo.service;

import com.reelo.dto.ExportRequest;
import com.reelo.model.ExportJob;
import com.reelo.model.ExportStatus;
import com.reelo.model.MediaAsset;
import com.reelo.model.Project;
import com.reelo.model.timeline.Clip;
import com.reelo.model.timeline.ClipType;
import com.reelo.model.timeline.Timeline;
import com.reelo.model.timeline.Track;
import com.reelo.model.timeline.TrackType;
import com.reelo.repo.ExportJobRepository;
import com.reelo.repo.MediaAssetRepository;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.awt.Color;
import java.awt.Font;
import java.awt.FontMetrics;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.geom.Ellipse2D;
import java.awt.geom.RoundRectangle2D;
import java.awt.image.BufferedImage;
import javax.imageio.ImageIO;
import java.io.File;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.stream.Collectors;

/**
 * Turns a project Timeline into an ffmpeg invocation and renders it asynchronously.
 *
 * Scope / assumptions (documented MVP):
 *  - The VIDEO track's clips are concatenated sequentially in `start` order (no gaps).
 *  - TEXT clips are burned in as drawtext overlays, shown between start..end.
 *  - AUDIO track clips are mixed in, delayed to their `start`.
 *  - Output resolution is derived from the request preset, preserving project aspect.
 */
@Service
public class ExportService {

    private static final Logger log = LoggerFactory.getLogger(ExportService.class);

    /** Noise-suppression / cleanup chain: rumble high-pass + FFT denoise + hiss low-pass. */
    private static final String DENOISE_CHAIN = "highpass=f=80,afftdn=nf=-25,lowpass=f=12000";

    private final ExportJobRepository jobs;
    private final MediaAssetRepository assets;
    private final ProjectService projects;
    private final StorageService storage;
    private final FfmpegService ffmpeg;
    private final MattingService matting;

    /** Renders run off the request thread so the HTTP POST returns immediately. */
    private final ExecutorService renderPool = Executors.newFixedThreadPool(2);

    @PreDestroy
    public void shutdown() {
        renderPool.shutdownNow();
    }

    public ExportService(ExportJobRepository jobs, MediaAssetRepository assets, ProjectService projects,
                         StorageService storage, FfmpegService ffmpeg, MattingService matting) {
        this.jobs = jobs;
        this.assets = assets;
        this.projects = projects;
        this.storage = storage;
        this.ffmpeg = ffmpeg;
        this.matting = matting;
    }

    public ExportJob start(String projectId, ExportRequest req) {
        projects.get(projectId); // validate
        ExportJob job = ExportJob.create(projectId,
                req.format(), req.resolution(),
                req.fps() == null ? 30 : req.fps(),
                req.compression());
        jobs.save(job);
        renderPool.submit(() -> render(job.getId()));
        return job;
    }

    public ExportJob get(String jobId) {
        return jobs.findById(jobId)
                .orElseThrow(() -> new com.reelo.web.NotFoundException("Export job not found: " + jobId));
    }

    public void render(String jobId) {
        ExportJob job = jobs.findById(jobId).orElse(null);
        if (job == null) return;
        try {
            Project project = projects.get(job.getProjectId());
            updateStatus(job, ExportStatus.RENDERING, 0.0, null);

            Map<String, MediaAsset> assetById = assets.findAllByProjectIdOrderByCreatedAtAsc(project.getId())
                    .stream().collect(Collectors.toMap(MediaAsset::getId, a -> a));

            String format = job.getFormat() == null ? "MP4" : job.getFormat().toUpperCase();
            String ext = switch (format) {
                case "GIF" -> "gif";
                case "MP3" -> "mp3";
                default -> "mp4";
            };
            String outName = job.getId() + "." + ext;
            Path outPath = storage.exportPath(outName);

            if (!ffmpeg.isAvailable()) {
                throw new IllegalStateException("ffmpeg is not installed on the server. "
                        + "Install it (e.g. `brew install ffmpeg`) and restart the backend.");
            }

            List<String> command = buildCommand(project, assetById, job, format, outPath);
            double total = totalDuration(project.getTimeline());
            if (total <= 0) {
                throw new IllegalStateException("Timeline is empty — add clips before exporting.");
            }

            FfmpegService.ProcessResult result = ffmpeg.run(command, line -> {
                Double t = parseProgressSeconds(line);
                if (t != null) {
                    double p = Math.max(0.0, Math.min(0.99, t / total));
                    job.setProgress(p);
                    jobs.save(job);
                }
            });

            if (result.exitCode() != 0 || !Files.exists(outPath)) {
                throw new IllegalStateException("ffmpeg exited with code " + result.exitCode()
                        + ". " + tail(result.stderr(), 500));
            }

            job.setOutputFilename(outName);
            updateStatus(job, ExportStatus.DONE, 1.0, null);
            log.info("Export {} finished -> {}", job.getId(), outName);

        } catch (Exception e) {
            log.error("Export {} failed: {}", jobId, e.getMessage());
            updateStatus(job, ExportStatus.FAILED, job.getProgress(), e.getMessage());
        }
    }

    // ----- command construction -----

    private List<String> buildCommand(Project project, Map<String, MediaAsset> assetById,
                                      ExportJob job, String format, Path outPath) {
        int[] dim = resolveDimensions(project, job.getResolution());
        int outW = dim[0], outH = dim[1];
        int fps = job.getFps();

        Timeline tl = project.getTimeline();
        List<Clip> videoClips = clipsOfType(tl, TrackType.VIDEO).stream()
                .filter(c -> c.getType() == ClipType.VIDEO || c.getType() == ClipType.IMAGE)
                .filter(c -> !c.isPip()) // PiP clips are composited as overlays, not concatenated
                .sorted(Comparator.comparingDouble(Clip::getStart))
                .collect(Collectors.toList());
        List<Clip> pipClips = clipsOfType(tl, TrackType.VIDEO).stream()
                .filter(c -> (c.getType() == ClipType.VIDEO || c.getType() == ClipType.IMAGE) && c.isPip())
                .sorted(Comparator.comparingDouble(Clip::getStart))
                .collect(Collectors.toList());
        List<Clip> audioClips = clipsOfType(tl, TrackType.AUDIO);
        List<Clip> textClips = clipsOfType(tl, TrackType.TEXT).stream()
                .filter(c -> c.getType() == ClipType.TEXT)
                .collect(Collectors.toList());
        List<Clip> shapeClips = clipsOfType(tl, TrackType.TEXT).stream()
                .filter(c -> c.getType() == ClipType.SHAPE)
                .collect(Collectors.toList());

        double total = totalDuration(tl);

        List<String> cmd = new ArrayList<>();
        cmd.add(ffmpeg.ffmpegPath());
        cmd.add("-y");

        StringBuilder filter = new StringBuilder();
        int inputIndex = 0;

        // --- video inputs ---
        List<AudioRef> videoAudioRefs = new ArrayList<>(); // audio of video/PiP clips
        // A video file may have no audio track (screen recordings, silent renders).
        // Cache per file so we probe once, and only wire audio for files that have it.
        java.util.Map<String, Boolean> audioPresence = new java.util.HashMap<>();
        double outDuration = total;

        if (videoClips.isEmpty()) {
            // black background for the whole timeline
            cmd.add("-f"); cmd.add("lavfi");
            cmd.add("-i"); cmd.add("color=c=black:s=" + outW + "x" + outH + ":r=" + fps + ":d=" + fmt(total));
            filter.append("[").append(inputIndex).append(":v]setsar=1[vbase];");
            inputIndex++;
        } else {
            List<VSeg> segs = new ArrayList<>();
            for (Clip clip : videoClips) {
                MediaAsset asset = assetById.get(clip.getAssetId());
                if (asset == null || asset.getStoredFilename() == null) continue;
                Path src = storage.mediaPath(asset.getStoredFilename());

                int audioInput = -1;
                int vIdx;
                double sp = clipSpeed(clip);
                if (clip.getType() == ClipType.IMAGE) {
                    // AI background removal: matte the image to a transparent PNG;
                    // the scale/pad/format=yuv420p below flattens it onto the pad
                    // colour, isolating the subject. Falls back to the original if
                    // rembg isn't available.
                    Path imgSrc = src;
                    if (clip.isRemoveBackground() && matting.isAvailable()) {
                        Path matted = matting.matteImage(src);
                        if (matted != null) imgSrc = matted;
                        else log.warn("Background removal unavailable/failed; using original for clip {}", clip.getId());
                    }
                    cmd.add("-loop"); cmd.add("1");
                    cmd.add("-t"); cmd.add(fmt(clip.getDuration()));
                    cmd.add("-i"); cmd.add(imgSrc.toString());
                    vIdx = inputIndex++;
                } else {
                    // AI background removal for video: matte frame-by-frame to an
                    // alpha .mov. It has no audio, so add the original as a separate
                    // audio input. Speed: read duration*speed; setpts compresses to slot.
                    Path mattedVid = null;
                    if (clip.isRemoveBackground() && matting.isAvailable()) {
                        mattedVid = matting.matteVideo(src, clip.getInPoint(), clip.getDuration() * sp, fps);
                        if (mattedVid == null) log.warn("Video background removal failed; using original for clip {}", clip.getId());
                    }
                    boolean srcHasAudio = audioPresence.computeIfAbsent(
                            src.toString(), k -> ffmpeg.hasAudioStream(src));
                    if (mattedVid != null) {
                        cmd.add("-t"); cmd.add(fmt(clip.getDuration() * sp));
                        cmd.add("-i"); cmd.add(mattedVid.toString());
                        vIdx = inputIndex++;
                        // The matte .mov has no audio, so add the original as a separate
                        // audio input — but only when the original actually has audio.
                        if (srcHasAudio) {
                            cmd.add("-ss"); cmd.add(fmt(clip.getInPoint()));
                            cmd.add("-t"); cmd.add(fmt(clip.getDuration() * sp));
                            cmd.add("-i"); cmd.add(src.toString());
                            audioInput = inputIndex++;
                        }
                    } else {
                        cmd.add("-ss"); cmd.add(fmt(clip.getInPoint()));
                        cmd.add("-t"); cmd.add(fmt(clip.getDuration() * sp));
                        cmd.add("-i"); cmd.add(src.toString());
                        vIdx = inputIndex;
                        audioInput = srcHasAudio ? inputIndex : -1;
                        inputIndex++;
                    }
                }

                String vlabel = "v" + vIdx;
                filter.append("[").append(vIdx).append(":v]")
                        .append("scale=").append(outW).append(":").append(outH)
                        .append(":force_original_aspect_ratio=decrease,")
                        .append("pad=").append(outW).append(":").append(outH).append(":(ow-iw)/2:(oh-ih)/2,")
                        .append("setsar=1,fps=").append(fps);
                if (clip.isReverse() && clip.getType() != ClipType.IMAGE) filter.append(",reverse");
                if (clip.isChromaKey()) filter.append(",").append(chromaFilter(clip));
                if (clip.hasEffects()) filter.append(",").append(eqExpr(clip));
                if (clip.hasHue()) filter.append(",hue=h=").append(fmt(clip.getHue()));
                if (sp != 1.0 && clip.getType() != ClipType.IMAGE) {
                    filter.append(",setpts=PTS/").append(fmt(sp));
                }
                if (clip.hasPanZoom()) filter.append(",").append(panZoomChain(clip, outW, outH, clip.getDuration()));
                if (clip.hasRotation()) filter.append(",rotate=").append(fmt(Math.toRadians(clip.getRotation()))).append(":c=black");
                filter.append(",format=yuv420p[").append(vlabel).append("];");
                segs.add(new VSeg(vlabel, clip.getDuration(), clip.getTransitionType(),
                        clip.getTransitionDuration(), audioInput, clip.isDenoise(), sp, clip.isReverse()));
            }

            if (segs.isEmpty()) {
                cmd.add("-f"); cmd.add("lavfi");
                cmd.add("-i"); cmd.add("color=c=black:s=" + outW + "x" + outH + ":r=" + fps + ":d=" + fmt(total));
                filter.append("[").append(inputIndex).append(":v]setsar=1[vbase];");
                inputIndex++;
            } else {
                // Fold-left: concat, or xfade when a clip declares a transition.
                String cur = segs.get(0).label();
                double curLen = segs.get(0).duration();
                if (segs.get(0).audioInput() >= 0) videoAudioRefs.add(new AudioRef(segs.get(0).audioInput(), 0, segs.get(0).denoise(), segs.get(0).speed(), segs.get(0).reverse()));
                int xi = 0;
                for (int k = 1; k < segs.size(); k++) {
                    VSeg s = segs.get(k);
                    boolean useX = s.trans() != null && !s.trans().isBlank()
                            && s.transDur() > 0 && s.transDur() < Math.min(curLen, s.duration());
                    String out = "vc" + (xi++);
                    double clipStart;
                    if (useX) {
                        double off = curLen - s.transDur();
                        filter.append("[").append(cur).append("][").append(s.label()).append("]")
                                .append("xfade=transition=").append(s.trans())
                                .append(":duration=").append(fmt(s.transDur()))
                                .append(":offset=").append(fmt(off))
                                .append("[").append(out).append("];");
                        clipStart = off;
                        curLen = curLen + s.duration() - s.transDur();
                    } else {
                        filter.append("[").append(cur).append("][").append(s.label()).append("]")
                                .append("concat=n=2:v=1:a=0[").append(out).append("];");
                        clipStart = curLen;
                        curLen += s.duration();
                    }
                    if (s.audioInput() >= 0) {
                        videoAudioRefs.add(new AudioRef(s.audioInput(), (int) Math.round(clipStart * 1000), s.denoise(), s.speed(), s.reverse()));
                    }
                    cur = out;
                }
                filter.append("[").append(cur).append("]copy[vbase];");
                if (segs.size() > 1) outDuration = curLen;
            }
        }

        String currentVideo = "vbase";
        double gScale = project.getWidth() > 0 ? (double) outW / project.getWidth() : 1.0;

        // --- picture-in-picture (video-over-video) overlays ---
        // Each PiP clip is scaled to its box and composited over the base with
        // `overlay`, shown only during its [start,end] window. PiP video audio is
        // delayed to its start, same as base-clip audio. PiP sits under shapes/text.
        int pIdx = 0;
        for (Clip clip : (format.equals("MP3") ? java.util.List.<Clip>of() : pipClips)) {
            MediaAsset asset = assetById.get(clip.getAssetId());
            if (asset == null || asset.getStoredFilename() == null) continue;
            Path src = storage.mediaPath(asset.getStoredFilename());

            int audioInput = -1;
            double sp = clipSpeed(clip);
            if (clip.getType() == ClipType.IMAGE) {
                Path imgSrc = src;
                if (clip.isRemoveBackground() && matting.isAvailable()) {
                    Path matted = matting.matteImage(src);
                    if (matted != null) imgSrc = matted;
                }
                cmd.add("-loop"); cmd.add("1");
                cmd.add("-t"); cmd.add(fmt(clip.getDuration()));
                cmd.add("-i"); cmd.add(imgSrc.toString());
            } else {
                cmd.add("-ss"); cmd.add(fmt(clip.getInPoint()));
                cmd.add("-t"); cmd.add(fmt(clip.getDuration() * sp));
                cmd.add("-i"); cmd.add(src.toString());
                boolean srcHasAudio = audioPresence.computeIfAbsent(
                        src.toString(), k -> ffmpeg.hasAudioStream(src));
                audioInput = srcHasAudio ? inputIndex : -1;
            }
            int idx = inputIndex++;

            double pipWpx = clip.getPipWidth() == null ? project.getWidth() * 0.3 : clip.getPipWidth();
            int pw = (int) Math.round(pipWpx * gScale);
            if (pw % 2 != 0) pw++;
            int ox = (int) Math.round((clip.getX() == null ? 0 : clip.getX()) * gScale);
            int oy = (int) Math.round((clip.getY() == null ? 0 : clip.getY()) * gScale);

            String pv = "pv" + pIdx;
            filter.append("[").append(idx).append(":v]")
                    .append("scale=").append(pw).append(":-2,setsar=1,fps=").append(fps);
            if (clip.isReverse() && clip.getType() != ClipType.IMAGE) filter.append(",reverse");
            // Chroma key on a PiP clip keys out the colour so the subject shows
            // over the base video — the classic green-screen composite.
            if (clip.isChromaKey()) filter.append(",").append(chromaFilter(clip));
            if (clip.hasEffects()) filter.append(",").append(eqExpr(clip));
            if (clip.hasHue()) filter.append(",hue=h=").append(fmt(clip.getHue()));
            if (sp != 1.0 && clip.getType() != ClipType.IMAGE) {
                filter.append(",setpts=PTS/").append(fmt(sp));
            }
            // Rotation last, with a transparent fill so the box corners stay clear.
            if (clip.hasRotation()) filter.append(",rotate=").append(fmt(Math.toRadians(clip.getRotation()))).append(":c=none");
            filter.append(",format=yuva420p[").append(pv).append("];");

            String next = "vp" + pIdx;
            filter.append("[").append(currentVideo).append("][").append(pv).append("]")
                    .append("overlay=").append(ox).append(":").append(oy)
                    .append(":enable='between(t,").append(fmt(clip.getStart()))
                    .append(",").append(fmt(clip.getEnd())).append(")'")
                    .append("[").append(next).append("];");
            currentVideo = next;
            if (audioInput >= 0) {
                videoAudioRefs.add(new AudioRef(audioInput, (int) Math.round(clip.getStart() * 1000), clip.isDenoise(), sp, clip.isReverse()));
            }
            pIdx++;
        }

        // --- graphics (shape) overlays ---
        // Each shape is rendered to a transparent PNG and composited with the core
        // `overlay` filter (no font/library dependency), so it matches the live
        // preview exactly. The output frame shares the project's aspect ratio, so a
        // single uniform scale maps project px -> output px.
        int sIdx = 0;
        for (Clip clip : (format.equals("MP3") ? java.util.List.<Clip>of() : shapeClips)) {
            Path png = renderShapePng(clip, gScale);
            if (png == null) continue;
            cmd.add("-loop"); cmd.add("1");
            cmd.add("-t"); cmd.add(fmt(outDuration));
            cmd.add("-i"); cmd.add(png.toString());
            int idx = inputIndex++;
            int ox = (int) Math.round((clip.getX() == null ? 0 : clip.getX()) * gScale);
            int oy = (int) Math.round((clip.getY() == null ? 0 : clip.getY()) * gScale);
            String next = "vs" + sIdx;
            filter.append("[").append(currentVideo).append("][").append(idx).append(":v]")
                    .append("overlay=").append(ox).append(":").append(oy)
                    .append(":enable='between(t,").append(fmt(clip.getStart()))
                    .append(",").append(fmt(clip.getEnd())).append(")'")
                    .append("[").append(next).append("];");
            currentVideo = next;
            sIdx++;
        }

        // --- text overlays ---
        // Rendered to transparent PNGs with Java2D (the JVM always has fonts) and
        // composited with `overlay`, because this ffmpeg build has no `drawtext`
        // (missing libfreetype). Same approach as shapes; matches the live preview.
        int t = 0;
        for (Clip clip : (format.equals("MP3") ? java.util.List.<Clip>of() : textClips)) {
            OverlayPng png = renderTextPng(clip, gScale);
            if (png == null) continue;
            cmd.add("-loop"); cmd.add("1");
            cmd.add("-t"); cmd.add(fmt(outDuration));
            cmd.add("-i"); cmd.add(png.path().toString());
            int idx = inputIndex++;
            int ox = (int) Math.round((clip.getX() == null ? 0 : clip.getX()) * gScale) + png.dx();
            int oy = (int) Math.round((clip.getY() == null ? 0 : clip.getY()) * gScale) + png.dy();
            String next = "vt" + t;
            filter.append("[").append(currentVideo).append("][").append(idx).append(":v]")
                    .append("overlay=").append(ox).append(":").append(oy)
                    .append(":enable='between(t,").append(fmt(clip.getStart()))
                    .append(",").append(fmt(clip.getEnd())).append(")'")
                    .append("[").append(next).append("];");
            currentVideo = next;
            t++;
        }

        // --- audio ---
        List<String> audioLabels = new ArrayList<>();
        int a = 0;
        for (Clip clip : audioClips) {
            MediaAsset asset = assetById.get(clip.getAssetId());
            if (asset == null || asset.getStoredFilename() == null) continue;
            Path src = storage.mediaPath(asset.getStoredFilename());
            double sp = clipSpeed(clip);
            cmd.add("-ss"); cmd.add(fmt(clip.getInPoint()));
            cmd.add("-t"); cmd.add(fmt(clip.getDuration() * sp));
            cmd.add("-i"); cmd.add(src.toString());
            String al = "a" + a;
            int delayMs = (int) Math.round(clip.getStart() * 1000);
            filter.append("[").append(inputIndex).append(":a]");
            if (clip.isReverse()) filter.append("areverse,");
            if (clip.isDenoise()) filter.append(DENOISE_CHAIN).append(",");
            if (sp != 1.0) filter.append(atempoChain(sp)).append(",");
            filter.append("volume=").append(fmt(clip.getVolume())).append(",")
                    .append("adelay=").append(delayMs).append(":all=1")
                    .append("[").append(al).append("];");
            audioLabels.add(al);
            inputIndex++;
            a++;
        }
        // include audio from video / PiP clips
        for (AudioRef ref : videoAudioRefs) {
            String al = "a" + a;
            filter.append("[").append(ref.input()).append(":a]");
            if (ref.reverse()) filter.append("areverse,");
            if (ref.denoise()) filter.append(DENOISE_CHAIN).append(",");
            if (ref.speed() != 1.0) filter.append(atempoChain(ref.speed())).append(",");
            filter.append("adelay=").append(ref.startMs()).append(":all=1")
                    .append("[").append(al).append("];");
            audioLabels.add(al);
            a++;
        }

        boolean hasAudio = !audioLabels.isEmpty();
        String audioOut = "aout";
        if (hasAudio) {
            if (audioLabels.size() == 1) {
                filter.append("[").append(audioLabels.get(0)).append("]aresample=async=1[").append(audioOut).append("];");
            } else {
                for (String l : audioLabels) filter.append("[").append(l).append("]");
                filter.append("amix=inputs=").append(audioLabels.size())
                        .append(":normalize=0[").append(audioOut).append("];");
            }
        }

        // --- format-specific mapping ---
        cmd.add("-filter_complex");

        if (format.equals("MP3")) {
            if (!hasAudio) throw new IllegalStateException("No audio on the timeline to export as MP3.");
            // strip the trailing ';' isn't required; ffmpeg tolerates it
            cmd.add(filter.toString());
            cmd.add("-map"); cmd.add("[" + audioOut + "]");
            cmd.add("-t"); cmd.add(fmt(total));
            cmd.add("-q:a"); cmd.add("2");
            cmd.add(outPath.toString());
            return cmd;
        }

        if (format.equals("GIF")) {
            filter.append("[").append(currentVideo).append("]fps=").append(Math.min(fps, 15))
                    .append(",scale=").append(Math.min(outW, 640)).append(":-1:flags=lanczos,")
                    .append("split[gs1][gs2];[gs1]palettegen[pal];[gs2][pal]paletteuse[gifout]");
            cmd.add(filter.toString());
            cmd.add("-map"); cmd.add("[gifout]");
            cmd.add("-t"); cmd.add(fmt(outDuration));
            cmd.add(outPath.toString());
            return cmd;
        }

        // MP4 (default)
        cmd.add(filter.toString());
        cmd.add("-map"); cmd.add("[" + currentVideo + "]");
        if (hasAudio) {
            cmd.add("-map"); cmd.add("[" + audioOut + "]");
            cmd.add("-c:a"); cmd.add("aac");
            cmd.add("-b:a"); cmd.add("192k");
        }
        cmd.add("-c:v"); cmd.add("libx264");
        cmd.add("-pix_fmt"); cmd.add("yuv420p");
        cmd.add("-preset"); cmd.add(presetFor(job.getCompression()));
        cmd.add("-crf"); cmd.add(crfFor(job.getCompression()));
        cmd.add("-r"); cmd.add(String.valueOf(fps));
        cmd.add("-t"); cmd.add(fmt(outDuration));
        cmd.add("-movflags"); cmd.add("+faststart");
        cmd.add(outPath.toString());
        return cmd;
    }

    // ----- helpers -----

    /** A scaled video segment ready for concat/xfade folding. */
    private record VSeg(String label, double duration, String trans, double transDur, int audioInput,
                        boolean denoise, double speed, boolean reverse) {
    }

    /** The audio stream of a video/PiP clip, with the cleanup/speed/reverse flags it needs. */
    private record AudioRef(int input, int startMs, boolean denoise, double speed, boolean reverse) {
    }

    /**
     * Ken Burns pan/zoom over the clip via a time-expression crop + rescale. `t`
     * is the (output) frame timestamp and `dur` the clip's timeline length, so
     * progress p = min(t/dur, 1). Single-quoted exprs protect the commas inside
     * min(...) from the filtergraph parser (same trick as enable=). Returns null
     * when the clip has no pan/zoom.
     */
    private static String panZoomChain(Clip c, int w, int h, double dur) {
        if (!c.hasPanZoom()) return null;
        double amount = c.getPanZoomAmount() <= 1.0 ? 1.3 : Math.min(3.0, c.getPanZoomAmount());
        String d = fmt(Math.max(0.05, dur));
        String p = "min(t/" + d + "\\,1)";          // progress 0..1 (comma escaped)
        String a1 = fmt(amount - 1.0);
        String a = fmt(amount);
        String z;            // per-frame zoom factor expression
        String px;           // crop x fraction expression (0..1 of pannable range)
        String py;           // crop y fraction expression
        switch (c.getPanZoom()) {
            case "zoomOut" -> { z = a + "-" + a1 + "*" + p; px = "0.5"; py = "0.5"; }
            case "panLeft" -> { z = a; px = "(1-" + p + ")"; py = "0.5"; }
            case "panRight" -> { z = a; px = p; py = "0.5"; }
            case "panUp" -> { z = a; px = "0.5"; py = "(1-" + p + ")"; }
            case "panDown" -> { z = a; px = "0.5"; py = p; }
            default -> { z = "1+" + a1 + "*" + p; px = "0.5"; py = "0.5"; } // zoomIn
        }
        String cw = "'iw/(" + z + ")'";
        String ch = "'ih/(" + z + ")'";
        String cx = "'(iw-iw/(" + z + "))*" + px + "'";
        String cy = "'(ih-ih/(" + z + "))*" + py + "'";
        return "crop=w=" + cw + ":h=" + ch + ":x=" + cx + ":y=" + cy + ",scale=" + w + ":" + h;
    }

    /** eq colour-adjust expression including gamma. */
    private static String eqExpr(Clip c) {
        return "eq=brightness=" + fmt(c.getBrightness())
                + ":contrast=" + fmt(c.getContrast())
                + ":saturation=" + fmt(c.getSaturation())
                + ":gamma=" + fmt(c.getGamma());
    }

    /** Clamp a clip's playback speed to a sane, atempo-decomposable range. */
    private static double clipSpeed(Clip c) {
        double s = c.getSpeed();
        if (s <= 0) return 1.0;
        return Math.max(0.25, Math.min(4.0, s));
    }

    /** chromakey + despill chain for green/blue-screen removal. */
    private static String chromaFilter(Clip c) {
        String hex = (c.getChromaColor() == null ? "00FF00" : c.getChromaColor()).replace("#", "");
        double sim = c.getChromaSimilarity() <= 0 ? 0.30 : Math.max(0.01, Math.min(0.9, c.getChromaSimilarity()));
        return "chromakey=0x" + hex + ":" + fmt(sim) + ":0.10,despill";
    }

    /** atempo only accepts 0.5..2.0; decompose any speed into a chain of factors. */
    private static String atempoChain(double speed) {
        List<Double> factors = new ArrayList<>();
        double s = speed;
        while (s > 2.0) { factors.add(2.0); s /= 2.0; }
        while (s < 0.5) { factors.add(0.5); s /= 0.5; }
        factors.add(s);
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < factors.size(); i++) {
            if (i > 0) sb.append(",");
            sb.append("atempo=").append(fmt(factors.get(i)));
        }
        return sb.toString();
    }

    private void updateStatus(ExportJob job, ExportStatus status, double progress, String error) {
        job.setStatus(status);
        job.setProgress(progress);
        job.setError(error);
        jobs.save(job);
    }

    private static List<Clip> clipsOfType(Timeline tl, TrackType type) {
        List<Clip> out = new ArrayList<>();
        if (tl == null || tl.getTracks() == null) return out;
        for (Track track : tl.getTracks()) {
            if (track.getType() == type && track.getClips() != null) {
                out.addAll(track.getClips());
            }
        }
        return out;
    }

    private static double totalDuration(Timeline tl) {
        // Base track length = sum of the concatenated (non-PiP) clips.
        double videoSeq = clipsOfType(tl, TrackType.VIDEO).stream()
                .filter(c -> (c.getType() == ClipType.VIDEO || c.getType() == ClipType.IMAGE) && !c.isPip())
                .mapToDouble(Clip::getDuration).sum();
        // PiP clips overlap the base, so they extend the total only by their end time.
        double pipEnd = clipsOfType(tl, TrackType.VIDEO).stream()
                .filter(c -> (c.getType() == ClipType.VIDEO || c.getType() == ClipType.IMAGE) && c.isPip())
                .mapToDouble(Clip::getEnd).max().orElse(0.0);
        double audioEnd = maxEnd(clipsOfType(tl, TrackType.AUDIO));
        double textEnd = maxEnd(clipsOfType(tl, TrackType.TEXT));
        return Math.max(Math.max(videoSeq, pipEnd), Math.max(audioEnd, textEnd));
    }

    private static double maxEnd(List<Clip> clips) {
        return clips.stream().mapToDouble(Clip::getEnd).max().orElse(0.0);
    }

    /** Map a resolution preset to even output dimensions preserving the project aspect. */
    private static int[] resolveDimensions(Project project, String resolution) {
        int targetH = switch (resolution == null ? "1080p" : resolution.toUpperCase()) {
            case "480P" -> 480;
            case "720P" -> 720;
            case "4K" -> 2160;
            default -> 1080;
        };
        double aspect = (project.getHeight() == 0) ? (16.0 / 9.0)
                : (double) project.getWidth() / project.getHeight();
        int h = targetH;
        int w = (int) Math.round(h * aspect);
        if (w % 2 != 0) w++;
        if (h % 2 != 0) h++;
        return new int[]{w, h};
    }

    private static Double parseProgressSeconds(String line) {
        int idx = line.indexOf("time=");
        if (idx < 0) return null;
        try {
            String t = line.substring(idx + 5).trim();
            t = t.split("\\s+")[0]; // HH:MM:SS.xx
            String[] parts = t.split(":");
            if (parts.length != 3) return null;
            return Integer.parseInt(parts[0]) * 3600.0
                    + Integer.parseInt(parts[1]) * 60.0
                    + Double.parseDouble(parts[2]);
        } catch (Exception e) {
            return null;
        }
    }

    private static String fmt(double v) {
        return String.format(java.util.Locale.US, "%.3f", v);
    }

    /** Higher compression => slower preset + higher CRF (smaller file, lower quality). */
    private static String presetFor(String level) {
        return switch (level == null ? "medium" : level.toLowerCase()) {
            case "high" -> "slow";
            case "low" -> "veryfast";
            default -> "medium";
        };
    }

    private static String crfFor(String level) {
        return switch (level == null ? "medium" : level.toLowerCase()) {
            case "high" -> "28";
            case "low" -> "18";
            default -> "23";
        };
    }

    private static String tail(String s, int n) {
        if (s == null) return "";
        return s.length() <= n ? s : s.substring(s.length() - n);
    }

    /**
     * Render a SHAPE clip to a transparent PNG sized in OUTPUT pixels. The shape's
     * opacity is baked into the fill alpha so the export matches the preview, where
     * the overlay element's CSS opacity produces the same result. Returns null if
     * the clip can't be rendered.
     */
    private Path renderShapePng(Clip clip, double scale) {
        try {
            int w = Math.max(1, (int) Math.round((clip.getShapeWidth() == null ? 200 : clip.getShapeWidth()) * scale));
            int h = Math.max(1, (int) Math.round((clip.getShapeHeight() == null ? 200 : clip.getShapeHeight()) * scale));
            // Guard against absurd sizes (e.g. a full-frame tint on a 4K export is fine,
            // but cap to avoid pathological allocations).
            w = Math.min(w, 8192);
            h = Math.min(h, 8192);

            BufferedImage img = new BufferedImage(w, h, BufferedImage.TYPE_INT_ARGB);
            Graphics2D g = img.createGraphics();
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);

            int alpha = (int) Math.round(Math.max(0, Math.min(1, clip.getOpacity())) * 255);
            Color base = parseHexColor(clip.getColor());
            g.setColor(new Color(base.getRed(), base.getGreen(), base.getBlue(), alpha));

            String shape = clip.getShape() == null ? "rectangle" : clip.getShape();
            switch (shape) {
                case "ellipse" -> g.fill(new Ellipse2D.Float(0, 0, w, h));
                case "line" -> {
                    float r = h / 2f;
                    g.fill(new RoundRectangle2D.Float(0, 0, w, h, r, r));
                }
                default -> {
                    double cr = (clip.getCornerRadius() == null ? 0 : clip.getCornerRadius()) * scale;
                    if (cr > 0) {
                        float r = (float) Math.min(cr, Math.min(w, h) / 2.0);
                        g.fill(new RoundRectangle2D.Float(0, 0, w, h, r * 2, r * 2));
                    } else {
                        g.fillRect(0, 0, w, h);
                    }
                }
            }
            g.dispose();

            File tmp = File.createTempFile("reelo-shape-", ".png");
            tmp.deleteOnExit();
            ImageIO.write(img, "png", tmp);
            return tmp.toPath();
        } catch (Exception e) {
            log.warn("Could not render shape overlay {}: {}", clip.getId(), e.getMessage());
            return null;
        }
    }

    /** A rendered overlay PNG plus the offset (in output px) to add to the clip's
     *  scaled x/y when positioning it, so internal padding (e.g. for a text
     *  shadow) doesn't shift the visible content away from the preview. */
    private record OverlayPng(Path path, int dx, int dy) {
    }

    /**
     * Render a TEXT clip to a transparent PNG using Java2D, sized in OUTPUT px.
     * Mirrors the preview: bold, optional color (white default), 1.1 line height,
     * multi-line on '\n', and a soft drop shadow for legibility over busy video.
     * Done this way because this ffmpeg build lacks `drawtext`.
     */
    private OverlayPng renderTextPng(Clip clip, double scale) {
        try {
            String text = clip.getText() == null ? "" : clip.getText();
            if (text.isBlank()) return null;
            int fontPx = Math.max(8, (int) Math.round((clip.getFontSize() == null ? 48 : clip.getFontSize()) * scale));
            String family = (clip.getFontFamily() == null || clip.getFontFamily().isBlank())
                    ? "SansSerif" : clip.getFontFamily();
            Font font = new Font(family, Font.BOLD, fontPx);

            // Measure on a scratch surface.
            BufferedImage scratch = new BufferedImage(1, 1, BufferedImage.TYPE_INT_ARGB);
            Graphics2D gm = scratch.createGraphics();
            gm.setFont(font);
            FontMetrics fm = gm.getFontMetrics();
            String[] lines = text.split("\n", -1);
            int lineAdvance = (int) Math.round(fontPx * 1.1); // preview lineHeight: 1.1
            int maxW = 1;
            for (String ln : lines) maxW = Math.max(maxW, fm.stringWidth(ln.isEmpty() ? " " : ln));
            int ascent = fm.getAscent();
            gm.dispose();

            int margin = Math.max(6, (int) Math.round(fontPx * 0.35)); // room for the shadow
            int W = Math.min(maxW + margin * 2, 8192);
            int H = Math.min(lineAdvance * lines.length + margin * 2, 8192);

            BufferedImage img = new BufferedImage(W, H, BufferedImage.TYPE_INT_ARGB);
            Graphics2D g = img.createGraphics();
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
            g.setFont(font);

            Color textColor = parseHexColor(clip.getColor() == null ? "#FFFFFF" : clip.getColor());
            int shadowOff = Math.max(1, (int) Math.round(2 * scale));
            int blur = Math.max(1, (int) Math.round(2 * scale));
            for (int i = 0; i < lines.length; i++) {
                String ln = lines[i];
                if (ln.isEmpty()) continue;
                int baseX = margin;
                int baseY = margin + i * lineAdvance + ascent;
                // soft drop shadow: a few low-alpha samples around (0, shadowOff)
                g.setColor(new Color(0, 0, 0, 60));
                for (int dx = -blur; dx <= blur; dx += blur) {
                    for (int dy = -blur; dy <= blur; dy += blur) {
                        g.drawString(ln, baseX + dx, baseY + shadowOff + dy);
                    }
                }
                g.setColor(textColor);
                g.drawString(ln, baseX, baseY);
            }
            g.dispose();

            File tmp = File.createTempFile("reelo-text-", ".png");
            tmp.deleteOnExit();
            ImageIO.write(img, "png", tmp);
            return new OverlayPng(tmp.toPath(), -margin, -margin);
        } catch (Exception e) {
            log.warn("Could not render text overlay {}: {}", clip.getId(), e.getMessage());
            return null;
        }
    }

    /** Parse #RGB / #RRGGBB into a Color (ignoring any alpha; alpha is applied separately). */
    private static Color parseHexColor(String hex) {
        if (hex == null || hex.isBlank()) return new Color(0x7c, 0x5c, 0xfc);
        String s = hex.trim().replace("#", "");
        try {
            if (s.length() == 3) {
                int r = Integer.parseInt(s.substring(0, 1).repeat(2), 16);
                int gr = Integer.parseInt(s.substring(1, 2).repeat(2), 16);
                int b = Integer.parseInt(s.substring(2, 3).repeat(2), 16);
                return new Color(r, gr, b);
            }
            if (s.length() >= 6) {
                int r = Integer.parseInt(s.substring(0, 2), 16);
                int gr = Integer.parseInt(s.substring(2, 4), 16);
                int b = Integer.parseInt(s.substring(4, 6), 16);
                return new Color(r, gr, b);
            }
        } catch (NumberFormatException ignored) {
            // fall through to default
        }
        return new Color(0x7c, 0x5c, 0xfc);
    }

}
