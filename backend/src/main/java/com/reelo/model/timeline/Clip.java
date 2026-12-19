package com.reelo.model.timeline;

import com.fasterxml.jackson.annotation.JsonIgnore;

/**
 * A single clip on a track. Media clips (VIDEO/AUDIO/IMAGE) reference an asset;
 * TEXT clips carry their own text/style fields.
 */
public class Clip {
    private String id;
    private ClipType type;

    // Media clips
    private String assetId;
    private double start;     // position on the timeline (seconds)
    private double duration;  // length on the timeline (seconds)
    private double inPoint;   // trim offset within the source (seconds)
    private double volume = 1.0;
    private boolean denoise = false; // noise suppression / audio cleanup on export

    // Overlay / transform (TEXT and IMAGE)
    private Double x;
    private Double y;
    private double scale = 1.0;

    // TEXT clips
    private String text;
    private Integer fontSize;
    private String color;
    private String fontFamily;

    // Video effects (VIDEO/IMAGE). Defaults = no change.
    private double brightness = 0.0; // -1..1 (ffmpeg eq additive)
    private double contrast = 1.0;   // 0..2 (1 = normal)
    private double saturation = 1.0; // 0..3 (1 = normal)
    private double gamma = 1.0;      // 0.1..3 (1 = normal; ffmpeg eq gamma)
    private double hue = 0.0;        // -180..180 degrees (ffmpeg hue=h)
    private double rotation = 0.0;   // degrees, clockwise
    private boolean reverse = false; // play the clip backwards (VIDEO/AUDIO)
    private boolean removeBackground = false; // AI matting (rembg) on export

    // Green screen / chroma key (VIDEO/IMAGE). Keys out chromaColor on export.
    private boolean chromaKey = false;
    private String chromaColor = "#00FF00";   // the colour to remove
    private double chromaSimilarity = 0.30;   // 0.05..0.6 (higher = more aggressive)

    // Playback speed (VIDEO/AUDIO). 1 = normal; 2 = 2x faster; 0.5 = slow-mo.
    private double speed = 1.0;

    // Pan & zoom (Ken Burns) animation over the clip (VIDEO/IMAGE).
    private String panZoom;            // null/none, zoomIn, zoomOut, panLeft, panRight, panUp, panDown
    private double panZoomAmount = 1.3; // peak zoom factor (1.05..2)

    // Picture-in-picture: a VIDEO/IMAGE clip composited OVER the base video
    // (on its own video track) at x/y, sized to pipWidth (project px).
    private boolean pip = false;
    private Double pipWidth;

    // Transition INTO this clip from the previous clip on the same track.
    private String transitionType;       // null/none, "fade", "wipeleft", "slideleft", "dissolve", "circleopen"
    private double transitionDuration = 0.0;

    // Graphics overlay (SHAPE). Position uses x/y (project px); color is the fill.
    private String shape;            // "rectangle", "ellipse", "line"
    private Double shapeWidth;       // project px
    private Double shapeHeight;      // project px
    private Double cornerRadius;     // project px (rectangle)
    private double opacity = 1.0;    // 0..1

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }

    public ClipType getType() { return type; }
    public void setType(ClipType type) { this.type = type; }

    public String getAssetId() { return assetId; }
    public void setAssetId(String assetId) { this.assetId = assetId; }

    public double getStart() { return start; }
    public void setStart(double start) { this.start = start; }

    public double getDuration() { return duration; }
    public void setDuration(double duration) { this.duration = duration; }

    public double getInPoint() { return inPoint; }
    public void setInPoint(double inPoint) { this.inPoint = inPoint; }

    public double getVolume() { return volume; }
    public void setVolume(double volume) { this.volume = volume; }

    public boolean isDenoise() { return denoise; }
    public void setDenoise(boolean denoise) { this.denoise = denoise; }

    public Double getX() { return x; }
    public void setX(Double x) { this.x = x; }

    public Double getY() { return y; }
    public void setY(Double y) { this.y = y; }

    public double getScale() { return scale; }
    public void setScale(double scale) { this.scale = scale; }

    public String getText() { return text; }
    public void setText(String text) { this.text = text; }

    public Integer getFontSize() { return fontSize; }
    public void setFontSize(Integer fontSize) { this.fontSize = fontSize; }

    public String getColor() { return color; }
    public void setColor(String color) { this.color = color; }

    public String getFontFamily() { return fontFamily; }
    public void setFontFamily(String fontFamily) { this.fontFamily = fontFamily; }

    public double getBrightness() { return brightness; }
    public void setBrightness(double brightness) { this.brightness = brightness; }

    public double getContrast() { return contrast; }
    public void setContrast(double contrast) { this.contrast = contrast; }

    public double getSaturation() { return saturation; }
    public void setSaturation(double saturation) { this.saturation = saturation; }

    public double getGamma() { return gamma; }
    public void setGamma(double gamma) { this.gamma = gamma; }

    public double getHue() { return hue; }
    public void setHue(double hue) { this.hue = hue; }

    public double getRotation() { return rotation; }
    public void setRotation(double rotation) { this.rotation = rotation; }

    public boolean isReverse() { return reverse; }
    public void setReverse(boolean reverse) { this.reverse = reverse; }

    public boolean isRemoveBackground() { return removeBackground; }
    public void setRemoveBackground(boolean removeBackground) { this.removeBackground = removeBackground; }

    public boolean isChromaKey() { return chromaKey; }
    public void setChromaKey(boolean chromaKey) { this.chromaKey = chromaKey; }

    public String getChromaColor() { return chromaColor; }
    public void setChromaColor(String chromaColor) { this.chromaColor = chromaColor; }

    public double getChromaSimilarity() { return chromaSimilarity; }
    public void setChromaSimilarity(double chromaSimilarity) { this.chromaSimilarity = chromaSimilarity; }

    public double getSpeed() { return speed; }
    public void setSpeed(double speed) { this.speed = speed; }

    public String getPanZoom() { return panZoom; }
    public void setPanZoom(String panZoom) { this.panZoom = panZoom; }

    public double getPanZoomAmount() { return panZoomAmount; }
    public void setPanZoomAmount(double panZoomAmount) { this.panZoomAmount = panZoomAmount; }

    @JsonIgnore
    public boolean hasPanZoom() {
        return panZoom != null && !panZoom.isBlank() && !"none".equals(panZoom);
    }

    public boolean isPip() { return pip; }
    public void setPip(boolean pip) { this.pip = pip; }

    public Double getPipWidth() { return pipWidth; }
    public void setPipWidth(Double pipWidth) { this.pipWidth = pipWidth; }

    public String getTransitionType() { return transitionType; }
    public void setTransitionType(String transitionType) { this.transitionType = transitionType; }

    public double getTransitionDuration() { return transitionDuration; }
    public void setTransitionDuration(double transitionDuration) { this.transitionDuration = transitionDuration; }

    public String getShape() { return shape; }
    public void setShape(String shape) { this.shape = shape; }

    public Double getShapeWidth() { return shapeWidth; }
    public void setShapeWidth(Double shapeWidth) { this.shapeWidth = shapeWidth; }

    public Double getShapeHeight() { return shapeHeight; }
    public void setShapeHeight(Double shapeHeight) { this.shapeHeight = shapeHeight; }

    public Double getCornerRadius() { return cornerRadius; }
    public void setCornerRadius(Double cornerRadius) { this.cornerRadius = cornerRadius; }

    public double getOpacity() { return opacity; }
    public void setOpacity(double opacity) { this.opacity = opacity; }

    @JsonIgnore
    public boolean hasEffects() {
        return brightness != 0.0 || contrast != 1.0 || saturation != 1.0 || gamma != 1.0;
    }

    @JsonIgnore
    public boolean hasHue() {
        return hue != 0.0;
    }

    @JsonIgnore
    public boolean hasRotation() {
        return rotation != 0.0;
    }

    @JsonIgnore
    public boolean hasTransition() {
        return transitionType != null && !transitionType.isBlank() && transitionDuration > 0.0;
    }

    @JsonIgnore
    public double getEnd() {
        return start + duration;
    }
}
