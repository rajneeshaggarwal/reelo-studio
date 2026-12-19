package com.reelo.service;

import com.reelo.model.MediaAsset;
import com.reelo.model.MediaType;
import com.reelo.repo.MediaAssetRepository;
import com.reelo.web.NotFoundException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Duration;
import java.util.List;

@Service
public class MediaService {

    private static final Logger log = LoggerFactory.getLogger(MediaService.class);

    private final MediaAssetRepository assets;
    private final StorageService storage;
    private final FfmpegService ffmpeg;
    private final ProjectService projects;

    public MediaService(MediaAssetRepository assets, StorageService storage,
                        FfmpegService ffmpeg, ProjectService projects) {
        this.assets = assets;
        this.storage = storage;
        this.ffmpeg = ffmpeg;
        this.projects = projects;
    }

    @Transactional(readOnly = true)
    public List<MediaAsset> list(String projectId) {
        projects.get(projectId); // validates existence
        return assets.findAllByProjectIdOrderByCreatedAtAsc(projectId);
    }

    @Transactional
    public MediaAsset upload(String projectId, MultipartFile file) throws IOException {
        projects.get(projectId); // validates existence

        if (file == null || file.isEmpty()) {
            throw new IllegalArgumentException("Uploaded file is empty");
        }

        MediaType type = MediaType.fromMime(file.getContentType());
        MediaAsset asset = MediaAsset.create(projectId, file.getOriginalFilename(), type,
                file.getContentType(), file.getSize());

        String ext = StorageService.extensionOf(file.getOriginalFilename(),
                type == MediaType.AUDIO ? "mp3" : type == MediaType.IMAGE ? "jpg" : "mp4");
        String storedName = asset.getId() + "." + ext;
        Path stored = storage.store(file, storedName);
        asset.setStoredFilename(storedName);

        // Probe duration + dimensions via ffprobe (graceful if unavailable)
        FfmpegService.Probe probe = ffmpeg.probe(stored);
        asset.setDurationSec(probe.durationSec());
        asset.setWidth(probe.width());
        asset.setHeight(probe.height());

        // Generate a thumbnail for video/image
        if (type != MediaType.AUDIO) {
            String thumbName = asset.getId() + ".jpg";
            Path thumbPath = storage.thumbnailPath(thumbName);
            double at = Math.min(1.0, Math.max(0.0, probe.durationSec() / 2.0));
            boolean ok = ffmpeg.thumbnail(stored, thumbPath, at, 320);
            if (ok) {
                asset.setThumbnailFilename(thumbName);
            }
        }

        log.info("Uploaded media {} ({}s) for project {}", asset.getOriginalName(),
                asset.getDurationSec(), projectId);
        return assets.save(asset);
    }

    /** Import an already-generated local file (e.g. a TTS voiceover) as a project media asset. */
    @Transactional
    public MediaAsset importFile(String projectId, Path src, String originalName,
                                 MediaType type, String mime) throws IOException {
        projects.get(projectId); // validates existence
        MediaAsset asset = MediaAsset.create(projectId, originalName, type, mime, Files.size(src));
        String ext = StorageService.extensionOf(originalName,
                type == MediaType.AUDIO ? "m4a" : type == MediaType.IMAGE ? "jpg" : "mp4");
        String storedName = asset.getId() + "." + ext;
        Path target = storage.mediaPath(storedName);
        Files.copy(src, target, StandardCopyOption.REPLACE_EXISTING);
        asset.setStoredFilename(storedName);

        FfmpegService.Probe probe = ffmpeg.probe(target);
        asset.setDurationSec(probe.durationSec());
        asset.setWidth(probe.width());
        asset.setHeight(probe.height());
        return assets.save(asset);
    }

    /**
     * Download a remote media URL (e.g. a stock clip) and ingest it as a project
     * asset: store, probe duration/dimensions, and cut a thumbnail — the same
     * treatment an uploaded file gets. The caller is responsible for validating
     * the URL host (see StockController) to avoid SSRF.
     */
    @Transactional
    public MediaAsset importFromUrl(String projectId, String url, MediaType type,
                                    String originalName) throws IOException {
        projects.get(projectId); // validates existence
        Path tmp = Files.createTempFile("reelo-stock-", "");
        try {
            HttpClient http = HttpClient.newBuilder()
                    .connectTimeout(Duration.ofSeconds(15))
                    .followRedirects(HttpClient.Redirect.NORMAL)
                    .sslContext(SystemTls.sslContext())
                    .build();
            HttpRequest req = HttpRequest.newBuilder(URI.create(url))
                    .timeout(Duration.ofSeconds(120))
                    .header("User-Agent", "Reelo/1.0")
                    .GET().build();
            HttpResponse<Path> res = http.send(req, HttpResponse.BodyHandlers.ofFile(tmp));
            if (res.statusCode() / 100 != 2) {
                throw new IOException("Stock download failed: HTTP " + res.statusCode());
            }
            MediaAsset asset = MediaAsset.create(projectId, originalName, type,
                    type == MediaType.IMAGE ? "image/jpeg" : type == MediaType.AUDIO ? "audio/mpeg" : "video/mp4",
                    Files.size(tmp));
            String ext = StorageService.extensionOf(originalName,
                    type == MediaType.AUDIO ? "mp3" : type == MediaType.IMAGE ? "jpg" : "mp4");
            String storedName = asset.getId() + "." + ext;
            Path target = storage.mediaPath(storedName);
            Files.copy(tmp, target, StandardCopyOption.REPLACE_EXISTING);
            asset.setStoredFilename(storedName);

            FfmpegService.Probe probe = ffmpeg.probe(target);
            asset.setDurationSec(probe.durationSec());
            asset.setWidth(probe.width());
            asset.setHeight(probe.height());

            if (type != MediaType.AUDIO) {
                String thumbName = asset.getId() + ".jpg";
                // Images are a single frame — grab frame 0. (ffprobe can report a
                // spurious ~0.04s "duration" for a JPEG, and seeking past it yields
                // no frame.) For video, grab the midpoint.
                double at = (type == MediaType.IMAGE || probe.durationSec() <= 0.1)
                        ? 0.0 : Math.min(1.0, probe.durationSec() / 2.0);
                if (ffmpeg.thumbnail(target, storage.thumbnailPath(thumbName), at, 320)) {
                    asset.setThumbnailFilename(thumbName);
                }
            }
            log.info("Imported stock media {} ({}s) for project {}", originalName,
                    asset.getDurationSec(), projectId);
            return assets.save(asset);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IOException("Stock download interrupted", e);
        } finally {
            Files.deleteIfExists(tmp);
        }
    }

    @Transactional(readOnly = true)
    public MediaAsset get(String id) {
        return assets.findById(id)
                .orElseThrow(() -> new NotFoundException("Media not found: " + id));
    }

    @Transactional
    public void delete(String id) {
        MediaAsset asset = get(id);
        if (asset.getStoredFilename() != null) {
            storage.deleteQuietly(storage.mediaPath(asset.getStoredFilename()));
        }
        if (asset.getThumbnailFilename() != null) {
            storage.deleteQuietly(storage.thumbnailPath(asset.getThumbnailFilename()));
        }
        assets.delete(asset);
    }
}
