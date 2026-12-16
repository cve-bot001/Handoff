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

    /** 登录防爆破：同一手机号连续失败 5 次锁 10 分钟（内存计数，重启即清，够本课程场景） */
    private static final int MAX_LOGIN_FAILS = 5;
    private static final long LOGIN_LOCK_MS = 10 * 60 * 1000L;

    private final java.util.concurrent.ConcurrentHashMap<String, LoginAttempt> loginFails =
            new java.util.concurrent.ConcurrentHashMap<>();

    private static final class LoginAttempt {
        int count;
        long lockUntil;

        LoginAttempt(int count, long lockUntil) {
            this.count = count;
            this.lockUntil = lockUntil;
        }
    }

    private final UserRepository users;
    private final MeRepository me;

    public AuthService(UserRepository users, MeRepository me) {
        this.users = users;
        this.me = me;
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
        long now = System.currentTimeMillis();

        LoginAttempt attempt = loginFails.get(key);
        if (attempt != null && attempt.lockUntil > now) {
            long leftSec = (attempt.lockUntil - now + 999) / 1000;
            throw new BizException(ErrorCodes.LOGIN_LOCKED,
                    "登录失败次数过多，请 " + ((leftSec + 59) / 60) + " 分钟后再试",
                    HttpStatus.TOO_MANY_REQUESTS);
        }

        UserRepository.UserRow u = users.findByPhone(key).orElse(null);
        if (u == null || !PasswordUtil.matches(req.password(), u.passwordHash())) {
            recordLoginFail(key);
            // 手机号不存在与密码错误给同一句提示：不给撞库者额外的信息
            throw new BizException(ErrorCodes.BAD_CREDENTIAL, "手机号或密码不对", HttpStatus.UNAUTHORIZED);
        }
        // BR17：被封禁的账号不能登录（密码正确也不放行，单独说清原因）
        if (u.banned()) {
            throw new BizException(ErrorCodes.ACCOUNT_BANNED,
                    "账号已被封禁：" + (u.banReason() == null ? "违反平台规则" : u.banReason()),
                    HttpStatus.FORBIDDEN);
        }

        loginFails.remove(key);
        return view(u.id());
    }

    private void recordLoginFail(String phone) {
        loginFails.compute(phone, (k, v) -> {
            int next = (v == null ? 0 : v.count) + 1;
            if (next >= MAX_LOGIN_FAILS) {
                // 锁定期内计数归零；解锁后重新从 0 开始
                return new LoginAttempt(0, System.currentTimeMillis() + LOGIN_LOCK_MS);
            }
            return new LoginAttempt(next, 0L);
        });
    }

    // 验证码登录（原 S02）已按 cave 2026-10-19 的要求整体移除，登录只留密码登录与注册。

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
