package edu.neusoft.tongchuangji.common;

/**
 * 统一响应体。
 *
 * 约定：HTTP 状态码表达「请求本身的结果」（401 未登录 / 403 越权 / 400 校验失败 / 409 状态冲突 / 402 支付失败），
 * body 里的 code 表达「业务码」，message 一律写成用户能看懂的一句话。
 * data 在失败时也可以带内容（例如校验失败时列出具体是哪几个字段有问题）。
 */
public class ApiResponse<T> {

    private int code;
    private String message;
    private T data;

    public ApiResponse() {
    }

    public ApiResponse(int code, String message, T data) {
        this.code = code;
        this.message = message;
        this.data = data;
    }

    public static <T> ApiResponse<T> ok(T data) {
        return new ApiResponse<>(0, "ok", data);
    }

    public static ApiResponse<Void> ok() {
        return new ApiResponse<>(0, "ok", null);
    }

    public static <T> ApiResponse<T> fail(int code, String message, T data) {
        return new ApiResponse<>(code, message, data);
    }

    public int getCode() {
        return code;
    }

    public void setCode(int code) {
        this.code = code;
    }

    public String getMessage() {
        return message;
    }

    public void setMessage(String message) {
        this.message = message;
    }

    public T getData() {
        return data;
    }

    public void setData(T data) {
        this.data = data;
    }
}
