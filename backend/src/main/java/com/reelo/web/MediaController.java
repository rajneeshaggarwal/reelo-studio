package com.reelo.web;

import com.reelo.dto.MediaAssetResponse;
import com.reelo.model.MediaAsset;
import com.reelo.service.AuditService;
import com.reelo.service.MediaService;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.util.List;

@RestController
@RequestMapping("/api")
public class MediaController {

    private final MediaService media;
    private final AuditService audit;

    public MediaController(MediaService media, AuditService audit) {
        this.media = media;
        this.audit = audit;
    }

    @GetMapping("/projects/{projectId}/media")
    public List<MediaAssetResponse> list(@PathVariable String projectId) {
        return media.list(projectId).stream().map(MediaAssetResponse::from).toList();
    }

    @PostMapping("/projects/{projectId}/media")
    public MediaAssetResponse upload(@PathVariable String projectId,
                                     @RequestParam("file") MultipartFile file) throws IOException {
        MediaAsset asset = media.upload(projectId, file);
        audit.record("media.uploaded", "media", asset.getId(),
                "Uploaded '" + asset.getOriginalName() + "' (" + asset.getSizeBytes() + " bytes) to project " + projectId);
        return MediaAssetResponse.from(asset);
    }

    @DeleteMapping("/media/{id}")
    public ResponseEntity<Void> delete(@PathVariable String id) {
        media.delete(id);
        audit.record("media.deleted", "media", id, "Deleted media asset");
        return ResponseEntity.noContent().build();
    }
}
