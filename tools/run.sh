#!/usr/bin/env bash
# ============================================================
# 启动同窗集服务端（含前端页面托管）
#
# 为什么必须显式写 --server.port：
# 本机环境里存在 SERVER__PORT=64674 这个变量。Spring Boot 的宽松绑定
# 会把它当成 server.port，且「环境变量 > application.yml」，
# 于是应用会去抢 64674（那是别的东西在用的端口），启动直接失败。
# 命令行参数优先级最高，用它盖掉。
#
# 用法： bash tools/run.sh [端口，默认 8080]
# ============================================================
PORT="${1:-8080}"

export PATH="/usr/bin:/bin:/d/.workbuddy/binaries/PortableGit/versions/1.2.0/usr/bin:/c/Windows/System32:$PATH"
export JAVA_HOME='D:\IDEA\IntelliJ IDEA 2024.3.5\jbr'

MVN="/d/IDEA/IntelliJ IDEA 2024.3.5/plugins/maven/lib/maven3/bin/mvn.cmd"
SETTINGS="D:\maven\settings.xml"
SERVER_DIR="D:\Document\班级\作业\javaweb\第三周\同窗集-校园二手交易平台\系统实现\server"

cd "$SERVER_DIR" || exit 1
# 工作目录是 backend/，所以 application.yml 里的 file:../frontend/ 正好指向 系统实现/web
exec "$MVN" -s "$SETTINGS" -B spring-boot:run \
  "-Dspring-boot.run.arguments=--server.port=$PORT"
