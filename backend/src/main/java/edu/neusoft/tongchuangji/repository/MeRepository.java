package edu.neusoft.tongchuangji.repository;

import edu.neusoft.tongchuangji.ws.RealtimeEvent;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

/**
 * 「我的」相关：通知、收藏、信誉流水、评价、求购。
 * 这些读多写少，全部走一个仓库，避免仓库类泛滥。
 */
@Repository
public class MeRepository {

    public record NotificationRow(String id, String text, boolean readFlag, LocalDateTime createdAt) {
    }

    public record FavoriteRow(String goodsId, String title, BigDecimal price, String status,
                              String cover, String catId, LocalDateTime createdAt) {
    }

    public record CreditRow(String item, int delta, LocalDateTime atLabel) {
    }

    public record ReviewRow(String orderId, String targetUserId, String fromUserId, int stars, String text,
                            LocalDateTime createdAt) {
    }

    public record WantRow(String id, String title, String description, BigDecimal rangeMin, BigDecimal rangeMax,
                          String byUserId, int responders, boolean open, LocalDateTime createdAt,
                          int revision, boolean alertEnabled) {
    }

    public record UserSettings(boolean notifyMessage, boolean notifyOrder, boolean notifySystem,
                               String phoneVisibility) {
    }

    private final JdbcTemplate jdbc;
    private final IdSequence ids;
    private final ApplicationEventPublisher events;

    public MeRepository(JdbcTemplate jdbc, ApplicationEventPublisher events, IdSequence ids) {
        this.jdbc = jdbc;
        this.events = events;
        this.ids = ids;
    }

    // ---------------- 通知 ----------------

    public List<NotificationRow> listNotifications(String userId) {
        return jdbc.query("SELECT id,text,read_flag,created_at FROM notification WHERE user_id=? "
                        + "ORDER BY created_at DESC,LENGTH(id) DESC,id DESC",
                (rs, i) -> new NotificationRow(rs.getString("id"), rs.getString("text"),
                        rs.getBoolean("read_flag"),
                        rs.getTimestamp("created_at").toLocalDateTime()), userId);
    }

    public int countUnreadNotifications(String userId) {
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM notification WHERE user_id=? AND read_flag=0", Integer.class, userId);
        return n == null ? 0 : n;
    }

    public void markNotificationsRead(String userId) {
        jdbc.update("UPDATE notification SET read_flag=1 WHERE user_id=? AND read_flag=0", userId);
    }

    // ---------------- 收藏 ----------------

    /**
     * 收藏列表带上商品现状：已售出 / 已下架的收藏项要保留并标失效，
     * 不能悄悄消失 —— 否则用户会以为自己没收藏过（十组不可压平语义之一）。
     */
    public List<FavoriteRow> listFavorites(String userId) {
        return jdbc.query("""
                SELECT g.id, g.title, g.price, g.status, g.cover, g.cat_id, f.created_at
                FROM favorite f JOIN goods g ON g.id = f.goods_id
                WHERE f.user_id = ?
                ORDER BY f.created_at DESC
                """, (rs, i) -> new FavoriteRow(rs.getString("id"), rs.getString("title"),
                rs.getBigDecimal("price"), rs.getString("status"), rs.getString("cover"),
                rs.getString("cat_id"),
                rs.getTimestamp("created_at").toLocalDateTime()), userId);
    }

    public boolean isFavorite(String userId, String goodsId) {
        Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM favorite WHERE user_id=? AND goods_id=?",
                Integer.class, userId, goodsId);
        return n != null && n > 0;
    }

    public void addFavorite(String userId, String goodsId) {
        jdbc.update("INSERT IGNORE INTO favorite(user_id,goods_id,created_at) VALUES(?,?,NOW())",
                userId, goodsId);
    }

    public void removeFavorite(String userId, String goodsId) {
        jdbc.update("DELETE FROM favorite WHERE user_id=? AND goods_id=?", userId, goodsId);
    }

    // ---------------- 信誉 ----------------

    public List<CreditRow> listCredit(String userId) {
        return jdbc.query("SELECT item,delta,at_label FROM credit_ledger WHERE user_id=? "
                        + "ORDER BY at_label DESC",
                (rs, i) -> new CreditRow(rs.getString("item"), rs.getInt("delta"),
                        rs.getTimestamp("at_label").toLocalDateTime()), userId);
    }

    public List<ReviewRow> listReviews(String targetUserId) {
        return jdbc.query("SELECT order_id,target_user_id,from_user_id,stars,text,created_at FROM review "
                        + "WHERE target_user_id=? ORDER BY created_at DESC",
                (rs, i) -> new ReviewRow(rs.getString("order_id"), rs.getString("target_user_id"), rs.getString("from_user_id"),
                        rs.getInt("stars"), rs.getString("text"),
                        rs.getTimestamp("created_at").toLocalDateTime()), targetUserId);
    }

    // ---------------- 统计 ----------------

    /** 个人中心的四个数字：在售 / 已售出 / 收藏 / 收到评价 */
    public int countGoodsByStatus(String userId, String status) {
        Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM goods WHERE seller_id=? AND status=?",
                Integer.class, userId, status);
        return n == null ? 0 : n;
    }

    public int countFavorites(String userId) {
        Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM favorite WHERE user_id=?",
                Integer.class, userId);
        return n == null ? 0 : n;
    }

    public int countReviews(String userId) {
        Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM review WHERE target_user_id=?",
                Integer.class, userId);
        return n == null ? 0 : n;
    }

    /** 交易完成数：我作为买方或卖方、状态为 done 的订单数 */
    public int countDoneOrders(String userId) {
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM orders WHERE status='done' AND (buyer_id=? OR seller_id=?)",
                Integer.class, userId, userId);
        return n == null ? 0 : n;
    }

    // ---------------- 求购 ----------------

    public List<WantRow> listWants() {
        return jdbc.query(WANT_SELECT + " ORDER BY created_at DESC, id DESC", WANT_MAPPER);
    }

    private static final String WANT_SELECT =
            "SELECT id,title,description,range_min,range_max,by_user_id,responders,is_open,created_at,revision,alert_enabled FROM want";
    private static final RowMapper<WantRow> WANT_MAPPER = (rs, i) ->
            new WantRow(rs.getString("id"), rs.getString("title"), rs.getString("description"),
                    rs.getBigDecimal("range_min"), rs.getBigDecimal("range_max"), rs.getString("by_user_id"),
                    rs.getInt("responders"), rs.getBoolean("is_open"), ts(rs.getTimestamp("created_at")),
                    rs.getInt("revision"), rs.getBoolean("alert_enabled"));

    /** 下一个求购编号 W01、W02……（与底图编号规则一致，不用自增主键对外） */
    public String nextWantId() {
        return ids.next("W");
    }

    public void insertWant(String id, String title, String description, BigDecimal lo, BigDecimal hi, String byUserId) {
        jdbc.update("INSERT INTO want(id,title,description,range_min,range_max,by_user_id,responders,is_open,created_at) "
                + "VALUES(?,?,?,?,?,?,0,1,NOW())", id, title, description, lo, hi, byUserId);
    }

    public Optional<WantRow> findWant(String id) {
        return jdbc.query(WANT_SELECT + " WHERE id=?", WANT_MAPPER, id).stream().findFirst();
    }

    /** 关闭、重新开放和发起求购会话共用行锁，避免关闭后又新建会话。 */
    public Optional<WantRow> lockWant(String id) {
        return jdbc.query(WANT_SELECT + " WHERE id=? FOR UPDATE", WANT_MAPPER, id).stream().findFirst();
    }

    public void setWantOpen(String id, String ownerId, boolean open) {
        jdbc.update("UPDATE want SET revision=revision+1, alert_enabled=0, is_open=? WHERE id=? AND by_user_id=?", open, id, ownerId);
    }

    /** 编辑自己的求购：仅本人、且仍在进行中时可改 */
    public int updateWant(String id, String title, String description, BigDecimal lo, BigDecimal hi) {
        return jdbc.update("UPDATE want SET revision=revision+1, alert_enabled=0, title=?, description=?, range_min=?, range_max=? WHERE id=? AND is_open=1",
                title, description, lo, hi, id);
    }

    /** 关闭自己的求购（幂等：已关闭的再关返回 0 行） */
    public int closeWant(String id) {
        return jdbc.update("UPDATE want SET revision=revision+1, alert_enabled=0, is_open=0 WHERE id=? AND is_open=1", id);
    }

    // ---------------- 设置 / 注销 / 反馈 ----------------

    public UserSettings settings(String userId) {
        return jdbc.queryForObject(
                "SELECT notify_message,notify_order,notify_system,phone_visibility FROM users WHERE id=?",
                (rs, i) -> new UserSettings(rs.getBoolean("notify_message"),
                        rs.getBoolean("notify_order"), rs.getBoolean("notify_system"),
                        rs.getString("phone_visibility")), userId);
    }

    public void updateSettings(String userId, Boolean notifyMessage, Boolean notifyOrder,
                               Boolean notifySystem, String phoneVisibility) {
        jdbc.update("""
                UPDATE users SET
                  notify_message = COALESCE(?, notify_message),
                  notify_order   = COALESCE(?, notify_order),
                  notify_system  = COALESCE(?, notify_system),
                  phone_visibility = COALESCE(?, phone_visibility)
                WHERE id = ?
                """, notifyMessage, notifyOrder, notifySystem, phoneVisibility, userId);
    }

    public void updateCampus(String userId, String campus) {
        jdbc.update("UPDATE users SET campus=? WHERE id=?", campus, userId);
    }

    public int countActiveOrders(String userId) {
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM orders WHERE status IN ('pendingPay','pendingMeet','pendingReceive') "
                        + "AND (buyer_id=? OR seller_id=?)", Integer.class, userId, userId);
        return n == null ? 0 : n;
    }

    /** 注销采用「匿名化」而不是物理删除：历史订单与评价仍可被对方看到，但不能再登录。 */
    public void softDeleteUser(String userId) {
        jdbc.update("""
                UPDATE users SET nickname='已注销用户', campus='', verify_status='notVerified',
                  reputation=NULL, level_label='新同学', phone=CONCAT('del_', id),
                  password_hash='DELETED', grade=NULL, major=NULL, student_no=NULL, online=0,
                  notify_message=0, notify_order=0, notify_system=0, phone_visibility='none'
                WHERE id=?
                """, userId);
        jdbc.update("UPDATE goods SET revision=revision+1, status='offShelf' WHERE seller_id=? AND status<>'soldOut'", userId);
        jdbc.update("DELETE FROM favorite WHERE user_id=?", userId);
        jdbc.update("UPDATE want SET revision=revision+1, alert_enabled=0, is_open=0 WHERE by_user_id=?", userId);
        jdbc.update("DELETE FROM notification WHERE user_id=?", userId);
        jdbc.update("DELETE FROM credit_ledger WHERE user_id=?", userId);
    }

    public void insertFeedback(String userId, String text) {
        jdbc.update("INSERT INTO feedback(user_id,text,created_at) VALUES(?,?,NOW())", userId, text);
    }

    // ---------------- 举报 ----------------

    public record ReportRow(String id, String reporterId, String targetType, String targetId,
                            String reason, String detail, String status, LocalDateTime createdAt) {
    }

    public String nextReportId() {
        Integer max = jdbc.queryForObject(
                "SELECT COALESCE(MAX(CAST(SUBSTRING(id,2) AS UNSIGNED)),0)+1 FROM report",
                Integer.class);
        return String.format("R%02d", max == null ? 1 : max);
    }

    public void insertReport(String reporterId, String targetType, String targetId,
                             String reason, String detail) {
        jdbc.update("INSERT INTO report(id,reporter_id,target_type,target_id,reason,detail,status,created_at) "
                        + "VALUES(?,?,?,?,?,?,'pending',NOW())",
                nextReportId(), reporterId, targetType, targetId, reason, detail);
    }

    /** 同一举报人对同一对象是否还有未处理的举报（S31：重复举报不重复入库） */
    public boolean hasPendingReport(String reporterId, String targetType, String targetId) {
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM report WHERE reporter_id=? AND target_type=? AND target_id=? "
                        + "AND status='pending'", Integer.class, reporterId, targetType, targetId);
        return n != null && n > 0;
    }

    /** 违规处罚扣信誉分：未录入信誉的新同学以初始 60 分为基准（BR03） */
    public void penalizeReputation(String userId, int delta) {
        Integer cur = jdbc.queryForObject("SELECT reputation FROM users WHERE id=?", Integer.class, userId);
        int base = cur == null ? 60 : cur;
        int next = Math.max(0, Math.min(100, base + delta));
        String level = next >= 90 ? "信誉优秀" : next >= 75 ? "信誉良好"
                : next >= 60 ? "信誉一般" : "信誉较低";
        jdbc.update("UPDATE users SET reputation=?, level_label=? WHERE id=?", next, level, userId);
    }

    public List<ReportRow> listReports(String reporterId) {
        return jdbc.query("SELECT id,reporter_id,target_type,target_id,reason,detail,status,created_at "
                        + "FROM report WHERE reporter_id=? ORDER BY created_at DESC",
                (rs, i) -> new ReportRow(rs.getString("id"), rs.getString("reporter_id"),
                        rs.getString("target_type"), rs.getString("target_id"),
                        rs.getString("reason"), rs.getString("detail"), rs.getString("status"),
                        rs.getTimestamp("created_at").toLocalDateTime()), reporterId);
    }

    // ---------------- 评价 / 信誉 ----------------

    public boolean hasReviewed(String orderId, String fromUserId) {
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM review WHERE order_id=? AND from_user_id=?",
                Integer.class, orderId, fromUserId);
        return n != null && n > 0;
    }

    public void insertReview(String orderId, String targetUserId, String fromUserId,
                             int stars, String text) {
        jdbc.update("INSERT INTO review(order_id,target_user_id,from_user_id,stars,text,created_at) "
                + "VALUES(?,?,?,?,?,NOW())", orderId, targetUserId, fromUserId, stars, text);
    }

    public void addCredit(String userId, String item, int delta) {
        jdbc.update("INSERT INTO credit_ledger(user_id,item,delta,at_label) VALUES(?,?,?,NOW())",
                userId, item, delta);
    }

    @Transactional
    public void addNotification(String userId, String text) {
        String id = ids.next("N");
        jdbc.update("INSERT INTO notification(id,user_id,text,read_flag,created_at) VALUES(?,?,?,0,NOW())",
                id, userId, text);
        // 通知落库后叫醒前端刷新角标；订单/审核/举报/封禁等所有通知都走这里，一处接入全覆盖
        events.publishEvent(new RealtimeEvent(userId, RealtimeEvent.NOTICE, java.util.Map.of("text", text)));
    }

    public void addReputation(String userId, int delta) {
        Integer cur = jdbc.queryForObject("SELECT reputation FROM users WHERE id=?", Integer.class, userId);
        int base = cur == null ? 80 : cur;
        int next = Math.max(0, Math.min(100, base + delta));
        String level = next >= 90 ? "信誉优秀" : next >= 75 ? "信誉良好"
                : next >= 60 ? "信誉一般" : "信誉较低";
        jdbc.update("UPDATE users SET reputation=?, level_label=? WHERE id=?", next, level, userId);
    }

    private static LocalDateTime ts(Timestamp t) {
        return t == null ? null : t.toLocalDateTime();
    }
}
