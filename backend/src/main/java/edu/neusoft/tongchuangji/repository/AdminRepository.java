package edu.neusoft.tongchuangji.repository;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

/**
 * 管理端（P20—P22）专用 SQL。
 *
 * 单放一个 Repository 而不是往各业务仓库里塞管理方法：
 * 管理端读的是「待审核商品 / 举报工单 / 用户档案与计数」，与用户端查询口径不同（BR16 物理隔离）。
 */
@Repository
public class AdminRepository {

    public record ReportRow(String id, String reporterId, String targetType, String targetId,
                            String reason, String detail, String status, String action,
                            String handleNote, String handledBy, LocalDateTime handledAt,
                            LocalDateTime createdAt) {
    }

    public record PendingGoodsRow(String id, String title, java.math.BigDecimal price, String cover,
                                  String images, String sellerId, String sellerName, String catName,
                                  LocalDateTime createdAt, String auditNote) {
    }

    public record UserAdminRow(String id, String nickname, String campus, String verifyStatus,
                               Integer reputation, String levelLabel, String phone, String studentNo,
                               LocalDate joined, boolean banned, String banReason,
                               LocalDateTime bannedAt, String bannedBy, LocalDateTime createdAt,
                               int goodsCount, int reportCount, int activeOrders) {
    }

    public record ReportAgainstRow(String id, String targetType, String targetId, String reason,
                                   String detail, String status, LocalDateTime createdAt) {
    }

    private static final String REPORT_COLS =
            "id,reporter_id,target_type,target_id,reason,detail,status,action,handle_note,handled_by,handled_at,created_at";

    private final JdbcTemplate jdbc;

    public AdminRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    private static ReportRow mapReport(ResultSet rs, int i) throws SQLException {
        Timestamp ha = rs.getTimestamp("handled_at");
        Timestamp ca = rs.getTimestamp("created_at");
        return new ReportRow(rs.getString("id"), rs.getString("reporter_id"),
                rs.getString("target_type"), rs.getString("target_id"), rs.getString("reason"),
                rs.getString("detail"), rs.getString("status"), rs.getString("action"),
                rs.getString("handle_note"), rs.getString("handled_by"),
                ha == null ? null : ha.toLocalDateTime(),
                ca == null ? null : ca.toLocalDateTime());
    }

    public Optional<ReportRow> findReport(String id) {
        List<ReportRow> rows = jdbc.query("SELECT " + REPORT_COLS + " FROM report WHERE id=?",
                AdminRepository::mapReport, id);
        return rows.isEmpty() ? Optional.empty() : Optional.of(rows.get(0));
    }

    public List<ReportRow> listReportsByStatus(String status) {
        return jdbc.query("SELECT " + REPORT_COLS + " FROM report WHERE status=? ORDER BY created_at DESC",
                AdminRepository::mapReport, status);
    }

    public List<ReportRow> listReportsByTarget(String targetType, String targetId) {
        return jdbc.query("SELECT " + REPORT_COLS + " FROM report WHERE target_type=? AND target_id=? "
                        + "ORDER BY created_at DESC", AdminRepository::mapReport, targetType, targetId);
    }

    /** 同一对象被举报的累计次数（含已处置，用于「同类举报累计」提示） */
    public int countReportsByTarget(String targetType, String targetId) {
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM report WHERE target_type=? AND target_id=?",
                Integer.class, targetType, targetId);
        return n == null ? 0 : n;
    }

    /** 处置单条举报：WHERE 带 status='pending'，并发时只有一个人能成功（S45 / P21 并发态） */
    public int resolveReport(String id, String newStatus, String action, String note, String adminId) {
        return jdbc.update("UPDATE report SET status=?, action=?, handle_note=?, handled_by=?, handled_at=NOW() "
                        + "WHERE id=? AND status='pending'",
                newStatus, action, note, adminId, id);
    }

    /** 同一对象的其他待处理举报一起结案（多人重复举报合并处置，S44） */
    public int resolvePendingByTarget(String targetType, String targetId, String newStatus,
                                      String action, String note, String adminId) {
        return jdbc.update("UPDATE report SET status=?, action=?, handle_note=?, handled_by=?, handled_at=NOW() "
                        + "WHERE target_type=? AND target_id=? AND status='pending'",
                newStatus, action, note, adminId, targetType, targetId);
    }

    // ---------------- 待审核商品 ----------------

    public List<PendingGoodsRow> pendingGoods() {
        return jdbc.query("""
                SELECT g.id,g.title,g.price,g.cover,g.images,g.seller_id,g.created_at,g.audit_note,
                       u.nickname AS seller_name, c.name AS cat_name
                FROM goods g
                LEFT JOIN users u ON u.id=g.seller_id
                LEFT JOIN category c ON c.id=g.cat_id
                WHERE g.status='pendingReview'
                ORDER BY g.created_at ASC
                """, (rs, i) -> {
            Timestamp t = rs.getTimestamp("created_at");
            return new PendingGoodsRow(rs.getString("id"), rs.getString("title"),
                    rs.getBigDecimal("price"), rs.getString("cover"), rs.getString("images"),
                    rs.getString("seller_id"), rs.getString("seller_name"), rs.getString("cat_name"),
                    t == null ? null : t.toLocalDateTime(), rs.getString("audit_note"));
        });
    }

    /** 审核通过：有图 → 直接回在售 */
    public int approveToOnSale(String id) {
        return jdbc.update("UPDATE goods SET revision=revision+1, status='onSale', audit_note=NULL, photo_left=NULL, "
                + "off_shelf_at=NULL WHERE id=? AND status='pendingReview'", id);
    }

    /** 审核通过：无图 → 回待补图，72 小时从审核通过这一刻重新计时（不然按发布时间算早就超时了） */
    public int approveToNeedPhoto(String id) {
        return jdbc.update("UPDATE goods SET revision=revision+1, status='needPhoto', audit_note=NULL, photo_left=72, "
                + "created_at=NOW(), off_shelf_at=NULL WHERE id=? AND status='pendingReview'", id);
    }

    /** 审核驳回：落已下架并记下驳回原因（卖家能在「我的发布」看到） */
    public int rejectPendingGoods(String id, String note) {
        return jdbc.update("UPDATE goods SET revision=revision+1, status='offShelf', off_shelf_at=NOW(), audit_note=?, photo_left=NULL "
                + "WHERE id=? AND status='pendingReview'", note, id);
    }

    // ---------------- 举报处置对商品/用户的影响 ----------------

    /** 管理员下架商品（带前置状态：已售出/已删除不能下架） */
    public int adminOffShelfGoods(String id, String note) {
        return jdbc.update("UPDATE goods SET revision=revision+1, status='offShelf', off_shelf_at=NOW(), audit_note=? "
                + "WHERE id=? AND status NOT IN ('soldOut','deleted')", note, id);
    }

    public int banUser(String userId, String adminId, String reason) {
        return jdbc.update("UPDATE users SET banned=1, ban_reason=?, banned_at=NOW(), banned_by=? "
                + "WHERE id=? AND banned=0 AND role='user'", reason, adminId, userId);
    }

    public int unbanUser(String userId) {
        return jdbc.update("UPDATE users SET banned=0, ban_reason=NULL, banned_at=NULL, banned_by=NULL "
                + "WHERE id=? AND banned=1", userId);
    }

    /** 封禁生效时名下在售/待补图/待审核商品一并下架；已售出与已删除的不动（BR17） */
    public int offShelfAllGoods(String userId) {
        return jdbc.update("UPDATE goods SET revision=revision+1, status='offShelf', off_shelf_at=NOW() "
                + "WHERE seller_id=? AND status NOT IN ('soldOut','deleted')", userId);
    }

    // ---------------- 用户管理 ----------------

    /**
     * 用户管理列表 / 详情共用的查询。
     * q：昵称、学号、手机号（后四位也行，走 LIKE %q%）；status：all/verified/notVerified/banned
     * singleId 非空时只查这一个用户（详情用）。
     */
    public List<UserAdminRow> queryUsers(String q, String status, String singleId) {
        StringBuilder sql = new StringBuilder("""
                SELECT u.id,u.nickname,u.campus,u.verify_status,u.reputation,u.level_label,u.phone,
                       u.student_no,u.joined,u.banned,u.ban_reason,u.banned_at,u.banned_by,u.created_at,
                  (SELECT COUNT(*) FROM goods g WHERE g.seller_id=u.id AND g.status<>'deleted') AS goods_count,
                  (SELECT COUNT(*) FROM report r WHERE (r.target_type='user' AND r.target_id=u.id)
                     OR (r.target_type='goods' AND r.target_id IN (SELECT g2.id FROM goods g2 WHERE g2.seller_id=u.id)))
                     AS report_count,
                  (SELECT COUNT(*) FROM orders o WHERE (o.buyer_id=u.id OR o.seller_id=u.id)
                     AND o.status IN ('pendingPay','pendingMeet','pendingReceive')) AS active_orders
                FROM users u WHERE u.role='user'
                """);
        List<Object> args = new ArrayList<>();
        if (singleId != null && !singleId.isBlank()) {
            sql.append(" AND u.id=?");
            args.add(singleId);
        }
        if (q != null && !q.isBlank()) {
            String like = "%" + q.trim() + "%";
            sql.append(" AND (u.nickname LIKE ? OR u.student_no LIKE ? OR u.phone LIKE ?)");
            args.add(like);
            args.add(like);
            args.add(like);
        }
        if ("verified".equals(status)) {
            sql.append(" AND u.verify_status='verified'");
        } else if ("notVerified".equals(status)) {
            sql.append(" AND u.verify_status<>'verified'");
        } else if ("banned".equals(status)) {
            sql.append(" AND u.banned=1");
        }
        sql.append(" ORDER BY u.created_at DESC, u.id ASC");

        return jdbc.query(sql.toString(), (rs, i) -> {
            int rep = rs.getInt("reputation");
            Integer reputation = rs.wasNull() ? null : rep;
            java.sql.Date joined = rs.getDate("joined");
            Timestamp bannedAt = rs.getTimestamp("banned_at");
            Timestamp createdAt = rs.getTimestamp("created_at");
            return new UserAdminRow(
                    rs.getString("id"), rs.getString("nickname"), rs.getString("campus"),
                    rs.getString("verify_status"), reputation, rs.getString("level_label"),
                    rs.getString("phone"), rs.getString("student_no"),
                    joined == null ? null : joined.toLocalDate(),
                    rs.getBoolean("banned"), rs.getString("ban_reason"),
                    bannedAt == null ? null : bannedAt.toLocalDateTime(), rs.getString("banned_by"),
                    createdAt == null ? null : createdAt.toLocalDateTime(),
                    rs.getInt("goods_count"), rs.getInt("report_count"), rs.getInt("active_orders"));
        }, args.toArray());
    }

    /** 针对某用户（含其名下商品的举报）最近 N 条举报 */
    public List<ReportAgainstRow> recentReportsAgainst(String userId, int limit) {
        return jdbc.query("""
                SELECT r.id,r.target_type,r.target_id,r.reason,r.detail,r.status,r.created_at
                FROM report r
                WHERE (r.target_type='user' AND r.target_id=?)
                   OR (r.target_type='goods' AND r.target_id IN (SELECT g.id FROM goods g WHERE g.seller_id=?))
                ORDER BY r.created_at DESC
                LIMIT ?
                """, (rs, i) -> {
            Timestamp t = rs.getTimestamp("created_at");
            return new ReportAgainstRow(rs.getString("id"), rs.getString("target_type"),
                    rs.getString("target_id"), rs.getString("reason"), rs.getString("detail"),
                    rs.getString("status"), t == null ? null : t.toLocalDateTime());
        }, userId, userId, limit);
    }
}
