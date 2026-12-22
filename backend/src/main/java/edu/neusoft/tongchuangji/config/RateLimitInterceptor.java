package edu.neusoft.tongchuangji.config;

import edu.neusoft.tongchuangji.common.BizException;
import edu.neusoft.tongchuangji.common.ErrorCodes;
import edu.neusoft.tongchuangji.service.RateLimiter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;

/**
 * 接口限流拦截器。
 *
 * 分级：
 *  - 登录/注册：按 IP 限最严（撞库要挡在门外）；
 *  - 其余写操作：按「用户」限（登录用户用 uid，未登录用 IP）；
 *  - 只读：宽松上限（商品流刷新再快也不该被误伤）。
 *
 * 注意：注册顺序必须排在 AuthInterceptor 之后 —— 这样限流能拿到
 * AuthInterceptor 写进 request 的 uid，按人而不是按 IP 计数。
 */
@Component
public class RateLimitInterceptor implements HandlerInterceptor {

    private final RateLimiter limiter;

    @Value("${app.rate-limit.login-max:10}")
    private int loginMax;

    @Value("${app.rate-limit.write-max:30}")
    private int writeMax;

    @Value("${app.rate-limit.read-max:120}")
    private int readMax;

    public RateLimitInterceptor(RateLimiter limiter) {
        this.limiter = limiter;
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        String path = request.getRequestURI();
        String method = request.getMethod();

        String dimension;
        int max;
        String identity;
        if ("/api/auth/login".equals(path) || "/api/auth/register".equals(path)) {
            dimension = "login";
            max = loginMax;
            identity = clientIp(request);
        } else if ("POST".equals(method) || "PUT".equals(method)
                || "DELETE".equals(method) || "PATCH".equals(method)) {
            dimension = "write";
            max = writeMax;
            Object uid = request.getAttribute(AuthInterceptor.ATTR_UID);
            identity = uid == null ? "ip:" + clientIp(request) : "u:" + uid;
        } else {
            dimension = "read";
            max = readMax;
            identity = clientIp(request);
        }

        if (!limiter.allow(dimension, identity, max)) {
            throw new BizException(ErrorCodes.RATE_LIMITED,
                    "操作太频繁了，请稍后再试（" + dimension + " 限流 " + max + "/分钟）",
                    HttpStatus.TOO_MANY_REQUESTS);
        }
        return true;
    }

    private String clientIp(HttpServletRequest request) {
        String forwarded = request.getHeader("X-Forwarded-For");
        if (forwarded != null && !forwarded.isBlank()) {
            return forwarded.split(",")[0].trim();
        }
        String real = request.getHeader("X-Real-IP");
        if (real != null && !real.isBlank()) {
            return real.trim();
        }
        return request.getRemoteAddr();
    }
}
