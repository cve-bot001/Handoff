package edu.neusoft.tongchuangji.controller;

import edu.neusoft.tongchuangji.common.ApiResponse;
import edu.neusoft.tongchuangji.common.SessionUtil;
import edu.neusoft.tongchuangji.service.UploadService;
import jakarta.servlet.http.HttpSession;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/**
 * 商品图上传：POST /api/uploads（multipart，字段名 file）。
 * 登录由拦截器保证；未认证 403 在服务里判（BR01）。
 * 返回的 url 随发布/补图一起提交，服务端会再用白名单校验一遍。
 */
@RestController
@RequestMapping("/api/uploads")
public class UploadController {

    private final UploadService uploads;

    public UploadController(UploadService uploads) {
        this.uploads = uploads;
    }

    @PostMapping
    public ApiResponse<UploadService.Uploaded> upload(@RequestParam("file") MultipartFile file,
                                                      HttpSession session) {
        String me = SessionUtil.currentUserId(session);
        return ApiResponse.ok(uploads.save(me, file));
    }
}
