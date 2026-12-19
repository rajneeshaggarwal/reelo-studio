package com.reelo.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Duration;
import java.util.Base64;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Real OAuth 2.0 Authorization-Code + PKCE flow with a local loopback callback.
 *
 * Endpoints are configurable (app.oauth.anthropic.*). Anthropic does not publish a
 * third-party "Sign in with Claude" flow, so these are blank by default — the flow is
 * fully functional the moment a compliant provider's OAuth client details are supplied.
 */
@Service
public class OAuthService {

    private static final Logger log = LoggerFactory.getLogger(OAuthService.class);

    public record Session(String provider, String state, String verifier, String status, String error) {
        Session withStatus(String s, String err) {
            return new Session(provider, state, verifier, s, err);
        }
    }

    private final SettingsService settings;
    private final ObjectMapper mapper;
    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10)).sslContext(SystemTls.sslContext()).build();
    private final SecureRandom rng = new SecureRandom();
    private final Map<String, Session> sessions = new ConcurrentHashMap<>();

    @Value("${app.oauth.anthropic.authorize-url:}")
    private String authorizeUrl;
    @Value("${app.oauth.anthropic.token-url:}")
    private String tokenUrl;
    @Value("${app.oauth.anthropic.client-id:}")
    private String clientId;
    @Value("${app.oauth.anthropic.client-secret:}")
    private String clientSecret;
    @Value("${app.oauth.anthropic.scope:}")
    private String scope;
    @Value("${app.oauth.anthropic.redirect-uri:http://localhost:8080/api/oauth/callback}")
    private String redirectUri;

    public OAuthService(SettingsService settings, ObjectMapper mapper) {
        this.settings = settings;
        this.mapper = mapper;
    }

    public boolean isConfigured(String provider) {
        return "anthropic".equals(provider)
                && !authorizeUrl.isBlank() && !tokenUrl.isBlank() && !clientId.isBlank();
    }

    /** Begin a sign-in: returns the sessionId + the authorize URL to open in the browser. */
    public Map<String, String> start(String provider) {
        if (!isConfigured(provider)) {
            throw new IllegalStateException("not-configured");
        }
        String verifier = randomUrlSafe(48);
        String challenge = sha256Challenge(verifier);
        String state = randomUrlSafe(24);
        String sessionId = randomUrlSafe(18);
        sessions.put(sessionId, new Session(provider, state, verifier, "pending", null));

        String url = authorizeUrl + (authorizeUrl.contains("?") ? "&" : "?")
                + "response_type=code"
                + "&client_id=" + enc(clientId)
                + "&redirect_uri=" + enc(redirectUri)
                + "&state=" + enc(state)
                + "&code_challenge=" + enc(challenge)
                + "&code_challenge_method=S256"
                + (scope.isBlank() ? "" : "&scope=" + enc(scope));
        return Map.of("sessionId", sessionId, "authorizeUrl", url);
    }

    public Optional<Session> status(String sessionId) {
        return Optional.ofNullable(sessions.get(sessionId));
    }

    /** Handle the provider redirect: exchange the code (with PKCE) and store the token. */
    public boolean handleCallback(String code, String state) {
        Session session = sessions.values().stream()
                .filter(s -> s.state().equals(state)).findFirst().orElse(null);
        if (session == null || code == null || code.isBlank()) {
            return false;
        }
        String sessionId = sessions.entrySet().stream()
                .filter(e -> e.getValue() == session).map(Map.Entry::getKey).findFirst().orElse(null);
        try {
            String form = "grant_type=authorization_code"
                    + "&code=" + enc(code)
                    + "&redirect_uri=" + enc(redirectUri)
                    + "&client_id=" + enc(clientId)
                    + "&code_verifier=" + enc(session.verifier())
                    + (clientSecret.isBlank() ? "" : "&client_secret=" + enc(clientSecret));

            HttpRequest req = HttpRequest.newBuilder(URI.create(tokenUrl))
                    .timeout(Duration.ofSeconds(30))
                    .header("content-type", "application/x-www-form-urlencoded")
                    .header("accept", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(form))
                    .build();
            HttpResponse<String> resp = http.send(req, HttpResponse.BodyHandlers.ofString());
            if (resp.statusCode() / 100 != 2) {
                throw new IllegalStateException("token endpoint " + resp.statusCode() + ": " + resp.body());
            }
            JsonNode root = mapper.readTree(resp.body());
            String token = root.path("access_token").asText(null);
            if (token == null || token.isBlank()) token = root.path("key").asText(null); // some providers return {key}
            if (token == null || token.isBlank()) {
                throw new IllegalStateException("no access_token in response");
            }
            settings.setCredential(session.provider(), "account", token);
            if (sessionId != null) sessions.put(sessionId, session.withStatus("done", null));
            return true;
        } catch (Exception e) {
            log.warn("OAuth token exchange failed: {}", e.getMessage());
            if (sessionId != null) sessions.put(sessionId, session.withStatus("error", e.getMessage()));
            return false;
        }
    }

    // ---- PKCE helpers ----

    private String randomUrlSafe(int bytes) {
        byte[] b = new byte[bytes];
        rng.nextBytes(b);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(b);
    }

    private String sha256Challenge(String verifier) {
        try {
            byte[] d = MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.US_ASCII));
            return Base64.getUrlEncoder().withoutPadding().encodeToString(d);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private static String enc(String s) {
        return URLEncoder.encode(s, StandardCharsets.UTF_8);
    }
}
