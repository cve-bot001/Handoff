package edu.neusoft.tongchuangji.repository;

import edu.neusoft.tongchuangji.dto.ConversationItem;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.math.BigDecimal;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;

/** 议价的原始价格只存在 message。绑定实物才有凭据，旧消息或纯意向没有下单资格。 */
@Repository
public class TradeOfferRepository {

    private final JdbcTemplate jdbc;

    public TradeOfferRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record Offer(long id, String convId, String fromId, BigDecimal price, String state,
                        String wantId, ConversationItem.Offer detail) {
    }

    private static final String READ = """
            SELECT a.message_id, m.conv_id, m.from_id, m.price, m.state, a.want_id,
                   a.goods_id, a.goods_title, a.seller_id, a.buyer_id, a.order_id, a.expires_at,
                   (a.order_id IS NULL AND a.expires_at>NOW() AND m.state IN ('pending','accepted')
                      AND g.status='onSale' AND g.revision=a.goods_revision AND g.seller_id=a.seller_id
                      AND g.price>=m.price
                      AND (a.want_id IS NULL OR (w.is_open=1 AND w.revision=a.want_revision
                           AND w.by_user_id=a.buyer_id))) AS usable
              FROM trade_offer a JOIN message m ON m.id=a.message_id
              JOIN goods g ON g.id=a.goods_id LEFT JOIN want w ON w.id=a.want_id
            """;

    private static Offer map(java.sql.ResultSet rs, int i) throws java.sql.SQLException {
        return new Offer(rs.getLong("message_id"), rs.getString("conv_id"), rs.getString("from_id"),
                rs.getBigDecimal("price"), rs.getString("state"), rs.getString("want_id"),
                new ConversationItem.Offer(rs.getString("goods_id"), rs.getString("goods_title"),
                        rs.getString("buyer_id"), rs.getString("seller_id"), rs.getString("order_id"),
                        rs.getTimestamp("expires_at").toLocalDateTime().toString(), rs.getBoolean("usable")));
    }

    public Map<Long, ConversationItem.Offer> forConversation(String convId) {
        Map<Long, ConversationItem.Offer> result = new HashMap<>();
        jdbc.query(READ + " WHERE m.conv_id=?", TradeOfferRepository::map, convId)
                .forEach(x -> result.put(x.id(), x.detail()));
        return result;
    }

    public Optional<Offer> find(long messageId) {
        return jdbc.query(READ + " WHERE a.message_id=?", TradeOfferRepository::map, messageId)
                .stream().findFirst();
    }

    /** 调用方已锁定会话、求购（若有）和商品。新一轮取代同一会话的旧凭据。 */
    public void issue(String convId, long messageId, String goodsId, String wantId, String buyerId) {
        jdbc.update("""
                UPDATE message m JOIN trade_offer a ON a.message_id=m.id SET m.state='rejected'
                 WHERE m.conv_id=? AND a.order_id IS NULL AND m.state IN ('pending','accepted')
                """, convId);
        jdbc.update("""
                INSERT INTO trade_offer(message_id,goods_id,goods_revision,goods_title,buyer_id,seller_id,
                                        want_id,want_revision,expires_at)
                SELECT ?,g.id,g.revision,g.title,?,g.seller_id,w.id,w.revision,DATE_ADD(NOW(), INTERVAL 24 HOUR)
                  FROM goods g LEFT JOIN want w ON w.id=? WHERE g.id=?
                """, messageId, buyerId, wantId, goodsId);
    }

    public boolean accept(long id) {
        return jdbc.update("UPDATE message SET state='accepted' WHERE id=? AND state='pending'", id) == 1;
    }

    public boolean consume(long id, String orderId) {
        return jdbc.update("""
                UPDATE trade_offer SET order_id=? WHERE message_id=? AND expires_at>NOW() AND order_id IS NULL
                """, orderId, id) == 1
                && jdbc.update("UPDATE message SET state='ordered' WHERE id=? AND state IN ('pending','accepted')", id) == 1;
    }

    public boolean hasActiveOrder(String wantId) {
        Integer n = jdbc.queryForObject("""
                SELECT COUNT(*) FROM trade_offer a JOIN orders o ON o.id=a.order_id
                 WHERE a.want_id=? AND o.status IN ('pendingPay','pendingMeet','pendingReceive')
                """, Integer.class, wantId);
        return n != null && n > 0;
    }
}
