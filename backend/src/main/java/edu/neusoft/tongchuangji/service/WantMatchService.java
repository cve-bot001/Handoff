package edu.neusoft.tongchuangji.service;

import edu.neusoft.tongchuangji.common.BizException;
import edu.neusoft.tongchuangji.common.Fmt;
import edu.neusoft.tongchuangji.dto.Requests;
import edu.neusoft.tongchuangji.repository.MeRepository;
import edu.neusoft.tongchuangji.repository.MeRepository.WantRow;
import edu.neusoft.tongchuangji.repository.WantMatchRepository;
import edu.neusoft.tongchuangji.repository.WantMatchRepository.Candidate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.Comparator;
import java.util.List;

@Service
public class WantMatchService {
    public record Item(String id, String title, BigDecimal price) {}
    public record Preview(int revision, String title, String rangeText, String campus,
                          String topic, List<String> specs, boolean enabled,
                          boolean systemNotices, int total, List<Item> items) {}

    private final MeRepository me;
    private final AuthService auth;
    private final WantMatchRepository matches;

    public WantMatchService(MeRepository me, AuthService auth, WantMatchRepository matches) {
        this.me = me;
        this.auth = auth;
        this.matches = matches;
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Preview preview(String userId, String wantId) {
        var w = requireOwner(userId, me.findWant(wantId).orElseThrow(() -> BizException.notFound("求购不存在")));
        return describe(w, w.alertEnabled(), false);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Preview toggle(String userId, String wantId, Requests.WantAlert req) {
        var w = requireOwner(userId, me.lockWant(wantId).orElseThrow(() -> BizException.notFound("求购不存在")));
        if (w.revision() != req.revision()) throw BizException.conflict("求购内容已更新，请重新核对匹配条件");
        boolean first = req.enabled() && !w.alertEnabled();
        var preview = describe(w, req.enabled(), first);
        if (w.alertEnabled() != req.enabled()) matches.setEnabled(wantId, req.enabled());
        return preview;
    }

    private WantRow requireOwner(String userId, WantRow w) {
        if (!userId.equals(w.byUserId())) throw BizException.forbidden("只能查看或更改自己的找物提醒");
        if (!w.open()) throw BizException.conflict("求购已关闭，提醒已停止");
        return w;
    }

    private Preview describe(WantRow w, boolean enabled, boolean first) {
        var profile = WantMatcher.parse(w.title(), w.description());
        var owner = auth.requireVerified(w.byUserId());
        boolean notices = me.settings(w.byUserId()).notifySystem();
        if (first && !notices) throw BizException.conflict("请先在设置里开启系统通知");
        if (first && profile == null) throw BizException.conflict("暂时无法确认品名，请编辑求购后再试");
        var items = find(w, profile, false);
        if (first) {
            // 当前已有的匹配直接展示，只有今后新符合条件的商品才单独发通知。
            items.stream().sorted(Comparator.comparing(Candidate::id))
                    .forEach(item -> matches.markSeen(w.byUserId(), item.id(), w.id(), false));
        }
        return new Preview(w.revision(), w.title(), Fmt.rangeText(w.rangeMin(), w.rangeMax()),
                owner.campus(), profile == null ? null : profile.topic(),
                profile == null ? List.of() : profile.specs(), enabled, notices, items.size(),
                items.stream().limit(8).map(g -> new Item(g.id(), g.title(), g.price())).toList());
    }

    private List<Candidate> find(WantRow w, WantMatcher.Profile profile, boolean unseenOnly) {
        if (profile == null) return List.of();
        return matches.candidates(w.id(), unseenOnly).stream()
                .filter(g -> profile.accepts(WantMatcher.parse(g.title(), g.details()))).toList();
    }

    /** 每条求购独立事务，多实例扫描同一条时先锁求购，再按商品编号核对库存。 */
    @Transactional(isolation = Isolation.READ_COMMITTED)
    public void notifyNew(String wantId) {
        var w = me.lockWant(wantId).orElse(null);
        if (w == null || !w.open() || !w.alertEnabled()) return;
        var profile = WantMatcher.parse(w.title(), w.description());
        var items = find(w, profile, true).stream().sorted(Comparator.comparing(Candidate::id))
                .filter(matches::stillAvailable)
                .filter(g -> matches.markSeen(w.byUserId(), g.id(), w.id(), true)).toList();
        for (var g : items) {
            me.addNotification(w.byUserId(), "到货提醒 · " + g.id() + "《" + g.title() + "》¥"
                    + g.price().stripTrailingZeros().toPlainString() + "，符合你在本校区的“"
                    + profile.topic() + "”求购。请核对成色与规格。");
        }
    }
}
