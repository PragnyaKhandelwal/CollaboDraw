package com.example.collabodraw.controller;

import com.example.collabodraw.model.entity.Board;
import com.example.collabodraw.model.entity.User;
import com.example.collabodraw.repository.BoardMembershipRepository;
import com.example.collabodraw.repository.BoardRepository;
import com.example.collabodraw.repository.ElementRepository;
import com.example.collabodraw.repository.SessionRoomRepository;
import com.example.collabodraw.service.DashboardRealtimeService;
import com.example.collabodraw.service.TemplateService;
import com.example.collabodraw.service.UserService;
import com.example.collabodraw.service.WhiteboardService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.AuthorityUtils;

import java.util.LinkedHashMap;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class BoardNameValidationTest {

    private static final Long BOARD_ID = 5L;
    private static final Long USER_ID = 1L;
    private static final String NAME_100 = "a".repeat(100);
    private static final String NAME_101 = "a".repeat(101);

    private BoardRepository boardRepository;
    private ElementRepository elementRepository;
    private WhiteboardService whiteboardService;
    private HomeController homeController;
    private BoardApiController boardApiController;
    private Authentication authentication;

    @BeforeEach
    void setUp() {
        boardRepository = mock(BoardRepository.class);
        BoardMembershipRepository membershipRepository = mock(BoardMembershipRepository.class);
        elementRepository = mock(ElementRepository.class);
        SessionRoomRepository sessionRoomRepository = mock(SessionRoomRepository.class);
        UserService userService = mock(UserService.class);
        DashboardRealtimeService realtimeService = mock(DashboardRealtimeService.class);

        whiteboardService = new WhiteboardService(
                boardRepository, membershipRepository, elementRepository, sessionRoomRepository, event -> {});

        User owner = new User();
        owner.setUserId(USER_ID);
        owner.setUsername("owner");
        when(userService.findByUsername("owner")).thenReturn(owner);
        when(boardRepository.save(any(Board.class))).thenAnswer(invocation -> {
            Board board = invocation.getArgument(0);
            board.setBoardId(10L);
            return 10L;
        });
        Board createdBoard = new Board();
        createdBoard.setBoardId(10L);
        createdBoard.setOwnerId(USER_ID);
        when(boardRepository.findById(10L)).thenReturn(createdBoard);

        homeController = new HomeController(
                userService, whiteboardService, mock(TemplateService.class), realtimeService);
        boardApiController = new BoardApiController(
                userService, whiteboardService, realtimeService, membershipRepository);
        authentication = new UsernamePasswordAuthenticationToken(
                "owner", "n/a", AuthorityUtils.NO_AUTHORITIES);
    }

    @Test
    void normalizeBoardName_trimsDefaultsAndValidatesLength() {
        assertThat(whiteboardService.normalizeBoardName(null)).isEqualTo("Untitled Board");
        assertThat(whiteboardService.normalizeBoardName("   ")).isEqualTo("Untitled Board");
        assertThat(whiteboardService.normalizeBoardName("  My Board  ")).isEqualTo("My Board");
        assertThat(whiteboardService.normalizeBoardName("  " + NAME_100 + "  ")).isEqualTo(NAME_100);

        assertThatThrownBy(() -> whiteboardService.normalizeBoardName(NAME_101))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("100");
    }

    @Test
    void createBoard_rejectsNameLongerThan100Characters() {
        ResponseEntity<Map<String, Object>> response =
                homeController.createBoard(NAME_101, authentication);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(response.getBody()).containsEntry("success", false);
        assertThat((String) response.getBody().get("message")).contains("100");
        verify(boardRepository, never()).save(any(Board.class));
    }

    @Test
    void createBoard_acceptsNameOf100Characters() {
        ResponseEntity<Map<String, Object>> response =
                homeController.createBoard("  " + NAME_100 + "  ", authentication);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(response.getBody()).containsEntry("success", true);
        assertThat(response.getBody()).containsEntry("name", NAME_100);
        verify(boardRepository).save(argThat(board -> NAME_100.equals(board.getBoardName())));
    }

    @Test
    void createNewBoard_rejectsNameLongerThan100Characters() {
        ResponseEntity<Map<String, Object>> response =
                boardApiController.createNewBoard(Map.of("name", NAME_101), authentication);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(response.getBody()).containsEntry("success", false);
        assertThat((String) response.getBody().get("message")).contains("100");
        verify(boardRepository, never()).save(any(Board.class));
    }

    @Test
    void createNewBoard_acceptsNameOf100Characters() {
        ResponseEntity<Map<String, Object>> response =
                boardApiController.createNewBoard(Map.of("name", "  " + NAME_100 + "  "), authentication);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(response.getBody()).containsEntry("success", true);
        assertThat(response.getBody()).containsEntry("name", NAME_100);
        verify(boardRepository).save(argThat(board -> NAME_100.equals(board.getBoardName())));
    }

    @Test
    void saveBoardContent_rejectsRenameLongerThan100Characters() {
        Board board = existingBoard("Old name");
        when(boardRepository.findById(BOARD_ID)).thenReturn(board);

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("name", NAME_101);
        body.put("elements", "");
        body.put("settings", Map.of());

        ResponseEntity<Map<String, Object>> response =
                boardApiController.saveBoardContent("board-" + BOARD_ID, body, authentication);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(response.getBody()).containsEntry("success", false);
        assertThat((String) response.getBody().get("message")).contains("100");
        verify(boardRepository, never()).claimWriteIfUnmodified(eq(BOARD_ID), any());
        verify(boardRepository, never()).updateName(eq(BOARD_ID), any());
    }

    @Test
    void saveBoardContent_acceptsRenameOf100Characters() {
        Board board = existingBoard("Old name");
        when(boardRepository.findById(BOARD_ID)).thenReturn(board);
        when(boardRepository.claimWriteIfUnmodified(BOARD_ID, null)).thenReturn(true);

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("name", "  " + NAME_100 + "  ");
        body.put("elements", "");
        body.put("settings", Map.of());

        ResponseEntity<Map<String, Object>> response =
                boardApiController.saveBoardContent("board-" + BOARD_ID, body, authentication);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(response.getBody()).containsEntry("success", true);
        verify(boardRepository).updateName(BOARD_ID, NAME_100);
    }

    private Board existingBoard(String name) {
        Board board = new Board();
        board.setBoardId(BOARD_ID);
        board.setOwnerId(USER_ID);
        board.setBoardName(name);
        board.setLastModified(java.time.LocalDateTime.now());
        return board;
    }
}
