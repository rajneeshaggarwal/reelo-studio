package com.reelo;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.cookie;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;
import static org.junit.jupiter.api.Assertions.assertNotEquals;

/**
 * End-to-end verification of the enterprise controls: first-run bootstrap, session
 * cookies, CSRF, RBAC, lockout, revocation, encrypted settings and audit trails.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class EnterpriseSecurityIntegrationTest {

    private static final String ADMIN_EMAIL = "admin@example.com";
    private static final String ADMIN_PASSWORD = "Reelo#Admin2026!";
    private static final String EDITOR_EMAIL = "editor@example.com";
    private static final String EDITOR_PASSWORD = "Editor#Pass2026!";
    private static final String VIEWER_EMAIL = "viewer@example.com";
    private static final String VIEWER_PASSWORD = "Viewer#Pass2026!";
    private static final String LOCK_EMAIL = "locktest@example.com";
    private static final String LOCK_PASSWORD = "Locked#User2026!";

    @Autowired
    MockMvc mvc;

    @Autowired
    ObjectMapper json;

    private String body(Object value) throws Exception {
        return json.writeValueAsString(value);
    }

    @Test
    void enterpriseSecurityLifecycle() throws Exception {
        // --- Public surface, hardening headers and unauthenticated denial ---
        mvc.perform(get("/api/auth/status"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.initialized").value(false))
                .andExpect(jsonPath("$.authenticated").value(false))
                .andExpect(cookie().exists("REELO_CSRF"))
                .andExpect(cookie().httpOnly("REELO_CSRF", false))
                .andExpect(header().string("X-Content-Type-Options", "nosniff"))
                .andExpect(header().string("X-Frame-Options", "DENY"))
                .andExpect(header().string("Content-Security-Policy",
                        org.hamcrest.Matchers.containsString("default-src 'self'")))
                .andExpect(header().string("Referrer-Policy", "same-origin"))
                .andExpect(header().string("Permissions-Policy",
                        org.hamcrest.Matchers.containsString("camera=(self)")));

        mvc.perform(get("/api/projects")).andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.message").value("Authentication is required"));
        mvc.perform(get("/actuator/health")).andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("UP"))
                .andExpect(jsonPath("$.components").doesNotExist());
        mvc.perform(get("/actuator/prometheus")).andExpect(status().isUnauthorized());

        // --- First-run bootstrap validation and one-time setup ---
        mvc.perform(post("/api/auth/setup").with(csrf()).contentType(MediaType.APPLICATION_JSON)
                        .content(body(Map.of("name", "Admin User", "email", ADMIN_EMAIL, "password", "weak"))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("12-128")));

        MvcResult setup = mvc.perform(post("/api/auth/setup").with(csrf()).contentType(MediaType.APPLICATION_JSON)
                        .content(body(Map.of("name", "Admin User", "email", ADMIN_EMAIL, "password", ADMIN_PASSWORD))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.user.email").value(ADMIN_EMAIL))
                .andExpect(jsonPath("$.user.role").value("ADMIN"))
                .andExpect(jsonPath("$.user.passwordHash").doesNotExist())
                .andExpect(cookie().httpOnly("REELO_SESSION", true))
                .andExpect(header().string("Set-Cookie", org.hamcrest.Matchers.containsString("SameSite=Lax")))
                .andReturn();
        Cookie adminSession = setup.getResponse().getCookie("REELO_SESSION");
        assertThat(adminSession).isNotNull();
        assertThat(adminSession.getValue()).hasSizeGreaterThanOrEqualTo(40);

        mvc.perform(get("/api/auth/status").cookie(adminSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.initialized").value(true))
                .andExpect(jsonPath("$.authenticated").value(true))
                .andExpect(jsonPath("$.user.role").value("ADMIN"));

        // Bootstrap is impossible once an administrator exists.
        mvc.perform(post("/api/auth/setup").with(csrf()).contentType(MediaType.APPLICATION_JSON)
                        .content(body(Map.of("name", "Intruder", "email", "intruder@example.com", "password", ADMIN_PASSWORD))))
                .andExpect(status().isConflict());

        // --- CSRF: cookie-authenticated writes without the token are rejected ---
        mvc.perform(post("/api/projects").cookie(adminSession).contentType(MediaType.APPLICATION_JSON)
                        .content(body(Map.of("name", "No CSRF", "width", 1920, "height", 1080))))
                .andExpect(status().isForbidden());

        // --- ADMIN can provision users; responses never expose password hashes ---
        MvcResult editorCreated = mvc.perform(post("/api/admin/users").with(csrf()).cookie(adminSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body(Map.of("name", "Eddie Editor", "email", EDITOR_EMAIL,
                                "password", EDITOR_PASSWORD, "role", "EDITOR"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.role").value("EDITOR"))
                .andExpect(jsonPath("$.passwordHash").doesNotExist())
                .andReturn();
        String editorId = json.readTree(editorCreated.getResponse().getContentAsString()).get("id").asText();

        MvcResult viewerCreated = mvc.perform(post("/api/admin/users").with(csrf()).cookie(adminSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body(Map.of("name", "Vera Viewer", "email", VIEWER_EMAIL,
                                "password", VIEWER_PASSWORD, "role", "VIEWER"))))
                .andExpect(status().isOk()).andReturn();
        String viewerId = json.readTree(viewerCreated.getResponse().getContentAsString()).get("id").asText();

        // Duplicate email conflicts; bad password policy is a 400; invalid role is a 400.
        mvc.perform(post("/api/admin/users").with(csrf()).cookie(adminSession).contentType(MediaType.APPLICATION_JSON)
                        .content(body(Map.of("name", "Dup", "email", EDITOR_EMAIL, "password", EDITOR_PASSWORD, "role", "VIEWER"))))
                .andExpect(status().isConflict());
        mvc.perform(post("/api/admin/users").with(csrf()).cookie(adminSession).contentType(MediaType.APPLICATION_JSON)
                        .content(body(Map.of("name", "Weak", "email", "weak@example.com", "password", "tooshort", "role", "VIEWER"))))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/api/admin/users").with(csrf()).cookie(adminSession).contentType(MediaType.APPLICATION_JSON)
                        .content(body(Map.of("name", "Bad Role", "email", "badrole@example.com", "password", VIEWER_PASSWORD, "role", "SUPERUSER"))))
                .andExpect(status().isBadRequest());

        // --- Login issues independent opaque sessions ---
        Cookie editorSession = login(EDITOR_EMAIL, EDITOR_PASSWORD);
        Cookie viewerSession = login(VIEWER_EMAIL, VIEWER_PASSWORD);
        assertThat(editorSession.getValue()).isNotEqualTo(adminSession.getValue());
        assertThat(viewerSession.getValue()).isNotEqualTo(editorSession.getValue());

        // --- RBAC: EDITOR can create projects but cannot administer the workspace ---
        MvcResult projectCreated = mvc.perform(post("/api/projects").with(csrf()).cookie(editorSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body(Map.of("name", "Quarterly Launch", "width", 1920, "height", 1080, "fps", 30))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("Quarterly Launch"))
                .andReturn();
        String projectId = json.readTree(projectCreated.getResponse().getContentAsString()).get("id").asText();
        mvc.perform(get("/api/projects/" + projectId).cookie(editorSession)).andExpect(status().isOk());
        mvc.perform(get("/api/admin/users").cookie(editorSession)).andExpect(status().isForbidden());
        mvc.perform(get("/api/settings/providers").cookie(editorSession)).andExpect(status().isForbidden());
        mvc.perform(get("/actuator/metrics").cookie(editorSession)).andExpect(status().isForbidden());

        // --- RBAC: VIEWER is read-only ---
        mvc.perform(get("/api/projects").cookie(viewerSession)).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].name").value("Quarterly Launch"));
        mvc.perform(get("/api/projects/" + projectId).cookie(viewerSession)).andExpect(status().isOk());
        mvc.perform(post("/api/projects").with(csrf()).cookie(viewerSession).contentType(MediaType.APPLICATION_JSON)
                        .content(body(Map.of("name", "Should Fail"))))
                .andExpect(status().isForbidden());
        mvc.perform(put("/api/projects/" + projectId).with(csrf()).cookie(viewerSession)
                        .contentType(MediaType.APPLICATION_JSON).content(body(Map.of("name", "Hijacked"))))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/projects/" + projectId + "/export").with(csrf()).cookie(viewerSession)
                        .contentType(MediaType.APPLICATION_JSON).content(body(Map.of("format", "MP4", "resolution", "1080p", "fps", 30, "compression", "medium"))))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/admin/audit").cookie(viewerSession)).andExpect(status().isForbidden());

        // Admin-only observability and settings.
        mvc.perform(get("/actuator/metrics").cookie(adminSession)).andExpect(status().isOk());
        mvc.perform(get("/api/settings/providers").cookie(adminSession)).andExpect(status().isOk());

        // --- Provider credentials encrypted at rest and redacted from API/audit ---
        String providerSecret = "pxl_super_secret_value_123456789";
        mvc.perform(put("/api/settings/providers/pexels").with(csrf()).cookie(adminSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body(Map.of("method", "key", "value", providerSecret))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.connected").value(true));
        mvc.perform(get("/api/settings/providers").cookie(adminSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.pexels.connected").value(true))
                .andExpect(jsonPath("$.pexels.value").doesNotExist());
        Path settingsFile = Path.of("target/test-storage/settings.json");
        assertThat(Files.exists(settingsFile)).isTrue();
        String onDisk = Files.readString(settingsFile);
        assertThat(onDisk).doesNotContain(providerSecret).contains("enc:v1:");

        // --- Account lockout: three failures lock the account even for the right password ---
        mvc.perform(post("/api/admin/users").with(csrf()).cookie(adminSession).contentType(MediaType.APPLICATION_JSON)
                        .content(body(Map.of("name", "Lock Test", "email", LOCK_EMAIL, "password", LOCK_PASSWORD, "role", "EDITOR"))))
                .andExpect(status().isOk());
        mvc.perform(post("/api/auth/login").with(csrf()).contentType(MediaType.APPLICATION_JSON)
                        .content(body(Map.of("email", LOCK_EMAIL, "password", "WrongPassword#2026"))))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/auth/login").with(csrf()).contentType(MediaType.APPLICATION_JSON)
                        .content(body(Map.of("email", LOCK_EMAIL, "password", "WrongPassword#2026"))))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/auth/login").with(csrf()).contentType(MediaType.APPLICATION_JSON)
                        .content(body(Map.of("email", LOCK_EMAIL, "password", "WrongPassword#2026"))))
                .andExpect(status().isLocked());
        mvc.perform(post("/api/auth/login").with(csrf()).contentType(MediaType.APPLICATION_JSON)
                        .content(body(Map.of("email", LOCK_EMAIL, "password", LOCK_PASSWORD))))
                .andExpect(status().isLocked());
        mvc.perform(post("/api/auth/login").with(csrf()).contentType(MediaType.APPLICATION_JSON)
                        .content(body(Map.of("email", "nobody@example.com", "password", "WrongPassword#2026"))))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.message").value("Invalid email or password"));

        // --- Last-admin protection and self-lockout protection ---
        mvc.perform(patch("/api/admin/users/" + adminId(adminSession)).with(csrf()).cookie(adminSession)
                        .contentType(MediaType.APPLICATION_JSON).content(body(Map.of("active", false))))
                .andExpect(status().isConflict());
        mvc.perform(patch("/api/admin/users/" + adminId(adminSession)).with(csrf()).cookie(adminSession)
                        .contentType(MediaType.APPLICATION_JSON).content(body(Map.of("role", "EDITOR"))))
                .andExpect(status().isConflict());

        // --- Admin password reset revokes sessions and unlocks the account ---
        String lockId = userIdByEmail(adminSession, LOCK_EMAIL);
        String newLockPassword = "Unlocked#Fresh2026!";
        mvc.perform(post("/api/admin/users/" + lockId + "/reset-password").with(csrf()).cookie(adminSession)
                        .contentType(MediaType.APPLICATION_JSON).content(body(Map.of("password", newLockPassword))))
                .andExpect(status().isNoContent());
        Cookie unlockedSession = login(LOCK_EMAIL, newLockPassword);

        // --- Self-service password rotation issues a new cookie and revokes the old session ---
        String rotatedPassword = "Rotated#Fresh2026!";
        MvcResult rotated = mvc.perform(put("/api/auth/password").with(csrf()).cookie(unlockedSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body(Map.of("currentPassword", newLockPassword, "newPassword", rotatedPassword))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.user.email").value(LOCK_EMAIL))
                .andReturn();
        Cookie rotatedSession = rotated.getResponse().getCookie("REELO_SESSION");
        assertThat(rotatedSession).isNotNull();
        assertNotEquals(unlockedSession.getValue(), rotatedSession.getValue());
        mvc.perform(get("/api/projects").cookie(unlockedSession)).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/projects").cookie(rotatedSession)).andExpect(status().isOk());
        mvc.perform(post("/api/auth/logout").with(csrf()).cookie(rotatedSession)).andExpect(status().isNoContent());
        mvc.perform(get("/api/projects").cookie(rotatedSession)).andExpect(status().isUnauthorized());

        // --- Role change revokes live sessions immediately ---
        mvc.perform(patch("/api/admin/users/" + editorId).with(csrf()).cookie(adminSession)
                        .contentType(MediaType.APPLICATION_JSON).content(body(Map.of("role", "VIEWER"))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.role").value("VIEWER"));
        mvc.perform(get("/api/projects").cookie(editorSession)).andExpect(status().isUnauthorized());
        Cookie demotedSession = login(EDITOR_EMAIL, EDITOR_PASSWORD);
        mvc.perform(post("/api/projects").with(csrf()).cookie(demotedSession).contentType(MediaType.APPLICATION_JSON)
                        .content(body(Map.of("name", "No longer allowed"))))
                .andExpect(status().isForbidden());

        // --- Deactivation revokes sessions and blocks sign-in ---
        mvc.perform(patch("/api/admin/users/" + viewerId).with(csrf()).cookie(adminSession)
                        .contentType(MediaType.APPLICATION_JSON).content(body(Map.of("active", false))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.active").value(false));
        mvc.perform(get("/api/projects").cookie(viewerSession)).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/auth/login").with(csrf()).contentType(MediaType.APPLICATION_JSON)
                        .content(body(Map.of("email", VIEWER_EMAIL, "password", VIEWER_PASSWORD))))
                .andExpect(status().isUnauthorized());

        // --- Logout revokes the server-side session, not just the browser cookie ---
        mvc.perform(post("/api/auth/logout").with(csrf()).cookie(demotedSession))
                .andExpect(status().isNoContent())
                .andExpect(cookie().maxAge("REELO_SESSION", 0));
        mvc.perform(get("/api/projects").cookie(demotedSession)).andExpect(status().isUnauthorized());

        // --- Audit trail is complete, admin-only and never contains secrets ---
        MvcResult auditResult = mvc.perform(get("/api/admin/audit?limit=500").cookie(adminSession))
                .andExpect(status().isOk()).andReturn();
        String auditJson = auditResult.getResponse().getContentAsString();
        JsonNode events = json.readTree(auditJson);
        assertThat(events.isArray()).isTrue();
        assertThat(events.size()).isGreaterThan(10);
        String auditText = auditJson.toLowerCase();
        for (String action : new String[]{"auth.setup", "auth.login", "user.created", "user.updated",
                "user.password_reset", "project.created", "settings.provider.connected"}) {
            assertThat(auditText).as("audit action " + action).contains("\"action\":\"" + action + "\"");
        }
        assertThat(auditText).contains("\"outcome\":\"failure\"");
        // No raw passwords, provider credentials, password hashes or session tokens in the trail.
        for (String secret : new String[]{ADMIN_PASSWORD, EDITOR_PASSWORD, VIEWER_PASSWORD, LOCK_PASSWORD,
                newLockPassword, rotatedPassword, providerSecret, adminSession.getValue(), editorSession.getValue(),
                unlockedSession.getValue(), rotatedSession.getValue(), "$2a$", "$2b$"}) {
            assertThat(auditJson).doesNotContain(secret);
        }
        // Filters are exact-match and parameterized.
        mvc.perform(get("/api/admin/audit?action=auth.login&outcome=FAILURE").cookie(adminSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].action").value("auth.login"))
                .andExpect(jsonPath("$[0].outcome").value("FAILURE"));
    }

    private Cookie login(String email, String password) throws Exception {
        MvcResult result = mvc.perform(post("/api/auth/login").with(csrf()).contentType(MediaType.APPLICATION_JSON)
                        .content(body(Map.of("email", email, "password", password))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.user.email").value(email))
                .andReturn();
        Cookie session = result.getResponse().getCookie("REELO_SESSION");
        assertThat(session).isNotNull();
        return session;
    }

    private String adminId(Cookie adminSession) throws Exception {
        return userIdByEmail(adminSession, ADMIN_EMAIL);
    }

    private String userIdByEmail(Cookie adminSession, String email) throws Exception {
        MvcResult users = mvc.perform(get("/api/admin/users").cookie(adminSession))
                .andExpect(status().isOk()).andReturn();
        for (JsonNode node : json.readTree(users.getResponse().getContentAsString())) {
            if (email.equals(node.get("email").asText())) return node.get("id").asText();
        }
        throw new AssertionError("User not found: " + email);
    }
}
