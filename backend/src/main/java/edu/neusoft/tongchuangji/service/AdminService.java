package edu.neusoft.tongchuangji.service;

import edu.neusoft.tongchuangji.common.BizException;
import edu.neusoft.tongchuangji.common.ErrorCodes;
import edu.neusoft.tongchuangji.common.Fmt;
import edu.neusoft.tongchuangji.common.Labels;
import edu.neusoft.tongchuangji.common.PhoneMask;
import edu.neusoft.tongchuangji.dto.Requests;
import edu.neusoft.tongchuangji.repository.AdminRepository;
import edu.neusoft.tongchuangji.repository.GoodsRepository;
import edu.neusoft.tongchuangji.repository.MeRepository;
import edu.neusoft.tongchuangji.repository.OrderRepository;
import edu.neusoft.tongchuangji.repository.UserRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 管理端（P20 待办台 / P21 举报处置 / P22 用户管理）。
 *
 * 三条口径：
 *  - 内置管理员才可进（BR16）：每个方法第一行都 requireAdmin，普通用户一律 403 且 detail 为空；
 *  - 管理端不展示交易明细（订单金额/聊天记录），举报里涉及的用户只给「档案 + 计数」；
 *  - 封禁有前置条件（BR17）：有进行中订单拒绝封禁；封禁生效时名下商品一并下架；解禁不恢复商品。
 */
@Service
public class AdminService {

    private static final Map<String, String> REPORT_REASONS = Map.of(
            "fake", "虚假描述 / 货不对板",
            "offsitePay", "诱导私下转账",
            "harassment", "骚扰或辱骂",
            "prohibited", "违禁物品",
            "other", "其他");

    private static final Map<String, String> REPORT_STATUS = Map.of(
            "pending", "待处理",
            "handled", "已处理",
            "rejected", "已驳回");

    private static final Map<String, String> ACTIONS = Map.of(
            "reject", "仅驳回举报",
            "offShelf", "下架商品",
            "warn", "警告用户",
            "ban", "封禁用户");

    private final AdminRepository admin;
    private final UserRepository users;
    private final GoodsRepository goods;
    private final OrderRepository orders;
    private final MeRepository me;
    private final com.fasterxml.jackson.databind.ObjectMapper json;

    public AdminService(AdminRepository admin, UserRepository users, GoodsRepository goods,
                        OrderRepository orders, MeRepository me,
                        com.fasterxml.jackson.databind.ObjectMapper json) {
        this.admin = admin;
        this.users = users;
        this.goods = goods;
        this.orders = orders;
        this.me = me;
        this.json = json;
    }

    /** 管理端入口闸门：只认数据库里的 role='admin'（会话里只存用户 id，不存角色，避免被前端伪造） */
    public UserRepository.UserRow requireAdmin(String userId) {
        UserRepository.UserRow u = users.findById(userId).orElse(null);
        if (u == null || !"admin".equals(u.role())) {
            throw new BizException(ErrorCodes.NOT_ADMIN, "无权访问管理端", HttpStatus.FORBIDDEN);
        }
        return u;
    }

    private String nick(String userId) {
        if (userId == null) return "已注销用户";
        return users.findById(userId).map(UserRepository.UserRow::nickname).orElse("已注销用户");
    }

    private List<String> parseImages(String raw) {
        if (raw == null || raw.isBlank()) return List.of();
        try {
            List<String> list = json.readValue(raw,
                    json.getTypeFactory().constructCollectionType(List.class, String.class));
            return list == null ? List.of() : list;
        } catch (Exception e) {
            return List.of();
        }
    }

    // ---------------- P20 待办台 ----------------

    public record PendingGoods(String id, String title, String catName, String priceText, String cover,
                               List<String> images, String sellerId, String sellerName,
                               String createdAt, String auditNote) {
    }

    public record ReportGroup(String reportId, String targetType, String targetId, String targetTitle,
                              String targetSub, String reasonLabel, String detail, String reporterName,
                              String atText, int count) {
    }

    public record Todos(List<PendingGoods> pendingGoods, List<ReportGroup> pendingReports) {
    }

    public Todos todos(String adminId) {
        requireAdmin(adminId);

        List<PendingGoods> pg = admin.pendingGoods().stream()
                .map(g -> new PendingGoods(g.id(), g.title(), g.catName(), Fmt.money(g.price()),
                        g.cover(), parseImages(g.images()), g.sellerId(),
                        g.sellerName() == null ? "已注销用户" : g.sellerName(),
                        Fmt.ago(g.createdAt()), g.auditNote()))
                .toList();

        // 同一对象的多条待处理举报合并成一条，显示被举报次数（S44 异常验收）
        Map<String, List<AdminRepository.ReportRow>> grouped = new LinkedHashMap<>();
        for (AdminRepository.ReportRow r : admin.listReportsByStatus("pending")) {
            String key = r.targetType() + "|" + r.targetId();
            grouped.computeIfAbsent(key, k -> new ArrayList<>()).add(r);
        }
        List<ReportGroup> groups = new ArrayList<>();
        for (List<AdminRepository.ReportRow> rs : grouped.values()) {
            AdminRepository.ReportRow latest = rs.get(0);
            String title;
            String sub;
            if ("goods".equals(latest.targetType())) {
                var g = goods.findById(latest.targetId()).orElse(null);
                title = g == null ? "商品 " + latest.targetId() : g.title();
                sub = g == null ? "商品" : "商品 · 卖家 " + nick(g.sellerId());
            } else if ("order".equals(latest.targetType())) {
                title = "订单 " + latest.targetId();
                sub = "订单举报";
            } else {
                var u = users.findById(latest.targetId()).orElse(null);
                title = u == null ? "用户 " + latest.targetId() : u.nickname();
                sub = u == null ? "用户" : "用户 · " + u.campus();
            }
            groups.add(new ReportGroup(latest.id(), latest.targetType(), latest.targetId(), title, sub,
                    REPORT_REASONS.getOrDefault(latest.reason(), latest.reason()), latest.detail(),
                    nick(latest.reporterId()), Fmt.ago(latest.createdAt()), rs.size()));
        }
        return new Todos(pg, groups);
    }

    /** P20：审核商品（通过 / 驳回）。失败行留在原位由前端重试；这里返回明确原因。 */
    @Transactional
    public void reviewGoods(String adminId, String goodsId, Requests.ReviewGoods req) {
        requireAdmin(adminId);
        GoodsRepository.GoodsRow g = goods.findById(goodsId)
                .orElseThrow(() -> BizException.notFound("这件商品不存在"));
        if (!"pendingReview".equals(g.status())) {
            throw BizException.conflict("这件商品已不在待审核列表（可能已被处理）");
        }
        boolean approve = Boolean.TRUE.equals(req.approve());
        int n;
        if (approve) {
            boolean hasImg = g.images() != null && !g.images().isBlank() && !"[]".equals(g.images().trim());
            n = hasImg ? admin.approveToOnSale(goodsId) : admin.approveToNeedPhoto(goodsId);
            if (n == 0) throw BizException.conflict("这件商品已被其他操作处理，请刷新待办台");
            me.addNotification(g.sellerId(), "你的商品《" + g.title() + "》已通过审核，"
                    + (hasImg ? "已在售" : "请在 72 小时内补实物图（BR07）"));
        } else {
            String reason = req.reason() == null ? "" : req.reason().trim();
            if (reason.length() < 2) {
                throw BizException.invalid("驳回必须填写原因", Map.of("reason", "请填写驳回原因（至少 2 个字）"));
            }
            n = admin.rejectPendingGoods(goodsId, reason);
            if (n == 0) throw BizException.conflict("这件商品已被其他操作处理，请刷新待办台");
            me.addNotification(g.sellerId(), "你的商品《" + g.title() + "》未通过审核：" + reason);
        }
    }

    // ---------------- P21 举报处置 ----------------

    public record ReportBrief(String id, String reporterName, String reasonLabel, String detail,
                              String atText, String statusLabel) {
    }

    public record TargetInfo(String type, String id, String title, String subtitle, String priceText,
                             String cover, List<String> images, String status, String statusLabel,
                             String ownerId, String ownerName, String ownerNickname, boolean ownerBanned,
                             String campus, String verifyLabel, String reputationText,
                             int historyCount, boolean hasActiveOrder, boolean canOffShelf) {
    }

    public record ReportDetail(String id, String reporterName, String atText, String reason,
                               String reasonLabel, String detail, String status, String statusLabel,
                               String action, String actionLabel, String handleNote,
                               String handledByName, String handledAtText,
                               List<ReportBrief> reports, TargetInfo target) {
    }

    private String reputationText(UserRepository.UserRow u) {
        if (u == null) return "—";
        return u.reputation() == null ? "未录入（新同学）" : u.reputation() + " 分 · " + u.levelLabel();
    }

    private TargetInfo buildTarget(String type, String targetId) {
        if ("goods".equals(type)) {
            GoodsRepository.GoodsRow g = goods.findById(targetId).orElse(null);
            if (g == null) {
                return new TargetInfo(type, targetId, "商品 " + targetId, "商品已不存在", "—", null,
                        List.of(), "deleted", "已删除", null, "—", "", false, "", "", "—",
                        admin.countReportsByTarget(type, targetId), false, false);
            }
            UserRepository.UserRow seller = users.findById(g.sellerId()).orElse(null);
            boolean active = goods.hasActiveOrder(targetId);
            boolean canOff = !List.of("soldOut", "deleted").contains(g.status()) && !active;
            return new TargetInfo(type, targetId, g.title(),
                    "商品 · 卖家 " + (seller == null ? "已注销用户" : seller.nickname()),
                    Fmt.money(g.price()), g.cover(), parseImages(g.images()),
                    g.status(), Labels.goodsStatus(g.status()),
                    g.sellerId(), seller == null ? "已注销用户" : seller.nickname(),
                    seller == null ? "" : seller.nickname(), seller != null && seller.banned(),
                    seller == null ? "" : seller.campus(),
                    seller == null ? "" : Labels.verify(seller.verifyStatus()),
                    reputationText(seller), admin.countReportsByTarget(type, targetId),
                    active, canOff);
        }
        if ("user".equals(type)) {
            UserRepository.UserRow u = users.findById(targetId).orElse(null);
            if (u == null) {
                return new TargetInfo(type, targetId, "用户 " + targetId, "用户不存在", "—", null,
                        List.of(), "deleted", "已注销", null, "—", "", false, "", "", "—",
                        admin.countReportsByTarget(type, targetId), false, false);
            }
            boolean active = me.countActiveOrders(u.id()) > 0;
            return new TargetInfo(type, targetId, u.nickname(),
                    "用户 · " + u.campus() + " · " + Labels.verify(u.verifyStatus()),
                    "—", null, List.of(),
                    u.banned() ? "banned" : "normal", u.banned() ? "已封禁" : "正常",
                    u.id(), u.nickname(), u.nickname(), u.banned(),
                    u.campus(), Labels.verify(u.verifyStatus()), reputationText(u),
                    admin.countReportsByTarget(type, targetId), active, false);
        }
        // order：管理员不查看订单金额/明细（BR16），只借它定位卖家，供警告/封禁使用
        OrderRepository.OrderRow o = orders.findById(targetId).orElse(null);
        if (o == null) {
            return new TargetInfo(type, targetId, "订单 " + targetId, "订单举报（管理员不查看订单明细）",
                    "—", null, List.of(), "none", "订单", null, "—", "", false, "", "", "—",
                    admin.countReportsByTarget(type, targetId), false, false);
        }
        UserRepository.UserRow seller = users.findById(o.sellerId()).orElse(null);
        boolean active = me.countActiveOrders(o.sellerId()) > 0;
        return new TargetInfo(type, targetId, "订单 " + targetId,
                "订单举报 · 管理员不查看订单明细（BR16）",
                "—", null, List.of(), "hidden", "不展示",
                o.sellerId(), seller == null ? "已注销用户" : seller.nickname(),
                seller == null ? "" : seller.nickname(), seller != null && seller.banned(),
                seller == null ? "" : seller.campus(),
                seller == null ? "" : Labels.verify(seller.verifyStatus()),
                reputationText(seller), admin.countReportsByTarget(type, targetId),
                active, false);
    }

    public ReportDetail reportDetail(String adminId, String reportId) {
        requireAdmin(adminId);
        AdminRepository.ReportRow r = admin.findReport(reportId)
                .orElseThrow(() -> BizException.notFound("这条举报不存在"));
        List<ReportBrief> briefs = admin.listReportsByTarget(r.targetType(), r.targetId()).stream()
                .map(x -> new ReportBrief(x.id(), nick(x.reporterId()),
                        REPORT_REASONS.getOrDefault(x.reason(), x.reason()), x.detail(),
                        Fmt.full(x.createdAt()), REPORT_STATUS.getOrDefault(x.status(), x.status())))
                .toList();
        String handledByName = r.handledBy() == null ? null : nick(r.handledBy());
        return new ReportDetail(r.id(), nick(r.reporterId()), Fmt.full(r.createdAt()), r.reason(),
                REPORT_REASONS.getOrDefault(r.reason(), r.reason()), r.detail(),
                r.status(), REPORT_STATUS.getOrDefault(r.status(), r.status()),
                r.action(), r.action() == null ? null : ACTIONS.getOrDefault(r.action(), r.action()),
                r.handleNote(), handledByName, Fmt.full(r.handledAt()),
                briefs, buildTarget(r.targetType(), r.targetId()));
    }

    /**
     * 处置举报：reject / offShelf / warn / ban。
     * 并发口径（P21）：先按 id 带 status='pending' 条件更新，更新不到说明已被别人处置 → 409，不重复生效。
     */
    @Transactional
    public void handleReport(String adminId, String reportId, Requests.HandleReport req) {
        requireAdmin(adminId);
        String action = req.action() == null ? "" : req.action().trim();
        if (!ACTIONS.containsKey(action)) {
            throw BizException.badRequest("处置动作只能是：驳回 / 下架商品 / 警告用户 / 封禁用户");
        }
        AdminRepository.ReportRow r = admin.findReport(reportId)
                .orElseThrow(() -> BizException.notFound("这条举报不存在"));
        if (!"pending".equals(r.status())) {
            throw BizException.conflict("该举报已被处置（"
                    + (r.action() == null ? REPORT_STATUS.getOrDefault(r.status(), r.status())
                    : ACTIONS.getOrDefault(r.action(), r.action()))
                    + "），请刷新查看结果");
        }

        String type = r.targetType();
        String targetId = r.targetId();
        String reason = req.reason() == null ? "" : req.reason().trim();
        if (!"reject".equals(action) && reason.length() < 2) {
            throw BizException.invalid("请填写处置理由（至少 2 个字）", Map.of("reason", "请填写处置理由"));
        }
        String note = "reject".equals(action)
                ? (reason.isEmpty() ? "经核实举报不成立" : reason) : reason;

        // 先解析被处置对象 / 责任人
        String ownerId;
        String ownerNickname;
        GoodsRepository.GoodsRow targetGoods = null;
        if ("goods".equals(type)) {
            targetGoods = goods.findById(targetId).orElse(null);
            if (targetGoods == null || "deleted".equals(targetGoods.status())) {
                throw BizException.notFound("被举报的商品已不存在");
            }
            ownerId = targetGoods.sellerId();
            UserRepository.UserRow seller = users.findById(ownerId)
                    .orElseThrow(() -> BizException.notFound("卖家账号不存在"));
            ownerNickname = seller.nickname();
        } else if ("user".equals(type)) {
            UserRepository.UserRow u = users.findById(targetId)
                    .orElseThrow(() -> BizException.notFound("被举报的用户不存在"));
            ownerId = u.id();
            ownerNickname = u.nickname();
        } else {
            OrderRepository.OrderRow o = orders.findById(targetId)
                    .orElseThrow(() -> BizException.notFound("被举报的订单不存在"));
            ownerId = o.sellerId();
            UserRepository.UserRow seller = users.findById(ownerId)
                    .orElseThrow(() -> BizException.notFound("订单卖家账号不存在"));
            ownerNickname = seller.nickname();
        }

        if ("offShelf".equals(action)) {
            if (!"goods".equals(type)) {
                throw BizException.badRequest("只有举报对象是商品时才能「下架商品」");
            }
            if (List.of("soldOut", "deleted").contains(targetGoods.status())) {
                throw BizException.conflict("该商品已是" + Labels.goodsStatus(targetGoods.status()) + "，无法下架");
            }
            if (goods.hasActiveOrder(targetId)) {
                throw BizException.conflict("该商品还有进行中的订单，暂不能下架；请先走订单取消/超时流程");
            }
        } else if ("warn".equals(action) || "ban".equals(action)) {
            UserRepository.UserRow targetUser = users.findById(ownerId).orElse(null);
            if (targetUser == null) {
                throw BizException.notFound("处理对象账号不存在");
            }
            if ("admin".equals(targetUser.role())) {
                throw BizException.badRequest("不能处置平台管理员账号");
            }
            if ("ban".equals(action)) {
                if (targetUser.banned()) {
                    throw BizException.conflict("该用户已被封禁");
                }
                String typed = req.confirmNickname() == null ? "" : req.confirmNickname().trim();
                if (!ownerNickname.equals(typed)) {
                    throw BizException.invalid("昵称不一致，请输入「" + ownerNickname + "」确认封禁",
                            Map.of("confirmNickname", "请输入完整的用户昵称「" + ownerNickname + "」"));
                }
                int active = me.countActiveOrders(ownerId);
                if (active > 0) {
                    // BR17：有进行中订单 → 拒绝封禁，并点名有几笔（detail 给前端展示）
                    throw new BizException(ErrorCodes.STATE_CONFLICT,
                            "该用户还有 " + active + " 笔进行中的订单，无法封禁（BR17）；管理员无权取消订单",
                            HttpStatus.CONFLICT, Map.of("activeOrders", active));
                }
            }
        }

        // 并发闸门：先结案（条件更新），失败说明已被人处置
        String newStatus = "reject".equals(action) ? "rejected" : "handled";
        List<AdminRepository.ReportRow> pendingList = admin.listReportsByTarget(type, targetId).stream()
                .filter(x -> "pending".equals(x.status())).toList();
        int n = admin.resolveReport(reportId, newStatus, action, note, adminId);
        if (n == 0) {
            throw BizException.conflict("该举报已被处置，请刷新查看结果");
        }
        // 同一对象的其他待处理举报一起结案（合并处置）
        admin.resolvePendingByTarget(type, targetId, newStatus, action, note, adminId);

        // 动作落地
        if ("offShelf".equals(action)) {
            int m = admin.adminOffShelfGoods(targetId, note);
            if (m == 0) {
                throw BizException.conflict("商品状态已变化，下架未生效，请刷新重试");
            }
            me.addNotification(ownerId, "你的商品《" + targetGoods.title() + "》因违规被下架：" + note);
        } else if ("warn".equals(action)) {
            me.penalizeReputation(ownerId, -10);
            me.addCredit(ownerId, "违规警告（举报 " + reportId + "）", -10);
            me.addNotification(ownerId, "管理员对你发出警告：" + note + "（信誉分 -10）");
        } else if ("ban".equals(action)) {
            int m = admin.banUser(ownerId, adminId, note);
            if (m == 0) {
                throw BizException.conflict("该用户已被封禁，请刷新查看结果");
            }
            admin.offShelfAllGoods(ownerId);
            me.addNotification(ownerId, "你的账号已被封禁：" + note);
        }

        // 通知所有举报人处置结果（S45）
        String resultText = ACTIONS.getOrDefault(action, action) + "：" + note;
        java.util.Set<String> notified = new java.util.HashSet<>();
        for (AdminRepository.ReportRow x : pendingList) {
            String reporter = x.reporterId();
            if (!notified.add(reporter)) continue;
            if ("reject".equals(action)) {
                me.addNotification(reporter, "你提交的举报 " + x.id() + " 经核实不成立，已驳回：" + note);
            } else {
                me.addNotification(reporter, "你提交的举报 " + x.id() + " 已处理——" + resultText);
            }
        }
    }

    // ---------------- P22 用户管理 ----------------

    public record AdminUser(String id, String nickname, String campus, String verify, String verifyLabel,
                            String studentNoMasked, String phoneMasked, Integer reputation, String level,
                            boolean banned, String banReason, String bannedAtText, String bannedByName,
                            String joined, int goodsCount, int reportCount, int activeOrders) {
    }

    public record AdminReportBrief(String id, String targetType, String targetId, String targetLabel,
                                   String reasonLabel, String statusLabel, String atText) {
    }

    public record AdminUserDetail(AdminUser user, String studentNo, List<AdminReportBrief> recentReports) {
    }

    private static String maskStudentNo(String no) {
        if (no == null || no.isBlank()) return "—";
        if (no.length() <= 6) return no.charAt(0) + "****";
        return no.substring(0, 4) + "****" + no.substring(no.length() - 3);
    }

    private AdminUser toAdminUser(AdminRepository.UserAdminRow r) {
        return new AdminUser(r.id(), r.nickname(), r.campus(), r.verifyStatus(),
                Labels.verify(r.verifyStatus()), maskStudentNo(r.studentNo()),
                PhoneMask.mask(r.phone()), r.reputation(), r.levelLabel(),
                r.banned(), r.banned() ? r.banReason() : null,
                r.bannedAt() == null ? null : Fmt.full(r.bannedAt()),
                r.bannedBy() == null || r.bannedBy().isBlank() ? null : nick(r.bannedBy()),
                r.joined() == null ? "" : r.joined().toString(),
                r.goodsCount(), r.reportCount(), r.activeOrders());
    }

    public List<AdminUser> listUsers(String adminId, String q, String status) {
        requireAdmin(adminId);
        String st = (status == null || status.isBlank()) ? "all" : status;
        if (!List.of("all", "verified", "notVerified", "banned").contains(st)) {
            throw BizException.badRequest("用户筛选只能是：全部 / 已认证 / 未认证 / 已封禁");
        }
        return admin.queryUsers(q, st, null).stream().map(this::toAdminUser).toList();
    }

    public AdminUserDetail userDetail(String adminId, String userId) {
        requireAdmin(adminId);
        AdminRepository.UserAdminRow row = admin.queryUsers(null, "all", userId).stream()
                .findFirst().orElse(null);
        if (row == null) {
            throw BizException.notFound("用户不存在");
        }
        List<AdminReportBrief> recent = admin.recentReportsAgainst(userId, 3).stream()
                .map(r -> {
                    String label;
                    if ("goods".equals(r.targetType())) {
                        label = goods.findById(r.targetId()).map(GoodsRepository.GoodsRow::title)
                                .orElse("商品 " + r.targetId());
                    } else if ("user".equals(r.targetType())) {
                        label = nick(r.targetId());
                    } else {
                        label = "订单 " + r.targetId();
                    }
                    return new AdminReportBrief(r.id(), r.targetType(), r.targetId(), label,
                            REPORT_REASONS.getOrDefault(r.reason(), r.reason()),
                            REPORT_STATUS.getOrDefault(r.status(), r.status()),
                            Fmt.full(r.createdAt()));
                })
                .toList();
        return new AdminUserDetail(toAdminUser(row), row.studentNo(), recent);
    }

    /**
     * P22 封禁：必须手输昵称确认；有进行中订单直接 409 并给出笔数（BR17）；
     * 成功后名下在售商品一并下架。解禁不自动恢复商品。
     */
    @Transactional
    public AdminUserDetail banUser(String adminId, String userId, Requests.BanUser req) {
        requireAdmin(adminId);
        UserRepository.UserRow target = users.findById(userId)
                .orElseThrow(() -> BizException.notFound("用户不存在"));
        if ("admin".equals(target.role())) {
            throw BizException.badRequest("不能封禁平台管理员账号");
        }
        if (target.banned()) {
            throw BizException.conflict("该用户已被封禁");
        }
        if (!target.nickname().equals(req.confirmNickname().trim())) {
            throw BizException.invalid("昵称不一致，请输入「" + target.nickname() + "」确认封禁",
                    Map.of("confirmNickname", "请输入完整的用户昵称「" + target.nickname() + "」"));
        }
        int active = me.countActiveOrders(userId);
        if (active > 0) {
            throw new BizException(ErrorCodes.STATE_CONFLICT,
                    "该用户还有 " + active + " 笔进行中的订单，无法封禁（BR17）；管理员无权取消订单",
                    HttpStatus.CONFLICT, Map.of("activeOrders", active));
        }
        int n = admin.banUser(userId, adminId, req.reason().trim());
        if (n == 0) {
            throw BizException.conflict("该用户已被封禁，请刷新查看结果");
        }
        admin.offShelfAllGoods(userId);
        me.addNotification(userId, "你的账号已被封禁：" + req.reason().trim() + "。如有异议可联系管理员。");
        return userDetail(adminId, userId);
    }

    @Transactional
    public AdminUserDetail unbanUser(String adminId, String userId) {
        requireAdmin(adminId);
        UserRepository.UserRow target = users.findById(userId)
                .orElseThrow(() -> BizException.notFound("用户不存在"));
        if ("admin".equals(target.role())) {
            throw BizException.badRequest("不能操作平台管理员账号");
        }
        if (!target.banned()) {
            throw BizException.conflict("该用户当前未被封禁");
        }
        int n = admin.unbanUser(userId);
        if (n == 0) {
            throw BizException.conflict("该用户已被解禁，请刷新查看结果");
        }
        me.addNotification(userId, "你的账号已解除封禁，名下商品需自行重新上架。");
        return userDetail(adminId, userId);
    }
}
