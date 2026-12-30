package edu.neusoft.tongchuangji.repository;

import edu.neusoft.tongchuangji.dto.Requests.PhotoMarker;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Optional;

@Repository
public class GoodsRepository {

    public record GoodsRow(String id, String title, String catId, String tag, BigDecimal price,
                           String sellerId, String status, String cover, String images, int views, int asks,
                           String description, Integer photoLeft, LocalDateTime offShelfAt,
                           LocalDateTime createdAt, String auditNote) {
    }

    public record SpecRow(String fieldKey, String fieldLabel, String fieldValue, int sort) {
    }

    private static final String COLS =
            "id,title,cat_id,tag,price,seller_id,status,cover,images,views,asks,description,photo_left,"
                    + "off_shelf_at,created_at,audit_note";

    private static final RowMapper<GoodsRow> MAPPER = (rs, i) -> map(rs);

    /** 排序白名单：前端传什么都只在这几种里选，规避拼接注入 */
    private static final Map<String, String> SORTS = Map.of(
            "latest", "created_at DESC",
            "priceAsc", "price ASC, created_at DESC",
            "priceDesc", "price DESC, created_at DESC",
            "hot", "views DESC, asks DESC"
    );

    private final JdbcTemplate jdbc;
    private final IdSequence ids;

    public GoodsRepository(JdbcTemplate jdbc, IdSequence ids) {
        this.ids = ids;
        this.jdbc = jdbc;
    }

    private static GoodsRow map(ResultSet rs) throws SQLException {
        int photoLeft = rs.getInt("photo_left");
        Integer pl = rs.wasNull() ? null : photoLeft;
        Timestamp off = rs.getTimestamp("off_shelf_at");
        Timestamp created = rs.getTimestamp("created_at");
        return new GoodsRow(
                rs.getString("id"), rs.getString("title"), rs.getString("cat_id"),
                rs.getString("tag"), rs.getBigDecimal("price"), rs.getString("seller_id"),
                rs.getString("status"), rs.getString("cover"), rs.getString("images"),
                rs.getInt("views"), rs.getInt("asks"), rs.getString("description"), pl,
                off == null ? null : off.toLocalDateTime(),
                created == null ? null : created.toLocalDateTime(),
                rs.getString("audit_note"));
    }

    public Optional<GoodsRow> findById(String id) {
        List<GoodsRow> rows = jdbc.query("SELECT " + COLS + " FROM goods WHERE id = ?", MAPPER, id);
        return rows.isEmpty() ? Optional.empty() : Optional.of(rows.get(0));
    }

    public Optional<GoodsRow> lockById(String id) {
        List<GoodsRow> rows = jdbc.query("SELECT " + COLS + " FROM goods WHERE id = ? FOR UPDATE", MAPPER, id);
        return rows.isEmpty() ? Optional.empty() : Optional.of(rows.get(0));
    }

    /** 先锁商品再检查会话，防止重复点击时创建多条同一商品的聊天。 */
    public Optional<String> lockSellerId(String id) {
        return jdbc.queryForList("SELECT seller_id FROM goods WHERE id=? AND status NOT IN ('pendingReview','deleted') FOR UPDATE", String.class, id)
                .stream().findFirst();
    }

    public List<PhotoMarker> markers(String id) {
        return jdbc.query("SELECT image_url,x,y,note FROM goods_marker WHERE goods_id=? ORDER BY position_no",
                (rs, i) -> new PhotoMarker(rs.getString(1), rs.getInt(2), rs.getInt(3), rs.getString(4)), id);
    }

    public void replaceMarkers(String id, List<PhotoMarker> markers) {
        jdbc.update("DELETE FROM goods_marker WHERE goods_id=?", id);
        int position = 0;
        for (PhotoMarker marker : markers) {
            jdbc.update("INSERT INTO goods_marker(goods_id,image_url,position_no,x,y,note) VALUES(?,?,?,?,?,?)",
                    id, marker.imageUrl(), ++position, marker.x(), marker.y(), marker.note().strip());
        }
    }

    public List<SpecRow> findSpecs(String goodsId) {
        return jdbc.query("SELECT field_key,field_label,field_value,sort FROM goods_spec "
                        + "WHERE goods_id = ? ORDER BY sort",
                (rs, i) -> new SpecRow(rs.getString("field_key"), rs.getString("field_label"),
                        rs.getString("field_value"), rs.getInt("sort")), goodsId);
    }

    /** 结果集：一段列表 + 总数，便于前端判断「还有没有下一页」 */
    public record Page(List<GoodsRow> items, int total, int page, int size) {
        public boolean hasMore() {
            return (long) page * size < total;
        }
    }

    /**
     * 检索。statuses 为空表示「除已下架外全部」——下架商品不该出现在广场里，
     * 但卖家自己的「我的发布」可以显式传 offShelf 去查。
     */
    public Page search(String catId, String tag, String keyword, List<String> statuses,
                       String sellerId, String sort, int page, int size,
                       BigDecimal minPrice, BigDecimal maxPrice, String excludedSeller) {
        StringBuilder where = new StringBuilder(" WHERE 1=1");
        List<Object> args = new ArrayList<>();

        if (catId != null && !catId.isBlank()) {
            where.append(" AND cat_id = ?");
            args.add(catId);
        }
        if (tag != null && !tag.isBlank()) {
            where.append(" AND tag = ?");
            args.add(tag);
        }
        if (keyword != null && !keyword.isBlank()) {
            where.append(" AND (title LIKE ? OR description LIKE ?)");
            String like = "%" + keyword.trim() + "%";
            args.add(like);
            args.add(like);
        }
        if (statuses == null || statuses.isEmpty()) {
            // 已下架/已删除/待审核/已售出不进默认公开商品流（待审核还没过人工复核；已售出不再可交易）
            where.append(" AND status NOT IN ('offShelf','deleted','pendingReview','soldOut')");
        } else {
            where.append(" AND status IN ("
                    + String.join(",", Collections.nCopies(statuses.size(), "?")) + ")");
            args.addAll(statuses);
        }
        if (sellerId != null && !sellerId.isBlank()) {
            where.append(" AND seller_id = ?");
            args.add(sellerId);
        }
        if (minPrice != null) {
            where.append(" AND price >= ?");
            args.add(minPrice);
        }
        if (maxPrice != null) {
            where.append(" AND price <= ?");
            args.add(maxPrice);
        }
        if (excludedSeller != null) {
            where.append(" AND seller_id <> ?");
            args.add(excludedSeller);
        }

        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM goods" + where, Integer.class, args.toArray());
        int safePage = Math.max(1, page);
        int safeSize = Math.min(50, Math.max(1, size));
        String order = SORTS.getOrDefault(sort == null ? "latest" : sort, SORTS.get("latest"));

        List<Object> pageArgs = new ArrayList<>(args);
        pageArgs.add(safeSize);
        pageArgs.add((long) (safePage - 1) * safeSize);

        List<GoodsRow> items = jdbc.query(
                "SELECT " + COLS + " FROM goods" + where + " ORDER BY " + order + ",id DESC LIMIT ? OFFSET ?",
                MAPPER, pageArgs.toArray());

        return new Page(items, total == null ? 0 : total, safePage, safeSize);
    }

    /** 发布超过 N 小时仍未补图的商品（BR07 自动下架的依据） */
    public List<GoodsRow> findExpiredNeedPhoto(int hours) {
        return jdbc.query("SELECT " + COLS + " FROM goods "
                        + "WHERE status='needPhoto' AND created_at < DATE_SUB(NOW(), INTERVAL ? HOUR)",
                MAPPER, hours);
    }

    public String nextId() {
        return ids.next("G");
    }

    public void insert(GoodsRow g) {
        jdbc.update("""
                INSERT INTO goods(id,title,cat_id,tag,price,seller_id,status,cover,images,views,asks,
                                  description,photo_left,created_at,audit_note)
                VALUES(?,?,?,?,?,?,?,?,?,0,0,?,?,NOW(),?)
                """, g.id(), g.title(), g.catId(), g.tag(), g.price(), g.sellerId(), g.status(),
                g.cover(), g.images(), g.description(), g.photoLeft(), g.auditNote());
    }

    /** 同类商品价格样本（给风控的「异常低价」规则算中位价用；排除下架/删除/待审核与 0 元赠送） */
    public List<BigDecimal> pricesOfCategory(String catId) {
        return jdbc.query("SELECT price FROM goods WHERE cat_id=? AND price > 0 "
                        + "AND status NOT IN ('deleted','pendingReview')",
                (rs, i) -> rs.getBigDecimal("price"), catId);
    }

    /** 进入/回到待审核：清掉补图倒计时与下架时间，审核不通过再落到已下架 */
    public int moveToPendingReview(String id, String note) {
        return jdbc.update("UPDATE goods SET revision=revision+1, status='pendingReview', audit_note=?, photo_left=NULL, "
                + "off_shelf_at=NULL WHERE id=?", note, id);
    }

    /** 覆盖写整组商品图（发布与补图都走这里；JSON 由服务层用 ObjectMapper 序列化，别手拼） */
    public void updateImages(String id, String imagesJson) {
        // 空串/空数组写 NULL，别在库里留 "[]"——「没传图」和「传了图」是两种状态
        String json = (imagesJson == null || imagesJson.isBlank()
                || "[]".equals(imagesJson.trim())) ? null : imagesJson;
        jdbc.update("UPDATE goods SET revision=revision+1, images=? WHERE id=?", json, id);
    }

    /** 编辑商品的基本信息（分类不动：分类决定专属字段） */
    public void updateBasic(String id, String title, String tag, BigDecimal price, String description) {
        jdbc.update("UPDATE goods SET revision=revision+1, title=?, tag=?, price=?, description=? WHERE id=?",
                title, tag, price, description, id);
    }

    /** 编辑时整组覆盖分类字段：先清空再按分类定义重插，避免残留旧键 */
    public void deleteSpecs(String goodsId) {
        jdbc.update("DELETE FROM goods_spec WHERE goods_id=?", goodsId);
    }

    /** 图被删光：回到「待补图」并重新给 72 小时（BR07），不然删了图还能挂着卖 */
    public void toNeedPhoto(String id) {
        jdbc.update("UPDATE goods SET revision=revision+1, status='needPhoto', photo_left=72, off_shelf_at=NULL WHERE id=?", id);
    }

    /** 补到图：回「在售」，清掉补图倒计时 */
    public void toOnSale(String id) {
        jdbc.update("UPDATE goods SET revision=revision+1, status='onSale', photo_left=NULL, off_shelf_at=NULL WHERE id=?", id);
    }

    public void insertSpec(String goodsId, String key, String label, String value, int sort) {
        jdbc.update("INSERT INTO goods_spec(goods_id,field_key,field_label,field_value,sort) "
                + "VALUES(?,?,?,?,?)", goodsId, key, label, value, sort);
    }

    /** 上下架 / 标记已售出等状态流转；同时维护下架时间（「曾下架」徽章要用） */
    /**
     * 订单超时取消时把商品放回在售。
     * 带 status='reserved' 前置条件：如果卖家刚下架、或商品已被别的流程改过，就不要覆盖。
     */
    public int releaseReserved(String id) {
        return jdbc.update("UPDATE goods SET revision=revision+1, status='onSale', off_shelf_at=NULL "
                + "WHERE id=? AND status='reserved'", id);
    }

    /**
     * 下单占用：只有仍在「在售」的商品才能被抢成「已预订」。
     * UPDATE 自带 status='onSale' 前置条件，InnoDB 行锁保证并发下单只有一个成功（Q06 / S25）。
     */
    public int reserveIfOnSale(String id) {
        return jdbc.update("UPDATE goods SET revision=revision+1, status='reserved' WHERE id=? AND status='onSale'", id);
    }

    /** 订单双方确认完成 → 商品置「已售出」（BR06：已售出不可回退到在售） */
    public int markSoldOutIfReserved(String id) {
        return jdbc.update("UPDATE goods SET revision=revision+1, status='soldOut' WHERE id=? AND status='reserved'", id);
    }

    public int updateStatus(String id, String status) {
        if ("offShelf".equals(status)) {
            return jdbc.update("UPDATE goods SET revision=revision+1, status=?, off_shelf_at=NOW() WHERE id=?", status, id);
        }
        if ("onSale".equals(status)) {
            return jdbc.update("UPDATE goods SET revision=revision+1, status=?, off_shelf_at=NULL WHERE id=?", status, id);
        }
        return jdbc.update("UPDATE goods SET revision=revision+1, status=? WHERE id=?", status, id);
    }

    public void incViews(String id) {
        jdbc.update("UPDATE goods SET views=views+1 WHERE id=?", id);
    }

    public void incAsks(String id) {
        jdbc.update("UPDATE goods SET asks=asks+1 WHERE id=?", id);
    }

    /** 一件商品同时只允许一笔「有效订单」（Q06） */
    public boolean hasActiveOrder(String goodsId) {
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM orders WHERE goods_id=? AND status IN "
                        + "('pendingPay','pendingMeet','pendingReceive')", Integer.class, goodsId);
        return n != null && n > 0;
    }
}
