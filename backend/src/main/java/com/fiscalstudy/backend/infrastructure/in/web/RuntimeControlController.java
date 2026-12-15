package com.fiscalstudy.backend.infrastructure.in.web;

import com.fiscalstudy.backend.infrastructure.config.DatabasePaths;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/** Opt-in, token-protected lifecycle control for the process owned by the local launcher. */
@RestController
@RequestMapping("/api/v1/system/runtime")
@ConditionalOnProperty(name="fiscalstudy.runtime-control.enabled", havingValue="true")
public class RuntimeControlController {
    private final DatabasePaths paths;
    private final ConfigurableApplicationContext context;
    private final String runId, origin;
    private final AtomicBoolean stopping = new AtomicBoolean();

    public RuntimeControlController(DatabasePaths paths, ConfigurableApplicationContext context,
            @Value("${fiscalstudy.runtime-id:}") String runId,
            @Value("${fiscalstudy.event-origin:REAL_STUDY}") String origin) {
        if (runId.isBlank()) throw new IllegalArgumentException("Runtime control requires a unique runtime-id");
        this.paths=paths; this.context=context; this.runId=runId; this.origin=origin;
    }
    @GetMapping public Map<String,Object> identity() {
        return Map.of("runId",runId,"origin",origin,"pid",ProcessHandle.current().pid(),
                "operationalDatabase",paths.mainDatabase().toString(),"stagingDatabase",paths.stagingDatabase().toString(),
                "backups",paths.backupDirectory().toString(),"materials",paths.acervoRoot().toString(),
                "project",paths.projectRoot().toString());
    }
    @PostMapping("/shutdown") public Map<String,Object> shutdown(@RequestBody Map<String,String> request) {
        if (!runId.equals(request.get("runId"))) throw new ResponseStatusException(HttpStatus.CONFLICT);
        if (stopping.compareAndSet(false,true)) {
            var executor=Executors.newSingleThreadScheduledExecutor();
            executor.schedule(() -> { try { context.close(); } finally { executor.shutdown(); } },250,TimeUnit.MILLISECONDS);
        }
        return Map.of("status","SHUTDOWN_REQUESTED","runId",runId);
    }
}
