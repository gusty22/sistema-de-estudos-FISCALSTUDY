package com.fiscalstudy.backend.application;

import com.fiscalstudy.backend.infrastructure.config.DatabasePaths;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.util.ReflectionTestUtils;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class IngestionConcurrencyTest {
    @TempDir Path data;
    final CountDownLatch entered=new CountDownLatch(1), release=new CountDownLatch(1);
    final AtomicInteger starts=new AtomicInteger();
    final AtomicBoolean alive=new AtomicBoolean(true);
    IngestionPipelineService service;
    Process child;
    String sessionId;
    void setup() throws Exception {
        Files.createDirectories(data.resolve("ingestion"));
        var paths=new DatabasePaths(new MockEnvironment().withProperty("fiscalstudy.data-dir",data.toString()).withProperty("fiscalstudy.project-root",data.toString()));
        var jdbc=mock(JdbcTemplate.class);
        when(jdbc.queryForObject("SELECT COUNT(*) FROM diagnostic_active_reservations",Integer.class)).thenReturn(0);
        child=mock(Process.class);
        when(child.isAlive()).thenAnswer(i->alive.get());
        when(child.descendants()).thenAnswer(i->java.util.stream.Stream.empty());
        when(child.destroyForcibly()).thenAnswer(i->{alive.set(false);return child;});
        when(child.waitFor(eq(180L),eq(TimeUnit.SECONDS))).thenAnswer(i->{entered.countDown();release.await(10,TimeUnit.SECONDS);return false;});
        service=new IngestionPipelineService(jdbc,null,paths,"synthetic-not-executed") {
            @Override Process startExtraction(List<String> command,java.io.File directory) { starts.incrementAndGet();return child; }
        };
        sessionId=service.createSession(Map.of("concurso_id","synthetic")).getSessionId();
        service.uploadFile(sessionId,new MockMultipartFile("file","synthetic.pdf","application/pdf",new byte[]{1}),"PROVA");
    }
    @Test void cancelAndImmediateResumeCannotReplaceAnExecutionStillCleaningUp() throws Exception {
        setup();
        try {
            service.runProcessing(sessionId);
            assertTrue(entered.await(5,TimeUnit.SECONDS));
            service.cancelSession(sessionId);
            assertEquals("CANCELLED",service.runProcessing(sessionId).getStatus());
            assertEquals(1,starts.get());
            release.countDown();
            long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);
            while(starts.get()<2 && System.nanoTime()<deadline) { service.runProcessing(sessionId);Thread.sleep(20); }
            assertEquals(2,starts.get(),"A new execution is admitted after previous cleanup");
        } finally {release.countDown();service.stopOwnedExtractions();}
    }
    @Test void repeatedProcessRequestsShareOneActiveExecution() throws Exception {
        setup();
        try {
            service.runProcessing(sessionId);
            assertTrue(entered.await(5,TimeUnit.SECONDS));
            for(int i=0;i<5;i++) service.runProcessing(sessionId);
            Thread.sleep(150);
            assertEquals(1,starts.get());
        } finally {release.countDown();service.stopOwnedExtractions();}
    }
    @Test void timeoutHandoffCannotReturnLeavingAnUnregisteredProcessAlive() throws Exception {
        setup();
        var transferring=new ConcurrentHashMap<String,Process>() {
            @Override public Process remove(Object key) {var result=super.remove(key);service.stopOwnedExtractions();return result;}
        };
        ReflectionTestUtils.setField(service,"runningProcesses",transferring);
        release.countDown();
        try {
            service.runProcessing(sessionId);
            assertTrue(entered.await(5,TimeUnit.SECONDS));
            long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
            while(alive.get() && System.nanoTime()<deadline) Thread.sleep(20);
            assertFalse(alive.get(),"Every timeout/early return must retain or terminate its owned process");
        } finally {alive.set(false);service.stopOwnedExtractions();}
    }
}
