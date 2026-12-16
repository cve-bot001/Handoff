package edu.neusoft.tongchuangji.dto;

import java.math.BigDecimal;

/** 模拟支付的一条流水回执（S42 只产生一次成功支付记录；失败也留痕可查）。 */
public record PaymentView(String id, String method, String methodLabel,
                          BigDecimal amount, String amountText,
                          String status, String statusLabel, String failReason,
                          String createdAt, String paidAt, String refundedAt, String settledAt) {
}
