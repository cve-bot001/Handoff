package edu.neusoft.tongchuangji.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.util.Map;

/**
 * 请求体集中定义。
 *
 * 校验消息一律写成「用户看得懂的话」，因为 GlobalExceptionHandler 会把它原样返回给前端标红。
 */
public final class Requests {

    private Requests() {
    }

    public record Register(
            @NotBlank(message = "请填手机号")
            @Pattern(regexp = "^1[3-9]\\d{9}$", message = "手机号格式不对（11 位，1 开头）")
            String phone,

            @NotBlank(message = "请填昵称")
            @Size(min = 2, max = 12, message = "昵称 2—12 个字")
            String nickname,

            @NotBlank(message = "请选择校区")
            @Pattern(regexp = "^(东校区|西校区)$", message = "校区只能是东校区或西校区")
            String campus,

            @NotBlank(message = "请设置密码")
            @Size(min = 6, max = 32, message = "密码 6—32 位")
            String password) {
    }

    public record Login(
            @NotBlank(message = "请填手机号")
            String phone,
            @NotBlank(message = "请填密码")
            String password) {
    }

    // SendCode / LoginByCode 已随验证码登录（原 S02）整体移除（cave 2026-10-19）。

    /** 发布商品：payLoad 是分类专属字段的值（键 = category_field.field_key） */
    public record Publish(
            @NotBlank(message = "请填商品标题")
            @Size(min = 4, max = 40, message = "标题 4—40 个字")
            String title,

            @NotBlank(message = "请选择分类")
            String cat,

            @NotBlank(message = "请选择标签")
            String tag,

            @NotNull(message = "请填价格")
            @DecimalMin(value = "0", message = "价格不能是负数（0 元赠送请填 0）")
            @Digits(integer = 8, fraction = 2, message = "价格最多 8 位整数、2 位小数")
            BigDecimal price,

            @NotBlank(message = "请写一句商品描述")
            @Size(min = 5, max = 200, message = "描述 5—200 个字")
            String description,

            String cover,

            /** 实拍图：先调 /api/uploads 拿到 url 再随发布提交；≤3 张，可不传（走 BR07 待补图） */
            java.util.List<String> images,
            @Size(max = 9, message = "每件商品最多 9 处标注")
            java.util.List<@NotNull @Valid PhotoMarker> markers,
            Map<String, String> fields) {
    }

    /**
     * 编辑已发布的商品（P9）。
     * 分类不可改——分类决定专属字段，换分类等于换一张表单；要换分类请下架重发。
     */
    public record EditGoods(
            @NotBlank(message = "请填商品标题")
            @Size(min = 4, max = 40, message = "标题 4—40 个字")
            String title,

            @NotBlank(message = "请选择标签")
            String tag,

            @NotNull(message = "请填价格")
            @DecimalMin(value = "0", message = "价格不能是负数（0 元赠送请填 0）")
            @Digits(integer = 8, fraction = 2, message = "价格最多 8 位整数、2 位小数")
            BigDecimal price,

            @NotBlank(message = "请写一句商品描述")
            @Size(min = 5, max = 200, message = "描述 5—200 个字")
            String description,

            /**
             * null  = 不动图片（编辑文字时不要把图冲掉）
             * []    = 删光图片（回到「待补图」，重新计时 72 小时）
             * 非空  = 覆盖整组图片（仍受 ≤3 张约束）
             */
            java.util.List<String> images,
            @Size(max = 9, message = "每件商品最多 9 处标注")
            java.util.List<@NotNull @Valid PhotoMarker> markers,
            Map<String, String> fields) {
    }

    public record SendMessage(
            @NotBlank(message = "消息不能是空的")
            @Size(max = 300, message = "单条消息最多 300 字")
            String text) {
    }

    public record AddImages(@NotNull @Size(min = 1, max = 3)
                            java.util.List<@NotBlank @Size(max = 255) String> images) {
    }

    public record PhotoMarker(
            @NotBlank @Size(max = 255) String imageUrl,
            @NotNull @Min(0) @Max(10000) Integer x,
            @NotNull @Min(0) @Max(10000) Integer y,
            @NotBlank(message = "请注明瑕疵情况") @Size(max = 80, message = "瑕疵说明最多 80 字") String note) {
    }

    public record Bargain(
            @NotNull(message = "请填你的出价")
            @DecimalMin(value = "0", message = "出价不能是负数")
            @Digits(integer = 8, fraction = 2, message = "出价最多 8 位整数、2 位小数")
            BigDecimal price,
            @Size(max = 8) String goodsId) {
    }

    /** 发起会话：商品详情传 goodsId；求购广场传 wantId。两者至少有一个。 */
    public record OpenChat(String goodsId, String wantId, String wantTitle) {
    }

    public record CreateOrder(
            @NotBlank(message = "缺少商品编号")
            String goodsId,

            @NotBlank(message = "请选择面交地点")
            @Size(max = 40, message = "面交地点最多 40 个字")
            String meetPlace,

            @NotBlank(message = "请选择面交时间")
            @Size(max = 32, message = "面交时间格式不对")
            String meetAt,
            @Min(1) Long offerId) {
    }

    public record Pay(
            @NotBlank(message = "请选择支付方式")
            String method) {
    }

    public record Cancel(String reason) {
    }

    /** 手动搜在售商品时可以附带预算。未填与零分别表示不限和只接受赠送。 */
    public record GoodsFilter(
            @DecimalMin(value = "0", message = "最低价不能为负数")
            @Digits(integer = 8, fraction = 2, message = "最低价最多 8 位整数、2 位小数") BigDecimal minPrice,
            @DecimalMin(value = "0", message = "最高价不能为负数")
            @Digits(integer = 8, fraction = 2, message = "最高价最多 8 位整数、2 位小数") BigDecimal maxPrice,
            Boolean excludeMine) {
    }

    /** 只接收用户确认的公开内容，不传找物时的输入历史。 */
    public record PublishWant(
            @NotBlank(message = "请填求购标题")
            @Size(min = 4, max = 40, message = "标题 4—40 个字")
            String title,

            @Size(max = 200, message = "求购说明最多 200 个字")
            String description,

            @DecimalMin(value = "0", message = "期望价不能是负数")
            @Digits(integer = 8, fraction = 2, message = "期望价最多 8 位整数、2 位小数")
            BigDecimal rangeMin,

            @DecimalMin(value = "0", message = "期望价不能是负数")
            @Digits(integer = 8, fraction = 2, message = "期望价最多 8 位整数、2 位小数")
            BigDecimal rangeMax) {
        public PublishWant {
            title = title == null ? null : title.strip();
            description = description == null || description.isBlank() ? null : description.strip();
        }
    }

    public record WantAlert(@NotNull(message = "请选择提醒状态") Boolean enabled,
                            @NotNull(message = "请刷新求购后重试") @Min(1) Integer revision) {
    }

    public record WantStatus(@NotNull(message = "请选择求购状态") Boolean open) {
    }

    public record Verify(
            @NotBlank(message = "请填学号")
            @Pattern(regexp = "^\\d{8,12}$", message = "学号应为 8—12 位数字")
            String studentNo,
            String grade,
            String major) {
    }

    /** 订单评价：1—5 星，文字可空 */
    public record Review(
            @NotNull(message = "请选择评分")
            @Min(value = 1, message = "评分最低 1 星")
            @Max(value = 5, message = "评分最高 5 星")
            Integer stars,
            @Size(max = 300, message = "评价最多 300 字")
            String text) {
    }

    /** 设置页：字段为 null 表示不改这一项 */
    public record UpdateSettings(Boolean notifyMessage, Boolean notifyOrder,
                                 Boolean notifySystem, String phoneVisibility) {
    }

    public record UpdateCampus(
            @NotBlank(message = "请选择校区")
            @Pattern(regexp = "^(东校区|西校区)$", message = "校区只能是东校区或西校区")
            String campus) {
    }

    public record ChangePassword(
            @NotBlank(message = "请填写当前密码")
            String oldPassword,

            @NotBlank(message = "请填写新密码")
            @Size(min = 6, max = 20, message = "新密码 6—20 位")
            String newPassword) {
    }

    public record Feedback(
            @NotBlank(message = "请写一下遇到的问题")
            @Size(min = 5, max = 300, message = "反馈内容 5—300 字")
            String text) {
    }

    /**
     * 举报（P21 的用户侧入口）：落 report 表待处理，由管理端（P20/P21）处置。
     */
    public record Report(
            @NotBlank(message = "缺少举报对象类型")
            String targetType,

            @NotBlank(message = "缺少举报对象")
            String targetId,

            @NotBlank(message = "请选择举报原因")
            String reason,

            @NotBlank(message = "请说明具体情况")
            @Size(min = 5, max = 300, message = "情况说明 5—300 字")
            String detail) {
    }

    /** 管理端 P20：审核商品（通过 / 驳回；驳回必须给理由） */
    public record ReviewGoods(
            @NotNull(message = "请选择通过或驳回")
            Boolean approve,
            @Size(max = 200, message = "驳回原因最多 200 字")
            String reason) {
    }

    /** 管理端 P21：处置举报（reject / offShelf / warn / ban） */
    public record HandleReport(
            @NotBlank(message = "请选择处置动作")
            String action,
            @Size(max = 300, message = "处置理由最多 300 字")
            String reason,
            String confirmNickname) {
    }

    /** 管理端 P22：封禁用户（必须手输昵称二次确认） */
    public record BanUser(
            @NotBlank(message = "请填写封禁理由")
            @Size(min = 2, max = 200, message = "封禁理由 2—200 字")
            String reason,
            @NotBlank(message = "请输入用户昵称以确认封禁")
            String confirmNickname) {
    }
}
