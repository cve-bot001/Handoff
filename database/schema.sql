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
CREATE TABLE `users` (
  `id`            VARCHAR(8)   NOT NULL COMMENT '用户编号 U01…',
  `nickname`      VARCHAR(32)  NOT NULL COMMENT '昵称',
  `campus`        VARCHAR(16)  NOT NULL COMMENT '校区：东校区/西校区/南校区(未开放)',
  `verify_status` VARCHAR(16)  NOT NULL DEFAULT 'notVerified' COMMENT 'verified/notVerified',
  `reputation`    INT          NULL     COMMENT '信誉分；NULL=未录入，0=真实0分',
  `level_label`   VARCHAR(16)  NOT NULL DEFAULT '新同学' COMMENT '信用等级文案',
  `phone`         VARCHAR(20)  NOT NULL COMMENT '手机号原文；对外按规则脱敏',
  `joined`        DATE         NOT NULL COMMENT '注册日期',
  `password_hash` VARCHAR(160) NOT NULL COMMENT 'PBKDF2$迭代次数$salt$hash（Base64）',
  `grade`         VARCHAR(16)  NULL     COMMENT '年级（个人中心档案）',
  `major`         VARCHAR(32)  NULL     COMMENT '专业',
  `student_no`    VARCHAR(24)  NULL     COMMENT '学号（认证后回填）',
  `online`        TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '在线态（演示用）',
  `notify_message` TINYINT(1)  NOT NULL DEFAULT 1 COMMENT '新消息通知开关',
  `notify_order`   TINYINT(1)  NOT NULL DEFAULT 1 COMMENT '订单动态通知开关',
  `notify_system`  TINYINT(1)  NOT NULL DEFAULT 1 COMMENT '系统通知开关',
  `phone_visibility` VARCHAR(16) NOT NULL DEFAULT 'deal' COMMENT '手机号可见范围：deal/campus/none',
  `role`          VARCHAR(16)  NOT NULL DEFAULT 'user' COMMENT 'user / admin（内置管理员，BR16，不进普通注册流程）',
  `banned`        TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '是否被封禁（BR17）',
  `ban_reason`    VARCHAR(200) NULL     COMMENT '封禁理由',
  `banned_at`     DATETIME     NULL     COMMENT '封禁时间',
  `banned_by`     VARCHAR(8)   NULL     COMMENT '处置的管理员编号',
  `created_at`    DATETIME     NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_users_campus` (`campus`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='用户';

-- ------------------------------------------------------------
-- 二、分类（三个方向，不做全品类）
-- ------------------------------------------------------------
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
  `audit_note`  VARCHAR(200)  NULL COMMENT '审核/风控备注：风控命中原因或审核驳回理由',
  `created_at`  DATETIME      NOT NULL,
  `revision` INT UNSIGNED NOT NULL DEFAULT 1 COMMENT '编辑、上下架或占用时递增，使旧报价失效',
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
  `meet_place`    VARCHAR(80)   NULL COMMENT '面交地点（只能选校内公共地点，BR04）',
  `meet_at`       DATETIME      NULL COMMENT '约定面交时间（BR10 起算点）',
  `receive_due_at` DATETIME     NULL COMMENT '待收货自动完成到期时间（一方确认后起算）',
  `buyer_ok`      TINYINT(1)    NOT NULL DEFAULT 0 COMMENT '买方已确认',
  `seller_ok`     TINYINT(1)    NOT NULL DEFAULT 0 COMMENT '卖方已确认',
  `escrowed`      TINYINT(1)    NOT NULL DEFAULT 0 COMMENT '资金已托管（模拟）',
  `contact_phone` VARCHAR(20)   NULL COMMENT '托管后可见的联系方式快照（BR12）',
  `reviewed`      TINYINT(1)    NOT NULL DEFAULT 0 COMMENT '已评价',
  `cancel_reason` VARCHAR(160)  NULL,
  `canceled_by`   VARCHAR(16)   NULL COMMENT '取消发起方：buyer / seller / system',
  `pay_request_no` VARCHAR(40)  NULL COMMENT '支付请求号（最近一次，回执用）',
  `pay_method`    VARCHAR(16)   NULL COMMENT '模拟支付方式：campus / wechat / alipay',
  `paid_at`       DATETIME      NULL,
  `refunded_at`   DATETIME      NULL COMMENT '模拟退款时间（BR15）',
  `settled_at`    DATETIME      NULL COMMENT '模拟放款给卖家时间（BR15）',
  `created_at`    DATETIME      NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_orders_market` (`status`,`settled_at`),
  KEY `idx_orders_buyer` (`buyer_id`,`status`),
  KEY `idx_orders_seller` (`seller_id`,`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='订单';

-- ------------------------------------------------------------
-- 订单支付流水（模拟，BR14 / BR15）
--   每次点「确认支付」无论成败都留一条回执；成功 → 退款 / 放款 继续在同一行流转。
--   status: failed 失败 / success 已支付·托管中 / refunded 已模拟退款 / settled 已模拟放款
-- ------------------------------------------------------------
DROP TABLE IF EXISTS `payment`;
CREATE TABLE `payment` (
  `id`          VARCHAR(32)   NOT NULL COMMENT '支付请求号 PAY…',
  `order_id`    VARCHAR(8)    NOT NULL,
  `buyer_id`    VARCHAR(8)    NOT NULL,
  `method`      VARCHAR(16)   NOT NULL COMMENT 'campus / wechat / alipay / mock_fail',
  `amount`      DECIMAL(10,2) NOT NULL,
  `status`      VARCHAR(16)   NOT NULL COMMENT 'failed / success / refunded / settled',
  `fail_reason` VARCHAR(200)  NULL,
  `created_at`  DATETIME      NOT NULL,
  `paid_at`     DATETIME      NULL,
  `refunded_at` DATETIME      NULL,
  `settled_at`  DATETIME      NULL,
  PRIMARY KEY (`id`),
  KEY `idx_payment_order` (`order_id`,`created_at`),
  KEY `idx_payment_buyer` (`buyer_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='模拟支付流水';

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
  `want_id`    VARCHAR(8)  NULL COMMENT '求购编号，同一对同学按求购分别开聊',
  `want_title` VARCHAR(120) NULL COMMENT '求购话题（无商品时）',
  `created_at` DATETIME    NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_conv_want_pair` (`want_id`,`user_a`,`user_b`),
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
-- 举报（用户侧入口 ＋ 管理端 P21 处置）
--   target_type: goods / order / user
--   reason:      fake / offsitePay / harassment / prohibited / other
--   status:      pending / handled / rejected
--   action:      reject / offShelf / warn / ban（管理员处置动作，留痕）
-- ------------------------------------------------------------
DROP TABLE IF EXISTS `report`;
CREATE TABLE `report` (
  `id`           VARCHAR(8)   NOT NULL COMMENT '举报编号 R01…',
  `reporter_id`  VARCHAR(8)   NOT NULL COMMENT '举报人',
  `target_type`  VARCHAR(16)  NOT NULL COMMENT 'goods / order / user',
  `target_id`    VARCHAR(8)   NOT NULL COMMENT '被举报对象编号',
  `reason`       VARCHAR(24)  NOT NULL COMMENT '原因分类',
  `detail`       VARCHAR(300) NOT NULL COMMENT '情况说明',
  `status`       VARCHAR(16)  NOT NULL DEFAULT 'pending' COMMENT 'pending/handled/rejected',
  `action`       VARCHAR(16)  NULL     COMMENT '管理员处置动作：reject/offShelf/warn/ban',
  `handle_note`  VARCHAR(300) NULL     COMMENT '处置理由/说明',
  `handled_by`   VARCHAR(8)   NULL     COMMENT '处置管理员编号',
  `handled_at`   DATETIME     NULL     COMMENT '处置时间',
  `created_at`   DATETIME     NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_report_reporter` (`reporter_id`),
  KEY `idx_report_target` (`target_type`,`target_id`),
  KEY `idx_report_status` (`status`,`target_type`,`target_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='举报（用户提交，管理端处置留痕）';

-- ------------------------------------------------------------
-- 操作审计日志（管理端可查）
--   actor_id：操作人编号（登录用户 Uxx / 管理员 A01 / anonymous 访客）
--   method+path：一次写操作；status：HTTP 响应码；detail：请求参数摘要（脱敏后）
-- ------------------------------------------------------------
DROP TABLE IF EXISTS `audit_log`;
CREATE TABLE `audit_log` (
  `id`         BIGINT       NOT NULL AUTO_INCREMENT,
  `actor_id`   VARCHAR(16)  NOT NULL COMMENT '操作人编号；anonymous=未登录',
  `actor_name` VARCHAR(32)  NULL     COMMENT '操作人昵称快照',
  `method`     VARCHAR(8)   NOT NULL COMMENT 'HTTP 方法',
  `path`       VARCHAR(160) NOT NULL COMMENT '请求路径',
  `detail`     VARCHAR(500) NULL     COMMENT '请求参数摘要（已脱敏）',
  `ip`         VARCHAR(64)  NULL     COMMENT '来源 IP',
  `status`     INT          NOT NULL COMMENT 'HTTP 响应状态码',
  `cost_ms`    INT          NOT NULL DEFAULT 0 COMMENT '耗时毫秒',
  `created_at` DATETIME     NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_audit_actor` (`actor_id`,`created_at`),
  KEY `idx_audit_time` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='操作审计日志';

DROP TABLE IF EXISTS `want`;
CREATE TABLE `want` (
  `id`         VARCHAR(8)   NOT NULL COMMENT '求购编号 W01…',
  `title`      VARCHAR(120) NOT NULL,
  `description` VARCHAR(200) NULL COMMENT '用户确认公开的补充说明',
  `range_min`  DECIMAL(10,2) NULL COMMENT '期望价下限',
  `range_max`  DECIMAL(10,2) NULL COMMENT '期望价上限',
  `by_user_id` VARCHAR(8)   NOT NULL,
  `responders` INT          NOT NULL DEFAULT 0 COMMENT '响应人数',
  `is_open`    TINYINT(1)   NOT NULL DEFAULT 1,
  `alert_enabled` TINYINT(1) NOT NULL DEFAULT 0 COMMENT '本人主动订阅同校区到货提醒',
  `created_at` DATETIME     NOT NULL,
  `revision` INT UNSIGNED NOT NULL DEFAULT 1 COMMENT '编辑、上下架或占用时递增，使旧报价失效',
  KEY idx_want_watch (alert_enabled,is_open),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='公开求购（自愿订阅，人工联系）';

-- 每个前缀一行，事务内分配编号，保留已有的 W01、V01 格式。
DROP TABLE IF EXISTS id_sequence;
CREATE TABLE id_sequence (
  prefix CHAR(1) PRIMARY KEY,
  last_number INT UNSIGNED NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='业务编号';
INSERT INTO id_sequence VALUES ('W',0),('V',0),('O',0),('G',0),('N',0);

-- ------------------------------------------------------------
-- 七、登录验证码（原 S02）—— 已整体移除（cave 2026-10-19）。
--    登录只留手机号＋密码与注册；验证码通道（表、接口、前端页签）一并下线。
-- ------------------------------------------------------------

-- 八、实拍图瑕疵。坐标为相对原图宽、高的万分比，换设备仍落在原处。
DROP TABLE IF EXISTS goods_marker;
CREATE TABLE goods_marker (
  goods_id VARCHAR(8) NOT NULL,
  image_url VARCHAR(255) NOT NULL,
  position_no TINYINT UNSIGNED NOT NULL,
  x INT UNSIGNED NOT NULL,
  y INT UNSIGNED NOT NULL,
  note VARCHAR(80) NOT NULL,
  PRIMARY KEY (goods_id,position_no)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='商品瑕疵标注';

-- 九、一次性议价凭据。价格存在原消息中，不接受前端改写成交价。
DROP TABLE IF EXISTS trade_offer;
CREATE TABLE trade_offer (
  message_id BIGINT NOT NULL,
  goods_id VARCHAR(8) NOT NULL,
  goods_revision INT UNSIGNED NOT NULL,
  goods_title VARCHAR(120) NOT NULL,
  buyer_id VARCHAR(8) NOT NULL,
  seller_id VARCHAR(8) NOT NULL,
  want_id VARCHAR(8) NULL,
  want_revision INT UNSIGNED NULL,
  expires_at DATETIME NOT NULL,
  order_id VARCHAR(8) NULL,
  PRIMARY KEY (message_id),
  UNIQUE KEY uk_offer_order (order_id),
  KEY idx_offer_want (want_id,order_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='会话报价关联商品与订单';

DROP TABLE IF EXISTS want_alert_seen;
CREATE TABLE want_alert_seen (
  user_id VARCHAR(8) NOT NULL,
  goods_id VARCHAR(8) NOT NULL,
  want_id VARCHAR(8) NOT NULL,
  notified TINYINT(1) NOT NULL COMMENT '0=开启订阅时已在售，1=已写入到货通知',
  created_at DATETIME NOT NULL,
  PRIMARY KEY (user_id,goods_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='同一用户对同一商品只提醒一次';

DROP TABLE IF EXISTS goods_upload;
CREATE TABLE goods_upload (
  file_name VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  user_id VARCHAR(8) NOT NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (file_name),
  KEY idx_upload_owner (user_id,created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='上传文件归属，原图保存在文件系统';
