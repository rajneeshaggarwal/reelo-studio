package com.reelo.service;

import com.reelo.config.StorageProperties;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class SettingsEncryptionMigrationTest {

    @TempDir
    Path tempDir;

    @Test
    void legacyPlaintextProviderSettingsAreEncryptedAndRoundTrip() throws Exception {
        StorageProperties props = new StorageProperties();
        props.setRoot(tempDir.toString());
        StorageService storage = new StorageService(props);
        storage.init();
        ObjectMapper mapper = new ObjectMapper();
        EncryptionService encryption = new EncryptionService(storage, "");

        String legacySecret = "legacy-plaintext-provider-key";
        Path file = tempDir.resolve("settings.json");
        Files.writeString(file, "{\"pexels:key\":\"" + legacySecret + "\"}");

        SettingsService settings = new SettingsService(storage, mapper, encryption);
        assertEquals(legacySecret, settings.credential("pexels").orElseThrow().value());
        String persisted = Files.readString(file);
        assertFalse(persisted.contains(legacySecret), "legacy plaintext must be migrated immediately");
        assertTrue(persisted.contains("enc:v1:"));

        // A fresh service instance decrypts the migrated value using the same key.
        SettingsService reopened = new SettingsService(storage, mapper, encryption);
        assertEquals("key", reopened.method("pexels"));
        assertEquals(legacySecret, reopened.credential("pexels").orElseThrow().value());
        assertTrue(Files.readString(file).contains("enc:v1:"));
    }
}
