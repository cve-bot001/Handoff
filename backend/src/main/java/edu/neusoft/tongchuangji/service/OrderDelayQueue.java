package edu.neusoft.tongchuangji.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.Set;

/**
 * 订单超时延迟队列（Redis ZSET）。
 *
 * 为什么不再只靠扫表：
 *  - 扫表是「每 N 秒把全表翻一遍」，订单越多越浪费，且超时精度被扫描间隔限制；
 *  - 延迟队列把「什么时候该取消」变成每个订单自己的到期时间，到点消费，精度到秒级、
 *    不随订单量增长而变慢，也天然带「重启不丢」（Redis AOF 持久化）。
 *
 * 数据结构：一个 ZSET，member = "pay:O01" / "meet:O01"，score = 到期 epoch 毫秒。
 * 维护点（OrderService 里调用）：
 *  - 下单成功   → schedulePay
 *  - 支付成功   → remove("pay") + scheduleMeet
 *  - 主动取消   → removeAll（两条都撤）
 *  - 双方确认完成 → removeAll
 *
 * 消费：每 scan-ms 扫 ZRANGEBYSCORE(-inf, now)，先 ZREM 抢到任务再执行（防并发重复消费），
 * 取消逻辑复用 OrderExpiryJob 的 consumeXxxTimeout（带前置状态 + 二次时间校验，幂等）。
 * OrderExpiryJob 原有的 DB 扫表保留为兜底，二者即使撞车也不会重复取消。
 */
@Component
public class OrderDelayQueue {

    private static final Logger log = LoggerFactory.getLogger(OrderDelayQueue.class);

    public static final String PAY = "pay:";
    public static final String MEET = "meet:";
    public static final String RECEIVE = "receive:";
    private static final int BATCH = 200;

    private final StringRedisTemplate redis;
    private final OrderExpiryJob expiryJob;

    @Value("${app.delay-queue.zset-key:tcj:order:delay}")
    private String key;

    @Value("${app.delay-queue.enabled:true}")
    private boolean enabled;

    @Value("${app.order.pay-timeout-minutes:30}")
    private int payTimeoutMinutes;

    @Value("${app.order.meet-timeout-hours:24}")
    private int meetTimeoutHours;

    public OrderDelayQueue(StringRedisTemplate redis, OrderExpiryJob expiryJob) {
        this.redis = redis;
        this.expiryJob = expiryJob;
    }

    /** 下单：createdAt + 支付窗口 到期取消 */
    public void schedulePay(String orderId, LocalDateTime createdAt) {
        if (!enabled) {
            return;
        }
        LocalDateTime base = createdAt == null ? LocalDateTime.now() : createdAt;
        long due = toMillis(base.plusMinutes(payTimeoutMinutes));
        redis.opsForZSet().add(key, PAY + orderId, due);
    }

    /** 支付成功：meetAt + 面交超时窗口 到期取消（BR10） */
    public void scheduleMeet(String orderId, LocalDateTime meetAt) {
        if (!enabled || meetAt == null) {
            return;
        }
        long due = toMillis(meetAt.plusHours(meetTimeoutHours));
        redis.opsForZSet().add(key, MEET + orderId, due);
    }

    /** 待收货超时：一方确认后，到期另一方仍未确认则自动完成（防订单永久卡住） */
    public void scheduleReceive(String orderId, LocalDateTime dueAt) {
        if (!enabled || dueAt == null) {
            return;
        }
        redis.opsForZSet().add(key, RECEIVE + orderId, toMillis(dueAt));
    }

    /** 撤掉某一类任务 */
    public void remove(String type, String orderId) {
        redis.opsForZSet().remove(key, type + orderId);
    }

    /** 撤掉某订单的全部任务（取消 / 完成时用） */
    public void removeAll(String orderId) {
        redis.opsForZSet().remove(key, PAY + orderId, MEET + orderId, RECEIVE + orderId);
    }

    private static long toMillis(LocalDateTime t) {
        return t.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli();
    }

    /** 每 scan-ms 消费到期的任务。 */
    @Scheduled(fixedDelayString = "${app.delay-queue.scan-ms:1000}")
    public void consume() {
        if (!enabled) {
            return;
        }
        long now = System.currentTimeMillis();
        Set<String> due = redis.opsForZSet().rangeByScore(key, 0, now, 0, BATCH);
        if (due == null || due.isEmpty()) {
            return;
        }
        for (String member : due) {
            // 先抢后消费：ZREM 返回 1 才说明本实例抢到，避免多实例/多轮重复处理
            Long removed = redis.opsForZSet().remove(key, member);
            if (removed == null || removed == 0L) {
                continue;
            }
            try {
                int sep = member.indexOf(':');
                if (sep < 0) {
                    continue;
                }
                String orderId = member.substring(sep + 1);
                if (member.startsWith(PAY)) {
                    expiryJob.consumePayTimeout(orderId);
                } else if (member.startsWith(MEET)) {
                    expiryJob.consumeMeetTimeout(orderId);
                } else if (member.startsWith(RECEIVE)) {
                    expiryJob.consumeReceiveTimeout(orderId);
                }
            } catch (Exception e) {
                // 单条消费失败不能拖垮整个队列循环；DB 兜底扫描还会再捞一次
                log.warn("[延迟队列] 消费 {} 失败：{}", member, e.getMessage());
            }
        }
    }

    /** 队列长度（专项测试/运维查看用） */
    public long size() {
        Long n = redis.opsForZSet().zCard(key);
        return n == null ? 0 : n;
    }

    /** 清空队列（仅测试复位用） */
    public void clear() {
        redis.delete(key);
    }
}
