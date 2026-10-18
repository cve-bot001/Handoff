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
DROP TABLE IF EXISTS `orders`;
CREATE TABLE `orders` (
  `id`            VARCHAR(8)    NOT NULL COMMENT '订单编号 O01…',
  `goods_id`      VARCHAR(8)    NOT NULL,
  `buyer_id`      VARCHAR(8)    NOT NULL,
  `seller_id`     VARCHAR(8)    NOT NULL,
  `status`        VARCHAR(20)   NOT NULL COMMENT 'pendingPay/pendingMeet/pendingReceive/done/canceled',
  `amount`        DECIMAL(10,2) NOT NULL COMMENT '成交额（元）',
  `meet_place`    VARCHAR(80)   NULL COMMENT '面交地点与时间',
  `buyer_ok`      TINYINT(1)    NOT NULL DEFAULT 0 COMMENT '买方已确认',
  `seller_ok`     TINYINT(1)    NOT NULL DEFAULT 0 COMMENT '卖方已确认',
  `escrowed`      TINYINT(1)    NOT NULL DEFAULT 0 COMMENT '资金已托管（模拟）',
  `contact_phone` VARCHAR(20)   NULL COMMENT '托管后可见的联系方式快照（BR12）',
  `reviewed`      TINYINT(1)    NOT NULL DEFAULT 0 COMMENT '已评价',
  `cancel_reason` VARCHAR(160)  NULL,
  `pay_request_no` VARCHAR(40)  NULL COMMENT '支付请求号（失败回执用）',
  `paid_at`       DATETIME      NULL,
  `created_at`    DATETIME      NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_orders_buyer` (`buyer_id`,`status`),
  KEY `idx_orders_seller` (`seller_id`,`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='订单';

-- ------------------------------------------------------------
-- 五、会话与消息
--    会话是双方共享的一条记录（user_a/user_b 按字典序存），避免两边各存一份导致不同步。
-- ------------------------------------------------------------
DROP TABLE IF EXISTS `conversation`;
CREATE TABLE `conversation` (
  `id`         VARCHAR(8)  NOT NULL COMMENT '会话编号 V01…',
  `user_a`     VARCHAR(8)  NOT NULL COMMENT '字典序较小的一方',
  `user_b`     VARCHAR(8)  NOT NULL COMMENT '字典序较大的一方',
  `goods_id`   VARCHAR(8)  NULL COMMENT '围绕的商品；求购场景为空',
  `want_title` VARCHAR(120) NULL COMMENT '求购话题（无商品时）',
  `created_at` DATETIME    NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_conv_a` (`user_a`),
  KEY `idx_conv_b` (`user_b`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='会话';

DROP TABLE IF EXISTS `message`;
CREATE TABLE `message` (
  `id`         BIGINT       NOT NULL AUTO_INCREMENT,
  `conv_id`    VARCHAR(8)   NOT NULL,
  `from_id`    VARCHAR(8)   NOT NULL,
  `type`       VARCHAR(16)  NOT NULL DEFAULT 'text' COMMENT 'text/bargain/system',
  `text`       VARCHAR(500) NULL,
  `price`      DECIMAL(10,2) NULL COMMENT '议价金额',
  `round`      INT          NULL COMMENT '议价轮次（上限 3）',
  `state`      VARCHAR(16)  NULL COMMENT 'rejected/pending/accepted',
  `read_flag`  TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '对「非发送方」是否已读',
  `created_at` DATETIME     NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_msg_conv` (`conv_id`,`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='消息';

-- ------------------------------------------------------------
-- 六、通知 / 收藏 / 信誉流水 / 评价 / 求购
-- ------------------------------------------------------------
DROP TABLE IF EXISTS `notification`;
CREATE TABLE `notification` (
  `id`         VARCHAR(8)   NOT NULL,
  `user_id`    VARCHAR(8)   NOT NULL,
  `text`       VARCHAR(240) NOT NULL,
  `read_flag`  TINYINT(1)   NOT NULL DEFAULT 0,
  `created_at` DATETIME     NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_noti_user` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='站内通知';

DROP TABLE IF EXISTS `favorite`;
CREATE TABLE `favorite` (
  `user_id`    VARCHAR(8) NOT NULL,
  `goods_id`   VARCHAR(8) NOT NULL,
  `created_at` DATETIME   NOT NULL,
  PRIMARY KEY (`user_id`,`goods_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='收藏（失效项保留，不物理删除）';

DROP TABLE IF EXISTS `credit_ledger`;
CREATE TABLE `credit_ledger` (
  `id`      BIGINT      NOT NULL AUTO_INCREMENT,
  `user_id` VARCHAR(8)  NOT NULL,
  `item`    VARCHAR(80) NOT NULL,
  `delta`   INT         NOT NULL,
  `at_label` DATETIME   NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_credit_user` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='信誉分流水';

DROP TABLE IF EXISTS `review`;
CREATE TABLE `review` (
  `id`             BIGINT      NOT NULL AUTO_INCREMENT,
  `order_id`       VARCHAR(8)  NULL COMMENT '关联订单；种子评价可为空',
  `target_user_id` VARCHAR(8)  NOT NULL,
  `from_user_id`   VARCHAR(8)  NOT NULL,
  `stars`          INT         NOT NULL,
  `text`           VARCHAR(300) NULL,
  `created_at`     DATETIME    NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_review_target` (`target_user_id`),
  KEY `idx_review_order` (`order_id`,`from_user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='评价';

DROP TABLE IF EXISTS `feedback`;
CREATE TABLE `feedback` (
  `id`         BIGINT       NOT NULL AUTO_INCREMENT,
  `user_id`    VARCHAR(8)   NOT NULL,
  `text`       VARCHAR(300) NOT NULL,
  `created_at` DATETIME     NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_feedback_user` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='问题反馈（本版只做提交与留档）';

-- ------------------------------------------------------------
-- 举报（用户侧入口；管理端 P20—P22 本版不做，只入库留档）
--   target_type: goods / order / user
--   reason:      fake / offsitePay / harassment / prohibited / other
--   status:      pending / handled / rejected（本版不会流转，留给管理端）
-- ------------------------------------------------------------
