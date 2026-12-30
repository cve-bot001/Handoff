package edu.neusoft.tongchuangji.service;

import edu.neusoft.tongchuangji.common.BizException;
import edu.neusoft.tongchuangji.repository.ChatRepository;
import edu.neusoft.tongchuangji.repository.GoodsRepository;
import edu.neusoft.tongchuangji.repository.MeRepository;
import edu.neusoft.tongchuangji.repository.TradeOfferRepository;
import edu.neusoft.tongchuangji.repository.TradeOfferRepository.Offer;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;

/** 确认、核销凭据均在调用方的业务事务内。锁顺序与发报价一致：会话、求购、商品。 */
@Service
@Transactional(propagation = Propagation.MANDATORY)
public class TradeOfferService {

    private final TradeOfferRepository offers;
    private final ChatRepository chat;
    private final MeRepository me;
    private final GoodsRepository goods;

    public TradeOfferService(TradeOfferRepository offers, ChatRepository chat, MeRepository me, GoodsRepository goods) {
        this.offers = offers;
        this.chat = chat;
        this.me = me;
        this.goods = goods;
    }

    public void accept(String seller, String convId, long messageId) {
        Offer offer = find(messageId);
        if (!seller.equals(offer.detail().sellerId()) || !offer.convId().equals(convId)
                || !offer.fromId().equals(offer.detail().buyerId())) {
            throw BizException.forbidden("只有商品卖家可以接受本会话中买家的出价");
        }
        lockAndCheck(offer);
        if (!offers.accept(messageId)) {
            throw BizException.conflict("这次出价已处理，请刷新会话");
        }
        me.addNotification(offer.detail().buyerId(), "卖家已同意《" + offer.detail().goodsTitle()
                + "》的出价，请在聊天中核对实物并下单。议价不预留商品。");
    }

    /** 订单价格只能从已锁定的会话消息读取，不能从浏览器传入。 */
    public BigDecimal checkout(String buyer, String goodsId, long messageId) {
        Offer offer = find(messageId);
        if (!buyer.equals(offer.detail().buyerId()) || !goodsId.equals(offer.detail().goodsId())) {
            throw BizException.forbidden("该报价不属于本次购买");
        }
        Offer current = lockAndCheck(offer);
        if (!current.fromId().equals(current.detail().sellerId()) && !"accepted".equals(current.state())) {
            throw BizException.conflict("请等卖家接受出价后再下单");
        }
        return current.price();
    }

    public void bind(long messageId, String orderId) {
        if (!offers.consume(messageId, orderId)) {
            throw BizException.conflict("该报价已过期或使用过，请重新协商");
        }
    }

    private Offer find(long id) {
        return offers.find(id).orElseThrow(() -> BizException.notFound("这条消息没有可交易的实物报价"));
    }

    private Offer lockAndCheck(Offer offer) {
        chat.lockConversation(offer.convId()).orElseThrow(() -> BizException.notFound("会话不存在"));
        if (offer.wantId() != null) {
            me.lockWant(offer.wantId()).orElseThrow(() -> BizException.notFound("求购不存在"));
            if (offers.hasActiveOrder(offer.wantId())) {
                throw BizException.conflict("这条求购已有进行中的订单");
            }
        }
        goods.lockSellerId(offer.detail().goodsId()).orElseThrow(() -> BizException.notFound("商品不存在"));
        Offer current = find(offer.id());
        if (!current.detail().usable()) {
            throw BizException.conflict("报价已失效，商品或求购可能已变更，请重新协商");
        }
        return current;
    }
}
