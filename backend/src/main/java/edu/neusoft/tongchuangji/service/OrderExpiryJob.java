package edu.neusoft.tongchuangji.service;

import edu.neusoft.tongchuangji.common.Fmt;
import edu.neusoft.tongchuangji.repository.GoodsRepository;
import edu.neusoft.tongchuangji.repository.MeRepository;
import edu.neusoft.tongchuangji.repository.OrderRepository;
import edu.neusoft.tongchuangji.repository.PaymentRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

/**
 * 订单超时自动取消（两类）。
 *
 * 1) 下单后 30 分钟未支付（防止拍下不付款把商品永久卡在「已预订」）；
 * 2) 支付后「待面交」超过约定面交时间 24 小时双方均未确认（BR10）：
 *    自动取消 + 模拟资金原路退回 + 商品释放回在售 + 通知双方。
 *    一方已确认进入「待收货」（pendingReceive）的不在 BR10 范围内，不自动取消。
 *
 * 写法与 BR07 的补图任务保持一致：
 *  - 查询只取必要字段；
 *  - 取消用带前置状态的 UPDATE，抢不到就跳过（用户可能刚付款、刚取消、刚确认）；
 *  - 商品用 releaseReserved 释放，同样带「还停在 reserved」的前置条件，
 *    避免覆盖卖家在此期间做的下架动作。
 */
@Component
public class OrderExpiryJob {

    private static final Logger log = LoggerFactory.getLogger(OrderExpiryJob.class);

    /** 一次最多处理多少笔：任务本身很短，给个上限防止停机很久后一把锁太久 */
    private static final int BATCH = 200;

    private final OrderRepository orders;
    private final PaymentRepository payments;
    private final GoodsRepository goods;
    private final MeRepository me;

    /** 支付窗口，默认 30 分钟；测试时可用 --app.order.pay-timeout-minutes=1 缩短 */
    @Value("${app.order.pay-timeout-minutes:30}")
    private int timeoutMinutes;

    /** 超过约定面交时间多久双方均未确认自动取消，默认 24 小时（BR10） */
    @Value("${app.order.meet-timeout-hours:24}")
    private int meetTimeoutHours;

    public OrderExpiryJob(OrderRepository orders, PaymentRepository payments,
                          GoodsRepository goods, MeRepository me) {
        this.orders = orders;
        this.payments = payments;
        this.goods = goods;
        this.me = me;
    }

    @Scheduled(fixedDelayString = "${app.order.expire-scan-ms:60000}",
            initialDelayString = "${app.order.expire-initial-delay-ms:30000}")
    @Transactional
    public void cancelExpiredPendingPay() {
        List<OrderRepository.ExpiredOrder> expired = orders.findExpiredPendingPay(timeoutMinutes, BATCH);
        int canceled = 0;
        for (OrderRepository.ExpiredOrder o : expired) {
            if (!orders.cancelIfPendingPay(o.id(), "超时 " + timeoutMinutes + " 分钟未支付，系统自动取消")) {
                continue;   // 刚被付款或已被用户自己取消，跳过，不覆盖
            }
            goods.releaseReserved(o.goodsId());
            me.addNotification(o.buyerId(), "订单 " + o.id() + " 超过 " + timeoutMinutes
                    + " 分钟未支付，已自动取消；商品已重新上架。");
            me.addNotification(o.sellerId(), "订单 " + o.id()
                    + " 因买家超时未支付已自动取消，商品已重新上架。");
            canceled++;
        }
        if (canceled > 0) {
            log.info("[订单超时] 自动取消 {} 笔超过 {} 分钟未支付的订单", canceled, timeoutMinutes);
        }
    }

    /**
     * BR10：待面交订单超过约定面交时间 24 小时、双方均未确认 → 自动取消并模拟退款。
     * 与 30 分钟未支付取消分开扫：只处理 status='pendingMeet' 且 buyer_ok=0、seller_ok=0 的订单。
     */
    @Scheduled(fixedDelayString = "${app.order.expire-scan-ms:60000}",
            initialDelayString = "${app.order.expire-initial-delay-ms:30000}")
    @Transactional
    public void cancelExpiredPendingMeet() {
        List<OrderRepository.MeetExpired> expired = orders.findExpiredPendingMeet(meetTimeoutHours, BATCH);
        int canceled = 0;
        for (OrderRepository.MeetExpired o : expired) {
            String reason = "超过约定面交时间 " + meetTimeoutHours + " 小时双方均未确认，系统自动取消";
            if (!orders.cancelIfPendingMeet(o.id(), reason)) {
                continue;   // 期间刚被一方确认（→待收货）或被取消，跳过
            }
            String refundText;
            if (o.paid()) {
                orders.markRefunded(o.id());
                payments.markRefunded(o.id());
                refundText = "模拟资金 " + Fmt.money(o.amount()) + " 已原路退回买家（模拟退款）";
            } else {
                refundText = "订单未支付，无需退款";
            }
            goods.releaseReserved(o.goodsId());
            String tail = "；" + refundText + "；商品已重新上架。";
            me.addNotification(o.buyerId(), "订单 " + o.id() + " " + reason + tail);
            me.addNotification(o.sellerId(), "订单 " + o.id() + " " + reason + tail);
            canceled++;
        }
        if (canceled > 0) {
            log.info("[订单超时] 自动取消 {} 笔超过 {} 小时未确认面交的订单", canceled, meetTimeoutHours);
        }
    }
}
