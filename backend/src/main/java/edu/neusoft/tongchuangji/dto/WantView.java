package edu.neusoft.tongchuangji.dto;

import java.math.BigDecimal;

/**
 * 求购广场条目。按 Q05：不做「求购 ↔ 在售」自动匹配，只做展示与搭话入口。
 */
public record WantView(String id, String title, BigDecimal rangeMin, BigDecimal rangeMax,
                       String rangeText, String byUserId, String byName, String byCampus,
                       int responders, boolean open, String createdAtText, boolean mine) {
}
