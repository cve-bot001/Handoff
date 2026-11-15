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
public class ChatRepository {

    public record ConversationRow(String id, String userA, String userB, String goodsId,
                                  String wantTitle, LocalDateTime createdAt) {
    }

    public record MessageRow(long id, String convId, String fromId, String type, String text,
                             BigDecimal price, Integer round, String state, boolean readFlag,
                             LocalDateTime createdAt) {
    }

    /** 会话列表用：带上对方、未读数、最后一条消息 */
    public record ConversationView(String id, String peerId, String goodsId, String wantTitle,
                                   int unread, LocalDateTime lastAt, String lastText,
                                   String lastType, boolean peerOnline) {
    }

    private static final RowMapper<MessageRow> MSG_MAPPER = ChatRepository::mapMsg;

    private final JdbcTemplate jdbc;

    public ChatRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    private static MessageRow mapMsg(ResultSet rs, int i) throws SQLException {
        int round = rs.getInt("round");
        Integer r = rs.wasNull() ? null : round;
        Timestamp ts = rs.getTimestamp("created_at");
        return new MessageRow(rs.getLong("id"), rs.getString("conv_id"), rs.getString("from_id"),
                rs.getString("type"), rs.getString("text"), rs.getBigDecimal("price"), r,
                rs.getString("state"), rs.getBoolean("read_flag"),
                ts == null ? null : ts.toLocalDateTime());
    }

    public Optional<ConversationRow> findConversation(String id) {
        List<ConversationRow> rows = jdbc.query(
                "SELECT id,user_a,user_b,goods_id,want_title,created_at FROM conversation WHERE id=?",
                (rs, i) -> new ConversationRow(rs.getString("id"), rs.getString("user_a"),
                        rs.getString("user_b"), rs.getString("goods_id"), rs.getString("want_title"),
                        rs.getTimestamp("created_at").toLocalDateTime()), id);
        return rows.isEmpty() ? Optional.empty() : Optional.of(rows.get(0));
    }

    /**
     * 我参与的全部会话。未读数 = 「不是我发的 且 未读」的消息条数。
     * 这里按会话逐个取最后一条消息（会话量很小，换来 SQL 可读，注释在此说明取舍）。
     */
    public List<ConversationView> listConversations(String userId) {
        List<ConversationRow> convs = jdbc.query(
                "SELECT id,user_a,user_b,goods_id,want_title,created_at FROM conversation "
                        + "WHERE user_a=? OR user_b=? ORDER BY created_at DESC",
                (rs, i) -> new ConversationRow(rs.getString("id"), rs.getString("user_a"),
                        rs.getString("user_b"), rs.getString("goods_id"), rs.getString("want_title"),
                        rs.getTimestamp("created_at").toLocalDateTime()), userId, userId);

        return convs.stream().map(c -> {
            String peer = c.userA().equals(userId) ? c.userB() : c.userA();
            Integer unread = jdbc.queryForObject(
                    "SELECT COUNT(*) FROM message WHERE conv_id=? AND from_id<>? AND read_flag=0",
                    Integer.class, c.id(), userId);
            List<MessageRow> last = jdbc.query(
                    "SELECT id,conv_id,from_id,type,text,price,round,state,read_flag,created_at "
                            + "FROM message WHERE conv_id=? ORDER BY id DESC LIMIT 1", MSG_MAPPER, c.id());
            Boolean online = jdbc.queryForObject("SELECT online FROM users WHERE id=?", Boolean.class, peer);
            MessageRow lm = last.isEmpty() ? null : last.get(0);
            return new ConversationView(c.id(), peer, c.goodsId(), c.wantTitle(),
                    unread == null ? 0 : unread,
                    lm == null ? c.createdAt() : lm.createdAt(),
                    lm == null ? "" : (lm.text() == null ? "" : lm.text()),
                    lm == null ? "text" : lm.type(),
                    online != null && online);
        }).sorted((a, b) -> b.lastAt().compareTo(a.lastAt())).toList();
    }

    public List<MessageRow> listMessages(String convId) {
        return jdbc.query("SELECT id,conv_id,from_id,type,text,price,round,state,read_flag,created_at "
                + "FROM message WHERE conv_id=? ORDER BY id", MSG_MAPPER, convId);
    }

    public void markRead(String convId, String readerId) {
        jdbc.update("UPDATE message SET read_flag=1 WHERE conv_id=? AND from_id<>?", convId, readerId);
    }

    public int countUnreadTotal(String userId) {
        Integer n = jdbc.queryForObject("""
                SELECT COUNT(*) FROM message m
                JOIN conversation c ON c.id = m.conv_id
                WHERE (c.user_a=? OR c.user_b=?) AND m.from_id<>? AND m.read_flag=0
                """, Integer.class, userId, userId, userId);
        return n == null ? 0 : n;
    }

    /** 议价轮次：同一会话里「我已发出的议价」条数，用于 3 轮上限（BR） */
    public int countBargainRounds(String convId, String fromId) {
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM message WHERE conv_id=? AND from_id=? AND type='bargain'",
                Integer.class, convId, fromId);
        return n == null ? 0 : n;
    }

    public void insertMessage(String convId, String fromId, String type, String text,
                              BigDecimal price, Integer round, String state) {
        jdbc.update("INSERT INTO message(conv_id,from_id,type,text,price,round,state,read_flag,created_at) "
                        + "VALUES(?,?,?,?,?,?,?,0,NOW())",
                convId, fromId, type, text, price, round, state);
    }

    public String nextConvId() {
        Integer max = jdbc.queryForObject(
                "SELECT COALESCE(MAX(CAST(SUBSTRING(id,2) AS UNSIGNED)),0)+1 FROM conversation", Integer.class);
        return String.format("V%02d", max == null ? 1 : max);
    }

    /** 找到（或准备创建）我与某人围绕某商品的会话 */
    public Optional<ConversationRow> findBetween(String me, String peer, String goodsId) {
        String a = me.compareTo(peer) <= 0 ? me : peer;
        String b = me.compareTo(peer) <= 0 ? peer : me;
        String sql = goodsId == null
                ? "SELECT id,user_a,user_b,goods_id,want_title,created_at FROM conversation "
                  + "WHERE user_a=? AND user_b=? AND goods_id IS NULL LIMIT 1"
                : "SELECT id,user_a,user_b,goods_id,want_title,created_at FROM conversation "
                  + "WHERE user_a=? AND user_b=? AND goods_id=? LIMIT 1";
        Object[] args = goodsId == null ? new Object[]{a, b} : new Object[]{a, b, goodsId};
        List<ConversationRow> rows = jdbc.query(sql, (rs, i) -> new ConversationRow(
                rs.getString("id"), rs.getString("user_a"), rs.getString("user_b"),
                rs.getString("goods_id"), rs.getString("want_title"),
                rs.getTimestamp("created_at").toLocalDateTime()), args);
        return rows.isEmpty() ? Optional.empty() : Optional.of(rows.get(0));
    }

    public void insertConversation(String id, String me, String peer, String goodsId, String wantTitle) {
        String a = me.compareTo(peer) <= 0 ? me : peer;
        String b = me.compareTo(peer) <= 0 ? peer : me;
        jdbc.update("INSERT INTO conversation(id,user_a,user_b,goods_id,want_title,created_at) "
                + "VALUES(?,?,?,?,?,NOW())", id, a, b, goodsId, wantTitle);
    }
}
