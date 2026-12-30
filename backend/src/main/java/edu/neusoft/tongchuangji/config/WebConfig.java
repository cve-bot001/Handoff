package edu.neusoft.tongchuangji.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/**
 * 拦截 /api/**，只把「身份入口」这几条摘出去。
 *
 * 访客能读的接口（商品流、详情、卖家主页、求购广场）不再写在这里 ——
 * 它们由 AuthInterceptor 按「GET + 白名单前缀」判断，这样写操作不会被顺手放行。
 * 详见 AuthInterceptor 的类注释。
 */
@Configuration
public class WebConfig implements WebMvcConfigurer {

    private final AuthInterceptor authInterceptor;
    private final RateLimitInterceptor rateLimitInterceptor;
    private final AuditInterceptor auditInterceptor;

    @Value("${app.session-user-key}")
    private String sessionKey;

    public WebConfig(AuthInterceptor authInterceptor, RateLimitInterceptor rateLimitInterceptor,
                     AuditInterceptor auditInterceptor) {
        this.authInterceptor = authInterceptor;
        this.rateLimitInterceptor = rateLimitInterceptor;
        this.auditInterceptor = auditInterceptor;
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(authInterceptor)
                .addPathPatterns("/api/**")
                .excludePathPatterns(
                        "/api/auth/login",
                        "/api/auth/register",
                        "/api/auth/logout"
                );
        // 限流排在鉴权之后：拿到 request 里的 uid，按「人」而不是按 IP 计数更公平
        registry.addInterceptor(rateLimitInterceptor)
                .addPathPatterns("/api/**");
        // 审计排在最后：afterCompletion 里能拿到已确定的 uid 与响应状态码
        registry.addInterceptor(auditInterceptor)
                .addPathPatterns("/api/**");
    }

    /** 供 Controller 统一读取会话键名 */
    public String sessionKey() {
        return sessionKey;
    }

    /**
     * 商品图静态托管：/uploads/** → 工作目录下的 uploads/（即 server/uploads/）。
     * 为什么不走 static-locations：那里挂的是 ../web/（前端源码目录），
     * 用户上传的东西不该混进前端目录，也不该被 cache period=0 之外的规则管着。
     */
    @Override
    public void addResourceHandlers(org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry registry) {
        registry.addResourceHandler("/uploads/**")
                .addResourceLocations("file:uploads/");
    }
}
