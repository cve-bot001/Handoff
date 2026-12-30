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
                                  String wantId, String wantTitle, LocalDateTime createdAt) {
    }

    public record MessageRow(long id, String convId, String fromId, String type, String text,
                             BigDecimal price, Integer round, String state, boolean readFlag,
                             LocalDateTime createdAt) {
    }

    /** 会话列表用：带上对方、未读数、最后一条消息 */
    public record ConversationView(String id, String peerId, String goodsId, String wantId, String wantTitle,
                                   int unread, LocalDateTime lastAt, String lastText,
                                   String lastType, boolean peerOnline) {
    }

    private static final RowMapper<MessageRow> MSG_MAPPER = ChatRepository::mapMsg;
    private static final String CONV_SELECT =
            "SELECT id,user_a,user_b,goods_id,want_id,want_title,created_at FROM conversation";
    private static final RowMapper<ConversationRow> CONV_MAPPER = (rs, i) -> new ConversationRow(
            rs.getString("id"), rs.getString("user_a"), rs.getString("user_b"), rs.getString("goods_id"),
            rs.getString("want_id"), rs.getString("want_title"), rs.getTimestamp("created_at").toLocalDateTime());

    private final JdbcTemplate jdbc;
    private final IdSequence ids;

    public ChatRepository(JdbcTemplate jdbc, IdSequence ids) {
        this.jdbc = jdbc;
        this.ids = ids;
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

    /** 消息写入、议价计轮和已读标记按会话依次处理。 */
    public Optional<ConversationRow> lockConversation(String id) {
        List<ConversationRow> rows = jdbc.query(CONV_SELECT + " WHERE id=? FOR UPDATE", CONV_MAPPER, id);
        return rows.isEmpty() ? Optional.empty() : Optional.of(rows.get(0));
    }

    /**
     * 我参与的全部会话。未读数 = 「不是我发的 且 未读」的消息条数。
     * 这里按会话逐个取最后一条消息（会话量很小，换来 SQL 可读，注释在此说明取舍）。
     */
    public List<ConversationView> listConversations(String userId) {
        List<ConversationRow> convs = jdbc.query(CONV_SELECT + " WHERE user_a=? OR user_b=? ORDER BY created_at DESC",
                CONV_MAPPER, userId, userId);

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
            return new ConversationView(c.id(), peer, c.goodsId(), c.wantId(), c.wantTitle(),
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
        return ids.next("V");
    }

    /** 同一对同学的不同求购分别开聊。调用方已锁定对应的商品或求购。 */
    public Optional<String> findBetween(String me, String peer, String goodsId, String wantId) {
        String a = me.compareTo(peer) <= 0 ? me : peer;
        String b = me.compareTo(peer) <= 0 ? peer : me;
        String sql = "SELECT id FROM conversation WHERE user_a=? AND user_b=? AND "
                + (wantId == null ? "goods_id=? LIMIT 1" : "want_id=? LIMIT 1");
        return jdbc.queryForList(sql, String.class, a, b, wantId == null ? goodsId : wantId)
                .stream().findFirst();
    }

    public void insertConversation(String id, String me, String peer, String goodsId, String wantId, String wantTitle) {
        String a = me.compareTo(peer) <= 0 ? me : peer;
        String b = me.compareTo(peer) <= 0 ? peer : me;
        jdbc.update("INSERT INTO conversation(id,user_a,user_b,goods_id,want_id,want_title,created_at) "
                + "VALUES(?,?,?,?,?,?,NOW())", id, a, b, goodsId, wantId, wantTitle);
    }

    /** 只在对方第一次发文字或出价时计数，打开空会话、发布者回复均不算。与消息写入同一事务。 */
    public void countFirstWantResponse(String convId, String fromId) {
        jdbc.update("""
                UPDATE want w JOIN conversation c ON w.id=c.want_id
                SET w.responders=w.responders+1
                WHERE c.id=? AND w.by_user_id<>? AND NOT EXISTS (
                    SELECT 1 FROM message WHERE conv_id=c.id AND from_id=? AND type IN ('text','bargain')
                )
                """, convId, fromId, fromId);
    }
}
