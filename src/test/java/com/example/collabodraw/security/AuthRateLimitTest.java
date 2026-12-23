package com.example.collabodraw.security;

import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;

import static org.hamcrest.Matchers.containsString;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@TestPropertySource(properties = {
        "app.rate-limit.enabled=true",
        "app.rate-limit.trust-forwarded-for=false",
        "app.rate-limit.login.max-attempts=3",
        "app.rate-limit.login.window-seconds=60",
        "app.rate-limit.register.max-attempts=2",
        "app.rate-limit.register.window-seconds=120"
})
class AuthRateLimitTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private InMemoryRateLimiter rateLimiter;

    @Autowired
    private RateLimitProperties properties;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @BeforeEach
    void setUp() {
        rateLimiter.clearAll();
        properties.setTrustForwardedFor(false);
        jdbcTemplate.update("DELETE FROM users WHERE username IN ('alice', 'bob')");
        jdbcTemplate.update(
                "INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)",
                "alice", "alice@example.com", passwordEncoder.encode("secret123")
        );
    }

    @AfterEach
    void tearDown() {
        jdbcTemplate.update(
            "DELETE FROM users WHERE username IN ('alice', 'bob')"
        );
        rateLimiter.clearAll();
    }

    private MockHttpServletRequestBuilder postWithCsrf(String url, String remoteAddr) {
        return post(url)
                .cookie(new Cookie("XSRF-TOKEN", "test-csrf-token"))
                .header("X-XSRF-TOKEN", "test-csrf-token")
                .with(req -> {
                    req.setRemoteAddr(remoteAddr);
                    return req;
                });
    }

    @Test
    void repeatedFailedLoginsFromSameIpReturn429WithRetryAfterAndFriendlyMessage() throws Exception {
        for (int i = 0; i < 3; i++) {
            mockMvc.perform(postWithCsrf("/login", "10.0.0.1")
                            .param("username", "unknown" + i)
                            .param("password", "wrong"))
                    .andExpect(status().is3xxRedirection());
        }

        mockMvc.perform(postWithCsrf("/login", "10.0.0.1")
                        .param("username", "alice")
                        .param("password", "secret123"))
                .andExpect(status().isTooManyRequests())
                .andExpect(header().exists("Retry-After"))
                .andExpect(content().string(containsString("Too many failed login attempts")));
    }

    @Test
    void successfulLoginFromDifferentIpIsNotBlockedByOtherUsersFailures() throws Exception {
        for (int i = 0; i < 3; i++) {
            mockMvc.perform(postWithCsrf("/login", "10.0.0.2")
                            .param("username", "victim")
                            .param("password", "wrong"))
                    .andExpect(status().is3xxRedirection());
        }

        mockMvc.perform(postWithCsrf("/login", "10.0.0.3")
                        .param("username", "alice")
                        .param("password", "secret123"))
                .andExpect(status().is3xxRedirection())
                .andExpect(redirectedUrl("/home"));
    }

    @Test
    void jsonLoginReturnsApiResponsesAndStillRecordsFailedAttempts() throws Exception {
        for (int i = 0; i < 3; i++) {
            mockMvc.perform(postWithCsrf("/login", "10.0.0.4")
                            .header("Accept", "application/json")
                            .param("username", "unknown")
                            .param("password", "wrong"))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.success").value(false));
        }

        mockMvc.perform(postWithCsrf("/login", "10.0.0.4")
                        .header("Accept", "application/json")
                        .param("username", "alice")
                        .param("password", "secret123"))
                .andExpect(status().isTooManyRequests())
                .andExpect(header().exists("Retry-After"));

        mockMvc.perform(postWithCsrf("/login", "10.0.0.5")
                        .header("Accept", "application/json")
                        .param("username", "alice")
                        .param("password", "secret123"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.username").value("alice"));
    }

    @Test
    void registrationRateLimitReturns429WithRetryAfter() throws Exception {
        for (int i = 0; i < 2; i++) {
            mockMvc.perform(postWithCsrf("/register", "10.0.0.5")
                            .param("username", "newuser" + i)
                            .param("email", "newuser" + i + "@example.com")
                            .param("password", "Password123!"))
                    .andExpect(status().is3xxRedirection());
        }

        mockMvc.perform(postWithCsrf("/register", "10.0.0.5")
                        .param("username", "newuser3")
                        .param("email", "newuser3@example.com")
                        .param("password", "Password123!"))
                .andExpect(status().isTooManyRequests())
                .andExpect(header().exists("Retry-After"))
                .andExpect(content().string(containsString("Too many registration attempts")));
    }

    @Test
    void xForwardedForIsIgnoredUnlessOptedIn() throws Exception {
        for (int i = 0; i < 3; i++) {
            mockMvc.perform(postWithCsrf("/login", "10.0.0.9")
                            .header("X-Forwarded-For", "203.0.113." + i)
                            .param("username", "user" + i)
                            .param("password", "wrong"))
                    .andExpect(status().is3xxRedirection());
        }

        mockMvc.perform(postWithCsrf("/login", "10.0.0.9")
                        .header("X-Forwarded-For", "203.0.113.99")
                        .param("username", "alice")
                        .param("password", "wrong"))
                .andExpect(status().isTooManyRequests());
    }

    @Test
    void limiterResetsAfterWindowUsingMutableClockWithoutSleeping() {
        MutableClock clock = new MutableClock(Instant.parse("2026-12-16T10:00:00Z"));
        InMemoryRateLimiter limiter = new InMemoryRateLimiter(clock);
        Duration window = Duration.ofSeconds(60);

        assertEquals(0, limiter.tryConsume("login:ip:1.2.3.4", 2, window));
        assertEquals(0, limiter.tryConsume("login:ip:1.2.3.4", 2, window));
        assertTrue(limiter.tryConsume("login:ip:1.2.3.4", 2, window) > 0);

        clock.advance(Duration.ofSeconds(61));
        assertEquals(0, limiter.tryConsume("login:ip:1.2.3.4", 2, window));
    }

    static class MutableClock extends Clock {
        private Instant current;

        MutableClock(Instant initial) {
            this.current = initial;
        }

        void advance(Duration duration) {
            this.current = this.current.plus(duration);
        }

        @Override
        public ZoneId getZone() {
            return ZoneId.of("UTC");
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return current;
        }
    }
}