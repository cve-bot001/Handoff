#!/usr/bin/env bash
# ============================================================
# 建库 / 重置数据
#
# 说明：没有用 Spring Boot 的 spring.sql.init 自动执行，原因是那样每次启动都会重灌，
# 把演示过程中产生的数据（新订单、新消息）冲掉。改成显式执行一次，需要复位时再跑本脚本。
#
# 用法： bash tools/db_init.sh
# ============================================================
export PATH="/usr/bin:/bin:/d/.workbuddy/binaries/PortableGit/versions/1.2.0/usr/bin:/c/Windows/System32:$PATH"

MY="/d/php/phpstudy/phpstudy_pro/Extensions/MySQL5.7.26/bin/mysql.exe"
DBDIR="D:/Document/班级/作业/javaweb/第三周/同窗集-校园二手交易平台/系统实现/db"

[ -x "$MY" ] || { echo "找不到 mysql 客户端：$MY"; exit 1; }

echo "==> 建表"
"$MY" -uroot -proot --default-character-set=utf8mb4 < "$DBDIR/schema.sql" || exit 1

echo "==> 灌种子数据"
"$MY" -uroot -proot --default-character-set=utf8mb4 < "$DBDIR/data.sql" || exit 1

echo "==> 校验"
"$MY" -uroot -proot --default-character-set=utf8mb4 -e "
USE tongchuangji;
SELECT 'users' AS t, COUNT(*) AS c FROM users UNION ALL
SELECT 'goods', COUNT(*) FROM goods UNION ALL
SELECT 'orders', COUNT(*) FROM orders UNION ALL
SELECT 'message', COUNT(*) FROM message UNION ALL
SELECT 'V01未读(应=3)', COUNT(*) FROM message WHERE conv_id='V01' AND from_id<>'U01' AND read_flag=0;
" 2>&1 | grep -v Warning
