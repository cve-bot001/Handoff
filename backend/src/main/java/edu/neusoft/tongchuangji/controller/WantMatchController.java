package edu.neusoft.tongchuangji.controller;

import edu.neusoft.tongchuangji.common.ApiResponse;
import edu.neusoft.tongchuangji.common.SessionUtil;
import edu.neusoft.tongchuangji.dto.Requests;
import edu.neusoft.tongchuangji.service.WantMatchService;
import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/me/wants/{id}")
public class WantMatchController {
    private final WantMatchService matches;

    public WantMatchController(WantMatchService matches) {
        this.matches = matches;
    }

    @GetMapping("/matches")
    public ApiResponse<WantMatchService.Preview> preview(@PathVariable String id, HttpSession session) {
        return ApiResponse.ok(matches.preview(SessionUtil.currentUserId(session), id));
    }

    @PutMapping("/alert")
    public ApiResponse<WantMatchService.Preview> alert(@PathVariable String id,
                                                      @Valid @RequestBody Requests.WantAlert req,
                                                      HttpSession session) {
        return ApiResponse.ok(matches.toggle(SessionUtil.currentUserId(session), id, req));
    }
}
