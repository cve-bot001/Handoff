package edu.neusoft.tongchuangji.service;

import org.junit.jupiter.api.Test;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.List;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** 登录失败计数单元测试：连续失败达阈值上锁、锁定剩余秒数、成功清零。 */
class LoginFailCounterTest {

    @SuppressWarnings("unchecked")
    private StringRedisTemplate mockRedis() {
        StringRedisTemplate redis = mock(StringRedisTemplate.class);
        ValueOperations<String, String> ops = mock(ValueOperations.class);
        when(redis.opsForValue()).thenReturn(ops);
        return redis;
    }

    private LoginFailCounter counter(StringRedisTemplate redis) {
        LoginFailCounter c = new LoginFailCounter(redis);
        ReflectionTestUtils.setField(c, "prefix", "tcj:login:fail:");
        ReflectionTestUtils.setField(c, "maxFails", 5);
        ReflectionTestUtils.setField(c, "lockMinutes", 10);
        return c;
    }

    @Test
    void locksAfterMaxFails() {
        StringRedisTemplate redis = mockRedis();
        @SuppressWarnings("unchecked")
        ValueOperations<String, String> ops = redis.opsForValue();
        when(ops.increment(anyString())).thenReturn(1L, 2L, 3L, 4L, 5L);

        LoginFailCounter c = counter(redis);
        assertFalse(c.recordFail("13800000000"));
        assertFalse(c.recordFail("13800000000"));
        assertFalse(c.recordFail("13800000000"));
        assertFalse(c.recordFail("13800000000"));
        assertTrue(c.recordFail("13800000000"), "第 5 次失败应触发上锁");

        verify(ops).set(eq("tcj:login:fail:13800000000:lock"), eq("1"), any());
    }

    @Test
    void lockedForSecondsReadsTtl() {
        StringRedisTemplate redis = mockRedis();
        when(redis.getExpire(anyString(), eq(TimeUnit.SECONDS))).thenReturn(300L);
        LoginFailCounter c = counter(redis);
        assertEquals(300L, c.lockedForSeconds("13800000000"));
    }

    @Test
    void notLockedWhenTtlNegative() {
        StringRedisTemplate redis = mockRedis();
        when(redis.getExpire(anyString(), eq(TimeUnit.SECONDS))).thenReturn(-2L);
        LoginFailCounter c = counter(redis);
        assertEquals(0L, c.lockedForSeconds("13800000000"));
    }

    @Test
    void clearDeletesBothKeys() {
        StringRedisTemplate redis = mockRedis();
        LoginFailCounter c = counter(redis);
        c.clear("13800000000");
        verify(redis).delete(List.of("tcj:login:fail:13800000000", "tcj:login:fail:13800000000:lock"));
    }
}
