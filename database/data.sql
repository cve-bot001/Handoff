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

-- 内置管理员（BR16）：不走普通注册流程，不由前端声明；手机号 13000000000 / 密码 123456
INSERT INTO `users`
(`id`,`nickname`,`campus`,`verify_status`,`reputation`,`level_label`,`phone`,`joined`,`password_hash`,`grade`,`major`,`student_no`,`online`,`created_at`,`role`)
VALUES
('A01','管理员','东校区','verified',NULL,'内置管理员','13000000000','2026-09-01',
 'pbkdf2$120000$TOvrCL+bc2Ut3uKc/cV9RA==$pCyOhOQVBH5hi/EmdTXqMR4+5p6zxOJd+94YeGSkyMo=',
 NULL,NULL,NULL,0,'2026-09-01 08:00:00','admin');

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
INSERT INTO `goods`
(`id`,`title`,`cat_id`,`tag`,`price`,`seller_id`,`status`,`cover`,`views`,`asks`,`description`,`photo_left`,`off_shelf_at`,`created_at`)
VALUES
('G01','同济高数第七版 上下册','CAT-BOOK','高数',35.00,'U02','onSale','book_stack',128,4,
 '上下册都在，书页干净，少量铅笔痕迹可以擦。',NULL,NULL,'2026-10-06 09:12:00'),
('G02','考研英语真题 2020—2025（黄皮书）','CAT-BOOK','考研',48.00,'U02','soldOut','book_stack',96,6,
 '近六年真题全，解析册无划线。',NULL,NULL,'2026-10-04 16:40:00'),
('G03','小米台灯 Pro（宿舍护眼）','CAT-DORM','小家电',59.00,'U03','reserved','lamp',74,3,
 '已有人预订，勿拍。可留意同款。',NULL,NULL,'2026-10-07 11:05:00'),
('G04','iPad 第 9 代 64G 深空灰','CAT-DIGI','平板',1180.00,'U02','reserved','tablet',312,9,
 '自用一年，无磕碰，电池健康 89%，带原装充电头。',NULL,NULL,'2026-10-05 14:22:00'),
('G05','宿舍折叠收纳箱 三件套','CAT-DORM','收纳',25.00,'U04','onSale','box',31,1,
 '用了一学期，无破损，毕业清仓。',NULL,NULL,'2026-10-10 21:18:00'),
('G06','捷安特通勤自行车 26 寸','CAT-DORM','骑行',320.00,'U02','soldOut','bike',205,14,
 '已售出，感谢关注。',NULL,NULL,'2026-09-28 10:00:00'),
('G07','森海塞尔 IE100 PRO 入耳式','CAT-DIGI','耳机',260.00,'U03','reserved','earphone',88,2,
 '线材无氧化，附原装耳塞套。',NULL,NULL,'2026-10-08 19:30:00'),
('G08','大学英语四级真题（含解析）','CAT-BOOK','英语',18.00,'U01','reserved','book_stack',42,1,
 '自己考完啦，笔记都在书上。',NULL,NULL,'2026-10-09 13:05:00'),
('G09','ThinkPad 65W 电源适配器（圆口）','CAT-DIGI','电脑配件',85.00,'U01','needPhoto','plug',27,0,
 '还没来得及拍照，补图倒计时中。',72,NULL,DATE_SUB(NOW(), INTERVAL 3 HOUR)),
('G11','迷你半自动洗衣机 3kg','CAT-DORM','小家电',199.00,'U01','offShelf','washer',63,5,
 '已下架（曾下架，可重新上架）。',NULL,'2026-10-08 09:00:00','2026-09-25 15:40:00'),
('G12','索尼 WH-1000XM4 头戴降噪','CAT-DIGI','耳机',899.00,'U02','reserved','headphone',401,21,
 '降噪一代神机，耳罩皮面完好。',NULL,NULL,'2026-10-03 20:15:00'),
('G13','折叠小桌板（床上电脑桌）','CAT-DORM','收纳',45.00,'U03','offShelf','box',57,2,
 '已下架，收藏里保留为失效项。',NULL,'2026-10-02 10:30:00','2026-09-20 09:00:00'),
('G15','大学物理实验报告册（空白）','CAT-BOOK','专业课',0.00,'U03','onSale','book_stack',0,0,
 '0 元赠送——「真实的 0 要显示成 0」的载体。',NULL,NULL,'2026-10-11 17:50:00');

-- 待审核商品（P20 待办台演示样本）：由风控规则打回人工审核，不在商品流里出现
INSERT INTO `goods`
(`id`,`title`,`cat_id`,`tag`,`price`,`seller_id`,`status`,`cover`,`views`,`asks`,`description`,`photo_left`,`off_shelf_at`,`audit_note`,`created_at`)
VALUES
('G16','高数期末论文代写 包过','CAT-BOOK','专业课',60.00,'U03','pendingReview','book_stack',0,0,
 '专业团队代写，保证包过，先付定金。',NULL,NULL,'风控命中：违规关键词「代写」「包过」',DATE_SUB(NOW(), INTERVAL 26 MINUTE)),
('G17','iPhone 15 Pro 256G 急出','CAT-DIGI','手机',9.90,'U02','pendingReview','tablet',0,0,
 '急用钱，苹果手机低价出，先到先得。',NULL,NULL,'风控命中：价格显著低于同类商品',DATE_SUB(NOW(), INTERVAL 12 MINUTE));
UPDATE `goods` SET `images`='["/img/goods/g04-1.jpg", "/img/goods/g04-2.jpg"]' WHERE `id`='G17';


-- ------------------------------------------------------------
-- 商品实拍图（2026-11-15 补：用真实照片替换符号占位）
--   每件 2 张，第一张作封面；路径相对站点根，前端 <img> 直接用。
--   G09 故意留空：它是「待补图 72 小时」的演示样本（BR07）。
-- ------------------------------------------------------------
UPDATE `goods` SET `images`='["/img/goods/g01-1.jpg", "/img/goods/g01-2.jpg"]' WHERE `id`='G01';
UPDATE `goods` SET `images`='["/img/goods/g02-1.jpg", "/img/goods/g02-2.jpg"]' WHERE `id`='G02';
UPDATE `goods` SET `images`='["/img/goods/g03-1.jpg", "/img/goods/g03-2.jpg"]' WHERE `id`='G03';
UPDATE `goods` SET `images`='["/img/goods/g04-1.jpg", "/img/goods/g04-2.jpg"]' WHERE `id`='G04';
UPDATE `goods` SET `images`='["/img/goods/g05-1.jpg", "/img/goods/g05-2.jpg"]' WHERE `id`='G05';
UPDATE `goods` SET `images`='["/img/goods/g06-1.jpg", "/img/goods/g06-2.jpg"]' WHERE `id`='G06';
UPDATE `goods` SET `images`='["/img/goods/g07-1.jpg", "/img/goods/g07-2.jpg"]' WHERE `id`='G07';
UPDATE `goods` SET `images`='["/img/goods/g08-1.jpg", "/img/goods/g08-2.jpg"]' WHERE `id`='G08';
UPDATE `goods` SET `images`='["/img/goods/g11-1.jpg", "/img/goods/g11-2.jpg"]' WHERE `id`='G11';
UPDATE `goods` SET `images`='["/img/goods/g12-1.jpg", "/img/goods/g12-2.jpg"]' WHERE `id`='G12';
UPDATE `goods` SET `images`='["/img/goods/g13-1.jpg", "/img/goods/g13-2.jpg"]' WHERE `id`='G13';
UPDATE `goods` SET `images`='["/img/goods/g15-1.jpg", "/img/goods/g15-2.jpg"]' WHERE `id`='G15';

INSERT INTO `goods_spec` (`goods_id`,`field_key`,`field_label`,`field_value`,`sort`) VALUES
('G01','isbn','ISBN','978-7-04-039661-4',1),
('G01','course_name','课程名','高等数学 A（上）',2),
('G01','teacher_name','任课教师','李国强',3),
('G01','has_notes','含笔记','是',4),
('G02','isbn','ISBN','978-7-5193-0660-2',1),
('G02','course_name','课程名','考研英语一',2),
('G02','has_notes','含笔记','否',4),
('G03','size','尺寸','16 × 16 × 42 cm',1),
('G03','building','楼栋','六号楼',2),
('G03','floor','楼层','5 层',3),
('G04','model','型号','A2602 / iPad 9',1),
('G04','condition','成色','95 新',2),
('G04','repaired','维修过','否',3),
('G05','size','尺寸','45 × 35 × 30 cm ×3',1),
('G05','building','楼栋','三号楼',2),
('G05','floor','楼层','3 层',3),
('G06','size','尺寸','26 寸 / 车架 M',1),
('G06','building','楼栋','二号楼',2),
('G06','floor','楼层','1 层',3),
('G07','model','型号','IE100 PRO Clear',1),
('G07','condition','成色','9 新',2),
('G07','repaired','维修过','否',3),
('G08','isbn','ISBN','978-7-5193-0211-6',1),
('G08','course_name','课程名','大学英语',2),
('G08','has_notes','含笔记','是',4),
('G09','model','型号','ADLX65NCC3A',1),
('G09','condition','成色','9 新',2),
('G09','repaired','维修过','否',3),
('G11','size','尺寸','52 × 50 × 78 cm',1),
('G11','building','楼栋','六号楼',2),
('G11','floor','楼层','5 层',3),
('G12','model','型号','WH-1000XM4 / 黑',1),
('G12','condition','成色','9 新',2),
('G12','repaired','维修过','否',3),
('G13','size','尺寸','60 × 40 × 28 cm',1),
('G13','building','楼栋','四号楼',2),
('G13','floor','楼层','2 层',3),
('G15','isbn','ISBN','978-7-04-050000-0',1),
('G15','course_name','课程名','大学物理实验',2),
('G15','has_notes','含笔记','否',4);

-- ------------------------------------------------------------
-- 订单
--   O01 待付款（去收银台）  O02 待面交·已托管  O03 卖方未确认（单方确认）
--   O04 已完成（且已评价）  O05 U01 是卖方  O06 已取消（BR10 超时自动取消）
-- ------------------------------------------------------------
-- O01 是「待付款」演示单：时间必须相对 NOW()，否则会被订单超时任务当成过期单取消
-- （app.order.pay-timeout-minutes 默认 30 分钟）
INSERT INTO `orders`
(`id`,`goods_id`,`buyer_id`,`seller_id`,`status`,`amount`,`meet_place`,`meet_at`,`buyer_ok`,`seller_ok`,`escrowed`,`contact_phone`,`reviewed`,`cancel_reason`,`pay_request_no`,`pay_method`,`paid_at`,`refunded_at`,`settled_at`,`created_at`)
VALUES
('O01','G04','U01','U02','pendingPay',1180.00,'图书馆一楼大厅',DATE_ADD(NOW(), INTERVAL 2 HOUR),0,0,0,NULL,0,NULL,NULL,NULL,NULL,NULL,NULL,DATE_SUB(NOW(), INTERVAL 4 MINUTE)),
('O02','G12','U01','U02','pendingMeet',899.00,'三食堂门口',DATE_ADD(NOW(), INTERVAL 3 HOUR),0,0,1,'13912342210',0,NULL,'PAY202610121007000001','wechat','2026-10-12 10:07:00',NULL,NULL,'2026-10-12 10:05:00'),
('O03','G07','U01','U03','pendingReceive',260.00,'体育馆东门',DATE_ADD(NOW(), INTERVAL 5 HOUR),1,0,1,'13712345531',0,NULL,'PAY202610100925000002','alipay','2026-10-10 09:25:00',NULL,NULL,'2026-10-10 09:20:00'),
('O04','G02','U01','U02','done',48.00,'图书馆一楼大厅','2026-10-05 17:00:00',1,1,1,'13912342210',1,NULL,'PAY202610051405000003','campus','2026-10-05 14:05:00',NULL,'2026-10-05 14:20:00','2026-10-05 14:00:00'),
('O05','G08','U05','U01','pendingMeet',18.00,'六号楼楼下',DATE_ADD(NOW(), INTERVAL 4 HOUR),0,0,1,'18612347745',0,NULL,'PAY202610120935000004','wechat','2026-10-12 09:35:00',NULL,NULL,'2026-10-12 09:30:00'),
('O06','G15','U01','U03','canceled',0.00,'图书馆一楼大厅','2026-10-08 19:00:00',0,0,0,NULL,0,'超过约定面交时间 24 小时双方均未确认，系统自动取消 · 订单未支付，无需退款',NULL,NULL,NULL,NULL,NULL,'2026-10-08 11:00:00');
-- 订单超时未支付自动取消的种子修正见上：O01 的 created_at 用 NOW() 相对时间，避免被定时任务误杀
UPDATE `orders` SET `created_at`=DATE_SUB(NOW(), INTERVAL 4 MINUTE) WHERE `id`='O01';

-- 与种子订单对应的模拟支付流水（已支付订单各一条；O04 已结算，O01/O06 未支付故无流水）
INSERT INTO `payment` (`id`,`order_id`,`buyer_id`,`method`,`amount`,`status`,`fail_reason`,`created_at`,`paid_at`,`refunded_at`,`settled_at`) VALUES
('PAY202610121007000001','O02','U01','wechat',899.00,'success',NULL,'2026-10-12 10:06:56','2026-10-12 10:07:00',NULL,NULL),
('PAY202610100925000002','O03','U01','alipay',260.00,'success',NULL,'2026-10-10 09:24:56','2026-10-10 09:25:00',NULL,NULL),
('PAY202610051405000003','O04','U01','campus',48.00,'settled',NULL,'2026-10-05 14:04:56','2026-10-05 14:05:00',NULL,'2026-10-05 14:20:00'),
('PAY202610120935000004','O05','U05','wechat',18.00,'success',NULL,'2026-10-12 09:34:56','2026-10-12 09:35:00',NULL,NULL);

-- ------------------------------------------------------------
-- 会话与消息
--   V01 未读 3 条：卖方连着三轮议价没看  ｜ V03 是求购话题（无商品）
-- ------------------------------------------------------------
INSERT INTO `conversation` (`id`,`user_a`,`user_b`,`goods_id`,`want_title`,`created_at`) VALUES
('V01','U01','U02','G04',NULL,'2026-10-12 13:52:00'),
('V02','U01','U03','G07',NULL,'2026-10-10 18:55:00'),
('V03','U01','U04',NULL,'求购：概率论与数理统计（浙大四版）','2026-10-12 12:40:00');
UPDATE `conversation` SET want_id='W01' WHERE id='V03';

INSERT INTO `message` (`conv_id`,`from_id`,`type`,`text`,`price`,`round`,`state`,`read_flag`,`created_at`) VALUES
('V01','U02','text','同学你好，iPad 还在的，95 新，原装盒和充电头都在',NULL,NULL,NULL,1,'2026-10-12 13:52:00'),
('V01','U02','text','你可以先看看，有问题随时问',NULL,NULL,NULL,1,'2026-10-12 13:52:30'),
('V01','U01','text','你好！能便宜点吗？1000 当面交现结',NULL,NULL,NULL,1,'2026-10-12 13:58:00'),
('V01','U02','bargain','1000 收不了，最低 1050',1050.00,1,'rejected',0,'2026-10-12 14:02:00'),
('V01','U01','text','1040？我再让一步',NULL,NULL,NULL,1,'2026-10-12 14:06:00'),
('V01','U02','bargain','1060 吧，真的到底了',1060.00,2,'rejected',0,'2026-10-12 14:10:00'),
('V01','U01','text','那 1055，成了我现在就下单',NULL,NULL,NULL,1,'2026-10-12 14:15:00'),
('V01','U02','bargain','行，1055，这轮定下来',1055.00,3,'pending',0,'2026-10-12 14:20:00'),
('V02','U03','text','耳机今晚面交可以吗？',NULL,NULL,NULL,1,'2026-10-10 18:55:00'),
('V02','U01','text','好，收到',NULL,NULL,NULL,1,'2026-10-10 19:30:00'),
('V03','U04','text','我有一本，八成新，可以 20 出',NULL,NULL,NULL,0,'2026-10-12 12:40:00');

-- ------------------------------------------------------------
-- 通知（U01）
-- ------------------------------------------------------------
INSERT INTO `notification` (`id`,`user_id`,`text`,`read_flag`,`created_at`) VALUES
('N01','U01','订单 O02 资金已托管（模拟），请按约定时间面交',0,'2026-10-12 10:07:00'),
('N02','U01','买家「何澈」已确认收到 G08，等待你确认',0,'2026-10-11 21:15:00'),
('N03','U01','你的学生认证已通过，现在可以发布与私聊了',1,'2026-09-28 09:20:00');

-- ------------------------------------------------------------
-- 收藏（U01）：含两条失效项（已售出 / 已下架）——失效不物理删除
-- ------------------------------------------------------------
INSERT INTO `favorite` (`user_id`,`goods_id`,`created_at`) VALUES
('U01','G01','2026-10-07 20:10:00'),
('U01','G03','2026-10-08 12:30:00'),
('U01','G06','2026-09-29 09:15:00'),
('U01','G13','2026-10-01 18:05:00');

-- ------------------------------------------------------------
-- 信誉流水（U01）——「最近明细」，不必等于总分（文档已注明）
-- ------------------------------------------------------------
INSERT INTO `credit_ledger` (`user_id`,`item`,`delta`,`at_label`) VALUES
('U01','完成交易（订单 O04）',2,'2026-10-05 17:12:00'),
('U01','获得好评',2,'2026-10-11 19:30:00'),
('U01','完成交易',2,'2026-10-03 10:20:00'),
('U01','初始信誉分',60,'2026-09-29 09:00:00');

-- ------------------------------------------------------------
-- 评价
-- ------------------------------------------------------------
INSERT INTO `review` (`target_user_id`,`from_user_id`,`stars`,`text`,`created_at`) VALUES
('U02','U01',5,'书很干净，人也好说话，约在图书馆很准时','2026-10-05 17:40:00'),
('U02','U03',5,'包装仔细，还送了书签','2026-10-02 15:10:00'),
('U02','U06',5,'很靠谱，推荐','2026-09-30 20:25:00'),
('U03','U01',4,'沟通顺畅，东西和描述一致','2026-10-10 19:50:00');

-- ------------------------------------------------------------
-- 求购（不做自动匹配，Q05）
-- ------------------------------------------------------------
INSERT INTO `want` (`id`,`title`,`range_min`,`range_max`,`by_user_id`,`responders`,`is_open`,`created_at`) VALUES
('W01','求购：概率论与数理统计（浙大四版）',15.00,25.00,'U04',3,1,'2026-10-11 10:20:00'),
('W02','求购：桌面显示器支架（单臂）',40.00,80.00,'U03',0,1,'2026-10-11 16:45:00'),
('W03','求购：自行车 U 型锁',10.00,30.00,'U05',5,0,'2026-10-06 09:30:00');

UPDATE id_sequence SET last_number=(SELECT MAX(CAST(SUBSTRING(id,2) AS UNSIGNED)) FROM want) WHERE prefix='W';
UPDATE id_sequence SET last_number=(SELECT MAX(CAST(SUBSTRING(id,2) AS UNSIGNED)) FROM conversation) WHERE prefix='V';

-- ------------------------------------------------------------
-- 举报种子（P20 / P21 管理端演示）
--   R02 + R03 同指 G04：待办台合并为一条并显示被举报次数（S44）
--   R01 指 G01（无进行中订单，可直接演示「下架商品」）
--   R04 指用户 U03（演示「警告 / 封禁」）
-- ------------------------------------------------------------
INSERT INTO `report` (`id`,`reporter_id`,`target_type`,`target_id`,`reason`,`detail`,`status`,`created_at`) VALUES
('R01','U01','goods','G01','fake','描述写着上下册齐全，但卖家只肯当面给上册，怀疑货不对板','pending',DATE_SUB(NOW(), INTERVAL 42 MINUTE)),
('R02','U05','goods','G04','offsitePay','卖家在私聊里让我加微信转账，不走平台托管','pending',DATE_SUB(NOW(), INTERVAL 31 MINUTE)),
('R03','U06','goods','G04','fake','描述说无磕碰，实拍图边框有明显磕痕','pending',DATE_SUB(NOW(), INTERVAL 9 MINUTE)),
('R04','U01','user','U03','harassment','在聊天中多次辱骂，拒绝正常沟通','pending',DATE_SUB(NOW(), INTERVAL 18 MINUTE));

UPDATE id_sequence SET last_number=(SELECT MAX(CAST(SUBSTRING(id,2) AS UNSIGNED)) FROM orders) WHERE prefix='O';
UPDATE id_sequence SET last_number=(SELECT MAX(CAST(SUBSTRING(id,2) AS UNSIGNED)) FROM goods) WHERE prefix='G';
UPDATE id_sequence SET last_number=(SELECT COALESCE(MAX(CAST(SUBSTRING(id,2) AS UNSIGNED)),0) FROM notification) WHERE prefix='N';
