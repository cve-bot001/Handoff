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
                           BigDecimal amount, String meetPlace, LocalDateTime meetAt,
                           LocalDateTime receiveDueAt,
                           boolean buyerOk, boolean sellerOk,
                           boolean escrowed, String contactPhone, boolean reviewed, String cancelReason,
                           String canceledBy, String payRequestNo, String payMethod, LocalDateTime paidAt,
                           LocalDateTime refundedAt, LocalDateTime settledAt, LocalDateTime createdAt) {
    }

    private static final String COLS =
            "id,goods_id,buyer_id,seller_id,status,amount,meet_place,meet_at,receive_due_at,buyer_ok,seller_ok,escrowed,"
                    + "contact_phone,reviewed,cancel_reason,canceled_by,pay_request_no,pay_method,paid_at,"
                    + "refunded_at,settled_at,created_at";

    private static final RowMapper<OrderRow> MAPPER = OrderRepository::map;

    private final JdbcTemplate jdbc;
    private final IdSequence ids;

    public OrderRepository(JdbcTemplate jdbc, IdSequence ids) {
        this.ids = ids;
        this.jdbc = jdbc;
    }

    private static LocalDateTime ts(ResultSet rs, String col) throws SQLException {
        Timestamp t = rs.getTimestamp(col);
        return t == null ? null : t.toLocalDateTime();
    }

    private static OrderRow map(ResultSet rs, int i) throws SQLException {
        return new OrderRow(rs.getString("id"), rs.getString("goods_id"), rs.getString("buyer_id"),
                rs.getString("seller_id"), rs.getString("status"), rs.getBigDecimal("amount"),
                rs.getString("meet_place"), ts(rs, "meet_at"), ts(rs, "receive_due_at"),
                rs.getBoolean("buyer_ok"), rs.getBoolean("seller_ok"),
                rs.getBoolean("escrowed"), rs.getString("contact_phone"), rs.getBoolean("reviewed"),
                rs.getString("cancel_reason"), rs.getString("canceled_by"), rs.getString("pay_request_no"), rs.getString("pay_method"),
                ts(rs, "paid_at"), ts(rs, "refunded_at"), ts(rs, "settled_at"), ts(rs, "created_at"));
    }

    public Optional<OrderRow> findById(String id) {
        List<OrderRow> rows = jdbc.query("SELECT " + COLS + " FROM orders WHERE id=?", MAPPER, id);
        return rows.isEmpty() ? Optional.empty() : Optional.of(rows.get(0));
    }

    public Optional<OrderRow> lockById(String id) {
        List<OrderRow> rows = jdbc.query("SELECT " + COLS + " FROM orders WHERE id=? FOR UPDATE", MAPPER, id);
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
        return ids.next("O");
    }

    public void insert(String id, String goodsId, String buyerId, String sellerId,
                       String status, BigDecimal amount, String meetPlace, LocalDateTime meetAt) {
        jdbc.update("""
                INSERT INTO orders(id,goods_id,buyer_id,seller_id,status,amount,meet_place,meet_at,
                                   buyer_ok,seller_ok,escrowed,reviewed,created_at)
                VALUES(?,?,?,?,?,?,?,?,0,0,0,0,NOW())
                """, id, goodsId, buyerId, sellerId, status, amount, meetPlace,
                meetAt == null ? null : Timestamp.valueOf(meetAt));
    }

    /**
     * 带前置状态的更新：WHERE 里带上期望状态，靠影响行数判断有没有被人抢先改掉。
     * 这是最朴素也最可靠的「防后写覆盖先写」——不需要额外锁。
     */
    public boolean updateStatusIf(String id, String expectStatus, String newStatus) {
        return jdbc.update("UPDATE orders SET status=? WHERE id=? AND status=?",
                newStatus, id, expectStatus) == 1;
    }

    /**
     * 支付成功：进入待面交 + 标记资金托管 + 记录托管后可见的联系方式（BR12），
     * 同时记下支付方式与本次请求号。
     * WHERE status='pendingPay' 是幂等闸门：同一订单只有第一次能改成待面交。
     */
    public boolean paySuccess(String id, String contactPhone, String method, String requestNo) {
        return jdbc.update("""
                UPDATE orders SET status='pendingMeet', escrowed=1, paid_at=NOW(),
                       contact_phone=?, pay_method=?, pay_request_no=?
                WHERE id=? AND status='pendingPay'
                """, contactPhone, method, requestNo, id) == 1;
    }

    /** 支付失败：状态原地不动，只记下这次失败请求号，便于用户凭号查（Q09 演示） */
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

    /** 双方都确认 → 已完成，写入模拟放款时间（BR15）。带前置状态防重复流转。 */
    public boolean settle(String id) {
        return jdbc.update("UPDATE orders SET status='done', settled_at=NOW() "
                + "WHERE id=? AND status IN ('pendingMeet','pendingReceive')", id) == 1;
    }

    /** 仅对按报价买到的实物收尾。不同意向、取消的订单和后来修改过的求购均不受影响。 */
    public void closeFulfilledWant(String orderId) {
        jdbc.update("""
                UPDATE want w JOIN trade_offer a ON a.want_id=w.id
                   SET w.is_open=0,w.alert_enabled=0,w.revision=w.revision+1
                 WHERE a.order_id=? AND w.is_open=1 AND w.revision=a.want_revision
                """, orderId);
    }

    /** 取消：只允许在「待付款 / 待面交（双方均未确认）」时取消；待收货之后不允许直接取消（S43） */
    public boolean cancelIfOpen(String id, String reason, String canceledBy) {
        return jdbc.update("UPDATE orders SET status='canceled', cancel_reason=?, canceled_by=? "
                + "WHERE id=? AND status IN ('pendingPay','pendingMeet')", reason, canceledBy, id) == 1;
    }

    /** 待收货起算：一方确认后记录「到期自动完成」的时间（防另一方永远不确认把订单卡死） */
    public void setReceiveDue(String id, LocalDateTime dueAt) {
        jdbc.update("UPDATE orders SET receive_due_at=? WHERE id=? AND status='pendingReceive'",
                dueAt == null ? null : Timestamp.valueOf(dueAt), id);
    }

    /** 待收货超时兜底：到期仍是一方确认状态 → 自动完成并写模拟放款时间（带前置状态防重复） */
    public boolean autoSettleReceive(String id) {
        return jdbc.update("UPDATE orders SET buyer_ok=1, seller_ok=1, status='done', settled_at=NOW() "
                + "WHERE id=? AND status='pendingReceive'", id) == 1;
    }

    /** 已支付订单取消 → 记录模拟退款时间（BR15） */
    public int markRefunded(String id) {
        return jdbc.update("UPDATE orders SET refunded_at=NOW() "
                + "WHERE id=? AND paid_at IS NOT NULL AND refunded_at IS NULL", id);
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
        return jdbc.update("UPDATE orders SET status='canceled', cancel_reason=?, canceled_by='system' "
                + "WHERE id=? AND status='pendingPay'", reason, id) == 1;
    }

    /* ---------------- 超过约定面交时间 24 小时双方均未确认（BR10） ---------------- */

    public record MeetExpired(String id, String goodsId, String buyerId, String sellerId,
                              BigDecimal amount, boolean paid) {
    }

    /**
     * 待面交、双方都还没确认、且约定面交时间已过去 N 小时。
     * 一方已确认（pendingReceive）不算「双方均未确认」，不进入自动取消。
     */
    public List<MeetExpired> findExpiredPendingMeet(int hours, int limit) {
        return jdbc.query("""
                SELECT id,goods_id,buyer_id,seller_id,amount,paid_at FROM orders
                WHERE status='pendingMeet' AND buyer_ok=0 AND seller_ok=0
                  AND meet_at IS NOT NULL
                  AND meet_at < DATE_SUB(NOW(), INTERVAL ? HOUR)
                ORDER BY meet_at
                LIMIT ?
                """, (rs, i) -> new MeetExpired(
                        rs.getString("id"), rs.getString("goods_id"),
                        rs.getString("buyer_id"), rs.getString("seller_id"),
                        rs.getBigDecimal("amount"), rs.getTimestamp("paid_at") != null),
                hours, limit);
    }

    public boolean cancelIfPendingMeet(String id, String reason) {
        return jdbc.update("UPDATE orders SET status='canceled', cancel_reason=?, canceled_by='system' "
                + "WHERE id=? AND status='pendingMeet' AND buyer_ok=0 AND seller_ok=0", reason, id) == 1;
    }

    /* ---------------- 待收货超时（一方确认后另一方长期不确认） ---------------- */

    public record ReceiveExpired(String id, String goodsId, String buyerId, String sellerId,
                                 BigDecimal amount) {
    }

    /** 待收货且已到到期时间（receive_due_at 已过）的订单 */
    public List<ReceiveExpired> findExpiredPendingReceive(int limit) {
        return jdbc.query("""
                SELECT id,goods_id,buyer_id,seller_id,amount FROM orders
                WHERE status='pendingReceive' AND receive_due_at IS NOT NULL AND receive_due_at < NOW()
                ORDER BY receive_due_at
                LIMIT ?
                """, (rs, i) -> new ReceiveExpired(
                        rs.getString("id"), rs.getString("goods_id"),
                        rs.getString("buyer_id"), rs.getString("seller_id"), rs.getBigDecimal("amount")),
                limit);
    }
}
