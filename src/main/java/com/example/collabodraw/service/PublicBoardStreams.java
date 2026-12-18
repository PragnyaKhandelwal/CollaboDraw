package com.example.collabodraw.service;

import com.example.collabodraw.repository.ElementRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

@Service
@EnableScheduling
@RequiredArgsConstructor
public class PublicBoardStreams {
    private final PublicLinkService links;
    private final ElementRepository elements;
    private final ObjectMapper json;
    private final Map<Long, Map<SseEmitter, String>> viewers = new ConcurrentHashMap<>();

    // hold the board row until registration so a concurrent disable cannot miss this viewer
    @Transactional
    public SseEmitter subscribe(String slug) {
        Long id = links.resolve(slug).getBoardId();
        SseEmitter stream = new SseEmitter(0L);
        send(stream, "board", snapshot(id));
        Runnable remove = () -> viewers.computeIfPresent(id, (key, group) -> {
            group.remove(stream);
            return group.isEmpty() ? null : group;
        });
        stream.onCompletion(remove);
        stream.onTimeout(remove);
        stream.onError(error -> remove.run());
        viewers.compute(id, (key, group) -> {
            if (group == null) group = new ConcurrentHashMap<>();
            group.put(stream, slug);
            return group;
        });
        return stream;
    }

    @TransactionalEventListener(fallbackExecution = true)
    public void onChange(BoardChange change) {
        var group = viewers.get(change.boardId());
        if (group == null) return;
        if (change.revoked()) {
            group.forEach((stream, slug) -> {
                // a viewer may already have joined through the new link
                if (change.previousSlug() != null && !change.previousSlug().equals(slug)) return;
                send(stream, "revoked", "");
                stream.complete();
            });
        } else {
            var data = snapshot(change.boardId());
            group.keySet().forEach(stream -> send(stream, "board", data));
        }
    }

    private Map<String, String> snapshot(Long id) {
        String data = elements.findLatestSnapshotData(id);
        try {
            String html = data == null ? "" : json.readTree(data).path("elements").asText("");
            if (html.contains("wb-snapshot")) return Map.of("elements", html);
            var canvas = elements.findByBoardIdAndType(id, "canvas_image");
            return Map.of("elements", html, "image", canvas == null ? "" : canvas.getData());
        } catch (IOException e) {
            throw new IllegalStateException("Invalid board snapshot", e);
        }
    }

    @Scheduled(fixedDelay = 20000)
    public void heartbeat() {
        viewers.values().forEach(group -> group.keySet().forEach(stream -> send(stream, "ping", "")));
    }

    private void send(SseEmitter stream, String event, Object data) {
        try {
            stream.send(SseEmitter.event().name(event).data(data));
        } catch (IOException | IllegalStateException disconnected) {
            stream.completeWithError(disconnected);
        }
    }
}
