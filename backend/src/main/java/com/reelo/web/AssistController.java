package com.reelo.web;

import com.reelo.dto.AssistRequest;
import com.reelo.dto.AssistResponse;
import com.reelo.service.assist.AssistService;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
public class AssistController {

    private final AssistService assist;

    public AssistController(AssistService assist) {
        this.assist = assist;
    }

    @PostMapping("/projects/{projectId}/assist")
    public AssistResponse assist(@PathVariable String projectId, @RequestBody AssistRequest req) {
        return assist.handle(req);
    }
}
