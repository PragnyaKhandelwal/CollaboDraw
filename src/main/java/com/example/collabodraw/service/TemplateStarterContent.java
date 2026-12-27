package com.example.collabodraw.service;

import java.util.Map;
import java.util.UUID;

/**
 * Starter canvas HTML shared by preview and board creation.
 * Each note has its own ID so the whiteboard can edit and sync it independently.
 */
public final class TemplateStarterContent {
    // Leave space for the default collapsed tool tray (20px left + 72px wide).
    private static final int TOOLBAR_CLEARANCE = 48;

    private TemplateStarterContent() {}

    public static String elements(String key) {
        return switch (TemplateService.canonicalKey(key)) {
            case "team-brainstorm" ->
                    note("Ideas", "Add an idea", 80, 80, "#fef9c3")
                    + note("Ideas", "Add another idea", 80, 280, "#fef9c3")
                    + note("Questions", "What should we explore?", 320, 80, "#dbeafe")
                    + note("Questions", "What do we need to know?", 320, 280, "#dbeafe")
                    + note("Next steps", "Choose an action", 560, 80, "#dcfce7")
                    + note("Next steps", "Assign an owner", 560, 280, "#dcfce7");
            case "product-roadmap" ->
                    note("Now", "Current milestone", 80, 80, "#dcfce7")
                    + note("Now", "Current feature", 80, 280, "#dcfce7")
                    + note("Next", "Upcoming milestone", 320, 80, "#dbeafe")
                    + note("Next", "Planned feature", 320, 280, "#dbeafe")
                    + note("Later", "Future milestone", 560, 80, "#fef9c3")
                    + note("Later", "Future feature", 560, 280, "#fef9c3");
            default -> "";
        };
    }

    public static Map<String, Object> settings() {
        return Map.of("zoom", 1, "pan", Map.of("x", 0, "y", 0),
                "tool", "select", "color", "#000000");
    }

    // The opaque drawing canvas is at z-index 10; notes must be above it.
    private static String note(String title, String content, int x, int y, String color) {
        return """
                <div class="canvas-element sticky-note" data-id="%s"
                     style="left:%dpx;top:%dpx;width:200px;height:160px;background:%s;z-index:11;">
                  <div class="sticky-header">
                    <input type="text" class="sticky-title" value="%s" readonly>
                  </div>
                  <textarea class="sticky-content" readonly>%s</textarea>
                  <div class="sticky-footer"><div class="sticky-dots"><div class="dot"></div></div></div>
                  <div class="resize-handle nw"></div><div class="resize-handle ne"></div>
                  <div class="resize-handle sw"></div><div class="resize-handle se"></div>
                </div>
                """.formatted(UUID.randomUUID(), x + TOOLBAR_CLEARANCE, y, color, title, content);
    }
}
