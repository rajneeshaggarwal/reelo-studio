package com.reelo.security;

import com.reelo.service.AuthService;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.List;

/**
 * Resolves our opaque session token from the HttpOnly cookie (or an
 * Authorization: Bearer header) into a Spring Security Authentication.
 * CSRF protection still applies to unsafe methods on both paths.
 */
public class ApiAuthFilter extends OncePerRequestFilter {
    private final AuthService auth;
    private final String cookieName;

    public ApiAuthFilter(AuthService auth, String cookieName) {
        this.auth = auth;
        this.cookieName = cookieName;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {
        String token = tokenFrom(request);
        var existing = SecurityContextHolder.getContext().getAuthentication();
        // This filter runs after AnonymousAuthenticationFilter (and therefore after
        // SessionManagementFilter), so replace the anonymous placeholder, not a real login.
        if (token != null && (existing == null || existing instanceof AnonymousAuthenticationToken)) {
            auth.authenticate(token).ifPresent(user -> {
                var authority = new SimpleGrantedAuthority("ROLE_" + user.role().name());
                var authentication = UsernamePasswordAuthenticationToken.authenticated(
                        user, null, List.of(authority));
                SecurityContext context = SecurityContextHolder.createEmptyContext();
                context.setAuthentication(authentication);
                SecurityContextHolder.setContext(context);
            });
        }
        filterChain.doFilter(request, response);
    }

    private String tokenFrom(HttpServletRequest request) {
        if (request.getCookies() != null) {
            for (Cookie cookie : request.getCookies()) {
                if (cookieName.equals(cookie.getName()) && cookie.getValue() != null && !cookie.getValue().isBlank()) {
                    return cookie.getValue();
                }
            }
        }
        String header = request.getHeader("Authorization");
        if (header != null && header.regionMatches(true, 0, "Bearer ", 0, 7)) {
            String value = header.substring(7).trim();
            if (!value.isEmpty()) return value;
        }
        return null;
    }
}
