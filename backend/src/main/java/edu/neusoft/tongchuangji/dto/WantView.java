package edu.neusoft.tongchuangji.dto;

import java.math.BigDecimal;

/**
 * 求购广场条目。仅进行中的求购参与需求汇总，联系由用户发起。
 */
public record WantView(String id, String title, String description, BigDecimal rangeMin, BigDecimal rangeMax,
                       String rangeText, String byUserId, String byName, String byCampus,
                       int responders, boolean open, String createdAtText, boolean mine, boolean alertEnabled) {
}
