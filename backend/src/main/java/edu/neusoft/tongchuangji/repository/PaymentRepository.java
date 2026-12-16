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

/**
 * 模拟支付流水（S42 / S43、BR14 / BR15）。
 *
 * 每次「确认支付」无论成功失败都留一条回执；成功那一行在后续取消 / 完成时
 * 原地流转为 refunded（模拟退款）/ settled（模拟放款给卖家）。
 * 同一订单只可能有一条 success（重复支付在 OrderService 被状态前置条件拦住）。
 */
@Repository
public class PaymentRepository {

    public record PaymentRow(String id, String orderId, String buyerId, String method,
                             BigDecimal amount, String status, String failReason,
                             LocalDateTime createdAt, LocalDateTime paidAt,
                             LocalDateTime refundedAt, LocalDateTime settledAt) {
    }

    private static final String COLS =
            "id,order_id,buyer_id,method,amount,status,fail_reason,created_at,paid_at,refunded_at,settled_at";

    private static final RowMapper<PaymentRow> MAPPER = PaymentRepository::map;

    private final JdbcTemplate jdbc;

    public PaymentRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    private static LocalDateTime ts(ResultSet rs, String col) throws SQLException {
        Timestamp t = rs.getTimestamp(col);
        return t == null ? null : t.toLocalDateTime();
    }

    private static PaymentRow map(ResultSet rs, int i) throws SQLException {
        return new PaymentRow(
                rs.getString("id"), rs.getString("order_id"), rs.getString("buyer_id"),
                rs.getString("method"), rs.getBigDecimal("amount"), rs.getString("status"),
                rs.getString("fail_reason"), ts(rs, "created_at"), ts(rs, "paid_at"),
                ts(rs, "refunded_at"), ts(rs, "settled_at"));
    }

    public List<PaymentRow> findByOrder(String orderId) {
        return jdbc.query("SELECT " + COLS + " FROM payment WHERE order_id=? ORDER BY created_at, id",
                MAPPER, orderId);
    }

    /** 失败尝试：只留一条失败回执，不改变订单/托管状态 */
    public void insertFailed(String id, String orderId, String buyerId, String method,
                             BigDecimal amount, String reason) {
        jdbc.update("""
                INSERT INTO payment(id,order_id,buyer_id,method,amount,status,fail_reason,created_at)
                VALUES(?,?,?,?,?,'failed',?,NOW())
                """, id, orderId, buyerId, method, amount, reason);
    }

    /** 成功：由 OrderService 在订单条件更新成功之后调用，保证一单最多一条成功记录 */
    public void insertSuccess(String id, String orderId, String buyerId, String method, BigDecimal amount) {
        jdbc.update("""
                INSERT INTO payment(id,order_id,buyer_id,method,amount,status,created_at,paid_at)
                VALUES(?,?,?,?,?,'success',NOW(),NOW())
                """, id, orderId, buyerId, method, amount);
    }

    /** 未确认交付前取消：托管中的那笔成功支付模拟原路退回 */
    public int markRefunded(String orderId) {
        return jdbc.update("UPDATE payment SET status='refunded', refunded_at=NOW() "
                + "WHERE order_id=? AND status='success'", orderId);
    }

    /** 双方确认完成：托管资金模拟放款给卖家（BR15） */
    public int markSettled(String orderId) {
        return jdbc.update("UPDATE payment SET status='settled', settled_at=NOW() "
                + "WHERE order_id=? AND status='success'", orderId);
    }
}
