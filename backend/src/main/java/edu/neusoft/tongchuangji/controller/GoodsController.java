package edu.neusoft.tongchuangji.controller;

import edu.neusoft.tongchuangji.common.ApiResponse;
import edu.neusoft.tongchuangji.common.BizException;
import edu.neusoft.tongchuangji.common.SessionUtil;
import edu.neusoft.tongchuangji.dto.GoodsCard;
import edu.neusoft.tongchuangji.dto.Requests;
import edu.neusoft.tongchuangji.service.GoodsService;
import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/goods")
public class GoodsController {

    private final GoodsService goods;

    public GoodsController(GoodsService goods) {
        this.goods = goods;
    }

    /** 商品流：分类 / 标签 / 关键词 / 状态 / 排序 / 分页，一次请求全支持 */
    @GetMapping
    public ApiResponse<GoodsService.CardPage> list(
            @RequestParam(required = false) String cat,
            @RequestParam(required = false) String tag,
            @RequestParam(required = false, name = "q") String keyword,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String seller,
            @RequestParam(defaultValue = "latest") String sort,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size,
            @Valid @ModelAttribute Requests.GoodsFilter filter,
            HttpSession session) {
        String me = SessionUtil.currentUserIdOrNull(session);
        return ApiResponse.ok(goods.list(cat, tag, keyword, status, seller, sort, page, size, me, filter));
    }

    @GetMapping("/{id}")
    public ApiResponse<GoodsCard.Detail> detail(@PathVariable String id, HttpSession session) {
        return ApiResponse.ok(goods.detail(id, SessionUtil.currentUserIdOrNull(session)));
    }

    /** 发布：未认证会被服务端拒绝（403），不靠前端藏按钮 */
    @PostMapping
    public ApiResponse<GoodsCard.Detail> publish(@Valid @RequestBody Requests.Publish req,
                                                 HttpSession session) {
        String me = SessionUtil.currentUserId(session);
        return ApiResponse.ok(goods.publish(me, req));
    }

    /** 编辑（P9）：分类不可改；有进行中订单会被 409 拒绝；只有发布者本人能改 */
    @PutMapping("/{id}")
    public ApiResponse<GoodsCard.Detail> edit(@PathVariable String id,
                                              @Valid @RequestBody Requests.EditGoods req,
                                              HttpSession session) {
        return ApiResponse.ok(goods.edit(SessionUtil.currentUserId(session), id, req));
    }

    /** 删除（P9）：软删，历史订单与聊天记录仍可用；有进行中订单会被 409 拒绝 */
    @DeleteMapping("/{id}")
    public ApiResponse<java.util.Map<String, Object>> remove(@PathVariable String id, HttpSession session) {
        goods.remove(SessionUtil.currentUserId(session), id);
        return ApiResponse.ok(java.util.Map.of("id", id, "deleted", true));
    }

    /** 上下架 / 已售出 / 恢复在售；只有发布者本人能改 */
    @PostMapping("/{id}/status")
    public ApiResponse<GoodsCard.Detail> changeStatus(@PathVariable String id,
                                                      @RequestBody java.util.Map<String, String> body,
                                                      HttpSession session) {
        String status = body.get("status");
        if (status == null || status.isBlank()) {
            throw BizException.badRequest("缺少 status");
        }
        return ApiResponse.ok(goods.changeStatus(SessionUtil.currentUserId(session), id, status));
    }

    /** 补图（BR07）：「待补图」的商品补到有图就自动回「在售」；只有发布者本人能补 */
    @PostMapping("/{id}/images")
    public ApiResponse<GoodsCard.Detail> addImages(@PathVariable String id,
                                                   @Valid @RequestBody Requests.AddImages body,
                                                   HttpSession session) {
        return ApiResponse.ok(goods.addImages(SessionUtil.currentUserId(session), id, body.images()));
    }
}
