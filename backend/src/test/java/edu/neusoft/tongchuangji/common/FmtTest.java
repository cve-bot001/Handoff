package edu.neusoft.tongchuangji.common;

import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.LocalDateTime;

import static org.junit.jupiter.api.Assertions.*;

/** 展示格式化单元测试：金额两条硬规矩（0 元显示、千分位只加整数部分）。 */
class FmtTest {

    @Test
    void zeroMoneyIsShownNotSwallowed() {
        assertEquals("¥0", Fmt.money(BigDecimal.ZERO), "0 元赠送必须显示 ¥0");
        assertEquals("¥0", Fmt.money(new BigDecimal("0.00")));
    }

    @Test
    void thousandsOnlyOnIntegerPart() {
        assertEquals("¥1,180.50", Fmt.money(new BigDecimal("1180.5")));
        assertEquals("¥1,180", Fmt.money(new BigDecimal("1180")));
        assertEquals("¥12,345.67", Fmt.money(new BigDecimal("12345.67")));
        assertEquals("¥999", Fmt.money(new BigDecimal("999")));
    }

    @Test
    void nullMoneyIsPlaceholder() {
        assertEquals("—", Fmt.money(null));
    }

    @Test
    void relativeTimeBuckets() {
        assertEquals("刚刚", Fmt.ago(LocalDateTime.now()));
        assertEquals("5 分钟前", Fmt.ago(LocalDateTime.now().minusMinutes(5)));
        assertEquals("2 小时前", Fmt.ago(LocalDateTime.now().minusHours(2)));
        assertEquals("3 天前", Fmt.ago(LocalDateTime.now().minusDays(3)));
    }

    @Test
    void nullDateIsEmpty() {
        assertEquals("", Fmt.full(null));
        assertEquals("", Fmt.date(null));
        assertEquals("", Fmt.timeText(null));
    }
}
