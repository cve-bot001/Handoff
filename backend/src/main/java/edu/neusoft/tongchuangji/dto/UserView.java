package edu.neusoft.tongchuangji.dto;

/**
 * 用户对外视图。
 *
 * 注意两点：
 * 1) phone 是「已脱敏」的展示值（138****0000）。原始号码只在订单托管后由订单接口给出。
 * 2) reputation 允许为 null —— null 表示「未录入」，与 0 分不是一回事（U04 / U05 两个对照）。
 */
public record UserView(String id, String nickname, String campus, String verify, String verifyLabel,
                       Integer reputation, String level, String phone, String joined,
                       String grade, String major, String studentNo, boolean online, Stats stats,
                       String role, boolean banned, String banReason) {

    /** 个人中心/卖家主页上的四个小数字 */
    public record Stats(int onSale, int sold, int favorites, int reviews, int doneOrders) {
    }

    /** 交易对手摘要：用在商品详情、订单卡片里 */
    public record Brief(String id, String nickname, String campus, Integer reputation,
                        String level, String verify, boolean online) {
    }
}
