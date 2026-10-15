-- ============================================================
-- 同窗集 · 校园二手交易平台 —— 数据库结构
-- 目标库：MySQL 5.7
-- 口径（与《同窗集-页面设计详情/mock/_seed.json》严格一致）：
--   * 标识符一律字符串（U01/G01/O01），与底图编号可对照，不用自增主键对外暴露；
--   * 金额单位「元」，DECIMAL(10,2)，0 元赠送必须存 0 且能显示成 0；
--   * 信誉分未录入用 NULL，不用 0（0 是真实分数，语义不同，见 U04 / U05）；
--   * 时间统一 DATETIME（+08:00 本地时区），字符集 utf8mb4。
-- ============================================================

CREATE DATABASE IF NOT EXISTS tongchuangji
  DEFAULT CHARACTER SET utf8mb4
  COLLATE utf8mb4_general_ci;

USE tongchuangji;

SET NAMES utf8mb4;

-- ------------------------------------------------------------
-- 一、用户
--    身份由服务端会话确定，客户端不得声明「我是谁」。
--    reputation 可空：NULL = 未录入（新同学）；0 = 真实的 0 分。
-- ------------------------------------------------------------
DROP TABLE IF EXISTS `users`;
DROP TABLE IF EXISTS `category`;
CREATE TABLE `category` (
  `id`    VARCHAR(16) NOT NULL COMMENT 'CAT-BOOK/CAT-DORM/CAT-DIGI',
  `name`  VARCHAR(16) NOT NULL,
  `sort`  INT         NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='商品分类';

DROP TABLE IF EXISTS `category_tag`;
CREATE TABLE `category_tag` (
  `cat_id` VARCHAR(16) NOT NULL,
  `tag`    VARCHAR(24) NOT NULL,
  `sort`   INT         NOT NULL DEFAULT 0,
  PRIMARY KEY (`cat_id`,`tag`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='分类下标签';

-- 每类专属字段（发布页随分类联动，不可跨类瞎填）
DROP TABLE IF EXISTS `category_field`;
CREATE TABLE `category_field` (
  `cat_id`      VARCHAR(16) NOT NULL,
  `field_key`   VARCHAR(32) NOT NULL COMMENT '如 isbn',
  `field_label` VARCHAR(32) NOT NULL COMMENT '如 ISBN',
  `field_type`  VARCHAR(16) NOT NULL DEFAULT 'text' COMMENT 'text/select',
  `options`     VARCHAR(200) NULL COMMENT 'select 选项，逗号分隔',
  `sort`        INT         NOT NULL DEFAULT 0,
  PRIMARY KEY (`cat_id`,`field_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='分类专属字段定义';

-- ------------------------------------------------------------
-- 三、商品
-- ------------------------------------------------------------
DROP TABLE IF EXISTS `goods`;
CREATE TABLE `goods` (
  `id`          VARCHAR(8)    NOT NULL COMMENT '商品编号 G01…',
  `title`       VARCHAR(120)  NOT NULL,
  `cat_id`      VARCHAR(16)   NOT NULL,
  `tag`         VARCHAR(24)   NULL,
  `price`       DECIMAL(10,2) NOT NULL COMMENT '元；0 元赠送合法',
  `seller_id`   VARCHAR(8)    NOT NULL,
  `status`      VARCHAR(16)   NOT NULL COMMENT 'onSale/reserved/soldOut/offShelf/needPhoto',
  `cover`       VARCHAR(32)   NULL COMMENT '封面图形符号名（前端转类目色+符号）；有实拍图时仅作占位兜底',
  `images`      VARCHAR(600)  NULL COMMENT '商品实拍图 JSON 数组，如 ["/uploads/g/xx.jpg"]，最多 3 张',
  `views`       INT           NOT NULL DEFAULT 0,
  `asks`        INT           NOT NULL DEFAULT 0 COMMENT '咨询数',
  `description` VARCHAR(600)  NULL,
  `photo_left`  INT           NULL COMMENT '待补图剩余小时（演示态用）',
  `off_shelf_at` DATETIME     NULL COMMENT '下架时间（曾下架徽章用）',
  `created_at`  DATETIME      NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_goods_cat_status` (`cat_id`,`status`),
  KEY `idx_goods_seller` (`seller_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='商品';

DROP TABLE IF EXISTS `goods_spec`;
CREATE TABLE `goods_spec` (
  `goods_id`    VARCHAR(8)   NOT NULL,
  `field_key`   VARCHAR(32)  NOT NULL,
  `field_label` VARCHAR(32)  NOT NULL,
  `field_value` VARCHAR(160) NULL,
  `sort`        INT          NOT NULL DEFAULT 0,
  PRIMARY KEY (`goods_id`,`field_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='商品规格（分类专属字段的值）';

-- ------------------------------------------------------------
-- 四、订单
--    买方/卖方以 id 记录，角色由服务端按当前用户推算，不由前端声明。
-- ------------------------------------------------------------
