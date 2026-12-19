package com.reelo.config;

import com.reelo.service.StorageService;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/**
 * Serves uploaded media, thumbnails and rendered exports under /files/**.
 * Access to these files and CORS are enforced by Spring Security (SecurityConfig).
 */
@Configuration
public class WebConfig implements WebMvcConfigurer {

    private final StorageService storageService;

    public WebConfig(StorageService storageService) {
        this.storageService = storageService;
    }

    @Override
    public void addResourceHandlers(ResourceHandlerRegistry registry) {
        String location = storageService.getRoot().toUri().toString();
        registry.addResourceHandler("/files/**")
                .addResourceLocations(location);
    }

}
