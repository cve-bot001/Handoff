package edu.neusoft.tongchuangji.repository;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

/**
 * 操作审计日志存储。
 *
 * 只追加、不修改、不删除 —— 审计的价值就在于「事后无法抵赖」。
 * 查询仅供管理端（P23）使用，且只给字段子集，不把请求体原文吐出去。
 */
@Repository
public class AuditLogRepository {

    private final JdbcTemplate jdbc;

    public AuditLogRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public void insert(String actorId, String actorName, String method, String path,
                       String detail, String ip, int status, int costMs) {
        jdbc.update("INSERT INTO audit_log(actor_id,actor_name,method,path,detail,ip,status,cost_ms,created_at) "
                        + "VALUES(?,?,?,?,?,?,?,?,?)",
                actorId, actorName, method, path,
                truncate(detail, 500), truncate(ip, 64), status, costMs,
                Timestamp.valueOf(LocalDateTime.now()));
    }

    /** 管理端分页查询：可按操作人/路径关键字过滤，按时间倒序。 */
    public List<Map<String, Object>> list(String actorQ, String pathQ, int limit, int offset) {
        StringBuilder sql = new StringBuilder(
                "SELECT id,actor_id,actor_name,method,path,detail,ip,status,cost_ms,created_at FROM audit_log WHERE 1=1");
        java.util.List<Object> args = new java.util.ArrayList<>();
        if (actorQ != null && !actorQ.isBlank()) {
            sql.append(" AND (actor_id LIKE ? OR actor_name LIKE ?)");
            String like = "%" + actorQ.trim() + "%";
            args.add(like);
            args.add(like);
        }
        if (pathQ != null && !pathQ.isBlank()) {
            sql.append(" AND path LIKE ?");
            args.add("%" + pathQ.trim() + "%");
        }
        sql.append(" ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?");
        args.add(limit);
        args.add(offset);
        return jdbc.queryForList(sql.toString(), args.toArray());
    }

    public int count(String actorQ, String pathQ) {
        StringBuilder sql = new StringBuilder("SELECT COUNT(*) FROM audit_log WHERE 1=1");
        java.util.List<Object> args = new java.util.ArrayList<>();
        if (actorQ != null && !actorQ.isBlank()) {
            sql.append(" AND (actor_id LIKE ? OR actor_name LIKE ?)");
            String like = "%" + actorQ.trim() + "%";
            args.add(like);
            args.add(like);
        }
        if (pathQ != null && !pathQ.isBlank()) {
            sql.append(" AND path LIKE ?");
            args.add("%" + pathQ.trim() + "%");
        }
        Integer n = jdbc.queryForObject(sql.toString(), Integer.class, args.toArray());
        return n == null ? 0 : n;
    }

    private static String truncate(String s, int max) {
        if (s == null) {
            return null;
        }
        return s.length() <= max ? s : s.substring(0, max);
    }
}
