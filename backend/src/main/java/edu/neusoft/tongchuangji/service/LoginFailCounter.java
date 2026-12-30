package edu.neusoft.tongchuangji.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.concurrent.TimeUnit;

/**
 * 登录失败计数（Redis 版）。
 *
 * 原来 AuthService 用内存 ConcurrentHashMap 计数，进程重启即清零、多实例之间不共享。
 * 改到 Redis 之后：
 *  - 同一手机号连续失败 N 次 → 写一把锁 key（带 TTL），锁定期内直接拒绝；
 *  - 计数 key 与锁 key 都带过期时间，不会出现「永生」的脏数据；
 *  - 登录成功清掉两把 key，从头开始。
 *
 * 为什么不用 Spring Session 的 session 来存：登录失败发生在「还没登录」时，
 * 此时没有身份；而且防爆破要按「手机号」而不是「会话」计数（换浏览器也挡得住）。
 */
@Component
public class LoginFailCounter {

    private final StringRedisTemplate redis;

    @Value("${app.login.fail-key-prefix:tcj:login:fail:}")
    private String prefix;

    @Value("${app.login.max-fails:5}")
    private int maxFails;

    @Value("${app.login.lock-minutes:10}")
    private int lockMinutes;

    public LoginFailCounter(StringRedisTemplate redis) {
        this.redis = redis;
    }

    private String failKey(String phone) {
        return prefix + phone;
    }

    private String lockKey(String phone) {
        return prefix + phone + ":lock";
    }

    /** 返回剩余锁定秒数；0 表示未锁定。用 TTL 而不是存值，避免时钟漂移。 */
    public long lockedForSeconds(String phone) {
        Long ttl = redis.getExpire(lockKey(phone), TimeUnit.SECONDS);
        return ttl == null || ttl < 0 ? 0 : ttl;
    }

    /** 记一次失败；达到阈值则上锁。返回 true 表示这次失败触发了锁定。 */
    public boolean recordFail(String phone) {
        String key = failKey(phone);
        Long n = redis.opsForValue().increment(key);
        if (n != null && n == 1L) {
            // 第一次失败时给计数 key 一个窗口，窗口内没到阈值也会自动清掉
            redis.expire(key, Duration.ofMinutes(lockMinutes));
        }
        if (n != null && n >= maxFails) {
            redis.opsForValue().set(lockKey(phone), "1", Duration.ofMinutes(lockMinutes));
            redis.delete(key);
            return true;
        }
        return false;
    }

    public void clear(String phone) {
        redis.delete(java.util.List.of(failKey(phone), lockKey(phone)));
    }

    /** 供专项测试查询当前失败次数（测试完会复位） */
    public int failCount(String phone) {
        String v = redis.opsForValue().get(failKey(phone));
        if (v == null) {
            return 0;
        }
        try {
            return Integer.parseInt(v);
        } catch (NumberFormatException e) {
            return 0;
        }
    }
}
