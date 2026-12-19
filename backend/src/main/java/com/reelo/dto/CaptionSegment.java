package com.reelo.dto;

/** One transcribed caption line: text shown between start..end (timeline seconds). */
public record CaptionSegment(double start, double end, String text) {
}
