package edu.neusoft.tongchuangji.controller;

import edu.neusoft.tongchuangji.common.ApiResponse;
import edu.neusoft.tongchuangji.common.SessionUtil;
import edu.neusoft.tongchuangji.dto.Requests;
import edu.neusoft.tongchuangji.service.AdminService;
import edu.neusoft.tongchuangji.service.AuditService;
import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * 管理端接口（P20—P22）。
 *
 * 身份只认会话里的用户 id，再由 AdminService.requireAdmin 查库确认 role='admin'：
 * 普通用户/访客打这些接口一律 403/401，且响应体不带任何业务数据（BR11 / BR16）。
 */
@RestController
@RequestMapping("/api/admin")
public class AdminController {

    private final AdminService admin;
    private final AuditService audit;

    public AdminController(AdminService admin, AuditService audit) {
        this.admin = admin;
        this.audit = audit;
    }

    /** P20 待办台：待审核商品 + 待处理举报（按对象合并、带被举报次数） */
    @GetMapping("/todos")
    public ApiResponse<AdminService.Todos> todos(HttpSession session) {
        return ApiResponse.ok(admin.todos(SessionUtil.currentUserId(session)));
    }

    /** P20 审核商品：通过 / 驳回（驳回必须有原因） */
    @PostMapping("/goods/{id}/review")
    public ApiResponse<Void> reviewGoods(@PathVariable String id,
                                         @Valid @RequestBody Requests.ReviewGoods req,
                                         HttpSession session) {
        admin.reviewGoods(SessionUtil.currentUserId(session), id, req);
        return ApiResponse.ok();
    }

    /** P21 举报详情（含同对象全部举报、被举报对象快照、累计被举报次数、已处置结果） */
    @GetMapping("/reports/{id}")
    public ApiResponse<AdminService.ReportDetail> reportDetail(@PathVariable String id, HttpSession session) {
        return ApiResponse.ok(admin.reportDetail(SessionUtil.currentUserId(session), id));
    }

    /** P21 处置举报：仅驳回 / 下架商品 / 警告用户 / 封禁用户（并发时 409） */
    @PostMapping("/reports/{id}/handle")
    public ApiResponse<Void> handleReport(@PathVariable String id,
                                          @Valid @RequestBody Requests.HandleReport req,
                                          HttpSession session) {
        admin.handleReport(SessionUtil.currentUserId(session), id, req);
        return ApiResponse.ok();
    }

    /** P22 用户列表：q（昵称/学号/手机号后四位）+ status（all/verified/notVerified/banned） */
    @GetMapping("/users")
    public ApiResponse<List<AdminService.AdminUser>> users(
            @RequestParam(required = false) String q,
            @RequestParam(required = false) String status,
            HttpSession session) {
        return ApiResponse.ok(admin.listUsers(SessionUtil.currentUserId(session), q, status));
    }

    /** P22 用户详情侧栏：认证信息、信誉、商品数、举报记录、进行中订单数（仅数量） */
    @GetMapping("/users/{id}")
    public ApiResponse<AdminService.AdminUserDetail> userDetail(@PathVariable String id, HttpSession session) {
        return ApiResponse.ok(admin.userDetail(SessionUtil.currentUserId(session), id));
    }

    /** P22 封禁（手输昵称确认；有进行中订单 → 409 BR17） */
    @PostMapping("/users/{id}/ban")
    public ApiResponse<AdminService.AdminUserDetail> ban(@PathVariable String id,
                                                         @Valid @RequestBody Requests.BanUser req,
                                                         HttpSession session) {
        return ApiResponse.ok(admin.banUser(SessionUtil.currentUserId(session), id, req));
    }

    /** P22 解禁（商品不自动恢复，需用户自行重新上架） */
    @PostMapping("/users/{id}/unban")
    public ApiResponse<AdminService.AdminUserDetail> unban(@PathVariable String id, HttpSession session) {
        return ApiResponse.ok(admin.unbanUser(SessionUtil.currentUserId(session), id));
    }

    /** P23 操作审计日志：仅管理员；按操作人/路径过滤，分页倒序 */
    @GetMapping("/audits")
    public ApiResponse<AuditService.AuditPage> audits(
            @RequestParam(required = false) String actor,
            @RequestParam(required = false) String path,
            @RequestParam(required = false, defaultValue = "1") int page,
            @RequestParam(required = false, defaultValue = "20") int size,
            HttpSession session) {
        admin.requireAdmin(SessionUtil.currentUserId(session));
        return ApiResponse.ok(audit.list(actor, path, page, size));
    }
}
