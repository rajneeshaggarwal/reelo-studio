package com.reelo.service;

import java.util.Locale;
import java.util.regex.Pattern;

/** Shared validation rules for account creation, login and password changes. */
public final class AccountRules {
    private static final Pattern EMAIL = Pattern.compile("^[^@\\s]{1,64}@[^@\\s]{1,190}\\.[^@\\s]{2,}$");
    private static final Pattern UPPER = Pattern.compile("[A-Z]");
    private static final Pattern LOWER = Pattern.compile("[a-z]");
    private static final Pattern DIGIT = Pattern.compile("[0-9]");
    private static final Pattern SPECIAL = Pattern.compile("[^A-Za-z0-9]");

    private AccountRules() {
    }

    public static String normalizeEmail(String raw) {
        return raw == null ? "" : raw.trim().toLowerCase(Locale.ROOT);
    }

    public static String requireValidEmail(String raw) {
        String email = normalizeEmail(raw);
        if (email.length() > 320 || !EMAIL.matcher(email).matches()) {
            throw new IllegalArgumentException("Enter a valid email address");
        }
        return email;
    }

    public static String requireValidName(String raw) {
        String name = raw == null ? "" : raw.trim();
        if (name.isEmpty() || name.length() > 100) {
            throw new IllegalArgumentException("Name must be between 1 and 100 characters");
        }
        return name;
    }

    /**
     * Enterprise baseline: 12-128 chars with upper, lower, digit and symbol.
     * Returns the original password untouched (callers hash it, never store it).
     */
    public static String requireStrongPassword(String password) {
        if (password == null || password.length() < 12 || password.length() > 128) {
            throw new IllegalArgumentException("Password must be 12-128 characters long");
        }
        if (!UPPER.matcher(password).find() || !LOWER.matcher(password).find()
                || !DIGIT.matcher(password).find() || !SPECIAL.matcher(password).find()) {
            throw new IllegalArgumentException(
                    "Password must include uppercase, lowercase, a number and a symbol");
        }
        return password;
    }
}
