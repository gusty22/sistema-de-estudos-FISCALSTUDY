package com.fiscalstudy.backend.application;

import com.fiscalstudy.backend.infrastructure.config.DatabasePaths;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.util.ReflectionTestUtils;
import java.nio.file.Path;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class IngestionShutdownTest {
    @TempDir Path data;
    @Test void closingContextStopsOnlyOwnedExtractionAndPersistsCancellation() throws Exception {
        var paths=new DatabasePaths(new MockEnvironment().withProperty("fiscalstudy.data-dir",data.toString()));
        Process child=new ProcessBuilder(System.getenv().getOrDefault("FISCALSTUDY_PYTHON","python"),
                "-c","import time; time.sleep(60)").start();
        var context=new AnnotationConfigApplicationContext();
        JdbcTemplate jdbc=mock(JdbcTemplate.class);
        when(jdbc.queryForObject("SELECT COUNT(*) FROM diagnostic_active_reservations",Integer.class)).thenReturn(0);
        try {
            context.registerBean(IngestionPipelineService.class,()->new IngestionPipelineService(jdbc,null,paths,"python"));
            context.refresh();
            var service=context.getBean(IngestionPipelineService.class);
            var session=service.createSession(Map.of("concurso_id","synthetic"));
            session.setStatus("EXTRACTING");
            var processes=(Map<String,Process>)ReflectionTestUtils.getField(service,"runningProcesses");
            processes.put(session.getSessionId(),child);
            context.close();
            assertTrue(child.waitFor(5,TimeUnit.SECONDS),"Shutdown must terminate the extraction process owned by this service");
            var recovered=new IngestionPipelineService(jdbc,null,paths,"python");
            assertEquals("CANCELLED",recovered.getSession(session.getSessionId()).getStatus());
        } finally {
            context.close();
            if(child.isAlive()) {child.destroyForcibly();child.waitFor(5,TimeUnit.SECONDS);}
        }
    }
}
