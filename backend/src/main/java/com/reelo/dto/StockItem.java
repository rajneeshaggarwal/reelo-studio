package com.reelo.dto;

/** One stock search result (Pexels photo or video). */
public record StockItem(
        String id,
        String type,          // "VIDEO" | "IMAGE"
        String thumbnailUrl,  // small preview shown in the grid
        String downloadUrl,   // the file Reelo imports when picked
        Integer width,
        Integer height,
        Double durationSec,   // videos only
        String author,
        String sourceUrl      // attribution link back to the provider page
) {
}
