package com.example.collabodraw.security;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.concurrent.ConcurrentHashMap;

@Component
public class InMemoryRateLimiter {

    private final ConcurrentHashMap<String, Deque<Instant>> attempts = new ConcurrentHashMap<>();
    private final Clock clock;

    @Autowired
    public InMemoryRateLimiter() {
        this(Clock.systemUTC());
    }

    public InMemoryRateLimiter(Clock clock) {
        this.clock = clock;
    }

    /**
     * Checks whether the key is currently blocked without recording a new attempt.
     *
     * @return 0 if allowed, or positive seconds until retry if rate-limited
     */
    public long checkRetryAfterSeconds(String key, int maxAttempts, Duration window) {
        if (maxAttempts <= 0) {
            return Math.max(1, window.getSeconds());
        }
        Instant now = clock.instant();
        Instant cutoff = now.minus(window);
        Deque<Instant> timestamps = attempts.get(key);
        if (timestamps == null) {
            return 0;
        }
        synchronized (timestamps) {
            evictExpired(timestamps, cutoff);
            if (timestamps.isEmpty()) {
                attempts.remove(key, timestamps);
                return 0;
            }
            if (timestamps.size() >= maxAttempts) {
                return computeRetryAfter(now, timestamps.peekFirst(), window);
            }
            return 0;
        }
    }

    /**
     * Records an attempt if under the limit.
     *
     * @return 0 if recorded/allowed, or positive seconds until retry if already at limit
     */
    public long tryConsume(String key, int maxAttempts, Duration window) {
        if (maxAttempts <= 0) {
            return Math.max(1, window.getSeconds());
        }
        Instant now = clock.instant();
        Instant cutoff = now.minus(window);
        Deque<Instant> timestamps = attempts.computeIfAbsent(key, k -> new ArrayDeque<>());
        synchronized (timestamps) {
            evictExpired(timestamps, cutoff);
            if (timestamps.size() >= maxAttempts) {
                return computeRetryAfter(now, timestamps.peekFirst(), window);
            }
            timestamps.addLast(now);
            return 0;
        }
    }

    /**
     * Unconditionally records an attempt (e.g., on failed login).
     */
    public void recordAttempt(String key, Duration window) {
        Instant now = clock.instant();
        Instant cutoff = now.minus(window);
        Deque<Instant> timestamps = attempts.computeIfAbsent(key, k -> new ArrayDeque<>());
        synchronized (timestamps) {
            evictExpired(timestamps, cutoff);
            timestamps.addLast(now);
        }
    }

    public void reset(String key) {
        attempts.remove(key);
    }

    public void clearAll() {
        attempts.clear();
    }

    private void evictExpired(Deque<Instant> timestamps, Instant cutoff) {
        while (!timestamps.isEmpty() && !timestamps.peekFirst().isAfter(cutoff)) {
            timestamps.pollFirst();
        }
    }

    private long computeRetryAfter(Instant now, Instant oldest, Duration window) {
        long millisRemaining = Duration.between(now, oldest.plus(window)).toMillis();
        return Math.max(1L, (millisRemaining + 999L) / 1000L);
    }
}