package edu.neusoft.tongchuangji.service;

import edu.neusoft.tongchuangji.repository.GoodsRepository;
import edu.neusoft.tongchuangji.repository.MeRepository;
import edu.neusoft.tongchuangji.repository.OrderRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

/**
 * 订单超时自动取消。
 *
 * 为什么需要它：下单即把商品锁成「已预订」（Q06 一件商品同时只有一笔有效订单），
 * 但买家如果一直不付款、也不点取消，这件商品就会永久卡在「已预订」——
 * 卖家下不了架、别人也买不了。现实平台的解法是给一个支付窗口，超时自动释放。
 *
 * 写法与 BR07 的补图任务保持一致：
 *  - 查询只取「待付款且创建时间早于 N 分钟」的订单；
 *  - 取消用带前置状态的 UPDATE，抢不到就跳过（用户可能刚付款、刚自己取消）；
 *  - 商品用 releaseReserved 释放，同样带「还停在 reserved」的前置条件，
 *    避免覆盖卖家在此期间做的下架动作。
 */
@Component
public class OrderExpiryJob {

    private static final Logger log = LoggerFactory.getLogger(OrderExpiryJob.class);

    /** 一次最多处理多少笔：任务本身很短，给个上限防止停机很久后一把锁太久 */
    private static final int BATCH = 200;

    private final OrderRepository orders;
    private final GoodsRepository goods;
    private final MeRepository me;

    /** 支付窗口，默认 30 分钟；测试时可用 --app.order.pay-timeout-minutes=1 缩短 */
    @Value("${app.order.pay-timeout-minutes:30}")
    private int timeoutMinutes;

    public OrderExpiryJob(OrderRepository orders, GoodsRepository goods, MeRepository me) {
        this.orders = orders;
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
}
