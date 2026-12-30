package edu.neusoft.tongchuangji.service;

import edu.neusoft.tongchuangji.repository.WantMatchRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
public class WantAlertJob {
    private static final Logger log = LoggerFactory.getLogger(WantAlertJob.class);
    private final WantMatchRepository repo;
    private final WantMatchService service;

    public WantAlertJob(WantMatchRepository repo, WantMatchService service) {
        this.repo = repo;
        this.service = service;
    }

    @Scheduled(fixedDelayString = "${app.alert.scan-ms:15000}", initialDelayString = "${app.alert.scan-ms:15000}")
    public void scan() {
        for (String id : repo.watchedIds()) {
            try {
                service.notifyNew(id);
            } catch (RuntimeException e) {
                log.warn("求购 {} 提醒未完成，下轮重试", id, e);
            }
        }
    }
}
