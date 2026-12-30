package edu.neusoft.tongchuangji.dto;

import java.math.BigDecimal;
import java.util.List;

/**
 * 商品卡片（首页/分类/搜索/收藏/我的发布 都用它）。
 * 字段刻意与前端卡片需要的一一对应，避免前端再算一遍。
 */
public record GoodsCard(String id, String title, String cat, String catName, String tag,
                        BigDecimal price, String priceText, String cover, java.util.List<String> images,
                        String status, String statusLabel, int views, int asks,
                        String sellerId, String sellerName, String campus, Integer sellerRep,
                        boolean mine, Integer photoLeft, String offShelfAt, String auditNote) {

    /** 详情页在卡片之外还需要的东西 */
    public record Detail(GoodsCard card, List<Spec> spec, String description, String createdAt,
                         UserView.Brief seller, boolean favorited, String activeHint,
                         String activeOrderId, String activeOrderStatus, String activeOrderStatusLabel,
                         String meetSuggest, String escrowText, String riskTip, List<Requests.PhotoMarker> markers) {
    }

    public record Spec(String key, String label, String value) {
    }
}
