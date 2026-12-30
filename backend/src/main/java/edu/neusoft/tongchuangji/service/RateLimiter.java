package edu.neusoft.tongchuangji.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

import java.time.Duration;

/**
 * 接口限流（Redis 固定窗口计数）。
 *
 * 每个「维度 + 身份」一个 key，用 INCR 原子自增，第一次访问时给窗口加 TTL，
 * 窗口内累计超过上限就拒绝，窗口一过 key 自动消失、计数归零。
 * 用 Redis 而不是本地内存，是多实例部署时限流口径一致的前提。
 */
@Component
public class RateLimiter {

    private final StringRedisTemplate redis;

    @Value("${app.rate-limit.enabled:true}")
    private boolean enabled;

    @Value("${app.rate-limit.window-seconds:60}")
    private int windowSeconds;

    public RateLimiter(StringRedisTemplate redis) {
        this.redis = redis;
    }

    /** 返回 true 表示放行，false 表示超限。 */
    public boolean allow(String dimension, String identity, int max) {
        if (!enabled) {
            return true;
        }
        String key = "tcj:rate:" + dimension + ":" + identity;
        Long n = redis.opsForValue().increment(key);
        if (n != null && n == 1L) {
            redis.expire(key, Duration.ofSeconds(windowSeconds));
        }
        return n != null && n <= max;
    }

    /** 专项测试用：读取当前窗口计数 */
    public long count(String dimension, String identity) {
        String v = redis.opsForValue().get("tcj:rate:" + dimension + ":" + identity);
        if (v == null) {
            return 0;
        }
        try {
            return Long.parseLong(v);
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    /** 专项测试用：清掉某维度的计数 */
    public void reset(String dimension, String identity) {
        redis.delete("tcj:rate:" + dimension + ":" + identity);
    }
}
