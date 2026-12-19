package com.reelo.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermission;
import java.nio.file.attribute.PosixFilePermissions;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.Set;

/**
 * AES-256-GCM encryption for sensitive settings at rest. Prefer supplying
 * REELO_SECRET_KEY (base64, 32 bytes) from a secret manager in production. When
 * absent, a random key is generated once at storage/.reelo-master.key with 0600
 * permissions so local installs are encrypted without configuration.
 */
@Service
public class EncryptionService {
    private static final Logger log = LoggerFactory.getLogger(EncryptionService.class);
    private static final String PREFIX = "enc:v1:";
    private static final int IV_BYTES = 12;
    private static final int TAG_BITS = 128;
    private static final SecureRandom RNG = new SecureRandom();
    private static final Set<PosixFilePermission> OWNER_ONLY = PosixFilePermissions.fromString("rw-------");

    private final SecretKey key;

    public EncryptionService(StorageService storage,
                             @Value("${app.security.secret-key:${REELO_SECRET_KEY:}}") String configuredKey) throws IOException {
        this.key = new SecretKeySpec(resolveKey(storage.getRoot(), configuredKey), "AES");
    }

    private static byte[] resolveKey(Path storageRoot, String configured) throws IOException {
        if (configured != null && !configured.isBlank()) {
            byte[] decoded;
            try {
                decoded = Base64.getDecoder().decode(configured.trim());
            } catch (IllegalArgumentException e) {
                throw new IllegalStateException("REELO_SECRET_KEY must be base64-encoded 32-byte key material");
            }
            if (decoded.length != 32) {
                throw new IllegalStateException("REELO_SECRET_KEY must decode to exactly 32 bytes (AES-256)");
            }
            return decoded;
        }

        Path keyFile = storageRoot.resolve(".reelo-master.key");
        if (Files.exists(keyFile)) {
            byte[] decoded;
            try {
                decoded = Base64.getDecoder().decode(Files.readString(keyFile, StandardCharsets.UTF_8).trim());
            } catch (IllegalArgumentException e) {
                throw new IllegalStateException("Local encryption key file is corrupt: " + keyFile);
            }
            if (decoded.length != 32) {
                throw new IllegalStateException("Local encryption key file has invalid length: " + keyFile);
            }
            restrictPermissions(keyFile);
            return decoded;
        }

        try {
            KeyGenerator generator = KeyGenerator.getInstance("AES");
            generator.init(256, RNG);
            byte[] generated = generator.generateKey().getEncoded();
            Files.writeString(keyFile, Base64.getEncoder().encodeToString(generated), StandardCharsets.UTF_8);
            restrictPermissions(keyFile);
            log.warn("Generated local credential-encryption key at {}. For production set REELO_SECRET_KEY "
                    + "from a secret manager and back the key up.", keyFile);
            return generated;
        } catch (java.security.GeneralSecurityException e) {
            throw new IllegalStateException("Unable to generate AES-256 key", e);
        }
    }

    private static void restrictPermissions(Path file) {
        try {
            Files.setPosixFilePermissions(file, OWNER_ONLY);
        } catch (UnsupportedOperationException | IOException ignored) {
            // Non-POSIX filesystems: best effort only.
        }
    }

    public static boolean isEncrypted(String value) {
        return value != null && value.startsWith(PREFIX);
    }

    /** Returns an authenticated-encryption token carrying a fresh random IV. */
    public String encrypt(String plaintext) {
        try {
            byte[] iv = new byte[IV_BYTES];
            RNG.nextBytes(iv);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, iv));
            byte[] ciphertext = cipher.doFinal(plaintext.getBytes(StandardCharsets.UTF_8));
            byte[] combined = new byte[iv.length + ciphertext.length];
            System.arraycopy(iv, 0, combined, 0, iv.length);
            System.arraycopy(ciphertext, 0, combined, iv.length, ciphertext.length);
            return PREFIX + Base64.getEncoder().encodeToString(combined);
        } catch (java.security.GeneralSecurityException e) {
            throw new IllegalStateException("Credential encryption failed", e);
        }
    }

    /** Verifies the GCM tag and decrypts a token produced by {@link #encrypt(String)}. */
    public String decrypt(String token) {
        if (!isEncrypted(token)) throw new IllegalArgumentException("Value is not an encrypted token");
        try {
            byte[] combined = Base64.getDecoder().decode(token.substring(PREFIX.length()));
            if (combined.length <= IV_BYTES) throw new IllegalArgumentException("Encrypted token is too short");
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, combined, 0, IV_BYTES));
            byte[] plain = cipher.doFinal(combined, IV_BYTES, combined.length - IV_BYTES);
            return new String(plain, StandardCharsets.UTF_8);
        } catch (java.security.GeneralSecurityException | IllegalArgumentException e) {
            throw new IllegalArgumentException("Encrypted value could not be authenticated or decrypted", e);
        }
    }
}
