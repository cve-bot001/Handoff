package edu.neusoft.tongchuangji.repository;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

@Repository
public class MarketRepository {
    public record Window(LocalDate today, LocalDate lastDay) {}
    public record Stock(String id, String name, int available) {}
    public record Sale(LocalDate day, String categoryId, String tag, BigDecimal amount, int count) {}

    private final JdbcTemplate jdbc;

    public MarketRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    // 使用与 orders.settled_at 相同的数据库时钟。历史示例不会被移动到今天。
    public Window window() {
        return jdbc.queryForObject("""
                SELECT CURRENT_DATE(), DATE(MAX(settled_at)) FROM orders
                 WHERE status='done' AND settled_at <= NOW() AND refunded_at IS NULL
                """, (rs, i) -> new Window(rs.getObject(1, LocalDate.class), rs.getObject(2, LocalDate.class)));
    }

    public List<Stock> currentStock() {
        return jdbc.query("""
                SELECT c.id,c.name,COUNT(g.id) FROM category c
                  LEFT JOIN goods g ON g.cat_id=c.id AND g.status='onSale'
                 GROUP BY c.id,c.name,c.sort ORDER BY c.sort,c.id
                """, (rs, i) -> new Stock(rs.getString(1), rs.getString(2), rs.getInt(3)));
    }

    /** 半开时间区间走索引。只取匿名聚合值，同日同标签同价的多单保留权重。 */
    public List<Sale> sales(LocalDate start, LocalDate endExclusive) {
        return jdbc.query("""
                SELECT DATE(o.settled_at),g.cat_id,g.tag,o.amount,COUNT(*)
                  FROM orders o JOIN goods g ON g.id=o.goods_id
                 WHERE o.status='done' AND o.settled_at>=? AND o.settled_at<?
                   AND o.settled_at<=NOW() AND o.refunded_at IS NULL
                 GROUP BY DATE(o.settled_at),g.cat_id,g.tag,o.amount
                """, (rs, i) -> new Sale(rs.getObject(1, LocalDate.class), rs.getString(2),
                rs.getString(3), rs.getBigDecimal(4), rs.getInt(5)), start, endExclusive);
    }
}
