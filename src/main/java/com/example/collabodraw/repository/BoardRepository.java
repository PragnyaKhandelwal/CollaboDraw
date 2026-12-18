package com.example.collabodraw.repository;

import com.example.collabodraw.model.entity.Board;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.jdbc.support.KeyHolder;
import org.springframework.stereotype.Repository;
import org.springframework.lang.NonNull;
import org.springframework.dao.EmptyResultDataAccessException;

import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDateTime;
import java.util.List;

/**
 * Repository for Board entity operations using JDBC
 * Maps to 'boards' table in collaborative_workspace_db
 */
@Repository
public class BoardRepository {
    
    private final JdbcTemplate jdbcTemplate;
    private final BoardRowMapper boardRowMapper = new BoardRowMapper();

    public BoardRepository(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    public Long save(Board board) {
        String sql = "INSERT INTO boards (owner_id, board_name, is_public) VALUES (?, ?, ?)";
        KeyHolder keyHolder = new GeneratedKeyHolder();
        
        jdbcTemplate.update(connection -> {
            PreparedStatement ps = connection.prepareStatement(sql, new String[]{"board_id"});
            ps.setLong(1, board.getOwnerId());
            ps.setString(2, board.getBoardName());
            ps.setBoolean(3, board.getIsPublic() != null ? board.getIsPublic() : false);
            return ps;
        }, keyHolder);
        
        Number key = keyHolder.getKey();
        return key != null ? key.longValue() : null;
    }

    public Board findById(Long boardId) {
        String sql = "SELECT * FROM boards WHERE board_id = ?";
        try {
            return jdbcTemplate.queryForObject(sql, boardRowMapper, boardId);
        } catch (EmptyResultDataAccessException e) {
            return null;
        }
    }

    public List<Board> findByOwnerId(Long ownerId) {
        String sql = "SELECT * FROM boards WHERE owner_id = ? ORDER BY last_modified DESC";
        return jdbcTemplate.query(sql, boardRowMapper, ownerId);
    }

    public List<Board> findAccessibleByUserId(Long userId) {
        String sql = "SELECT DISTINCT b.* FROM boards b " +
                "LEFT JOIN board_membership bm ON b.board_id = bm.board_id " +
                "WHERE b.owner_id = ? OR bm.user_id = ? " +
                "ORDER BY b.last_modified DESC";
        return jdbcTemplate.query(sql, boardRowMapper, userId, userId);
    }

    public List<Board> findAll() {
        String sql = "SELECT * FROM boards ORDER BY last_modified DESC";
        return jdbcTemplate.query(sql, boardRowMapper);
    }

    public record PublicLink(boolean enabled, String slug) {}

    public PublicLink findLink(Long boardId, Long ownerId) {
        String sql = "SELECT is_public AND public_slug IS NOT NULL AS enabled, public_slug " +
                "FROM boards WHERE board_id = ? AND owner_id = ? FOR UPDATE";
        return jdbcTemplate.query(sql, rs -> rs.next()
                ? new PublicLink(rs.getBoolean("enabled"), rs.getString("public_slug")) : null, boardId, ownerId);
    }

    public void updateLink(Long boardId, PublicLink link) {
        // sharing changes must not invalidate an editor's pending save
        jdbcTemplate.update("UPDATE boards SET is_public = ?, public_slug = ?, last_modified = last_modified WHERE board_id = ?",
                link.enabled(), link.slug(), boardId);
    }

    public Board findByPublicLink(String slug) {
        String sql = "SELECT * FROM boards WHERE is_public = true AND public_slug = ? FOR UPDATE";
        return jdbcTemplate.query(sql, boardRowMapper, slug).stream().findFirst().orElse(null);
    }

    public List<Board> findPublicBoards() {
        String sql = "SELECT * FROM boards WHERE is_public = true AND public_slug IS NULL ORDER BY last_modified DESC";
        return jdbcTemplate.query(sql, boardRowMapper);
    }

    /**
     * Find the first board with an exact name match.
     * Note: board_name is not unique by schema, we intentionally take the oldest match (lowest id)
     * to provide stable mapping for a given logical name such as "Session <code>".
     */
    public Board findFirstByName(String name) {
        String sql = "SELECT * FROM boards WHERE board_name = ? ORDER BY board_id ASC LIMIT 1";
        try {
            return jdbcTemplate.queryForObject(sql, boardRowMapper, name);
        } catch (EmptyResultDataAccessException ex) {
            return null;
        }
    }

    public int countByOwnerInDays(Long ownerId, int days) {
        String sql = "SELECT COUNT(*) FROM boards WHERE owner_id = ? AND created_at >= TIMESTAMPADD(DAY, -?, NOW())";
        Integer c = jdbcTemplate.queryForObject(sql, Integer.class, ownerId, days);
        return c != null ? c : 0;
    }

    public void updateLastModified(Long boardId) {
        String sql = "UPDATE boards SET last_modified = CURRENT_TIMESTAMP WHERE board_id = ?";
        jdbcTemplate.update(sql, boardId);
    }

    /**
     * Optimistic-concurrency guard for board saves. Claims the write by advancing
     * last_modified only if it still matches what the caller last read; returns false if
     * someone else's save has already moved it (or the caller never provided a timestamp,
     * meaning we can't verify - callers should treat that as "proceed without a guard").
     * MySQL DATETIME here has second-level precision, so two saves within the same second
     * can still both "win" - this is a best-effort conflict signal, not a strict lock.
     */
    public boolean claimWriteIfUnmodified(Long boardId, LocalDateTime expectedLastModified) {
        if (expectedLastModified == null) {
            updateLastModified(boardId);
            return true;
        }
        String sql = "UPDATE boards SET last_modified = CURRENT_TIMESTAMP WHERE board_id = ? AND last_modified = ?";
        int rows = jdbcTemplate.update(sql, boardId, java.sql.Timestamp.valueOf(expectedLastModified));
        return rows > 0;
    }

    public void updateName(Long boardId, String name) {
        String sql = "UPDATE boards SET board_name = ?, last_modified = CURRENT_TIMESTAMP WHERE board_id = ?";
        jdbcTemplate.update(sql, name, boardId);
    }

    public void delete(Long boardId) {
        String sql = "DELETE FROM boards WHERE board_id = ?";
        jdbcTemplate.update(sql, boardId);
    }

    public boolean existsById(Long boardId) {
        String sql = "SELECT COUNT(*) FROM boards WHERE board_id = ?";
        Integer count = jdbcTemplate.queryForObject(sql, Integer.class, boardId);
        return count != null && count > 0;
    }

    private static class BoardRowMapper implements RowMapper<Board> {
        @Override
        public Board mapRow(@NonNull ResultSet rs, int rowNum) throws SQLException {
            Board board = new Board();
            board.setBoardId(rs.getLong("board_id"));
            board.setOwnerId(rs.getLong("owner_id"));
            board.setBoardName(rs.getString("board_name"));
            board.setIsPublic(rs.getBoolean("is_public"));
            
            // Handle timestamps
            java.sql.Timestamp createdTimestamp = rs.getTimestamp("created_at");
            if (createdTimestamp != null) {
                board.setCreatedAt(createdTimestamp.toLocalDateTime());
            }
            
            java.sql.Timestamp lastModifiedTimestamp = rs.getTimestamp("last_modified");
            if (lastModifiedTimestamp != null) {
                board.setLastModified(lastModifiedTimestamp.toLocalDateTime());
            }
            
            return board;
        }
    }
}