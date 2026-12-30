package edu.neusoft.tongchuangji.dto;

import java.math.BigDecimal;

/**
 * 会话与消息视图。
 */
public record ConversationItem(String id, String peerId, String peerName, String peerCampus,
                               String peerAvatarText, boolean peerOnline,
                               String goodsId, String goodsTitle, String goodsCover,
                               BigDecimal goodsPrice, String wantId, String wantTitle,
                               int unread, String lastText, String lastType, String lastAt,
                               String lastAtText) {

    /** 一条消息：普通文本 / 议价 / 系统提示 */
    public record Message(long id, String fromId, boolean mine, String type, String text,
                          BigDecimal price, Integer round, Integer roundLimit, String state,
                          String stateLabel, String at, String atText, Offer offer) {
    }

    /** 只随参与者可读的消息返回。下单前服务端会再次核对资格。 */
    public record Offer(String goodsId, String goodsTitle, String buyerId, String sellerId,
                        String orderId, String expiresAt, boolean usable) {
    }
}
