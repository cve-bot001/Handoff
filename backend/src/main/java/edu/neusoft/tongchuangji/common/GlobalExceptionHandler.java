package edu.neusoft.tongchuangji.common;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.validation.FieldError;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 全局异常处理。
 *
 * 目标：无论哪一层抛错，前端拿到的都是同一种结构 {code, message, data}，
 * 并且「校验失败」要把具体字段点名出来（手册与需求里都强调：不要只说一句「操作失败」）。
 */
@RestControllerAdvice
public class GlobalExceptionHandler {

    @ExceptionHandler(BizException.class)
    public ResponseEntity<ApiResponse<Object>> handleBiz(BizException e) {
        return ResponseEntity.status(e.getStatus())
                .body(ApiResponse.fail(e.getCode(), e.getMessage(), e.getDetail()));
    }

    /** @Valid 校验失败：按「字段 → 提示」收集，便于前端逐项标红 */
    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ApiResponse<Object>> handleInvalid(MethodArgumentNotValidException e) {
        Map<String, String> fields = new LinkedHashMap<>();
        for (FieldError fe : e.getBindingResult().getFieldErrors()) {
            fields.putIfAbsent(fe.getField(), fe.getDefaultMessage());
        }
        String first = fields.values().stream().findFirst().orElse("请检查填写内容");
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(ApiResponse.fail(40001, first, fields));
    }

    @ExceptionHandler(org.springframework.web.servlet.resource.NoResourceFoundException.class)
    public ResponseEntity<ApiResponse<Object>> handleNoResource(org.springframework.web.servlet.resource.NoResourceFoundException e) {
        // 静态资源不存在（最常见是 favicon）是 404，不是服务器故障。
        // 不加这条它会落进下面的兜底分支，回 500 还在日志里刷一整页堆栈，把真问题淹掉。
        return ResponseEntity.status(HttpStatus.NOT_FOUND)
                .body(ApiResponse.fail(40400, "资源不存在：" + e.getResourcePath(), null));
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ApiResponse<Object>> handleOther(Exception e) {
        // 未预料的错误：对外只说「服务器开小差了」，细节留在服务端日志里
        org.slf4j.LoggerFactory.getLogger(GlobalExceptionHandler.class)
                .error("未处理异常", e);
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                .body(ApiResponse.fail(50000, "服务器开小差了，请稍后再试", null));
    }
}
