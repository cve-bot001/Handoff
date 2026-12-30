package edu.neusoft.tongchuangji.service;

import edu.neusoft.tongchuangji.common.BizException;
import edu.neusoft.tongchuangji.common.ErrorCodes;
import edu.neusoft.tongchuangji.common.Fmt;
import edu.neusoft.tongchuangji.common.Labels;
import edu.neusoft.tongchuangji.common.MeetPlaces;
import edu.neusoft.tongchuangji.common.PhoneMask;
import edu.neusoft.tongchuangji.dto.OrderView;
import edu.neusoft.tongchuangji.dto.PaymentView;
import edu.neusoft.tongchuangji.dto.Requests;
import edu.neusoft.tongchuangji.repository.GoodsRepository;
import edu.neusoft.tongchuangji.repository.MeRepository;
import edu.neusoft.tongchuangji.repository.OrderRepository;
import edu.neusoft.tongchuangji.repository.PaymentRepository;
import edu.neusoft.tongchuangji.repository.UserRepository;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Isolation;

import java.math.BigDecimal;
import java.security.SecureRandom;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.time.Duration;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.TimeUnit;

@Service
public class OrderService {

    private static final SecureRandom RANDOM = new SecureRandom();
    private static final DateTimeFormatter STAMP = DateTimeFormatter.ofPattern("yyyyMMddHHmmss");

    /** 演示用失败口令：支付方式传它，就一定走失败分支（Q09 保留的演示入口） */
    public static final String METHOD_MOCK_FAIL = "mock_fail";

    private final OrderRepository orders;
    private final PaymentRepository payments;
    private final TradeOfferService trade;
    private final GoodsRepository goods;
    private final UserRepository users;
    private final AuthService auth;
    private final MeRepository me;
    private final RiskControl risk;
    private final OrderDelayQueue delayQueue;
    private final StringRedisTemplate redis;

    /** 支付窗口（分钟），与 OrderExpiryJob 共用同一个配置；超过后不允许再付款 */
    @Value("${app.order.pay-timeout-minutes:30}")
    private int payTimeoutMinutes;

    /** 待收货超时（小时）：一方确认后另一方超过该时间仍未确认，系统自动完成并模拟放款 */
    @Value("${app.order.receive-timeout-hours:168}")
    private int receiveTimeoutHours;

    public OrderService(OrderRepository orders, PaymentRepository payments, GoodsRepository goods,
                        UserRepository users, AuthService auth, MeRepository me, RiskControl risk,
                        OrderDelayQueue delayQueue, StringRedisTemplate redis, TradeOfferService trade) {
        this.trade = trade;
        this.orders = orders;
        this.payments = payments;
        this.goods = goods;
        this.users = users;
        this.auth = auth;
        this.me = me;
        this.risk = risk;
        this.delayQueue = delayQueue;
        this.redis = redis;
    }

    // ---------------- 下单 ----------------

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public OrderView create(String userId, Requests.CreateOrder req) {
        auth.requireVerified(userId);

        // BR04：面交地点只能选校内公共地点；约定面交时间必填且必须在未来（BR10 的起算点）
        String place = req.meetPlace() == null ? "" : req.meetPlace().trim();
        if (!MeetPlaces.isPublic(place)) {
            throw BizException.invalid("面交地点只能选校内公共地点（BR04）",
                    Map.of("meetPlace", "可选：" + String.join(" / ", MeetPlaces.ALL)));
        }
        LocalDateTime meetAt = parseMeetAt(req.meetAt());

        BigDecimal deal = req.offerId() == null ? null : trade.checkout(userId, req.goodsId(), req.offerId());
        GoodsRepository.GoodsRow g = goods.lockById(req.goodsId())
                .orElseThrow(() -> BizException.notFound("这件商品不在了"));
        if (g.sellerId().equals(userId)) {
            throw BizException.badRequest("不能买自己发布的商品");
        }
        if (!"onSale".equals(g.status())) {
            if ("reserved".equals(g.status())) {
                throw BizException.conflict("该商品已被预订，暂时不能再下单");
            }
            throw BizException.conflict("这件商品当前是「" + Labels.goodsStatus(g.status()) + "」，不能下单");
        }

        // 下单占用（Q06 / S25）：先原子地把商品从在售抢成已预订（UPDATE 带 status='onSale' 前置条件，
        // 并发下单只有一个能成功，后到的收到「已被预订」），再检查是否存在遗留有效订单。
        if (goods.reserveIfOnSale(g.id()) == 0) {
            throw BizException.conflict("该商品已被预订，暂时不能再下单");
        }
        if (goods.hasActiveOrder(g.id())) {
            throw BizException.conflict("这件商品已经有一笔订单在进行中，等它结束再来吧");
        }

        String id = orders.nextId();
        orders.insert(id, g.id(), userId, g.sellerId(), "pendingPay", deal == null ? g.price() : deal, place, meetAt);
        if (req.offerId() != null) trade.bind(req.offerId(), id);
        // 咨询数 +1，与「有人问过」的语义对齐
        goods.incAsks(g.id());
        // S41：有人下单时通知卖家
        String buyerName = users.findById(userId).map(UserRepository.UserRow::nickname).orElse("买家");
        me.addNotification(g.sellerId(), "买家「" + buyerName + "」对你的商品《" + g.title()
                + "》下了订单 " + id + "（待付款），请留意付款与面交通知。");
        // 延迟队列：登记「支付超时」任务，到点自动取消（精度到秒，不依赖扫表间隔）
        delayQueue.schedulePay(id, LocalDateTime.now());

        return detail(userId, id);
    }

    private static final DateTimeFormatter MEET_FMT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");

    /** 面交时间接受 datetime-local（2026-12-21T19:00）或普通写法（2026-12-21 19:00 / 带秒） */
    private static LocalDateTime parseMeetAt(String raw) {
        String s = raw == null ? "" : raw.trim().replace('T', ' ');
        if (s.length() == 16) {
            try {
                LocalDateTime t = LocalDateTime.parse(s, MEET_FMT);
                if (!t.isAfter(LocalDateTime.now())) {
                    throw BizException.invalid("面交时间必须晚于当前时间", Map.of("meetAt", "请选择未来的面交时间"));
                }
                return t;
            } catch (DateTimeParseException ignored) {
                // 落到下面统一报格式错
            }
        } else if (s.length() == 19) {
            try {
                LocalDateTime t = LocalDateTime.parse(s, DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss"));
                if (!t.isAfter(LocalDateTime.now())) {
                    throw BizException.invalid("面交时间必须晚于当前时间", Map.of("meetAt", "请选择未来的面交时间"));
                }
                return t;
            } catch (DateTimeParseException ignored) {
                // 落到下面统一报格式错
            }
        }
        throw BizException.invalid("面交时间格式不对", Map.of("meetAt", "请选择有效的面交时间"));
    }

    // ---------------- 模拟支付 ----------------

    public record PayResult(boolean success, String message, String requestNo, OrderView order,
                            String failReason, String hint, String method, String methodLabel) {
    }

    /** 只接受收银台上的三种模拟通道 + Q09 的失败演示入口 */
    private static String normalizeMethod(String raw) {
        String m = raw == null ? "" : raw.trim().toLowerCase(Locale.ROOT);
        return switch (m) {
            case "campus", "wechat", "alipay", "mock_fail" -> m;
            default -> null;
        };
    }

    /**
     * 模拟收银台（P19 / S42 / BR14 / BR15）。
     * 成功 → 订单进入「待面交」并标记资金托管（同时双方可见联系方式，BR12），并写入一条成功支付流水。
     * 失败 → 订单状态原地不动，写入一条失败流水并回一个请求号，用户可换方式重试。
     * 同一订单只能有一条成功流水：由 paySuccess 的 WHERE status='pendingPay' 兜底。
     */
    @Transactional
    public PayResult pay(String userId, String orderId, Requests.Pay req) {
        OrderRepository.OrderRow o = lockParticipant(userId, orderId);
        if (!o.buyerId().equals(userId)) {
            throw BizException.forbidden("只有买家能付款");
        }
        if (!"pendingPay".equals(o.status())) {
            throw BizException.conflict("这笔订单当前是「" + Labels.orderStatus(o.status()) + "」，不需要付款");
        }
        if (o.createdAt() != null && o.createdAt().plusMinutes(payTimeoutMinutes).isBefore(LocalDateTime.now())) {
            throw BizException.conflict("这笔订单已超过 " + payTimeoutMinutes + " 分钟支付时限，请重新下单");
        }
        String method = normalizeMethod(req.method());
        if (method == null) {
            throw BizException.badRequest("请选择有效的支付方式（校园卡 / 微信 / 支付宝）");
        }

        String requestNo = "PAY" + LocalDateTime.now().format(STAMP)
                + String.format("%04d", RANDOM.nextInt(10000));
        BigDecimal amount = o.amount() == null ? BigDecimal.ZERO : o.amount();

        if (METHOD_MOCK_FAIL.equals(method)) {
            String reason = "支付通道返回失败（演示入口触发）";
            payments.insertFailed(requestNo, orderId, userId, method, amount, reason);
            orders.recordPayFailure(orderId, requestNo);
            return new PayResult(false, "支付没有成功，订单还是待付款", requestNo,
                    detail(userId, orderId), reason,
                    "可以换一种方式重试；这笔订单没有被扣款", method, Labels.payMethod(method));
        }

        String sellerPhone = users.findById(o.sellerId())
                .map(UserRepository.UserRow::phone).orElse(null);
        boolean ok = orders.paySuccess(orderId, sellerPhone, method, requestNo);
        if (!ok) {
            // 期间被人改过状态（例如已取消 / 并发重复提交），按冲突处理而不是假装成功
            throw BizException.conflict("这笔订单的状态刚刚变了，请刷新后重试");
        }
        payments.insertSuccess(requestNo, orderId, userId, method, amount);
        // 延迟队列：支付完成撤掉「支付超时」，改挂「面交超时」（BR10，meetAt + 24h）
        delayQueue.remove(OrderDelayQueue.PAY, orderId);
        delayQueue.scheduleMeet(orderId, o.meetAt());
        me.addNotification(o.buyerId(), "订单 " + orderId + " 模拟支付成功，资金已托管（"
                + Fmt.money(amount) + "）；请按约定时间地点面交。");
        me.addNotification(o.sellerId(), "买家已支付订单 " + orderId + "（模拟托管 "
                + Fmt.money(amount) + "），请按约定时间地点面交。");
        return new PayResult(true, "支付成功，资金已托管（模拟）", requestNo,
                detail(userId, orderId), null,
                "确认收货前钱不会到卖家账上；现在可以按约定时间面交了", method, Labels.payMethod(method));
    }

    // ---------------- 确认收货（单方确认，不可压平） ----------------

    @Transactional
    public OrderView confirm(String userId, String orderId) {
        OrderRepository.OrderRow o = lockParticipant(userId, orderId);
        if (!"pendingMeet".equals(o.status()) && !"pendingReceive".equals(o.status())) {
            throw BizException.conflict("这笔订单当前是「" + Labels.orderStatus(o.status()) + "」，不能确认");
        }
        boolean isBuyer = o.buyerId().equals(userId);
        if (isBuyer && o.buyerOk()) {
            throw BizException.conflict("你已经确认过了，等对方确认就好");
        }
        if (!isBuyer && o.sellerOk()) {
            throw BizException.conflict("你已经确认过了，等对方确认就好");
        }

        orders.confirmBy(orderId, isBuyer);

        OrderRepository.OrderRow after = orders.findById(orderId).orElseThrow();
        if (after.buyerOk() && after.sellerOk()) {
            if (orders.settle(orderId)) {
                // BR15：双方确认完成才把托管资金模拟放款给卖家
                payments.markSettled(orderId);
                orders.closeFulfilledWant(orderId);
                // BR06：成交后商品进入「已售出」，不可再回退到在售
                goods.markSoldOutIfReserved(o.goodsId());
                // 延迟队列：订单已完成，撤掉面交超时任务
                delayQueue.removeAll(orderId);
                me.addNotification(o.sellerId(), "订单 " + orderId + " 已完成，模拟资金 "
                        + Fmt.money(o.amount()) + " 已结算给卖家（模拟放款）。");
                me.addNotification(o.buyerId(), "订单 " + orderId + " 已完成，托管资金已模拟放款给卖家。");
            }
        } else if ("pendingMeet".equals(after.status())) {
            // 一方确认了、另一方还没：进入「待收货」，把中间态显式保留下来
            if (orders.updateStatusIf(orderId, "pendingMeet", "pendingReceive")) {
                // 防一方确认后另一方永远不确认：登记到期自动完成（延迟队列 + DB 扫表兜底）
                LocalDateTime due = LocalDateTime.now().plusHours(receiveTimeoutHours);
                orders.setReceiveDue(orderId, due);
                delayQueue.scheduleReceive(orderId, due);
            }
        }
        return detail(userId, orderId);
    }

    /**
     * 取消订单（S43 / BR15 / P13）。
     *  - 待付款 / 待面交（双方均未确认）可以取消；待收货（一方已确认）之后不允许直接取消，转纠纷（V2）；
     *  - 已支付订单取消 → 模拟资金原路退回买家，支付流水转 refunded，商品释放回在售；
     *  - 未支付订单取消 → 无退款发生，支付流水也不该有退款记录。
     */
    @Transactional
    public OrderView cancel(String userId, String orderId, Requests.Cancel req) {
        OrderRepository.OrderRow o = lockParticipant(userId, orderId);
        if ("done".equals(o.status()) || "canceled".equals(o.status())) {
            throw BizException.conflict("这笔订单已经结束了");
        }
        if ("pendingReceive".equals(o.status()) || o.buyerOk() || o.sellerOk()) {
            throw BizException.conflict("已有一方确认交付，订单不能直接取消；如需申诉请走举报或联系平台介入（纠纷流程 V2）");
        }
        String reason = req != null && req.reason() != null && !req.reason().isBlank()
                ? req.reason().trim()
                : (o.buyerId().equals(userId) ? "买家主动取消" : "卖家主动取消");

        String canceledBy = o.buyerId().equals(userId) ? "buyer" : "seller";
        boolean canceled = orders.cancelIfOpen(orderId, reason, canceledBy);
        if (!canceled) {
            throw BizException.conflict("这笔订单的状态刚刚变了，请刷新后重试");
        }
        boolean paid = o.paidAt() != null;
        if (paid) {
            orders.markRefunded(orderId);
            payments.markRefunded(orderId);
            String refundMsg = "订单 " + orderId + " 已取消（" + reason + "），模拟资金 "
                    + Fmt.money(o.amount()) + " 已原路退回买家（模拟退款）。";
            me.addNotification(o.buyerId(), refundMsg);
            me.addNotification(o.sellerId(), refundMsg);
        } else {
            String cancelMsg = "订单 " + orderId + " 已取消（" + reason + "），订单尚未支付，无需退款。";
            me.addNotification(o.buyerId(), cancelMsg);
            me.addNotification(o.sellerId(), cancelMsg);
        }
        // 商品回到在售（带 status='reserved' 前置条件，不覆盖卖家期间做的上下架）
        goods.releaseReserved(o.goodsId());
        // 延迟队列：订单已结束，撤掉该订单的全部定时任务
        delayQueue.removeAll(orderId);
        return detail(userId, orderId);
    }

    /**
     * 提醒对方（P13）。
     *  - 待付款（pendingPay）：只有卖家能提醒买家尽快付款；
     *  - 待收货（pendingReceive，一方已确认）：只有已确认的那一方能提醒另一方确认。
     * 冷却：同一订单同一人 1 小时内只提醒一次（Redis），避免刷通知。
     */
    @Transactional
    public void remind(String userId, String orderId) {
        OrderRepository.OrderRow o = lockParticipant(userId, orderId);
        boolean isBuyer = o.buyerId().equals(userId);
        String target;
        String what;
        String tail;
        if ("pendingPay".equals(o.status())) {
            if (isBuyer) {
                throw BizException.conflict("只有卖家可以提醒买家付款");
            }
            target = o.buyerId();
            what = "付款";
            tail = "请尽快完成支付。";
        } else if ("pendingReceive".equals(o.status())) {
            boolean mineOk = isBuyer ? o.buyerOk() : o.sellerOk();
            if (!mineOk) {
                throw BizException.conflict("你还没有确认，请先完成自己的确认");
            }
            target = isBuyer ? o.sellerId() : o.buyerId();
            what = isBuyer ? "确认已交付" : "确认收货";
            tail = "双方都确认后订单才完成。";
        } else {
            throw BizException.conflict("只有待付款或待收货的订单可以提醒对方");
        }
        String key = "tcj:remind:" + orderId + ":" + userId;
        Boolean first = redis.opsForValue().setIfAbsent(key, "1", Duration.ofHours(1));
        if (Boolean.FALSE.equals(first)) {
            Long ttl = redis.getExpire(key, TimeUnit.SECONDS);
            long min = ttl == null || ttl <= 0 ? 1 : (ttl + 59) / 60;
            throw new BizException(ErrorCodes.RATE_LIMITED,
                    "刚提醒过对方，请约 " + min + " 分钟后再试",
                    HttpStatus.TOO_MANY_REQUESTS);
        }
        me.addNotification(target, (isBuyer ? "买家" : "卖家") + "提醒你尽快「" + what
                + "」（订单 " + orderId + "），" + tail);
    }

    // ---------------- 评价 ----------------

    /**
     * 订单完成后互评：每方对同一笔订单最多评价一次（按 review.order_id + from_user_id 判重）。
     * 评价会给对方加 2 分信誉、写一条流水与站内通知；不改变订单资金状态。
     */
    @Transactional
    public OrderView review(String userId, String orderId, Requests.Review req) {
        OrderRepository.OrderRow o = lockParticipant(userId, orderId);
        if (!"done".equals(o.status())) {
            throw BizException.conflict("订单完成后才能评价");
        }
        if (me.hasReviewed(orderId, userId)) {
            throw BizException.conflict("你已经评价过这笔订单了");
        }
        String target = o.buyerId().equals(userId) ? o.sellerId() : o.buyerId();
        String text = req.text() == null ? "" : req.text().trim();
        // 风控（S30 异常验收）：评价含违规/辱骂内容直接拦截，并点出命中的词
        String bad = risk.violationIn(text);
        if (bad != null) {
            throw BizException.badRequest("评价内容包含违规信息「" + bad + "」，请修改后再提交");
        }
        me.insertReview(orderId, target, userId, req.stars(), text);
        me.addCredit(target, "收到评价（订单 " + orderId + "）", 2);
        me.addReputation(target, 2);
        // 双盲：通知里不带评价原文，避免对方先看到内容再评
        me.addNotification(target, "收到一条 " + req.stars() + " 星评价（订单 " + orderId
                + "）。双方都提交评价（或满 7 天）后可在信誉页查看内容。");
        orders.markReviewed(orderId);
        return toView(userId, o);
    }

    // ---------------- 查询 ----------------

    public List<OrderView> list(String userId, String role) {
        return orders.listByUser(userId, role).stream()
                .map(o -> toView(userId, o))
                .toList();
    }

    public OrderView detail(String userId, String orderId) {
        return toView(userId, requireParticipant(userId, orderId));
    }

    /** 支付流水（P13 支付记录 / P19 回执）：只有买卖双方能看 */
    public List<PaymentView> payments(String userId, String orderId) {
        requireParticipant(userId, orderId);
        return payments.findByOrder(orderId).stream()
                .map(p -> new PaymentView(
                        p.id(), p.method(), Labels.payMethod(p.method()),
                        p.amount(), Fmt.money(p.amount()),
                        p.status(), Labels.payStatus(p.status()), p.failReason(),
                        Fmt.full(p.createdAt()), Fmt.full(p.paidAt()),
                        Fmt.full(p.refundedAt()), Fmt.full(p.settledAt())))
                .toList();
    }

    /** 修改前先锁定订单，双方同时确认时，后到的事务能看到前一方最新的确认结果。 */
    private OrderRepository.OrderRow lockParticipant(String userId, String orderId) {
        return checkParticipant(userId, orders.lockById(orderId));
    }

    /** 只有买卖双方能看这笔订单；猜编号也读不到别人的单子 */
    private OrderRepository.OrderRow requireParticipant(String userId, String orderId) {
        return checkParticipant(userId, orders.findById(orderId));
    }

    private OrderRepository.OrderRow checkParticipant(String userId, java.util.Optional<OrderRepository.OrderRow> row) {
        OrderRepository.OrderRow o = row.orElseThrow(() -> BizException.notFound("这笔订单不在了"));
        if (!o.buyerId().equals(userId) && !o.sellerId().equals(userId)) {
            throw BizException.forbidden("这不是你的订单");
        }
        return o;
    }

    private OrderView toView(String userId, OrderRepository.OrderRow o) {
        boolean isBuyer = o.buyerId().equals(userId);
        String role = isBuyer ? "buyer" : "seller";
        String peerId = isBuyer ? o.sellerId() : o.buyerId();
        UserRepository.UserRow peer = users.findById(peerId).orElse(null);
        GoodsRepository.GoodsRow g = goods.findById(o.goodsId()).orElse(null);
        boolean reviewedByMe = me.hasReviewed(o.id(), userId);

        // BR12：只有资金托管之后，双方才互相可见完整联系方式
        String contactPhone = null;
        String contactHint;
        if (peer != null) {
            if (o.escrowed()) {
                contactPhone = peer.phone();
                contactHint = "资金已托管，可直接联系对方";
            } else {
                contactPhone = PhoneMask.mask(peer.phone());
                contactHint = "付款托管后可见完整联系方式";
            }
        } else {
            contactHint = "对方账号已注销";
        }

        List<String> hints = new ArrayList<>();
        if ("pendingPay".equals(o.status()) && !isBuyer) {
            hints.add("等待买家付款，可提醒买家尽快支付");
        }
        if ("pendingReceive".equals(o.status())) {
            if (isBuyer && o.buyerOk() && !o.sellerOk()) {
                hints.add("你已确认，卖家「" + (peer == null ? "对方" : peer.nickname()) + "」还没确认");
            } else if (!isBuyer && o.sellerOk() && !o.buyerOk()) {
                hints.add("你已确认，买家「" + (peer == null ? "对方" : peer.nickname()) + "」还没确认");
            } else if (isBuyer && !o.buyerOk()) {
                hints.add("等你确认收货");
            } else if (!isBuyer && !o.sellerOk()) {
                hints.add("等你确认已交付");
            }
        }

        String actionPrimary = null;
        String actionSecondary = null;
        switch (o.status() == null ? "" : o.status()) {
            case "pendingPay" -> {
                if (isBuyer) {
                    actionPrimary = "去支付";
                    actionSecondary = "取消订单";
                } else {
                    actionSecondary = "取消订单";
                }
            }
            case "pendingMeet" -> {
                if (o.escrowed()) {
                    actionPrimary = isBuyer ? "确认收货" : "确认已交付";
                }
                actionSecondary = "联系对方";
            }
            case "pendingReceive" -> {
                boolean mineOk = isBuyer ? o.buyerOk() : o.sellerOk();
                if (!mineOk) {
                    actionPrimary = isBuyer ? "确认收货" : "确认已交付";
                }
                actionSecondary = "联系对方";
            }
            case "done" -> {
                if (!reviewedByMe) {
                    actionPrimary = "去评价";
                }
                actionSecondary = "联系对方";
            }
            default -> {
                if ("canceled".equals(o.status())) {
                    actionSecondary = null;
                }
            }
        }

        String meetAtText = o.meetAt() == null ? null : Fmt.full(o.meetAt());
        String meetText = o.meetPlace() == null ? null
                : (meetAtText == null ? o.meetPlace() : o.meetPlace() + " · " + meetAtText);

        return new OrderView(
                o.id(), o.goodsId(),
                g == null ? "商品已删除" : g.title(),
                g == null ? null : g.cover(),
                o.buyerId(), o.sellerId(), role, peerId,
                peer == null ? "已注销用户" : peer.nickname(),
                peer == null ? "" : peer.campus(),
                peer == null ? null : peer.reputation(),
                o.status(), Labels.orderStatus(o.status()),
                o.amount(), Fmt.money(o.amount()),
                meetText, o.buyerOk(), o.sellerOk(), o.escrowed(), reviewedByMe,
                o.cancelReason(), contactPhone, contactHint,
                o.paidAt() == null ? null : Fmt.full(o.paidAt()),
                Fmt.full(o.createdAt()),
                hints.isEmpty() ? null : String.join("；", hints),
                actionPrimary, actionSecondary,
                o.payMethod(), o.payMethod() == null ? null : Labels.payMethod(o.payMethod()),
                o.payRequestNo(),
                o.refundedAt() != null,
                o.refundedAt() == null ? null : Fmt.full(o.refundedAt()),
                o.settledAt() == null ? null : Fmt.full(o.settledAt()),
                meetAtText,
                o.canceledBy(),
                o.receiveDueAt() == null ? null : Fmt.full(o.receiveDueAt()));
    }

    /** 供评测/演示：把支付失败也变成一个明确的业务码，而不是 500 */
    public static BizException payFailed(String requestNo, String reason) {
        return new BizException(ErrorCodes.PAY_FAILED, reason, HttpStatus.PAYMENT_REQUIRED, requestNo);
    }
}
