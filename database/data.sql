-- ============================================================
-- 同窗集 · 校园二手交易平台 —— 初始化数据（种子）
-- 与《同窗集-页面设计详情/mock/_seed.json》同源，保证「底图 ↔ 数据」对得上。
-- 演示账号统一密码：123456（PBKDF2-SHA256 / 120000 轮）
--   U01 林晚 13812340000   ← 当前演示用户
--   U02 周奕 13912342210
--   U03 苏若 13712345531
--   U04 陈屿 15112348802
--   U05 何澈 13612340000
--   U06 江野 13512343367
-- 四个「坑」的载体（不要顺手抹平）：
--   U04.reputation = NULL（未录入 ≠ 0） ｜ U05.reputation = 0（真实的 0）
--   G15.price = 0（0 元赠送要显示 0）    ｜ O06 是他人/已取消单据的对照
-- ============================================================

USE tongchuangji;
SET NAMES utf8mb4;

-- ------------------------------------------------------------
-- 用户
-- ------------------------------------------------------------
INSERT INTO `users`
(`id`,`nickname`,`campus`,`verify_status`,`reputation`,`level_label`,`phone`,`joined`,`password_hash`,`grade`,`major`,`student_no`,`online`,`created_at`)
VALUES
('U01','林晚','东校区','verified',78,'信用良好','13812340000','2026-09-27',
 'pbkdf2$120000$TOvrCL+bc2Ut3uKc/cV9RA==$pCyOhOQVBH5hi/EmdTXqMR4+5p6zxOJd+94YeGSkyMo=',
 '2024 级','软件工程','24068240132',0,'2026-09-27 10:12:00'),
('U02','周奕','东校区','verified',92,'信用优秀','13912342210','2025-09-02',
 'pbkdf2$120000$h9YR3ixYxPkL8l27nrSvmw==$v/8sSqYA9gVbzmM/wXdVQL7Fscta4TKZf3+sqHOK1po=',
 '2023 级','计算机科学与技术','23061440118',1,'2025-09-02 09:30:00'),
('U03','苏若','东校区','verified',68,'信用良好','13712345531','2026-09-30',
 'pbkdf2$120000$/t66sQ5w8ITeqbLzKUtFHQ==$Ke7FsoUed1cuUQ0CRbpWvl4WMaBQhljhVaK7gSfENiA=',
 '2024 级','数字媒体技术','24070840226',0,'2026-09-30 15:48:00'),
('U04','陈屿','西校区','notVerified',NULL,'新同学','15112348802','2026-10-10',
 'pbkdf2$120000$kbaA2B34uCnfWhksoNrfFA==$AlNwn9CxidVuzgdj6g5CR8DPgqsOGtG7R+nvZGOlZnM=',
 NULL,NULL,NULL,1,'2026-10-10 20:05:00'),
('U05','何澈','东校区','verified',0,'信用待观察','13612340000','2026-09-08',
 'pbkdf2$120000$+eYRao6C9EgeAI0AunySiw==$/jtGfeX4+2PBU+KJMuQPxmQiunzLByg4j5rEncVcS3w=',
 '2024 级','电子商务','24050940311',0,'2026-09-08 11:22:00'),
('U06','江野','东校区','verified',85,'信用优秀','13512343367','2025-09-15',
 'pbkdf2$120000$O4ZCxXlcZUvZwVsz674UEA==$vrVLxxCZR2WwYUTTkyJAXQ3yhyYshaYvsyeeMWAW8cw=',
 '2023 级','软件工程','23068240105',0,'2025-09-15 08:40:00');

-- ------------------------------------------------------------
-- 分类 / 标签 / 专属字段
-- ------------------------------------------------------------
INSERT INTO `category` (`id`,`name`,`sort`) VALUES
('CAT-BOOK','教材',1),('CAT-DORM','宿舍大件',2),('CAT-DIGI','同校数码',3);

INSERT INTO `category_tag` (`cat_id`,`tag`,`sort`) VALUES
('CAT-BOOK','高数',1),('CAT-BOOK','英语',2),('CAT-BOOK','专业课',3),('CAT-BOOK','考研',4),
('CAT-DORM','床品',1),('CAT-DORM','收纳',2),('CAT-DORM','小家电',3),('CAT-DORM','骑行',4),
('CAT-DIGI','手机',1),('CAT-DIGI','平板',2),('CAT-DIGI','耳机',3),('CAT-DIGI','电脑配件',4);

INSERT INTO `category_field` (`cat_id`,`field_key`,`field_label`,`field_type`,`options`,`sort`) VALUES
('CAT-BOOK','isbn','ISBN','text',NULL,1),
('CAT-BOOK','course_name','课程名','text',NULL,2),
('CAT-BOOK','teacher_name','任课教师','text',NULL,3),
('CAT-BOOK','has_notes','含笔记','select','是,否',4),
('CAT-DORM','size','尺寸','text',NULL,1),
('CAT-DORM','building','楼栋','text',NULL,2),
('CAT-DORM','floor','楼层','text',NULL,3),
('CAT-DIGI','model','型号','text',NULL,1),
('CAT-DIGI','condition','成色','select','全新,95 新,9 新,8 新,7 新及以下',2),
('CAT-DIGI','repaired','维修过','select','是,否',3);

-- ------------------------------------------------------------
-- 商品
-- ------------------------------------------------------------
