package com.reelo.service;

import com.reelo.config.StorageProperties;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermission;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class EncryptionServiceTest {

    @TempDir
    Path tempDir;

    private StorageService storage(Path root) throws Exception {
        StorageProperties props = new StorageProperties();
        props.setRoot(root.toString());
        StorageService storage = new StorageService(props);
        storage.init();
        return storage;
    }

    @Test
    void generatesLocalKeyEncryptsWithFreshIvAndRejectsTampering() throws Exception {
        StorageService storage = storage(tempDir);
        EncryptionService encryption = new EncryptionService(storage, "");

        Path keyFile = tempDir.resolve(".reelo-master.key");
        assertTrue(Files.exists(keyFile));
        assertFalse(Files.readString(keyFile).isBlank());
        // On POSIX filesystems the generated key is owner-read/write only.
        try {
            Set<PosixFilePermission> perms = Files.getPosixFilePermissions(keyFile);
            assertEquals(Set.of(PosixFilePermission.OWNER_READ, PosixFilePermission.OWNER_WRITE), perms);
        } catch (UnsupportedOperationException ignored) {
            // Non-POSIX test host.
        }

        String secret = "sk-ant-api03-example-secret-value";
        String first = encryption.encrypt(secret);
        String second = encryption.encrypt(secret);
        assertTrue(first.startsWith("enc:v1:"));
        assertNotEquals(first, second, "random IV must make ciphertext non-deterministic");
        assertFalse(first.contains(secret));
        assertEquals(secret, encryption.decrypt(first));
        assertEquals(secret, encryption.decrypt(second));

        // Flip one character in the authenticated ciphertext: GCM must reject it.
        int middle = first.length() / 2;
        char replacement = first.charAt(middle) == 'A' ? 'B' : 'A';
        String tampered = first.substring(0, middle) + replacement + first.substring(middle + 1);
        assertThrows(IllegalArgumentException.class, () -> encryption.decrypt(tampered));
        assertThrows(IllegalArgumentException.class, () -> encryption.decrypt("plaintext"));

        // A second service instance with the same key file decrypts existing data.
        EncryptionService restarted = new EncryptionService(storage, "");
        assertEquals(secret, restarted.decrypt(first));

        // Configured external keys must be base64-encoded AES-256 material.
        String configured = "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=";
        EncryptionService external = new EncryptionService(storage, configured);
        assertThrows(IllegalStateException.class, () -> new EncryptionService(storage, "not-base64!!"));
        assertThrows(IllegalStateException.class, () -> new EncryptionService(storage, "c2hvcnQ="));
        // External-key encryption is independent of the generated local key file.
        assertEquals(secret, external.decrypt(external.encrypt(secret)));
    }
}
