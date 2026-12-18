package com.example.collabodraw.service;

public record BoardChange(Long boardId, boolean revoked, String previousSlug) {
    public BoardChange(Long boardId, boolean revoked) {
        this(boardId, revoked, null);
    }
}
