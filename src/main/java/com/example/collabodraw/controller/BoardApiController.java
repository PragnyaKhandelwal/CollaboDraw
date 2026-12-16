package com.example.collabodraw.controller;

import com.example.collabodraw.model.entity.Board;
import com.example.collabodraw.model.entity.User;
import com.example.collabodraw.model.dto.WhiteboardDto;
import com.example.collabodraw.repository.BoardMembershipRepository;
import com.example.collabodraw.service.DashboardRealtimeService;
import com.example.collabodraw.service.UserService;
import com.example.collabodraw.service.WhiteboardService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.Map;
import java.util.LinkedHashMap;

import com.fasterxml.jackson.databind.ObjectMapper;

/**
 * Lightweight REST API to support frontend JS fetch() calls for boards
 */
@RestController
@RequestMapping("/api/boards")
public class BoardApiController {

    private static final Logger log = LoggerFactory.getLogger(BoardApiController.class);

    private final UserService userService;
    private final WhiteboardService whiteboardService;
    private final DashboardRealtimeService dashboardRealtimeService;
    private final BoardMembershipRepository boardMembershipRepository;
    private final ObjectMapper objectMapper = new ObjectMapper();

    public BoardApiController(UserService userService,
                              WhiteboardService whiteboardService,
                              DashboardRealtimeService dashboardRealtimeService,
                              BoardMembershipRepository boardMembershipRepository) {
        this.userService = userService;
        this.whiteboardService = whiteboardService;
        this.dashboardRealtimeService = dashboardRealtimeService;
        this.boardMembershipRepository = boardMembershipRepository;
    }

    /**
     * Minimal board info endpoint used by the frontend to validate existence and fetch name.
     */
    @GetMapping("/{boardId}")
    public ResponseEntity<Map<String, Object>> getBoardInfo(@PathVariable String boardId,
                                                            Authentication authentication) {
        try {
            User currentUser = requireCurrentUser(authentication);
            Long numericBoardId = resolveBoardId(boardId);

            Board board = whiteboardService.getWhiteboardById(numericBoardId);
            if (board == null) {
                return ResponseEntity.status(HttpStatus.NOT_FOUND)
                        .body(Map.of("success", false, "message", "Board not found"));
            }
            boolean isOwner = board.getOwnerId() != null && board.getOwnerId().equals(currentUser.getUserId());
            String role = whiteboardService.getUserRoleInWhiteboard(currentUser.getUserId(), board.getBoardId());
            boolean hasAccess = isOwner || (role != null);
            if (!hasAccess) {
                throw new AccessDeniedException("You do not have access to this board");
            }

            return ResponseEntity.ok(Map.of(
                    "success", true,
                    "id", formatBoardId(board.getBoardId()),
                    "name", board.getBoardName()
            ));
        } catch (AccessDeniedException ex) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                    .body(Map.of("success", false, "message", ex.getMessage()));
        } catch (IllegalArgumentException ex) {
            return ResponseEntity.badRequest()
                    .body(Map.of("success", false, "message", ex.getMessage()));
        } catch (Exception ex) {
            log.error("Failed to load board", ex);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of("success", false, "message", "Failed to load board"));
        }
    }

    /**
     * Find-or-create a board by a user-entered session code so that the same code
     * always resolves to the same board across users and devices.
     * Body: { "code": "<sessionCode>" }
     */
    @PostMapping("/session")
    public ResponseEntity<Map<String, Object>> resolveSessionBoard(@RequestBody Map<String, Object> body,
                                                                   Authentication authentication) {
        try {
            User currentUser = requireCurrentUser(authentication);
            if (body == null || !body.containsKey("code")) {
                return ResponseEntity.badRequest()
                        .body(Map.of("success", false, "message", "Missing 'code'"));
            }
            Object cobj = body.get("code");
            String code = (cobj instanceof String s) ? s.trim() : null;
            if (code == null || code.isBlank()) {
                return ResponseEntity.badRequest()
                        .body(Map.of("success", false, "message", "Invalid session code"));
            }
            // Basic validation: allow letters, digits, dashes, underscores; length 2..40
            if (!code.matches("[A-Za-z0-9_-]{2,40}")) {
                return ResponseEntity.badRequest()
                        .body(Map.of("success", false, "message", "Session code must be 2-40 characters [A-Za-z0-9_-]"));
            }
            // Normalize to lowercase for stable mapping
            code = code.toLowerCase();

            Board board = whiteboardService.findOrCreateBoardBySessionCode(code, currentUser.getUserId());

            return ResponseEntity.ok(Map.of(
                    "success", true,
                    "id", formatBoardId(board.getBoardId()),
                    "name", board.getBoardName()
            ));
        } catch (AccessDeniedException ex) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                    .body(Map.of("success", false, "message", ex.getMessage()));
        } catch (Exception ex) {
            log.error("Failed to resolve session", ex);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of("success", false, "message", "Failed to resolve session"));
        }
    }

    @PostMapping("/new")
    public ResponseEntity<Map<String, Object>> createNewBoard(@RequestBody(required = false) Map<String, Object> body,
                                                              Authentication authentication) {
        try {
            User currentUser = requireCurrentUser(authentication);
            String name = null;
            if (body != null) {
                Object n = body.get("name");
                if (n instanceof String s) {
                    name = s;
                }
            }
            name = whiteboardService.normalizeBoardName(name);

            WhiteboardDto dto = new WhiteboardDto(name, currentUser.getUserId(), false);
            Board created = whiteboardService.createWhiteboard(dto);
            // ensure owner membership
            whiteboardService.addUserToWhiteboard(created.getBoardId(), currentUser.getUserId(), "owner");
                dashboardRealtimeService.publishBoardEvent(created.getBoardId(), "BOARD_CREATED");
                dashboardRealtimeService.publishUserEvent(currentUser.getUserId(), "BOARD_CREATED", "Board created");

            return ResponseEntity.status(HttpStatus.CREATED).body(Map.of(
                    "success", true,
                    "id", formatBoardId(created.getBoardId()),
                    "name", created.getBoardName()
            ));
        } catch (IllegalArgumentException ex) {
            return ResponseEntity.badRequest()
                    .body(Map.of("success", false, "message", ex.getMessage()));
        } catch (Exception ex) {
            log.error("Failed to create board", ex);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of("success", false, "message", "Failed to create board"));
        }
    }

    @PostMapping("/share/{boardId}")
    public ResponseEntity<Map<String, Object>> shareBoardApi(@PathVariable String boardId,
                                                             Authentication authentication) {
        try {
            User currentUser = requireCurrentUser(authentication);
            Long numericBoardId = resolveBoardId(boardId);

            Board board = whiteboardService.getWhiteboardById(numericBoardId);
            if (board == null) {
                return ResponseEntity.status(HttpStatus.NOT_FOUND)
                        .body(Map.of("success", false, "message", "Board not found"));
            }
            boolean isOwner = board.getOwnerId() != null && board.getOwnerId().equals(currentUser.getUserId());
            if (!isOwner) {
                throw new AccessDeniedException("Only the owner can generate share links");
            }

            String shareUrl = "/boards/shared/open/" + formatBoardId(board.getBoardId());
            Map<String, Object> body = new HashMap<>();
            body.put("success", true);
            body.put("message", "Board shared successfully");
            body.put("shareUrl", shareUrl);
            body.put("boardId", formatBoardId(board.getBoardId()));
            return ResponseEntity.ok(body);
        } catch (AccessDeniedException ex) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                    .body(Map.of("success", false, "message", ex.getMessage()));
        } catch (IllegalArgumentException ex) {
            return ResponseEntity.badRequest()
                    .body(Map.of("success", false, "message", ex.getMessage()));
        } catch (Exception ex) {
            log.error("Failed to share board", ex);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of("success", false, "message", "Failed to share board"));
        }
    }

    @GetMapping("/{boardId}/content")
    public ResponseEntity<Map<String, Object>> getBoardContent(@PathVariable String boardId,
                                                               Authentication authentication) {
        try {
            User currentUser = requireCurrentUser(authentication);
            Long numericBoardId = resolveBoardId(boardId);
            Board board = whiteboardService.getWhiteboardById(numericBoardId);
            if (board == null) {
                return ResponseEntity.status(HttpStatus.NOT_FOUND)
                        .body(Map.of("success", false, "message", "Board not found"));
            }
            boolean isOwner = board.getOwnerId() != null && board.getOwnerId().equals(currentUser.getUserId());
            String role = whiteboardService.getUserRoleInWhiteboard(currentUser.getUserId(), board.getBoardId());
            boolean hasAccess = isOwner || (role != null);
            if (!hasAccess) throw new AccessDeniedException("You do not have access to this board");

            String snapshotJson = whiteboardService.getBoardSnapshot(numericBoardId);
            Map<String, Object> payload = new HashMap<>();
            payload.put("success", true);
            payload.put("role", isOwner ? "owner" : role);
            payload.put("canWrite", isOwner || "editor".equalsIgnoreCase(role) || "owner".equalsIgnoreCase(role));
            payload.put("lastModified", board.getLastModified() != null ? board.getLastModified().toString() : null);
            if (snapshotJson != null && !snapshotJson.isBlank()) {
                // snapshotJson expected to be a JSON with elements and settings
                @SuppressWarnings("unchecked")
                Map<String, Object> data = objectMapper.readValue(snapshotJson, Map.class);
                Object elements = data.get("elements");
                Object settings = data.get("settings");
                payload.put("elements", (elements instanceof String) ? elements : "");
                payload.put("settings", (settings instanceof Map) ? settings : new LinkedHashMap<>());
            } else {
                payload.put("elements", "");
                payload.put("settings", new LinkedHashMap<>());
            }
            return ResponseEntity.ok(payload);
        } catch (AccessDeniedException ex) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                    .body(Map.of("success", false, "message", ex.getMessage()));
        } catch (Exception ex) {
            log.error("Failed to load board content", ex);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of("success", false, "message", "Failed to load content"));
        }
    }

    @PostMapping("/{boardId}/content")
    public ResponseEntity<Map<String, Object>> saveBoardContent(@PathVariable String boardId,
                                                                @RequestBody Map<String, Object> body,
                                                                Authentication authentication) {
        try {
            User currentUser = requireCurrentUser(authentication);
            Long numericBoardId = resolveBoardId(boardId);
            Board board = whiteboardService.getWhiteboardById(numericBoardId);
            if (board == null) {
                return ResponseEntity.status(HttpStatus.NOT_FOUND)
                        .body(Map.of("success", false, "message", "Board not found"));
            }
            boolean isOwner = board.getOwnerId() != null && board.getOwnerId().equals(currentUser.getUserId());
            String role = whiteboardService.getUserRoleInWhiteboard(currentUser.getUserId(), board.getBoardId());
            boolean canWrite = isOwner || "editor".equalsIgnoreCase(role) || "owner".equalsIgnoreCase(role);
            if (!canWrite) throw new AccessDeniedException("You do not have write access to this board");

            // Build snapshot JSON
            Map<String, Object> snapshot = new LinkedHashMap<>();
            snapshot.put("elements", body.getOrDefault("elements", ""));
            snapshot.put("settings", body.getOrDefault("settings", new LinkedHashMap<>()));
            String name = (String) body.get("name");
            String validatedName = name != null ? whiteboardService.normalizeBoardName(name) : null;
            String snapshotJson = objectMapper.writeValueAsString(snapshot);

            LocalDateTime expectedLastModified = parseTimestamp((String) body.get("expectedLastModified"));
            boolean saved = whiteboardService.saveBoardSnapshot(numericBoardId, currentUser.getUserId(), snapshotJson, expectedLastModified);
            if (!saved) {
                Board latest = whiteboardService.getWhiteboardById(numericBoardId);
                return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of(
                        "success", false,
                        "error", "conflict",
                        "message", "This board changed since you loaded it. Reload to see the latest version before saving.",
                        "currentLastModified", latest != null && latest.getLastModified() != null ? latest.getLastModified().toString() : null
                ));
            }
            if (validatedName != null && !validatedName.equals(board.getBoardName())) {
                whiteboardService.renameWhiteboard(numericBoardId, validatedName);
            }

            Board updated = whiteboardService.getWhiteboardById(numericBoardId);
            return ResponseEntity.ok(Map.of(
                    "success", true,
                    "message", "Board saved",
                    "lastModified", updated != null && updated.getLastModified() != null ? updated.getLastModified().toString() : null
            ));
        } catch (AccessDeniedException ex) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                    .body(Map.of("success", false, "message", ex.getMessage()));
        } catch (IllegalArgumentException ex) {
            return ResponseEntity.badRequest()
                    .body(Map.of("success", false, "message", ex.getMessage()));
        } catch (Exception ex) {
            log.error("Failed to save board content", ex);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of("success", false, "message", "Failed to save content"));
        }
    }

    private LocalDateTime parseTimestamp(String value) {
        if (value == null || value.isBlank()) return null;
        try {
            return LocalDateTime.parse(value);
        } catch (Exception ex) {
            return null;
        }
    }
    @GetMapping("/open/{boardId}")
    public ResponseEntity<Map<String, Object>> openBoardApi(@PathVariable String boardId,
                                                            Authentication authentication) {
        try {
            User currentUser = requireCurrentUser(authentication);
            Long numericBoardId = resolveBoardId(boardId);

            Board board = whiteboardService.getWhiteboardById(numericBoardId);
            if (board == null) {
                return ResponseEntity.status(HttpStatus.NOT_FOUND)
                        .body(Map.of("success", false, "message", "Board not found"));
            }

            boolean isOwner = board.getOwnerId() != null && board.getOwnerId().equals(currentUser.getUserId());
            String role = whiteboardService.getUserRoleInWhiteboard(currentUser.getUserId(), board.getBoardId());
            boolean hasAccess = isOwner || (role != null);
            if (!hasAccess) {
                throw new AccessDeniedException("You do not have access to this board");
            }

            Map<String, Object> payload = new HashMap<>();
            payload.put("success", true);
            payload.put("id", formatBoardId(board.getBoardId()));
            payload.put("name", board.getBoardName());
            payload.put("role", isOwner ? "owner" : role);
            payload.put("canWrite", isOwner || "editor".equalsIgnoreCase(role) || "owner".equalsIgnoreCase(role));
            payload.put("lastModified", board.getLastModified() != null ? board.getLastModified().toString() : null);

            String snapshotJson = whiteboardService.getBoardSnapshot(numericBoardId);
            if (snapshotJson != null && !snapshotJson.isBlank()) {
                @SuppressWarnings("unchecked")
                Map<String, Object> data = objectMapper.readValue(snapshotJson, Map.class);
                Object elements = data.get("elements");
                Object settings = data.get("settings");
                payload.put("elements", (elements instanceof String) ? elements : "");
                payload.put("settings", (settings instanceof Map) ? settings : new LinkedHashMap<>());
            } else {
                payload.put("elements", "");
                payload.put("settings", new LinkedHashMap<>());
            }
            return ResponseEntity.ok(payload);
        } catch (AccessDeniedException ex) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                    .body(Map.of("success", false, "message", ex.getMessage()));
        } catch (IllegalArgumentException ex) {
            return ResponseEntity.badRequest()
                    .body(Map.of("success", false, "message", ex.getMessage()));
        } catch (Exception ex) {
            log.error("Failed to open board", ex);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of("success", false, "message", "Failed to open board"));
        }
    }

    @GetMapping("/shared/open/{boardId}")
    public ResponseEntity<Map<String, Object>> openSharedBoardApi(@PathVariable String boardId,
                                                                  Authentication authentication) {
        try {
            User currentUser = requireCurrentUser(authentication);
            Long numericBoardId = resolveBoardId(boardId);

            Board board = whiteboardService.getWhiteboardById(numericBoardId);
            if (board == null) {
                return ResponseEntity.status(HttpStatus.NOT_FOUND)
                        .body(Map.of("success", false, "message", "Shared board not found"));
            }

            boolean isOwner = board.getOwnerId() != null && board.getOwnerId().equals(currentUser.getUserId());
            String role = whiteboardService.getUserRoleInWhiteboard(currentUser.getUserId(), board.getBoardId());
            boolean hasAccess = isOwner || (role != null);
            if (!hasAccess) {
                throw new AccessDeniedException("You do not have access to this shared board");
            }

            Map<String, Object> payload = new HashMap<>();
            payload.put("success", true);
            payload.put("id", formatBoardId(board.getBoardId()));
            payload.put("name", board.getBoardName());
            String snapshotJson = whiteboardService.getBoardSnapshot(numericBoardId);
            if (snapshotJson != null && !snapshotJson.isBlank()) {
                @SuppressWarnings("unchecked")
                Map<String, Object> data = objectMapper.readValue(snapshotJson, Map.class);
                Object elements = data.get("elements");
                Object settings = data.get("settings");
                payload.put("elements", (elements instanceof String) ? elements : "");
                payload.put("settings", (settings instanceof Map) ? settings : new LinkedHashMap<>());
            } else {
                payload.put("elements", "");
                payload.put("settings", new LinkedHashMap<>());
            }
            payload.put("readOnly", true);
            return ResponseEntity.ok(payload);
        } catch (AccessDeniedException ex) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                    .body(Map.of("success", false, "message", ex.getMessage()));
        } catch (IllegalArgumentException ex) {
            return ResponseEntity.badRequest()
                    .body(Map.of("success", false, "message", ex.getMessage()));
        } catch (Exception ex) {
            log.error("Failed to open shared board", ex);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of("success", false, "message", "Failed to open shared board"));
        }
    }

    private User requireCurrentUser(Authentication authentication) {
        if (authentication == null || !authentication.isAuthenticated()) {
            throw new AccessDeniedException("User must be authenticated");
        }
        String username = authentication.getName();
        User currentUser = userService.findByUsername(username);
        if (currentUser == null) {
            throw new IllegalStateException("User not found");
        }
        return currentUser;
    }
    @DeleteMapping("/delete/{boardId}")
    public ResponseEntity<Map<String, Object>> deleteBoard(
            @PathVariable String boardId,
            Authentication authentication) {
    
        try {
            User currentUser = requireCurrentUser(authentication);
            Long numericBoardId = resolveBoardId(boardId);
    
            Board board = whiteboardService.getWhiteboardById(numericBoardId);
    
            if (board == null) {
                return ResponseEntity.status(HttpStatus.NOT_FOUND)
                        .body(Map.of("success", false, "message", "Board not found"));
            }
    
            // Only owner can delete
            if (!board.getOwnerId().equals(currentUser.getUserId())) {
                throw new AccessDeniedException("Only owner can delete board");
            }
    
whiteboardService.deleteBoard(numericBoardId, currentUser.getUserId());    
            return ResponseEntity.ok(Map.of(
                    "success", true,
                    "message", "Board deleted successfully"
            ));
    
        } catch (Exception e) {
            log.error("Failed to delete board", e);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of("success", false, "message", "Failed to delete board"));
        }
    }

    @PostMapping("/{boardId}/favorite")
    public ResponseEntity<Map<String, Object>> toggleFavorite(@PathVariable String boardId, Authentication authentication) {
        return toggleFlag(boardId, authentication, boardMembershipRepository::toggleFavorite, "favorite");
    }

    @PostMapping("/{boardId}/archive")
    public ResponseEntity<Map<String, Object>> toggleArchive(@PathVariable String boardId, Authentication authentication) {
        return toggleFlag(boardId, authentication, boardMembershipRepository::toggleArchived, "archived");
    }

    private ResponseEntity<Map<String, Object>> toggleFlag(String boardId, Authentication authentication,
            java.util.function.BiFunction<Long, Long, Boolean> toggle, String fieldName) {
        try {
            User currentUser = requireCurrentUser(authentication);
            Long numericBoardId = resolveBoardId(boardId);
            Boolean newValue = toggle.apply(numericBoardId, currentUser.getUserId());
            if (newValue == null) {
                return ResponseEntity.status(HttpStatus.FORBIDDEN)
                        .body(Map.of("success", false, "message", "You are not a member of this board"));
            }
            return ResponseEntity.ok(Map.of("success", true, fieldName, newValue));
        } catch (IllegalArgumentException ex) {
            return ResponseEntity.badRequest().body(Map.of("success", false, "message", ex.getMessage()));
        } catch (AccessDeniedException ex) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("success", false, "message", ex.getMessage()));
        } catch (Exception e) {
            log.error("Failed to toggle {} on board {}", fieldName, boardId, e);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of("success", false, "message", "Failed to update board"));
        }
    }

    private Long resolveBoardId(String boardId) {
        if (boardId == null || boardId.isBlank()) {
            throw new IllegalArgumentException("Board ID is required");
        }
        String trimmed = boardId.trim();
        if (trimmed.startsWith("board-")) {
            trimmed = trimmed.substring("board-".length());
        }
        try {
            return Long.parseLong(trimmed);
        } catch (NumberFormatException ex) {
            throw new IllegalArgumentException("Invalid board ID format: " + boardId);
        }
    }

    private String formatBoardId(Long boardId) {
        return boardId != null ? "board-" + boardId : null;
        
    }
}
