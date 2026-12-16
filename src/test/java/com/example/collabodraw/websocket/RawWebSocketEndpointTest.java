package com.example.collabodraw.websocket;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.messaging.converter.MappingJackson2MessageConverter;
import org.springframework.messaging.simp.stomp.StompSession;
import org.springframework.messaging.simp.stomp.StompSessionHandlerAdapter;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.messaging.WebSocketStompClient;

import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The standalone SPA connects to /ws with a native WebSocket (@stomp/stompjs), while the
 * legacy SockJS client uses /ws/info + /ws/{server}/{session}/websocket. This test checks
 * that a plain WebSocket STOMP handshake works on /ws from an allowed SPA origin.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
class RawWebSocketEndpointTest {

    @LocalServerPort
    int port;

    @Test
    void rawWebSocketStompHandshakeWorksFromAllowedOrigin() throws Exception {
        WebSocketStompClient client = new WebSocketStompClient(new StandardWebSocketClient());
        client.setMessageConverter(new MappingJackson2MessageConverter());

        WebSocketHttpHeaders headers = new WebSocketHttpHeaders();
        headers.add("Origin", "http://localhost:5173");

        CompletableFuture<StompSession> future = client.connectAsync(
                "ws://localhost:" + port + "/ws",
                headers,
                new StompSessionHandlerAdapter() {});

        StompSession session = future.get(5, TimeUnit.SECONDS);
        try {
            assertThat(session.isConnected()).isTrue();
        } finally {
            session.disconnect();
            client.stop();
        }
    }
}
