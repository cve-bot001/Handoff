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

import java.time.LocalDateTime;
import java.util.List;

/**
 * 订单超时自动取消（两类）。
 *
 * 1) 下单后 30 分钟未支付（防止拍下不付款把商品永久卡在「已预订」）；
 * 2) 支付后「待面交」超过约定面交时间 24 小时双方均未确认（BR10）：
 *    自动取消 + 模拟资金原路退回 + 商品释放回在售 + 通知双方。
 *    一方已确认进入「待收货」（pendingReceive）的不在 BR10 范围内，不自动取消。
 *
 * 2026-12-22 改造：主路径改为 Redis 延迟队列（见 OrderDelayQueue），本类保留
 *  DB 扫表作为兜底（防 Redis 丢任务），并把取消逻辑抽成 public 方法给队列消费者复用。
 * 取消一律用带前置状态的 UPDATE，抢不到就跳过（用户可能刚付款、刚取消、刚确认）——
 * 这条幂等口径让「队列消费」与「DB 兜底」即使撞到同一订单也不会重复处理。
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

    /** 待收货超时：一方确认后另一方超过该小时数仍未确认，自动完成并模拟放款（默认 168 小时 = 7 天） */
    @Value("${app.order.receive-timeout-hours:168}")
    private int receiveTimeoutHours;

    public OrderExpiryJob(OrderRepository orders, PaymentRepository payments,
                          GoodsRepository goods, MeRepository me) {
        this.orders = orders;
        this.payments = payments;
        this.goods = goods;
        this.me = me;
    }

    // ---------------- DB 兜底扫描（主路径失效时的保险） ----------------

    @Scheduled(fixedDelayString = "${app.order.expire-scan-ms:60000}",
            initialDelayString = "${app.order.expire-initial-delay-ms:30000}")
    @Transactional
    public void cancelExpiredPendingPay() {
        List<OrderRepository.ExpiredOrder> expired = orders.findExpiredPendingPay(timeoutMinutes, BATCH);
        int canceled = 0;
        for (OrderRepository.ExpiredOrder o : expired) {
            if (cancelPay(o.id(), o.goodsId(), o.buyerId(), o.sellerId())) {
                canceled++;
            }
        }
        if (canceled > 0) {
            log.info("[订单超时][DB兜底] 自动取消 {} 笔超过 {} 分钟未支付的订单", canceled, timeoutMinutes);
        }
    }

    @Scheduled(fixedDelayString = "${app.order.expire-scan-ms:60000}",
            initialDelayString = "${app.order.expire-initial-delay-ms:30000}")
    @Transactional
    public void cancelExpiredPendingMeet() {
        List<OrderRepository.MeetExpired> expired = orders.findExpiredPendingMeet(meetTimeoutHours, BATCH);
        int canceled = 0;
        for (OrderRepository.MeetExpired o : expired) {
            if (cancelMeet(o.id(), o.goodsId(), o.buyerId(), o.sellerId(), o.amount(), o.paid())) {
                canceled++;
            }
        }
        if (canceled > 0) {
            log.info("[订单超时][DB兜底] 自动取消 {} 笔超过 {} 小时未确认面交的订单", canceled, meetTimeoutHours);
        }
    }

    /** 待收货超时兜底（DB 扫表）：到期仍是一方确认状态 → 自动完成并模拟放款 */
    @Scheduled(fixedDelayString = "${app.order.expire-scan-ms:60000}",
            initialDelayString = "${app.order.expire-initial-delay-ms:30000}")
    @Transactional
    public void autoCompleteExpiredReceive() {
        List<OrderRepository.ReceiveExpired> expired = orders.findExpiredPendingReceive(BATCH);
        int done = 0;
        for (OrderRepository.ReceiveExpired o : expired) {
            if (completeReceive(o.id(), o.goodsId(), o.buyerId(), o.sellerId(), o.amount())) {
                done++;
            }
        }
        if (done > 0) {
            log.info("[订单超时][DB兜底] 待收货超时自动完成 {} 笔（超过 {} 小时另一方未确认）", done, receiveTimeoutHours);
        }
    }

    // ---------------- 供延迟队列消费者复用（带二次时间校验） ----------------

    /** 延迟队列消费「支付超时」任务；未到真正窗口或状态已变则跳过。 */
    @Transactional
    public boolean consumePayTimeout(String orderId) {
        var o = orders.findById(orderId).orElse(null);
        if (o == null || !"pendingPay".equals(o.status())) {
            return false;
        }
        // 二次校验：配置可能被临时改大，避免把还没到窗口的订单提前取消
        if (o.createdAt() != null && o.createdAt().plusMinutes(timeoutMinutes).isAfter(LocalDateTime.now())) {
            return false;
        }
        return cancelPay(o.id(), o.goodsId(), o.buyerId(), o.sellerId());
    }

    /** 延迟队列消费「面交超时」任务。 */
    @Transactional
    public boolean consumeMeetTimeout(String orderId) {
        var o = orders.findById(orderId).orElse(null);
        if (o == null || !"pendingMeet".equals(o.status()) || o.buyerOk() || o.sellerOk()) {
            return false;
        }
        if (o.meetAt() == null || o.meetAt().plusHours(meetTimeoutHours).isAfter(LocalDateTime.now())) {
            return false;
        }
        return cancelMeet(o.id(), o.goodsId(), o.buyerId(), o.sellerId(), o.amount(), o.paidAt() != null);
    }

    /** 延迟队列消费「待收货超时」任务：到期且仍有一方未确认 → 自动完成并模拟放款。 */
    @Transactional
    public boolean consumeReceiveTimeout(String orderId) {
        var o = orders.findById(orderId).orElse(null);
        if (o == null || !"pendingReceive".equals(o.status())) {
            return false;
        }
        if (o.receiveDueAt() != null && o.receiveDueAt().isAfter(LocalDateTime.now())) {
            return false;
        }
        return completeReceive(o.id(), o.goodsId(), o.buyerId(), o.sellerId(), o.amount());
    }

    // ---------------- 取消的单一实现 ----------------

    private boolean cancelPay(String id, String goodsId, String buyerId, String sellerId) {
        if (!orders.cancelIfPendingPay(id, "超时 " + timeoutMinutes + " 分钟未支付，系统自动取消")) {
            return false;   // 刚被付款或已被用户自己取消，跳过，不覆盖
        }
        goods.releaseReserved(goodsId);
        me.addNotification(buyerId, "订单 " + id + " 超过 " + timeoutMinutes
                + " 分钟未支付，已自动取消；商品已重新上架。");
        me.addNotification(sellerId, "订单 " + id
                + " 因买家超时未支付已自动取消，商品已重新上架。");
        return true;
    }

    /** 待收货超时：系统代未确认的一方完成 → 订单完成、模拟放款、商品售出、通知双方 */
    private boolean completeReceive(String id, String goodsId, String buyerId, String sellerId,
                                    java.math.BigDecimal amount) {
        if (!orders.autoSettleReceive(id)) {
            return false;   // 期间双方已确认 / 已被处理，跳过
        }
        payments.markSettled(id);
        orders.closeFulfilledWant(id);
        goods.markSoldOutIfReserved(goodsId);
        String msg = "订单 " + id + " 超过 " + receiveTimeoutHours
                + " 小时另一方仍未确认，系统已自动完成，模拟资金 " + Fmt.money(amount)
                + " 已结算给卖家（模拟放款）。";
        me.addNotification(buyerId, msg);
        me.addNotification(sellerId, msg);
        return true;
    }

    private boolean cancelMeet(String id, String goodsId, String buyerId, String sellerId,
                               java.math.BigDecimal amount, boolean paid) {
        String reason = "超过约定面交时间 " + meetTimeoutHours + " 小时双方均未确认，系统自动取消";
        if (!orders.cancelIfPendingMeet(id, reason)) {
            return false;   // 期间刚被一方确认（→待收货）或被取消，跳过
        }
        String refundText;
        if (paid) {
            orders.markRefunded(id);
            payments.markRefunded(id);
            refundText = "模拟资金 " + Fmt.money(amount) + " 已原路退回买家（模拟退款）";
        } else {
            refundText = "订单未支付，无需退款";
        }
        goods.releaseReserved(goodsId);
        String tail = "；" + refundText + "；商品已重新上架。";
        me.addNotification(buyerId, "订单 " + id + " " + reason + tail);
        me.addNotification(sellerId, "订单 " + id + " " + reason + tail);
        return true;
    }
}
