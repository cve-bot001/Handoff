package edu.neusoft.tongchuangji.service;

import edu.neusoft.tongchuangji.repository.GoodsRepository;
import edu.neusoft.tongchuangji.repository.MeRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

/**
 * BR07 的兑现：发布时没传实物图的商品进「待补图」，72 小时内不补就自动下架。
 *
 * 之前这条规则只写在界面文案里，没有任何代码执行它——商品会永远挂在「待补图」。
 * 现在每小时扫一次；应用启动 30 秒后也扫一次，把停机期间过期的补处理掉。
 */
@Component
public class GoodsExpiryJob {

    private static final Logger log = LoggerFactory.getLogger(GoodsExpiryJob.class);
    private static final int PHOTO_DEADLINE_HOURS = 72;

    private final GoodsRepository goods;
    private final MeRepository me;

    public GoodsExpiryJob(GoodsRepository goods, MeRepository me) {
        this.goods = goods;
        this.me = me;
    }

    @Scheduled(fixedDelay = 3_600_000L, initialDelay = 30_000L)
    @Transactional
    public void offShelfExpired() {
        List<GoodsRepository.GoodsRow> expired = goods.findExpiredNeedPhoto(PHOTO_DEADLINE_HOURS);
        for (GoodsRepository.GoodsRow g : expired) {
            goods.updateStatus(g.id(), "offShelf");
            me.addNotification(g.sellerId(),
                    "你的商品「" + g.title() + "」超过 72 小时未补实物图，已自动下架（BR07）。补图后可重新上架。");
        }
        if (!expired.isEmpty()) {
            log.info("[BR07] 自动下架 {} 件超时未补图的商品", expired.size());
        }
    }
}
