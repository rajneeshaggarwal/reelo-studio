package com.reelo.service;

import com.reelo.config.StorageProperties;
import jakarta.annotation.PostConstruct;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.file.StandardCopyOption;

/** Owns the on-disk layout: storage/{media,thumbnails,exports}. */
@Service
public class StorageService {

    private final Path root;
    private final Path media;
    private final Path thumbnails;
    private final Path exports;

    public StorageService(StorageProperties props) {
        this.root = Paths.get(props.getRoot()).toAbsolutePath().normalize();
        this.media = root.resolve("media");
        this.thumbnails = root.resolve("thumbnails");
        this.exports = root.resolve("exports");
    }

    @PostConstruct
    public void init() throws IOException {
        Files.createDirectories(media);
        Files.createDirectories(thumbnails);
        Files.createDirectories(exports);
    }

    public Path getRoot() { return root; }
    public Path mediaDir() { return media; }
    public Path thumbnailsDir() { return thumbnails; }
    public Path exportsDir() { return exports; }

    public Path store(MultipartFile file, String storedFilename) throws IOException {
        Path target = media.resolve(storedFilename);
        try (InputStream in = file.getInputStream()) {
            Files.copy(in, target, StandardCopyOption.REPLACE_EXISTING);
        }
        return target;
    }

    public Path mediaPath(String filename) {
        return media.resolve(filename);
    }

    public Path thumbnailPath(String filename) {
        return thumbnails.resolve(filename);
    }

    public Path exportPath(String filename) {
        return exports.resolve(filename);
    }

    public void deleteQuietly(Path path) {
        if (path == null) return;
        try {
            Files.deleteIfExists(path);
        } catch (IOException ignored) {
            // best effort
        }
    }

    public static String extensionOf(String name, String fallback) {
        if (name == null) return fallback;
        int dot = name.lastIndexOf('.');
        if (dot < 0 || dot == name.length() - 1) return fallback;
        return name.substring(dot + 1).toLowerCase();
    }
}
