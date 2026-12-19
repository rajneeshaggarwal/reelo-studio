package com.reelo.web;

import com.reelo.service.OAuthService;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

@RestController
@RequestMapping("/api/oauth")
public class OAuthController {

    private final OAuthService oauth;

    public OAuthController(OAuthService oauth) {
        this.oauth = oauth;
    }

    /** Start a "Sign in" flow. 409 if no OAuth client is configured for the provider. */
    @PostMapping("/{provider}/start")
    public ResponseEntity<Map<String, String>> start(@PathVariable String provider) {
        try {
            return ResponseEntity.ok(oauth.start(provider));
        } catch (IllegalStateException e) {
            return ResponseEntity.status(409).body(Map.of("error", "not-configured"));
        }
    }

    /** Frontend polls this while the popup is open. */
    @GetMapping("/{sessionId}/status")
    public Map<String, String> status(@PathVariable String sessionId) {
        return oauth.status(sessionId)
                .map(s -> Map.of("status", s.status(), "error", s.error() == null ? "" : s.error()))
                .orElse(Map.of("status", "unknown", "error", ""));
    }

    /** The OAuth redirect target — exchanges the code and shows a close-me page. */
    @GetMapping(value = "/callback", produces = MediaType.TEXT_HTML_VALUE)
    public ResponseEntity<String> callback(@RequestParam(required = false) String code,
                                           @RequestParam(required = false) String state,
                                           @RequestParam(required = false) String error) {
        boolean ok = error == null && oauth.handleCallback(code, state);
        String title = ok ? "Signed in to Reelo" : "Sign-in failed";
        String msg = ok
                ? "You're connected. You can close this tab and return to Reelo."
                : "Couldn't complete sign-in" + (error != null ? " (" + escape(error) + ")" : "") + ". Close this tab and try again.";
        String html = """
                <!doctype html><html><head><meta charset="utf-8"><title>%s</title>
                <style>body{font-family:system-ui;background:#17141f;color:#f3f1f8;display:flex;
                align-items:center;justify-content:center;height:100vh;margin:0}
                .c{text-align:center;max-width:380px;padding:32px}
                .b{width:48px;height:48px;border-radius:14px;margin:0 auto 18px;
                background:linear-gradient(135deg,#7c5cfc,#e255a0)}
                h1{font-size:20px;margin:0 0 8px}p{color:#a99fbd;line-height:1.5}</style></head>
                <body><div class="c"><div class="b"></div><h1>%s</h1><p>%s</p></div>
                <script>setTimeout(()=>window.close(),2500)</script></body></html>
                """.formatted(title, title, msg);
        return ResponseEntity.ok(html);
    }

    private static String escape(String s) {
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;");
    }
}
