package com.example.collabodraw.config;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import static org.junit.jupiter.api.Assertions.assertEquals;

@SpringBootTest
@ActiveProfiles("dev")
class DevDataSeederTest {
    @Autowired
    private JdbcTemplate db;

    @Test
    void createsDemoUsersAndSharedBoard() {
        Integer members = db.queryForObject(
                "SELECT COUNT(*) FROM board_membership m " +
                "JOIN boards b ON b.board_id = m.board_id " +
                "JOIN users u ON u.user_id = m.user_id " +
                "WHERE b.board_name = 'Demo Board' AND u.username IN ('alice', 'bob')",
                Integer.class);
        assertEquals(2, members);
    }
}