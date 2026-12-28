package edu.neusoft.tongchuangji.controller;

import edu.neusoft.tongchuangji.common.ApiResponse;
import edu.neusoft.tongchuangji.common.SessionUtil;
import edu.neusoft.tongchuangji.dto.Requests;
import edu.neusoft.tongchuangji.dto.UserView;
import edu.neusoft.tongchuangji.service.AuthService;
import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 身份相关。
 *
 * 登录成功后只在会话里放一个用户 id；之后每次请求都由拦截器 + 数据库确定你是谁。
 * 客户端在请求体里写「我是 U01」不会有任何作用。
 */
@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private final AuthService auth;

    public AuthController(AuthService auth) {
        this.auth = auth;
    }

    @PostMapping("/register")
    public ApiResponse<UserView> register(@Valid @RequestBody Requests.Register req, HttpSession session) {
        UserView u = auth.register(req);
        SessionUtil.login(session, u.id());
        return ApiResponse.ok(u);
    }

    @PostMapping("/login")
    public ApiResponse<UserView> login(@Valid @RequestBody Requests.Login req, HttpSession session) {
        UserView u = auth.login(req);
        SessionUtil.login(session, u.id());
        return ApiResponse.ok(u);
    }

    /**
     * 验证码登录（原 S02）已按 cave 2026-10-19 的要求整体移除：
     * 登录只留密码登录与注册（含协议勾选），见 web/js/app.js 的 loginPage。
     */

    @PostMapping("/logout")
    public ApiResponse<Void> logout(HttpSession session) {
        SessionUtil.logout(session);
        return ApiResponse.ok();
    }

    @GetMapping("/me")
    public ApiResponse<UserView> me(HttpSession session) {
        return ApiResponse.ok(auth.view(SessionUtil.currentUserId(session)));
    }

    /** 修改密码（P18 账号安全）：需要已登录，校验当前密码 */
    @PostMapping("/password")
    public ApiResponse<Void> changePassword(@Valid @RequestBody Requests.ChangePassword req, HttpSession session) {
        auth.changePassword(SessionUtil.currentUserId(session), req);
        return ApiResponse.ok();
    }

    /** 学生认证（P02）：认证通过后才能发布与私聊 */
    @PostMapping("/verify")
    public ApiResponse<UserView> verify(@Valid @RequestBody Requests.Verify req, HttpSession session) {
        return ApiResponse.ok(auth.verify(SessionUtil.currentUserId(session), req));
    }
}
