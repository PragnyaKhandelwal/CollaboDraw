package com.example.collabodraw.service;

import com.example.collabodraw.model.dto.WhiteboardDto;
import com.example.collabodraw.model.entity.Board;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest
@ActiveProfiles("test")
@Transactional
class WhiteboardServicePermissionTest {
    @Autowired
    private WhiteboardService whiteboardService;

    @Autowired
    private JdbcTemplate db;

    private Long ownerId;
    private Long editorId;
    private Long viewerId;
    private Long nonMemberId;
    private Board board;

    @BeforeEach
    void setUp() {
        ownerId = createUser();
        editorId = createUser();
        viewerId = createUser();
        nonMemberId = createUser();

        board = whiteboardService.createWhiteboard(new WhiteboardDto("Permission test board", ownerId, false));
        whiteboardService.addUserToWhiteboard(board.getBoardId(), ownerId, "owner");
        whiteboardService.addUserToWhiteboard(board.getBoardId(), editorId, "editor");
        whiteboardService.addUserToWhiteboard(board.getBoardId(), viewerId, "viewer");
        db.update("INSERT INTO elements (board_id, creator_id, type, z_order, data) VALUES (?, ?, ?, ?, ?)",
                board.getBoardId(), ownerId, "shape", 7, "{\"shape\":\"rectangle\"}");
    }

    @Test
    void ownerCanDuplicateBoard() {
        Board copy = whiteboardService.duplicateBoard(board.getBoardId(), ownerId);

        assertThat(copy.getOwnerId()).isEqualTo(ownerId);
        assertThat(copy.getBoardName()).isEqualTo("Permission test board (Copy)");
        assertThat(copy.getIsPublic()).isFalse();
        assertThat(boardExists()).isTrue();
        assertThat(boardCount()).isEqualTo(2);
        assertCopiedElement(copy, ownerId);
    }

    @Test
    void editorCannotDuplicateBoard() {
        assertThatThrownBy(() -> whiteboardService.duplicateBoard(board.getBoardId(), editorId))
                .isInstanceOf(AccessDeniedException.class);
        assertSourceIntact();
    }

    @Test
    void viewerCannotDuplicateBoard() {
        assertThatThrownBy(() -> whiteboardService.duplicateBoard(board.getBoardId(), viewerId))
                .isInstanceOf(AccessDeniedException.class);
        assertSourceIntact();
    }

    @Test
    void nonMemberCannotDuplicateBoard() {
        assertThatThrownBy(() -> whiteboardService.duplicateBoard(board.getBoardId(), nonMemberId))
                .isInstanceOf(AccessDeniedException.class);
        assertSourceIntact();
    }

    @Test
    void ownerCanDeleteBoard() {
        whiteboardService.deleteBoard(board.getBoardId(), ownerId);

        assertThat(boardExists()).isFalse();
        assertThat(elementCount(board.getBoardId())).isZero();
        assertThat(membershipCount(board.getBoardId())).isZero();
    }

    @Test
    void editorCannotDeleteBoard() {
        assertThatThrownBy(() -> whiteboardService.deleteBoard(board.getBoardId(), editorId))
                .isInstanceOf(AccessDeniedException.class);
        assertSourceIntact();
    }

    @Test
    void viewerCannotDeleteBoard() {
        assertThatThrownBy(() -> whiteboardService.deleteBoard(board.getBoardId(), viewerId))
                .isInstanceOf(AccessDeniedException.class);
        assertSourceIntact();
    }

    @Test
    void nonMemberCannotDeleteBoard() {
        assertThatThrownBy(() -> whiteboardService.deleteBoard(board.getBoardId(), nonMemberId))
                .isInstanceOf(AccessDeniedException.class);
        assertSourceIntact();
    }

    @Test
    void ownerCannotLeaveBoard() {
        assertThatThrownBy(() -> whiteboardService.leaveBoard(board.getBoardId(), ownerId))
                .isInstanceOf(IllegalStateException.class)
                .hasMessage("Board owners cannot leave their own board");
        assertThat(isMember(ownerId)).isTrue();
        assertSourceIntact();
    }

    @Test
    void editorCanLeaveBoard() {
        whiteboardService.leaveBoard(board.getBoardId(), editorId);

        assertThat(isMember(editorId)).isFalse();
        assertThat(boardExists()).isTrue();
    }

    @Test
    void viewerCanLeaveBoard() {
        whiteboardService.leaveBoard(board.getBoardId(), viewerId);

        assertThat(isMember(viewerId)).isFalse();
        assertThat(boardExists()).isTrue();
    }

    @Test
    void nonMemberCannotLeaveBoard() {
        assertThatThrownBy(() -> whiteboardService.leaveBoard(board.getBoardId(), nonMemberId))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("You are not a member of this board");
        assertSourceIntact();
    }

    @Test
    void ownerCanCopySharedBoard() {
        assertCopyOwnedBy(ownerId, whiteboardService.copySharedBoard(board.getBoardId(), ownerId));
    }

    @Test
    void editorCanCopySharedBoard() {
        assertCopyOwnedBy(editorId, whiteboardService.copySharedBoard(board.getBoardId(), editorId));
    }

    @Test
    void viewerCanCopySharedBoard() {
        assertCopyOwnedBy(viewerId, whiteboardService.copySharedBoard(board.getBoardId(), viewerId));
    }

    @Test
    void nonMemberCannotCopySharedBoard() {
        assertThatThrownBy(() -> whiteboardService.copySharedBoard(board.getBoardId(), nonMemberId))
                .isInstanceOf(AccessDeniedException.class);
        assertSourceIntact();
    }

    private void assertCopyOwnedBy(Long expectedOwnerId, Board copy) {
        assertThat(copy.getOwnerId()).isEqualTo(expectedOwnerId);
        assertThat(copy.getBoardName()).isEqualTo("Permission test board (My Copy)");
        assertThat(copy.getIsPublic()).isFalse();
        assertThat(boardExists()).isTrue();
        assertThat(boardCount()).isEqualTo(2);
        assertThat(whiteboardService.getUserRoleInWhiteboard(expectedOwnerId, copy.getBoardId())).isEqualTo("owner");
        assertCopiedElement(copy, expectedOwnerId);
    }

    private void assertCopiedElement(Board copy, Long expectedCreatorId) {
        assertThat(elementCount(copy.getBoardId())).isEqualTo(1);
        assertThat(db.queryForObject("SELECT creator_id FROM elements WHERE board_id = ?",
                Long.class, copy.getBoardId())).isEqualTo(expectedCreatorId);
        assertThat(db.queryForObject("SELECT type FROM elements WHERE board_id = ?",
                String.class, copy.getBoardId())).isEqualTo("shape");
        assertThat(db.queryForObject("SELECT z_order FROM elements WHERE board_id = ?",
                Integer.class, copy.getBoardId())).isEqualTo(7);
        assertThat(db.queryForObject("SELECT data FROM elements WHERE board_id = ?",
                String.class, copy.getBoardId())).isEqualTo("{\"shape\":\"rectangle\"}");
    }

    private void assertSourceIntact() {
        assertThat(boardExists()).isTrue();
        assertThat(boardCount()).isEqualTo(1);
        assertThat(elementCount(board.getBoardId())).isEqualTo(1);
        assertThat(membershipCount(board.getBoardId())).isEqualTo(3);
    }

    private boolean boardExists() {
        return Boolean.TRUE.equals(db.queryForObject(
                "SELECT COUNT(*) > 0 FROM boards WHERE board_id = ?", Boolean.class, board.getBoardId()));
    }

    private int boardCount() {
        return db.queryForObject("SELECT COUNT(*) FROM boards", Integer.class);
    }

    private boolean isMember(Long userId) {
        return Boolean.TRUE.equals(db.queryForObject(
                "SELECT COUNT(*) > 0 FROM board_membership WHERE board_id = ? AND user_id = ?",
                Boolean.class, board.getBoardId(), userId));
    }

    private int elementCount(Long boardId) {
        return db.queryForObject("SELECT COUNT(*) FROM elements WHERE board_id = ?", Integer.class, boardId);
    }

    private int membershipCount(Long boardId) {
        return db.queryForObject("SELECT COUNT(*) FROM board_membership WHERE board_id = ?", Integer.class, boardId);
    }

    private Long createUser() {
        String username = "permission-" + java.util.UUID.randomUUID();
        db.update("INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)",
                username, username + "@example.com", "unused");
        return db.queryForObject("SELECT user_id FROM users WHERE username = ?", Long.class, username);
    }
}
