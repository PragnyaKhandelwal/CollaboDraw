package com.example.collabodraw.realtime;

import org.springframework.stereotype.Service;

import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * Default {@link EventStore}: an in-memory map, alive only for this JVM's lifetime.
 * Correct for a single server process; see {@link EventStore} for what changes when a
 * second instance enters the picture.
 */
@Service
public class InMemoryEventStore implements EventStore {

    private static final int MAX_EVENTS_PER_BOARD = 5000; // safeguard
    private final Map<Long, List<Map<String, Object>>> boardEvents = new ConcurrentHashMap<>();

    @Override
    public void addEvent(Long boardId, Map<String, Object> event) {
        if (boardId == null || event == null) return;
        List<Map<String, Object>> list = boardEvents.computeIfAbsent(boardId, k -> new CopyOnWriteArrayList<>());
        // Serialize add + trim so concurrent STOMP handler threads cannot interleave a
        // structural change with subList().clear() (which threw ConcurrentModificationException).
        synchronized (list) {
            list.add(event);
            int overflow = list.size() - MAX_EVENTS_PER_BOARD;
            if (overflow > 0) {
                list.subList(0, overflow).clear();
            }
        }
    }

    @Override
    public List<Map<String, Object>> getEvents(Long boardId) {
        if (boardId == null) return Collections.emptyList();
        return boardEvents.getOrDefault(boardId, Collections.emptyList());
    }
}
