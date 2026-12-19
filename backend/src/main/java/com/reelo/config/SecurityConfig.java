package com.reelo.config;

import com.reelo.security.ApiAuthFilter;
import com.reelo.security.CsrfCookieFilter;
import com.reelo.service.AuthService;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.session.NullAuthenticatedSessionStrategy;
import org.springframework.security.web.access.intercept.AuthorizationFilter;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfFilter;
import org.springframework.security.web.csrf.CsrfTokenRequestAttributeHandler;
import org.springframework.security.web.header.writers.ReferrerPolicyHeaderWriter;
import org.springframework.security.web.header.writers.StaticHeadersWriter;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import java.time.Instant;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Application security baseline:
 *  - deny-by-default authorization with ADMIN / EDITOR / VIEWER RBAC
 *  - opaque, revocable sessions in HttpOnly cookies (no server JSESSIONID)
 *  - cookie-authenticated mutations require the X-CSRF-Token double-submit value
 *  - JSON 401/403 responses instead of login-page redirects
 *  - hardened security headers and explicit credentialed CORS allow-list
 */
@Configuration
@EnableWebSecurity
@EnableMethodSecurity
public class SecurityConfig {

    public static final String CSRF_COOKIE = "REELO_CSRF";
    public static final String CSRF_HEADER = "X-CSRF-Token";

    @Bean
    public SecurityFilterChain securityFilterChain(
            HttpSecurity http,
            AuthService authService,
            ObjectMapper mapper,
            @Value("${app.security.cookie-name:REELO_SESSION}") String cookieName,
            @Value("${app.cors.allowed-origins}") String allowedOrigins) throws Exception {

        CookieCsrfTokenRepository csrfRepo = CookieCsrfTokenRepository.withHttpOnlyFalse();
        csrfRepo.setCookieName(CSRF_COOKIE);
        csrfRepo.setHeaderName(CSRF_HEADER);
        csrfRepo.setCookiePath("/");

        http
                .csrf(csrf -> csrf
                        .csrfTokenRepository(csrfRepo)
                        // Plain (non-XOR) handler lets the SPA echo the readable cookie value.
                        .csrfTokenRequestHandler(new CsrfTokenRequestAttributeHandler()))
                .cors(cors -> cors.configurationSource(corsConfigurationSource(allowedOrigins)))
                .httpBasic(AbstractHttpConfigurer::disable)
                .formLogin(AbstractHttpConfigurer::disable)
                .logout(AbstractHttpConfigurer::disable)
                .requestCache(AbstractHttpConfigurer::disable)
                // Sessions are opaque tokens resolved by ApiAuthFilter, not servlet sessions.
                // Suppress SessionManagementFilter's default post-authentication CSRF rotation:
                // it mistook every token-authenticated request for a new login and expired our
                // readable REELO_CSRF cookie after the first successful mutation.
                .sessionManagement(session -> session
                        .sessionCreationPolicy(SessionCreationPolicy.STATELESS)
                        .sessionAuthenticationStrategy(new NullAuthenticatedSessionStrategy()))
                .headers(headers -> headers
                        .frameOptions(frame -> frame.deny())
                        .referrerPolicy(referrer -> referrer
                                .policy(ReferrerPolicyHeaderWriter.ReferrerPolicy.SAME_ORIGIN))
                        .contentSecurityPolicy(csp -> csp.policyDirectives(
                                "default-src 'self'; "
                                        + "script-src 'self' 'unsafe-inline'; "
                                        + "style-src 'self' 'unsafe-inline'; "
                                        + "img-src 'self' data: blob: https:; "
                                        + "media-src 'self' blob: https:; "
                                        + "font-src 'self' data:; "
                                        + "connect-src 'self' https: ws: wss:; "
                                        + "object-src 'none'; base-uri 'self'; frame-ancestors 'none'"))
                        .httpStrictTransportSecurity(hsts -> hsts
                                .includeSubDomains(true).maxAgeInSeconds(31_536_000))
                        .addHeaderWriter(new StaticHeadersWriter("Permissions-Policy",
                                "camera=(self), microphone=(self), display-capture=(self), geolocation=()")))
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers("/api/auth/status", "/api/auth/login", "/api/auth/setup").permitAll()
                        .requestMatchers(HttpMethod.GET, "/actuator/health", "/actuator/health/**").permitAll()
                        .requestMatchers("/error").permitAll()
                        // The SPA shell contains no workspace data; every API call it makes is authorized.
                        .requestMatchers(HttpMethod.GET, "/", "/index.html", "/favicon.svg", "/assets/**",
                                "/templates", "/editor/**", "/admin").permitAll()
                        .requestMatchers("/api/auth/logout", "/api/auth/password").authenticated()
                        .requestMatchers("/api/admin/**", "/api/settings/**", "/api/oauth/**", "/actuator/**")
                                .hasRole("ADMIN")
                        .requestMatchers(HttpMethod.GET, "/api/**", "/files/**")
                                .hasAnyRole("ADMIN", "EDITOR", "VIEWER")
                        .requestMatchers("/api/**", "/files/**").hasAnyRole("ADMIN", "EDITOR")
                        .anyRequest().denyAll())
                .exceptionHandling(ex -> ex
                        .authenticationEntryPoint((req, res, e) ->
                                writeError(res, mapper, HttpServletResponse.SC_UNAUTHORIZED,
                                        "Unauthorized", "Authentication is required"))
                        .accessDeniedHandler((req, res, e) ->
                                writeError(res, mapper, HttpServletResponse.SC_FORBIDDEN,
                                        "Forbidden", "You do not have permission to perform this action")))
                // Resolve the session after SessionManagementFilter so it never mistakes a
                // token-authenticated request for a fresh interactive login (which would run
                // session-fixation handling and expire REELO_CSRF). Authentication is still
                // established before ExceptionTranslationFilter and AuthorizationFilter.
                .addFilterBefore(new ApiAuthFilter(authService, cookieName), AuthorizationFilter.class)
                .addFilterAfter(new CsrfCookieFilter(), CsrfFilter.class);
        return http.build();
    }

    @Bean
    public CorsConfigurationSource corsConfigurationSource(
            @Value("${app.cors.allowed-origins}") String allowedOrigins) {
        CorsConfiguration configuration = new CorsConfiguration();
        List<String> origins = Arrays.stream(allowedOrigins.split(","))
                .map(String::trim).filter(s -> !s.isEmpty()).toList();
        if (origins.contains("*")) {
            throw new IllegalStateException("app.cors.allowed-origins must be an explicit allow-list when credentials are enabled");
        }
        configuration.setAllowedOrigins(origins);
        configuration.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        configuration.setAllowedHeaders(List.of("Content-Type", "Accept", "Authorization", CSRF_HEADER, "X-Requested-With"));
        configuration.setAllowCredentials(true);
        configuration.setMaxAge(3600L);
        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/**", configuration);
        return source;
    }

    private static void writeError(HttpServletResponse response, ObjectMapper mapper,
                                   int status, String error, String message) throws java.io.IOException {
        response.setStatus(status);
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("timestamp", Instant.now().toString());
        body.put("status", status);
        body.put("error", error);
        body.put("message", message);
        mapper.writeValue(response.getWriter(), body);
    }
}
