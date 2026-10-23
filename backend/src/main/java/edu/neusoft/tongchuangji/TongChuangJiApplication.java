package edu.neusoft.tongchuangji;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

/**
 * 同窗集 · 校园二手交易平台 —— 服务端入口。
 *
 * 启动后可访问 http://localhost:8080/ 直接打开前端页面（同源托管，见 application.yml）。
 *
 * @EnableScheduling 是给 BR07 的定时任务用的（72 小时未补图自动下架）。
 */
@SpringBootApplication
@EnableScheduling
public class TongChuangJiApplication {

    public static void main(String[] args) {
        SpringApplication.run(TongChuangJiApplication.class, args);
    }
}
