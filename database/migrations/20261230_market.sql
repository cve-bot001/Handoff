-- MySQL 5.7 增量升级。先执行 20261229_wants.sql。全新安装直接使用 schema.sql。
-- 兼容 develop 和 master 两个来源。不会重置数据，停写后可以重复执行。
SET NAMES utf8mb4;
SET @ddl = IF(EXISTS(SELECT 1 FROM information_schema.columns
    WHERE table_schema=DATABASE() AND table_name='orders' AND column_name='receive_due_at'),
    'SELECT 1', 'ALTER TABLE orders ADD COLUMN receive_due_at DATETIME NULL AFTER meet_at');
PREPARE ddl FROM @ddl;
EXECUTE ddl;
DEALLOCATE PREPARE ddl;

SET @ddl = IF(EXISTS(SELECT 1 FROM information_schema.columns
    WHERE table_schema=DATABASE() AND table_name='orders' AND column_name='canceled_by'),
    'SELECT 1', 'ALTER TABLE orders ADD COLUMN canceled_by VARCHAR(16) NULL AFTER cancel_reason');
PREPARE ddl FROM @ddl;
EXECUTE ddl;
DEALLOCATE PREPARE ddl;

CREATE TABLE IF NOT EXISTS `audit_log` (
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

SET @ddl = IF(EXISTS(SELECT 1 FROM information_schema.columns
    WHERE table_schema=DATABASE() AND table_name='goods' AND column_name='revision'),
    'SELECT 1', 'ALTER TABLE goods ADD COLUMN revision INT UNSIGNED NOT NULL DEFAULT 1');
PREPARE ddl FROM @ddl;
EXECUTE ddl;
DEALLOCATE PREPARE ddl;

SET @ddl = IF(EXISTS(SELECT 1 FROM information_schema.columns
    WHERE table_schema=DATABASE() AND table_name='want' AND column_name='revision'),
    'SELECT 1', 'ALTER TABLE want ADD COLUMN revision INT UNSIGNED NOT NULL DEFAULT 1');
PREPARE ddl FROM @ddl;
EXECUTE ddl;
DEALLOCATE PREPARE ddl;

INSERT INTO id_sequence SELECT 'O', COALESCE(MAX(CAST(SUBSTRING(id,2) AS UNSIGNED)),0) FROM orders
  ON DUPLICATE KEY UPDATE last_number=GREATEST(last_number, VALUES(last_number));
INSERT INTO id_sequence SELECT 'G', COALESCE(MAX(CAST(SUBSTRING(id,2) AS UNSIGNED)),0) FROM goods
  ON DUPLICATE KEY UPDATE last_number=GREATEST(last_number, VALUES(last_number));

-- 八、实拍图瑕疵。坐标为相对原图宽、高的万分比，换设备仍落在原处。
CREATE TABLE IF NOT EXISTS goods_marker (
  goods_id VARCHAR(8) NOT NULL,
  image_url VARCHAR(255) NOT NULL,
  position_no TINYINT UNSIGNED NOT NULL,
  x INT UNSIGNED NOT NULL,
  y INT UNSIGNED NOT NULL,
  note VARCHAR(80) NOT NULL,
  PRIMARY KEY (goods_id,position_no)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='商品瑕疵标注';

-- 九、一次性议价凭据。价格存在原消息中，不接受前端改写成交价。
CREATE TABLE IF NOT EXISTS trade_offer (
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

SET @ddl = IF(EXISTS(SELECT 1 FROM information_schema.statistics
    WHERE table_schema=DATABASE() AND table_name='orders' AND index_name='idx_orders_market'),
    'SELECT 1', 'ALTER TABLE orders ADD INDEX idx_orders_market (status,settled_at)');
PREPARE ddl FROM @ddl;
EXECUTE ddl;
DEALLOCATE PREPARE ddl;

SET @ddl = IF(EXISTS(SELECT 1 FROM information_schema.columns
    WHERE table_schema=DATABASE() AND table_name='want' AND column_name='alert_enabled'),
    'SELECT 1', 'ALTER TABLE want ADD COLUMN alert_enabled TINYINT(1) NOT NULL DEFAULT 0');
PREPARE ddl FROM @ddl;
EXECUTE ddl;
DEALLOCATE PREPARE ddl;
SET @ddl = IF(EXISTS(SELECT 1 FROM information_schema.statistics
    WHERE table_schema=DATABASE() AND table_name='want' AND index_name='idx_want_watch'),
    'SELECT 1', 'ALTER TABLE want ADD INDEX idx_want_watch (alert_enabled,is_open)');
PREPARE ddl FROM @ddl;
EXECUTE ddl;
DEALLOCATE PREPARE ddl;

INSERT INTO id_sequence SELECT 'N',COALESCE(MAX(CAST(SUBSTRING(id,2) AS UNSIGNED)),0) FROM notification
  ON DUPLICATE KEY UPDATE last_number=GREATEST(last_number, VALUES(last_number));

CREATE TABLE IF NOT EXISTS want_alert_seen (
  user_id VARCHAR(8) NOT NULL,
  goods_id VARCHAR(8) NOT NULL,
  want_id VARCHAR(8) NOT NULL,
  notified TINYINT(1) NOT NULL COMMENT '0=开启订阅时已在售，1=已写入到货通知',
  created_at DATETIME NOT NULL,
  PRIMARY KEY (user_id,goods_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='同一用户对同一商品只提醒一次';

CREATE TABLE IF NOT EXISTS goods_upload (
  file_name VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  user_id VARCHAR(8) NOT NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (file_name),
  KEY idx_upload_owner (user_id,created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='上传文件归属，原图保存在文件系统';
