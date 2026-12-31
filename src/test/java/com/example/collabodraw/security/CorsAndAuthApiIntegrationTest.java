package com.example.collabodraw.security;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Verifies the CORS rules and the JSON auth/view endpoints the standalone SPA relies on.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class CorsAndAuthApiIntegrationTest {

    @Autowired
    MockMvc mockMvc;

    private final ObjectMapper mapper = new ObjectMapper();

    private Cookie csrfCookie(MvcResult result) {
        for (Cookie cookie : result.getResponse().getCookies()) {
            if ("XSRF-TOKEN".equals(cookie.getName())) {
                return cookie;
            }
        }
        // Cookie may be set via Set-Cookie header rather than getCookies()
        String setCookie = result.getResponse().getHeader("Set-Cookie");
        if (setCookie != null && setCookie.contains("XSRF-TOKEN=")) {
            String part = setCookie.substring(setCookie.indexOf("XSRF-TOKEN=") + "XSRF-TOKEN=".length());
            int semi = part.indexOf(';');
            String value = semi >= 0 ? part.substring(0, semi) : part;
            return new Cookie("XSRF-TOKEN", value);
        }
        return null;
    }

    @Test
    void preflightAllowsLocalViteOrigin() throws Exception {
        mockMvc.perform(options("/api/home")
                        .header("Origin", "http://localhost:5173")
                        .header("Access-Control-Request-Method", "GET")
                        .header("Access-Control-Request-Headers", "content-type"))
                .andExpect(status().isOk())
                .andExpect(header().string("Access-Control-Allow-Origin", "http://localhost:5173"))
                .andExpect(header().string("Access-Control-Allow-Credentials", "true"));
    }

    @Test
    void preflightAllowsVercelPreviewOriginPattern() throws Exception {
        mockMvc.perform(options("/api/boards/new")
                        .header("Origin", "https://collabodraw-pr-42.vercel.app")
                        .header("Access-Control-Request-Method", "POST")
                        .header("Access-Control-Request-Headers", "content-type,x-xsrf-token"))
                .andExpect(status().isOk())
                .andExpect(header().string("Access-Control-Allow-Origin", "https://collabodraw-pr-42.vercel.app"))
                .andExpect(header().string("Access-Control-Allow-Credentials", "true"));
    }

    @Test
    void preflightRejectsUnknownOrigin() throws Exception {
        MvcResult result = mockMvc.perform(options("/api/home")
                        .header("Origin", "https://evil.example.com")
                        .header("Access-Control-Request-Method", "GET"))
                .andReturn();
        assertThat(result.getResponse().getStatus()).isIn(403, 200);
        assertThat(result.getResponse().getHeader("Access-Control-Allow-Origin")).isNull();
    }

    @Test
    void authConfigExposesCsrfAndGoogleOAuthFlag() throws Exception {
        MvcResult result = mockMvc.perform(get("/api/auth/me").header("Origin", "http://localhost:5173"))
                .andExpect(status().isOk())
                .andExpect(header().string("Access-Control-Allow-Origin", "http://localhost:5173"))
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.authenticated").value(false))
                .andExpect(jsonPath("$.googleOAuthEnabled").value(true))
                .andReturn();
        JsonNode body = mapper.readTree(result.getResponse().getContentAsString());
        assertThat(body.get("csrfToken").asText()).isNotBlank();
        assertThat(csrfCookie(result)).isNotNull();
    }

    @Test
    void protectedApiRequiresAuthentication() throws Exception {
        mockMvc.perform(get("/api/home"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void registerLoginAndViewEndpointsWork() throws Exception {
        // 1. Fetch CSRF token
        MvcResult configResult = mockMvc.perform(get("/api/auth/me"))
                .andExpect(status().isOk())
                .andReturn();
        Cookie csrf = csrfCookie(configResult);
        assertThat(csrf).isNotNull();
        String token = csrf.getValue();

        String username = "spa_user_" + System.nanoTime();
        String email = username + "@example.com";

        // 2. Register via JSON endpoint
        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("Accept", "application/json")
                        .cookie(csrf)
                        .header("X-XSRF-TOKEN", token)
                        .content("{\"username\":\"" + username + "\",\"email\":\"" + email + "\",\"password\":\"secret123\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true));

        // 3. Login via Spring Security formLogin, JSON negotiation
        MvcResult loginResult = mockMvc.perform(post("/login")
                        .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                        .accept(MediaType.APPLICATION_JSON)
                        .cookie(csrf)
                        .header("X-XSRF-TOKEN", token)
                        .param("username", username)
                        .param("password", "secret123"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andReturn();

        MockHttpSession session = (MockHttpSession) loginResult.getRequest().getSession(false);
        assertThat(session).isNotNull();

        // 4. /api/auth/me now reports the user and view endpoints return JSON
        mockMvc.perform(get("/api/auth/me").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.authenticated").value(true))
                .andExpect(jsonPath("$.user.username").value(username));

        mockMvc.perform(get("/api/home").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.currentUser.username").value(username));

        mockMvc.perform(get("/api/my-content").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true));

        mockMvc.perform(get("/api/templates").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true));

        mockMvc.perform(get("/api/shared/data").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true));

        mockMvc.perform(get("/api/settings").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.currentUser.username").value(username));

        // 5. Create a board from a template through the SPA endpoint
        MvcResult tplResult = mockMvc.perform(post("/api/templates/mindmap/use")
                        .session(session)
                        .header("Accept", "application/json")
                        .header("X-XSRF-TOKEN", token)
                        .cookie(csrf))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andReturn();
        JsonNode tplBody = mapper.readTree(tplResult.getResponse().getContentAsString());
        String boardId = tplBody.get("boardId").asText();
        assertThat(boardId).isNotBlank();

        mockMvc.perform(get("/api/boards/" + boardId).session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true));
                // GET requests must never perform board mutations.
mockMvc.perform(get("/boards/duplicate/" + boardId).session(session))
        .andExpect(status().is3xxRedirection())
.andExpect(header().string("Location", "/home"));

mockMvc.perform(get("/boards/delete/" + boardId).session(session))
        .andExpect(status().is3xxRedirection())
.andExpect(header().string("Location", "/home"));

mockMvc.perform(get("/boards/copy-shared/" + boardId).session(session))
        .andExpect(status().is3xxRedirection())
.andExpect(header().string("Location", "/home"));

mockMvc.perform(get("/boards/leave/" + boardId).session(session))
         .andExpect(status().is3xxRedirection())
.andExpect(header().string("Location", "/home"));

// The legacy template-creation GET route must no longer exist.
mockMvc.perform(get("/templates/use/mindmap").session(session))
        .andExpect(status().isNotFound());

// State-changing requests without a CSRF token must be rejected.
mockMvc.perform(post("/boards/duplicate/" + boardId).session(session))
        .andExpect(status().isForbidden());

mockMvc.perform(delete("/boards/delete/" + boardId).session(session))
        .andExpect(status().isForbidden());

mockMvc.perform(post("/boards/copy-shared/" + boardId).session(session))
        .andExpect(status().isForbidden());

mockMvc.perform(post("/boards/leave/" + boardId).session(session))
        .andExpect(status().isForbidden());

mockMvc.perform(post("/api/templates/mindmap/use").session(session))
        .andExpect(status().isForbidden());
    }
}
