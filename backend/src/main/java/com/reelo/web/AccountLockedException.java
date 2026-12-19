package com.reelo.web;

/** Account temporarily locked after repeated failed logins. Maps to HTTP 423. */
public class AccountLockedException extends RuntimeException {
    public AccountLockedException(String message) {
        super(message);
    }
}
