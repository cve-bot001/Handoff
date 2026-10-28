package edu.neusoft.tongchuangji.common;

import org.springframework.http.HttpStatus;

/**
 * 业务异常。
 *
 * 带上 HTTP 状态码，是为了让「越权」「未登录」「状态冲突」在协议层面就被区分开，
 * 而不是所有错误都回一个 200 + 一句「操作失败」。
 */
public class BizException extends RuntimeException {

    private final int code;
    private final HttpStatus status;
    private final Object detail;

    public BizException(int code, String message, HttpStatus status, Object detail) {
        super(message);
        this.code = code;
        this.status = status;
        this.detail = detail;
    }

    public BizException(int code, String message, HttpStatus status) {
        this(code, message, status, null);
    }

    // ---------- 常用快捷构造 ----------

    public static BizException badRequest(String message) {
        return new BizException(40000, message, HttpStatus.BAD_REQUEST);
    }

    /** 参数校验失败：把「具体是哪几项不对」放进 detail，前端可以逐项点名 */
    public static BizException invalid(String message, Object detail) {
        return new BizException(40001, message, HttpStatus.BAD_REQUEST, detail);
    }

    public static BizException unauthorized() {
        return new BizException(40100, "还没登录，请先登录", HttpStatus.UNAUTHORIZED);
    }

    public static BizException forbidden(String message) {
        return new BizException(40300, message, HttpStatus.FORBIDDEN);
    }

    public static BizException notFound(String message) {
        return new BizException(40400, message, HttpStatus.NOT_FOUND);
    }

    public static BizException conflict(String message) {
        return new BizException(40900, message, HttpStatus.CONFLICT);
    }

    public int getCode() {
        return code;
    }

    public HttpStatus getStatus() {
        return status;
    }

    public Object getDetail() {
        return detail;
    }
}
