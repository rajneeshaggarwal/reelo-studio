package com.reelo.service.assist;

import com.reelo.dto.AssistRequest;
import com.reelo.dto.AssistResponse;
import org.springframework.stereotype.Service;

/** Routes a command to Claude when an API key is set, otherwise the rule engine. */
@Service
public class AssistService {

    private final RuleBasedPlanner rules;
    private final ClaudePlanner claude;

    public AssistService(RuleBasedPlanner rules, ClaudePlanner claude) {
        this.rules = rules;
        this.claude = claude;
    }

    public AssistResponse handle(AssistRequest req) {
        if (claude.isConfigured()) {
            try {
                return claude.plan(req);
            } catch (Exception e) {
                // Claude unavailable or rejected the credential — degrade gracefully but say so.
                AssistResponse r = rules.plan(req);
                String msg = e.getMessage() == null ? "" : e.getMessage().toLowerCase();
                String notice = (msg.contains("401") || msg.contains("authentication") || msg.contains("invalid bearer"))
                        ? "Claude rejected the connected credential (auth error). Re-check your key/token in Settings — this edit used the built-in engine."
                        : "Claude was unavailable, so the built-in engine handled this edit.";
                return new AssistResponse(r.reply(), r.actions(), r.engine(), notice);
            }
        }
        return rules.plan(req);
    }
}
