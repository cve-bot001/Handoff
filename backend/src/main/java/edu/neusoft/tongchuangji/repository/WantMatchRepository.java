package edu.neusoft.tongchuangji.repository;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.math.BigDecimal;
import java.util.List;

@Repository
public class WantMatchRepository {
    public record Candidate(String id, String title, BigDecimal price, String details, int revision) {}

    private final JdbcTemplate jdbc;

    public WantMatchRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public List<String> watchedIds() {
        return jdbc.queryForList("""
                SELECT w.id FROM want w JOIN users u ON u.id=w.by_user_id
                 WHERE w.alert_enabled=1 AND w.is_open=1 AND u.notify_system=1
                   AND u.banned=0 AND u.verify_status='verified' ORDER BY w.id
                """, String.class);
    }

    /** 在 SQL 里先排除本人、其他校区、未上架及超出预算的商品。只读两项可核对的公开规格。 */
    public List<Candidate> candidates(String wantId, boolean unseenOnly) {
        String sql = """
                SELECT g.id,g.title,g.price,CONCAT_WS(' ',g.description,isbn.field_value,sz.field_value),g.revision
                  FROM want w JOIN users buyer ON buyer.id=w.by_user_id
                  JOIN users seller ON seller.campus=buyer.campus AND seller.id<>buyer.id
                  JOIN goods g ON g.seller_id=seller.id
                  LEFT JOIN goods_spec isbn ON isbn.goods_id=g.id AND isbn.field_key='isbn'
                  LEFT JOIN goods_spec sz ON sz.goods_id=g.id AND sz.field_key='size'
                 WHERE w.id=? AND w.is_open=1 AND buyer.verify_status='verified' AND buyer.banned=0
                   AND seller.verify_status='verified' AND seller.banned=0 AND g.status='onSale'
                   AND (w.range_min IS NULL OR g.price>=w.range_min)
                   AND (w.range_max IS NULL OR g.price<=w.range_max)
                """;
        if (unseenOnly) {
            sql += """
                     AND w.alert_enabled=1 AND buyer.notify_system=1
                     AND NOT EXISTS (SELECT 1 FROM want_alert_seen s WHERE s.user_id=buyer.id AND s.goods_id=g.id)
                    """;
        }
        return jdbc.query(sql + " ORDER BY g.price,g.created_at DESC,g.id",
                (rs, i) -> new Candidate(rs.getString(1), rs.getString(2), rs.getBigDecimal(3),
                        rs.getString(4), rs.getInt(5)), wantId);
    }

    public void setEnabled(String wantId, boolean enabled) {
        jdbc.update("UPDATE want SET alert_enabled=? WHERE id=?", enabled, wantId);
    }

    public boolean stillAvailable(Candidate item) {
        return !jdbc.queryForList("""
                SELECT id FROM goods WHERE id=? AND status='onSale' AND revision=? LOCK IN SHARE MODE
                """, String.class, item.id(), item.revision()).isEmpty();
    }

    /** 唯一键跨同一人的多条求购去重。占位、通知及碰到异常时的回滚均在同一个事务中。 */
    public boolean markSeen(String userId, String goodsId, String wantId, boolean notified) {
        return jdbc.update("""
                INSERT IGNORE INTO want_alert_seen(user_id,goods_id,want_id,notified,created_at)
                VALUES(?,?,?,?,NOW())
                """, userId, goodsId, wantId, notified) == 1;
    }
}
