package com.example.collabodraw.config;

import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

@Component
@Profile("dev")
public class DevDataSeeder implements ApplicationRunner {
    private final JdbcTemplate db;
    private final PasswordEncoder encoder;

    public DevDataSeeder(JdbcTemplate db, PasswordEncoder encoder) {
        this.db = db;
        this.encoder = encoder;
    }

    @Override
    public void run(ApplicationArguments args) {
        Integer existing = db.queryForObject(
                "SELECT COUNT(*) FROM users WHERE username IN ('alice', 'bob')", Integer.class);
        if (existing != null && existing > 0) return;

        int alice = createUser("alice");
        int bob = createUser("bob");

        db.update("INSERT INTO boards (owner_id, board_name) VALUES (?, ?)", alice, "Demo Board");
        Integer board = db.queryForObject(
                "SELECT board_id FROM boards WHERE owner_id = ?", Integer.class, alice);

        addMember(board, alice, "owner");
        addMember(board, bob, "editor");
    }

    private int createUser(String name) {
        db.update("INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)",
                name, name + "@example.com", encoder.encode("demo1234"));
        return db.queryForObject("SELECT user_id FROM users WHERE username = ?", Integer.class, name);
    }

    private void addMember(int boardId, int userId, String role) {
        db.update("INSERT INTO board_membership (board_id, user_id, role) VALUES (?, ?, ?)",
                boardId, userId, role);
    }
}