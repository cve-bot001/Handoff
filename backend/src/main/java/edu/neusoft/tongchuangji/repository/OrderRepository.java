package edu.neusoft.tongchuangji.repository;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

@Repository
public class OrderRepository {

    public record OrderRow(String id, String goodsId, String buyerId, String sellerId, String status,
                           BigDecimal amount, String meetPlace, boolean buyerOk, boolean sellerOk,
                           boolean escrowed, String contactPhone, boolean reviewed, String cancelReason,
                           String payRequestNo, LocalDateTime paidAt, LocalDateTime createdAt) {
    }

    private static final String COLS =
            "id,goods_id,buyer_id,seller_id,status,amount,meet_place,buyer_ok,seller_ok,escrowed,"
                    + "contact_phone,reviewed,cancel_reason,pay_request_no,paid_at,created_at";

    private static final RowMapper<OrderRow> MAPPER = OrderRepository::map;

    private final JdbcTemplate jdbc;

    public OrderRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    private static OrderRow map(ResultSet rs, int i) throws SQLException {
        Timestamp paid = rs.getTimestamp("paid_at");
        Timestamp created = rs.getTimestamp("created_at");
        return new OrderRow(rs.getString("id"), rs.getString("goods_id"), rs.getString("buyer_id"),
                rs.getString("seller_id"), rs.getString("status"), rs.getBigDecimal("amount"),
                rs.getString("meet_place"), rs.getBoolean("buyer_ok"), rs.getBoolean("seller_ok"),
                rs.getBoolean("escrowed"), rs.getString("contact_phone"), rs.getBoolean("reviewed"),
                rs.getString("cancel_reason"), rs.getString("pay_request_no"),
                paid == null ? null : paid.toLocalDateTime(),
                created == null ? null : created.toLocalDateTime());
    }

    public Optional<OrderRow> findById(String id) {
        List<OrderRow> rows = jdbc.query("SELECT " + COLS + " FROM orders WHERE id=?", MAPPER, id);
        return rows.isEmpty() ? Optional.empty() : Optional.of(rows.get(0));
    }

    /** role：buyer / seller / all（all 表示我两边都看，个人中心默认给 all） */
    public List<OrderRow> listByUser(String userId, String role) {
        String sql;
        if ("buyer".equalsIgnoreCase(role)) {
            sql = "SELECT " + COLS + " FROM orders WHERE buyer_id=? ORDER BY created_at DESC";
            return jdbc.query(sql, MAPPER, userId);
        }
        if ("seller".equalsIgnoreCase(role)) {
            sql = "SELECT " + COLS + " FROM orders WHERE seller_id=? ORDER BY created_at DESC";
            return jdbc.query(sql, MAPPER, userId);
        }
        return jdbc.query("SELECT " + COLS + " FROM orders WHERE buyer_id=? OR seller_id=? "
                + "ORDER BY created_at DESC", MAPPER, userId, userId);
    }

    public Optional<OrderRow> findActiveByGoods(String goodsId) {
        List<OrderRow> rows = jdbc.query("SELECT " + COLS + " FROM orders WHERE goods_id=? "
                + "AND status IN ('pendingPay','pendingMeet','pendingReceive') "
                + "ORDER BY created_at DESC LIMIT 1", MAPPER, goodsId);
        return rows.isEmpty() ? Optional.empty() : Optional.of(rows.get(0));
    }

    public String nextId() {
        Integer max = jdbc.queryForObject(
                "SELECT COALESCE(MAX(CAST(SUBSTRING(id,2) AS UNSIGNED)),0)+1 FROM orders", Integer.class);
        return String.format("O%02d", max == null ? 1 : max);
    }

    public void insert(String id, String goodsId, String buyerId, String sellerId,
                       String status, BigDecimal amount, String meetPlace) {
        jdbc.update("""
                INSERT INTO orders(id,goods_id,buyer_id,seller_id,status,amount,meet_place,
                                   buyer_ok,seller_ok,escrowed,reviewed,created_at)
                VALUES(?,?,?,?,?,?,?,0,0,0,0,NOW())
                """, id, goodsId, buyerId, sellerId, status, amount, meetPlace);
    }

    /**
     * 带前置状态的更新：WHERE 里带上期望状态，靠影响行数判断有没有被人抢先改掉。
     * 这是最朴素也最可靠的「防后写覆盖先写」——不需要额外锁。
     */
    public boolean updateStatusIf(String id, String expectStatus, String newStatus) {
        return jdbc.update("UPDATE orders SET status=? WHERE id=? AND status=?",
                newStatus, id, expectStatus) == 1;
    }

    /** 支付成功：进入待面交 + 标记资金托管 + 记录托管后可见的联系方式（BR12） */
    public boolean paySuccess(String id, String contactPhone) {
        return jdbc.update("""
                UPDATE orders SET status='pendingMeet', escrowed=1, paid_at=NOW(), contact_phone=?
                WHERE id=? AND status='pendingPay'
                """, contactPhone, id) == 1;
    }

    /** 支付失败：状态原地不动，只记下这次失败的请求号，便于用户凭号查（Q09 演示） */
    public void recordPayFailure(String id, String requestNo) {
        jdbc.update("UPDATE orders SET pay_request_no=? WHERE id=?", requestNo, id);
    }

    /** 单方确认：只改自己那一侧，另一方未确认时状态不变（十组不可压平语义之一） */
    public void confirmBy(String id, boolean isBuyer) {
        if (isBuyer) {
            jdbc.update("UPDATE orders SET buyer_ok=1 WHERE id=?", id);
        } else {
            jdbc.update("UPDATE orders SET seller_ok=1 WHERE id=?", id);
        }
    }

    public void finish(String id) {
        jdbc.update("UPDATE orders SET status='done' WHERE id=?", id);
    }

    public void cancel(String id, String reason) {
        jdbc.update("UPDATE orders SET status='canceled', cancel_reason=? WHERE id=?", reason, id);
    }

    public void markReviewed(String id) {
        jdbc.update("UPDATE orders SET reviewed=1 WHERE id=?", id);
    }

    /* ---------------- 超时未支付（下单后一直不付款） ---------------- */

    /** 只取必要的四个字段：定时任务不需要整行 */
    public record ExpiredOrder(String id, String goodsId, String buyerId, String sellerId) {
    }

    /** 状态为待付款、且创建时间早于 N 分钟前；一次最多取 limit 笔，避免一把锁太久 */
    public List<ExpiredOrder> findExpiredPendingPay(int timeoutMinutes, int limit) {
        return jdbc.query("""
                SELECT id,goods_id,buyer_id,seller_id FROM orders
                WHERE status='pendingPay'
                  AND created_at < DATE_SUB(NOW(), INTERVAL ? MINUTE)
                ORDER BY created_at
                LIMIT ?
                """, (rs, i) -> new ExpiredOrder(
                        rs.getString("id"), rs.getString("goods_id"),
                        rs.getString("buyer_id"), rs.getString("seller_id")),
                timeoutMinutes, limit);
    }

    /**
     * 超时取消：WHERE 带上 pendingPay，抢不到就返回 false。
     * 定时任务与用户操作会同时发生（刚点付款 / 刚点取消），靠影响行数判断谁先到。
     */
    public boolean cancelIfPendingPay(String id, String reason) {
        return jdbc.update("UPDATE orders SET status='canceled', cancel_reason=? "
                + "WHERE id=? AND status='pendingPay'", reason, id) == 1;
    }
}
