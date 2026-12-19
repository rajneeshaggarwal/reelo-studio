package com.reelo.model;

import com.reelo.model.timeline.Timeline;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.persistence.AttributeConverter;
import jakarta.persistence.Converter;

/** Persists the Timeline object graph as a JSON string column. */
@Converter
public class TimelineConverter implements AttributeConverter<Timeline, String> {

    private static final ObjectMapper MAPPER = new ObjectMapper()
            .configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, false);

    @Override
    public String convertToDatabaseColumn(Timeline timeline) {
        try {
            return MAPPER.writeValueAsString(timeline == null ? Timeline.empty() : timeline);
        } catch (Exception e) {
            throw new IllegalStateException("Failed to serialize timeline", e);
        }
    }

    @Override
    public Timeline convertToEntityAttribute(String dbData) {
        try {
            if (dbData == null || dbData.isBlank()) {
                return Timeline.empty();
            }
            return MAPPER.readValue(dbData, Timeline.class);
        } catch (Exception e) {
            throw new IllegalStateException("Failed to deserialize timeline", e);
        }
    }
}
