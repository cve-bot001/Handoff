package edu.neusoft.tongchuangji.controller;

import edu.neusoft.tongchuangji.common.ApiResponse;
import edu.neusoft.tongchuangji.common.SessionUtil;
import edu.neusoft.tongchuangji.dto.GoodsCard;
import edu.neusoft.tongchuangji.dto.MeView;
import edu.neusoft.tongchuangji.dto.Requests;
import edu.neusoft.tongchuangji.dto.UserView;
import edu.neusoft.tongchuangji.dto.WantView;
import edu.neusoft.tongchuangji.service.GoodsService;
import edu.neusoft.tongchuangji.service.MeService;
import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api")
public class MeController {

    private final MeService me;
    private final GoodsService goods;

    public MeController(MeService me, GoodsService goods) {
        this.me = me;
        this.goods = goods;
    }

    /** 个人中心首屏聚合 */
    @GetMapping("/me")
    public ApiResponse<MeView> me(HttpSession session) {
        return ApiResponse.ok(me.me(SessionUtil.currentUserId(session)));
    }

    @GetMapping("/me/goods")
    public ApiResponse<GoodsService.CardPage> myGoods(
            @RequestParam(required = false) String status,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size,
            HttpSession session) {
        String uid = SessionUtil.currentUserId(session);
        return ApiResponse.ok(goods.myGoods(uid, status, page, size));
    }

    @GetMapping("/me/favorites")
    public ApiResponse<List<GoodsCard>> favorites(HttpSession session) {
        return ApiResponse.ok(me.favorites(SessionUtil.currentUserId(session)));
    }

    /** 收藏 / 取消收藏：返回切换后的状态，前端不用自己猜 */
    @PostMapping("/me/favorites/{goodsId}")
    public ApiResponse<Map<String, Object>> toggleFavorite(@PathVariable String goodsId, HttpSession session) {
        boolean now = me.toggleFavorite(SessionUtil.currentUserId(session), goodsId);
        return ApiResponse.ok(Map.of("favorited", now));
    }

    @GetMapping("/me/notices")
    public ApiResponse<List<MeView.Notice>> notices(HttpSession session) {
        return ApiResponse.ok(me.notices(SessionUtil.currentUserId(session)));
    }

    @PostMapping("/me/notices/read")
    public ApiResponse<Void> markRead(HttpSession session) {
        me.markNoticesRead(SessionUtil.currentUserId(session));
        return ApiResponse.ok();
    }

    @GetMapping("/me/settings")
    public ApiResponse<MeService.SettingsView> settings(HttpSession session) {
        return ApiResponse.ok(me.settings(SessionUtil.currentUserId(session)));
    }

    @PostMapping("/me/settings")
    public ApiResponse<MeService.SettingsView> updateSettings(@Valid @RequestBody Requests.UpdateSettings req,
                                                              HttpSession session) {
        return ApiResponse.ok(me.updateSettings(SessionUtil.currentUserId(session), req));
    }

    @PostMapping("/me/campus")
    public ApiResponse<UserView> updateCampus(@Valid @RequestBody Requests.UpdateCampus req,
                                              HttpSession session) {
        return ApiResponse.ok(me.updateCampus(SessionUtil.currentUserId(session), req));
    }

    /** 注销：有进行中的订单会被 409 拦住；成功后会清掉会话 */
    @PostMapping("/me/delete")
    public ApiResponse<Void> deleteAccount(HttpSession session) {
        me.deleteAccount(SessionUtil.currentUserId(session));
        session.invalidate();
        return ApiResponse.ok();
    }

    @PostMapping("/me/feedback")
    public ApiResponse<Void> feedback(@Valid @RequestBody Requests.Feedback req, HttpSession session) {
        me.feedback(SessionUtil.currentUserId(session), req);
        return ApiResponse.ok();
    }

    /** 举报提交：只落 report 表留档（管理端本版不做，状态恒为 pending） */
    @PostMapping("/me/reports")
    public ApiResponse<Void> report(@Valid @RequestBody Requests.Report req, HttpSession session) {
        me.report(SessionUtil.currentUserId(session), req);
        return ApiResponse.ok();
    }

    /** 我提交过的举报：让自己能查到「报了没、处理到哪一步」 */
    @GetMapping("/me/reports")
    public ApiResponse<List<MeService.ReportItem>> myReports(HttpSession session) {
        return ApiResponse.ok(me.myReports(SessionUtil.currentUserId(session)));
    }

    /** 信誉分与评价（P17）：未录入与 0 分在返回里是可以区分的两个值 */
    @GetMapping("/me/credit")
    public ApiResponse<MeService.CreditView> credit(HttpSession session) {
        return ApiResponse.ok(me.credit(SessionUtil.currentUserId(session)));
    }

    /** 看别人的信誉页（卖家主页点进去） */
    @GetMapping("/users/{id}/credit")
    public ApiResponse<MeService.CreditView> creditOf(@PathVariable String id) {
        return ApiResponse.ok(me.credit(id));
    }

    /** 求购广场：访客也能看（S01），所以取「有就有、没有就算 null」，不强制登录 */
    @GetMapping("/wants")
    public ApiResponse<List<WantView>> wants(HttpSession session) {
        return ApiResponse.ok(me.wants(SessionUtil.currentUserIdOrNull(session)));
    }

    /** 发布求购：需要登录 + 已认证（BR01），与发布商品同一条门槛 */
    @PostMapping("/wants")
    public ApiResponse<WantView> createWant(@Valid @RequestBody Requests.PublishWant req,
                                            HttpSession session) {
        return ApiResponse.ok(me.createWant(SessionUtil.currentUserId(session), req));
    }

    @PutMapping("/wants/{id}/status")
    public ApiResponse<Void> changeWantStatus(@PathVariable String id,
                                               @Valid @RequestBody Requests.WantStatus req,
                                               HttpSession session) {
        me.changeWantStatus(SessionUtil.currentUserId(session), id, req.open());
        return ApiResponse.ok();
    }

    /** 编辑自己的求购：仅发布者、进行中 */
    @PutMapping("/wants/{id}")
    public ApiResponse<WantView> updateWant(@PathVariable String id,
                                            @Valid @RequestBody Requests.PublishWant req,
                                            HttpSession session) {
        return ApiResponse.ok(me.updateWant(SessionUtil.currentUserId(session), id, req));
    }

    /** 关闭自己的求购：仅发布者 */
    @PostMapping("/wants/{id}/close")
    public ApiResponse<WantView> closeWant(@PathVariable String id, HttpSession session) {
        return ApiResponse.ok(me.closeWant(SessionUtil.currentUserId(session), id));
    }
}
