package edu.neusoft.tongchuangji.common;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

/** 口令散列单元测试：验证 PBKDF2 加盐、可校验、抗篡改、定长格式。 */
class PasswordUtilTest {

    @Test
    void hashIsSaltedAndDifferEveryTime() {
        String a = PasswordUtil.hash("123456");
        String b = PasswordUtil.hash("123456");
        assertNotEquals(a, b, "同一口令两次散列必须不同（每次随机盐）");
        assertTrue(a.startsWith("pbkdf2$"));
        assertEquals(4, a.split("\\$").length, "格式：pbkdf2$轮数$salt$hash");
    }

    @Test
    void matchesCorrectPassword() {
        String stored = PasswordUtil.hash("s3cret");
        assertTrue(PasswordUtil.matches("s3cret", stored));
        assertFalse(PasswordUtil.matches("wrong", stored));
    }

    @Test
    void rejectsNullAndMalformed() {
        assertFalse(PasswordUtil.matches(null, PasswordUtil.hash("x")));
        assertFalse(PasswordUtil.matches("x", null));
        assertFalse(PasswordUtil.matches("x", "not-a-valid-hash"));
        assertFalse(PasswordUtil.matches("x", "md5$abc$def"));
    }

    @Test
    void tamperedHashFails() {
        String stored = PasswordUtil.hash("hello");
        String[] parts = stored.split("\\$");
        String tampered = parts[0] + "$" + parts[1] + "$" + parts[2] + "$" + "AAAA" + parts[3].substring(4);
        assertFalse(PasswordUtil.matches("hello", tampered), "hash 被改过应校验失败");
    }
}
