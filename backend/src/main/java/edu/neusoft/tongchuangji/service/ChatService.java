package edu.neusoft.tongchuangji.service;

import edu.neusoft.tongchuangji.common.BizException;
import edu.neusoft.tongchuangji.common.Fmt;
import edu.neusoft.tongchuangji.common.Labels;
import edu.neusoft.tongchuangji.dto.ConversationItem;
import edu.neusoft.tongchuangji.dto.Requests;
import edu.neusoft.tongchuangji.repository.ChatRepository;
import edu.neusoft.tongchuangji.repository.GoodsRepository;
import edu.neusoft.tongchuangji.repository.MeRepository;
import edu.neusoft.tongchuangji.repository.UserRepository;
import edu.neusoft.tongchuangji.repository.TradeOfferRepository;
import edu.neusoft.tongchuangji.ws.RealtimeEvent;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
public class ChatService {

    /** 议价轮次上限：同一方在同一会话里最多发起 3 次（BR） */
    public static final int BARGAIN_ROUND_LIMIT = 3;

    private final ChatRepository chat;
    private final UserRepository users;
    private final GoodsRepository goods;
    private final MeRepository me;
    private final AuthService auth;
    private final RiskControl risk;
    private final ApplicationEventPublisher events;
    private final TradeOfferRepository offers;
    private final TradeOfferService trade;

    public ChatService(ChatRepository chat, UserRepository users, GoodsRepository goods,
                       MeRepository me, AuthService auth, RiskControl risk,
                       ApplicationEventPublisher events, TradeOfferRepository offers, TradeOfferService trade) {
        this.chat = chat;
        this.users = users;
        this.goods = goods;
        this.me = me;
        this.auth = auth;
        this.risk = risk;
        this.events = events;
        this.offers = offers;
        this.trade = trade;
    }

    // ---------------- 会话列表 ----------------

    public List<ConversationItem> conversations(String userId) {
        List<ChatRepository.ConversationView> views = chat.listConversations(userId);

        Set<String> peerIds = views.stream().map(ChatRepository.ConversationView::peerId)
                .collect(Collectors.toSet());
        Map<String, UserRepository.UserRow> peerMap = users.findByIds(peerIds).stream()
                .collect(Collectors.toMap(UserRepository.UserRow::id, Function.identity()));

        Set<String> goodsIds = views.stream().map(ChatRepository.ConversationView::goodsId)
                .filter(java.util.Objects::nonNull).collect(Collectors.toSet());
        Map<String, GoodsRepository.GoodsRow> goodsMap = goodsIds.stream()
                .map(goods::findById)
                .filter(java.util.Optional::isPresent)
                .map(java.util.Optional::get)
                .collect(Collectors.toMap(GoodsRepository.GoodsRow::id, Function.identity()));

        List<ConversationItem> out = new ArrayList<>(views.size());
        for (ChatRepository.ConversationView v : views) {
            UserRepository.UserRow peer = peerMap.get(v.peerId());
            GoodsRepository.GoodsRow g = v.goodsId() == null ? null : goodsMap.get(v.goodsId());
            String name = peer == null ? "已注销用户" : peer.nickname();
            out.add(new ConversationItem(
                    v.id(), v.peerId(), name,
                    peer == null ? "" : peer.campus(),
                    name.isEmpty() ? "同" : name.substring(0, 1),
                    v.peerOnline(),
                    v.goodsId(),
                    g == null ? null : g.title(),
                    g == null ? null : g.cover(),
                    g == null ? null : g.price(),
                    v.wantId(), v.wantTitle(),
                    v.unread(),
                    v.lastText(), v.lastType(),
                    v.lastAt() == null ? "" : v.lastAt().toString(),
                    Fmt.timeText(v.lastAt())));
        }
        return out;
    }

    // ---------------- 消息 ----------------

    public record MessagePage(String convId, ConversationItem head, List<ConversationItem.Message> messages,
                              boolean counterpartVerified, int myBargainUsed, int bargainLimit,
                              String riskHint, WantContext want) {
    }

    public record WantContext(String rangeText, String description, boolean open, boolean mine, String title) {
    }

    /** 读消息顺带标记已读：打开就算看过，这与「未读角标」是同一件事的两面 */
    @Transactional
    public MessagePage messages(String userId, String convId) {
        ChatRepository.ConversationRow c = requireParticipant(userId, convId);
        chat.markRead(convId, userId);

        List<ChatRepository.MessageRow> rows = chat.listMessages(convId);
        Map<String, UserRepository.UserRow> uMap = users.findByIds(Set.of(c.userA(), c.userB())).stream()
                .collect(Collectors.toMap(UserRepository.UserRow::id, Function.identity()));

        String peerId = c.userA().equals(userId) ? c.userB() : c.userA();
        UserRepository.UserRow peer = uMap.get(peerId);
        GoodsRepository.GoodsRow g = c.goodsId() == null ? null
                : goods.findById(c.goodsId()).orElse(null);

        Map<Long, ConversationItem.Offer> available = offers.forConversation(convId);
        List<ConversationItem.Message> msgs = rows.stream()
                .map(m -> toMessage(userId, m, available.get(m.id())))
                .toList();

        ConversationItem head = new ConversationItem(
                c.id(), peerId, peer == null ? "已注销用户" : peer.nickname(),
                peer == null ? "" : peer.campus(),
                peer == null ? "同" : peer.nickname().substring(0, 1),
                peer != null && peer.online(),
                c.goodsId(), g == null ? null : g.title(), g == null ? null : g.cover(),
                g == null ? null : g.price(), c.wantId(), c.wantTitle(), 0,
                msgs.isEmpty() ? "" : (msgs.get(msgs.size() - 1).text() == null ? "" : msgs.get(msgs.size() - 1).text()),
                msgs.isEmpty() ? "text" : msgs.get(msgs.size() - 1).type(),
                "", "");

        // 风控提示（S33）：会话里出现站外引流/私下转账关键词 → 只提示、不拦截发送
        boolean offsite = rows.stream().anyMatch(m -> risk.offsiteRisk(m.text()));
        String riskHint = offsite
                ? "请勿脱离平台交易：对话中出现了站外引流或私下转账关键词，请坚持平台内模拟托管与校内面交"
                : null;
        WantContext want = c.wantId() == null ? null : me.findWant(c.wantId())
                .map(w -> new WantContext(Fmt.rangeText(w.rangeMin(), w.rangeMax()), w.description(), w.open(), userId.equals(w.byUserId()), w.title()))
                .orElse(null);
        return new MessagePage(convId, head, msgs,
                peer == null || "verified".equals(peer.verifyStatus()),
                chat.countBargainRounds(convId, userId), BARGAIN_ROUND_LIMIT, riskHint, want);
    }

    private ConversationItem.Message toMessage(String me, ChatRepository.MessageRow m, ConversationItem.Offer offer) {
        return new ConversationItem.Message(
                m.id(), m.fromId(), me.equals(m.fromId()), m.type(), m.text(),
                m.price(), m.round(), "bargain".equals(m.type()) ? BARGAIN_ROUND_LIMIT : null,
                m.state(), Labels.bargainState(m.state()),
                m.createdAt() == null ? "" : m.createdAt().toString(),
                Fmt.chatTime(m.createdAt()), offer);
    }

    // ---------------- 发消息 ----------------

    @Transactional
    public ConversationItem.Message send(String userId, String convId, Requests.SendMessage req) {
        ChatRepository.ConversationRow c = requireParticipant(userId, convId);
        auth.requireVerified(userId);
        if (c.wantId() != null) {
            chat.countFirstWantResponse(convId, userId);
        }
        chat.insertMessage(convId, userId, "text", req.text().trim(), null, null, null);
        List<ChatRepository.MessageRow> rows = chat.listMessages(convId);
        ConversationItem.Message msg = toMessage(userId, rows.get(rows.size() - 1), null);
        pushToPeer(c, userId, convId, msg);
        return msg;
    }

    /**
     * 议价。
     * 上限按「同一方在同一会话里的议价条数」算：到顶就明确告诉用户为什么不能再发，
     * 而不是让按钮失灵却不说原因。
     */
    @Transactional(isolation = Isolation.READ_COMMITTED)
    public ConversationItem.Message bargain(String userId, String convId, Requests.Bargain req) {
        ChatRepository.ConversationRow c = requireParticipant(userId, convId);
        auth.requireVerified(userId);

        int used = chat.countBargainRounds(convId, userId);
        if (used >= BARGAIN_ROUND_LIMIT) {
            throw BizException.conflict("议价已经用满 " + BARGAIN_ROUND_LIMIT
                    + " 轮了，可以直接下单，或者继续用文字聊");
        }

        BigDecimal price = req.price();
        String goodsId = c.goodsId();
        if (req.goodsId() != null) {
            if (goodsId != null && !goodsId.equals(req.goodsId())) {
                throw BizException.badRequest("不能在商品会话中替换商品");
            }
            if (goodsId == null) {
                if (c.wantId() == null) throw BizException.conflict("历史话题无法关联实物");
                var want = me.lockWant(c.wantId()).orElseThrow(() -> BizException.notFound("求购不存在"));
                if (!want.open()) throw BizException.conflict("求购已关闭，不能再关联实物");
                if (userId.equals(want.byUserId())) throw BizException.forbidden("求购者不能给自己报价");
                goodsId = req.goodsId();
            }
        }
        GoodsRepository.GoodsRow item = null;
        if (goodsId != null) {
            item = goods.lockById(goodsId).orElseThrow(() -> BizException.notFound("商品不存在"));
            if (c.wantId() != null && !item.sellerId().equals(userId)) {
                throw BizException.forbidden("只能关联自己发布的商品");
            }
            if (!"onSale".equals(item.status()) && req.goodsId() != null) {
                throw BizException.conflict("只能关联仍在售的商品");
            }
            if (price.compareTo(item.price()) > 0) {
                throw BizException.badRequest("出价不能高于挂牌价 " + Fmt.money(item.price()));
            }
        }

        int round = used + 1;
        String text = "出价 " + Fmt.money(price) + "（第 " + round + " 轮）";
        if (c.wantId() != null) {
            chat.countFirstWantResponse(convId, userId);
        }
        chat.insertMessage(convId, userId, "bargain", text, price, round, "pending");
        List<ChatRepository.MessageRow> rows = chat.listMessages(convId);
        ChatRepository.MessageRow last = rows.get(rows.size() - 1);
        ConversationItem.Offer offer = null;
        if (item != null && "onSale".equals(item.status())) {
            String buyerId = item.sellerId().equals(c.userA()) ? c.userB() : c.userA();
            offers.issue(convId, last.id(), goodsId, c.wantId(), buyerId);
            offer = offers.find(last.id()).orElseThrow().detail();
        }
        ConversationItem.Message msg = toMessage(userId, last, offer);
        pushToPeer(c, userId, convId, msg);
        return msg;
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public void accept(String userId, String convId, long messageId) {
        auth.requireVerified(userId);
        ChatRepository.ConversationRow c = requireParticipant(userId, convId);
        trade.accept(userId, convId, messageId);
        pushToPeer(c, userId, convId, null);
    }

    /** 聊天消息只推送给对端；发送方自己已有本地渲染，不重复推 */
    private void pushToPeer(ChatRepository.ConversationRow c, String from, String convId,
                            ConversationItem.Message msg) {
        String peer = c.userA().equals(from) ? c.userB() : c.userA();
        events.publishEvent(new RealtimeEvent(peer, RealtimeEvent.CHAT, Map.of(
                "convId", convId,
                "from", from,
                "message", msg == null ? Map.of() : msg)));
    }

    // ---------------- 开新会话 ----------------

    // 对同一商品或求购的请求等到行锁后，需要读到前一笔事务刚提交的会话。
    @Transactional(isolation = Isolation.READ_COMMITTED)
    public String openWith(String userId, Requests.OpenChat req) {
        auth.requireVerified(userId);

        String goodsId = req.goodsId();
        if (goodsId != null && !goodsId.isBlank()) {
            String peerId = goods.lockSellerId(goodsId)
                    .orElseThrow(() -> BizException.notFound("这件商品不在了"));
            if (peerId.equals(userId)) {
                throw BizException.badRequest("这是你自己发布的商品，不用和自己聊");
            }
            return chat.findBetween(userId, peerId, goodsId, null)
                    .orElseGet(() -> {
                        String id = chat.nextConvId();
                        chat.insertConversation(id, userId, peerId, goodsId, null, null);
                        return id;
                    });
        }

        // 求购广场：围绕「这条求购」和发布者开一个会话，goods_id 为空、want_title 存诉求
        String wantId = req.wantId();
        if (wantId == null || wantId.isBlank()) {
            throw BizException.badRequest("缺少要沟通的对象");
        }
        MeRepository.WantRow w = me.lockWant(wantId)
                .orElseThrow(() -> BizException.notFound("这条求购不在了"));
        if (!w.open()) {
            throw BizException.conflict("这条求购已关闭，请刷新求购广场");
        }
        if (w.byUserId().equals(userId)) {
            throw BizException.badRequest("这是你自己发布的求购");
        }
        final String peerId = w.byUserId();
        final String title = w.title();
        return chat.findBetween(userId, peerId, null, w.id())
                .orElseGet(() -> {
                    String id = chat.nextConvId();
                    chat.insertConversation(id, userId, peerId, null, w.id(), title);
                    return id;
                });
    }

    public int unreadTotal(String userId) {
        return chat.countUnreadTotal(userId);
    }

    private ChatRepository.ConversationRow requireParticipant(String userId, String convId) {
        ChatRepository.ConversationRow c = chat.lockConversation(convId)
                .orElseThrow(() -> BizException.notFound("这个会话不在了"));
        // 不是参与方就直接拒绝——别人的私聊内容不该因为猜到编号就能读到
        if (!c.userA().equals(userId) && !c.userB().equals(userId)) {
            throw BizException.forbidden("这不是你的会话");
        }
        return c;
    }

    /** 会话里与我相关的对端（订单/通知里也会用到） */
    public Set<String> peersOf(String userId) {
        return chat.listConversations(userId).stream()
                .map(ChatRepository.ConversationView::peerId)
                .collect(Collectors.toCollection(HashSet::new));
    }
}
