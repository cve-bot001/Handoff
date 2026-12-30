package edu.neusoft.tongchuangji.dto;

import java.math.BigDecimal;

/**
 * 订单视图。
 *
 * role 由服务端按当前用户算出来（buyer / seller），不采信前端声明。
 * buyerOk / sellerOk 分开给，因为「单方已确认」是必须能看见的中间态，不能被压成一句「待收货」。
 *
 * 支付相关（BR14 / BR15）：
 *  - escrowed：已支付并进入过托管（历史标志，付款后双方可见联系方式仍以它为准）
 *  - payMethod / payMethodLabel：模拟收银台所选方式
 *  - payRequestNo：最近一次支付请求号（回执号）
 *  - refunded / refundedAt：是否已模拟原路退回
 *  - settledAt：是否已模拟放款给卖家（双方确认完成时写入）
 */
public record OrderView(String id, String goodsId, String goodsTitle, String goodsCover,
                        String buyerId, String sellerId, String role, String peerId, String peerName,
                        String peerCampus, Integer peerReputation,
                        String status, String statusLabel, BigDecimal amount, String amountText,
                        String meetPlace, boolean buyerOk, boolean sellerOk, boolean escrowed,
                        boolean reviewed, String cancelReason, String contactPhone, String contactHint,
                        String paidAt, String createdAt, String pendingHint,
                        String actionPrimary, String actionSecondary,
                        String payMethod, String payMethodLabel, String payRequestNo,
                        boolean refunded, String refundedAt, String settledAt,
                        String meetAt, String canceledBy, String receiveDueAt) {
}
