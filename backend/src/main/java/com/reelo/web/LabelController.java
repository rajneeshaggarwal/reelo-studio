package com.reelo.web;

import com.reelo.service.VisionLabelService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.HashMap;
import java.util.Map;

/** AI-generated content label for a video asset, drawn on its timeline clips. */
@RestController
@RequestMapping("/api")
public class LabelController {

    private final VisionLabelService vision;

    public LabelController(VisionLabelService vision) {
        this.vision = vision;
    }

    @GetMapping("/media/{id}/label")
    public Map<String, Object> label(@PathVariable String id) {
        Map<String, Object> out = new HashMap<>();
        out.put("label", vision.label(id));
        return out;
    }
}
