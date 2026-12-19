package com.reelo.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.util.List;

/** The assistant's plain-English reply plus the structured edit plan. */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record AssistResponse(
        String reply,
        List<AssistAction> actions,
        String engine, // "claude" | "rules"
        String notice  // optional: e.g. why Claude fell back to the rule engine
) {
    public AssistResponse(String reply, List<AssistAction> actions, String engine) {
        this(reply, actions, engine, null);
    }
}
