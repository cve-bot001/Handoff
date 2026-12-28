package edu.neusoft.tongchuangji.repository;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

import java.sql.Date;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.Collection;
import java.util.Collections;
import java.util.List;
import java.util.Optional;

@Repository
public class UserRepository {

    /** 一行用户记录。reputation 用 Integer 而不是 int —— NULL 表示「未录入」，与「0 分」是两回事。 */
    public record UserRow(String id, String nickname, String campus, String verifyStatus,
                          Integer reputation, String levelLabel, String phone, LocalDate joined,
                          String passwordHash, String grade, String major, String studentNo,
                          boolean online, LocalDateTime createdAt,
                          String role, boolean banned, String banReason, LocalDateTime bannedAt,
                          String bannedBy) {
    }

    private static final String COLS =
            "id,nickname,campus,verify_status,reputation,level_label,phone,joined,password_hash,"
                    + "grade,major,student_no,online,created_at,role,banned,ban_reason,banned_at,banned_by";

    private static final RowMapper<UserRow> MAPPER = (rs, i) -> map(rs);

    private final JdbcTemplate jdbc;

    public UserRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    private static UserRow map(ResultSet rs) throws SQLException {
        int rep = rs.getInt("reputation");
        Integer reputation = rs.wasNull() ? null : rep;
        Date joined = rs.getDate("joined");
        Timestamp created = rs.getTimestamp("created_at");
        Timestamp bannedAt = rs.getTimestamp("banned_at");
        return new UserRow(
                rs.getString("id"),
                rs.getString("nickname"),
                rs.getString("campus"),
                rs.getString("verify_status"),
                reputation,
                rs.getString("level_label"),
                rs.getString("phone"),
                joined == null ? null : joined.toLocalDate(),
                rs.getString("password_hash"),
                rs.getString("grade"),
                rs.getString("major"),
                rs.getString("student_no"),
                rs.getBoolean("online"),
                created == null ? null : created.toLocalDateTime(),
                rs.getString("role"),
                rs.getBoolean("banned"),
                rs.getString("ban_reason"),
                bannedAt == null ? null : bannedAt.toLocalDateTime(),
                rs.getString("banned_by"));
    }

    public Optional<UserRow> findById(String id) {
        List<UserRow> rows = jdbc.query("SELECT " + COLS + " FROM users WHERE id = ?", MAPPER, id);
        return rows.isEmpty() ? Optional.empty() : Optional.of(rows.get(0));
    }

    public Optional<UserRow> findByPhone(String phone) {
        List<UserRow> rows = jdbc.query("SELECT " + COLS + " FROM users WHERE phone = ?", MAPPER, phone);
        return rows.isEmpty() ? Optional.empty() : Optional.of(rows.get(0));
    }

    public List<UserRow> findByIds(Collection<String> ids) {
        if (ids == null || ids.isEmpty()) {
            return Collections.emptyList();
        }
        String marks = String.join(",", Collections.nCopies(ids.size(), "?"));
        return jdbc.query("SELECT " + COLS + " FROM users WHERE id IN (" + marks + ") ORDER BY id",
                MAPPER, ids.toArray());
    }

    /** 下一个用户编号：U07、U08……（与底图编号规则一致，不用自增主键对外） */
    public String nextId() {
        Integer max = jdbc.queryForObject(
                "SELECT COALESCE(MAX(CAST(SUBSTRING(id,2) AS UNSIGNED)),0)+1 FROM users", Integer.class);
        return String.format("U%02d", max == null ? 1 : max);
    }

    public void insert(String id, String nickname, String campus, String verifyStatus,
                       Integer reputation, String levelLabel, String phone, LocalDate joined,
                       String passwordHash) {
        jdbc.update("""
                INSERT INTO users(id,nickname,campus,verify_status,reputation,level_label,phone,joined,
                                  password_hash,online,created_at)
                VALUES(?,?,?,?,?,?,?,?,?,0,NOW())
                """, id, nickname, campus, verifyStatus, reputation, levelLabel, phone,
                Date.valueOf(joined), passwordHash);
    }

    /** 学生认证：认证通过后回填学号/年级/专业，并切换认证状态 */
    public void verify(String id, String studentNo, String grade, String major) {
        jdbc.update("UPDATE users SET verify_status='verified', student_no=?, grade=?, major=? WHERE id=?",
                studentNo, grade, major, id);
    }

    public void updateProfile(String id, String nickname, String campus) {
        jdbc.update("UPDATE users SET nickname=?, campus=? WHERE id=?", nickname, campus, id);
    }

    /** 修改密码：只改口令散列，会话不受影响 */
    public void updatePassword(String id, String passwordHash) {
        jdbc.update("UPDATE users SET password_hash=? WHERE id=?", passwordHash, id);
    }
}
