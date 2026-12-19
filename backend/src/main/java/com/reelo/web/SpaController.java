package com.reelo.web;

import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;

/**
 * Client-side routes for the bundled React application. In the container image
 * (and any production build) Vite's dist/ is packaged under static/, so refreshing
 * a deep link such as /editor/{id} or /admin must return index.html rather than 404.
 * API and actuator routes are handled by their own controllers and security rules.
 */
@Controller
public class SpaController {

    @GetMapping({"/", "/templates", "/editor/{projectId}", "/admin"})
    public String index() {
        return "forward:/index.html";
    }
}
