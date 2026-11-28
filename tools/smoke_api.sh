#!/usr/bin/env bash
# ============================================================
# 后端接口冒烟：按「登录 → 浏览 → 详情 → 聊天 → 下单 → 支付 → 个人中心」主流程走一遍
# 输出写到 /d/maven/_smoke_api.log（UTF-8，便于阅读）
# 用法： bash tools/smoke_api.sh [端口]
# ============================================================
export PATH="/usr/bin:/bin:/d/.workbuddy/binaries/PortableGit/versions/1.2.0/usr/bin:/c/Windows/System32:$PATH"

BASE="http://localhost:${1:-8080}"
# 注意：本机 curl.exe 是 Windows 原生程序，只认 D:/... 形式的路径；
# 而 bash 的重定向要 /d/... 形式。两种写法各管一段，别混用（混用会静默失败）。
CWIN="D:/maven/_cookies.txt"
BODY_WIN="D:/maven/_body.json"
BODY_SH="/d/maven/_body.json"
OUT=/d/maven/_smoke_api.log
PY="D:/conda_env/python3.10/python.exe"

rm -f "$CWIN" "$BODY_SH"; : > "$OUT"

say() { printf '\n===== %s =====\n' "$1" >> "$OUT"; }

# 通用请求：method path [json-body]
req() {
  local m="$1" p="$2" b="${3:-}"
  if [ -n "$b" ]; then
    curl -s -w "\n[HTTP %{http_code}]" -X "$m" "$BASE$p" \
      -H "Content-Type: application/json; charset=utf-8" --data-binary "$b" \
      -b "$CWIN" -c "$CWIN" >> "$OUT"
  else
    curl -s -w "\n[HTTP %{http_code}]" -X "$m" "$BASE$p" -b "$CWIN" -c "$CWIN" >> "$OUT"
  fi
  echo >> "$OUT"
}

# 用 python 生成 UTF-8 的 JSON 文件，避免命令行中文编码问题
mkjson() { "$PY" -c "import json,sys,io; io.open(sys.argv[1],'w',encoding='utf-8').write(json.dumps(json.loads(sys.argv[2]),ensure_ascii=False))" "$BODY_WIN" "$1"; }

say "1. 健康检查（免登录）"
req GET /api/health

say "2. 未登录访问 /api/auth/me（期望 401）"
req GET /api/auth/me

say "3. 登录（U01 林晚 / 13812340000）"
req POST /api/auth/login '{"phone":"13812340000","password":"123456"}'

say "4. 登录后再取 me（含信誉 78、四类统计）"
req GET /api/auth/me

say "5. 错密码登录（期望 401）"
req POST /api/auth/login '{"phone":"13812340000","password":"wrong"}'

say "6. 商品流 第 1 页前 3 条"
req GET "/api/goods?size=3&sort=latest"

say "7. 分类过滤：教材"
req GET "/api/goods?cat=CAT-BOOK&size=3"

say "8. 搜索：iPad"
req GET "/api/goods?q=iPad"

say "9. 商品详情 G15（0 元赠送，价格必须显示 0）"
req GET /api/goods/G15

say "10. 商品详情 G09（待补图态，photoLeft=0）"
req GET /api/goods/G09

say "11. 会话列表（V01 应有 3 条未读）"
req GET /api/conversations

say "12. 读 V01 消息（并标记已读）"
req GET /api/conversations/V01/messages

say "13. 再取一次会话列表（未读应归零）"
req GET /api/conversations

say "14. 发一条消息到 V01"
mkjson '{"text":"在的，今晚图书馆可以面交吗？"}'
req POST /api/conversations/V01/messages "$(cat $BODY_SH)"

say "15. 越权：读别人的会话 V99（期望 404）"
req GET /api/conversations/V99/messages

say "16. 我的订单（all）"
req GET /api/orders

say "17. 订单详情 O01（待付款）"
req GET /api/orders/O01

say "18. 模拟支付失败（method=mock_fail，期望 HTTP 402 + 请求号）"
req POST /api/orders/O01/pay '{"method":"mock_fail"}'

say "19. 模拟支付成功（method=wallet）"
req POST /api/orders/O01/pay '{"method":"wallet"}'

say "20. 重复支付（期望 409 冲突）"
req POST /api/orders/O01/pay '{"method":"wallet"}'

say "21. 支付后的 O01（状态应为待面交 + 资金托管 + 可见联系方式）"
req GET /api/orders/O01

say "22. 个人中心聚合"
req GET /api/me

say "23. 信誉分与评价（未录入/0 分可区分）"
req GET /api/me/credit

say "24. 求购广场"
req GET /api/wants

say "25. 我的收藏（含失效项）"
req GET /api/me/favorites

say "26. 发布商品（缺字段，期望 400 且逐项指出）"
req POST /api/goods '{"title":"x","cat":"CAT-BOOK","tag":"高数","price":10}'

say "27. 发布商品（正常）"
mkjson '{"title":"线性代数辅导讲义（含笔记）","cat":"CAT-BOOK","tag":"专业课","price":22,"description":"书况很好，笔记全，期末复习够用。","fields":{"isbn":"978-7-04-000000-1","course_name":"线性代数","has_notes":"是"}}'
req POST /api/goods "$(cat $BODY_SH)"

say "28. 议价：给 G04 开一个会话并连发 4 次（第 4 次应被 3 轮上限挡住）"
mkjson '{"goodsId":"G04"}'
req POST /api/conversations/open "$(cat $BODY_SH)"

printf '冒烟完成，结果见 %s\n' "$OUT"
