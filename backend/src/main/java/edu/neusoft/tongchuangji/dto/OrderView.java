package edu.neusoft.tongchuangji.dto;

import java.math.BigDecimal;

/**
 * 订单视图。
 *
 * role 由服务端按当前用户算出来（buyer / seller），不采信前端声明。
 * buyerOk / sellerOk 分开给，因为「单方已确认」是必须能看见的中间态，不能被压成一句「待收货」。
 */
public record OrderView(String id, String goodsId, String goodsTitle, String goodsCover,
                        String buyerId, String sellerId, String role, String peerId, String peerName,
                        String peerCampus, Integer peerReputation,
                        String status, String statusLabel, BigDecimal amount, String amountText,
                        String meetPlace, boolean buyerOk, boolean sellerOk, boolean escrowed,
                        boolean reviewed, String cancelReason, String contactPhone, String contactHint,
                        String paidAt, String createdAt, String pendingHint,
                        String actionPrimary, String actionSecondary) {
}
