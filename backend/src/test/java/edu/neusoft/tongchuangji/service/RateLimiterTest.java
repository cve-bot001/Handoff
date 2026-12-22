package edu.neusoft.tongchuangji.service;

import org.junit.jupiter.api.Test;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Duration;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** 限流单元测试：窗口内超过阈值拒绝、未超放行、禁用时全放行。 */
class RateLimiterTest {

    @SuppressWarnings("unchecked")
    private StringRedisTemplate mockRedis(long... increments) {
        StringRedisTemplate redis = mock(StringRedisTemplate.class);
        ValueOperations<String, String> ops = mock(ValueOperations.class);
        when(redis.opsForValue()).thenReturn(ops);
        int[] i = {0};
        when(ops.increment(anyString())).thenAnswer(inv -> {
            long v = i[0] < increments.length ? increments[i[0]] : increments[increments.length - 1];
            i[0]++;
            return v;
        });
        return redis;
    }

    private RateLimiter limiter(StringRedisTemplate redis, boolean enabled) {
        RateLimiter r = new RateLimiter(redis);
        ReflectionTestUtils.setField(r, "enabled", enabled);
        ReflectionTestUtils.setField(r, "windowSeconds", 60);
        return r;
    }

    @Test
    void allowsWithinLimit() {
        RateLimiter r = limiter(mockRedis(1L, 2L, 3L), true);
        assertTrue(r.allow("login", "1.2.3.4", 3));
        assertTrue(r.allow("login", "1.2.3.4", 3));
        assertTrue(r.allow("login", "1.2.3.4", 3));
    }

    @Test
    void deniesOverLimit() {
        RateLimiter r = limiter(mockRedis(1L, 2L, 3L, 4L), true);
        assertTrue(r.allow("login", "ip", 3));
        assertTrue(r.allow("login", "ip", 3));
        assertTrue(r.allow("login", "ip", 3));
        assertFalse(r.allow("login", "ip", 3), "第 4 次应被限流");
    }

    @Test
    void disabledAlwaysAllows() {
        RateLimiter r = limiter(mockRedis(1L, 2L, 3L, 4L, 5L), false);
        for (int i = 0; i < 5; i++) {
            assertTrue(r.allow("write", "U01", 1));
        }
    }
}
