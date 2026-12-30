package edu.neusoft.tongchuangji.service;

import edu.neusoft.tongchuangji.common.BizException;
import edu.neusoft.tongchuangji.common.Fmt;
import edu.neusoft.tongchuangji.common.Labels;
import edu.neusoft.tongchuangji.common.MeetPlaces;
import edu.neusoft.tongchuangji.dto.GoodsCard;
import edu.neusoft.tongchuangji.dto.Requests;
import edu.neusoft.tongchuangji.dto.UserView;
import edu.neusoft.tongchuangji.repository.GoodsRepository;
import edu.neusoft.tongchuangji.repository.MeRepository;
import edu.neusoft.tongchuangji.repository.MetaRepository;
import edu.neusoft.tongchuangji.repository.OrderRepository;
import edu.neusoft.tongchuangji.repository.UserRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Isolation;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

@Service
public class GoodsService {

    /** 分类 → 默认封面符号（前端再按分类上色）。卖家没选就按分类给一个。 */
    private static final Map<String, String> DEFAULT_COVER = Map.of(
            "CAT-BOOK", "book_stack",
            "CAT-DORM", "box",
            "CAT-DIGI", "tablet");

    /** 一件商品最多几张实拍图（与发布页的三个槽位一致） */
    public static final int MAX_IMAGES = 3;
    /** 只接受本服务上传接口吐出来的路径。注意 UploadService 存在 /uploads/g/ 子目录下，
     *  这条正则要与它的 URL 前缀保持一致；出现 ".." 之外的路径段一律拒。 */
    private static final java.util.regex.Pattern IMG_PATH =
            java.util.regex.Pattern.compile("^/uploads/g/[A-Za-z0-9_-]+[.](?:png|jpe?g|webp|gif)$");

    private final GoodsRepository goods;
    private final UserRepository users;
    private final MetaRepository meta;
    private final MeRepository me;
    private final OrderRepository orders;
    private final AuthService auth;
    private final com.fasterxml.jackson.databind.ObjectMapper json;
    private final RiskControl risk;
    private final UploadService uploads;

    public GoodsService(GoodsRepository goods, UserRepository users, MetaRepository meta,
                        MeRepository me, OrderRepository orders, AuthService auth,
                        com.fasterxml.jackson.databind.ObjectMapper json, RiskControl risk, UploadService uploads) {
        this.goods = goods;
        this.users = users;
        this.meta = meta;
        this.me = me;
        this.orders = orders;
        this.auth = auth;
        this.json = json;
        this.risk = risk;
        this.uploads = uploads;
    }

    /** 库里存的是 JSON 数组字符串；解析失败当没图处理，别让一张坏数据拖垮整个列表 */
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

    /** 序列化成 JSON 存库；失败按业务异常说人话，不让 checked 异常往上冒 */
    private String toJson(List<String> urls) {
        try {
            return json.writeValueAsString(urls);
        } catch (Exception e) {
            throw BizException.badRequest("商品图数据序列化失败，请重试");
        }
    }

    /** 发布/补图共用的校验：数量、路径白名单、去重 */
    private List<String> normalizeImages(String userId, List<String> in, List<String> existing) {
        if (in == null || in.isEmpty()) return List.of();
        if (in.size() > MAX_IMAGES) {
            throw BizException.badRequest("最多上传 " + MAX_IMAGES + " 张商品图");
        }
        List<String> out = new ArrayList<>();
        for (String u : in) {
            if (u == null || u.isBlank()) continue;
            if (!existing.contains(u.trim())
                    && (!IMG_PATH.matcher(u.trim()).matches() || !uploads.owns(userId, u.trim()))) {
                throw BizException.badRequest("请使用本账号上传的有效实拍图");
            }
            if (!out.contains(u.trim())) out.add(u.trim());
        }
        return out;
    }

    /** 每张图片最多 3 个点。服务端只接受当前商品相册里的路径，不能错贴到其他图片。 */
    private List<Requests.PhotoMarker> checkedMarkers(List<String> images, List<Requests.PhotoMarker> markers) {
        if (markers == null) return List.of();
        Map<String, Integer> counts = new LinkedHashMap<>();
        for (var point : markers) {
            if (!images.contains(point.imageUrl())) {
                throw BizException.badRequest("瑕疵标注必须对应本次提交的实拍图");
            }
            if (counts.merge(point.imageUrl(), 1, Integer::sum) > 3) {
                throw BizException.badRequest("每张实拍图最多标 3 处瑕疵");
            }
            if (!risk.goodsRiskWords("", point.note()).isEmpty()) {
                throw BizException.badRequest("请修改瑕疵说明中的违规或引流内容");
            }
        }
        return markers;
    }

    private Map<String, String> catNames() {
        return meta.findAll().stream()
                .collect(Collectors.toMap(MetaRepository.Category::id, MetaRepository.Category::name));
    }

    // ---------------- 列表 ----------------

    public record CardPage(List<GoodsCard> items, int total, int page, int size, boolean hasMore,
                           String sort) {
    }

    public CardPage list(String cat, String tag, String keyword, String statusParam,
                         String sellerId, String sort, int page, int size, String currentUserId,
                         Requests.GoodsFilter filter) {
        if (filter.minPrice() != null && filter.maxPrice() != null && filter.minPrice().compareTo(filter.maxPrice()) > 0) {
            throw BizException.badRequest("最低价不能高于最高价");
        }
        List<String> statuses = (statusParam == null || statusParam.isBlank())
                ? List.of()
                : List.of(statusParam.split(","));
        boolean own = currentUserId != null && currentUserId.equals(sellerId);
        List<String> allowed = own ? List.of("onSale", "reserved", "needPhoto", "soldOut", "offShelf", "pendingReview")
                : List.of("onSale", "reserved", "needPhoto", "soldOut");
        if (!allowed.containsAll(statuses)) throw BizException.badRequest("商品状态筛选无效");
        String excludedSeller = Boolean.TRUE.equals(filter.excludeMine()) ? currentUserId : null;
        GoodsRepository.Page p = goods.search(cat, tag, keyword, statuses, sellerId, sort, page, size,
                filter.minPrice(), filter.maxPrice(), excludedSeller);
        Map<String, String> cats = catNames();
        List<GoodsCard> cards = cards(p.items(), cats, currentUserId);
        return new CardPage(cards, p.total(), p.page(), p.size(), p.hasMore(),
                sort == null ? "latest" : sort);
    }

    /** 供其它 Service 复用（收藏列表、卖家主页等），避免各自再实现一遍卡片组装 */
    public List<GoodsCard> cardsOf(List<GoodsRepository.GoodsRow> rows, String currentUserId) {
        return cards(rows, catNames(), currentUserId);
    }

    /** 批量补卖家信息，避免卡片列表 N+1 查库 */
    private List<GoodsCard> cards(List<GoodsRepository.GoodsRow> rows, Map<String, String> cats,
                                  String currentUserId) {
        Set<String> sellerIds = rows.stream().map(GoodsRepository.GoodsRow::sellerId).collect(Collectors.toSet());
        Map<String, UserRepository.UserRow> sellerMap = users.findByIds(sellerIds).stream()
                .collect(Collectors.toMap(UserRepository.UserRow::id, u -> u));

        List<GoodsCard> out = new ArrayList<>(rows.size());
        for (GoodsRepository.GoodsRow g : rows) {
            UserRepository.UserRow s = sellerMap.get(g.sellerId());
            // 卖家信誉随卡带出去（null = 未录入，前端显示「新同学」，不是 0 分）
            out.add(new GoodsCard(
                    g.id(), g.title(), g.catId(), cats.getOrDefault(g.catId(), g.catId()),
                    g.tag(), g.price(), Fmt.money(g.price()), g.cover(), parseImages(g.images()),
                    g.status(), Labels.goodsStatus(g.status()), g.views(), g.asks(),
                    g.sellerId(), s == null ? "已注销用户" : s.nickname(), s == null ? "" : s.campus(),
                    s == null ? null : s.reputation(),
                    currentUserId != null && currentUserId.equals(g.sellerId()),
                    g.photoLeft(),
                    g.offShelfAt() == null ? null : Fmt.timeText(g.offShelfAt()),
                    g.auditNote()));
        }
        return out;
    }

    // ---------------- 详情 ----------------

    public GoodsCard.Detail detail(String goodsId, String currentUserId) {
        GoodsRepository.GoodsRow g = goods.findById(goodsId)
                .orElseThrow(() -> BizException.notFound("这件商品不在了（可能已被删除）"));
        if ("deleted".equals(g.status())) {
            throw BizException.notFound("这件商品已被发布者删除");
        }
        // 审核闭环：待审核商品只给发布者本人看（「我的发布」/自己点开），其他人一律当不存在，
        // 不能通过猜编号绕过商品流先看到未过审的内容。
        if ("pendingReview".equals(g.status())
                && (currentUserId == null || !currentUserId.equals(g.sellerId()))) {
            throw BizException.notFound("这件商品正在审核中，暂不公开展示");
        }

        // 详情页计入一次浏览；查看自己的商品不计数
        if (currentUserId == null || !currentUserId.equals(g.sellerId())) {
            goods.incViews(goodsId);
            g = goods.findById(goodsId).orElse(g);
        }

        Map<String, String> cats = catNames();
        GoodsCard card = cards(List.of(g), cats, currentUserId).get(0);

        List<GoodsCard.Spec> spec = goods.findSpecs(goodsId).stream()
                .map(s -> new GoodsCard.Spec(s.fieldKey(), s.fieldLabel(), s.fieldValue()))
                .toList();

        UserView.Brief seller = auth.brief(g.sellerId());

        boolean favorited = currentUserId != null && me.isFavorite(currentUserId, goodsId);

        // 进行中订单：让买家知道「这件已经有一笔在走了」，也把状态说清楚
        var active = orders.findActiveByGoods(goodsId);
        String activeId = active.map(OrderRepository.OrderRow::id).orElse(null);
        String activeStatus = active.map(OrderRepository.OrderRow::status).orElse(null);
        String activeSellerId = active.map(OrderRepository.OrderRow::sellerId).orElse(null);
        String activeBuyerId = active.map(OrderRepository.OrderRow::buyerId).orElse(null);

        // 只有「这笔订单是我参与的」才把订单号给出去，别人的订单不给（越权边界）
        boolean mineActive = currentUserId != null
                && (currentUserId.equals(activeSellerId) || currentUserId.equals(activeBuyerId));

        String activeLabel = activeStatus == null ? null : Labels.orderStatus(activeStatus);
        String hint = null;
        if (activeStatus != null && !mineActive) {
            hint = "这件商品已有一笔订单在进行中，暂时无法重复下单";
        } else if ("pendingPay".equals(activeStatus)) {
            hint = "你有一笔待付款的订单，付完款才算锁定";
        } else if ("pendingMeet".equals(activeStatus)) {
            hint = "资金已托管（模拟），按约定时间面交即可";
        } else if ("pendingReceive".equals(activeStatus)) {
            hint = "已面交，等待双方确认收货";
        }

        // 风控提示（S33）：异常低价只在商品仍处于可交易状态时展示
        String riskTip = ("onSale".equals(g.status()) || "needPhoto".equals(g.status())
                || "reserved".equals(g.status()))
                ? risk.lowPriceTip(g.catId(), g.price()) : null;

        return new GoodsCard.Detail(card, spec, g.description(), Fmt.full(g.createdAt()), seller,
                favorited, hint,
                mineActive ? activeId : null, activeStatus, activeLabel,
                MeetPlaces.suggest(),
                "资金由平台托管（模拟），确认收货后才会打给卖家", riskTip, goods.markers(goodsId));
    }

    // ---------------- 发布 ----------------

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public GoodsCard.Detail publish(String userId, Requests.Publish req) {
        auth.requireVerified(userId);

        MetaRepository.Category cat = meta.findAll().stream()
                .filter(c -> c.id().equals(req.cat()))
                .findFirst()
                .orElseThrow(() -> BizException.badRequest("分类不存在"));

        if (!cat.tags().contains(req.tag())) {
            throw BizException.invalid("这个标签不属于「" + cat.name() + "」",
                    Map.of("tag", "可选：" + String.join(" / ", cat.tags())));
        }

        // 分类专属字段：只收本分类定义过的键，缺值就给空（不编造）
        Map<String, MetaRepository.Field> defs = new LinkedHashMap<>();
        cat.fields().forEach(f -> defs.put(f.key(), f));
        Map<String, String> submitted = req.fields() == null ? Map.of() : req.fields();
        for (String k : submitted.keySet()) {
            if (!defs.containsKey(k)) {
                throw BizException.badRequest("字段「" + k + "」不属于本分类，请刷新页面重试");
            }
        }

        String cover = (req.cover() == null || req.cover().isBlank())
                ? DEFAULT_COVER.getOrDefault(req.cat(), "box")
                : req.cover();

        // 实拍图：有图直接在售；没图按 BR07 进「待补图」，72 小时内补
        List<String> images = normalizeImages(userId, req.images(), List.of());
        var markers = checkedMarkers(images, req.markers());

        String id = goods.nextId();
        String title = req.title().trim();
        String desc = req.description().trim();
        // 风控扫描：违规词 / 站外引流 / 异常低价 → 先交人工审核，不直接进商品流
        List<String> risks = risk.scanGoods(title, desc, req.cat(), req.price());
        Integer photoLeft;
        String status;
        String auditNote = null;
        if (!risks.isEmpty()) {
            status = "pendingReview";
            photoLeft = null;
            auditNote = "风控命中：" + String.join("；", risks);
        } else if (images.isEmpty()) {
            // BR07：无图发布的剩余补图时长（小时），有图为 null
            status = "needPhoto";
            photoLeft = 72;
        } else {
            status = "onSale";
            photoLeft = null;
        }
        GoodsRepository.GoodsRow row = new GoodsRepository.GoodsRow(
                id, title, req.cat(), req.tag(), req.price(), userId,
                status, cover, images.isEmpty() ? null : toJson(images),
                0, 0, desc, photoLeft, null, null, auditNote);
        goods.insert(row);
        if (!markers.isEmpty()) goods.replaceMarkers(id, markers);
        if ("pendingReview".equals(status)) {
            me.addNotification(userId, "你的商品《" + title + "》已提交审核（" + auditNote + "），管理员通过后才会展示");
        }

        int i = 0;
        for (MetaRepository.Field f : cat.fields()) {
            String v = submitted.getOrDefault(f.key(), "");
            goods.insertSpec(id, f.key(), f.label(), v == null ? "" : v.trim(), ++i);
        }

        return detail(id, userId);
    }

    /**
     * 补图（BR07 的另一半）：卖家本人给商品追加实拍图。
     * 「待补图」的商品补到有图就自动回「在售」——不然补了图还得再点一次上架，没人会记得。
     */
    @Transactional(isolation = Isolation.READ_COMMITTED)
    public GoodsCard.Detail addImages(String userId, String goodsId, List<String> urls) {
        GoodsRepository.GoodsRow g = goods.lockById(goodsId)
                .orElseThrow(() -> BizException.notFound("这件商品不在了"));
        if (!g.sellerId().equals(userId)) {
            throw BizException.forbidden("只有发布者本人能补图");
        }
        List<String> keep = new ArrayList<>(parseImages(g.images()));
        if ("deleted".equals(g.status()) || "soldOut".equals(g.status()) || goods.hasActiveOrder(goodsId)) {
            throw BizException.conflict("该商品现在不能补图");
        }
        List<String> add = normalizeImages(userId, urls, List.of());
        if (add.isEmpty()) {
            throw BizException.badRequest("没有可添加的图片");
        }
        for (String u : add) {
            if (!keep.contains(u)) keep.add(u);
        }
        if (keep.size() > MAX_IMAGES) {
            throw BizException.badRequest("最多 " + MAX_IMAGES + " 张，已超了");
        }
        goods.updateImages(goodsId, toJson(keep));
        if ("needPhoto".equals(g.status())) {
            goods.updateStatus(goodsId, "onSale");
        }
        return detail(goodsId, userId);
    }

    /** 卖家自己上下架 / 标记已售出 / 补图完成 */
    @Transactional(isolation = Isolation.READ_COMMITTED)
    public GoodsCard.Detail changeStatus(String userId, String goodsId, String status) {
        GoodsRepository.GoodsRow g = goods.lockById(goodsId)
                .orElseThrow(() -> BizException.notFound("这件商品不在了"));
        if (!g.sellerId().equals(userId)) {
            throw BizException.forbidden("只有发布者本人能改这件商品的状态");
        }
        List<String> allowed = List.of("onSale", "offShelf", "soldOut");
        if (!allowed.contains(status)) {
            throw BizException.badRequest("不支持的状态：" + status);
        }
        if ("deleted".equals(g.status())) throw BizException.notFound("这件商品已删除");
        if ("pendingReview".equals(g.status())) {
            throw BizException.conflict("商品正在审核中，审核通过后才能上下架");
        }
        // BR06 / S20：已售出的商品不能回退到在售或其他状态，要卖请重新发布
        if ("soldOut".equals(g.status()) && !"soldOut".equals(status)) {
            throw BizException.conflict("已售出的商品不能重新上架，请重新发布");
        }
        // 有人正在交易时不允许改状态（下架 / 改回在售都会破坏对方的订单），点名是哪一单
        var active = orders.findActiveByGoods(goodsId);
        if (active.isPresent() && !status.equals(g.status())) {
            throw BizException.conflict("这件商品还有进行中的订单 " + active.get().id()
                    + "，先处理完订单再改状态");
        }
        // 曾被审核驳回/风控下架的商品，重新上架要再过一次审核（避免改一改就绕过审核）
        if ("onSale".equals(status) && "offShelf".equals(g.status()) && g.auditNote() != null) {
            List<String> risks = risk.scanGoods(g.title(), g.description(), g.catId(), g.price());
            String note = risks.isEmpty() ? "重新上架待复核" : "风控命中：" + String.join("；", risks);
            goods.moveToPendingReview(goodsId, note);
            return detail(goodsId, userId);
        }
        if ("onSale".equals(status) && parseImages(g.images()).isEmpty()) {
            throw BizException.conflict("请先上传实拍图再上架");
        }
        if (!status.equals(g.status())) goods.updateStatus(goodsId, status);
        return detail(goodsId, userId);
    }

    /**
     * 编辑（P9）：只有发布者本人能改；分类不可改，标签必须属于本分类。
     * 有进行中的订单时拒绝——买家看到的价格/描述会与订单对不上。
     */
    @Transactional(isolation = Isolation.READ_COMMITTED)
    public GoodsCard.Detail edit(String userId, String goodsId, Requests.EditGoods req) {
        GoodsRepository.GoodsRow g = goods.lockById(goodsId)
                .orElseThrow(() -> BizException.notFound("这件商品不在了"));
        if (!g.sellerId().equals(userId)) {
            throw BizException.forbidden("只有发布者本人能编辑这件商品");
        }
        if ("deleted".equals(g.status())) {
            throw BizException.notFound("这件商品已被删除");
        }
        if (goods.hasActiveOrder(goodsId)) {
            String activeId = orders.findActiveByGoods(goodsId).map(OrderRepository.OrderRow::id).orElse("");
            throw BizException.conflict("这件商品还有进行中的订单" + (activeId.isEmpty() ? "" : " " + activeId)
                    + "，先处理完订单再改");
        }
        if ("soldOut".equals(g.status())) throw BizException.conflict("已售商品不能再编辑");
        String wasStatus = g.status();

        MetaRepository.Category cat = meta.findAll().stream()
                .filter(c -> c.id().equals(g.catId()))
                .findFirst()
                .orElseThrow(() -> BizException.badRequest("分类不存在"));

        if (!cat.tags().contains(req.tag())) {
            throw BizException.invalid("这个标签不属于「" + cat.name() + "」",
                    Map.of("tag", "可选：" + String.join(" / ", cat.tags())));
        }

        // 分类专属字段：只收本分类定义过的键；没传的键按空值重插（不留上一次的旧值）
        Map<String, MetaRepository.Field> defs = new LinkedHashMap<>();
        cat.fields().forEach(f -> defs.put(f.key(), f));
        Map<String, String> submitted = req.fields() == null ? Map.of() : req.fields();
        for (String k : submitted.keySet()) {
            if (!defs.containsKey(k)) {
                throw BizException.badRequest("字段「" + k + "」不属于本分类，请刷新页面重试");
            }
        }

        goods.updateBasic(goodsId, req.title().trim(), req.tag(), req.price(), req.description().trim());

        goods.deleteSpecs(goodsId);
        int i = 0;
        for (MetaRepository.Field f : cat.fields()) {
            String v = submitted.getOrDefault(f.key(), "");
            goods.insertSpec(goodsId, f.key(), f.label(), v == null ? "" : v.trim(), ++i);
        }

        // images == null 表示「这次不动图」；空数组才是「删光图」
        List<String> existing = parseImages(g.images());
        List<String> imgs = req.images() == null ? existing : normalizeImages(userId, req.images(), existing);
        if (req.markers() != null || !imgs.equals(existing)) {
            var next = req.markers() == null
                    ? goods.markers(goodsId).stream().filter(point -> imgs.contains(point.imageUrl())).toList()
                    : checkedMarkers(imgs, req.markers());
            goods.replaceMarkers(goodsId, next);
        }
        if (req.images() != null) {
            goods.updateImages(goodsId, toJson(imgs));
            if (imgs.isEmpty() && !"needPhoto".equals(g.status())) {
                goods.toNeedPhoto(goodsId);      // 删光图 → 回待补图，重新计时 72 小时
            } else if (!imgs.isEmpty() && "needPhoto".equals(g.status())) {
                goods.toOnSale(goodsId);         // 补到图 → 回在售
            }
        }

        // 风控复核：编辑后命中违规词/异常低价 → 回待审核；原本就在待审核的保持待审核（不靠编辑绕过）；
        // 被驳回 / 被管理员下架（auditNote 非空）的商品修改后直接重新进入待审核，形成「驳回 → 修改 → 复审」闭环。
        List<String> risks = risk.scanGoods(req.title().trim(), req.description().trim(), g.catId(), req.price());
        String curStatus = goods.findById(goodsId).map(GoodsRepository.GoodsRow::status).orElse(g.status());
        boolean wasRejected = "offShelf".equals(wasStatus) && g.auditNote() != null;
        if ("pendingReview".equals(wasStatus) || "pendingReview".equals(curStatus)
                || (!risks.isEmpty() && !"soldOut".equals(curStatus)) || wasRejected) {
            String note = risks.isEmpty()
                    ? (g.auditNote() == null ? "修改后待重新审核" : "修改后待重新审核（原原因：" + g.auditNote() + "）")
                    : "风控命中：" + String.join("；", risks);
            goods.moveToPendingReview(goodsId, note);
            me.addNotification(userId, "你的商品《" + req.title().trim() + "》修改后进入待审核，管理员通过后才会展示");
        }

        return detail(goodsId, userId);
    }

    /**
     * 删除（P9）：软删。历史订单与聊天记录仍引用这条商品，硬删会让它们变成孤儿；
     * 删除后在广场、我的发布、详情页都不可见。有进行中订单先处理订单。
     */
    @Transactional(isolation = Isolation.READ_COMMITTED)
    public void remove(String userId, String goodsId) {
        GoodsRepository.GoodsRow g = goods.lockById(goodsId)
                .orElseThrow(() -> BizException.notFound("这件商品不在了"));
        if (!g.sellerId().equals(userId)) {
            throw BizException.forbidden("只有发布者本人能删除这件商品");
        }
        if ("deleted".equals(g.status())) {
            return;   // 幂等：重复删除不报错
        }
        if (goods.hasActiveOrder(goodsId)) {
            String activeId = orders.findActiveByGoods(goodsId).map(OrderRepository.OrderRow::id).orElse("");
            throw BizException.conflict("该商品有进行中的订单" + (activeId.isEmpty() ? "" : " " + activeId)
                    + "，无法删除（BR08）；请先处理完订单");
        }
        goods.updateStatus(goodsId, "deleted");
    }

    public CardPage myGoods(String userId, String statusParam, int page, int size) {
        // 「全部」要能看见自己已下架/待审核/已驳回的商品：搜索默认排除它们，这里显式传全量非删除状态
        String st = (statusParam == null || statusParam.isBlank())
                ? "onSale,reserved,soldOut,offShelf,needPhoto,pendingReview"
                : statusParam;
        return list(null, null, null, st, userId, "latest", page, size, userId,
                new Requests.GoodsFilter(null, null, false));
    }

    public BigDecimal priceOf(String goodsId) {
        return goods.findById(goodsId).map(GoodsRepository.GoodsRow::price).orElse(BigDecimal.ZERO);
    }
}
