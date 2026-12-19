package com.reelo.dto;

import com.reelo.model.timeline.Timeline;

import java.util.List;

/** A natural-language edit command plus the current editor state and chat context. */
public record AssistRequest(
        String command,
        double time,
        Timeline timeline,
        List<String> selectedIds,
        List<Turn> history
) {
    /** One prior chat turn (role = "user" | "assistant"). */
    public record Turn(String role, String text) {
    }

    public List<String> selectedIds() {
        return selectedIds == null ? List.of() : selectedIds;
    }

    public List<Turn> history() {
        return history == null ? List.of() : history;
    }
}
