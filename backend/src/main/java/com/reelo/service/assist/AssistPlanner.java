package com.reelo.service.assist;

import com.reelo.dto.AssistRequest;
import com.reelo.dto.AssistResponse;

/** Translates a natural-language command + timeline into a structured edit plan. */
public interface AssistPlanner {
    AssistResponse plan(AssistRequest req);
}
