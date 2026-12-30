package edu.neusoft.tongchuangji.common;

/**
 * 状态 → 中文标签。
 *
 * 集中在一处，避免同一个状态在商品卡写「已预订」、在订单里写「待面交」这种同物异名。
 */
public final class Labels {

    private Labels() {
    }

    public static String goodsStatus(String s) {
        return switch (s == null ? "" : s) {
            case "onSale" -> "在售";
            case "reserved" -> "已预订";
            case "soldOut" -> "已售出";
            case "offShelf" -> "已下架";
            case "needPhoto" -> "待补图";
            case "pendingReview" -> "待审核";
            default -> s;
        };
    }

    public static String orderStatus(String s) {
        return switch (s == null ? "" : s) {
            case "pendingPay" -> "待付款";
            case "pendingMeet" -> "待面交";
            case "pendingReceive" -> "待收货";
            case "done" -> "已完成";
            case "canceled" -> "已取消";
            default -> s;
        };
    }

    public static String verify(String s) {
        return "verified".equals(s) ? "已认证" : "未认证";
    }

    public static String bargainState(String s) {
        return switch (s == null ? "" : s) {
            case "rejected" -> "已拒绝";
            case "pending" -> "待回应";
            case "accepted" -> "已接受";
            case "ordered" -> "已下单";
            default -> "";
        };
    }

    /** 模拟支付方式（BR14：每一种都必须标「模拟」） */
    public static String payMethod(String m) {
        return switch (m == null ? "" : m) {
            case "campus" -> "校园卡（模拟）";
            case "wechat" -> "微信（模拟）";
            case "alipay" -> "支付宝（模拟）";
            case "mock_fail" -> "失败演示通道（模拟）";
            default -> m == null ? "" : m;
        };
    }

    /** 支付流水状态：失败 / 托管中 / 已模拟退款 / 已模拟放款 */
    public static String payStatus(String s) {
        return switch (s == null ? "" : s) {
            case "failed" -> "支付失败";
            case "success" -> "支付成功 · 托管中";
            case "refunded" -> "已模拟退款";
            case "settled" -> "已模拟放款给卖家";
            default -> s == null ? "" : s;
        };
    }
}
