package com.reelo.web;

/** Invalid login or re-authentication attempt. Maps to HTTP 401. */
public class AuthenticationFailedException extends RuntimeException {
    public AuthenticationFailedException(String message) {
        super(message);
    }
}
