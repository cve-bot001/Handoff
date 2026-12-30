package edu.neusoft.tongchuangji.common;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;

/**
 * 展示格式化。
 *
 * 金额的两条硬规矩：
 * 1) 0 元要显示成「¥0」，不能被当成空值吞掉（G15 就是 0 元赠送）；
 * 2) 千分位只加整数部分，避免 ¥1,180.50 变成 ¥1,180.5 或 ¥1180.5。
 */
public final class Fmt {

    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("HH:mm");
    private static final DateTimeFormatter MONTH_DAY = DateTimeFormatter.ofPattern("MM-dd");
    private static final DateTimeFormatter MD_TIME = DateTimeFormatter.ofPattern("MM-dd HH:mm");
    private static final DateTimeFormatter FULL = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");
    private static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("yyyy-MM-dd");

    private Fmt() {
    }

    public static String money(BigDecimal v) {
        if (v == null) {
            return "—";
        }
        BigDecimal n = v.setScale(2, RoundingMode.HALF_UP);
        boolean hasFraction = n.remainder(BigDecimal.ONE).compareTo(BigDecimal.ZERO) != 0;
        String plain = hasFraction ? n.toPlainString() : n.toBigInteger().toString();
        String intPart = plain;
        String frac = "";
        int dot = plain.indexOf('.');
        if (dot >= 0) {
            intPart = plain.substring(0, dot);
            frac = plain.substring(dot);
        }
        StringBuilder sb = new StringBuilder();
        int c = 0;
        for (int i = intPart.length() - 1; i >= 0; i--) {
            sb.append(intPart.charAt(i));
            if (++c % 3 == 0 && i > 0) {
                sb.append(',');
            }
        }
        return "¥" + sb.reverse() + frac;
    }

    public static String rangeText(BigDecimal lo, BigDecimal hi) {
        if (lo == null && hi == null) {
            return "价格面议";
        }
        if (lo == null) {
            return "≤ " + money(hi);
        }
        if (hi == null) {
            return "≥ " + money(lo);
        }
        return money(lo) + " — " + money(hi);
    }

    public static String date(LocalDateTime t) {
        return t == null ? "" : t.format(DATE);
    }

    public static String full(LocalDateTime t) {
        return t == null ? "" : t.format(FULL);
    }

    /** 会话列表用：今天给时刻、昨天给「昨天」、更早给月-日 */
    public static String timeText(LocalDateTime t) {
        if (t == null) {
            return "";
        }
        LocalDate today = LocalDate.now();
        LocalDate d = t.toLocalDate();
        if (d.equals(today)) {
            return t.format(TIME);
        }
        if (d.equals(today.minusDays(1))) {
            return "昨天";
        }
        if (d.getYear() == today.getYear()) {
            return t.format(MONTH_DAY);
        }
        return t.format(DATE);
    }

    /** 聊天气泡上的时间：今天只给时刻，昨天带前缀 */
    public static String chatTime(LocalDateTime t) {
        if (t == null) {
            return "";
        }
        LocalDate today = LocalDate.now();
        LocalDate d = t.toLocalDate();
        if (d.equals(today)) {
            return t.format(TIME);
        }
        if (d.equals(today.minusDays(1))) {
            return "昨天 " + t.format(TIME);
        }
        return t.format(MD_TIME);
    }

    /** 「3 分钟前」这类相对时间，用于通知 */
    public static String ago(LocalDateTime t) {
        if (t == null) {
            return "";
        }
        Duration dur = Duration.between(t, LocalDateTime.now());
        long min = dur.toMinutes();
        if (min < 1) {
            return "刚刚";
        }
        if (min < 60) {
            return min + " 分钟前";
        }
        long hour = dur.toHours();
        if (hour < 24) {
            return hour + " 小时前";
        }
        long day = dur.toDays();
        if (day < 7) {
            return day + " 天前";
        }
        return t.format(MONTH_DAY);
    }
}
