package com.example.collabodraw.controller;

import com.example.collabodraw.model.entity.Board;
import com.example.collabodraw.model.entity.BoardMembership;
import com.example.collabodraw.model.entity.User;
import com.example.collabodraw.repository.BoardMembershipRepository;
import com.example.collabodraw.repository.ActivityLogRepository;
import com.example.collabodraw.repository.BoardRepository;
import com.example.collabodraw.service.UserService;
import com.example.collabodraw.service.WhiteboardService;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.GetMapping;

import java.util.HashSet;
import java.util.List;
import java.util.Set;

@Controller
public class MyContentController {

    private final UserService userService;
    private final WhiteboardService whiteboardService;
    private final BoardMembershipRepository membershipRepository;
    private final ActivityLogRepository activityLogRepository;
    private final BoardRepository boardRepository;

    public MyContentController(UserService userService,
                               WhiteboardService whiteboardService,
                               BoardMembershipRepository membershipRepository,
                               ActivityLogRepository activityLogRepository,
                               BoardRepository boardRepository) {
        this.userService = userService;
        this.whiteboardService = whiteboardService;
        this.membershipRepository = membershipRepository;
        this.activityLogRepository = activityLogRepository;
        this.boardRepository = boardRepository;
    }

    @GetMapping("/my-content")
    public String myContent(Authentication authentication, Model model) {
        User currentUser = null;
        if (authentication != null && authentication.isAuthenticated()) {
            currentUser = userService.findByUsername(authentication.getName());
        }

        if (currentUser != null) {
            model.addAttribute("currentUser", currentUser);
            List<Board> accessibleBoards = whiteboardService.getAccessibleWhiteboards(currentUser.getUserId());
            model.addAttribute("boards", accessibleBoards);
            model.addAttribute("totalBoards", accessibleBoards != null ? accessibleBoards.size() : 0);

            var shared = membershipRepository.findByUserId(currentUser.getUserId());
            long sharedWithOthers = shared.stream().filter(m -> !"owner".equalsIgnoreCase(m.getRole())).count();
            model.addAttribute("sharedWithOthers", sharedWithOthers);

            Set<Long> favoriteBoardIds = new HashSet<>();
            Set<Long> archivedBoardIds = new HashSet<>();
            for (BoardMembership m : shared) {
                if (m.isFavorite()) favoriteBoardIds.add(m.getBoardId());
                if (m.isArchived()) archivedBoardIds.add(m.getBoardId());
            }
            model.addAttribute("favoriteBoardIds", favoriteBoardIds);
            model.addAttribute("archivedBoardIds", archivedBoardIds);

            // Metrics
            int templatesUsed = boardRepository.countByOwnerInDays(currentUser.getUserId(), 30); // proxy for usage
            int recentActivity = activityLogRepository.countRecentActivityForUserBoards(currentUser.getUserId(), 24);
            model.addAttribute("templatesUsed", templatesUsed);
            model.addAttribute("recentActivity", recentActivity);
        } else {
            // Not signed in: show public boards as a teaser
            List<Board> publicBoards = whiteboardService.getPublicWhiteboards();
            model.addAttribute("boards", publicBoards);
            model.addAttribute("totalBoards", publicBoards != null ? publicBoards.size() : 0);
            model.addAttribute("favoriteBoardIds", Set.of());
            model.addAttribute("archivedBoardIds", Set.of());
        }

        return "my-content";
    }

    /**
     * JSON payload for the standalone SPA "My Content" page.
     */
    @GetMapping("/api/my-content")
    @org.springframework.web.bind.annotation.ResponseBody
    public org.springframework.http.ResponseEntity<java.util.Map<String, Object>> myContentData(Authentication authentication) {
        java.util.Map<String, Object> response = new java.util.HashMap<>();
        try {
            User currentUser = null;
            if (authentication != null && authentication.isAuthenticated()
                    && !"anonymousUser".equals(authentication.getName())) {
                currentUser = userService.findByUsername(authentication.getName());
            }
            if (currentUser != null) {
                java.util.Map<String, Object> userMap = new java.util.HashMap<>();
                userMap.put("userId", currentUser.getUserId());
                userMap.put("username", currentUser.getUsername());
                userMap.put("email", currentUser.getEmail());
                userMap.put("initials", currentUser.getUsername() != null && currentUser.getUsername().length() >= 2
                        ? currentUser.getUsername().substring(0, 2).toUpperCase()
                        : (currentUser.getUsername() != null ? currentUser.getUsername().toUpperCase() : "U"));
                response.put("currentUser", userMap);

                List<Board> accessibleBoards = whiteboardService.getAccessibleWhiteboards(currentUser.getUserId());
                var memberships = membershipRepository.findByUserId(currentUser.getUserId());
                Set<Long> favoriteBoardIds = new HashSet<>();
                Set<Long> archivedBoardIds = new HashSet<>();
                for (BoardMembership m : memberships) {
                    if (m.isFavorite()) favoriteBoardIds.add(m.getBoardId());
                    if (m.isArchived()) archivedBoardIds.add(m.getBoardId());
                }
                List<java.util.Map<String, Object>> boardItems = new java.util.ArrayList<>();
                if (accessibleBoards != null) {
                    for (Board b : accessibleBoards) {
                        java.util.Map<String, Object> item = new java.util.HashMap<>();
                        item.put("boardId", b.getBoardId());
                        item.put("boardName", b.getBoardName());
                        item.put("isPublic", Boolean.TRUE.equals(b.getIsPublic()));
                        item.put("createdAt", b.getCreatedAt());
                        item.put("lastModified", b.getLastModified());
                        item.put("favorite", favoriteBoardIds.contains(b.getBoardId()));
                        item.put("archived", archivedBoardIds.contains(b.getBoardId()));
                        boardItems.add(item);
                    }
                }
                long sharedWithOthers = memberships.stream()
                        .filter(m -> !"owner".equalsIgnoreCase(m.getRole())).count();
                int templatesUsed = boardRepository.countByOwnerInDays(currentUser.getUserId(), 30);
                int recentActivity = activityLogRepository.countRecentActivityForUserBoards(currentUser.getUserId(), 24);

                response.put("success", true);
                response.put("boards", boardItems);
                response.put("totalBoards", boardItems.size());
                response.put("sharedWithOthers", sharedWithOthers);
                response.put("templatesUsed", templatesUsed);
                response.put("recentActivity", recentActivity);
                response.put("favoriteBoardIds", favoriteBoardIds);
                response.put("archivedBoardIds", archivedBoardIds);
                return org.springframework.http.ResponseEntity.ok(response);
            }

            List<Board> publicBoards = whiteboardService.getPublicWhiteboards();
            List<java.util.Map<String, Object>> boardItems = new java.util.ArrayList<>();
            if (publicBoards != null) {
                for (Board b : publicBoards) {
                    java.util.Map<String, Object> item = new java.util.HashMap<>();
                    item.put("boardId", b.getBoardId());
                    item.put("boardName", b.getBoardName());
                    item.put("isPublic", Boolean.TRUE.equals(b.getIsPublic()));
                    item.put("createdAt", b.getCreatedAt());
                    item.put("lastModified", b.getLastModified());
                    item.put("favorite", false);
                    item.put("archived", false);
                    boardItems.add(item);
                }
            }
            response.put("success", true);
            response.put("currentUser", null);
            response.put("boards", boardItems);
            response.put("totalBoards", boardItems.size());
            response.put("sharedWithOthers", 0);
            response.put("templatesUsed", 0);
            response.put("recentActivity", 0);
            response.put("favoriteBoardIds", Set.of());
            response.put("archivedBoardIds", Set.of());
            return org.springframework.http.ResponseEntity.ok(response);
        } catch (Exception e) {
            org.slf4j.LoggerFactory.getLogger(MyContentController.class).error("Failed to load my-content data", e);
            response.put("success", false);
            response.put("message", "Failed to load content");
            return org.springframework.http.ResponseEntity.status(org.springframework.http.HttpStatus.INTERNAL_SERVER_ERROR).body(response);
        }
    }

    // Legacy route support
    @GetMapping("/my-content.html")
    public String myContentLegacy() {
        return "redirect:/my-content";
    }
}
