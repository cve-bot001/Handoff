#!/usr/bin/env bash
# ============================================================
# 同窗集服务端构建入口（本机专用）
#
# 为什么需要这个脚本：本机没有全局 mvn，用的是 IDEA 自带的 Maven；
# 且 JAVA_HOME 必须写成 Windows 风格路径，.cmd 才认。
#
# 用法：
#   bash tools/mvn.sh compile
#   bash tools/mvn.sh spring-boot:run
#   bash tools/mvn.sh clean package -DskipTests
# ============================================================
export PATH="/usr/bin:/bin:/d/.workbuddy/binaries/PortableGit/versions/1.2.0/usr/bin:/c/Windows/System32:$PATH"
export JAVA_HOME='D:\IDEA\IntelliJ IDEA 2024.3.5\jbr'

MVN="/d/IDEA/IntelliJ IDEA 2024.3.5/plugins/maven/lib/maven3/bin/mvn.cmd"
SETTINGS="D:\maven\settings.xml"
POM="D:\Document\班级\作业\javaweb\第三周\同窗集-校园二手交易平台\系统实现\server\pom.xml"

exec "$MVN" -s "$SETTINGS" -Dmaven.artifact.threads=16 -f "$POM" "$@"
