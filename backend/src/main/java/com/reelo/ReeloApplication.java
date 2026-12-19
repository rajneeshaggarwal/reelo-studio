package com.reelo;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableAsync;

@SpringBootApplication
@EnableAsync
public class ReeloApplication {
    public static void main(String[] args) {
        SpringApplication.run(ReeloApplication.class, args);
    }
}
