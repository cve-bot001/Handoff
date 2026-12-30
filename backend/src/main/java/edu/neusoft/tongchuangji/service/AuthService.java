package edu.neusoft.tongchuangji.service;

import edu.neusoft.tongchuangji.common.BizException;
import edu.neusoft.tongchuangji.common.ErrorCodes;
import edu.neusoft.tongchuangji.common.Fmt;
import edu.neusoft.tongchuangji.common.Labels;
import edu.neusoft.tongchuangji.common.PasswordUtil;
import edu.neusoft.tongchuangji.common.PhoneMask;
import edu.neusoft.tongchuangji.dto.Requests;
import edu.neusoft.tongchuangji.dto.UserView;
import edu.neusoft.tongchuangji.repository.MeRepository;
import edu.neusoft.tongchuangji.repository.UserRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;

@Service
public class AuthService {

    private final UserRepository users;
    private final MeRepository me;
    /** 登录防爆破计数：Redis 共享，重启不丢、多实例一致 */
    private final LoginFailCounter fails;

    public AuthService(UserRepository users, MeRepository me, LoginFailCounter fails) {
        this.users = users;
        this.me = me;
        this.fails = fails;
    }

    @Transactional
    public UserView register(Requests.Register req) {
        users.findByPhone(req.phone()).ifPresent(u -> {
            throw BizException.conflict("这个手机号已经注册过了，直接登录吧");
        });
        String id = users.nextId();
        // 新注册：未认证、信誉未录入（null，不是 0）
        users.insert(id, req.nickname().trim(), req.campus(), "notVerified",
                null, "新同学", req.phone(), LocalDate.now(), PasswordUtil.hash(req.password()));
        return view(id);
    }

    public UserView login(Requests.Login req) {
        String key = req.phone();

        long leftSec = fails.lockedForSeconds(key);
        if (leftSec > 0) {
            throw new BizException(ErrorCodes.LOGIN_LOCKED,
                    "登录失败次数过多，请 " + ((leftSec + 59) / 60) + " 分钟后再试",
                    HttpStatus.TOO_MANY_REQUESTS);
        }

        UserRepository.UserRow u = users.findByPhone(key).orElse(null);
        if (u == null || !PasswordUtil.matches(req.password(), u.passwordHash())) {
            fails.recordFail(key);
            // 手机号不存在与密码错误给同一句提示：不给撞库者额外的信息
            throw new BizException(ErrorCodes.BAD_CREDENTIAL, "手机号或密码不对", HttpStatus.UNAUTHORIZED);
        }
        // BR17：被封禁的账号不能登录（密码正确也不放行，单独说清原因）
        if (u.banned()) {
            throw new BizException(ErrorCodes.ACCOUNT_BANNED,
                    "账号已被封禁：" + (u.banReason() == null ? "违反平台规则" : u.banReason()),
                    HttpStatus.FORBIDDEN);
        }

        fails.clear(key);
        return view(u.id());
    }

    // 验证码登录（原 S02）已按 cave 2026-10-19 的要求整体移除，登录只留密码登录与注册。

    /** 修改密码：先验当前密码，再写新散列；不重置会话，也不触发登录锁定计数 */
    @Transactional
    public void changePassword(String userId, Requests.ChangePassword req) {
        UserRepository.UserRow u = users.findById(userId)
                .orElseThrow(() -> BizException.unauthorized());
        if (!PasswordUtil.matches(req.oldPassword(), u.passwordHash())) {
            throw BizException.badRequest("当前密码不对，请重新输入");
        }
        if (req.oldPassword().equals(req.newPassword())) {
            throw BizException.badRequest("新密码不能和当前密码一样");
        }
        users.updatePassword(userId, PasswordUtil.hash(req.newPassword()));
    }

    public UserView view(String userId) {
        UserRepository.UserRow u = users.findById(userId)
                .orElseThrow(() -> BizException.unauthorized());
        return toView(u);
    }

    public UserView toView(UserRepository.UserRow u) {
        UserView.Stats stats = new UserView.Stats(
                me.countGoodsByStatus(u.id(), "onSale"),
                me.countGoodsByStatus(u.id(), "soldOut"),
                me.countFavorites(u.id()),
                me.countReviews(u.id()),
                me.countDoneOrders(u.id()));
        return new UserView(
                u.id(), u.nickname(), u.campus(),
                u.verifyStatus(), Labels.verify(u.verifyStatus()),
                // 信誉未录入时给 null，前端渲染成「未录入」而不是 0
                u.reputation(), u.levelLabel(),
                PhoneMask.mask(u.phone()),
                u.joined() == null ? "" : u.joined().toString(),
                u.grade(), u.major(), u.studentNo(), u.online(), stats,
                u.role() == null ? "user" : u.role(), u.banned(),
                u.banned() ? u.banReason() : null);
    }

    public UserView.Brief brief(String userId) {
        return users.findById(userId)
                .map(u -> new UserView.Brief(u.id(), u.nickname(), u.campus(), u.reputation(),
                        u.levelLabel(), Labels.verify(u.verifyStatus()), u.online()))
                .orElse(null);
    }

    @Transactional
    public UserView verify(String userId, Requests.Verify req) {
        users.findById(userId).orElseThrow(BizException::unauthorized);
        users.verify(userId, req.studentNo().trim(),
                req.grade() == null || req.grade().isBlank() ? null : req.grade().trim(),
                req.major() == null || req.major().isBlank() ? null : req.major().trim());
        return view(userId);
    }

    /** 需要「已认证」才能做的事（发布、私聊、下单）统一走这里，避免各处重复判断 */
    public UserRepository.UserRow requireVerified(String userId) {
        UserRepository.UserRow u = users.findById(userId).orElseThrow(BizException::unauthorized);
        if (u.banned()) {
            throw new BizException(ErrorCodes.ACCOUNT_BANNED,
                    "账号已被封禁：" + (u.banReason() == null ? "违反平台规则" : u.banReason()),
                    HttpStatus.FORBIDDEN);
        }
        if (!"verified".equals(u.verifyStatus())) {
            throw BizException.forbidden("先完成学生认证，才能发布商品和私聊");
        }
        return u;
    }

    public String phoneOf(String userId) {
        return users.findById(userId).map(UserRepository.UserRow::phone).orElse(null);
    }

    public String mask(String phone) {
        return PhoneMask.mask(phone);
    }

    public String formatJoined(LocalDate d) {
        return d == null ? "" : d.toString();
    }

    /** 让其它 Service 也能用同一套金额格式（避免各自实现） */
    public String money(java.math.BigDecimal v) {
        return Fmt.money(v);
    }
}
