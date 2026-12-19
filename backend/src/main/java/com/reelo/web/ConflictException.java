package com.reelo.web;

/** Request conflicts with current state (duplicate email, last-admin guard, etc.). */
public class ConflictException extends RuntimeException {
    public ConflictException(String message) {
        super(message);
    }
}
