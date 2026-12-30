package edu.neusoft.tongchuangji.controller;

import edu.neusoft.tongchuangji.common.ApiResponse;
import edu.neusoft.tongchuangji.common.SessionUtil;
import edu.neusoft.tongchuangji.dto.ConversationItem;
import edu.neusoft.tongchuangji.dto.Requests;
import edu.neusoft.tongchuangji.service.ChatService;
import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/conversations")
public class ChatController {

    private final ChatService chat;

    public ChatController(ChatService chat) {
        this.chat = chat;
    }

    @GetMapping
    public ApiResponse<List<ConversationItem>> list(HttpSession session) {
        return ApiResponse.ok(chat.conversations(SessionUtil.currentUserId(session)));
    }

    /** 读消息会把对方发来的标记成已读，未读角标随之归零 */
    @GetMapping("/{id}/messages")
    public ApiResponse<ChatService.MessagePage> messages(@PathVariable String id, HttpSession session) {
        return ApiResponse.ok(chat.messages(SessionUtil.currentUserId(session), id));
    }

    @PostMapping("/{id}/messages")
    public ApiResponse<ConversationItem.Message> send(@PathVariable String id,
                                                      @Valid @RequestBody Requests.SendMessage req,
                                                      HttpSession session) {
        return ApiResponse.ok(chat.send(SessionUtil.currentUserId(session), id, req));
    }

    /** 议价：同一方最多 3 轮，用满后服务端会给明确理由 */
    @PostMapping("/{id}/bargain")
    public ApiResponse<ConversationItem.Message> bargain(@PathVariable String id,
                                                         @Valid @RequestBody Requests.Bargain req,
                                                         HttpSession session) {
        return ApiResponse.ok(chat.bargain(SessionUtil.currentUserId(session), id, req));
    }

    @PostMapping("/{id}/bargain/{messageId}/accept")
    public ApiResponse<Void> accept(@PathVariable String id, @PathVariable long messageId, HttpSession session) {
        chat.accept(SessionUtil.currentUserId(session), id, messageId);
        return ApiResponse.ok();
    }

    /** 从商品或求购开聊，复用双方围绕同一条记录的会话。 */
    @PostMapping("/open")
    public ApiResponse<Map<String, String>> open(@RequestBody Requests.OpenChat req, HttpSession session) {
        String me = SessionUtil.currentUserId(session);
        String convId = chat.openWith(me, req);
        return ApiResponse.ok(Map.of("convId", convId));
    }
}
