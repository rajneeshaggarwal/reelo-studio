package com.reelo;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.autoconfigure.security.servlet.UserDetailsServiceAutoConfiguration;
import org.springframework.scheduling.annotation.EnableAsync;

// Authentication is handled by our opaque-session filter and Spring Security chain.
// Exclude Boot's default in-memory user so it never generates/logs a fallback password.
@SpringBootApplication(exclude = UserDetailsServiceAutoConfiguration.class)
@EnableAsync
public class ReeloApplication {
    public static void main(String[] args) {
        SpringApplication.run(ReeloApplication.class, args);
    }
}
