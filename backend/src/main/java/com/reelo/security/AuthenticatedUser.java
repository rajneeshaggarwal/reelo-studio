package com.reelo.security;

import com.reelo.model.UserRole;

import java.security.Principal;

/** Lightweight principal placed in the Spring Security context by the session filter. */
public record AuthenticatedUser(String id, String email, String name, UserRole role) implements Principal {
    @Override
    public String getName() {
        return email;
    }
}
