package com.reelo.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.attribute.PosixFilePermissions;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Stores per-provider credentials set from the UI, persisted to storage/settings.json.
 * Each provider can be connected either by API "key" or by "account" (OAuth bearer token).
 * Values are AES-256-GCM encrypted at rest; legacy plaintext entries are migrated on load.
 * Credentials are only ever sent to the provider's own API and are never returned by status APIs.
 */
@Service
public class SettingsService {

    private static final Logger log = LoggerFactory.getLogger(SettingsService.class);

    /** mode = "key" (x-api-key) or "account" (OAuth Bearer). */
    public record Credential(String mode, String value) {
    }

    private final Path file;
    private final ObjectMapper mapper;
    private final EncryptionService encryption;
    // keyed by "<provider>:<mode>" e.g. "anthropic:key" / "anthropic:account"
    private final Map<String, String> store = new ConcurrentHashMap<>();

    public SettingsService(StorageService storage, ObjectMapper mapper, EncryptionService encryption) {
        this.mapper = mapper;
        this.encryption = encryption;
        this.file = storage.getRoot().resolve("settings.json");
        load();
    }

    private void load() {
        try {
            if (Files.exists(file)) {
                Map<String, String> m = mapper.readValue(file.toFile(), new TypeReference<>() {});
                boolean migrated = false;
                for (Map.Entry<String, String> entry : m.entrySet()) {
                    String k = entry.getKey();
                    String v = entry.getValue();
                    if (v == null || v.isBlank()) continue;
                    if (EncryptionService.isEncrypted(v)) {
                        try {
                            store.put(k, encryption.decrypt(v));
                        } catch (IllegalArgumentException e) {
                            // Fail closed for tampered/corrupt values, without logging secret material.
                            log.warn("Could not decrypt stored credential for {}; reconnect the provider", k);
                        }
                    } else {
                        store.put(k, v);
                        migrated = true;
                    }
                }
                if (migrated) {
                    log.info("Migrating legacy plaintext provider settings to AES-256-GCM at rest");
                    save();
                }
            }
        } catch (Exception e) {
            log.warn("Could not read settings.json: {}", e.getMessage());
        }
    }

    private void save() {
        try {
            Map<String, String> encrypted = new ConcurrentHashMap<>();
            store.forEach((k, v) -> {
                if (v != null && !v.isBlank()) encrypted.put(k, encryption.encrypt(v));
            });
            Path tmp = file.resolveSibling("settings.json.tmp");
            Files.writeString(tmp, mapper.writerWithDefaultPrettyPrinter().writeValueAsString(encrypted));
            try {
                Files.setPosixFilePermissions(tmp, PosixFilePermissions.fromString("rw-------"));
            } catch (UnsupportedOperationException ignored) {
                // non-POSIX filesystem
            }
            try {
                Files.move(tmp, file, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
            } catch (java.nio.file.AtomicMoveNotSupportedException e) {
                Files.move(tmp, file, StandardCopyOption.REPLACE_EXISTING);
            }
        } catch (Exception e) {
            log.warn("Could not write settings.json: {}", e.getMessage());
        }
    }

    /** Returns the active credential (account preferred over key) if one is set. */
    public Optional<Credential> credential(String provider) {
        String acc = store.get(provider + ":account");
        if (acc != null && !acc.isBlank()) return Optional.of(new Credential("account", acc));
        String key = store.get(provider + ":key");
        if (key != null && !key.isBlank()) return Optional.of(new Credential("key", key));
        return Optional.empty();
    }

    public boolean isConnected(String provider) {
        return credential(provider).isPresent();
    }

    /** Which method is connected, or null. */
    public String method(String provider) {
        return credential(provider).map(Credential::mode).orElse(null);
    }

    /** Set one method's value and clear the other so only one is active. */
    public void setCredential(String provider, String mode, String value) {
        String m = "account".equalsIgnoreCase(mode) ? "account" : "key";
        String other = m.equals("account") ? "key" : "account";
        store.remove(provider + ":" + other);
        if (value == null || value.isBlank()) {
            store.remove(provider + ":" + m);
        } else {
            store.put(provider + ":" + m, value.trim());
        }
        save();
    }

    public void clear(String provider) {
        store.remove(provider + ":key");
        store.remove(provider + ":account");
        save();
    }
}
