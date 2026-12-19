package com.reelo;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.ActiveProfiles;

import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertFalse;

/**
 * Regression coverage over a real HTTP server (not MockMvc) for the browser's CSRF
 * flow. The SPA reads REELO_CSRF from document.cookie and echoes it in X-CSRF-Token.
 * SessionManagementFilter previously treated every opaque-token-authenticated
 * request as a new login and expired that cookie after the first successful write,
 * so the second consecutive POST failed with 403. MockMvc's csrf() helper masked it.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "spring.datasource.url=jdbc:h2:mem:reelo-csrf-flow;DB_CLOSE_DELAY=-1",
        "app.storage.root=target/test-storage-csrf-flow"
})
@ActiveProfiles("test")
class CsrfCookieFlowIntegrationTest {

    @LocalServerPort
    int port;

    @Test
    void csrfCookieSurvivesRepeatedAuthenticatedMutations() throws Exception {
        CookieManager cookies = new CookieManager(null, CookiePolicy.ACCEPT_ALL);
        HttpClient client = HttpClient.newBuilder()
                .cookieHandler(cookies)
                .version(HttpClient.Version.HTTP_1_1)
                .build();
        URI base = URI.create("http://127.0.0.1:" + port);

        HttpResponse<String> status = client.send(HttpRequest.newBuilder(base.resolve("/api/auth/status")).GET().build(),
                HttpResponse.BodyHandlers.ofString());
        assertEquals(200, status.statusCode());
        String csrf = cookieValue(cookies, "REELO_CSRF");
        assertNotNull(csrf, "GET /api/auth/status must issue the readable CSRF cookie");

        HttpResponse<String> setup = client.send(HttpRequest.newBuilder(base.resolve("/api/auth/setup"))
                        .header("Content-Type", "application/json")
                        .header("X-CSRF-Token", csrf)
                        .POST(HttpRequest.BodyPublishers.ofString(
                                "{\"name\":\"CSRF Test Admin\",\"email\":\"csrf-flow@example.com\",\"password\":\"Reelo#CsrfFlow2026!\"}"))
                        .build(),
                HttpResponse.BodyHandlers.ofString());
        assertEquals(201, setup.statusCode(), setup.body());
        assertNotNull(cookieValue(cookies, "REELO_SESSION"), "setup must establish the HttpOnly session cookie");

        // Three consecutive authenticated writes with the SAME readable CSRF cookie.
        for (int i = 1; i <= 3; i++) {
            String currentCsrf = cookieValue(cookies, "REELO_CSRF");
            assertNotNull(currentCsrf, "CSRF cookie disappeared before write " + i);
            HttpResponse<String> write = client.send(HttpRequest.newBuilder(base.resolve("/api/projects"))
                            .header("Content-Type", "application/json")
                            .header("X-CSRF-Token", currentCsrf)
                            .POST(HttpRequest.BodyPublishers.ofString(
                                    "{\"name\":\"CSRF Keepalive " + i + "\",\"width\":1280,\"height\":720}"))
                            .build(),
                    HttpResponse.BodyHandlers.ofString());
            assertEquals(200, write.statusCode(), "write " + i + " rejected: " + write.body());
            List<String> setCookies = write.headers().allValues("set-cookie");
            assertFalse(setCookies.stream().anyMatch(v -> v.startsWith("REELO_CSRF=;")),
                    "a successful write must not expire REELO_CSRF: " + setCookies);
            assertEquals(currentCsrf, cookieValue(cookies, "REELO_CSRF"),
                    "CSRF cookie must remain unchanged after write " + i);
        }

        // Session still resolves after writes moved ApiAuthFilter after SessionManagementFilter.
        String session = cookieValue(cookies, "REELO_SESSION");
        HttpResponse<String> list = client.send(HttpRequest.newBuilder(base.resolve("/api/projects"))
                        .header("Cookie", "REELO_SESSION=" + session + "; REELO_CSRF=" + cookieValue(cookies, "REELO_CSRF"))
                        .GET().build(),
                HttpResponse.BodyHandlers.ofString());
        assertEquals(200, list.statusCode());
        assertEquals(true, list.body().contains("CSRF Keepalive 1")
                && list.body().contains("CSRF Keepalive 2") && list.body().contains("CSRF Keepalive 3"));
    }

    private static String cookieValue(CookieManager cookies, String name) {
        return cookies.getCookieStore().getCookies().stream()
                .filter(c -> name.equals(c.getName()))
                .map(java.net.HttpCookie::getValue)
                .findFirst().orElse(null);
    }
}
