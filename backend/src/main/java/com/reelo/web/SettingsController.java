package com.reelo.web;

import com.reelo.service.AuditService;
import com.reelo.service.OAuthService;
import com.reelo.service.SettingsService;
import com.reelo.service.assist.ClaudePlanner;
import com.fasterxml.jackson.annotation.JsonInclude;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

@RestController
@RequestMapping("/api/settings")
public class SettingsController {

    private final SettingsService settings;
    private final OAuthService oauth;
    private final ClaudePlanner claude;
    private final AuditService audit;

    public SettingsController(SettingsService settings, OAuthService oauth, ClaudePlanner claude, AuditService audit) {
        this.settings = settings;
        this.oauth = oauth;
        this.claude = claude;
        this.audit = audit;
    }

    private ProviderStatus statusFor(String id) {
        return new ProviderStatus(settings.isConnected(id), settings.method(id), oauth.isConfigured(id), null, null);
    }

    /** Connection status per provider — connected flag, active method, browser-sign-in availability. */
    @GetMapping("/providers")
    public Map<String, ProviderStatus> providers() {
        return Map.of(
                "anthropic", statusFor("anthropic"),
                "pexels", statusFor("pexels"),
                "jamendo", statusFor("jamendo"));
    }

    @PutMapping("/providers/{id}")
    public ProviderStatus connect(@PathVariable String id, @RequestBody ConnectRequest body) {
        String method = body.method() == null ? "key" : ("account".equalsIgnoreCase(body.method()) ? "account" : "key");
        settings.setCredential(id, method, body.value());
        // Audit only the provider and method; the credential value is never logged.
        audit.record("settings.provider.connected", "provider", id, "Connected provider using method " + method);
        // For Anthropic, live-verify so an invalid key/token is caught immediately.
        if ("anthropic".equals(id) && settings.isConnected(id)) {
            String err = claude.verify();
            return new ProviderStatus(true, settings.method(id), oauth.isConfigured(id), err == null, err);
        }
        return statusFor(id);
    }

    @DeleteMapping("/providers/{id}")
    public ResponseEntity<Void> disconnect(@PathVariable String id) {
        settings.clear(id);
        audit.record("settings.provider.disconnected", "provider", id, "Removed stored provider credential");
        return ResponseEntity.noContent().build();
    }

    public record ConnectRequest(String method, String value) {
    }

    /** verified/verifyError are only populated on connect (a live check); null on plain status reads. */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record ProviderStatus(boolean connected, String method, boolean oauthAvailable,
                                 Boolean verified, String verifyError) {
    }
}
