-- 仅供已有数据库升级，先选中项目库。全新安装直接使用 schema.sql 即可。
SET NAMES utf8mb4;
CREATE TABLE IF NOT EXISTS id_sequence (
  prefix CHAR(1) PRIMARY KEY,
  last_number INT UNSIGNED NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='求购与会话编号';
INSERT INTO id_sequence SELECT 'W', COALESCE(MAX(CAST(SUBSTRING(id,2) AS UNSIGNED)),0) FROM want
  ON DUPLICATE KEY UPDATE last_number=GREATEST(last_number, VALUES(last_number));
INSERT INTO id_sequence SELECT 'V', COALESCE(MAX(CAST(SUBSTRING(id,2) AS UNSIGNED)),0) FROM conversation
  ON DUPLICATE KEY UPDATE last_number=GREATEST(last_number, VALUES(last_number));

-- MySQL 5.7 不支持 ADD COLUMN IF NOT EXISTS，逐项核对以便中断后重跑。
SET @ddl = IF(EXISTS(SELECT 1 FROM information_schema.columns
    WHERE table_schema=DATABASE() AND table_name='want' AND column_name='description'),
    'SELECT 1', 'ALTER TABLE want ADD COLUMN description VARCHAR(200) NULL AFTER title');
PREPARE ddl FROM @ddl;
EXECUTE ddl;
DEALLOCATE PREPARE ddl;

SET @ddl = IF(EXISTS(SELECT 1 FROM information_schema.columns
    WHERE table_schema=DATABASE() AND table_name='conversation' AND column_name='want_id'),
    'SELECT 1', 'ALTER TABLE conversation ADD COLUMN want_id VARCHAR(8) NULL AFTER goods_id');
PREPARE ddl FROM @ddl;
EXECUTE ddl;
DEALLOCATE PREPARE ddl;

-- 旧会话只有标题。仅回填标题和参与人能唯一确定的记录，避免同名求购串话。
UPDATE conversation c JOIN (
  SELECT old.id AS cid, MIN(w.id) AS wid
  FROM conversation old JOIN want w ON BINARY old.want_title=BINARY w.title
      AND w.by_user_id IN (old.user_a, old.user_b)
  LEFT JOIN conversation other ON other.id<>old.id AND other.goods_id IS NULL
      AND other.user_a=old.user_a AND other.user_b=old.user_b
      AND BINARY other.want_title=BINARY old.want_title
  WHERE old.goods_id IS NULL AND old.want_id IS NULL AND other.id IS NULL
  GROUP BY old.id HAVING COUNT(*)=1
) m ON c.id=m.cid
LEFT JOIN conversation existing ON existing.want_id=m.wid AND existing.user_a=c.user_a AND existing.user_b=c.user_b
SET c.want_id=m.wid WHERE existing.id IS NULL AND c.want_id IS NULL;

SET @ddl = IF(EXISTS(SELECT 1 FROM information_schema.statistics
    WHERE table_schema=DATABASE() AND table_name='conversation' AND index_name='uk_conv_want_pair'),
    'SELECT 1', 'ALTER TABLE conversation ADD UNIQUE KEY uk_conv_want_pair (want_id,user_a,user_b)');
PREPARE ddl FROM @ddl;
EXECUTE ddl;
DEALLOCATE PREPARE ddl;
