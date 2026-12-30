package edu.neusoft.tongchuangji.service;

import edu.neusoft.tongchuangji.common.BizException;
import edu.neusoft.tongchuangji.common.Fmt;
import edu.neusoft.tongchuangji.dto.GoodsCard;
import edu.neusoft.tongchuangji.dto.MeView;
import edu.neusoft.tongchuangji.dto.Requests;
import edu.neusoft.tongchuangji.dto.UserView;
import edu.neusoft.tongchuangji.dto.WantView;
import edu.neusoft.tongchuangji.repository.GoodsRepository;
import edu.neusoft.tongchuangji.repository.MeRepository;
import edu.neusoft.tongchuangji.repository.OrderRepository;
import edu.neusoft.tongchuangji.repository.UserRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Service
public class MeService {

    private final MeRepository me;
    private final UserRepository users;
    private final GoodsRepository goods;
    private final AuthService auth;
    private final GoodsService goodsService;
    private final ChatService chat;
    private final OrderRepository orders;

    public MeService(MeRepository me, UserRepository users, GoodsRepository goods,
                     AuthService auth, GoodsService goodsService, ChatService chat,
                     OrderRepository orders) {
        this.me = me;
        this.users = users;
        this.goods = goods;
        this.auth = auth;
        this.goodsService = goodsService;
        this.chat = chat;
        this.orders = orders;
    }

    /** 个人中心首屏：一次把用户、四个数字、通知都取回来 */
    public MeView me(String userId) {
        UserView user = auth.view(userId);
        List<MeView.Notice> notices = me.listNotifications(userId).stream()
                .map(n -> new MeView.Notice(n.id(), n.text(), n.readFlag(), Fmt.ago(n.createdAt())))
                .toList();
        return new MeView(user, user.stats(), notices,
                me.countUnreadNotifications(userId), chat.unreadTotal(userId));
    }

    public List<MeView.Notice> notices(String userId) {
        return me.listNotifications(userId).stream()
                .map(n -> new MeView.Notice(n.id(), n.text(), n.readFlag(), Fmt.ago(n.createdAt())))
                .toList();
    }

    @Transactional
    public void markNoticesRead(String userId) {
        me.markNotificationsRead(userId);
    }

    // ---------------- 收藏 ----------------

    public List<GoodsCard> favorites(String userId) {
        List<String> ids = me.listFavorites(userId).stream()
                .map(MeRepository.FavoriteRow::goodsId).toList();
        if (ids.isEmpty()) {
            return List.of();
        }
        List<GoodsRepository.GoodsRow> rows = new ArrayList<>();
        for (String id : ids) {
            goods.findById(id).ifPresent(rows::add);
        }
        // 保留收藏时的顺序（最近的在前），而不是库里的默认顺序
        Map<String, GoodsCard> byId = new LinkedHashMap<>();
        goodsService.cardsOf(rows, userId).forEach(c -> byId.put(c.id(), c));
        return ids.stream().map(byId::get).filter(java.util.Objects::nonNull).toList();
    }

    @Transactional
    public boolean toggleFavorite(String userId, String goodsId) {
        goods.findById(goodsId).orElseThrow(() -> BizException.notFound("这件商品不在了"));
        if (me.isFavorite(userId, goodsId)) {
            me.removeFavorite(userId, goodsId);
            return false;
        }
        me.addFavorite(userId, goodsId);
        return true;
    }

    // ---------------- 设置 / 校区 / 注销 / 反馈 ----------------

    public record SettingsView(boolean notifyMessage, boolean notifyOrder, boolean notifySystem,
                               String phoneVisibility, String phoneVisibilityLabel,
                               String campus, boolean verified, int activeOrders) {
    }

    private static final List<String> VISIBILITY = List.of("deal", "campus", "none");

    private static String visibilityLabel(String v) {
        return "campus".equals(v) ? "仅认证同校可见"
                : "none".equals(v) ? "不公开" : "交易达成后可见";
    }

    public SettingsView settings(String userId) {
        UserRepository.UserRow u = users.findById(userId).orElseThrow(BizException::unauthorized);
        MeRepository.UserSettings s = me.settings(userId);
        return new SettingsView(s.notifyMessage(), s.notifyOrder(), s.notifySystem(),
                s.phoneVisibility(), visibilityLabel(s.phoneVisibility()),
                u.campus(), "verified".equals(u.verifyStatus()), me.countActiveOrders(userId));
    }

    @Transactional
    public SettingsView updateSettings(String userId, Requests.UpdateSettings req) {
        users.findById(userId).orElseThrow(BizException::unauthorized);
        String vis = req.phoneVisibility();
        if (vis != null && VISIBILITY.indexOf(vis) < 0) {
            throw BizException.badRequest("手机号可见范围只能是：交易达成后可见 / 仅认证同校可见 / 不公开");
        }
        me.updateSettings(userId, req.notifyMessage(), req.notifyOrder(), req.notifySystem(), vis);
        return settings(userId);
    }

    @Transactional
    public UserView updateCampus(String userId, Requests.UpdateCampus req) {
        users.findById(userId).orElseThrow(BizException::unauthorized);
        me.updateCampus(userId, req.campus());
        return auth.view(userId);
    }

    @Transactional
    public void deleteAccount(String userId) {
        int active = me.countActiveOrders(userId);
        if (active > 0) {
            throw BizException.conflict("还有 " + active + " 笔进行中的订单，完成或取消后才能注销账号");
        }
        me.softDeleteUser(userId);
    }

    @Transactional
    public void feedback(String userId, Requests.Feedback req) {
        users.findById(userId).orElseThrow(BizException::unauthorized);
        me.insertFeedback(userId, req.text().trim());
    }

    // ---------------- 举报（用户侧提交，管理端 P21 处置） ----------------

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

    public record ReportItem(String id, String targetType, String targetId, String reason,
                             String reasonLabel, String detail, String status, String statusLabel,
                             String atText) {
    }

    @Transactional
    public void report(String userId, Requests.Report req) {
        users.findById(userId).orElseThrow(BizException::unauthorized);
        if (!List.of("goods", "order", "user").contains(req.targetType())) {
            throw BizException.badRequest("举报对象类型不对");
        }
        if (!REPORT_REASONS.containsKey(req.reason())) {
            throw BizException.badRequest("举报原因不在可选范围内");
        }
        // 被举报对象必须真实存在、且不能是自己（S31）；重复举报同一对象且仍在处理中 → 409
        String type = req.targetType();
        String targetId = req.targetId();
        if ("goods".equals(type)) {
            GoodsRepository.GoodsRow g = goods.findById(targetId)
                    .orElseThrow(() -> BizException.notFound("要举报的商品不存在"));
            if ("deleted".equals(g.status())) {
                throw BizException.notFound("要举报的商品不存在");
            }
            if (g.sellerId().equals(userId)) {
                throw BizException.badRequest("不能举报自己发布的商品");
            }
        } else if ("order".equals(type)) {
            OrderRepository.OrderRow o = orders.findById(targetId)
                    .orElseThrow(() -> BizException.notFound("要举报的订单不存在"));
            if (!o.buyerId().equals(userId) && !o.sellerId().equals(userId)) {
                throw BizException.forbidden("只能举报自己参与的订单");
            }
        } else {
            UserRepository.UserRow u = users.findById(targetId)
                    .orElseThrow(() -> BizException.notFound("要举报的用户不存在"));
            if (u.id().equals(userId)) {
                throw BizException.badRequest("不能举报自己");
            }
            if ("admin".equals(u.role())) {
                throw BizException.badRequest("不能举报平台管理员");
            }
        }
        if (me.hasPendingReport(userId, type, targetId)) {
            throw BizException.conflict("你已举报过该对象，正在处理中，请耐心等待结果");
        }
        me.insertReport(userId, type, targetId, req.reason(), req.detail().trim());
    }

    public List<ReportItem> myReports(String userId) {
        return me.listReports(userId).stream()
                .map(r -> new ReportItem(r.id(), r.targetType(), r.targetId(), r.reason(),
                        REPORT_REASONS.getOrDefault(r.reason(), r.reason()), r.detail(),
                        r.status(), REPORT_STATUS.getOrDefault(r.status(), r.status()),
                        Fmt.ago(r.createdAt())))
                .toList();
    }

    // ---------------- 信誉与评价 ----------------

    /**
     * 信誉页数据。
     * user 用 UserView.Brief，不是数据库行对象 —— 行对象里带着 password_hash，
     * 直接返回等于把口令散列发给前端。
     */
    public record CreditView(UserView.Brief user, Integer reputation, String level,
                             List<CreditItem> ledger, List<ReviewItem> reviews, String note) {
    }

    public record CreditItem(String item, int delta, String atText) {
    }

    public record ReviewItem(String fromId, String fromName, String fromCampus, int stars,
                             String text, String atText) {
    }

    public CreditView credit(String userId) {
        UserRepository.UserRow u = users.findById(userId).orElseThrow(BizException::unauthorized);
        List<CreditItem> ledger = me.listCredit(userId).stream()
                .map(c -> new CreditItem(c.item(), c.delta(), Fmt.full(c.atLabel())))
                .toList();

        List<MeRepository.ReviewRow> raw = me.listReviews(userId);
        // 双盲评价：同一订单的评价要在双方都提交后、或提交满 7 天后才对外可见；
        // order_id 为空的种子评价（历史数据）直接可见。
        java.time.LocalDateTime cutoff = java.time.LocalDateTime.now().minusDays(7);
        raw = raw.stream().filter(r ->
                r.orderId() == null
                        || r.createdAt().isBefore(cutoff)
                        || me.hasReviewed(r.orderId(), r.targetUserId())
        ).toList();
        Map<String, UserRepository.UserRow> fromMap = users.findByIds(
                        raw.stream().map(MeRepository.ReviewRow::fromUserId).collect(java.util.stream.Collectors.toSet()))
                .stream().collect(java.util.stream.Collectors.toMap(UserRepository.UserRow::id, x -> x));

        List<ReviewItem> reviews = raw.stream().map(r -> {
            UserRepository.UserRow f = fromMap.get(r.fromUserId());
            return new ReviewItem(r.fromUserId(), f == null ? "已注销用户" : f.nickname(),
                    f == null ? "" : f.campus(), r.stars(), r.text(),
                    Fmt.full(r.createdAt()));
        }).toList();

        String note = u.reputation() == null
                ? "信誉分尚未录入——完成第一笔交易后才会出现，现在显示「未录入」而不是 0"
                : "信誉分 = 初始分 60 ＋ 每笔完成交易的加分；明细只展示最近若干条；双方都提交评价（或满 7 天）后公开评价内容";
        return new CreditView(auth.brief(userId), u.reputation(), u.levelLabel(), ledger, reviews, note);
    }

    // ---------------- 求购广场 ----------------

    /**
     * 求购广场。访客（userId = null）也能看，所以这里不假定「一定有当前用户」；
     * mine 只对登录用户才有意义，访客一律 false。
     */
    public List<WantView> wants(String userId) {
        List<MeRepository.WantRow> rows = me.listWants();
        Map<String, UserRepository.UserRow> byUser = users.findByIds(
                        rows.stream().map(MeRepository.WantRow::byUserId).collect(java.util.stream.Collectors.toSet()))
                .stream().collect(java.util.stream.Collectors.toMap(UserRepository.UserRow::id, x -> x));

        return rows.stream().map(w -> wantView(w, byUser.get(w.byUserId()), userId)).toList();
    }

    private WantView wantView(MeRepository.WantRow w, UserRepository.UserRow owner, String viewerId) {
        return new WantView(w.id(), w.title(), w.description(), w.rangeMin(), w.rangeMax(),
                Fmt.rangeText(w.rangeMin(), w.rangeMax()), w.byUserId(),
                owner == null ? "已注销用户" : owner.nickname(), owner == null ? "" : owner.campus(),
                w.responders(), w.open(), Fmt.ago(w.createdAt()), w.byUserId().equals(viewerId),
                w.byUserId().equals(viewerId) && w.alertEnabled());
    }

    /** 只有用户确认才会发布，找物时输入的原句不写入求购。 */
    @Transactional
    public WantView createWant(String userId, Requests.PublishWant req) {
        UserRepository.UserRow owner = auth.requireVerified(userId);

        BigDecimal lo = req.rangeMin();
        BigDecimal hi = req.rangeMax();
        if (lo != null && hi != null && lo.compareTo(hi) > 0) {
            throw BizException.invalid("期望区间不成立：最低价不能高于最高价",
                    Map.of("range", "最低价不能高于最高价"));
        }

        String id = me.nextWantId();
        me.insertWant(id, req.title(), req.description(), lo, hi, userId);
        return me.findWant(id).map(w -> wantView(w, owner, userId))
                .orElseThrow(() -> BizException.notFound("求购刚发布但没读到，请刷新重试"));
    }

    /** 编辑自己的求购：仅发布者可改，且必须是进行中 */
    @Transactional
    public WantView updateWant(String userId, String wantId, Requests.PublishWant req) {
        auth.requireVerified(userId);
        MeRepository.WantRow w = me.lockWant(wantId)
                .orElseThrow(() -> BizException.notFound("这条求购不在了"));
        if (!w.byUserId().equals(userId)) {
            throw BizException.forbidden("只能编辑自己发布的求购");
        }
        if (!w.open()) {
            throw BizException.conflict("这条求购已经关闭，不能再编辑");
        }
        BigDecimal lo = req.rangeMin();
        BigDecimal hi = req.rangeMax();
        if (lo != null && hi != null && lo.compareTo(hi) > 0) {
            throw BizException.invalid("期望区间不成立：最低价不能高于最高价",
                    Map.of("range", "最低价不能高于最高价"));
        }
        int rows = me.updateWant(wantId, req.title(), req.description(), lo, hi);
        if (rows == 0) {
            throw BizException.conflict("这条求购状态已变化，请刷新后再试");
        }
        return wants(userId).stream().filter(x -> x.id().equals(wantId)).findFirst()
                .orElseThrow(() -> BizException.notFound("求购已保存但没读到，请刷新重试"));
    }

    /** 关闭自己的求购：只关不收，不改商品；重复关闭返回冲突 */
    @Transactional
    public WantView closeWant(String userId, String wantId) {
        MeRepository.WantRow w = me.lockWant(wantId)
                .orElseThrow(() -> BizException.notFound("这条求购不在了"));
        if (!w.byUserId().equals(userId)) {
            throw BizException.forbidden("只能关闭自己发布的求购");
        }
        int rows = me.closeWant(wantId);
        if (rows == 0) {
            throw BizException.conflict("这条求购已经关闭了");
        }
        return wants(userId).stream().filter(x -> x.id().equals(wantId)).findFirst()
                .orElseThrow(() -> BizException.notFound("求购已关闭但没读到，请刷新重试"));
    }

    @Transactional
    public void changeWantStatus(String userId, String id, boolean open) {
        MeRepository.WantRow want = me.lockWant(id)
                .orElseThrow(() -> BizException.notFound("这条求购不在了"));
        if (!userId.equals(want.byUserId())) {
            throw BizException.forbidden("只能更改自己的求购状态");
        }
        if (want.open() == open) {
            return;
        }
        if (open) {
            auth.requireVerified(userId);
        }
        me.setWantOpen(id, userId, open);
    }

}
