package com.example.collabodraw.controller;

import com.example.collabodraw.service.BoardChange;
import com.example.collabodraw.service.PublicBoardStreams;
import com.example.collabodraw.service.PublicLinkService;
import com.example.collabodraw.service.WhiteboardService;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class PublicLinkTest {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate db;
    @Autowired PublicLinkService links;
    @Autowired PublicBoardStreams streams;
    @Autowired WhiteboardService boards;
    private Cookie csrf;

    @BeforeEach
    void setup() throws Exception {
        db.update("DELETE FROM boards WHERE board_id IN (41, 42)");
        db.update("DELETE FROM users WHERE user_id IN (41, 42) OR username IN ('alice', 'bob')");
        db.update("INSERT INTO users(user_id, username, email, password_hash) VALUES " +
                "(41,'alice','a@example.test','x'),(42,'bob','b@example.test','x')");
        db.update("INSERT INTO boards(board_id, owner_id, board_name) VALUES (41,41,'A'),(42,42,'B')");
        csrf = mvc.perform(get("/auth")).andReturn().getResponse().getCookie("XSRF-TOKEN");
    }

    private MockHttpServletRequestBuilder as(String name, MockHttpServletRequestBuilder request) {
        if (name != null) {
            var auth = new UsernamePasswordAuthenticationToken(name, null, List.of());
            request.sessionAttr("SPRING_SECURITY_CONTEXT", new SecurityContextImpl(auth));
        }
        return request.cookie(csrf).header("X-XSRF-TOKEN", csrf.getValue());
    }

    @Test
    void legacyPublicBoardNeedsALinkBeforeSharing() {
        db.update("UPDATE boards SET is_public = true WHERE board_id = 41");
        var before = links.get(41L, 41L);
        assertThat(before.enabled()).isFalse();
        assertThat(before.slug()).isNull();

        var enabled = links.update(41L, 41L, true, null, false);
        assertThat(enabled.slug()).isNotBlank();
        assertThat(links.resolve(enabled.slug()).getBoardId()).isEqualTo(41L);
    }

    @Test
    void onlyOwnerControlsLinkAndRejectedRenameKeepsOldLink() throws Exception {
        String path = "/api/boards/41/public-link";
        String enable = "{\"enabled\":true,\"slug\":\"My-Board\"}";
        mvc.perform(as("bob", get(path))).andExpect(status().isForbidden());
        mvc.perform(as("bob", put(path).contentType("application/json").content(enable)))
                .andExpect(status().isForbidden());
        mvc.perform(as("alice", put(path).contentType("application/json").content("{}")))
                .andExpect(status().isBadRequest());
        mvc.perform(as("alice", put(path).contentType("application/json").content(enable)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.slug").value("my-board"));
        links.update(42L, 42L, true, "taken", false);
        mvc.perform(as("alice", put(path).contentType("application/json").content(enable.replace("My-Board", "taken"))))
                .andExpect(status().isConflict());
        mvc.perform(as("alice", put(path).contentType("application/json").content(enable.replace("My-Board", "bad/name"))))
                .andExpect(status().isBadRequest());
        assertThat(links.get(41L, 41L).slug()).isEqualTo("my-board");
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "  ", "bad name", "a/b", "-start", "<tag>", "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"})
    void invalidNamesLeaveTheWorkingLinkAlone(String name) {
        var original = links.update(41L, 41L, true, "valid-name", false);
        var error = assertThrows(ResponseStatusException.class, () -> links.update(41L, 41L, true, name, false));
        assertThat(error.getStatusCode().value()).isEqualTo(400);
        assertThat(links.get(41L, 41L)).isEqualTo(original);
    }

    @Test
    void editorsKeepTheirPermissionsButCannotShareAndCopiesStartPrivate() throws Exception {
        db.update("INSERT INTO board_membership(board_id,user_id,role) VALUES (41,42,'editor')");
        links.update(41L, 41L, true, "editors", false);
        mvc.perform(as("bob", put("/api/boards/41/public-link").contentType("application/json")
                .content("{\"enabled\":false}"))).andExpect(status().isForbidden());
        var copy = boards.duplicateBoard(41L, 41L);
        var copiedLink = links.get(copy.getBoardId(), 41L);
        assertThat(copiedLink.enabled()).isFalse();
        assertThat(copiedLink.slug()).isNull();
        links.update(41L, 41L, false, null, false);
        mvc.perform(as("bob", post("/api/boards/41/content").contentType("application/json")
                .content("{\"elements\":\"member edit\"}"))).andExpect(status().isOk());
    }

    @Test
    void disabledLinksStayReservedAndFailedSavesDoNotPublish() throws Exception {
        links.update(41L, 41L, true, "reserved", false);
        var stream = mvc.perform(get("/view/reserved/events")).andReturn().getResponse();
        var before = stream.getContentAsString();
        boolean saved = boards.saveBoardSnapshot(41L, 41L, "{}", java.time.LocalDateTime.of(2000, 1, 1, 0, 0));
        assertThat(saved).isFalse();
        assertThat(stream.getContentAsString()).isEqualTo(before);
        links.update(41L, 41L, false, null, false);
        var taken = assertThrows(ResponseStatusException.class, () -> links.update(42L, 42L, true, "reserved", false));
        assertThat(taken.getStatusCode().value()).isEqualTo(409);
        assertThat(links.update(41L, 41L, true, null, false).slug()).isEqualTo("reserved");
    }

    @Test
    void toggleReusesTheLinkAndRegenerationRetiresIt() throws Exception {
        var first = links.update(41L, 41L, true, null, false);
        assertThat(first.slug()).matches("[a-z]+-[a-z]+-[a-z]+");
        String path = "/view/" + first.slug();
        mvc.perform(get(path)).andExpect(status().isOk()).andExpect(view().name("public-board"));
        mvc.perform(as("bob", get(path))).andExpect(status().isOk());
        links.update(41L, 41L, false, null, false);
        mvc.perform(get(path)).andExpect(status().isNotFound());
        mvc.perform(get(path + "/events")).andExpect(status().isNotFound());
        assertThat(links.update(41L, 41L, true, null, false)).isEqualTo(first);
        assertThat(links.update(41L, 41L, true, null, true)).isNotEqualTo(first);
        mvc.perform(get(path)).andExpect(status().isNotFound());
    }

    @Test
    void viewersReceiveOnlyCommittedChangesForTheirBoardAndLoseAccessOnRename() throws Exception {
        links.update(41L, 41L, true, "first", false);
        var response = mvc.perform(get("/view/first/events")).andExpect(request().asyncStarted())
                .andReturn().getResponse();
        boards.saveBoardSnapshot(42L, 42L, "{\"elements\":\"other\"}", null);
        boards.saveBoardSnapshot(41L, 41L, "{\"elements\":\"saved\"}", null);
        assertThat(response.getContentAsString()).contains("event:board", "saved").doesNotContain("other");
        links.update(41L, 41L, true, "second", false);
        boards.saveBoardSnapshot(41L, 41L, "{\"elements\":\"later\"}", null);
        assertThat(response.getContentAsString()).contains("event:revoked").doesNotContain("later");
        assertThrows(ResponseStatusException.class, () -> links.resolve("first"));
        var second = mvc.perform(get("/view/second/events")).andReturn().getResponse();
        streams.onChange(new BoardChange(41L, true, "first"));
        assertThat(second.getContentAsString()).doesNotContain("event:revoked");
        links.update(41L, 41L, false, null, false);
        assertThat(second.getContentAsString()).contains("later", "event:revoked");
    }

    @Test
    void canvasSavesReachViewersAndDeletionRevokesTheStream() throws Exception {
        links.update(41L, 41L, true, "drawing", false);
        var response = mvc.perform(get("/view/drawing/events")).andReturn().getResponse();
        mvc.perform(as("alice", post("/api/drawings/save-canvas").param("boardId", "41")
                .param("imageData", "data:image/png;base64,example"))).andExpect(status().isOk());
        assertThat(response.getContentAsString()).contains("data:image/png;base64,example");
        boards.deleteBoard(41L, 41L);
        assertThat(response.getContentAsString()).contains("event:revoked");
    }

    @Test
    void largeSavedDrawingsAreNotTruncated() throws Exception {
        String drawing = "x".repeat(70000);
        links.update(41L, 41L, true, "large", false);
        boards.saveBoardSnapshot(41L, 41L, "{\"elements\":\"" + drawing + "\"}", null);
        var response = mvc.perform(get("/view/large/events")).andReturn().getResponse();
        assertThat(response.getContentAsString()).contains(drawing);
        links.update(41L, 41L, false, null, false);
    }

    @Test
    void publicLinkDoesNotGrantWriteAccessOrMembership() throws Exception {
        links.update(41L, 41L, true, "shared", false);
        for (String viewer : new String[]{null, "bob"}) {
            mvc.perform(as(viewer, get("/view/shared"))).andExpect(status().isOk());
            int denied = viewer == null ? 401 : 403;
            mvc.perform(as(viewer, post("/api/boards/41/content").contentType("application/json")
                    .content("{\"elements\":\"change\"}"))).andExpect(status().is(denied));
            mvc.perform(as(viewer, post("/api/drawings/save-canvas").param("boardId","41")
                    .param("imageData","change"))).andExpect(status().is(denied));
        }
        assertThat(boards.getBoardSnapshot(41L)).isNull();
        assertThat(boards.getUserRoleInWhiteboard(42L, 41L)).isNull();
    }
}
