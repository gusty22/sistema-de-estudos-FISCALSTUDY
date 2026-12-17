package com.fiscalstudy.backend.application;

import com.fiscalstudy.backend.domain.EventStoreRepository;
import com.fiscalstudy.backend.infrastructure.config.DatabasePaths;
import com.fiscalstudy.backend.infrastructure.in.web.dto.MaestroPlanDTO;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.*;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
class StudentDailyJourneyIntegrationTest {

    @TempDir(cleanup = org.junit.jupiter.api.io.CleanupMode.NEVER)
    static Path tempDir;

    @DynamicPropertySource
    static void props(DynamicPropertyRegistry registry) {
        Path dataDir = tempDir.resolve("data");
        registry.add("fiscalstudy.data-dir", () -> dataDir.toString());
        registry.add("spring.datasource.url", () -> "jdbc:sqlite:" + dataDir.resolve("fiscalstudy.db").toAbsolutePath());
        registry.add("fiscalstudy.staging-dir", () -> tempDir.resolve("staging").toString());
        registry.add("fiscalstudy.acervo-dir", () -> tempDir.resolve("materials").toString());
        registry.add("fiscalstudy.backup-dir", () -> tempDir.resolve("backups").toString());
        registry.add("fiscalstudy.output-dir", () -> tempDir.resolve("output").toString());
        registry.add("fiscalstudy.event-origin", () -> "REAL_STUDY");
        registry.add("fiscalstudy.anki.enabled", () -> "false");
    }

    @Autowired private JdbcTemplate jdbc;
    @Autowired private EventStoreRepository eventStore;
    @Autowired private MaestroOrchestratorService maestro;
    @Autowired private LearningEvidenceService learningEvidence;
    @Autowired private PerformanceIntelligenceService performance;
    @Autowired private StudySessionService studySession;
    @Autowired private AnalyticsProjectionService analyticsProjection;
    @Autowired private SystemSettingsService settingsService;
    @Autowired private DatabasePaths databasePaths;

    @Test
    void endToEndStudentJourneyCoversPlanningFsrsTimeSimulationIdempotencyIsolationAndBackup() {
        String c1 = "tjmg-hist-1";
        String c2 = "other-contest-2";
        jdbc.update("INSERT INTO concursos(id,nome,orgao,cargo,banca,ano) VALUES(?,?,?,?,?,?)",
                c1, "TJMG Oficial", "TJMG", "Oficial Judiciário", "IBFC", 2022);
        jdbc.update("INSERT INTO concursos(id,nome,orgao,cargo,banca,ano) VALUES(?,?,?,?,?,?)",
                c2, "SEFAZ Outro", "SEFAZ", "Auditor", "FGV", 2024);

        String t1 = "top-tjmg-1";
        String t2 = "top-other-2";
        jdbc.update("INSERT INTO edital_topicos(id,edital_id,concurso_id,disciplina,assunto,peso,confirmado_humano) VALUES(?,?,?,?,?,?,1)",
                t1, "ed-1", c1, "Direito Constitucional", "Direitos Fundamentais", 3.0);
        jdbc.update("INSERT INTO edital_topicos(id,edital_id,concurso_id,disciplina,assunto,peso,confirmado_humano) VALUES(?,?,?,?,?,?,1)",
                t2, "ed-2", c2, "Direito Tributário", "ICMS", 3.0);

        String q1 = "q-tjmg-1";
        String q2 = "q-other-2";
        jdbc.update("INSERT INTO questions(id,enunciado,options_json,correct_option,disciplina,assunto,banca,ano,orgao,cargo,status) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                q1, "Sobre art. 5 CF/88, assinale a correta.", "[\"A) Incorreta\",\"B) Correta\",\"C) Incorreta\",\"D) Incorreta\"]",
                "B", "Direito Constitucional", "Direitos Fundamentais", "IBFC", 2022, "TJMG", "Oficial Judiciário", "VALIDADA");
        jdbc.update("INSERT INTO questions(id,enunciado,options_json,correct_option,disciplina,assunto,banca,ano,orgao,cargo,status) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                q2, "Sobre ICMS, assinale a correta.", "[\"A) Correta\",\"B) Outra\"]",
                "A", "Direito Tributário", "ICMS", "FGV", 2024, "SEFAZ", "Auditor", "VALIDADA");

        jdbc.update("INSERT INTO question_topic_classifications(id,question_id,topic_id,status,confidence,origin,reviewer,evidence,created_at) VALUES(?,?,?,?,?,?,?,?,?)",
                "qtc-1", q1, t1, "CONFIRMED", 1.0, "HUMAN", "student", "verified", "2026-12-16T00:00:00Z");
        jdbc.update("INSERT INTO question_topic_classifications(id,question_id,topic_id,status,confidence,origin,reviewer,evidence,created_at) VALUES(?,?,?,?,?,?,?,?,?)",
                "qtc-2", q2, t2, "CONFIRMED", 1.0, "HUMAN", "student", "verified", "2026-12-16T00:00:00Z");

        // 1. Zero-minute day returns explicit DIA_SEM_DISPONIBILIDADE
        MaestroPlanDTO zeroPlan = maestro.generateDailyPlan(c1, 0);
        assertEquals("DIA_SEM_DISPONIBILIDADE", zeroPlan.getTelemetriaCognitiva().get("statusPlanejador"));
        assertTrue(zeroPlan.getPassos().isEmpty());

        // 2. First daily plan with 90 min (cold start)
        MaestroPlanDTO day1Plan = maestro.generateDailyPlan(c1, 90);
        assertFalse(day1Plan.getPassos().isEmpty());
        assertEquals(Boolean.TRUE, day1Plan.getTelemetriaCognitiva().get("evidenciaInsuficiente"));

        // 3. Idempotent step completion
        maestro.recordStepCompleted(c1, 1, "TEORIA", 25, "op-step-1");
        maestro.recordStepCompleted(c1, 1, "TEORIA", 25, "op-step-1");
        Integer stepEvents = jdbc.queryForObject(
                "SELECT COUNT(*) FROM event_store WHERE event_id = 'maestro-step:op-step-1'", Integer.class);
        assertEquals(1, stepEvents);

        // 4. Record study session
        var recordedSession = studySession.recordStudySession(Map.of(
                "sessionId", "sess-journey-1",
                "concursoId", c1,
                "disciplina", "Direito Constitucional",
                "topico", "Direitos Fundamentais",
                "activityType", "TEORIA",
                "durationSeconds", 1500,
                "statusConclusao", "CONCLUIDA"
        ));
        assertNotNull(recordedSession);

        // 5. Submit valid evidence -> updates FSRS memory + schedules FSRS_ITEM in revision_calendar
        Instant t0 = Instant.parse("2026-12-16T12:00:00Z");
        learningEvidence.projectAttempt("att-journey-1", q1, t0, true, "REAL_STUDY", 4, false, Map.of());
        String revId = "fsrs-" + q1 + "-" + t1;
        String dueStr = jdbc.queryForObject("SELECT data_agendada FROM revision_calendar WHERE id = ?", String.class, revId);
        assertNotNull(dueStr);

        // 6. Controlled Clock time simulation to the exact due date
        LocalDate dueDate = LocalDate.parse(dueStr);
        Clock futureClock = Clock.fixed(dueDate.atTime(10, 0).atZone(ZoneId.of("America/Sao_Paulo")).toInstant(), ZoneId.of("America/Sao_Paulo"));
        RevisionCalendarService revServiceAtDue = new RevisionCalendarService(jdbc, eventStore, futureClock, learningEvidence);

        Map<String, Object> execCtx = revServiceAtDue.getRevisionExecutionContext(revId, null, null);
        assertEquals("SOURCE_QUESTION_AVAILABLE", execCtx.get("contentStatus"));
        @SuppressWarnings("unchecked")
        Map<String, Object> firstQ = (Map<String, Object>) execCtx.get("primeiraQuestao");
        assertEquals(q1, firstQ.get("id"));
        assertEquals("B", firstQ.get("correctOption"));

        // 7. Complete review & verify idempotency on retry
        Map<String, Object> attempt1 = revServiceAtDue.recordRecoveryAttempt(revId, true, 5, "Art. 5 caput", false, 40, "rev-sess-1");
        assertEquals(Boolean.TRUE, attempt1.get("success"));
        Map<String, Object> attempt2 = revServiceAtDue.recordRecoveryAttempt(revId, true, 5, "Art. 5 caput", false, 40, "rev-sess-1");
        assertEquals(Boolean.TRUE, attempt2.get("alreadyCompleted"));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM event_store WHERE event_type='RECOVERY_ATTEMPT_RECORDED' AND aggregate_id=?", Integer.class, revId));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM event_store WHERE event_type='REVISION_COMPLETED' AND aggregate_id=?", Integer.class, revId));

        // 8. Contest isolation in PerformanceIntelligenceService & AnalyticsProjectionService.exportCsv
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM revision_calendar WHERE id LIKE 'rev-%' AND concurso_id = ?", Integer.class, c1));
        Map<String, Object> perfC1 = performance.getPerformanceDashboard(c1, null);
        Map<String, Object> perfC2 = performance.getPerformanceDashboard(c2, null);
        @SuppressWarnings("unchecked")
        Map<String, Object> resumo1 = (Map<String, Object>) perfC1.get("resumo");
        @SuppressWarnings("unchecked")
        Map<String, Object> resumo2 = (Map<String, Object>) perfC2.get("resumo");
        assertEquals(0, ((Number) resumo1.get("revisoesExecutadas")).intValue()); // FSRS item rescheduled as PENDENTE
        assertEquals(0, ((Number) resumo2.get("revisoesExecutadas")).intValue());

        Map<String, Object> calibC2 = performance.getCalibrationAndStudentModel(c2);
        Map<String, Object> contentC2 = performance.getContentAnalysis(c2, "Direito Constitucional", "Direitos Fundamentais");
        assertEquals(0, ((Number) ((Map<?, ?>) contentC2.get("historico")).get("totalRespostas")).intValue());
        assertEquals(0, ((Number) ((Map<?, ?>) ((Map<?, ?>) calibC2.get("abaA_confianca")).get("matriz")).get("altaConfiancaAcerto")).intValue());
        String csvC2 = analyticsProjection.exportCsv("ALL", Long.MAX_VALUE, c2);
        assertFalse(csvC2.contains(q1));

        // 9. Physical backup & non-destructive restore preparation
        Map<String, Object> backup = settingsService.createConsistentBackup("tjmg_gate");
        assertEquals(Boolean.TRUE, backup.get("success"));
        String backupFile = (String) backup.get("filename");
        Map<String, Object> restored = settingsService.restoreBackup(backupFile);
        assertEquals(Boolean.TRUE, restored.get("success"));
        assertEquals(Boolean.TRUE, restored.get("mainDatabaseUnchanged"));
        assertTrue(Files.isRegularFile(Path.of((String) restored.get("preparedDatabase"))));
        assertTrue(Files.isRegularFile(databasePaths.mainDatabase()));
    }

    @Test
    void fsrsExecutionPrefersConfirmedTransferQuestionAndAvoidsCompetingScheduler() {
        jdbc.update("INSERT INTO concursos(id,nome,orgao,cargo,banca,ano) VALUES('c-fsrs','TJMG','TJMG','Oficial','IBFC',2022)");
        jdbc.update("INSERT INTO edital_topicos(id,edital_id,concurso_id,disciplina,assunto,peso,confirmado_humano) VALUES('t-fsrs','e1','c-fsrs','Constitucional','Garantias',3.0,1)");
        jdbc.update("INSERT INTO questions(id,enunciado,options_json,correct_option,disciplina,assunto,banca,ano,orgao,cargo,status) VALUES('q-src','Src','[\"A\",\"B\"]','A','Constitucional','Garantias','IBFC',2022,'TJMG','Oficial','VALIDADA')");
        jdbc.update("INSERT INTO questions(id,enunciado,options_json,correct_option,disciplina,assunto,banca,ano,orgao,cargo,status) VALUES('q-xfer','Xfer','[\"A\",\"B\"]','B','Constitucional','Garantias','IBFC',2022,'TJMG','Oficial','VALIDADA')");
        jdbc.update("INSERT INTO question_topic_classifications(id,question_id,topic_id,status,confidence,origin,reviewer,evidence,created_at) VALUES('qtc-src','q-src','t-fsrs','CONFIRMED',1.0,'HUMAN','u','ok','2026-12-16T00:00:00Z')");
        jdbc.update("INSERT INTO question_topic_classifications(id,question_id,topic_id,status,confidence,origin,reviewer,evidence,created_at) VALUES('qtc-xfer','q-xfer','t-fsrs','CONFIRMED',1.0,'HUMAN','u','ok','2026-12-16T00:00:00Z')");

        learningEvidence.projectAttempt("att-f1", "q-src", Instant.parse("2026-12-10T10:00:00Z"), true, "REAL_STUDY", 4, false, Map.of());
        String revId = "fsrs-q-src-t-fsrs";

        var clock = Clock.fixed(Instant.parse("2026-12-17T10:00:00Z"), ZoneId.of("America/Sao_Paulo"));
        var fsrsService = new RevisionCalendarService(jdbc, eventStore, clock, learningEvidence);

        Map<String, Object> ctx = fsrsService.getRevisionExecutionContext(revId, null, null);
        assertEquals("SOURCE_QUESTION_AVAILABLE", ctx.get("contentStatus"));
        @SuppressWarnings("unchecked")
        Map<String, Object> first = (Map<String, Object>) ctx.get("primeiraQuestao");
        assertEquals("q-xfer", first.get("id"));

        Map<String, Object> res = fsrsService.recordRecoveryAttempt(revId, true, 5, "ok", false, 30, "s-fsrs-1");
        assertEquals(Boolean.TRUE, res.get("success"));
        assertEquals("REAGENDADA_FSRS", res.get("novoStatus"));
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM revision_calendar WHERE id LIKE 'rev-%' AND concurso_id='c-fsrs'", Integer.class));

        Map<String, Object> dup = fsrsService.recordRecoveryAttempt(revId, true, 5, "ok", false, 30, "s-fsrs-1");
        assertEquals(Boolean.TRUE, dup.get("alreadyCompleted"));
    }
}
