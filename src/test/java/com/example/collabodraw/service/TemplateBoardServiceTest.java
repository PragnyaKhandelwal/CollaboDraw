package com.example.collabodraw.service;

import com.example.collabodraw.model.entity.Board;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest
@ActiveProfiles("test")
@Transactional
class TemplateBoardServiceTest {
    @Autowired
    TemplateBoardService templateBoardService;

    @Autowired
    TemplateService templateService;

    @Autowired
    WhiteboardService whiteboardService;

    @Autowired
    JdbcTemplate db;

    @ParameterizedTest
    @CsvSource({
            "team-brainstorm,team-brainstorm,Ideas",
            "team_brainstorm,team-brainstorm,Questions",
            "product-roadmap,product-roadmap,Now",
            "product_roadmap,product-roadmap,Next",
            "roadmap,product-roadmap,Later"
    })
    void createsPersistedStarterBoardAndCountsUsage(String key, String canonical, String expected) throws Exception {
        Long owner = createUser();
        var template = templateService.getTemplateByKey(canonical);
        assertThat(template).isNotNull();
        assertThat(template.isFeatured()).isTrue();
        int before = template.getUsageCount();

        Board board = templateBoardService.createBoard(key, owner);
        assertThat(board.getBoardId()).isPositive();
        assertThat(whiteboardService.getUserRoleInWhiteboard(owner, board.getBoardId())).isEqualTo("owner");

        String raw = whiteboardService.getBoardSnapshot(board.getBoardId());
        assertThat(raw).isNotBlank();
        JsonNode snapshot = new ObjectMapper().readTree(raw);
        assertThat(snapshot.get("elements").asText()).contains("sticky-note", "data-id=", "z-index:11;", expected);
        assertThat(snapshot.get("settings").get("zoom").asInt()).isEqualTo(1);
        assertThat(templateService.getTemplateByKey(canonical).getUsageCount()).isEqualTo(before + 1);
    }

    @Test
    void blankAndOtherTemplatesKeepExistingCreationFlow() {
        Long owner = createUser();
        Board blank = templateBoardService.createBoard("blank", owner);
        Board mindmap = templateBoardService.createBoard("mindmap", owner);
        assertThat(whiteboardService.getBoardSnapshot(blank.getBoardId())).isNull();
        assertThat(whiteboardService.getBoardSnapshot(mindmap.getBoardId())).isNull();
    }

    @Test
    void unknownTemplateDoesNotCreateABoard() {
        Long owner = createUser();
        assertThatThrownBy(() -> templateBoardService.createBoard("not-a-template", owner))
                .isInstanceOf(IllegalArgumentException.class);
    }

    private Long createUser() {
        String username = "template-test-" + java.util.UUID.randomUUID();
        db.update("INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)",
                username, username + "@example.com", "unused");
        return db.queryForObject("SELECT user_id FROM users WHERE username = ?", Long.class, username);
    }
}
