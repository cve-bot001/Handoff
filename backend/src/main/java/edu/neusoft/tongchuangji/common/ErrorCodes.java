package edu.neusoft.tongchuangji.common;

import org.springframework.http.HttpStatus;

/**
 * 业务码登记表（只登记，不做逻辑）。
 *
 * 命名规则：前三位 = HTTP 状态码，后两位 = 场景序号。
 * 这样前端看到 40301 就知道「是权限问题」，不用去猜。
 */
public final class ErrorCodes {

    private ErrorCodes() {
    }

    // ---- 参数与校验 ----
    public static final int PARAM_INVALID = 40000;

    // ---- 身份 ----
    public static final int NOT_LOGIN = 40100;
    public static final int BAD_CREDENTIAL = 40101; // 手机号或密码不对
    public static final int LOGIN_LOCKED = 40108;   // 失败次数过多，临时锁定（HTTP 429）
    // 40102—40107（验证码系列）已随验证码登录（原 S02）整体移除（cave 2026-10-19）

    // ---- 权限 ----
    public static final int NOT_OWNER = 40300;      // 不是这件商品/订单的主人
    public static final int NOT_VERIFIED = 40301;   // 未完成学生认证
    public static final int NOT_PARTICIPANT = 40302; // 不是这笔会话/订单的参与方
    public static final int NOT_ADMIN = 40303;      // 不是内置管理员（BR16）
    public static final int ACCOUNT_BANNED = 40304; // 账号已被封禁（BR17）

    // ---- 资源 ----
    public static final int NOT_FOUND = 40400;

    // ---- 状态冲突 ----
    public static final int STATE_CONFLICT = 40900;
    public static final int BARGAIN_LIMIT = 40901;  // 议价轮次用完
    public static final int CONCURRENT_MODIFIED = 40902; // 并发修改

    // ---- 支付（模拟）----
    public static final int PAY_FAILED = 40200;

    // ---- 限流 ----
    public static final int RATE_LIMITED = 42900;   // 请求过于频繁（HTTP 429）

    // ---- 服务器 ----
    public static final int SERVER_ERROR = 50000;

    public static HttpStatus statusOf(int code) {
        return HttpStatus.valueOf(code / 100);
    }
}
