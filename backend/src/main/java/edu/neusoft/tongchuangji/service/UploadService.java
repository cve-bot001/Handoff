package edu.neusoft.tongchuangji.service;

import edu.neusoft.tongchuangji.common.BizException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * 商品图上传。
 *
 * 存储口径（刻意简单）：
 *   · 存本地磁盘 `uploads/g/`（相对工作目录，也就是 server/），不走数据库 BLOB ——
 *     图片是文件该待的地方，库里的 goods.images 只存路径。
 *   · 文件名用 UUID，不用客户端传来的名字 —— 避免路径拼接和重名覆盖。
 *   · 只收 jpeg/png/webp，单张 ≤5MB，超了直接 400 并说人话。
 *   · 谁能传：登录（拦截器保证）＋ 已完成学生认证（BR01，发布的人才有资格传图）。
 *
 * 对外只吐一个相对 URL（/uploads/g/xxx.jpg），前端随发布一起提交，
 * 服务端再用白名单正则校验路径，客户端塞不进任意路径。
 */
@Service
public class UploadService {

    /** 扩展名白名单：内容类型与扩展名都要对得上，别只信其中一个 */
    private static final Map<String, String> ALLOWED = Map.of(
            "image/jpeg", ".jpg",
            "image/png", ".png",
            "image/webp", ".webp");

    private static final long MAX_BYTES = 5L * 1024 * 1024;

    private final AuthService auth;

    @Value("${app.upload.dir:uploads/g}")
    private String uploadDir;

    public UploadService(AuthService auth) {
        this.auth = auth;
    }

    public record Uploaded(String url, String fileName, long size) {
    }

    public Uploaded save(String userId, MultipartFile file) {
        auth.requireVerified(userId);

        if (file == null || file.isEmpty()) {
            throw BizException.badRequest("请选择一张图片");
        }
        if (file.getSize() > MAX_BYTES) {
            throw BizException.badRequest("图片不能超过 5MB");
        }
        String ext = ALLOWED.get(file.getContentType());
        if (ext == null) {
            throw BizException.badRequest("只支持 JPG / PNG / WebP 格式的图片");
        }
        // 扩展名与文件名对不上也拒：伪装成 .jpg 的脚本别想过
        String original = file.getOriginalFilename() == null ? "" : file.getOriginalFilename().toLowerCase();
        if (!(original.endsWith(".jpg") || original.endsWith(".jpeg")
                || original.endsWith(".png") || original.endsWith(".webp"))) {
            throw BizException.badRequest("图片文件名不对，请重新选择");
        }

        try {
            Path dir = Path.of(uploadDir);
            Files.createDirectories(dir);
            String name = UUID.randomUUID().toString().replace("-", "") + ext;
            Path target = dir.resolve(name).normalize();
            // 双保险：解析出来必须还在上传目录里
            if (!target.startsWith(Path.of(uploadDir).normalize())) {
                throw BizException.badRequest("保存位置不合法");
            }
            try (var in = file.getInputStream()) {
                Files.copy(in, target, StandardCopyOption.REPLACE_EXISTING);
            }
            return new Uploaded("/uploads/g/" + name, name, file.getSize());
        } catch (IOException e) {
            throw BizException.badRequest("图片保存失败，请重试");
        }
    }
}
